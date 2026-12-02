import { Router, Request, Response } from 'express';
import { getPgDB, savePgDB } from '../db/postgres';
import { createNotificationInDb } from '../db/notificationsTable';
import { addTransactionWithBalanceUpdate } from '../db/transactionsTable';
import { sendPrivateTelegramNotification } from '../telegram';
import { getPricingConfig } from '../pricing/pricingService';
import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { formatMskDateTime, parseJsonButtonsSafe } from '../promo/promoHelpers';
import { notifyPromoPostponed } from '../promo/promoNotifications';

export const promoSelectionsCrudRouter = Router();
const rescheduleNotificationCache = new Map<string, number>();

promoSelectionsCrudRouter.get('/promo-selections/check-title', async (req: Request, res: Response) => {
  const title = String(req.query.title || '').trim();
  const excludeId = String(req.query.excludeId || '').trim();
  if (!title) {
    res.json({ available: false, error: 'Название не может быть пустым' });
    return;
  }
  const db = await getPgDB();
  const stmt = db.prepare('SELECT id FROM promo_selections WHERE LOWER(TRIM(title)) = LOWER(TRIM(?)) AND id != ? LIMIT 1');
  stmt.bind([title, excludeId]);
  const exists = stmt.step();
  stmt.free();
  res.json({ available: !exists, error: exists ? 'Подборка с таким названием уже существует' : undefined });
});

promoSelectionsCrudRouter.get('/promo-selections', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const category = String(req.query.category || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();
    const currentUserId = String(req.query.userId || '');

    const stmt = db.prepare('SELECT * FROM promo_selections ORDER BY created_at DESC LIMIT 100');
    const selections: any[] = [];
    while (stmt.step()) selections.push(stmt.getAsObject());
    stmt.free();

    const enriched = selections.map((s) => {
      let cats: string[] = [];
      try { cats = JSON.parse(s.categories || '[]'); } catch {}
      const buttons = parseJsonButtonsSafe(s.inline_buttons);

      const chStmt = db.prepare('SELECT * FROM promo_selection_channels WHERE selection_id = ? ORDER BY joined_at ASC');
      chStmt.bind([s.id]);
      const channels: any[] = [];
      let userJoined = false;
      while (chStmt.step()) {
        const ch: any = chStmt.getAsObject();
        channels.push({
          ...ch,
          channel_avatar_url: ch.channel_avatar_url ? normalizeProTalkMediaUrl(String(ch.channel_avatar_url)) : ''
        });
        if (currentUserId && String(ch.user_id) === currentUserId) {
          userJoined = true;
        }
      }
      chStmt.free();

      return {
        ...s,
        min_participants: Number(s.min_participants ?? 5),
        image_url: s.image_url ? normalizeProTalkMediaUrl(String(s.image_url)) : '',
        categories: cats,
        inline_buttons: buttons,
        channelsCount: channels.filter((c) => c.status === 'active').length,
        channels,
        userJoined
      };
    });

    let filtered = enriched;
    if (category) filtered = filtered.filter((s) => s.categories.includes(category));
    if (search) {
      filtered = filtered.filter(
        (s) =>
          (s.title && s.title.toLowerCase().includes(search)) ||
          (s.header_title && s.header_title.toLowerCase().includes(search)) ||
          (s.header_subtitle && s.header_subtitle.toLowerCase().includes(search))
      );
    }

    res.json({ success: true, selections: filtered });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoSelectionsCrudRouter.get('/promo-selections/:id', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const selId = req.params.id;
    const stmt = db.prepare('SELECT * FROM promo_selections WHERE id = ? LIMIT 1');
    stmt.bind([selId]);
    if (!stmt.step()) {
      stmt.free();
      res.status(404).json({ error: 'Подборка не найдена' });
      return;
    }
    const s: any = stmt.getAsObject();
    stmt.free();

    const chStmt = db.prepare('SELECT * FROM promo_selection_channels WHERE selection_id = ? ORDER BY joined_at ASC');
    chStmt.bind([selId]);
    const channels: any[] = [];
    while (chStmt.step()) {
      const ch: any = chStmt.getAsObject();
      channels.push({
        ...ch,
        channel_avatar_url: ch.channel_avatar_url ? normalizeProTalkMediaUrl(String(ch.channel_avatar_url)) : ''
      });
    }
    chStmt.free();

    let cats = [];
    try { cats = JSON.parse(s.categories || '[]'); } catch {}
    const buttons = parseJsonButtonsSafe(s.inline_buttons);

    res.json({
      success: true,
      selection: {
        ...s,
        min_participants: Number(s.min_participants ?? 5),
        image_url: s.image_url ? normalizeProTalkMediaUrl(String(s.image_url)) : '',
        categories: cats,
        inline_buttons: buttons,
        channels
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoSelectionsCrudRouter.post('/promo-selections', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const {
      authorId,
      authorTelegramId,
      authorUsername,
      authorName,
      title,
      categories,
      minSubscribers = 0,
      minParticipants = 5,
      maxParticipants = 15,
      scheduledAt,
      headerTitle,
      headerSubtitle,
      rules,
      imageUrl = '',
      postText = '',
      inlineButtons = [],
      aiTextGenerated = false
    } = req.body;

    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) {
      res.status(400).json({ error: 'Укажите название подборки' });
      return;
    }
    if (!headerTitle || !String(headerTitle).trim()) {
      res.status(400).json({ error: 'Укажите главный заголовок подборки' });
      return;
    }
    if (!scheduledAt) {
      res.status(400).json({ error: 'Укажите дату и время размещения' });
      return;
    }

    const chk = db.prepare('SELECT id FROM promo_selections WHERE LOWER(TRIM(title)) = LOWER(TRIM(?)) LIMIT 1');
    chk.bind([cleanTitle]);
    if (chk.step()) {
      chk.free();
      res.status(400).json({ error: 'Подборка с таким названием уже существует' });
      return;
    }
    chk.free();

    const pricingSelCreate = await getPricingConfig(db);
    const selAiTextCost = pricingSelCreate.promoAndFolders.promoAiText;
    if (aiTextGenerated && authorId && selAiTextCost > 0) {
      addTransactionWithBalanceUpdate(db, {
        userId: authorId,
        type: 'cost',
        amount: selAiTextCost,
        description: 'Генерация структуры подборки через ИИ',
        comment: `Подборка: ${cleanTitle}`
      });
    }

    const selId = `sel_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const inviteCode = `inv_s_${Date.now().toString(36)}`;
    const nowIso = new Date().toISOString();
    const effMinParticipants = Math.min(50, Math.max(1, Number(minParticipants ?? 5)));
    const effMaxParticipants = Math.min(50, Math.max(effMinParticipants, Number(maxParticipants ?? 15)));

    db.run(
      `INSERT INTO promo_selections (
        id, author_id, author_telegram_id, author_username, author_name,
        title, categories, min_subscribers, min_participants, max_participants, scheduled_at,
        header_title, header_subtitle, rules, image_url, post_text, message_format, inline_buttons,
        status, invite_code, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        'recruiting', ?, ?, ?
      )`,
      [
        selId,
        authorId || '16926299042',
        authorTelegramId ? Number(authorTelegramId) : null,
        authorUsername || '',
        authorName || 'Организатор',
        cleanTitle,
        JSON.stringify(Array.isArray(categories) && categories.length > 0 ? categories.slice(0, 10) : ['Бизнес и стартапы']),
        Number(minSubscribers) || 0,
        effMinParticipants,
        effMaxParticipants,
        scheduledAt,
        headerTitle,
        headerSubtitle || '',
        rules || '',
        imageUrl || '',
        postText || '',
        'rich',
        JSON.stringify(inlineButtons || []),
        inviteCode,
        nowIso,
        nowIso
      ]
    );

    savePgDB();
    res.json({ success: true, selectionId: selId, inviteCode, status: 'recruiting' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoSelectionsCrudRouter.put('/promo-selections/:id', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const selId = req.params.id;
    const stmt = db.prepare('SELECT * FROM promo_selections WHERE id = ? LIMIT 1');
    stmt.bind([selId]);
    if (!stmt.step()) {
      stmt.free();
      res.status(404).json({ error: 'Подборка не найдена' });
      return;
    }
    const prev: any = stmt.getAsObject();
    stmt.free();

    const {
      title,
      categories,
      minSubscribers,
      minParticipants,
      maxParticipants,
      scheduledAt,
      headerTitle,
      headerSubtitle,
      rules,
      imageUrl,
      postText,
      inlineButtons,
      status
    } = req.body;

    const cleanTitle = title ? String(title).trim() : prev.title;
    if (cleanTitle !== prev.title) {
      const chk = db.prepare('SELECT id FROM promo_selections WHERE LOWER(TRIM(title)) = LOWER(TRIM(?)) AND id != ? LIMIT 1');
      chk.bind([cleanTitle, selId]);
      if (chk.step()) {
        chk.free();
        res.status(400).json({ error: 'Подборка с таким названием уже существует' });
        return;
      }
      chk.free();
    }

    const nowIso = new Date().toISOString();
    const newScheduledAt = scheduledAt || prev.scheduled_at;
    const prevTime = prev.scheduled_at ? new Date(prev.scheduled_at).getTime() : 0;
    const nextTime = scheduledAt ? new Date(scheduledAt).getTime() : 0;
    const isScheduleChanged = Boolean(scheduledAt && (!prevTime || Math.abs(nextTime - prevTime) >= 60000));

    const effMinParticipants =
      minParticipants !== undefined
        ? Math.min(50, Math.max(1, Number(minParticipants)))
        : Math.min(50, Math.max(1, Number(prev.min_participants ?? 5)));
    const effMaxParticipants =
      maxParticipants !== undefined
        ? Math.min(50, Math.max(effMinParticipants, Number(maxParticipants)))
        : Math.min(50, Math.max(effMinParticipants, Number(prev.max_participants ?? 15)));

    let nextStatus = status === 'confirmed' ? 'recruiting' : status || prev.status || 'recruiting';
    if (nextStatus === 'confirmed') nextStatus = 'recruiting';
    if ((prev.status === 'results' || prev.status === 'archived' || isScheduleChanged) && new Date(newScheduledAt).getTime() > Date.now()) {
      nextStatus = 'recruiting';
    }

    db.run(
      `UPDATE promo_selections SET
        title = ?, categories = ?, min_subscribers = ?, min_participants = ?, max_participants = ?,
        scheduled_at = ?, header_title = ?, header_subtitle = ?, rules = ?, image_url = ?,
        post_text = ?, message_format = ?, inline_buttons = ?, status = ?, updated_at = ?
      WHERE id = ?`,
      [
        cleanTitle,
        categories ? JSON.stringify(categories) : prev.categories,
        minSubscribers !== undefined ? Number(minSubscribers) : prev.min_subscribers,
        effMinParticipants,
        effMaxParticipants,
        newScheduledAt,
        headerTitle !== undefined ? headerTitle : prev.header_title,
        headerSubtitle !== undefined ? headerSubtitle : prev.header_subtitle,
        rules !== undefined ? rules : prev.rules,
        imageUrl !== undefined ? imageUrl : prev.image_url || '',
        postText !== undefined ? postText : prev.post_text || '',
        prev.message_format || 'rich',
        inlineButtons !== undefined ? JSON.stringify(inlineButtons) : prev.inline_buttons || '[]',
        nextStatus,
        nowIso,
        selId
      ]
    );

    if (isScheduleChanged) {
      if (new Date(newScheduledAt).getTime() > Date.now()) {
        db.run("UPDATE promo_selections SET status = 'recruiting', reminder_sent = 0 WHERE id = ?", [selId]);
        db.run('UPDATE promo_selection_channels SET post_published = 0, reject_reason = NULL WHERE selection_id = ?', [selId]);
      }

      const cacheKey = `sel_reschedule_${selId}`;
      const lastNotified = rescheduleNotificationCache.get(cacheKey) || 0;
      if (Date.now() - lastNotified > 60000) {
        rescheduleNotificationCache.set(cacheKey, Date.now());
        const cStmt = db.prepare("SELECT user_id, channel_name FROM promo_selection_channels WHERE selection_id = ? AND status = 'active'");
        cStmt.bind([selId]);
        const participants: any[] = [];
        while (cStmt.step()) participants.push(cStmt.getAsObject());
        cStmt.free();

        await notifyPromoPostponed(db, {
          type: 'selection',
          item: { ...prev, title: cleanTitle },
          participants,
          reason: 'Организатор изменил дату или время публикации подборки',
          newScheduledAt,
          notifyParticipants: true
        });
      }
    }

    savePgDB();
    res.json({ success: true, status: nextStatus });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoSelectionsCrudRouter.post('/promo-selections/:id/channel/:chanId/custom-time', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const { id: selId, chanId } = req.params;
    const { customPublishTime } = req.body;

    const sStmt = db.prepare('SELECT title, scheduled_at, author_id, author_telegram_id FROM promo_selections WHERE id = ? LIMIT 1');
    sStmt.bind([selId]);
    if (!sStmt.step()) {
      sStmt.free();
      res.status(404).json({ error: 'Подборка не найдена' });
      return;
    }
    const selection: any = sStmt.getAsObject();
    sStmt.free();

    const cStmt = db.prepare('SELECT * FROM promo_selection_channels WHERE id = ? AND selection_id = ? LIMIT 1');
    cStmt.bind([chanId, selId]);
    if (!cStmt.step()) {
      cStmt.free();
      res.status(404).json({ error: 'Канал в подборке не найден' });
      return;
    }
    const chan: any = cStmt.getAsObject();
    cStmt.free();

    const actorUserId = String(req.body?.userId || (req.headers['x-user-id'] as string) || '').trim();
    if (actorUserId) {
      const isOrganizer =
        actorUserId === String(selection.author_id || '') ||
        (selection.author_telegram_id && actorUserId === String(selection.author_telegram_id));
      const isOwner = actorUserId === String(chan.user_id || '');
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
              String(uObj.id || '') === String(selection.author_id || '') ||
              String(uObj.id || '') === String(chan.user_id || '');
          }
          uStmt.free();
        } catch {}
      }
      if (!isOrganizer && !isOwner && !isAdmin) {
        res.status(403).json({ error: 'Изменять время публикации может только организатор подборки или владелец канала' });
        return;
      }
    }

    if (customPublishTime) {
      const diffHours = (new Date(customPublishTime).getTime() - new Date(selection.scheduled_at).getTime()) / (3600 * 1000);
      if (isNaN(diffHours) || diffHours < -0.01 || diffHours > 24.01) {
        res.status(400).json({
          error: 'Персональное время публикации можно сместить не более чем на 24 часа вперёд от даты общего сбора'
        });
        return;
      }
      db.run('UPDATE promo_selection_channels SET custom_publish_time = ? WHERE id = ?', [customPublishTime, chanId]);
    } else {
      db.run('UPDATE promo_selection_channels SET custom_publish_time = NULL WHERE id = ?', [chanId]);
    }

    const timeReadable = customPublishTime ? formatMskDateTime(customPublishTime) : 'общее время подборки';
    createNotificationInDb(db, {
      userId: selection.author_id,
      title: 'Участник изменил время публикации подборки',
      message: `Канал «${chan.channel_name}» настроил индивидуальное время публикации в подборке «${selection.title}» на ${timeReadable}.`,
      type: 'publish',
      link: `/folders?selectionId=${selId}`
    });
    if (selection.author_telegram_id) {
      sendPrivateTelegramNotification(
        Number(selection.author_telegram_id),
        `Участник «${chan.channel_name}» в подборке «${selection.title}» настроил индивидуальное время выхода поста: ${timeReadable}.`
      ).catch(() => {});
    }

    savePgDB();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
