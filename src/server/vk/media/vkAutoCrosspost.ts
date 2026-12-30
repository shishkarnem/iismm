import { pgQuery } from '../../pg/client/pgHttpClient';
import { DB } from '../../db';
import { VkTargetRow, ensureVkTables, hasCrosspostLink } from '../vkDb';
import { sha256Hex } from '../vkAuthService';
import { publishToVkTargets } from '../vkMediaAndPublisher';
import { extractAndSanitizeForVk } from './vkTextSanitizer';
import { computeCanonicalContentHash } from '../../dedup/contentDedupGuard';
import { getVkStoryConfigsForTargets } from '../stories/vkStoriesConfig';
import { publishVkStoryForTarget } from '../stories/vkStoriesPublisher';

function normChannelKey(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase();
}

function collectChannelAliases(channelIdentifier: string): Set<string> {
  const aliases = new Set<string>();
  const baseKey = normChannelKey(channelIdentifier);
  if (baseKey) aliases.add(baseKey);

  try {
    const dbChannels = DB.getChannels() || [];
    for (const ch of dbChannels as any[]) {
      const candidates = [ch?.id, ch?.channelId, ch?.telegramId, ch?.username]
        .map((v) => normChannelKey(v))
        .filter(Boolean);
      if (baseKey && candidates.includes(baseKey)) {
        for (const c of candidates) aliases.add(c);
      }
    }
  } catch {
    // ignore DB lookup error
  }
  return aliases;
}

function isLikelyPrivateDm(channelKey: string): boolean {
  if (!channelKey) return true;
  if (channelKey === 'bot_dm' || channelKey === 'direct_message') return true;
  // Telegram channels/supergroups have negative numeric IDs (-100...), while private user DMs are positive numbers
  return /^\d+$/.test(channelKey);
}

/**
 * Automatically mirrors a successfully published Telegram channel post to any VK targets
 * that have `crosspost_tg_to_vk = 1` enabled and match the channel (or belong to the post owner
 * when `tg_channel_id` is left empty). Runs fire-and-forget so Telegram publishing is never blocked.
 */
export async function triggerAutoCrosspostTgToVk(params: {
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

    await ensureVkTables();
    const res = await pgQuery<VkTargetRow>(
      `SELECT * FROM vk_targets WHERE crosspost_tg_to_vk = 1`
    );
    const activeTargets = res.rows || [];
    if (activeTargets.length === 0) return;

    const ownerIdFilter = String(params.ownerUserId || '').trim();
    const rawMedia = [
      ...(params.attachmentUrls || []),
      ...(params.attachmentUrl ? [params.attachmentUrl] : []),
      ...(Array.isArray(params.mediaItems) ? params.mediaItems.map((it) => String(it?.url || '').trim()) : [])
    ].filter(Boolean);

    const textPayload = String(params.content || params.title || '').trim();
    const prepared = extractAndSanitizeForVk(textPayload, rawMedia);
    const mediaUrls = prepared.mediaUrls;
    if (!prepared.text && mediaUrls.length === 0) return;

    const legacyHash = prepared.text ? sha256Hex(prepared.text.slice(0, 500)) : '';
    const canonicalHash = computeCanonicalContentHash(prepared.text || textPayload);
    const dedupHashes = [canonicalHash, legacyHash].filter(Boolean);

    // Map each matching VK target -> originating Telegram channel
    const matchedByUser = new Map<string, { targetIds: string[]; tgChatId: string }>();

    for (const ch of channelList) {
      const chKey = normChannelKey(ch);
      if (isLikelyPrivateDm(chKey)) continue;
      const aliases = collectChannelAliases(ch);

      for (const t of activeTargets) {
        const targetTg = normChannelKey(t.tg_channel_id);
        let matches = false;

        if (targetTg) {
          matches = aliases.has(targetTg);
        } else if (ownerIdFilter && String(t.user_id) === ownerIdFilter) {
          matches = true;
        }
        if (!matches) continue;

        // Loop & duplicate protection per VK owner_id (global across all accounts, 72h)
        if (dedupHashes.length > 0) {
          const dup = await hasCrosspostLink(String(t.owner_id), '', dedupHashes);
          if (dup) continue;
        }

        const bucketKey = String(t.user_id);
        const existing = matchedByUser.get(bucketKey);
        if (existing) {
          if (!existing.targetIds.includes(t.id)) {
            existing.targetIds.push(t.id);
          }
        } else {
          matchedByUser.set(bucketKey, { targetIds: [t.id], tgChatId: ch });
        }
      }
    }

    for (const [userId, group] of matchedByUser.entries()) {
      try {
        const out = await publishToVkTargets({
          userId,
          targetIds: group.targetIds,
          text: textPayload,
          mediaUrls,
          mediaItems: params.mediaItems,
          videoTitle: params.title || undefined,
          tgChatId: group.tgChatId,
          tgMessageId: params.tgMessageId,
          source: 'crosspost'
        });
        if (out.succeeded > 0) {
          const uploadedSummary = out.results
            .filter((r) => r.ok && !r.deferred)
            .map((r) => `${r.name}: ${r.attachmentsUploaded ?? 0} влож.`)
            .join(', ');
          console.log(`[VK AutoCrosspost TG->VK] user=${userId} ok=${out.succeeded} (${uploadedSummary})`);
        }
        if (out.deferred > 0) {
          console.log(
            `[VK AutoCrosspost TG->VK] user=${userId} deferred=${out.deferred} due to VK limits`
          );
        }
        if (out.failed > 0) {
          console.warn(
            `[VK AutoCrosspost TG->VK] user=${userId} ok=${out.succeeded} failed=${out.failed}:`,
            out.results
              .filter((r) => !r.ok)
              .map((r) => `${r.name}: ${r.error}`)
              .join('; ')
          );
        }

        // Optional VK Stories auto-publishing per target (if enabled in target settings)
        if (mediaUrls.length > 0) {
          const storyCfgMap = await getVkStoryConfigsForTargets(group.targetIds);
          for (const tid of group.targetIds) {
            const sCfg = storyCfgMap.get(tid);
            if (!sCfg?.enabled) continue;
            const targetRow = activeTargets.find((t) => t.id === tid);
            if (!targetRow) continue;
            const postUrl = out.results.find((r) => r.targetId === tid && r.postUrl)?.postUrl;
            const storyRes = await publishVkStoryForTarget({
              tokenOwnerId: String(targetRow.user_id || userId),
              targetId: targetRow.id,
              targetOwnerId: String(targetRow.owner_id),
              groupId: targetRow.target_type === 'group' ? targetRow.group_id : null,
              targetType: targetRow.target_type === 'group' ? 'group' : 'user',
              targetName: targetRow.name,
              mediaUrls,
              mediaItems: params.mediaItems,
              config: sCfg,
              linkUrl: postUrl
            }).catch(() => null);
            if (storyRes && !storyRes.ok && !storyRes.deferred) {
              console.warn(`[VK Story Crosspost] ${targetRow.name}: ${storyRes.error}`);
            }
          }
        }
      } catch (err) {
        console.warn(
          `[VK AutoCrosspost TG->VK] user=${userId} error:`,
          err instanceof Error ? err.message : String(err)
        );
      }
    }
  } catch (err) {
    console.warn('[VK AutoCrosspost TG->VK] error:', err instanceof Error ? err.message : String(err));
  }
}
