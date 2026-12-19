import { sendPromptToTelegram, sendPrivateTelegramNotification, buildReplyMarkup } from '../telegram';
import { createNotificationInDb } from '../db/notificationsTable';
import { savePgDB } from '../db/postgres';
import { canonicalizeTelegramTarget } from '../telegram/publishDedupGuard';
import { isValidTelegramFolderLink } from '../../shared/promoLifecycle';
import { formatMskDateTime } from '../promo/promoHelpers';
import { notifyOrganizerRecruitmentClosed } from '../promo/promoNotifications';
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
import {
  buildUnifiedFolderText,
  parseJsonStringArray,
  prepareFolderDispatchPayload,
  resolvePromoChannelTarget
} from './promoPostBuilders';
import { evaluateFolderRecruitmentDeadline, postponeFolderPromo } from './promoRescheduleGuard';

const ONE_DAY_MS = 24 * 3600 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 3600 * 1000;

async function notifyFolderDispatchError(db: any, folder: any, p: any, channelTarget: string, errMsg: string): Promise<void> {
  let orgTgId: any = folder.author_telegram_id;
  if (!orgTgId && folder.author_id) {
    try {
      const uStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? LIMIT 1');
      uStmt.bind([String(folder.author_id)]);
      if (uStmt.step()) orgTgId = uStmt.getAsObject().telegram_id;
      uStmt.free();
    } catch {}
  }

  let partTgId: any = null;
  if (p.user_id) {
    try {
      const pUStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? LIMIT 1');
      pUStmt.bind([String(p.user_id)]);
      if (pUStmt.step()) partTgId = pUStmt.getAsObject().telegram_id;
      pUStmt.free();
    } catch {}
  }

  const alertText =
    `⚠️ <b>Ошибка публикации папки на канал</b>\n\n` +
    `📁 <b>Папка:</b> «${folder.title}»\n` +
    `📢 <b>Канал:</b> ${p.channel_name || channelTarget} (${channelTarget})\n` +
    `❌ <b>Причина:</b> <i>${errMsg}</i>\n\n` +
    `Пожалуйста, убедитесь, что бот добавлен в администраторы канала с правом публикации сообщений.`;

  if (orgTgId && partTgId && String(orgTgId) === String(partTgId)) {
    sendDeduplicatedAlert(Number(orgTgId), `fld_err_${folder.id}_${p.id}_${orgTgId}`, alertText);
  } else {
    if (orgTgId) sendDeduplicatedAlert(Number(orgTgId), `fld_err_org_${folder.id}_${p.id}_${orgTgId}`, alertText);
    if (partTgId) sendDeduplicatedAlert(Number(partTgId), `fld_err_part_${folder.id}_${p.id}_${partTgId}`, alertText);
  }

  if (folder.author_id) {
    createNotificationInDb(db, {
      userId: String(folder.author_id),
      title: 'Ошибка отправки папки на канал',
      message: `Не удалось отправить папку «${folder.title}» на канал ${p.channel_name || channelTarget}. Причина: ${errMsg}`,
      type: 'publish',
      link: `/folders?tab=folders&folderId=${folder.id}`,
      dedupKey: `fld_err_bell:${folder.id}:${p.id}`
    });
  }
}

async function sendFolderLaunchReminders(db: any, folder: any, participants: any[], nowMs: number, nowIso: string): Promise<void> {
  const scheduledTime = new Date(folder.scheduled_at).getTime();
  const reminderMinutes = Number(folder.reminder_before_minutes) || 60;
  const diffMs = scheduledTime - nowMs;
  const fldRemKey = `fld_rem_${folder.id}_${folder.scheduled_at || ''}`;

  if (diffMs > reminderMinutes * 60 * 1000 || diffMs <= 0) return;
  if (Number(folder.reminder_sent) === 1 || sentPromoReminderKeys.has(fldRemKey)) return;

  sentPromoReminderKeys.add(fldRemKey);
  folder.reminder_sent = 1;
  db.run('UPDATE promo_folders SET reminder_sent = 1, updated_at = ? WHERE id = ?', [nowIso, folder.id]);
  const canSendFldRem = await claimPromoReminderInPg('promo_folders', String(folder.id));
  savePgDB();
  if (!canSendFldRem) return;

  const dateReadable = formatMskDateTime(folder.scheduled_at);
  const reminderButtons: any[] = [];
  if (isValidTelegramFolderLink(folder.telegram_folder_link)) {
    reminderButtons.push([{ text: '📁 Ссылка на инвайт папки', url: String(folder.telegram_folder_link).trim() }]);
  }
  if (folder.author_username) {
    const orgClean = String(folder.author_username).replace(/^@/, '');
    reminderButtons.push([{ text: '👤 Организатор папки', url: `https://t.me/${orgClean}` }]);
  }
  reminderButtons.push([{ text: '🔔 Отписаться от напоминания', callback_data: 'unsub_reminder' }]);
  const replyMarkup = buildReplyMarkup(reminderButtons);

  const userGroups = new Map<number, { channelNames: string[]; notes: string[] }>();
  for (const p of participants) {
    try {
      const uStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? LIMIT 1');
      uStmt.bind([p.user_id]);
      if (uStmt.step()) {
        const tgId = Number(uStmt.getAsObject().telegram_id);
        if (tgId) {
          if (!userGroups.has(tgId)) userGroups.set(tgId, { channelNames: [], notes: [] });
          const grp = userGroups.get(tgId)!;
          const chLabel = String(p.channel_name || 'Канал').trim();
          if (!grp.channelNames.includes(chLabel)) grp.channelNames.push(chLabel);
          if (p.custom_publish_time) {
            grp.notes.push(`⏱ Индивидуальное время (${chLabel}): ${formatMskDateTime(p.custom_publish_time)}`);
          }
          if (p.is_sponsor === 1) {
            grp.notes.push(
              `⭐ Статус: Спонсор${p.sponsor_skip_posting === 1 ? ' (публикация на ваш канал отключена)' : ''}`
            );
          }
        }
      }
      uStmt.free();
    } catch {}
  }

  let attemptedCount = 0;
  let deliveredCount = 0;
  for (const [tgId, grp] of userGroups.entries()) {
    const userRemKey = `fld_rem_user_${folder.id}_${folder.scheduled_at || ''}_${tgId}`;
    if (sentPromoReminderKeys.has(userRemKey)) continue;
    sentPromoReminderKeys.add(userRemKey);
    attemptedCount++;

    const channelsLabel = grp.channelNames.map((n) => `«${n}»`).join(', ');
    const notesText = grp.notes.length > 0 ? `\n${grp.notes.join('\n')}` : '';

    const ok = await sendPrivateTelegramNotification(
      tgId,
      `🔔 <b>Напоминание о выходе папки «${folder.title}»</b>\n\nОбщее время публикации: ${dateReadable}.${notesText}\n\nПожалуйста, убедитесь, что бот назначен администратором ${grp.channelNames.length > 1 ? 'ваших каналов' : 'вашего канала'} ${channelsLabel}.`,
      replyMarkup,
      {
        category: 'folders',
        title: `Напоминание о папке «${folder.title}»`,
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
    sentPromoReminderKeys.delete(fldRemKey);
    folder.reminder_sent = 0;
    await resetPromoReminderInPg('promo_folders', String(folder.id), db);
  }
}

export async function processPromoFolders(db: any, now: Date, nowIso: string): Promise<void> {
  const nowMs = now.getTime();
  const activeFoldersStmt = db.prepare("SELECT * FROM promo_folders WHERE status != 'archived'");
  const activeFolders: any[] = [];
  while (activeFoldersStmt.step()) {
    activeFolders.push(activeFoldersStmt.getAsObject());
  }
  activeFoldersStmt.free();

  for (const folder of activeFolders) {
    // Load all accepted participants (including sponsors — sponsors count toward min_participants!)
    const pStmt = db.prepare("SELECT * FROM promo_folder_participants WHERE folder_id = ? AND status = 'accepted'");
    pStmt.bind([folder.id]);
    const participants: any[] = [];
    while (pStmt.step()) {
      participants.push(pStmt.getAsObject());
    }
    pStmt.free();

    // 1. Evaluate recruitment deadline for folders still in recruiting / bot_checking
    if (['recruiting', 'bot_checking'].includes(String(folder.status || 'recruiting'))) {
      const outcome = await evaluateFolderRecruitmentDeadline(db, folder, participants, nowMs, nowIso);
      if (outcome === 'postponed_week') {
        continue;
      }
    }

    // 2. Send 1-hour reminder before scheduled_at
    if (['recruiting', 'bot_checking', 'recruitment_closed', 'folder_ready', 'confirmed'].includes(String(folder.status))) {
      await sendFolderLaunchReminders(db, folder, participants, nowMs, nowIso);
    }

    // 3. Launch gate at scheduled_at
    const schedMs = new Date(folder.scheduled_at).getTime();
    const isAlreadyPublishing = folder.status === 'publishing' || folder.status === 'published';
    const minRequired = Math.max(1, Number(folder.min_participants ?? 10));

    if (!isAlreadyPublishing && Number.isFinite(schedMs) && nowMs >= schedMs) {
      if (participants.length < minRequired) {
        await postponeFolderPromo(db, folder, participants, {
          deltaMs: SEVEN_DAYS_MS,
          reason: `На момент старта собрано ${participants.length} из минимум ${minRequired} каналов — перенос на 1 неделю`,
          resetStatusToRecruiting: true,
          notifyParticipants: true,
          nowIso
        });
        continue;
      }

      const hasValidLink = isValidTelegramFolderLink(folder.telegram_folder_link);
      const isReadyStatus = ['folder_ready', 'confirmed', 'publishing', 'published'].includes(String(folder.status));

      if (!hasValidLink || !isReadyStatus) {
        if (Number(folder.recruitment_closed_notified || 0) !== 1) {
          db.run(
            "UPDATE promo_folders SET status = 'recruitment_closed', recruitment_closed_at = COALESCE(recruitment_closed_at, ?), recruitment_closed_notified = 1, updated_at = ? WHERE id = ?",
            [nowIso, nowIso, folder.id]
          );
          folder.status = 'recruitment_closed';
          folder.recruitment_closed_notified = 1;
          await notifyOrganizerRecruitmentClosed(db, folder, participants);
        }

        await postponeFolderPromo(db, folder, participants, {
          deltaMs: ONE_DAY_MS,
          reason: 'Организатор ещё не добавил ссылку на папку Telegram — перенос публикации на 24 часа',
          resetStatusToRecruiting: false,
          notifyParticipants: true,
          nowIso
        });
        continue;
      }

      // Both minimum participants and valid link exist — transition to publishing
      db.run("UPDATE promo_folders SET status = 'publishing', updated_at = ? WHERE id = ?", [nowIso, folder.id]);
      folder.status = 'publishing';
    }

    // Only dispatch channel posts once status entered publishing/published AND valid link is present
    if (!['publishing', 'published'].includes(String(folder.status))) {
      continue;
    }

    let folderPostText = (folder.post_text || '').trim();
    if (!folderPostText) {
      folderPostText = buildUnifiedFolderText(folder);
      if (folderPostText) {
        db.run('UPDATE promo_folders SET post_text = ? WHERE id = ?', [folderPostText, folder.id]);
        folder.post_text = folderPostText;
      }
    }

    const mainPayload = prepareFolderDispatchPayload(folder, false, folderPostText);
    const repeatPayload = prepareFolderDispatchPayload(folder, true, folderPostText);

    const sentTargetsInFolder = new Set<string>();
    const sentTargetsInFolderRepeat = new Set<string>();

    for (const p of participants) {
      if (p.is_sponsor === 1 && p.sponsor_skip_posting === 1) {
        continue;
      }

      const targetPublishTime = p.custom_publish_time ? new Date(p.custom_publish_time).getTime() : schedMs;
      const mainPubStatus = Number(p.post_published || 0);
      const fldRetryKey = `fld_main_${folder.id}_${p.id}`;

      if (mainPubStatus === 0 && nowMs >= targetPublishTime && canAttemptPromoRetry(fldRetryKey, nowMs)) {
        const channelTarget = resolvePromoChannelTarget(p);
        const normTarget = canonicalizeTelegramTarget(channelTarget);
        if (normTarget && sentTargetsInFolder.has(normTarget)) continue;

        const fldPersistentSlot = `fld_main_chan:${folder.id}:${normTarget}`;
        const fldClaimKey = `fld_main_pub_${folder.id}_${p.id}_${folder.scheduled_at || ''}_${p.custom_publish_time || ''}`;
        const { claimed } = await claimPromoDeliverySlot({
          table: 'promo_folder_participants',
          column: 'post_published',
          rowId: String(p.id),
          claimKey: fldClaimKey,
          persistentSlotKey: fldPersistentSlot,
          entityType: 'folder',
          entityId: String(folder.id),
          channelKey: normTarget,
          db
        });
        if (claimed) {
          if (normTarget) sentTargetsInFolder.add(normTarget);
          await new Promise((resolve) => setTimeout(resolve, 1500));

          try {
            const folderFormat: 'v2' | 'rich' = folder.message_format === 'v2' ? 'v2' : 'rich';
            const parsedAttUrls = parseJsonStringArray(folder.attachment_urls);
            const resolvedAttType =
              folder.attachment_type && folder.attachment_type !== 'none'
                ? folder.attachment_type
                : parsedAttUrls.length > 1
                  ? 'album'
                  : parsedAttUrls[0] || folder.image_url
                    ? 'photo'
                    : 'none';
            const resolvedAttUrl = parsedAttUrls[0] || folder.image_url || undefined;

            const pubRes = await sendPromptToTelegram(
              folder.title,
              mainPayload.text,
              {
                id: `folder_post_${folder.id}`,
                channel: channelTarget,
                messageFormat: folderFormat,
                audioFormat: folder.audio_format || (resolvedAttType === 'voice' ? 'voice' : 'audio'),
                status: 'active'
              } as any,
              {
                messageFormat: folderFormat,
                attachmentType: resolvedAttType as any,
                audioFormat: folder.audio_format || (resolvedAttType === 'voice' ? 'voice' : 'audio'),
                attachmentUrl: resolvedAttUrl,
                attachmentUrls: parsedAttUrls.length > 0 ? parsedAttUrls : undefined,
                inlineButtons: mainPayload.buttons,
                channels: [channelTarget]
              }
            );

            if (pubRes && pubRes.ok) {
              clearPromoRetry(fldRetryKey);
              p.post_published = await finalizePromoDeliverySlot({
                table: 'promo_folder_participants',
                column: 'post_published',
                rowId: String(p.id),
                claimKey: fldClaimKey,
                persistentSlotKey: fldPersistentSlot,
                db,
                outcome: 'ok'
              });
              p.reject_reason = null;
            } else {
              const errMsg = pubRes?.error || 'Бот не является администратором канала';
              if (isAmbiguousNetworkTimeout(errMsg)) {
                p.post_published = await finalizePromoDeliverySlot({
                  table: 'promo_folder_participants',
                  column: 'post_published',
                  rowId: String(p.id),
                  claimKey: fldClaimKey,
                  persistentSlotKey: fldPersistentSlot,
                  db,
                  outcome: 'ambiguous_timeout',
                  errorMsg: errMsg
                });
              } else {
                recordPromoRetryFailure(fldRetryKey, Date.now());
                p.post_published = await finalizePromoDeliverySlot({
                  table: 'promo_folder_participants',
                  column: 'post_published',
                  rowId: String(p.id),
                  claimKey: fldClaimKey,
                  persistentSlotKey: fldPersistentSlot,
                  db,
                  outcome: 'failed',
                  errorMsg: errMsg
                });
                p.reject_reason = errMsg;
                await notifyFolderDispatchError(db, folder, p, channelTarget, errMsg);
              }
            }
          } catch (pubErr: any) {
            const errMsg = pubErr?.message || 'Ошибка отправки в Telegram';
            if (isAmbiguousNetworkTimeout(errMsg)) {
              p.post_published = await finalizePromoDeliverySlot({
                table: 'promo_folder_participants',
                column: 'post_published',
                rowId: String(p.id),
                claimKey: fldClaimKey,
                persistentSlotKey: fldPersistentSlot,
                db,
                outcome: 'ambiguous_timeout',
                errorMsg: errMsg
              });
            } else {
              recordPromoRetryFailure(fldRetryKey, Date.now());
              p.post_published = await finalizePromoDeliverySlot({
                table: 'promo_folder_participants',
                column: 'post_published',
                rowId: String(p.id),
                claimKey: fldClaimKey,
                persistentSlotKey: fldPersistentSlot,
                db,
                outcome: 'failed',
                errorMsg: errMsg
              });
              p.reject_reason = errMsg;
            }
          }
        }
      }

      // Repeat post dispatch
      if (folder.repeat_post_enabled === 1 && folder.repeat_scheduled_at) {
        const targetRepeatTime = p.custom_repeat_publish_time
          ? new Date(p.custom_repeat_publish_time).getTime()
          : new Date(folder.repeat_scheduled_at).getTime();
        const repeatPubStatus = Number(p.repeat_post_published || 0);
        const repeatRetryKey = `fld_repeat_${folder.id}_${p.id}`;

        if (repeatPubStatus === 0 && nowMs >= targetRepeatTime && canAttemptPromoRetry(repeatRetryKey, nowMs)) {
          const channelTarget = resolvePromoChannelTarget(p);
          const normRepeatTarget = canonicalizeTelegramTarget(channelTarget);
          if (normRepeatTarget && sentTargetsInFolderRepeat.has(normRepeatTarget)) continue;

          const repeatPersistentSlot = `fld_rep_chan:${folder.id}:${normRepeatTarget}`;
          const repeatClaimKey = `fld_rep_pub_${folder.id}_${p.id}_${folder.repeat_scheduled_at || ''}_${p.custom_repeat_publish_time || ''}`;
          const { claimed: claimedRep } = await claimPromoDeliverySlot({
            table: 'promo_folder_participants',
            column: 'repeat_post_published',
            rowId: String(p.id),
            claimKey: repeatClaimKey,
            persistentSlotKey: repeatPersistentSlot,
            entityType: 'folder_repeat',
            entityId: String(folder.id),
            channelKey: normRepeatTarget,
            db
          });
          if (!claimedRep) continue;
          if (normRepeatTarget) sentTargetsInFolderRepeat.add(normRepeatTarget);

          await new Promise((resolve) => setTimeout(resolve, 1500));

          try {
            const repeatFormat: 'v2' | 'rich' =
              (folder.repeat_message_format || folder.message_format) === 'v2' ? 'v2' : 'rich';
            const parsedRepeatAttUrls = parseJsonStringArray(folder.repeat_attachment_urls);
            const resolvedRepeatAttType =
              folder.repeat_attachment_type && folder.repeat_attachment_type !== 'none'
                ? folder.repeat_attachment_type
                : parsedRepeatAttUrls.length > 1
                  ? 'album'
                  : parsedRepeatAttUrls[0] || folder.repeat_image_url || folder.image_url
                    ? 'photo'
                    : 'none';
            const resolvedRepeatAttUrl = parsedRepeatAttUrls[0] || folder.repeat_image_url || folder.image_url || undefined;

            const repeatRes = await sendPromptToTelegram(
              folder.title,
              repeatPayload.text,
              {
                id: `folder_repeat_${folder.id}`,
                channel: channelTarget,
                messageFormat: repeatFormat,
                audioFormat: folder.audio_format || (resolvedRepeatAttType === 'voice' ? 'voice' : 'audio'),
                status: 'active'
              } as any,
              {
                messageFormat: repeatFormat,
                attachmentType: resolvedRepeatAttType as any,
                audioFormat: folder.audio_format || (resolvedRepeatAttType === 'voice' ? 'voice' : 'audio'),
                attachmentUrl: resolvedRepeatAttUrl,
                attachmentUrls: parsedRepeatAttUrls.length > 0 ? parsedRepeatAttUrls : undefined,
                inlineButtons: repeatPayload.buttons,
                channels: [channelTarget]
              }
            );

            if (repeatRes && repeatRes.ok) {
              clearPromoRetry(repeatRetryKey);
              p.repeat_post_published = await finalizePromoDeliverySlot({
                table: 'promo_folder_participants',
                column: 'repeat_post_published',
                rowId: String(p.id),
                claimKey: repeatClaimKey,
                persistentSlotKey: repeatPersistentSlot,
                db,
                outcome: 'ok'
              });
            } else {
              const errMsg = repeatRes?.error || 'Ошибка отправки повторного поста папки';
              if (isAmbiguousNetworkTimeout(errMsg)) {
                p.repeat_post_published = await finalizePromoDeliverySlot({
                  table: 'promo_folder_participants',
                  column: 'repeat_post_published',
                  rowId: String(p.id),
                  claimKey: repeatClaimKey,
                  persistentSlotKey: repeatPersistentSlot,
                  db,
                  outcome: 'ambiguous_timeout',
                  errorMsg: errMsg
                });
              } else {
                recordPromoRetryFailure(repeatRetryKey, Date.now());
                p.repeat_post_published = await finalizePromoDeliverySlot({
                  table: 'promo_folder_participants',
                  column: 'repeat_post_published',
                  rowId: String(p.id),
                  claimKey: repeatClaimKey,
                  persistentSlotKey: repeatPersistentSlot,
                  db,
                  outcome: 'failed',
                  errorMsg: errMsg
                });
                p.reject_reason = errMsg;
              }
            }
          } catch (repeatErr: any) {
            const errMsg = repeatErr?.message || 'Ошибка отправки repeat поста в Telegram';
            if (isAmbiguousNetworkTimeout(errMsg)) {
              p.repeat_post_published = await finalizePromoDeliverySlot({
                table: 'promo_folder_participants',
                column: 'repeat_post_published',
                rowId: String(p.id),
                claimKey: repeatClaimKey,
                persistentSlotKey: repeatPersistentSlot,
                db,
                outcome: 'ambiguous_timeout',
                errorMsg: errMsg
              });
            } else {
              recordPromoRetryFailure(repeatRetryKey, Date.now());
              p.repeat_post_published = await finalizePromoDeliverySlot({
                table: 'promo_folder_participants',
                column: 'repeat_post_published',
                rowId: String(p.id),
                claimKey: repeatClaimKey,
                persistentSlotKey: repeatPersistentSlot,
                db,
                outcome: 'failed',
                errorMsg: errMsg
              });
            }
          }
        }
      }
    }

    // 4. Archive ONLY when all non-skipped accepted participants completed (or terminal-failed) all scheduled posts
    const repeatSchedMs =
      folder.repeat_post_enabled === 1 && folder.repeat_scheduled_at ? new Date(folder.repeat_scheduled_at).getTime() : 0;
    const activePostingParts = participants.filter((p: any) => !(p.is_sponsor === 1 && p.sponsor_skip_posting === 1));
    const participantTimes = activePostingParts.map((p: any) => {
      const t1 = p.custom_publish_time ? new Date(p.custom_publish_time).getTime() : schedMs;
      const t2 =
        folder.repeat_post_enabled === 1 && p.custom_repeat_publish_time
          ? new Date(p.custom_repeat_publish_time).getTime()
          : repeatSchedMs;
      return Math.max(t1, t2);
    });
    const finalTime = Math.max(schedMs, repeatSchedMs, ...participantTimes);

    const allPartsFinished =
      activePostingParts.length === 0 ||
      activePostingParts.every((p: any) => {
        const mainDone = isPromoSlotCompletedOrTerminal(p.post_published, `fld_main_${folder.id}_${p.id}`);
        if (!mainDone) return false;
        if (folder.repeat_post_enabled !== 1) return true;
        return isPromoSlotCompletedOrTerminal(p.repeat_post_published, `fld_repeat_${folder.id}_${p.id}`);
      });

    if (allPartsFinished && nowMs >= finalTime && folder.status !== 'archived') {
      db.run("UPDATE promo_folders SET status = 'archived', updated_at = ? WHERE id = ?", [nowIso, folder.id]);
      folder.status = 'archived';
    }
  }

  savePgDB();
}
