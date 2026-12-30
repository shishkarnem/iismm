import crypto from 'crypto';
import { DB } from '../../db';
import { pgQuery } from '../../pg/client/pgHttpClient';
import { computeCanonicalContentHash } from '../../dedup/contentDedupGuard';
import { ensureOkTables, getValidOkAuthForOwner, type OkTargetRow } from '../okDb';
import { publishToOkMediatopic } from '../okApi';
import {
  checkOkTargetLimits,
  enqueueOkDeferredJob,
  getOkLimitsPolicy,
  recordOkRateEvent
} from '../okLimits';
import { extractAndSanitizeForOk } from './okTextSanitizer';
import { getOkStoryConfigsForTargets, publishOkStoryOrMoment } from '../stories/okStoriesService';

function normChannelKey(raw?: string | null): string {
  return String(raw || '').trim().replace(/^@/, '').toLowerCase();
}

function collectChannelAliases(channelIdentifier: string): Set<string> {
  const aliases = new Set<string>();
  const baseKey = normChannelKey(channelIdentifier);
  if (baseKey) aliases.add(baseKey);
  try {
    for (const ch of (DB.getChannels() || []) as any[]) {
      const candidates = [ch?.id, ch?.channelId, ch?.telegramId, ch?.username]
        .map((v) => normChannelKey(v))
        .filter(Boolean);
      if (baseKey && candidates.includes(baseKey)) {
        candidates.forEach((c) => aliases.add(c));
      }
    }
  } catch {}
  return aliases;
}

function isLikelyPrivateDm(channelKey: string): boolean {
  if (!channelKey || channelKey === 'bot_dm' || channelKey === 'direct_message') return true;
  return /^\d+$/.test(channelKey);
}

const recentAutoOkDedup = new Map<string, number>();

function makeDedupKey(targetId: string, contentHash: string): string {
  return crypto.createHash('sha1').update(`${targetId}|${contentHash}`).digest('hex');
}

function isRecentlySent(key: string): boolean {
  const prev = recentAutoOkDedup.get(key);
  if (prev && Date.now() - prev < 72 * 60 * 60 * 1000) return true;
  return false;
}

/**
 * Mirrors a successfully published Telegram channel post directly to OK.ru targets
 * that have `crosspost_tg_to_ok = 1` enabled (instant parity with TG -> VK).
 * Runs fire-and-forget so Telegram publishing is never delayed or blocked.
 */
export async function triggerAutoCrosspostTgToOk(params: {
  channels: string[];
  title?: string;
  content: string;
  attachmentUrl?: string;
  attachmentUrls?: string[];
  mediaItems?: Array<{ url?: string; type?: string }>;
  tgMessageId?: string;
  ownerUserId?: string;
}): Promise<void> {
  try {
    const channelList = (params.channels || []).map((c) => String(c || '').trim()).filter(Boolean);
    if (channelList.length === 0) return;

    await ensureOkTables();
    const res = await pgQuery<OkTargetRow>(
      `SELECT * FROM ok_targets WHERE crosspost_tg_to_ok = 1`,
      [],
      { safeMode: true, retries: 1 }
    );
    const activeTargets = res.rows || [];
    if (activeTargets.length === 0) return;

    const ownerIdFilter = String(params.ownerUserId || '').trim();
    const rawMedia = Array.from(
      new Set(
        [
          ...(params.attachmentUrls || []),
          ...(params.attachmentUrl ? [params.attachmentUrl] : []),
          ...(Array.isArray(params.mediaItems) ? params.mediaItems.map((it) => String(it?.url || '').trim()) : [])
        ].filter(Boolean)
      )
    );

    const prepared = extractAndSanitizeForOk(
      String(params.content || params.title || '').trim(),
      rawMedia
    );
    if (!prepared.text && prepared.mediaUrls.length === 0) return;

    const contentHash = computeCanonicalContentHash(prepared.text || params.title || '');
    const matchedTargets: OkTargetRow[] = [];

    for (const ch of channelList) {
      const chKey = normChannelKey(ch);
      if (isLikelyPrivateDm(chKey)) continue;
      const aliases = collectChannelAliases(ch);

      for (const t of activeTargets) {
        const targetTg = normChannelKey(t.tg_channel_id);
        const matches = targetTg
          ? aliases.has(targetTg)
          : Boolean(ownerIdFilter && String(t.user_id) === ownerIdFilter);
        if (!matches) continue;
        if (matchedTargets.some((m) => m.id === t.id)) continue;
        if (contentHash && isRecentlySent(makeDedupKey(t.id, contentHash))) continue;
        matchedTargets.push(t);
      }
    }

    if (matchedTargets.length === 0) return;
    const storyMap = await getOkStoryConfigsForTargets(matchedTargets.map((t) => t.id));

    for (let idx = 0; idx < matchedTargets.length; idx++) {
      const target = matchedTargets[idx];
      const authRes = await getValidOkAuthForOwner(target.user_id);
      if (!authRes.ok || !authRes.auth) continue;

      const dedupKey = contentHash ? makeDedupKey(target.id, contentHash) : '';
      const policy = await getOkLimitsPolicy(target.user_id);
      const limitCheck = await checkOkTargetLimits({
        ownerUserId: target.user_id,
        targetId: target.id,
        targetType: target.target_type,
        photosCount: prepared.photoUrls.length,
        videosCount: prepared.videoUrls.length
      });

      if (!limitCheck.allowed) {
        const staggerMs = idx * policy.multiTargetStaggerMin * 60_000;
        const jitterMs = Math.floor(Math.random() * policy.multiTargetJitterSec * 1000);
        await enqueueOkDeferredJob({
          userId: target.user_id,
          targetId: target.id,
          targetName: target.name,
          targetType: target.target_type,
          source: 'crosspost',
          payload: {
            text: prepared.text,
            linkUrl: prepared.linkUrl,
            mediaUrls: prepared.mediaUrls,
            videoTitle: params.title || ''
          },
          reasonText: limitCheck.reasonText,
          scheduledForMs: limitCheck.nextSlotMs + staggerMs + jitterMs
        });
        if (dedupKey) recentAutoOkDedup.set(dedupKey, Date.now());
        continue;
      }

      const pub = await publishToOkMediatopic({
        auth: authRes.auth,
        groupId: target.group_id,
        okUserId: authRes.okUserId || target.ok_user_id,
        text: prepared.text,
        linkUrl: prepared.linkUrl,
        mediaUrls: prepared.mediaUrls,
        videoTitle: params.title || ''
      });

      if (pub.ok) {
        if (dedupKey) recentAutoOkDedup.set(dedupKey, Date.now());
        await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'post', count: 1 });
        if (pub.uploadedPhotos > 0) await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'photo', count: pub.uploadedPhotos });
        if (pub.uploadedVideos > 0) await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'video', count: pub.uploadedVideos });

        // Optional Stories/Moments announce — strictly OFF unless explicitly enabled for this target
        const storyCfg = storyMap.get(target.id);
        if (storyCfg?.enabled && prepared.mediaUrls.length > 0) {
          await publishOkStoryOrMoment({
            ownerUserId: target.user_id,
            targetId: target.id,
            groupId: target.group_id,
            okUserId: authRes.okUserId || target.ok_user_id,
            mediaUrls: prepared.mediaUrls,
            caption: params.title || prepared.text.slice(0, 140),
            linkUrl: pub.postUrl,
            config: storyCfg
          }).catch(() => null);
        }
      }
    }
  } catch (err: any) {
    console.warn('[OK AutoCrosspost TG->OK] Error:', err?.message || err);
  }
}
