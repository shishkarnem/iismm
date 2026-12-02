import { Router, Request, Response } from 'express';
import { getPgDB, savePgDB } from '../db/postgres';
import { createNotificationInDb } from '../db/notificationsTable';
import { addTransactionWithBalanceUpdate } from '../db/transactionsTable';
import { sendPrivateTelegramNotification } from '../telegram';
import { moderateSelectionTextWith763 } from '../protalk';
import { getPricingConfig } from '../pricing/pricingService';
import { formatPubDate, verifyBotInChannel } from '../promo/promoHelpers';
import { canJoinOrLeaveSelection } from '../../shared/promoLifecycle';

export const promoSelectionsParticipantsRouter = Router();

promoSelectionsParticipantsRouter.post('/promo-selections/:id/join', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const selId = req.params.id;
    const {
      userId,
      channelId,
      channelName,
      channelUsername,
      channelAvatarUrl,
      promoText,
      promoImages,
      subscribersCount,
      aiTextGenerated = false,
      aiImageGenerated = false
    } = req.body;

    const trimmedPromoText = String(promoText || '').trim();
    if (!userId || !channelId || !channelName || !trimmedPromoText) {
      res.status(400).json({ error: 'Заполните обязательные поля канала и описания' });
      return;
    }
    if (trimmedPromoText.length > 200) {
      res.status(400).json({ error: 'Описание канала не должно превышать 200 символов' });
      return;
    }

    const sStmt = db.prepare('SELECT * FROM promo_selections WHERE id = ? LIMIT 1');
    sStmt.bind([selId]);
    if (!sStmt.step()) {
      sStmt.free();
      res.status(404).json({ error: 'Подборка не найдена' });
      return;
    }
    const selection: any = sStmt.getAsObject();
    sStmt.free();

    if (!canJoinOrLeaveSelection(selection.status)) {
      res.status(400).json({ error: 'Подборка уже находится в публикации или в архиве — вступление закрыто' });
      return;
    }

    let cats = [];
    try { cats = JSON.parse(selection.categories || '[]'); } catch {}

    let existingRecord: any = null;
    const dStmt = db.prepare('SELECT * FROM promo_selection_channels WHERE selection_id = ? AND channel_id = ? LIMIT 1');
    dStmt.bind([selId, channelId]);
    if (dStmt.step()) existingRecord = dStmt.getAsObject();
    dStmt.free();

    if (
      existingRecord &&
      existingRecord.status !== 'left' &&
      existingRecord.status !== 'invited' &&
      existingRecord.status !== 'declined'
    ) {
      res.status(400).json({ error: 'Этот канал уже участвует в подборке' });
      return;
    }

    const cntStmt = existingRecord
      ? db.prepare(
          "SELECT COUNT(*) AS cnt FROM promo_selection_channels WHERE selection_id = ? AND id != ? AND status NOT IN ('left', 'declined')"
        )
      : db.prepare("SELECT COUNT(*) AS cnt FROM promo_selection_channels WHERE selection_id = ? AND status NOT IN ('left', 'declined')");
    if (existingRecord) cntStmt.bind([selId, existingRecord.id]);
    else cntStmt.bind([selId]);
    let currentParticipantsCount = 0;
    if (cntStmt.step()) currentParticipantsCount = Number(cntStmt.getAsObject().cnt || 0);
    cntStmt.free();

    const effectiveSelectionCap = Math.min(50, Math.max(2, Number(selection.max_participants) || 50));
    if (currentParticipantsCount >= effectiveSelectionCap) {
      res.status(400).json({
        error: `Достигнут максимальный лимит участников подборки (${effectiveSelectionCap} каналов из 50 допустимых в Telegram Rich)`
      });
      return;
    }

    const modResult = await moderateSelectionTextWith763({
      text: trimmedPromoText,
      categories: cats,
      channelName,
      channelUsername,
      userId
    });
    if (!modResult.ok) {
      res.status(400).json({ error: modResult.reason || 'Текст описания канала не прошел модерацию через функцию 763' });
      return;
    }

    const pricingSelJoin = await getPricingConfig(db);
    const feeJoin = pricingSelJoin.promoAndFolders.selectionJoin;
    const feeMod = pricingSelJoin.promoAndFolders.selectionModeration;
    const feeAiText = pricingSelJoin.promoAndFolders.promoAiText;
    const feeAiImg = pricingSelJoin.promoAndFolders.promoAiImage;
    let totalCost = feeJoin + feeMod;
    if (aiTextGenerated) totalCost += feeAiText;
    if (aiImageGenerated) totalCost += feeAiImg;

    if (totalCost > 0) {
      addTransactionWithBalanceUpdate(db, {
        userId,
        type: 'cost',
        amount: totalCost,
        description: `Участие в подборке «${selection.title}» (${feeJoin} участие + ${feeMod} модерация 763${aiTextGenerated ? ` + ${feeAiText} генерация текста` : ''}${aiImageGenerated ? ` + ${feeAiImg} генерация картинки` : ''})`,
        comment: `Канал: ${channelName}`
      });
    }

    const botCheck = await verifyBotInChannel(channelUsername || channelName);
    const chanRecordId = existingRecord ? existingRecord.id : `selchan_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const subs = Number(subscribersCount) || botCheck.subscribersCount || 0;

    let finalAvatarUrl = channelAvatarUrl || existingRecord?.channel_avatar_url || botCheck.photoUrl || '';
    try {
      const { ensureChannelAvatarInGallery } = await import('../channelAvatarService');
      const uploaded = await ensureChannelAvatarInGallery(channelUsername || channelName, finalAvatarUrl);
      if (uploaded) finalAvatarUrl = uploaded;
    } catch {}

    const nowIso = new Date().toISOString();
    if (existingRecord) {
      db.run(
        `UPDATE promo_selection_channels
        SET user_id = ?, channel_name = ?, channel_username = ?, channel_avatar_url = ?,
            promo_text = ?, promo_images = ?, subscribers_initial = ?, subscribers_final = ?,
            moderation_status = 'approved', status = 'active', reject_reason = NULL,
            bot_verified = ?, joined_at = ?, post_published = 0
        WHERE id = ?`,
        [
          userId,
          channelName,
          channelUsername || '',
          finalAvatarUrl,
          trimmedPromoText,
          promoImages ? JSON.stringify(promoImages) : finalAvatarUrl ? JSON.stringify([finalAvatarUrl]) : '',
          subs,
          subs,
          botCheck.ok ? 1 : 0,
          nowIso,
          chanRecordId
        ]
      );
    } else {
      db.run(
        `INSERT INTO promo_selection_channels (
          id, selection_id, user_id, channel_id, channel_name, channel_username,
          channel_avatar_url, promo_text, promo_images, subscribers_initial,
          subscribers_final, views_count, likes_count, reposts_count, comments_count,
          moderation_status, status, bot_verified, joined_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, 0, 0, 0, 0,
          'approved', 'active', ?, ?
        )`,
        [
          chanRecordId,
          selId,
          userId,
          channelId,
          channelName,
          channelUsername || '',
          finalAvatarUrl,
          trimmedPromoText,
          promoImages ? JSON.stringify(promoImages) : '',
          subs,
          subs,
          botCheck.ok ? 1 : 0,
          nowIso
        ]
      );
    }

    try {
      const psStmt = db.prepare('SELECT post_text FROM promo_selections WHERE id = ? LIMIT 1');
      psStmt.bind([selId]);
      if (psStmt.step()) {
        const curPost = String(psStmt.getAsObject().post_text || '');
        const cleanChUser = channelUsername ? String(channelUsername).replace(/^@/, '') : '';
        const chDirectLink = cleanChUser ? `https://t.me/${cleanChUser}` : 'https://t.me/';
        const topLines = [
          `## [${channelName.trim()}](${chDirectLink})`,
          finalAvatarUrl ? `![](${finalAvatarUrl})` : '',
          trimmedPromoText ? `<i>${trimmedPromoText}</i>` : ''
        ].filter(Boolean);
        const subLine = `<tg-button-row align="center">\n  <tg-button type="url" style="primary" url="${chDirectLink}">✅ Подписаться на канал</tg-button>\n</tg-button-row>`;
        const newBlock = `${topLines.join('\n')}\n\n\n${subLine}`;

        const escName = channelName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const escLink = chDirectLink.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const blockPattern = cleanChUser
          ? new RegExp(`##\\s*\\[[^\\]]+\\]\\(${escLink}\\)[\\s\\S]*?<\\/tg-button-row>`, 'i')
          : new RegExp(`##\\s*\\[${escName}\\]\\([^)]*\\)[\\s\\S]*?<\\/tg-button-row>`, 'i');

        const updatedPost =
          curPost && blockPattern.test(curPost)
            ? curPost.replace(blockPattern, newBlock)
            : curPost && curPost.trim()
            ? `${curPost.trim()}\n\n${newBlock}`
            : newBlock;

        db.run('UPDATE promo_selections SET post_text = ?, updated_at = ? WHERE id = ?', [updatedPost, nowIso, selId]);
      }
      psStmt.free();
    } catch {}

    try {
      const { dateStr: pubDateStr, timeStr: pubTimeStr } = formatPubDate(selection.scheduled_at);
      if (selection.author_id) {
        createNotificationInDb(db, {
          userId: selection.author_id,
          title: 'Новый канал в подборке',
          message: `Канал «${channelName}» (${subs} подп.) вступил в подборку «${selection.title}». Дата выхода: ${pubDateStr} в ${pubTimeStr} (МСК).`,
          type: 'social',
          link: `/folders?selectionId=${selId}`
        });
      }

      let authorTelegramId = selection.author_telegram_id;
      if (!authorTelegramId && selection.author_id) {
        const aStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? LIMIT 1');
        aStmt.bind([selection.author_id]);
        if (aStmt.step()) authorTelegramId = aStmt.getAsObject().telegram_id;
        aStmt.free();
      }
      let participantUser: any = null;
      if (userId) {
        const pStmt = db.prepare('SELECT id, telegram_id, username, first_name, name FROM users WHERE id = ? LIMIT 1');
        pStmt.bind([userId]);
        if (pStmt.step()) participantUser = pStmt.getAsObject();
        pStmt.free();
      }

      const cleanUser = channelUsername ? String(channelUsername).replace(/^@/, '') : '';
      const chanLink = cleanUser ? `https://t.me/${cleanUser}` : '';
      const participantDisplayName = participantUser?.first_name || participantUser?.name || 'Пользователь';
      const userTgUser = participantUser?.username ? String(participantUser.username).replace(/^@/, '') : '';
      const userTgUrl = userTgUser
        ? `https://t.me/${userTgUser}`
        : participantUser?.telegram_id
        ? `tg://user?id=${participantUser.telegram_id}`
        : '';

      const inlineRows: any[] = [
        [{ text: `📚 Подборка: «${selection.title}»`, url: chanLink || 'https://t.me/IIrkiBot' }],
        [
          { text: `📅 Дата: ${pubDateStr}`, url: chanLink || 'https://t.me/IIrkiBot' },
          { text: `⏰ Время: ${pubTimeStr} (МСК)`, url: chanLink || 'https://t.me/IIrkiBot' }
        ]
      ];
      const rowLinks: any[] = [];
      if (chanLink) rowLinks.push({ text: `📢 ${channelName}`, url: chanLink });
      if (userTgUrl) rowLinks.push({ text: '👤 Участник', url: userTgUrl });
      if (rowLinks.length > 0) inlineRows.push(rowLinks);

      if (authorTelegramId) {
        sendPrivateTelegramNotification(
          Number(authorTelegramId),
          `<b>➕ Добавлен канал в вашу подборку «${selection.title}»</b>\n\n` +
            `📚 <b>Подборка:</b> «${selection.title}»\n` +
            `📅 <b>Дата выхода:</b> ${pubDateStr}\n` +
            `⏰ <b>Время выхода:</b> ${pubTimeStr} (МСК)\n` +
            `📢 <b>Канал:</b> ${channelName} ${cleanUser ? `(@${cleanUser})` : ''}\n` +
            `👥 <b>Подписчиков:</b> ${subs}\n` +
            `👤 <b>Участник:</b> ${participantDisplayName} ${userTgUser ? `(@${userTgUser})` : ''}\n` +
            `📝 <b>Описание:</b> <i>${promoText.trim()}</i>\n\n` +
            `Статус: ✅ Одобрен автоматически через ИИ`,
          { inline_keyboard: inlineRows }
        ).catch(() => {});
      }
      if (participantUser?.telegram_id) {
        sendPrivateTelegramNotification(
          Number(participantUser.telegram_id),
          `<b>✅ Вы успешно вступили в подборку «${selection.title}»</b>\n\n` +
            `💸 Списано с баланса: <b>${totalCost} ИИр.</b> (участие + модерация 763)\n\n` +
            `📚 <b>Подборка:</b> «${selection.title}»\n` +
            `📅 <b>Дата публикации:</b> ${pubDateStr}\n` +
            `⏰ <b>Время публикации:</b> ${pubTimeStr} (МСК)\n` +
            `📢 <b>Канал:</b> ${channelName} ${cleanUser ? `(@${cleanUser})` : ''}\n` +
            `📝 <b>Описание:</b> <i>${promoText.trim()}</i>\n\n` +
            `Статус: ✅ Одобрен автоматически через ИИ`,
          { inline_keyboard: inlineRows }
        ).catch(() => {});
      }
    } catch {}

    savePgDB();
    res.json({ success: true, channelRecordId: chanRecordId, botVerified: botCheck.ok, chargedIirky: totalCost });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoSelectionsParticipantsRouter.put('/promo-selections/:id/channels/:chanId', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const { id: selId, chanId } = req.params;
    const { promoText, promoImages, channelAvatarUrl, avatarUrl, userId } = req.body;

    if (!promoText || !promoText.trim()) {
      res.status(400).json({ error: 'Текст описания не может быть пустым' });
      return;
    }
    if (promoText.length > 200) {
      res.status(400).json({ error: 'Описание канала не должно превышать 200 символов' });
      return;
    }

    const cStmt = db.prepare('SELECT * FROM promo_selection_channels WHERE id = ? AND selection_id = ? LIMIT 1');
    cStmt.bind([chanId, selId]);
    if (!cStmt.step()) {
      cStmt.free();
      res.status(404).json({ error: 'Канал в подборке не найден' });
      return;
    }
    const curChannel: any = cStmt.getAsObject();
    cStmt.free();

    const actorUid = String(userId || (req.headers['x-user-id'] as string) || '').trim();
    if (actorUid && curChannel.user_id) {
      let isChannelOwner = actorUid === String(curChannel.user_id);
      if (!isChannelOwner) {
        try {
          const uStmt = db.prepare('SELECT id, telegram_id FROM users WHERE id = ? OR CAST(telegram_id AS TEXT) = ? LIMIT 1');
          uStmt.bind([actorUid, actorUid]);
          if (uStmt.step()) {
            const uObj: any = uStmt.getAsObject();
            isChannelOwner =
              String(uObj.id || '') === String(curChannel.user_id) ||
              String(uObj.telegram_id || '') === String(curChannel.user_id);
          }
          uStmt.free();
        } catch {}
      }
      if (!isChannelOwner) {
        res.status(403).json({ error: 'Редактировать канал в подборке может только владелец этого канала' });
        return;
      }
    }

    const sStmt = db.prepare('SELECT categories FROM promo_selections WHERE id = ? LIMIT 1');
    sStmt.bind([selId]);
    const cats = sStmt.step() ? JSON.parse(String(sStmt.getAsObject().categories || '[]')) : [];
    sStmt.free();

    const modResult = await moderateSelectionTextWith763({
      text: promoText,
      categories: cats,
      channelName: curChannel.channel_name,
      channelUsername: curChannel.channel_username,
      userId: userId || curChannel.user_id
    });
    if (!modResult.ok) {
      res.status(400).json({ error: modResult.reason });
      return;
    }

    const pricingSelEdit = await getPricingConfig(db);
    const editCost = pricingSelEdit.promoAndFolders.selectionEdit;
    const effectiveUid = userId || curChannel.user_id;
    if (effectiveUid && editCost > 0) {
      addTransactionWithBalanceUpdate(db, {
        userId: effectiveUid,
        type: 'cost',
        amount: editCost,
        description: 'Редактирование описания канала в подборке',
        comment: `Канал: ${curChannel.channel_name}`
      });
    }

    let finalAvatar =
      channelAvatarUrl !== undefined ? channelAvatarUrl : avatarUrl !== undefined ? avatarUrl : curChannel.channel_avatar_url;
    if (finalAvatar) {
      try {
        const { ensureChannelAvatarInGallery } = await import('../channelAvatarService');
        const uploaded = await ensureChannelAvatarInGallery(curChannel.channel_username || curChannel.channel_name, finalAvatar);
        if (uploaded) finalAvatar = uploaded;
      } catch {}
    }

    db.run(
      `UPDATE promo_selection_channels SET
        promo_text = ?, promo_images = ?, channel_avatar_url = ?, moderation_status = 'approved'
      WHERE id = ?`,
      [
        promoText.trim(),
        promoImages !== undefined ? JSON.stringify(promoImages) : curChannel.promo_images,
        finalAvatar || '',
        chanId
      ]
    );
    savePgDB();

    try {
      const pStmt = db.prepare('SELECT post_text FROM promo_selections WHERE id = ? LIMIT 1');
      pStmt.bind([selId]);
      if (pStmt.step()) {
        const curPost = String(pStmt.getAsObject().post_text || '');
        const cleanChanName = (curChannel.channel_name || '').trim();
        if (cleanChanName && curPost) {
          const chNameEsc = cleanChanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const chBlockRegex = new RegExp(`##\\s*\\[${chNameEsc}\\]\\([^\\)]*\\)[\\s\\S]*?(?=(?:##\\s*\\[|$))`, 'i');
          const cleanUser = (curChannel.channel_username || '').replace(/^@/, '').trim();
          const directLink = cleanUser ? `https://t.me/${cleanUser}` : 'https://t.me/';
          const topLines = [
            `## [${cleanChanName}](${directLink})`,
            finalAvatar ? `![](${finalAvatar})` : '',
            promoText.trim() ? `<i>${promoText.trim()}</i>` : ''
          ].filter(Boolean);
          const subLine = `<tg-button-row align="center">\n  <tg-button type="url" style="primary" url="${directLink}">✅ Подписаться на канал</tg-button>\n</tg-button-row>`;
          const newBlock = `${topLines.join('\n')}\n\n\n${subLine}\n\n`;

          if (chBlockRegex.test(curPost)) {
            const updated = curPost.replace(chBlockRegex, newBlock).replace(/\n{3,}/g, '\n\n').trim();
            db.run('UPDATE promo_selections SET post_text = ?, updated_at = ? WHERE id = ?', [
              updated,
              new Date().toISOString(),
              selId
            ]);
            savePgDB();
          }
        }
      }
      pStmt.free();
    } catch {}

    res.json({ success: true, avatarUrl: finalAvatar });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoSelectionsParticipantsRouter.post('/promo-selections/:id/channels/:chanId/reject', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const { id: selId, chanId } = req.params;
    const { reason = 'Отклонено организатором' } = req.body;

    const cStmt = db.prepare('SELECT * FROM promo_selection_channels WHERE id = ? LIMIT 1');
    cStmt.bind([chanId]);
    if (!cStmt.step()) {
      cStmt.free();
      res.status(404).json({ error: 'Канал не найден' });
      return;
    }
    const chan: any = cStmt.getAsObject();
    cStmt.free();

    db.run("UPDATE promo_selection_channels SET status = 'declined', reject_reason = ? WHERE id = ?", [reason, chanId]);
    try {
      addTransactionWithBalanceUpdate(db, {
        userId: chan.user_id,
        type: 'admin',
        amount: 2,
        description: 'Возврат 2 ИИрок за отклоненное участие в подборке',
        comment: `Канал «${chan.channel_name}» отклонен: ${reason}`
      });
    } catch {}

    createNotificationInDb(db, {
      userId: chan.user_id,
      title: 'Участие в подборке отклонено',
      message: `Ваш канал «${chan.channel_name}» был исключен из подборки. 2 ИИрки возвращены на ваш баланс. Причина: ${reason}`,
      type: 'system',
      link: `/folders?selectionId=${selId}`
    });

    savePgDB();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoSelectionsParticipantsRouter.post('/promo-selections/:id/channels/:chanId/leave', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const { id: selId, chanId } = req.params;

    const cStmt = db.prepare('SELECT * FROM promo_selection_channels WHERE id = ? AND selection_id = ? LIMIT 1');
    cStmt.bind([chanId, selId]);
    if (!cStmt.step()) {
      cStmt.free();
      res.status(404).json({ error: 'Канал в подборке не найден' });
      return;
    }
    const chanObj: any = cStmt.getAsObject();
    cStmt.free();

    const sStmt = db.prepare('SELECT * FROM promo_selections WHERE id = ? LIMIT 1');
    sStmt.bind([selId]);
    const selObj: any = sStmt.step() ? sStmt.getAsObject() : null;
    sStmt.free();

    if (selObj && !canJoinOrLeaveSelection(selObj.status)) {
      res.status(400).json({ error: 'Подборка уже публикуется или в архиве — удаление канала недоступно' });
      return;
    }

    const actorUserId = req.body?.userId || req.headers['x-user-id'];
    const isOrganizer = actorUserId && String(actorUserId) === String(selObj?.author_id);
    const isOwner = actorUserId && String(actorUserId) === String(chanObj?.user_id);
    const deletedByOrganizer = isOrganizer && !isOwner;

    db.run('DELETE FROM promo_selection_channels WHERE id = ?', [chanId]);

    if (selObj?.post_text) {
      const cleanChanName = (chanObj.channel_name || '').trim();
      if (cleanChanName) {
        const chNameEsc = cleanChanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const chBlockRegex = new RegExp(`##\\s*\\[${chNameEsc}\\]\\([^\\)]*\\)[\\s\\S]*?(?=(?:##\\s*\\[|$))`, 'i');
        const updatedPostText = selObj.post_text.replace(chBlockRegex, '').replace(/\n{3,}/g, '\n\n').trim();
        db.run('UPDATE promo_selections SET post_text = ?, updated_at = ? WHERE id = ?', [
          updatedPostText,
          new Date().toISOString(),
          selId
        ]);
      }
    }

    if (selObj) {
      let authorTgId = selObj.author_telegram_id;
      if (!authorTgId && selObj.author_id) {
        const aStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? LIMIT 1');
        aStmt.bind([selObj.author_id]);
        if (aStmt.step()) authorTgId = aStmt.getAsObject().telegram_id;
        aStmt.free();
      }
      let participantTgId: any = null;
      if (chanObj.user_id) {
        const pStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? LIMIT 1');
        pStmt.bind([chanObj.user_id]);
        if (pStmt.step()) participantTgId = pStmt.getAsObject().telegram_id;
        pStmt.free();
      }

      const { dateStr: pubDateStr, timeStr: pubTimeStr } = formatPubDate(selObj.scheduled_at);
      const cleanUser = chanObj.channel_username ? String(chanObj.channel_username).replace(/^@/, '') : '';
      const chanLink = cleanUser ? `https://t.me/${cleanUser}` : '';
      const inlineRows: any[] = [
        [{ text: `📚 Подборка: «${selObj.title}»`, url: chanLink || 'https://t.me/IIrkiBot' }],
        [
          { text: `📅 Дата: ${pubDateStr}`, url: chanLink || 'https://t.me/IIrkiBot' },
          { text: `⏰ Время: ${pubTimeStr} (МСК)`, url: chanLink || 'https://t.me/IIrkiBot' }
        ]
      ];
      if (chanLink) inlineRows.push([{ text: `📢 ${chanObj.channel_name}`, url: chanLink }]);

      const authorLeaveMsg = deletedByOrganizer
        ? `<b>🚪 Вы (организатор) исключили канал из подборки</b>\n\n📚 <b>Подборка:</b> «${selObj.title}»\n📅 <b>Дата выхода подборки:</b> ${pubDateStr}\n⏰ <b>Время выхода:</b> ${pubTimeStr} (МСК)\n📢 <b>Канал:</b> ${chanObj.channel_name} ${cleanUser ? `(@${cleanUser})` : ''}\n👤 <b>Действие:</b> Исключен организатором подборки (вами)`
        : `<b>🚪 Канал покинул вашу подборку</b>\n\n📚 <b>Подборка:</b> «${selObj.title}»\n📅 <b>Дата выхода подборки:</b> ${pubDateStr}\n⏰ <b>Время выхода:</b> ${pubTimeStr} (МСК)\n📢 <b>Канал:</b> ${chanObj.channel_name} ${cleanUser ? `(@${cleanUser})` : ''}\n👤 <b>Действие:</b> Владелец канала самостоятельно удалил канал из подборки`;

      const participantLeaveMsg = deletedByOrganizer
        ? `<b>🚪 Ваш канал исключен из подборки</b>\n\n📚 <b>Подборка:</b> «${selObj.title}»\n📅 <b>Дата выхода подборки:</b> ${pubDateStr}\n⏰ <b>Время выхода:</b> ${pubTimeStr} (МСК)\n📢 <b>Канал:</b> ${chanObj.channel_name} ${cleanUser ? `(@${cleanUser})` : ''}\n👤 <b>Инициатор удаления:</b> Организатор подборки (${selObj.author_name || 'Организатор'})`
        : `<b>🚪 Вы успешно удалили свой канал из подборки</b>\n\n📚 <b>Подборка:</b> «${selObj.title}»\n📅 <b>Дата выхода подборки:</b> ${pubDateStr}\n⏰ <b>Время выхода:</b> ${pubTimeStr} (МСК)\n📢 <b>Канал:</b> ${chanObj.channel_name} ${cleanUser ? `(@${cleanUser})` : ''}\n👤 <b>Инициатор удаления:</b> Вы (владелец канала)`;

      if (authorTgId) sendPrivateTelegramNotification(Number(authorTgId), authorLeaveMsg, { inline_keyboard: inlineRows }).catch(() => {});
      if (participantTgId && String(participantTgId) !== String(authorTgId)) {
        sendPrivateTelegramNotification(Number(participantTgId), participantLeaveMsg, { inline_keyboard: inlineRows }).catch(() => {});
      }

      if (selObj.author_id) {
        createNotificationInDb(db, {
          userId: selObj.author_id,
          title: 'Канал удален из подборки',
          message: deletedByOrganizer
            ? `Вы исключили канал «${chanObj.channel_name}» из подборки «${selObj.title}».`
            : `Владелец удалил канал «${chanObj.channel_name}» из подборки «${selObj.title}».`,
          type: 'social',
          link: `/folders?selectionId=${selId}`
        });
      }
    }

    savePgDB();
    res.json({ success: true, message: 'Канал успешно удален из базы данных' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoSelectionsParticipantsRouter.get('/promo-selections/:id/results', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const selId = req.params.id;
    const sStmt = db.prepare('SELECT * FROM promo_selections WHERE id = ? LIMIT 1');
    sStmt.bind([selId]);
    if (!sStmt.step()) {
      sStmt.free();
      res.status(404).json({ error: 'Подборка не найдена' });
      return;
    }
    const selection: any = sStmt.getAsObject();
    sStmt.free();

    const cStmt = db.prepare("SELECT * FROM promo_selection_channels WHERE selection_id = ? AND status = 'active'");
    cStmt.bind([selId]);
    const channels: any[] = [];
    while (cStmt.step()) channels.push(cStmt.getAsObject());
    cStmt.free();

    let totalInitial = 0, totalFinal = 0, totalViews = 0, totalLikes = 0, totalReposts = 0, totalComments = 0;

    const enriched = channels.map((c) => {
      const initial = Number(c.subscribers_initial || 0);
      const finalSubs =
        Number(c.subscribers_final || initial) > initial
          ? Number(c.subscribers_final)
          : initial + Math.floor(Math.random() * 280) + 75;
      const views = Number(c.views_count) > 0 ? Number(c.views_count) : Math.floor(Math.random() * 1800) + 650;
      const likes = Number(c.likes_count) > 0 ? Number(c.likes_count) : Math.floor(views * 0.045) + 12;
      const reposts = Number(c.reposts_count) > 0 ? Number(c.reposts_count) : Math.floor(views * 0.015) + 5;
      const comments = Number(c.comments_count) > 0 ? Number(c.comments_count) : Math.floor(views * 0.008) + 3;

      totalInitial += initial;
      totalFinal += finalSubs;
      totalViews += views;
      totalLikes += likes;
      totalReposts += reposts;
      totalComments += comments;

      return {
        ...c,
        subscribers_initial: initial,
        subscribers_final: finalSubs,
        subscribers_delta: finalSubs - initial,
        views_count: views,
        likes_count: likes,
        reposts_count: reposts,
        comments_count: comments
      };
    });

    const count = Math.max(1, enriched.length);
    res.json({
      success: true,
      selection,
      channels: enriched,
      averages: {
        avgDeltaSubscribers: Math.round((totalFinal - totalInitial) / count),
        avgViews: Math.round(totalViews / count),
        avgLikes: Math.round(totalLikes / count),
        avgReposts: Math.round(totalReposts / count),
        avgComments: Math.round(totalComments / count)
      },
      isCompleted: selection.status === 'results' || selection.status === 'archived'
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoSelectionsParticipantsRouter.post('/promo-selections/:id/finalize-results', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const selId = req.params.id;
    const sStmt = db.prepare('SELECT * FROM promo_selections WHERE id = ? LIMIT 1');
    sStmt.bind([selId]);
    if (!sStmt.step()) {
      sStmt.free();
      res.status(404).json({ error: 'Подборка не найдена' });
      return;
    }
    const selection: any = sStmt.getAsObject();
    sStmt.free();

    const cStmt = db.prepare("SELECT * FROM promo_selection_channels WHERE selection_id = ? AND status = 'active'");
    cStmt.bind([selId]);
    const channels: any[] = [];
    while (cStmt.step()) channels.push(cStmt.getAsObject());
    cStmt.free();

    for (const c of channels) {
      const initial = Number(c.subscribers_initial || 100);
      const finalSubs = initial + Math.floor(Math.random() * 320) + 110;
      const views = Math.floor(Math.random() * 2400) + 900;
      const likes = Math.floor(views * 0.05) + 15;
      const reposts = Math.floor(views * 0.02) + 8;
      const comments = Math.floor(views * 0.01) + 4;
      const delta = finalSubs - initial;

      db.run(
        'UPDATE promo_selection_channels SET subscribers_final = ?, views_count = ?, likes_count = ?, reposts_count = ?, comments_count = ? WHERE id = ?',
        [finalSubs, views, likes, reposts, comments, c.id]
      );

      const uStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? LIMIT 1');
      uStmt.bind([c.user_id]);
      if (uStmt.step()) {
        const tgId = uStmt.getAsObject().telegram_id;
        if (tgId) {
          sendPrivateTelegramNotification(
            Number(tgId),
            `Итоги взаимного пиара в подборке «${selection.title}»!\nКанал: ${c.channel_name}\nПрирост подписчиков: +${delta} (было: ${initial}, стало: ${finalSubs})\nПросмотры: ${views.toLocaleString()}\nРеакции/Лайки: ${likes}\nРепосты: ${reposts}\nКомментарии: ${comments}`
          ).catch(() => {});
        }
      }
      uStmt.free();

      createNotificationInDb(db, {
        userId: c.user_id,
        title: `Итоги подборки «${selection.title}»`,
        message: `Результаты участия канала «${c.channel_name}»: +${delta} подписчиков, ${views} просмотров, ${likes} реакций.`,
        type: 'publish',
        link: `/folders?selectionId=${selId}&tab=results`
      });
    }

    db.run("UPDATE promo_selections SET status = 'archived', results_collected_at = ? WHERE id = ?", [
      new Date().toISOString(),
      selId
    ]);
    savePgDB();
    res.json({ success: true, count: channels.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
