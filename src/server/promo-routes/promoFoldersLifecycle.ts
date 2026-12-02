import { Router, Request, Response } from 'express';
import { getPgDB, savePgDB } from '../db/postgres';
import {
  canActorManagePromo,
  resolvePublicAppBaseUrl,
  serializeSubstitutedButtons,
  verifyBotInChannel
} from '../promo/promoHelpers';
import {
  notifyFolderReadyToParticipants,
  notifyOrganizerRecruitmentClosed,
  notifyPromoPostponed
} from '../promo/promoNotifications';
import {
  computeRecruitmentDeadlinePreset,
  isValidTelegramFolderLink,
  normalizeFolderLinkValue,
  shiftIsoByMs,
  substituteFolderLinkInText
} from '../../shared/promoLifecycle';

export const promoFoldersLifecycleRouter = Router();

promoFoldersLifecycleRouter.post('/promo-folders/:id/confirm', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const folderId = req.params.id;
    const { telegramFolderLink } = req.body;
    const cleanNewLink = String(telegramFolderLink || '').trim();

    if (!isValidTelegramFolderLink(cleanNewLink)) {
      res.status(400).json({
        error: 'Укажите корректную ссылку на папку Telegram (например https://t.me/addlist/...)'
      });
      return;
    }

    const fStmt = db.prepare('SELECT * FROM promo_folders WHERE id = ? LIMIT 1');
    fStmt.bind([folderId]);
    if (!fStmt.step()) {
      fStmt.free();
      res.status(404).json({ error: 'Папка не найдена' });
      return;
    }
    const folder: any = fStmt.getAsObject();
    fStmt.free();

    const oldLink = normalizeFolderLinkValue(folder.telegram_folder_link);
    const updatedPostText = substituteFolderLinkInText(folder.post_text, cleanNewLink, oldLink);
    const updatedRepeatPostText = substituteFolderLinkInText(folder.repeat_post_text, cleanNewLink, oldLink);
    const updatedInlineButtons = serializeSubstitutedButtons(folder.inline_buttons, cleanNewLink, oldLink);
    const updatedRepeatInlineButtons = serializeSubstitutedButtons(folder.repeat_inline_buttons, cleanNewLink, oldLink);

    const pStmt = db.prepare("SELECT * FROM promo_folder_participants WHERE folder_id = ? AND status = 'accepted'");
    pStmt.bind([folderId]);
    const participants: any[] = [];
    while (pStmt.step()) participants.push(pStmt.getAsObject());
    pStmt.free();

    for (const p of participants) {
      const chk = await verifyBotInChannel(p.channel_username || p.channel_name);
      db.run('UPDATE promo_folder_participants SET bot_verified = ? WHERE id = ?', [chk.ok ? 1 : 0, p.id]);
    }

    const nowIso = new Date().toISOString();
    db.run(
      `UPDATE promo_folders SET
        telegram_folder_link = ?, post_text = ?, repeat_post_text = ?,
        inline_buttons = ?, repeat_inline_buttons = ?,
        recruitment_closed_at = COALESCE(recruitment_closed_at, ?),
        status = 'folder_ready', updated_at = ?
      WHERE id = ?`,
      [
        cleanNewLink,
        updatedPostText,
        updatedRepeatPostText,
        updatedInlineButtons,
        updatedRepeatInlineButtons,
        nowIso,
        nowIso,
        folderId
      ]
    );

    await notifyFolderReadyToParticipants(db, folder, participants, cleanNewLink, resolvePublicAppBaseUrl(req));

    savePgDB();
    res.json({ success: true, verifiedCount: participants.length, status: 'folder_ready' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoFoldersLifecycleRouter.post('/promo-folders/:id/close-recruitment', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const folderId = req.params.id;
    const actorUserId = String(req.body?.userId || req.headers['x-user-id'] || '').trim();

    const fStmt = db.prepare('SELECT * FROM promo_folders WHERE id = ? LIMIT 1');
    fStmt.bind([folderId]);
    if (!fStmt.step()) {
      fStmt.free();
      res.status(404).json({ error: 'Папка не найдена' });
      return;
    }
    const folder: any = fStmt.getAsObject();
    fStmt.free();

    if (actorUserId && !canActorManagePromo(db, actorUserId, folder)) {
      res.status(403).json({ error: 'Только организатор может завершить набор в папку' });
      return;
    }

    if (['folder_ready', 'publishing', 'published', 'archived'].includes(String(folder.status || ''))) {
      res.status(400).json({ error: 'Набор в эту папку уже закрыт или папка уже готова' });
      return;
    }

    const pStmt = db.prepare("SELECT * FROM promo_folder_participants WHERE folder_id = ? AND status = 'accepted' ORDER BY joined_at ASC");
    pStmt.bind([folderId]);
    const acceptedParticipants: any[] = [];
    while (pStmt.step()) acceptedParticipants.push(pStmt.getAsObject());
    pStmt.free();

    const minRequired = Math.max(1, Number(folder.min_participants ?? 10));
    if (acceptedParticipants.length < minRequired) {
      res.status(400).json({
        error: `Нельзя завершить набор вручную: одобрено ${acceptedParticipants.length} из минимум ${minRequired} каналов (включая спонсоров). Вы можете перенести папку на 1 неделю или удалить её.`,
        needsRescheduleOrDelete: true,
        acceptedCount: acceptedParticipants.length,
        minParticipants: minRequired
      });
      return;
    }

    const nowIso = new Date().toISOString();
    db.run(
      `UPDATE promo_folders SET
        status = 'recruitment_closed', recruitment_closed_at = ?, recruitment_closed_notified = 1, updated_at = ?
      WHERE id = ?`,
      [nowIso, nowIso, folderId]
    );

    await notifyOrganizerRecruitmentClosed(db, folder, acceptedParticipants, resolvePublicAppBaseUrl(req));

    savePgDB();
    res.json({
      success: true,
      status: 'recruitment_closed',
      acceptedCount: acceptedParticipants.length,
      minParticipants: minRequired
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoFoldersLifecycleRouter.post('/promo-folders/:id/reopen-recruitment', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const folderId = req.params.id;
    const actorUserId = String(req.body?.userId || req.headers['x-user-id'] || '').trim();

    const fStmt = db.prepare('SELECT * FROM promo_folders WHERE id = ? LIMIT 1');
    fStmt.bind([folderId]);
    if (!fStmt.step()) {
      fStmt.free();
      res.status(404).json({ error: 'Папка не найдена' });
      return;
    }
    const folder: any = fStmt.getAsObject();
    fStmt.free();

    if (actorUserId && !canActorManagePromo(db, actorUserId, folder)) {
      res.status(403).json({ error: 'Только организатор может возобновить набор' });
      return;
    }
    if (folder.status !== 'recruitment_closed') {
      res.status(400).json({ error: 'Возобновить набор можно только со статуса «Набор окончен»' });
      return;
    }
    if (new Date(folder.scheduled_at).getTime() <= Date.now()) {
      res.status(400).json({ error: 'Время публикации уже наступило — перенесите дату папки' });
      return;
    }

    const nowIso = new Date().toISOString();
    db.run(
      `UPDATE promo_folders SET
        status = 'recruiting', recruitment_closed_at = NULL, recruitment_closed_notified = 0, updated_at = ?
      WHERE id = ?`,
      [nowIso, folderId]
    );

    savePgDB();
    res.json({ success: true, status: 'recruiting' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoFoldersLifecycleRouter.post('/promo-folders/:id/postpone-week', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const folderId = req.params.id;
    const actorUserId = String(req.body?.userId || req.headers['x-user-id'] || '').trim();

    const fStmt = db.prepare('SELECT * FROM promo_folders WHERE id = ? LIMIT 1');
    fStmt.bind([folderId]);
    if (!fStmt.step()) {
      fStmt.free();
      res.status(404).json({ error: 'Папка не найдена' });
      return;
    }
    const folder: any = fStmt.getAsObject();
    fStmt.free();

    if (actorUserId && !canActorManagePromo(db, actorUserId, folder)) {
      res.status(403).json({ error: 'Только организатор может перенести папку' });
      return;
    }

    const sevenDaysMs = 7 * 24 * 3600 * 1000;
    const nowIso = new Date().toISOString();
    const newScheduledAt = shiftIsoByMs(folder.scheduled_at, sevenDaysMs) || new Date(Date.now() + sevenDaysMs).toISOString();
    const newRepeatScheduledAt = folder.repeat_scheduled_at ? shiftIsoByMs(folder.repeat_scheduled_at, sevenDaysMs) : null;
    const newDeadlineAt = folder.recruitment_deadline_at
      ? shiftIsoByMs(folder.recruitment_deadline_at, sevenDaysMs)
      : computeRecruitmentDeadlinePreset(newScheduledAt, 3);
    const reason = 'Перенос на 1 неделю (+7 дней) организатором';

    db.run(
      `UPDATE promo_folders SET
        scheduled_at = ?, repeat_scheduled_at = ?, recruitment_deadline_at = ?,
        recruitment_closed_at = NULL, recruitment_closed_notified = 0, reminder_sent = 0,
        status = 'recruiting', last_reschedule_reason = ?, last_reschedule_at = ?, updated_at = ?
      WHERE id = ?`,
      [newScheduledAt, newRepeatScheduledAt, newDeadlineAt, reason, nowIso, nowIso, folderId]
    );
    db.run(
      'UPDATE promo_folder_participants SET post_published = 0, repeat_post_published = 0, reject_reason = NULL WHERE folder_id = ?',
      [folderId]
    );

    const pStmt = db.prepare("SELECT * FROM promo_folder_participants WHERE folder_id = ? AND status = 'accepted'");
    pStmt.bind([folderId]);
    const acceptedParticipants: any[] = [];
    while (pStmt.step()) acceptedParticipants.push(pStmt.getAsObject());
    pStmt.free();

    await notifyPromoPostponed(db, {
      type: 'folder',
      item: folder,
      participants: acceptedParticipants,
      reason,
      newScheduledAt,
      newDeadlineAt,
      notifyParticipants: true,
      baseUrl: resolvePublicAppBaseUrl(req)
    });

    savePgDB();
    res.json({ success: true, scheduledAt: newScheduledAt, recruitmentDeadlineAt: newDeadlineAt });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
