import { sendRichTelegramMessage } from '../telegramRich';
import { sendPrivateTelegramNotification } from '../telegram';
import { createNotificationInDb } from '../db/notificationsTable';
import { savePgDB } from '../db/postgres';
import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { canonicalizeTelegramTarget } from '../telegram/publishDedupGuard';
import { formatMskDateTime } from '../promo/promoHelpers';
import {
  canAttemptPromoRetry,
  claimPromoDeliverySlot,
  claimPromoReminderInPg,
  clearPromoRetry,
  finalizePromoDeliverySlot,
  isAmbiguousNetworkTimeout,
  isPromoSlotCompletedOrTerminal,
  recordPromoRetryFailure,
  resetPromoReminderInPg,
  sendDeduplicatedAlert,
  sentPromoReminderKeys
} from './promoDeliveryLock';
import { buildUnifiedSelectionText, parseInlineButtons, resolvePromoChannelTarget } from './promoPostBuilders';
import { postponeSelectionPromo } from './promoRescheduleGuard';

const SEVEN_DAYS_MS = 7 * 24 * 3600 * 1000;

async function notifySelectionError(db: any, sel: any, ch: any, targetChan: string, errMsg: string): Promise<void> {
  let orgTgId: any = sel.author_telegram_id;
  if (!orgTgId && sel.author_id) {
    try {
      const uStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? LIMIT 1');
      uStmt.bind([String(sel.author_id)]);
      if (uStmt.step()) orgTgId = uStmt.getAsObject().telegram_id;
      uStmt.free();
    } catch {}
  }

  let partTgId: any = null;
  if (ch.user_id) {
    try {
      const pUStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? LIMIT 1');
      pUStmt.bind([String(ch.user_id)]);
      if (pUStmt.step()) partTgId = pUStmt.getAsObject().telegram_id;
      pUStmt.free();
    } catch {}
  }

  const alertText =
    `⚠️ <b>Ошибка публикации подборки на канал</b>\n\n` +
    `📚 <b>Подборка:</b> «${sel.header_title || sel.title}»\n` +
    `📢 <b>Канал:</b> ${ch.channel_name || targetChan} (${targetChan})\n` +
    `❌ <b>Причина:</b> <i>${errMsg}</i>\n\n` +
    `Пожалуйста, убедитесь, что бот добавлен в администраторы канала с правом публикации сообщений.`;

  if (orgTgId && partTgId && String(orgTgId) === String(partTgId)) {
    sendDeduplicatedAlert(Number(orgTgId), `sel_err_${sel.id}_${ch.id}_${orgTgId}`, alertText);
  } else {
    if (orgTgId) sendDeduplicatedAlert(Number(orgTgId), `sel_err_org_${sel.id}_${ch.id}_${orgTgId}`, alertText);
    if (partTgId) sendDeduplicatedAlert(Number(partTgId), `sel_err_part_${sel.id}_${ch.id}_${partTgId}`, alertText);
  }

  if (sel.author_id) {
    createNotificationInDb(db, {
      userId: String(sel.author_id),
      title: 'Ошибка отправки подборки на канал',
      message: `Не удалось отправить подборку «${sel.title}» на канал ${ch.channel_name || targetChan}. Причина: ${errMsg}`,
      type: 'publish',
      link: `/folders?tab=selections&selectionId=${sel.id}`,
      dedupKey: `sel_err_bell:${sel.id}:${ch.id}`
    });
  }
}

export async function processPromoSelections(db: any, now: Date, nowIso: string): Promise<void> {
  const nowMs = now.getTime();
  const activeSelectionsStmt = db.prepare(`
    SELECT * FROM promo_selections
    WHERE status IN ('recruiting', 'bot_checking', 'confirmed', 'publishing', 'published')
       OR (status != 'archived' AND id IN (SELECT selection_id FROM promo_selection_channels WHERE (post_published IS NULL OR post_published = 0) AND status = 'active'))
  `);
  const activeSelections: any[] = [];
  while (activeSelectionsStmt.step()) {
    activeSelections.push(activeSelectionsStmt.getAsObject());
  }
  activeSelectionsStmt.free();

  for (const sel of activeSelections) {
    if (sel.status === 'archived') continue;
    const schedTime = new Date(sel.scheduled_at).getTime();

    // 1. Fetch active participating channels
    const cStmt = db.prepare("SELECT * FROM promo_selection_channels WHERE selection_id = ? AND status = 'active'");
    cStmt.bind([sel.id]);
    const channels: any[] = [];
    while (cStmt.step()) {
      channels.push(cStmt.getAsObject());
    }
    cStmt.free();

    // 2. 1-hour reminder before launch (while still recruiting/bot_checking)
    const selReminderMinutes = Number(sel.reminder_before_minutes) || 60;
    const selDiffMs = schedTime - nowMs;
    if (selDiffMs <= selReminderMinutes * 60 * 1000 && selDiffMs > 0) {
      if (sel.status === 'recruiting' || sel.status === 'confirmed') {
        db.run("UPDATE promo_selections SET status = 'bot_checking', updated_at = ? WHERE id = ?", [nowIso, sel.id]);
        sel.status = 'bot_checking';
      }

      const selRemKey = `sel_rem_${sel.id}_${sel.scheduled_at || ''}`;
      if (Number(sel.reminder_sent) !== 1 && !sentPromoReminderKeys.has(selRemKey)) {
        sentPromoReminderKeys.add(selRemKey);
        sel.reminder_sent = 1;
        db.run('UPDATE promo_selections SET reminder_sent = 1, updated_at = ? WHERE id = ?', [nowIso, sel.id]);
        const canSendRem = await claimPromoReminderInPg('promo_selections', String(sel.id));
        savePgDB();

        if (canSendRem) {
          const dateReadable = formatMskDateTime(sel.scheduled_at);
          const userGroups = new Map<number, { channelNames: string[]; customTimes: string[] }>();
          for (const partRow of channels) {
            try {
              const uStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? LIMIT 1');
              uStmt.bind([String(partRow.user_id)]);
              if (uStmt.step()) {
                const tgId = Number(uStmt.getAsObject().telegram_id);
                if (tgId) {
                  if (!userGroups.has(tgId)) userGroups.set(tgId, { channelNames: [], customTimes: [] });
                  const grp = userGroups.get(tgId)!;
                  const chLabel = String(partRow.channel_name || 'Канал').trim();
                  if (!grp.channelNames.includes(chLabel)) grp.channelNames.push(chLabel);
                  if (partRow.custom_publish_time) {
                    grp.customTimes.push(`${chLabel}: ${formatMskDateTime(partRow.custom_publish_time)}`);
                  }
                }
              }
              uStmt.free();
            } catch {}
          }

          let attemptedCount = 0;
          let deliveredCount = 0;
          for (const [tgId, grp] of userGroups.entries()) {
            const userRemKey = `sel_rem_user_${sel.id}_${sel.scheduled_at || ''}_${tgId}`;
            if (sentPromoReminderKeys.has(userRemKey)) continue;
            sentPromoReminderKeys.add(userRemKey);
            attemptedCount++;

            const channelsLabel = grp.channelNames.map((n) => `«${n}»`).join(', ');
            const customNote =
              grp.customTimes.length > 0 ? `\n⏱ Индивидуальное время выхода: ${grp.customTimes.join('; ')}` : '';
            const ok = await sendPrivateTelegramNotification(
              tgId,
              `🔔 <b>Напоминание о выходе подборки «${sel.title}»</b>\n\nОбщее время публикации: ${dateReadable}.${customNote}\n\nПожалуйста, убедитесь, что бот назначен администратором ${grp.channelNames.length > 1 ? 'ваших каналов' : 'вашего канала'} ${channelsLabel}.`,
              undefined,
              {
                category: 'folders',
                title: `Напоминание о подборке «${sel.title}»`,
                dedupKey: userRemKey
              }
            ).catch(() => false);
            if (ok) {
              deliveredCount++;
            } else {
              sentPromoReminderKeys.delete(userRemKey);
            }
          }

          if (attemptedCount > 0 && deliveredCount === 0) {
            sentPromoReminderKeys.delete(selRemKey);
            sel.reminder_sent = 0;
            await resetPromoReminderInPg('promo_selections', String(sel.id), db);
          }
        }
      }
    }

    // 3. Minimum participants launch gate at scheduled_at (before entering publishing)
    const minRequired = Math.max(1, Number(sel.min_participants ?? 5));
    const isAlreadyPublishing = sel.status === 'publishing' || sel.status === 'published';
    if (!isAlreadyPublishing && Number.isFinite(schedTime) && nowMs >= schedTime) {
      if (channels.length < minRequired) {
        await postponeSelectionPromo(db, sel, channels, {
          deltaMs: SEVEN_DAYS_MS,
          reason: `На момент старта собрано ${channels.length} из минимум ${minRequired} каналов — перенос на 1 неделю`,
          nowIso
        });
        continue;
      }

      db.run("UPDATE promo_selections SET status = 'publishing', updated_at = ? WHERE id = ?", [nowIso, sel.id]);
      sel.status = 'publishing';
    }

    // Never dispatch posts before launch or while still recruiting/below min
    if (!['publishing', 'published'].includes(String(sel.status)) && nowMs < schedTime) {
      continue;
    }
    if (!['publishing', 'published'].includes(String(sel.status))) {
      continue;
    }

    // 4. Ensure selection has post_text in DB
    let postTextToSend = (sel.post_text || '').trim();
    if (!postTextToSend) {
      postTextToSend = buildUnifiedSelectionText(sel, channels);
      if (postTextToSend) {
        db.run('UPDATE promo_selections SET post_text = ? WHERE id = ?', [postTextToSend, sel.id]);
        sel.post_text = postTextToSend;
      }
    }

    // 5. Dispatch Rich post to each active channel
    const sentTargetsInSel = new Set<string>();
    for (const ch of channels) {
      const chPubStatus = Number(ch.post_published || 0);
      const targetPublishTime = ch.custom_publish_time ? new Date(ch.custom_publish_time).getTime() : schedTime;
      const selRetryKey = `sel_${sel.id}_${ch.id}`;

      if (chPubStatus === 0 && nowMs >= targetPublishTime && canAttemptPromoRetry(selRetryKey, nowMs)) {
        const targetChan = resolvePromoChannelTarget(ch);
        const normTarget = canonicalizeTelegramTarget(targetChan);
        if (normTarget && sentTargetsInSel.has(normTarget)) continue;

        const selPersistentSlot = `sel_chan:${sel.id}:${normTarget}`;
        const selClaimKey = `sel_pub_${sel.id}_${ch.id}_${sel.scheduled_at || ''}_${ch.custom_publish_time || ''}`;
        const { claimed } = await claimPromoDeliverySlot({
          table: 'promo_selection_channels',
          column: 'post_published',
          rowId: String(ch.id),
          claimKey: selClaimKey,
          persistentSlotKey: selPersistentSlot,
          entityType: 'selection',
          entityId: String(sel.id),
          channelKey: normTarget,
          db
        });
        if (!claimed) continue;
        if (normTarget) sentTargetsInSel.add(normTarget);

        await new Promise((resolve) => setTimeout(resolve, 1500));

        try {
          const parsedButtons = parseInlineButtons(sel.inline_buttons);
          const selCover = sel.image_url ? normalizeProTalkMediaUrl(String(sel.image_url).trim()) : '';

          const pubRes = await sendRichTelegramMessage(
            sel.header_title || sel.title,
            postTextToSend,
            {
              id: `sel_post_${sel.id}`,
              channel: targetChan,
              messageFormat: 'rich',
              status: 'active'
            } as any,
            {
              messageFormat: 'rich',
              attachmentType: selCover ? 'photo' : 'none',
              attachmentUrl: selCover || undefined,
              inlineButtons: parsedButtons,
              channels: [targetChan]
            }
          );

          if (pubRes && pubRes.ok) {
            clearPromoRetry(selRetryKey);
            ch.post_published = await finalizePromoDeliverySlot({
              table: 'promo_selection_channels',
              column: 'post_published',
              rowId: String(ch.id),
              claimKey: selClaimKey,
              persistentSlotKey: selPersistentSlot,
              db,
              outcome: 'ok'
            });
            ch.reject_reason = null;
          } else {
            const errMsg = pubRes?.error || 'Бот не является администратором канала';
            if (isAmbiguousNetworkTimeout(errMsg)) {
              ch.post_published = await finalizePromoDeliverySlot({
                table: 'promo_selection_channels',
                column: 'post_published',
                rowId: String(ch.id),
                claimKey: selClaimKey,
                persistentSlotKey: selPersistentSlot,
                db,
                outcome: 'ambiguous_timeout',
                errorMsg: errMsg
              });
            } else {
              recordPromoRetryFailure(selRetryKey, Date.now());
              ch.post_published = await finalizePromoDeliverySlot({
                table: 'promo_selection_channels',
                column: 'post_published',
                rowId: String(ch.id),
                claimKey: selClaimKey,
                persistentSlotKey: selPersistentSlot,
                db,
                outcome: 'failed',
                errorMsg: errMsg
              });
              ch.reject_reason = errMsg;
              await notifySelectionError(db, sel, ch, targetChan, errMsg);
            }
          }
        } catch (pubErr: any) {
          const errMsg = pubErr?.message || 'Ошибка отправки в Telegram';
          if (isAmbiguousNetworkTimeout(errMsg)) {
            ch.post_published = await finalizePromoDeliverySlot({
              table: 'promo_selection_channels',
              column: 'post_published',
              rowId: String(ch.id),
              claimKey: selClaimKey,
              persistentSlotKey: selPersistentSlot,
              db,
              outcome: 'ambiguous_timeout',
              errorMsg: errMsg
            });
          } else {
            recordPromoRetryFailure(selRetryKey, Date.now());
            ch.post_published = await finalizePromoDeliverySlot({
              table: 'promo_selection_channels',
              column: 'post_published',
              rowId: String(ch.id),
              claimKey: selClaimKey,
              persistentSlotKey: selPersistentSlot,
              db,
              outcome: 'failed',
              errorMsg: errMsg
            });
            ch.reject_reason = errMsg;
          }
        }
      }
    }

    // 6. Archive selection ONLY when all channels have finished (published or terminal-failed) AND final target time passed
    const allTargetTimes = channels.map((c) => (c.custom_publish_time ? new Date(c.custom_publish_time).getTime() : schedTime));
    const maxParticipantTime = channels.length > 0 ? Math.max(schedTime, ...allTargetTimes) : schedTime;
    const allChansFinished =
      channels.length > 0 &&
      channels.every((c) => isPromoSlotCompletedOrTerminal(c.post_published, `sel_${sel.id}_${c.id}`));

    if (allChansFinished && nowMs >= maxParticipantTime && sel.status !== 'archived') {
      db.run(
        "UPDATE promo_selections SET status = 'archived', results_collected_at = COALESCE(results_collected_at, ?), updated_at = ? WHERE id = ?",
        [nowIso, nowIso, sel.id]
      );
      sel.status = 'archived';
    }
  }

  savePgDB();
}
