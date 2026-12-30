import crypto from 'crypto';
import type { Request, Response } from 'express';
import { DB } from '../db';
import { getPgDB } from '../db/postgres';
import { getAllSceneriesFromDb } from '../db/sceneriesTable';
import { reserveIirkyHold, settleIirkyHold, releaseIirkyHold } from '../billing/atomicIirkyLedger';
import { getPricingConfigFromDb } from '../pricing/pricingService';
import { enqueueScheduledJob } from '../scheduler/jobQueueRepo';
import { triggerWorkersWake } from '../scheduler/queueWorkers';
import { rewriteContentWithOptionalStyle } from '../scenarios/nodes/aiRewriteRunner';
import { convertPostFormatWithAi1Iirka } from '../formatting/formatConverterAi';
import { truncateToLastSentenceFit } from '../../shared/humanPrompts/sentenceClamp';
import { canonicalizeTelegramTarget, deliverOrQueuePost } from '../crosspost/channelQueueService';
import {
  recordMonitoredChannelPostStat,
  upsertMonitoredChannel
} from '../crosspost/monitoredChannelsService';
import {
  findEnabledCrosspostRulesForSource,
  markCrosspostRuleTriggered,
  ParserCrosspostRule
} from '../crosspost/crosspostRuleService';
import {
  doesConfigMatchParserChat,
  verifyParserBotInChannel
} from '../crosspost/parserChannelGuard';
import { getParserBotConfig, writeSystemLog } from './parserBotConfig';
import {
  checkAndClaimParsedPost,
  enqueueParsedMessageWithAlbumBuffer,
  linkSavedPostToSeenRecord,
  NormalizedParsedPost,
  saveParsedPostToUserPosts
} from './parserDedupAndMedia';
import { handleParserBotCallbackQuery, handleParserBotPrivateMessage } from './dm/parserDmFlow';
import {
  findCompleteMediaForCanonicalPost,
  shouldSkipIncomingTgWebhookForLoop
} from '../dedup/contentDedupGuard';
import { verifyWebhookSecretToken } from './extractors/parserUrlAndSafety';
import { matchMonitoredChannelForIncomingPost } from './sync/parserChannelMatcher';
import {
  claimAtomicPostReservation,
  extractPreservedMediaBlocksFromContent,
  finalizePostReservation,
  releasePostReservation,
  runWithInFlightPostDeduplication
} from './sync/parserPostDedupSync';
import { registerParserUpdateHandler } from './sync/parserPollingAndWatchdog';
import { isScenarioPausedNow } from '../../shared/scenarios/pauseScheduleHelpers';
import { processAutoResumePausedScenarios } from '../scenarios/schedule/scenarioPauseService';

function findMatchingWebhookScenarios(eventChatId: string, eventChatUsername: string): any[] {
  let scenarios: any[] = [];
  try {
    scenarios = DB.getScenarios?.() || [];
  } catch {}
  if (scenarios.length === 0) {
    return [];
  }
  return scenarios.filter((scen) => {
    if (!scen || isScenarioPausedNow(scen) || !Array.isArray(scen.nodes)) return false;
    return scen.nodes.some((node: any) => {
      if (!node || node.enabled === false || node.type !== 'trigger_telegram_webhook') return false;
      return doesConfigMatchParserChat(node.config, eventChatId, eventChatUsername);
    });
  });
}

async function runDirectCrosspostRule(
  rule: ParserCrosspostRule,
  post: NormalizedParsedPost
): Promise<void> {
  if (!post.hasMeaningfulText || !String(post.text || post.markdownText || '').trim()) {
    await writeSystemLog('INFO', `Прямой кросспост пропущен (нет текста): ${post.postUrl || post.chatKey}`);
    return;
  }

  let finalText = post.text;
  const sourceNotice = rule.includeSourceLink && post.postUrl ? `\n\nИсточник: ${post.postUrl}` : '';
  const resolvedFormat: 'v2' | 'rich' =
    rule.messageFormat === 'auto' ? post.detectedFormat : rule.messageFormat;
  const keepDirectMedia = rule.sourceMediaMode === 'keep_original';
  const effectiveAttachmentType = keepDirectMedia ? post.attachmentType : 'none';
  const effectiveAttachmentUrls = keepDirectMedia ? post.attachmentUrls : [];
  const effectiveMediaItems = keepDirectMedia ? post.mediaItems : [];

  const effectiveButtons =
    resolvedFormat === 'v2' && effectiveAttachmentType === 'album' ? [] : post.inlineButtons || [];

  const sourceVisibleReserve = sourceNotice ? sourceNotice.replace(/<[^>]+>/g, '').length : 0;
  const hasMediaCaptionV2 =
    resolvedFormat === 'v2' &&
    effectiveAttachmentUrls.length > 0 &&
    !['none', 'video_note'].includes(effectiveAttachmentType);

  if (rule.rewriteEnabled && finalText.trim()) {
    const pricing = getPricingConfigFromDb();
    const hasStyle = Boolean(rule.styleId && rule.styleId !== 'none');
    const useStyle = hasStyle && rule.useStyle;
    const cost =
      Number(pricing.scenarioAi.aiRewritePrompt ?? 2) +
      (useStyle ? Number(pricing.scenarioAi.aiRewriteStyleExtra ?? 1) : 0);

    const holdKey = `xp_rw_${rule.id}_${post.messageId || 'm'}_${post.contentHash.slice(0, 8)}`;
    const hold = await reserveIirkyHold({
      idempotencyKey: holdKey,
      userId: rule.userId,
      entityType: 'crosspost_rewrite',
      entityId: rule.id,
      amount: cost,
      description: `Рерайт для кросспоста «${rule.title}»`
    });

    if (hold.insufficientBalance) {
      console.warn(`[ParserCrosspost] Insufficient balance (${hold.availableBalance}) for rule ${rule.id}`);
      return;
    }

    try {
      const rwRes = await rewriteContentWithOptionalStyle({
        sourceText: finalText,
        topic: post.smartTitle || post.chatTitle,
        sourceUrl: post.postUrl,
        messageFormat: resolvedFormat,
        rewriteInstructions: rule.rewritePrompt,
        useStyle,
        styleId: hasStyle ? rule.styleId : 'none',
        styleTitle: hasStyle ? rule.styleTitle : 'Не выбрано',
        userId: rule.userId,
        hasMedia: effectiveAttachmentUrls.length > 0,
        mediaItems: effectiveMediaItems,
        signatureReserve: hasMediaCaptionV2 ? sourceVisibleReserve : 0
      });
      finalText = `${rwRes.text}${sourceNotice}`;
      if (hold.holdId && !String(hold.holdId).startsWith('hold_zero_')) {
        await settleIirkyHold({
          holdId: hold.holdId,
          idempotencyKey: holdKey,
          userId: rule.userId,
          actualCost: rwRes.actualCost,
          description: rwRes.usedStyle
            ? `Авто-рерайт кросспоста со стилем (${rule.title})`
            : `Авто-рерайт кросспоста по промпту (${rule.title})`
        });
      }
    } catch (rwErr: any) {
      if (hold.holdId && !String(hold.holdId).startsWith('hold_zero_')) {
        await releaseIirkyHold(hold.holdId, rule.userId).catch(() => null);
      }
      console.error(`[ParserCrosspost] Rewrite failed for rule ${rule.id}:`, rwErr?.message || rwErr);
      return;
    }
  } else if (rule.messageFormat !== 'auto' && resolvedFormat !== post.detectedFormat && finalText.trim()) {
    const pricing = getPricingConfigFromDb();
    const convertCost = Math.max(0, Number(pricing.scenarioAi.formatConvertAi ?? 1));
    const holdKey = `xp_fmt_${rule.id}_${post.messageId || 'm'}_${post.contentHash.slice(0, 8)}`;
    const hold =
      convertCost > 0
        ? await reserveIirkyHold({
            idempotencyKey: holdKey,
            userId: rule.userId,
            entityType: 'crosspost_format_convert',
            entityId: rule.id,
            amount: convertCost,
            description: `Переделка формата кросспоста в ${resolvedFormat === 'rich' ? 'Rich' : 'v2'} (${rule.title})`
          })
        : { insufficientBalance: false, holdId: 'hold_zero_fmt' };

    if (hold.insufficientBalance) {
      const avail = 'availableBalance' in hold ? hold.availableBalance : 0;
      console.warn(`[ParserCrosspost] Insufficient balance (${avail}) for format convert rule ${rule.id}`);
      return;
    }

    try {
      const convRes = await convertPostFormatWithAi1Iirka({
        sourceText: finalText,
        topic: post.smartTitle || post.chatTitle,
        sourceUrl: post.postUrl,
        fromFormat: post.detectedFormat,
        toFormat: resolvedFormat,
        userId: rule.userId,
        hasMedia: effectiveAttachmentUrls.length > 0,
        mediaItems: effectiveMediaItems,
        signatureReserve: hasMediaCaptionV2 ? sourceVisibleReserve : 0
      });
      finalText = `${convRes.text}${sourceNotice}`;
      if (hold.holdId && !String(hold.holdId).startsWith('hold_zero_')) {
        await settleIirkyHold({
          holdId: hold.holdId,
          idempotencyKey: holdKey,
          userId: rule.userId,
          actualCost: convRes.actualCost,
          description: `Переделка формата кросспоста в ${resolvedFormat === 'rich' ? 'Rich' : 'v2'} (${rule.title})`
        });
      }
    } catch (convErr: any) {
      if (hold.holdId && !String(hold.holdId).startsWith('hold_zero_')) {
        await releaseIirkyHold(hold.holdId, rule.userId).catch(() => null);
      }
      console.error(`[ParserCrosspost] Format conversion failed for rule ${rule.id}:`, convErr?.message || convErr);
      return;
    }
  } else {
    const clampedHead = hasMediaCaptionV2
      ? truncateToLastSentenceFit(finalText, Math.max(220, 990 - sourceVisibleReserve), 'v2')
      : finalText;
    finalText = `${clampedHead}${sourceNotice}`;
  }

  const firstTitle =
    post.smartTitle ||
    finalText.replace(/<[^>]+>/g, '').split('\n').map((s) => s.trim()).find(Boolean)?.slice(0, 90) ||
    post.chatTitle ||
    'Кросспост Telegram';

  await deliverOrQueuePost({
    existingPostId: undefined,
    userId: rule.userId,
    title: firstTitle,
    text: finalText || firstTitle,
    category: rule.rewriteEnabled ? 'Кросспостинг Telegram (рерайт)' : 'Кросспостинг Telegram',
    targetChannel: rule.targetChannelLabel || rule.targetChannelKey,
    deliveryMode: rule.deliveryMode,
    messageFormat: resolvedFormat,
    attachmentType: effectiveAttachmentType,
    attachmentUrls: effectiveAttachmentUrls,
    inlineButtons: effectiveButtons,
    publishToSocialFeed: true,
    publishToRss: true,
    styleMeta: {
      parsedFromWebhook: true,
      sourceChannel: post.chatUsername || post.chatId || post.chatTitle,
      mediaItems: effectiveMediaItems,
      sourceMediaMode: rule.sourceMediaMode || 'keep_original'
    }
  });

  await markCrosspostRuleTriggered(rule.id);
}

async function processChannelPostEvent(msg: any, updateId?: string, isEdit = false): Promise<void> {
  try {
    const db = await getPgDB();
    await processAutoResumePausedScenarios(db).catch(() => 0);
  } catch {}

  const chatId = String(msg?.chat?.id || '').trim();
  const chatUsername = msg?.chat?.username ? `@${String(msg.chat.username).replace(/^@/, '')}` : '';
  const chatTitle = String(msg?.chat?.title || chatUsername || chatId || '').trim();
  const sourceKey = canonicalizeTelegramTarget(chatUsername || chatId);
  if (!sourceKey) return;

  // 2-step lookup in parser_monitored_channels: username -> immutable chat_id (+ auto-rename + pause check)
  const monitoredMatch = await matchMonitoredChannelForIncomingPost({
    chatId,
    chatUsername,
    chatTitle
  });
  if (monitoredMatch.matched && !monitoredMatch.active) {
    console.log(`[ParserSync] Channel ${chatUsername || chatId} paused — skipped.`);
    return;
  }

  const effectiveUsername = monitoredMatch.channel?.chatUsername || chatUsername;
  const rules = await findEnabledCrosspostRulesForSource(effectiveUsername || chatId, chatId);
  const matchingScenarios = findMatchingWebhookScenarios(chatId, effectiveUsername);

  if (matchingScenarios.length === 0) {
    try {
      const db = await getPgDB();
      const dbScens = getAllSceneriesFromDb(db);
      for (const s of dbScens) {
        if (!s || isScenarioPausedNow(s) || !Array.isArray(s.nodes)) continue;
        const match = s.nodes.some((n: any) => {
          if (!n || n.enabled === false || n.type !== 'trigger_telegram_webhook') return false;
          return doesConfigMatchParserChat(n.config, chatId, effectiveUsername);
        });
        if (match && !matchingScenarios.some((ex) => ex.id === s.id)) {
          matchingScenarios.push(s);
        }
      }
    } catch {}
  }

  if (rules.length === 0 && matchingScenarios.length === 0) {
    if (monitoredMatch.reason === 'channel_filter_mismatch') {
      await writeSystemLog('INFO', `Канал ${chatUsername || chatId} не подключён — пропущен`);
    }
    return;
  }

  const botPresence = await verifyParserBotInChannel(chatId || effectiveUsername, { forceRefresh: false });
  if (!botPresence.isAdmin) {
    console.warn(
      `[ParserSync] Blocked channel_post from ${chatUsername || chatId}: @iismmAI is not verified admin (${botPresence.memberStatus}).`
    );
    return;
  }

  const primaryOwnerUserId = String(rules[0]?.userId || matchingScenarios[0]?.userId || '').trim();
  if (!primaryOwnerUserId) return;

  await upsertMonitoredChannel({
    userId: primaryOwnerUserId,
    channelKey: monitoredMatch.channel?.channelKey || botPresence.channelKey || sourceKey,
    chatId: botPresence.chatId || chatId,
    chatUsername: botPresence.chatUsername || chatUsername || chatId,
    chatTitle: botPresence.chatTitle || chatTitle || chatUsername || chatId,
    botUsername: botPresence.botUsername || '@iismmAI',
    isAdmin: botPresence.isAdmin,
    memberStatus: botPresence.memberStatus
  }).catch(() => null);

  enqueueParsedMessageWithAlbumBuffer({
    message: msg,
    updateId: updateId || String(msg?.message_id || Date.now()),
    ownerUserId: primaryOwnerUserId,
    isEdit,
    onComplete: async (post: NormalizedParsedPost) => {
      // STRICT EMPTY / MEDIA-ONLY GUARD: stop BEFORE any AI call, DB post save, or billing hold!
      if (!post.hasMeaningfulText || !String(post.plainText || post.markdownText || post.text || '').trim()) {
        await writeSystemLog(
          'INFO',
          `Пропущен пост только с медиа/без текста (${post.postUrl || `${post.chatKey}/${post.messageId}`}) — Иирки не списаны`
        );
        return;
      }

      // PING-PONG LOOP GUARD: ignore Telegram posts that echoed back from our own VK->TG crosspost
      const loopCheck = await shouldSkipIncomingTgWebhookForLoop({
        text: String(post.text || post.plainText || post.markdownText || ''),
        tgChatId: post.chatId,
        tgUsername: post.chatUsername
      }).catch(() => ({ skip: false as const }));
      if (loopCheck.skip) {
        await writeSystemLog(
          'INFO',
          `Защита от цикла TG↔VK: пропущен обратный пост (${loopCheck.reason || 'echo'}) ${post.postUrl || post.chatKey}`
        );
        return;
      }

      const syncKey = post.mediaGroupId
        ? `mg:${post.chatKey}:${post.mediaGroupId}`
        : `tg:${post.chatKey}:${post.messageId}`;

      await runWithInFlightPostDeduplication(syncKey, Boolean(post.isEdit), async () => {
        const reservation = await claimAtomicPostReservation({
          dedupKey: syncKey,
          chatKey: post.chatKey,
          messageId: post.messageId,
          mediaGroupId: post.mediaGroupId,
          rawHash: post.rawHash,
          channelUsername: post.chatUsername,
          channelTitle: post.chatTitle,
          postUrl: post.postUrl,
          isEdit: post.isEdit
        });

        if (!reservation.acquired) {
          await writeSystemLog('INFO', `Дубль поста пропущен (${syncKey})`);
          return;
        }

        let persistedId = '';
        try {
          // Already processed post/album: an edited_channel_post (even if it edits one item of an album
          // like a video caption) must NEVER re-run scenarios or spawn a duplicate split post!
          if (
            reservation.editTarget &&
            reservation.editTarget.savedPostId &&
            !reservation.editTarget.savedPostId.startsWith('RESERVED:') &&
            reservation.editTarget.status === 'processed'
          ) {
            const existingDayReq = DB.getDayRequestById?.(reservation.editTarget.savedPostId);
            if (existingDayReq) {
              const preserved = extractPreservedMediaBlocksFromContent(existingDayReq.postText || '');
              const updatedText =
                preserved.length > 0 && !post.markdownText.includes('```tg-')
                  ? `${post.markdownText}\n\n${preserved.join('\n\n')}`
                  : post.text;
              await DB.updateDayRequestAsync(existingDayReq.id, {
                title: post.smartTitle || existingDayReq.title,
                postText: updatedText
              });
            }
            persistedId = reservation.editTarget.savedPostId;
            await finalizePostReservation({
              dedupKey: syncKey,
              reservationToken: reservation.reservationToken,
              savedPostId: persistedId,
              articleSlug: reservation.editTarget.articleSlug,
              rawHash: post.rawHash,
              status: 'processed'
            });
            await writeSystemLog(
              'INFO',
              `Редактирование уже обработанного поста (${syncKey}) учтено без повторного запуска сценария`
            );
            return;
          }

          if (!post.isEdit) {
            const dedup = await checkAndClaimParsedPost({
              post,
              isChannelPost: true,
              reservationToken: reservation.reservationToken
            });
            if (!dedup.allowed) {
              await writeSystemLog('INFO', `Антидубль отклонён (${syncKey}): ${dedup.reason}`);
              return;
            }
          }

          const ownerSourcePostMap = new Map<string, string>();
          const ownerIds = Array.from(
            new Set([
              ...rules.map((r) => r.userId).filter(Boolean),
              ...matchingScenarios.map((s) => String(s.userId || '')).filter(Boolean)
            ].filter(Boolean))
          );

          for (const uid of ownerIds) {
            const shouldSave =
              rules.some((r) => r.userId === uid && r.saveToPosts) ||
              matchingScenarios.some(
                (s) =>
                  String(s.userId) === uid &&
                  Array.isArray(s.nodes) &&
                  s.nodes.some(
                    (n: any) =>
                      n &&
                      n.enabled !== false &&
                      n.type === 'trigger_telegram_webhook' &&
                      n.config?.saveParsedToPosts !== false
                  )
              );
            if (!shouldSave) continue;
            const hasActiveRewriteOrScenario =
              rules.some((r) => r.userId === uid && r.rewriteEnabled) ||
              matchingScenarios.some((s) => String(s.userId) === uid);
            try {
              const saved = await saveParsedPostToUserPosts({
                post,
                userId: uid,
                status: 'опубликован',
                publishedAt: post.receivedAtIso,
                publishToSocialFeed: false,
                publishToRss: !hasActiveRewriteOrScenario,
                suppressRawFromRss: hasActiveRewriteOrScenario,
                recordHistoryPublication: true,
                historyOnly: true
              });
              ownerSourcePostMap.set(uid, saved.id);
              if (!persistedId) persistedId = saved.id;
            } catch (saveErr: any) {
              console.warn('[ParserSync] Failed saving parsed post to history:', saveErr?.message || saveErr);
            }
          }

          const handledScenarioIds = new Set<string>();
          for (const rule of rules) {
            if (rule.linkedScenarioId) {
              await markCrosspostRuleTriggered(rule.id);
              continue;
            }
            try {
              await runDirectCrosspostRule(rule, post);
              persistedId = persistedId || `rule_${rule.id}`;
            } catch (ruleErr: any) {
              console.error(`[ParserSync] Rule ${rule.id} error:`, ruleErr?.message || ruleErr);
            }
          }

          let enqueuedCount = 0;
          for (const scen of matchingScenarios) {
            if (handledScenarioIds.has(scen.id)) continue;
            handledScenarioIds.add(scen.id);

            const uid = String(scen.userId || primaryOwnerUserId);
            const postTag = `${post.messageId || 'm'}_${post.rawHash.slice(0, 8)}`;
            const runId = `wh_${scen.id}_${postTag}`;
            const firstTitle = post.smartTitle || post.chatTitle || 'Новый пост';
            const sourcePhotoItems = (Array.isArray(post.mediaItems) ? post.mediaItems : []).filter(
              (m: any) => String(m?.type || '').toLowerCase() === 'photo' && String(m?.url || '').trim()
            );
            const originalSourcePhotoUrls = Array.from(
              new Set([
                ...sourcePhotoItems.map((m: any) => String(m.url).trim()),
                ...(Array.isArray(post.attachmentUrls) ? post.attachmentUrls : [])
                  .map((u: any) => String(u || '').trim())
                  .filter((u: string) => u && !/\.(mp4|mov|webm|m4v|mp3|ogg|wav|pdf|zip|doc|docx)(\?|$)/i.test(u)),
                ...(post.coverImageUrl ? [String(post.coverImageUrl).trim()] : [])
              ].filter(Boolean))
            );

            const matchedTrigNode = Array.isArray(scen.nodes)
              ? scen.nodes.find(
                  (n: any) =>
                    n &&
                    n.enabled !== false &&
                    n.type === 'trigger_telegram_webhook' &&
                    doesConfigMatchParserChat(n.config, chatId, effectiveUsername)
                ) ||
                scen.nodes.find(
                  (n: any) => n && n.enabled !== false && n.type === 'trigger_telegram_webhook'
                )
              : null;
            const rawMediaMode = String(matchedTrigNode?.config?.sourceMediaMode || '').trim().toLowerCase();
            const trigSourceMediaMode: 'keep_original' | 'replace_with_generated' | 'remove_original' =
              rawMediaMode === 'remove_original'
                ? 'remove_original'
                : rawMediaMode === 'replace_with_generated'
                ? 'replace_with_generated'
                : 'keep_original';
            const keepOriginalAttachments = trigSourceMediaMode === 'keep_original';
            let effectiveCoverImageUrl = keepOriginalAttachments ? post.coverImageUrl : '';
            let effectiveMediaItems: any[] = keepOriginalAttachments ? post.mediaItems : [];
            let effectiveAttachmentUrls: string[] = keepOriginalAttachments ? [...post.attachmentUrls] : [];
            let effectiveAttachmentType = keepOriginalAttachments ? post.attachmentType : 'none';
            let effectiveOriginalRefs =
              trigSourceMediaMode === 'remove_original' ? [] : originalSourcePhotoUrls;

            if (
              keepOriginalAttachments &&
              (post.isEdit || Boolean(post.mediaGroupId) || effectiveAttachmentUrls.length < 2)
            ) {
              const enriched = await findCompleteMediaForCanonicalPost({
                text: String(post.text || post.plainText || post.markdownText || ''),
                currentMediaCount: effectiveAttachmentUrls.length,
                lookbackHours: 48,
                userId: uid
              }).catch(() => null);
              if (enriched && enriched.attachmentUrls.length > effectiveAttachmentUrls.length) {
                console.log(
                  `[ParserSync] Restored full carousel (${effectiveAttachmentUrls.length} -> ${enriched.attachmentUrls.length} media) from post ${enriched.postId} for ${post.postUrl || syncKey}`
                );
                effectiveAttachmentUrls = enriched.attachmentUrls;
                effectiveCoverImageUrl = enriched.attachmentUrls[0] || effectiveCoverImageUrl;
                effectiveAttachmentType = enriched.attachmentType;
                effectiveMediaItems = enriched.attachmentUrls.map((url) => ({
                  type: /\.(mp4|mov|webm|mkv|avi|m4v)(\?|$)/i.test(url) ? 'video' : 'photo',
                  url,
                  postUrl: post.postUrl
                }));
                effectiveOriginalRefs = enriched.attachmentUrls.filter(
                  (u) => !/\.(mp4|mov|webm|m4v|mp3|ogg|wav|pdf|zip|doc|docx)(\?|$)/i.test(u)
                );
              }
            }

            try {
              const enq = await enqueueScheduledJob({
                jobType: 'scenario',
                entityId: scen.id,
                userId: uid,
                slotKey: `wh:${postTag}`,
                runId,
                scheduledForIso: new Date().toISOString(),
                priority: 25,
                maxAttempts: 1,
                payload: {
                  source: 'telegram_parser_webhook',
                  initialContext: {
                    webhookVerified: true,
                    parsedFromTelegramParser: true,
                    sourceMediaMode: trigSourceMediaMode,
                    verifiedChannelKey: botPresence.channelKey,
                    verifiedBotStatus: botPresence.memberStatus,
                    parsedText: post.text,
                    markdownText: post.markdownText,
                    text: post.text,
                    title: firstTitle,
                    topic: firstTitle,
                    coverImageUrl: effectiveCoverImageUrl,
                    mediaItems: effectiveMediaItems,
                    originalSourcePhotoUrls: effectiveOriginalRefs,
                    sourceChannel: post.chatUsername || post.chatId || post.chatTitle,
                    sourceChatId: post.chatId,
                    sourceUrl: post.postUrl,
                    postUrl: post.postUrl,
                    imageUrl: effectiveAttachmentUrls[0] || effectiveCoverImageUrl || '',
                    imageUrls: effectiveAttachmentUrls,
                    attachmentUrls: effectiveAttachmentUrls,
                    attachmentType: effectiveAttachmentType,
                    detectedFormat: post.detectedFormat,
                    messageFormat: post.detectedFormat,
                    hasExpandableQuote: post.hasExpandableQuote,
                    inlineButtons: post.inlineButtons || [],
                    sourcePostId: ownerSourcePostMap.get(uid) || '',
                    defaultPublishToRss: true
                  }
                }
              });
              if (enq.inserted) {
                enqueuedCount += 1;
                if (!persistedId) persistedId = runId;
              }
            } catch (enqErr: any) {
              console.warn(`[ParserSync] Failed enqueueing scenario ${scen.id}:`, enqErr?.message || enqErr);
            }
          }

          if (enqueuedCount > 0) {
            triggerWorkersWake({ enqueuedScenarios: enqueuedCount });
          }

          if (persistedId) {
            await finalizePostReservation({
              dedupKey: syncKey,
              reservationToken: reservation.reservationToken,
              savedPostId: persistedId,
              rawHash: post.rawHash,
              status: 'processed'
            });
            await linkSavedPostToSeenRecord(syncKey, persistedId);
            await recordMonitoredChannelPostStat(
              monitoredMatch.channel?.channelKey || botPresence.channelKey || sourceKey,
              post.postUrl
            );
          }
        } finally {
          if (!persistedId) {
            await releasePostReservation(syncKey, reservation.reservationToken);
          }
        }
      });
    }
  });
}

export async function processIncomingParserTelegramUpdate(update: any): Promise<void> {
  if (!update || typeof update !== 'object') return;
  if (update.callback_query) {
    await handleParserBotCallbackQuery(update.callback_query);
    return;
  }
  const updateIdStr = String(update.update_id || Date.now());
  if (update.channel_post) {
    await processChannelPostEvent(update.channel_post, updateIdStr, false);
    return;
  }
  if (update.edited_channel_post) {
    await processChannelPostEvent(update.edited_channel_post, updateIdStr, true);
    return;
  }
  if (update.message && update.message.chat?.type === 'private') {
    await handleParserBotPrivateMessage(update.message, updateIdStr);
  }
}

// Register unified update processor for both polling loop and webhook stuck-update watchdog
registerParserUpdateHandler(processIncomingParserTelegramUpdate);

export async function handleParserBotWebhookRequest(req: Request, res: Response): Promise<void> {
  try {
    const cfg = await getParserBotConfig(false);
    const providedSecret = req.headers['x-telegram-bot-api-secret-token'] as string | undefined;

    if (!verifyWebhookSecretToken(providedSecret, cfg.webhookSecret)) {
      res.status(401).json({ ok: false, error: 'Invalid webhook secret token' });
      return;
    }

    // Acknowledge Telegram immediately (<50ms) so Telegram never retries due to timeout
    res.json({ ok: true });

    const update = req.body || {};
    setImmediate(async () => {
      try {
        await processIncomingParserTelegramUpdate(update);
      } catch (asyncErr: any) {
        console.error('[ParserWebhook] Async processing error:', asyncErr?.message || asyncErr);
      }
    });
  } catch (err: any) {
    console.error('[ParserWebhook] Request error:', err?.message || err);
    if (!res.headersSent) {
      res.status(500).json({ ok: false, error: 'Webhook processing error' });
    }
  }
}

