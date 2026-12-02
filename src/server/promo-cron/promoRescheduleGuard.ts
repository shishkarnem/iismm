import { notifyOrganizerRecruitmentClosed, notifyPromoPostponed } from '../promo/promoNotifications';
import { computeRecruitmentDeadlinePreset, shiftIsoByMs } from '../../shared/promoLifecycle';
import { clearRetryKeysForPrefix } from './promoDeliveryLock';

export async function postponeFolderPromo(
  db: any,
  folder: any,
  participants: any[],
  params: {
    deltaMs: number;
    reason: string;
    resetStatusToRecruiting: boolean;
    notifyParticipants: boolean;
    nowIso: string;
  }
): Promise<{ newScheduledAt: string; newDeadlineAt: string | null }> {
  const { deltaMs, reason, resetStatusToRecruiting, notifyParticipants, nowIso } = params;
  const newScheduledAt =
    shiftIsoByMs(folder.scheduled_at, deltaMs) || new Date(Date.now() + deltaMs).toISOString();
  const newRepeatScheduledAt = folder.repeat_scheduled_at ? shiftIsoByMs(folder.repeat_scheduled_at, deltaMs) : null;
  const newDeadlineAt = resetStatusToRecruiting
    ? folder.recruitment_deadline_at
      ? shiftIsoByMs(folder.recruitment_deadline_at, deltaMs)
      : computeRecruitmentDeadlinePreset(newScheduledAt, 3)
    : folder.recruitment_deadline_at || null;

  const nextStatus = resetStatusToRecruiting ? 'recruiting' : folder.status === 'recruiting' || folder.status === 'bot_checking' ? 'recruitment_closed' : folder.status;
  const nextClosedAt = resetStatusToRecruiting ? null : folder.recruitment_closed_at || nowIso;
  const nextClosedNotified = resetStatusToRecruiting ? 0 : Number(folder.recruitment_closed_notified || 1);

  db.run(
    `UPDATE promo_folders SET
      scheduled_at = ?,
      repeat_scheduled_at = ?,
      recruitment_deadline_at = ?,
      recruitment_closed_at = ?,
      recruitment_closed_notified = ?,
      reminder_sent = 0,
      status = ?,
      last_reschedule_reason = ?,
      last_reschedule_at = ?,
      updated_at = ?
    WHERE id = ?`,
    [
      newScheduledAt,
      newRepeatScheduledAt,
      newDeadlineAt,
      nextClosedAt,
      nextClosedNotified,
      nextStatus,
      reason,
      nowIso,
      nowIso,
      folder.id
    ]
  );

  db.run(
    'UPDATE promo_folder_participants SET post_published = 0, repeat_post_published = 0, reject_reason = NULL WHERE folder_id = ?',
    [folder.id]
  );

  folder.scheduled_at = newScheduledAt;
  folder.repeat_scheduled_at = newRepeatScheduledAt;
  folder.recruitment_deadline_at = newDeadlineAt;
  folder.recruitment_closed_at = nextClosedAt;
  folder.recruitment_closed_notified = nextClosedNotified;
  folder.reminder_sent = 0;
  folder.status = nextStatus;

  clearRetryKeysForPrefix(`fld_main_${folder.id}_`);
  clearRetryKeysForPrefix(`fld_repeat_${folder.id}_`);

  await notifyPromoPostponed(db, {
    type: 'folder',
    item: folder,
    participants,
    reason,
    newScheduledAt,
    newDeadlineAt: resetStatusToRecruiting ? newDeadlineAt : null,
    notifyParticipants
  });

  return { newScheduledAt, newDeadlineAt };
}

export async function postponeSelectionPromo(
  db: any,
  selection: any,
  channels: any[],
  params: {
    deltaMs: number;
    reason: string;
    nowIso: string;
  }
): Promise<string> {
  const { deltaMs, reason, nowIso } = params;
  const newScheduledAt =
    shiftIsoByMs(selection.scheduled_at, deltaMs) || new Date(Date.now() + deltaMs).toISOString();

  db.run(
    `UPDATE promo_selections SET
      scheduled_at = ?,
      reminder_sent = 0,
      status = 'recruiting',
      last_reschedule_reason = ?,
      last_reschedule_at = ?,
      updated_at = ?
    WHERE id = ?`,
    [newScheduledAt, reason, nowIso, nowIso, selection.id]
  );
  db.run('UPDATE promo_selection_channels SET post_published = 0, reject_reason = NULL WHERE selection_id = ?', [
    selection.id
  ]);

  selection.scheduled_at = newScheduledAt;
  selection.reminder_sent = 0;
  selection.status = 'recruiting';

  clearRetryKeysForPrefix(`sel_${selection.id}_`);

  await notifyPromoPostponed(db, {
    type: 'selection',
    item: selection,
    participants: channels,
    reason,
    newScheduledAt,
    notifyParticipants: true
  });

  return newScheduledAt;
}

export async function evaluateFolderRecruitmentDeadline(
  db: any,
  folder: any,
  acceptedParticipants: any[],
  nowMs: number,
  nowIso: string
): Promise<'unchanged' | 'closed' | 'postponed_week'> {
  if (!['recruiting', 'bot_checking'].includes(String(folder.status || 'recruiting'))) {
    return 'unchanged';
  }
  const effectiveDeadlineIso =
    folder.recruitment_deadline_at || computeRecruitmentDeadlinePreset(folder.scheduled_at, 3);
  const deadlineMs = new Date(effectiveDeadlineIso).getTime();
  if (!Number.isFinite(deadlineMs) || nowMs < deadlineMs) {
    return 'unchanged';
  }

  const minRequired = Math.max(1, Number(folder.min_participants ?? 10));
  if (acceptedParticipants.length < minRequired) {
    await postponeFolderPromo(db, folder, acceptedParticipants, {
      deltaMs: 7 * 24 * 3600 * 1000,
      reason: `На момент завершения набора собрано ${acceptedParticipants.length} из минимум ${minRequired} каналов — перенос на 1 неделю`,
      resetStatusToRecruiting: true,
      notifyParticipants: true,
      nowIso
    });
    return 'postponed_week';
  }

  db.run(
    `UPDATE promo_folders SET
      status = 'recruitment_closed',
      recruitment_closed_at = COALESCE(recruitment_closed_at, ?),
      recruitment_closed_notified = 1,
      updated_at = ?
    WHERE id = ?`,
    [nowIso, nowIso, folder.id]
  );
  folder.status = 'recruitment_closed';
  folder.recruitment_closed_at = folder.recruitment_closed_at || nowIso;
  folder.recruitment_closed_notified = 1;

  await notifyOrganizerRecruitmentClosed(db, folder, acceptedParticipants);
  return 'closed';
}
