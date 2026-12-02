import { Router, Request, Response } from 'express';
import { getPgDB, savePgDB } from '../db/postgres';
import { createNotificationInDb } from '../db/notificationsTable';
import { addTransactionWithBalanceUpdate } from '../db/transactionsTable';
import { sendPrivateTelegramNotification } from '../telegram';
import { getPricingConfig } from '../pricing/pricingService';
import { formatIirkyCount } from '../../shared/pricingConfig';
import {
  canActorManagePromo,
  formatMskDateTime,
  formatPubDate,
  resolvePublicAppBaseUrl,
  verifyBotInChannel
} from '../promo/promoHelpers';
import {
  canJoinFolder,
  canParticipantLeaveFolder,
  isValidTelegramFolderLink
} from '../../shared/promoLifecycle';

export const promoFoldersParticipantsRouter = Router();

promoFoldersParticipantsRouter.post('/promo-folders/:id/join', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const folderId = req.params.id;
    const { userId, channelId, channelName, channelUsername, subscribersCount, avatarUrl, isPaidEntry = false, channels } =
      req.body;

    if (!userId) {
      res.status(400).json({ error: 'Не указан идентификатор пользователя' });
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

    if (!canJoinFolder(folder.status)) {
      res.status(400).json({
        error:
          folder.status === 'recruitment_closed'
            ? 'Набор в эту папку уже завершен организатором'
            : 'Папка уже сформирована или находится в публикации — добавление новых каналов закрыто'
      });
      return;
    }

    const channelList: any[] = [];
    if (Array.isArray(channels) && channels.length > 0) {
      for (const ch of channels) {
        if (ch && (ch.channelId || ch.id)) {
          channelList.push({
            channelId: String(ch.channelId || ch.id),
            channelName: ch.channelName || ch.name || ch.title || 'Канал',
            channelUsername: ch.channelUsername || ch.username || ch.telegramUsername || '',
            subscribersCount: Number(ch.subscribersCount ?? ch.subscribers ?? 0),
            avatarUrl: ch.avatarUrl || ch.photoUrl || '',
            isPaidEntry: Boolean(ch.isPaidEntry)
          });
        }
      }
    } else if (channelId && channelName) {
      channelList.push({
        channelId: String(channelId),
        channelName,
        channelUsername: channelUsername || '',
        subscribersCount: Number(subscribersCount) || 0,
        avatarUrl: avatarUrl || '',
        isPaidEntry: Boolean(isPaidEntry)
      });
    }

    if (channelList.length === 0) {
      res.status(400).json({ error: 'Не выбраны каналы для добавления в папку' });
      return;
    }

    const isAuthor = String(folder.author_id || '') === String(userId);
    const initialStatus = isAuthor ? 'accepted' : 'pending';
    const addedParticipantIds: string[] = [];

    let participantUser: any = null;
    try {
      const uStmt = db.prepare(
        'SELECT id, first_name, last_name, username, telegram_id, balance FROM users WHERE id = ? OR CAST(telegram_id AS TEXT) = ? LIMIT 1'
      );
      uStmt.bind([String(userId), String(userId)]);
      if (uStmt.step()) participantUser = uStmt.getAsObject();
      uStmt.free();
    } catch {}

    let authorTelegramId = folder.author_telegram_id;
    if (!authorTelegramId && folder.author_id) {
      try {
        const aStmt = db.prepare(
          'SELECT telegram_id FROM users WHERE id = ? OR CAST(telegram_id AS TEXT) = ? LIMIT 1'
        );
        aStmt.bind([String(folder.author_id), String(folder.author_id)]);
        if (aStmt.step()) authorTelegramId = aStmt.getAsObject().telegram_id;
        aStmt.free();
      } catch {}
    }

    for (let i = 0; i < channelList.length; i++) {
      const chItem = channelList[i];
      const subs = chItem.subscribersCount;

      if (subs < Number(folder.min_subscribers || 0) && !chItem.isPaidEntry) {
        if (channelList.length === 1) {
          res.status(400).json({
            error: `Минимальный порог входа в эту папку: ${folder.min_subscribers} подписчиков. У канала «${chItem.channelName}»: ${subs}.`
          });
          return;
        }
        continue;
      }

      const dStmt = db.prepare('SELECT id, status FROM promo_folder_participants WHERE folder_id = ? AND channel_id = ? LIMIT 1');
      dStmt.bind([folderId, chItem.channelId]);
      if (dStmt.step()) {
        const existing: any = dStmt.getAsObject();
        dStmt.free();
        if (existing.status !== 'left' && existing.status !== 'invited' && existing.status !== 'declined') {
          continue;
        }
        const botCheck = await verifyBotInChannel(chItem.channelUsername || chItem.channelName);
        db.run(
          `UPDATE promo_folder_participants
          SET user_id = ?, channel_name = ?, channel_username = ?, subscribers_count = ?,
              avatar_url = ?, joined_at = ?, status = ?, is_paid_entry = ?, bot_verified = ?,
              post_published = 0, repeat_post_published = 0
          WHERE id = ?`,
          [
            userId,
            chItem.channelName,
            chItem.channelUsername || '',
            subs,
            chItem.avatarUrl || botCheck.photoUrl || '',
            new Date().toISOString(),
            initialStatus,
            chItem.isPaidEntry ? 1 : 0,
            botCheck.ok ? 1 : 0,
            existing.id
          ]
        );
        addedParticipantIds.push(existing.id);
      } else {
        dStmt.free();
        const partId = `fpart_${Date.now()}_${Math.floor(Math.random() * 10000)}_${i}`;
        const botCheck = await verifyBotInChannel(chItem.channelUsername || chItem.channelName);
        db.run(
          `INSERT INTO promo_folder_participants (
            id, folder_id, user_id, channel_id, channel_name, channel_username,
            subscribers_count, avatar_url, joined_at, status, is_paid_entry, bot_verified
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            partId,
            folderId,
            userId,
            chItem.channelId,
            chItem.channelName,
            chItem.channelUsername || '',
            subs,
            chItem.avatarUrl || botCheck.photoUrl || '',
            new Date().toISOString(),
            initialStatus,
            chItem.isPaidEntry ? 1 : 0,
            botCheck.ok ? 1 : 0
          ]
        );
        addedParticipantIds.push(partId);
      }

      const joinPricing = await getPricingConfig(db);
      const joinFee = joinPricing.promoAndFolders.folderJoin;
      if (joinFee > 0) {
        try {
          addTransactionWithBalanceUpdate(db, {
            userId,
            type: 'cost',
            amount: -joinFee,
            description: `Участие канала «${chItem.channelName}» в папке «${folder.title}»`,
            comment: `Списание ${formatIirkyCount(joinFee)} за добавление канала в папку «${folder.title}»`,
            status: 'Завершено'
          });
          createNotificationInDb(db, {
            userId,
            title: `Списание ${formatIirkyCount(joinFee)}`,
            message: `С вашего баланса списано ${formatIirkyCount(joinFee)} за участие канала «${chItem.channelName}» в папке «${folder.title}».`,
            type: 'transaction',
            link: `/folders?folderId=${folderId}`
          });
        } catch (txErr) {
          console.error('[Join Tx] Error deducting join fee:', txErr);
        }
      }

      const channelCleanUser = chItem.channelUsername ? String(chItem.channelUsername).replace(/^@/, '') : '';
      const channelUrl = channelCleanUser ? `https://t.me/${channelCleanUser}` : '';
      const userTgUser = participantUser?.username ? String(participantUser.username).replace(/^@/, '') : '';
      const userTgUrl = userTgUser
        ? `https://t.me/${userTgUser}`
        : participantUser?.telegram_id
        ? `tg://user?id=${participantUser.telegram_id}`
        : '';

      const { dateStr: pubDateStr, timeStr: pubTimeStr } = formatPubDate(folder.scheduled_at);
      const tzStr = folder.timezone || 'МСК';
      const fallbackUrl = channelUrl || `${resolvePublicAppBaseUrl(req)}/folders?folderId=${folderId}`;
      const folderLinkUrl = isValidTelegramFolderLink(folder.telegram_folder_link)
        ? folder.telegram_folder_link
        : fallbackUrl;

      const inlineRows: any[] = [
        [{ text: `📁 Папка: «${folder.title}»`, url: folderLinkUrl }],
        [
          { text: `📅 Дата: ${pubDateStr}`, url: folderLinkUrl },
          { text: `⏰ Время: ${pubTimeStr} (${tzStr})`, url: folderLinkUrl }
        ]
      ];
      const rowLinks: any[] = [];
      if (channelUrl) rowLinks.push({ text: `📢 ${chItem.channelName}`, url: channelUrl });
      if (userTgUrl) rowLinks.push({ text: '👤 Участник', url: userTgUrl });
      if (rowLinks.length > 0) inlineRows.push(rowLinks);

      const participantDisplayName = participantUser?.first_name || participantUser?.name || 'Пользователь';
      const organizerNotifyMsg =
        `<b>➕ Добавлен канал в вашу папку «${folder.title}»</b>\n\n` +
        `📁 <b>Папка:</b> «${folder.title}»\n` +
        `📅 <b>Дата выхода:</b> ${pubDateStr}\n` +
        `⏰ <b>Время выхода:</b> ${pubTimeStr} (${tzStr})\n` +
        `📢 <b>Канал:</b> ${chItem.channelName} ${channelCleanUser ? `(@${channelCleanUser})` : ''}\n` +
        `👥 <b>Подписчиков:</b> ${subs}\n` +
        `👤 <b>Участник:</b> ${participantDisplayName} ${userTgUser ? `(@${userTgUser})` : ''}\n` +
        `Статус: ${initialStatus === 'accepted' ? '✅ Одобрен' : '⏳ Ожидает модерации'}`;

      if (folder.author_id) {
        createNotificationInDb(db, {
          userId: folder.author_id,
          title: 'Новая заявка в папку',
          message: `Канал «${chItem.channelName}» (${subs} подп.) вступил в папку «${folder.title}».`,
          type: 'social',
          link: `/folders?folderId=${folderId}`
        });
      }
      if (authorTelegramId) {
        sendPrivateTelegramNotification(
          Number(authorTelegramId),
          organizerNotifyMsg,
          { inline_keyboard: inlineRows }
        ).catch(() => {});
      }
      if (participantUser?.telegram_id) {
        const participantJoinMsg =
          `<b>✅ Вы успешно вступили в папку «${folder.title}»</b>\n\n` +
          `📁 <b>Папка:</b> «${folder.title}»\n` +
          `📅 <b>Дата публикации:</b> ${pubDateStr}\n` +
          `⏰ <b>Время публикации:</b> ${pubTimeStr} (${tzStr})\n` +
          `📢 <b>Канал:</b> ${chItem.channelName} ${channelCleanUser ? `(@${channelCleanUser})` : ''}\n` +
          `Статус: ${initialStatus === 'accepted' ? '✅ Одобрен организатором' : '⏳ Ожидает подтверждения'}`;
        sendPrivateTelegramNotification(
          Number(participantUser.telegram_id),
          participantJoinMsg,
          { inline_keyboard: inlineRows }
        ).catch(() => {});
      }
    }

    if (addedParticipantIds.length === 0 && channelList.length > 0) {
      res.status(400).json({ error: 'Все выбранные каналы уже добавлены в эту папку или не соответствуют порогу' });
      return;
    }

    savePgDB();
    res.json({ success: true, count: addedParticipantIds.length, participantIds: addedParticipantIds });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoFoldersParticipantsRouter.post('/promo-folders/:id/leave', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const folderId = req.params.id;
    const { userId, channelId, participantId } = req.body;
    const actorUserId = String(userId || req.headers['x-user-id'] || '').trim();

    const fStmt = db.prepare('SELECT * FROM promo_folders WHERE id = ? LIMIT 1');
    fStmt.bind([folderId]);
    const folder: any = fStmt.step() ? fStmt.getAsObject() : null;
    fStmt.free();

    if (!folder) {
      res.status(404).json({ error: 'Папка не найдена' });
      return;
    }

    let part: any = null;
    if (participantId) {
      const pStmt = db.prepare('SELECT * FROM promo_folder_participants WHERE folder_id = ? AND id = ? LIMIT 1');
      pStmt.bind([folderId, participantId]);
      if (pStmt.step()) part = pStmt.getAsObject();
      pStmt.free();
    } else if (channelId) {
      const pStmt = db.prepare('SELECT * FROM promo_folder_participants WHERE folder_id = ? AND channel_id = ? LIMIT 1');
      pStmt.bind([folderId, channelId]);
      if (pStmt.step()) part = pStmt.getAsObject();
      pStmt.free();
    } else if (userId) {
      const pStmt = db.prepare('SELECT * FROM promo_folder_participants WHERE folder_id = ? AND user_id = ? LIMIT 1');
      pStmt.bind([folderId, userId]);
      if (pStmt.step()) part = pStmt.getAsObject();
      pStmt.free();
    }

    const isOrganizerActor = Boolean(actorUserId && canActorManagePromo(db, actorUserId, folder));
    const isSelfLeave = !isOrganizerActor || (part && actorUserId === String(part.user_id));

    if (isSelfLeave && !canParticipantLeaveFolder(folder.status)) {
      res.status(400).json({
        error: 'Выход из папки закрыт: набор окончен или папка уже сформирована и готова к публикации'
      });
      return;
    }

    let participantUser: any = null;
    if (part?.user_id) {
      const uStmt = db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
      uStmt.bind([part.user_id]);
      if (uStmt.step()) participantUser = uStmt.getAsObject();
      uStmt.free();
    }

    if (participantId && !String(participantId).startsWith('temp_')) {
      db.run('DELETE FROM promo_folder_participants WHERE folder_id = ? AND id = ?', [folderId, participantId]);
    }
    if (channelId) {
      db.run('DELETE FROM promo_folder_participants WHERE folder_id = ? AND channel_id = ?', [folderId, channelId]);
    }
    if (!channelId && (!participantId || String(participantId).startsWith('temp_')) && userId) {
      db.run('DELETE FROM promo_folder_participants WHERE folder_id = ? AND user_id = ?', [folderId, userId]);
    }

    if (part) {
      const channelCleanUser = part.channel_username ? String(part.channel_username).replace(/^@/, '') : '';
      const channelUrl = channelCleanUser ? `https://t.me/${channelCleanUser}` : '';
      const { dateStr: pubDateStr, timeStr: pubTimeStr } = formatPubDate(folder.scheduled_at);
      const tzStr = folder.timezone || 'МСК';
      const fallbackUrl = channelUrl || `${resolvePublicAppBaseUrl(req)}/folders?folderId=${folderId}`;
      const folderLinkUrl = isValidTelegramFolderLink(folder.telegram_folder_link)
        ? folder.telegram_folder_link
        : fallbackUrl;

      const inlineRows: any[] = [
        [{ text: `📁 Папка: «${folder.title}»`, url: folderLinkUrl }],
        [
          { text: `📅 Дата: ${pubDateStr}`, url: folderLinkUrl },
          { text: `⏰ Время: ${pubTimeStr} (${tzStr})`, url: folderLinkUrl }
        ]
      ];
      if (channelUrl) inlineRows.push([{ text: `📢 Канал: ${part.channel_name}`, url: channelUrl }]);

      const leaveMsg =
        `<b>➖ Канал удален из папки «${folder.title}»</b>\n\n` +
        `📁 <b>Папка:</b> «${folder.title}»\n` +
        `📅 <b>Дата публикации:</b> ${pubDateStr}\n` +
        `⏰ <b>Время публикации:</b> ${pubTimeStr} (${tzStr})\n` +
        `📢 <b>Канал:</b> ${part.channel_name} ${channelCleanUser ? `(@${channelCleanUser})` : ''}\n` +
        `👥 <b>Подписчиков:</b> ${part.subscribers_count || 0}\n\n` +
        `Канал удален из базы данных в реальном времени и больше не участвует в совместном размещении папки.`;

      let authorTgId = folder.author_telegram_id;
      if (!authorTgId && folder.author_id) {
        try {
          const aStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? OR CAST(telegram_id AS TEXT) = ? LIMIT 1');
          aStmt.bind([String(folder.author_id), String(folder.author_id)]);
          if (aStmt.step()) authorTgId = aStmt.getAsObject().telegram_id;
          aStmt.free();
        } catch {}
      }
      if (authorTgId) {
        sendPrivateTelegramNotification(Number(authorTgId), leaveMsg, { inline_keyboard: inlineRows }).catch(() => {});
      }
      if (participantUser?.telegram_id && String(participantUser.telegram_id) !== String(authorTgId)) {
        sendPrivateTelegramNotification(Number(participantUser.telegram_id), leaveMsg, { inline_keyboard: inlineRows }).catch(
          () => {}
        );
      }
    }

    savePgDB();
    res.json({ success: true, message: 'Канал успешно удален из базы данных в реальном времени' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoFoldersParticipantsRouter.post('/promo-folders/:id/participants/:partId/status', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const { id: folderId, partId } = req.params;
    const { status, rejectReason } = req.body;

    if (!['accepted', 'declined'].includes(status)) {
      res.status(400).json({ error: 'Некорректный статус' });
      return;
    }

    const pStmt = db.prepare('SELECT * FROM promo_folder_participants WHERE id = ? AND folder_id = ? LIMIT 1');
    pStmt.bind([partId, folderId]);
    if (!pStmt.step()) {
      pStmt.free();
      res.status(404).json({ error: 'Участник не найден' });
      return;
    }
    const part: any = pStmt.getAsObject();
    pStmt.free();

    const fStmt = db.prepare('SELECT * FROM promo_folders WHERE id = ? LIMIT 1');
    fStmt.bind([folderId]);
    const folder: any = fStmt.step() ? fStmt.getAsObject() : null;
    fStmt.free();
    const folderTitle = folder?.title || 'Папка';

    db.run('UPDATE promo_folder_participants SET status = ?, reject_reason = ? WHERE id = ?', [
      status,
      rejectReason || '',
      partId
    ]);

    if (status === 'declined') {
      const reasonText = rejectReason ? `Причина: ${rejectReason}` : 'Причина не указана организатором.';
      try {
        addTransactionWithBalanceUpdate(db, {
          userId: part.user_id,
          type: 'admin',
          amount: 1,
          description: `Возврат 1 ИИрки за отклоненное участие в папке «${folderTitle}»`,
          comment: `Канал «${part.channel_name}» отклонен: ${reasonText}`
        });
      } catch {}

      createNotificationInDb(db, {
        userId: part.user_id,
        title: `Отклонено участие в папке «${folderTitle}»`,
        message: `Ваш канал «${part.channel_name}» был отклонен организатором папки. 1 ИИрка возвращена на ваш баланс. ${reasonText}`,
        type: 'system',
        link: `/folders?folderId=${folderId}`
      });

      const uStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? LIMIT 1');
      uStmt.bind([part.user_id]);
      if (uStmt.step()) {
        const tgId = uStmt.getAsObject().telegram_id;
        if (tgId) {
          const declineButtons: any[] = [];
          if (folder?.author_username) {
            declineButtons.push([
              { text: '👤 Связаться с организатором', url: `https://t.me/${String(folder.author_username).replace(/^@/, '')}` }
            ]);
          }
          sendPrivateTelegramNotification(
            Number(tgId),
            `<b>❌ Ваша заявка канала «${part.channel_name}» в папку «${folderTitle}» отклонена</b>\n\n` +
              `📢 <b>Канал:</b> ${part.channel_name}\n` +
              `📁 <b>Папка:</b> «${folderTitle}»\n` +
              `ℹ️ <b>${reasonText}</b>`,
            declineButtons.length > 0 ? { inline_keyboard: declineButtons } : undefined
          ).catch(() => {});
        }
      }
      uStmt.free();
    } else if (status === 'accepted') {
      createNotificationInDb(db, {
        userId: part.user_id,
        title: `Канал одобрен для участия в папке «${folderTitle}»`,
        message: `Поздравляем! Ваш канал «${part.channel_name}» одобрен для совместного размещения.`,
        type: 'publish',
        link: `/folders?folderId=${folderId}`
      });

      const uStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? LIMIT 1');
      uStmt.bind([part.user_id]);
      if (uStmt.step()) {
        const tgId = uStmt.getAsObject().telegram_id;
        if (tgId) {
          const acceptedButtons: any[] = [];
          if (isValidTelegramFolderLink(folder?.telegram_folder_link)) {
            acceptedButtons.push([{ text: '📁 Открыть папку в Telegram', url: folder.telegram_folder_link }]);
          }
          if (folder?.author_username) {
            acceptedButtons.push([
              { text: '👤 Организатор папки', url: `https://t.me/${String(folder.author_username).replace(/^@/, '')}` }
            ]);
          }
          const scheduledTimeStr = folder?.scheduled_at ? formatMskDateTime(folder.scheduled_at) : '';
          sendPrivateTelegramNotification(
            Number(tgId),
            `<b>🎉 Ваш канал «${part.channel_name}» одобрен и добавлен в папку «${folderTitle}»!</b>\n\n` +
              `📢 <b>Канал:</b> ${part.channel_name}\n` +
              `📁 <b>Папка:</b> «${folderTitle}»\n` +
              (scheduledTimeStr ? `📅 <b>Дата публикации:</b> ${scheduledTimeStr}\n` : '') +
              `Пожалуйста, не удаляйте бота из администраторов вашего канала до окончания акции.`,
            acceptedButtons.length > 0 ? { inline_keyboard: acceptedButtons } : undefined
          ).catch(() => {});
        }
      }
      uStmt.free();
    }

    savePgDB();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoFoldersParticipantsRouter.post('/promo-folders/:id/participants/:partId/custom-time', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const { id: folderId, partId } = req.params;
    const { customPublishTime, customRepeatPublishTime } = req.body;

    const fStmt = db.prepare('SELECT scheduled_at, repeat_scheduled_at, title, author_id, author_telegram_id FROM promo_folders WHERE id = ? LIMIT 1');
    fStmt.bind([folderId]);
    if (!fStmt.step()) {
      fStmt.free();
      res.status(404).json({ error: 'Папка не найдена' });
      return;
    }
    const folder: any = fStmt.getAsObject();
    fStmt.free();

    const pStmt = db.prepare('SELECT * FROM promo_folder_participants WHERE id = ? LIMIT 1');
    pStmt.bind([partId]);
    if (!pStmt.step()) {
      pStmt.free();
      res.status(404).json({ error: 'Участник не найден' });
      return;
    }
    const part: any = pStmt.getAsObject();
    pStmt.free();

    const actorUserId = String(req.body?.userId || (req.headers['x-user-id'] as string) || '').trim();
    if (actorUserId) {
      const isOrganizer =
        actorUserId === String(folder.author_id || '') ||
        (folder.author_telegram_id && actorUserId === String(folder.author_telegram_id));
      const isOwner = actorUserId === String(part.user_id || '');
      let isAdmin = false;
      if (!isOrganizer && !isOwner) {
        try {
          const uStmt = db.prepare('SELECT id, role FROM users WHERE id = ? OR CAST(telegram_id AS TEXT) = ? LIMIT 1');
          uStmt.bind([actorUserId, actorUserId]);
          if (uStmt.step()) {
            const uObj: any = uStmt.getAsObject();
            const role = String(uObj.role || '').toLowerCase();
            isAdmin =
              role === 'admin' ||
              role === 'superadmin' ||
              String(uObj.id || '') === String(folder.author_id || '') ||
              String(uObj.id || '') === String(part.user_id || '');
          }
          uStmt.free();
        } catch {}
      }
      if (!isOrganizer && !isOwner && !isAdmin) {
        res.status(403).json({ error: 'Изменять время публикации может только организатор или владелец канала' });
        return;
      }
    }

    if (customPublishTime) {
      const diffHours = (new Date(customPublishTime).getTime() - new Date(folder.scheduled_at).getTime()) / (3600 * 1000);
      if (isNaN(diffHours) || diffHours < -0.01 || diffHours > 24.01) {
        res.status(400).json({
          error: 'Персональное время публикации первого поста можно сместить не более чем на 24 часа вперёд от даты общего сбора'
        });
        return;
      }
      db.run('UPDATE promo_folder_participants SET custom_publish_time = ? WHERE id = ?', [customPublishTime, partId]);
    } else if (customPublishTime === null || customPublishTime === '') {
      db.run('UPDATE promo_folder_participants SET custom_publish_time = NULL WHERE id = ?', [partId]);
    }

    if (customRepeatPublishTime) {
      if (folder.repeat_scheduled_at) {
        const diffRepeatHours =
          (new Date(customRepeatPublishTime).getTime() - new Date(folder.repeat_scheduled_at).getTime()) / (3600 * 1000);
        if (isNaN(diffRepeatHours) || diffRepeatHours < -0.01 || diffRepeatHours > 24.01) {
          res.status(400).json({
            error: 'Персональное время повторного поста можно сместить не более чем на 24 часа вперёд от даты повторной публикации'
          });
          return;
        }
      }
      db.run('UPDATE promo_folder_participants SET custom_repeat_publish_time = ? WHERE id = ?', [
        customRepeatPublishTime,
        partId
      ]);
    } else if (customRepeatPublishTime === null || customRepeatPublishTime === '') {
      db.run('UPDATE promo_folder_participants SET custom_repeat_publish_time = NULL WHERE id = ?', [partId]);
    }

    const timeReadable = customPublishTime ? formatMskDateTime(customPublishTime) : '';
    createNotificationInDb(db, {
      userId: folder.author_id,
      title: 'Участник изменил время публикации',
      message: `Канал «${part.channel_name}» настроил индивидуальное время публикации в папке «${folder.title}»${timeReadable ? ` на ${timeReadable}` : ''}.`,
      type: 'publish',
      link: `/folders?folderId=${folderId}`
    });
    if (folder.author_telegram_id) {
      sendPrivateTelegramNotification(
        folder.author_telegram_id,
        `Участник «${part.channel_name}» в папке «${folder.title}» настроил индивидуальное время выхода поста${timeReadable ? `: ${timeReadable}` : ''}.`
      ).catch(() => {});
    }

    savePgDB();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoFoldersParticipantsRouter.post('/promo-folders/:id/participants/:partId/sponsor', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const { id: folderId, partId } = req.params;
    const { isSponsor, sponsorSkipPosting } = req.body;

    const fStmt = db.prepare('SELECT title FROM promo_folders WHERE id = ? LIMIT 1');
    fStmt.bind([folderId]);
    if (!fStmt.step()) {
      fStmt.free();
      res.status(404).json({ error: 'Папка не найдена' });
      return;
    }
    const folder: any = fStmt.getAsObject();
    fStmt.free();

    const pStmt = db.prepare('SELECT * FROM promo_folder_participants WHERE id = ? LIMIT 1');
    pStmt.bind([partId]);
    if (!pStmt.step()) {
      pStmt.free();
      res.status(404).json({ error: 'Участник не найден' });
      return;
    }
    const part: any = pStmt.getAsObject();
    pStmt.free();

    const sponsorVal = isSponsor ? 1 : 0;
    const skipPostingVal = sponsorSkipPosting ? 1 : 0;
    const newStatus = sponsorVal === 1 && part.status === 'pending' ? 'accepted' : part.status;

    db.run('UPDATE promo_folder_participants SET is_sponsor = ?, sponsor_skip_posting = ?, status = ? WHERE id = ?', [
      sponsorVal,
      skipPostingVal,
      newStatus,
      partId
    ]);

    createNotificationInDb(db, {
      userId: part.user_id,
      title: sponsorVal === 1 ? 'Вам присвоен статус Спонсор' : 'Статус Спонсор изменен',
      message:
        sponsorVal === 1
          ? `Организатор папки «${folder.title}» присвоил вашему каналу «${part.channel_name}» статус Спонсор!${skipPostingVal === 1 ? ' Отправка поста на ваш канал отключена.' : ''}`
          : `Статус Спонсора для канала «${part.channel_name}» в папке «${folder.title}» был отключен организатором.`,
      type: 'system',
      link: `/folders?folderId=${folderId}`
    });

    savePgDB();
    res.json({ success: true, is_sponsor: sponsorVal, sponsor_skip_posting: skipPostingVal, status: newStatus });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
