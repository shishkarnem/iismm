import { Router, Request, Response } from 'express';
import { getPgDB, savePgDB } from '../db/postgres';
import { addTransactionWithBalanceUpdate } from '../db/transactionsTable';
import { getPricingConfig } from '../pricing/pricingService';
import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import {
  parseJsonButtonsSafe,
  resolvePublicAppBaseUrl,
  serializeSubstitutedButtons
} from '../promo/promoHelpers';
import {
  notifyFolderReadyToParticipants,
  notifyPromoPostponed
} from '../promo/promoNotifications';
import {
  computeRecruitmentDeadlinePreset,
  isValidTelegramFolderLink,
  normalizeFolderLinkValue,
  substituteFolderLinkInText
} from '../../shared/promoLifecycle';

export const promoFoldersCrudRouter = Router();
const rescheduleNotificationCache = new Map<string, number>();

promoFoldersCrudRouter.get('/promo-folders/check-title', async (req: Request, res: Response) => {
  const title = String(req.query.title || '').trim();
  const excludeId = String(req.query.excludeId || '').trim();
  if (!title) {
    res.json({ available: false, error: 'Название не может быть пустым' });
    return;
  }
  const db = await getPgDB();
  const stmt = db.prepare(
    'SELECT id FROM promo_folders WHERE LOWER(TRIM(title)) = LOWER(TRIM(?)) AND id != ? LIMIT 1'
  );
  stmt.bind([title, excludeId]);
  const exists = stmt.step();
  stmt.free();
  res.json({ available: !exists, error: exists ? 'Папка с таким названием уже существует' : undefined });
});

promoFoldersCrudRouter.get('/promo-folders', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const category = String(req.query.category || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();
    const authorId = String(req.query.authorId || '').trim();

    let query = 'SELECT * FROM promo_folders WHERE 1=1';
    const params: any[] = [];
    if (authorId) {
      query += ' AND author_id = ?';
      params.push(authorId);
    }
    query += ' ORDER BY created_at DESC LIMIT 100';

    const stmt = db.prepare(query);
    stmt.bind(params);
    const folders: any[] = [];
    while (stmt.step()) {
      folders.push(stmt.getAsObject());
    }
    stmt.free();

    const currentUserId = String(req.query.userId || '');
    const enriched = folders.map((f) => {
      let cats: string[] = [];
      let buttons: any[] = [];
      let repeatButtons: any[] = [];
      try { cats = JSON.parse(f.categories || '[]'); } catch {}
      try { buttons = parseJsonButtonsSafe(f.inline_buttons); } catch {}
      try { repeatButtons = parseJsonButtonsSafe(f.repeat_inline_buttons); } catch {}

      const pStmt = db.prepare("SELECT * FROM promo_folder_participants WHERE folder_id = ? AND status != 'left'");
      pStmt.bind([f.id]);
      const participants: any[] = [];
      let userJoined = false;
      let userParticipantStatus = '';
      while (pStmt.step()) {
        const p: any = pStmt.getAsObject();
        participants.push(p);
        if (currentUserId && String(p.user_id) === currentUserId) {
          userJoined = true;
          userParticipantStatus = p.status;
        }
      }
      pStmt.free();

      const normalizedParticipants = participants.map((p: any) => ({
        ...p,
        avatar_url: p.avatar_url ? normalizeProTalkMediaUrl(String(p.avatar_url)) : p.avatar_url,
        channel_avatar_url: p.channel_avatar_url
          ? normalizeProTalkMediaUrl(String(p.channel_avatar_url))
          : p.channel_avatar_url
      }));

      let attUrls: string[] = [];
      let repeatAttUrls: string[] = [];
      try { attUrls = f.attachment_urls ? JSON.parse(f.attachment_urls) : []; } catch {}
      try { repeatAttUrls = f.repeat_attachment_urls ? JSON.parse(f.repeat_attachment_urls) : []; } catch {}

      const normAttUrls = Array.isArray(attUrls)
        ? attUrls.map((u) => normalizeProTalkMediaUrl(String(u || ''))).filter(Boolean)
        : [];
      const normRepeatAttUrls = Array.isArray(repeatAttUrls)
        ? repeatAttUrls.map((u) => normalizeProTalkMediaUrl(String(u || ''))).filter(Boolean)
        : [];
      const userParticipant = normalizedParticipants.find((p) => String(p.user_id) === currentUserId) || null;
      const acceptedCount = normalizedParticipants.filter((p) => p.status === 'accepted').length;
      const pendingCount = normalizedParticipants.filter((p) => p.status === 'pending').length;

      return {
        ...f,
        min_participants: Number(f.min_participants ?? 10),
        image_url: f.image_url ? normalizeProTalkMediaUrl(String(f.image_url)) : '',
        repeat_image_url: f.repeat_image_url ? normalizeProTalkMediaUrl(String(f.repeat_image_url)) : '',
        categories: cats,
        inline_buttons: buttons,
        repeat_inline_buttons: repeatButtons,
        attachment_urls: normAttUrls,
        repeat_attachment_urls: normRepeatAttUrls,
        participantsCount: acceptedCount,
        pendingCount,
        totalAppliedCount: normalizedParticipants.length,
        participants: normalizedParticipants,
        userJoined,
        userParticipantStatus,
        userParticipant
      };
    });

    let filtered = enriched;
    if (category) {
      filtered = filtered.filter((f) => f.categories.includes(category));
    }
    if (search) {
      filtered = filtered.filter(
        (f) =>
          (f.title && f.title.toLowerCase().includes(search)) ||
          (f.post_text && f.post_text.toLowerCase().includes(search)) ||
          (f.author_name && f.author_name.toLowerCase().includes(search))
      );
    }

    res.json({ success: true, folders: filtered });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoFoldersCrudRouter.get('/promo-folders/:id', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const folderId = req.params.id;
    const stmt = db.prepare('SELECT * FROM promo_folders WHERE id = ? LIMIT 1');
    stmt.bind([folderId]);
    if (!stmt.step()) {
      stmt.free();
      res.status(404).json({ error: 'Папка не найдена' });
      return;
    }
    const f: any = stmt.getAsObject();
    stmt.free();

    const pStmt = db.prepare(
      "SELECT * FROM promo_folder_participants WHERE folder_id = ? AND status != 'left' ORDER BY joined_at ASC"
    );
    pStmt.bind([folderId]);
    const participants: any[] = [];
    while (pStmt.step()) {
      participants.push(pStmt.getAsObject());
    }
    pStmt.free();

    let cats = [];
    let attUrls = [];
    let repeatAttUrls = [];
    try { cats = JSON.parse(f.categories || '[]'); } catch {}
    try { attUrls = f.attachment_urls ? JSON.parse(f.attachment_urls) : []; } catch {}
    try { repeatAttUrls = f.repeat_attachment_urls ? JSON.parse(f.repeat_attachment_urls) : []; } catch {}

    const buttons = parseJsonButtonsSafe(f.inline_buttons);
    const repeatButtons = parseJsonButtonsSafe(f.repeat_inline_buttons);
    const normAttUrls = Array.isArray(attUrls)
      ? attUrls.map((u: any) => normalizeProTalkMediaUrl(String(u || ''))).filter(Boolean)
      : [];
    const normRepeatAttUrls = Array.isArray(repeatAttUrls)
      ? repeatAttUrls.map((u: any) => normalizeProTalkMediaUrl(String(u || ''))).filter(Boolean)
      : [];
    const normalizedParticipants = participants.map((p: any) => ({
      ...p,
      avatar_url: p.avatar_url ? normalizeProTalkMediaUrl(String(p.avatar_url)) : p.avatar_url,
      channel_avatar_url: p.channel_avatar_url
        ? normalizeProTalkMediaUrl(String(p.channel_avatar_url))
        : p.channel_avatar_url
    }));

    res.json({
      success: true,
      folder: {
        ...f,
        min_participants: Number(f.min_participants ?? 10),
        image_url: f.image_url ? normalizeProTalkMediaUrl(String(f.image_url)) : '',
        repeat_image_url: f.repeat_image_url ? normalizeProTalkMediaUrl(String(f.repeat_image_url)) : '',
        categories: cats,
        inline_buttons: buttons,
        repeat_inline_buttons: repeatButtons,
        attachment_urls: normAttUrls,
        repeat_attachment_urls: normRepeatAttUrls,
        participantsCount: normalizedParticipants.filter((p) => p.status === 'accepted').length,
        participants: normalizedParticipants
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoFoldersCrudRouter.post('/promo-folders', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const {
      authorId,
      authorTelegramId,
      authorUsername,
      authorName,
      title,
      categories,
      imageUrl,
      attachmentType = 'none',
      attachmentUrls = [],
      audioFormat = 'audio',
      postText,
      messageFormat = 'rich',
      inlineButtons = [],
      minParticipants = 10,
      maxParticipants = 20,
      minSubscribers = 0,
      scheduledAt,
      recruitmentDeadlineAt,
      rulesInstruction,
      repeatPostEnabled = false,
      repeatScheduledAt,
      repeatMessageFormat = 'rich',
      repeatImageUrl,
      repeatAttachmentType = 'none',
      repeatAttachmentUrls = [],
      repeatPostText,
      repeatInlineButtons = [],
      reminderBeforeMinutes = 60,
      botCheckBeforeMinutes = 60,
      timezone = 'Europe/Moscow',
      telegramFolderLink = '',
      aiTextGenerated = false
    } = req.body;

    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) {
      res.status(400).json({ error: 'Укажите название папки' });
      return;
    }
    if (!postText || !String(postText).trim()) {
      res.status(400).json({ error: 'Укажите рекламный текст поста приглашения' });
      return;
    }
    if (!scheduledAt) {
      res.status(400).json({ error: 'Укажите дату и время размещения' });
      return;
    }

    const rawLink = String(telegramFolderLink || '').trim();
    if (rawLink && !isValidTelegramFolderLink(rawLink)) {
      res.status(400).json({ error: 'Укажите корректную ссылку на папку Telegram (например https://t.me/addlist/...)' });
      return;
    }

    const chkStmt = db.prepare('SELECT id FROM promo_folders WHERE LOWER(TRIM(title)) = LOWER(TRIM(?)) LIMIT 1');
    chkStmt.bind([cleanTitle]);
    if (chkStmt.step()) {
      chkStmt.free();
      res.status(400).json({ error: 'Папка с таким названием уже существует в базе данных' });
      return;
    }
    chkStmt.free();

    const pricing = await getPricingConfig(db);
    const aiTextCost = pricing.promoAndFolders.promoAiText;
    if (aiTextGenerated && authorId && aiTextCost > 0) {
      addTransactionWithBalanceUpdate(db, {
        userId: authorId,
        type: 'cost',
        amount: aiTextCost,
        description: 'Генерация текста для папки через ИИ',
        comment: `Папка: ${cleanTitle}`
      });
    }

    const folderId = `folder_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const inviteCode = `inv_f_${Date.now().toString(36)}`;
    const nowIso = new Date().toISOString();
    const safeAttUrls = Array.isArray(attachmentUrls)
      ? attachmentUrls.map((u: any) => String(u || '').trim()).filter(Boolean)
      : [];
    const safeRepeatAttUrls = Array.isArray(repeatAttachmentUrls)
      ? repeatAttachmentUrls.map((u: any) => String(u || '').trim()).filter(Boolean)
      : [];

    const effMinParticipants = Math.max(1, Number(minParticipants ?? 10));
    const effMaxParticipants = Math.max(effMinParticipants, Number(maxParticipants ?? 20));
    let effDeadlineAt = recruitmentDeadlineAt
      ? String(recruitmentDeadlineAt).trim()
      : computeRecruitmentDeadlinePreset(scheduledAt, 3);
    if (new Date(effDeadlineAt).getTime() > new Date(scheduledAt).getTime()) {
      effDeadlineAt = scheduledAt;
    }

    const hasValidLink = isValidTelegramFolderLink(rawLink);
    const finalPostText = hasValidLink ? substituteFolderLinkInText(postText, rawLink) : postText;
    const finalRepeatText = hasValidLink
      ? substituteFolderLinkInText(repeatPostText || '', rawLink)
      : repeatPostText || '';
    const finalInlineButtonsJson = hasValidLink
      ? serializeSubstitutedButtons(inlineButtons || [], rawLink)
      : JSON.stringify(inlineButtons || []);
    const finalRepeatButtonsJson = hasValidLink
      ? serializeSubstitutedButtons(repeatInlineButtons || [], rawLink)
      : JSON.stringify(repeatInlineButtons || []);
    const initialStatus = hasValidLink ? 'folder_ready' : 'recruiting';
    const initialClosedAt = hasValidLink ? nowIso : null;

    db.run(
      `INSERT INTO promo_folders (
        id, author_id, author_telegram_id, author_username, author_name,
        title, categories, image_url, attachment_type, attachment_urls, audio_format,
        post_text, message_format, inline_buttons,
        min_participants, max_participants, min_subscribers, scheduled_at,
        recruitment_deadline_at, recruitment_closed_at, recruitment_closed_notified,
        rules_instruction,
        repeat_post_enabled, repeat_scheduled_at, repeat_message_format, repeat_image_url,
        repeat_attachment_type, repeat_attachment_urls, repeat_post_text, repeat_inline_buttons,
        telegram_folder_link, reminder_before_minutes, bot_check_before_minutes, timezone,
        status, invite_code, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?
      )`,
      [
        folderId,
        authorId || '16926299042',
        authorTelegramId ? Number(authorTelegramId) : null,
        authorUsername || '',
        authorName || 'Организатор',
        cleanTitle,
        JSON.stringify(Array.isArray(categories) && categories.length > 0 ? categories.slice(0, 10) : ['Бизнес и стартапы']),
        imageUrl || '',
        attachmentType || (imageUrl ? 'photo' : 'none'),
        JSON.stringify(safeAttUrls),
        audioFormat || 'audio',
        finalPostText,
        messageFormat === 'v2' ? 'v2' : 'rich',
        finalInlineButtonsJson,
        effMinParticipants,
        effMaxParticipants,
        Number(minSubscribers) || 0,
        scheduledAt,
        effDeadlineAt,
        initialClosedAt,
        hasValidLink ? 1 : 0,
        rulesInstruction || '',
        repeatPostEnabled ? 1 : 0,
        repeatScheduledAt || null,
        repeatMessageFormat === 'v2' ? 'v2' : 'rich',
        repeatImageUrl || '',
        repeatAttachmentType || (repeatImageUrl ? 'photo' : 'none'),
        JSON.stringify(safeRepeatAttUrls),
        finalRepeatText,
        finalRepeatButtonsJson,
        hasValidLink ? rawLink : '',
        Number(reminderBeforeMinutes) || 60,
        Number(botCheckBeforeMinutes) || 60,
        timezone || 'Europe/Moscow',
        initialStatus,
        inviteCode,
        nowIso,
        nowIso
      ]
    );

    savePgDB();
    res.json({ success: true, folderId, inviteCode, status: initialStatus });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoFoldersCrudRouter.put('/promo-folders/:id', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const folderId = req.params.id;
    const stmt = db.prepare('SELECT * FROM promo_folders WHERE id = ? LIMIT 1');
    stmt.bind([folderId]);
    if (!stmt.step()) {
      stmt.free();
      res.status(404).json({ error: 'Папка не найдена' });
      return;
    }
    const prev: any = stmt.getAsObject();
    stmt.free();

    const {
      title,
      categories,
      imageUrl,
      attachmentType,
      attachmentUrls,
      audioFormat,
      postText,
      messageFormat,
      inlineButtons,
      minParticipants,
      maxParticipants,
      minSubscribers,
      scheduledAt,
      recruitmentDeadlineAt,
      rulesInstruction,
      repeatPostEnabled,
      repeatScheduledAt,
      repeatMessageFormat,
      repeatImageUrl,
      repeatAttachmentType,
      repeatAttachmentUrls,
      repeatPostText,
      repeatInlineButtons,
      telegramFolderLink,
      reminderBeforeMinutes,
      botCheckBeforeMinutes,
      timezone,
      status
    } = req.body;

    const cleanTitle = title ? String(title).trim() : prev.title;
    if (cleanTitle !== prev.title) {
      const chk = db.prepare('SELECT id FROM promo_folders WHERE LOWER(TRIM(title)) = LOWER(TRIM(?)) AND id != ? LIMIT 1');
      chk.bind([cleanTitle, folderId]);
      if (chk.step()) {
        chk.free();
        res.status(400).json({ error: 'Папка с таким названием уже существует' });
        return;
      }
      chk.free();
    }

    const oldLink = normalizeFolderLinkValue(prev.telegram_folder_link);
    const incomingLink =
      telegramFolderLink !== undefined ? String(telegramFolderLink || '').trim() : String(prev.telegram_folder_link || '').trim();
    if (telegramFolderLink !== undefined && incomingLink && !isValidTelegramFolderLink(incomingLink)) {
      res.status(400).json({ error: 'Укажите корректную ссылку на папку Telegram (например https://t.me/addlist/...)' });
      return;
    }

    const hasValidNewLink = isValidTelegramFolderLink(incomingLink);
    const linkJustAdded = hasValidNewLink && !isValidTelegramFolderLink(oldLink);
    const linkChanged = hasValidNewLink && oldLink !== incomingLink;

    const nowIso = new Date().toISOString();
    const newScheduledAt = scheduledAt || prev.scheduled_at;
    const prevTime = prev.scheduled_at ? new Date(prev.scheduled_at).getTime() : 0;
    const nextTime = scheduledAt ? new Date(scheduledAt).getTime() : 0;
    const isScheduleChanged = Boolean(scheduledAt && (!prevTime || Math.abs(nextTime - prevTime) >= 60000));

    const effMinParticipants =
      minParticipants !== undefined ? Math.max(1, Number(minParticipants)) : Math.max(1, Number(prev.min_participants ?? 10));
    const effMaxParticipants =
      maxParticipants !== undefined
        ? Math.max(effMinParticipants, Number(maxParticipants))
        : Math.max(effMinParticipants, Number(prev.max_participants ?? 20));

    let effDeadlineAt =
      recruitmentDeadlineAt !== undefined
        ? String(recruitmentDeadlineAt || '').trim() || computeRecruitmentDeadlinePreset(newScheduledAt, 3)
        : prev.recruitment_deadline_at || computeRecruitmentDeadlinePreset(newScheduledAt, 3);
    if (new Date(effDeadlineAt).getTime() > new Date(newScheduledAt).getTime()) {
      effDeadlineAt = newScheduledAt;
    }

    const safeAttUrlsJson =
      attachmentUrls !== undefined
        ? JSON.stringify(Array.isArray(attachmentUrls) ? attachmentUrls.map((u: any) => String(u || '').trim()).filter(Boolean) : [])
        : prev.attachment_urls || '[]';
    const safeRepeatAttUrlsJson =
      repeatAttachmentUrls !== undefined
        ? JSON.stringify(
            Array.isArray(repeatAttachmentUrls) ? repeatAttachmentUrls.map((u: any) => String(u || '').trim()).filter(Boolean) : []
          )
        : prev.repeat_attachment_urls || '[]';

    let nextPostText = postText !== undefined ? String(postText) : String(prev.post_text || '');
    let nextRepeatPostText =
      repeatPostText !== undefined ? String(repeatPostText || '') : String(prev.repeat_post_text || '');
    let nextInlineButtons = inlineButtons !== undefined ? inlineButtons : parseJsonButtonsSafe(prev.inline_buttons);
    let nextRepeatInlineButtons =
      repeatInlineButtons !== undefined ? repeatInlineButtons : parseJsonButtonsSafe(prev.repeat_inline_buttons);

    if (hasValidNewLink) {
      nextPostText = substituteFolderLinkInText(nextPostText, incomingLink, oldLink);
      nextRepeatPostText = substituteFolderLinkInText(nextRepeatPostText, incomingLink, oldLink);
      nextInlineButtons = JSON.parse(serializeSubstitutedButtons(nextInlineButtons, incomingLink, oldLink));
      nextRepeatInlineButtons = JSON.parse(serializeSubstitutedButtons(nextRepeatInlineButtons, incomingLink, oldLink));
    }

    const rawRequestedStatus = status === 'confirmed' ? 'folder_ready' : status || prev.status || 'recruiting';
    let nextStatus = rawRequestedStatus === 'confirmed' ? 'folder_ready' : rawRequestedStatus;
    let nextClosedAt = prev.recruitment_closed_at || null;

    if (hasValidNewLink && !['publishing', 'published', 'archived'].includes(String(prev.status || ''))) {
      nextStatus = 'folder_ready';
      if (!nextClosedAt) nextClosedAt = nowIso;
    } else if (hasValidNewLink && isScheduleChanged && new Date(newScheduledAt).getTime() > Date.now()) {
      nextStatus = 'folder_ready';
      if (!nextClosedAt) nextClosedAt = nowIso;
    } else if (!hasValidNewLink && isScheduleChanged && new Date(newScheduledAt).getTime() > Date.now()) {
      nextStatus = prev.status === 'recruitment_closed' ? 'recruitment_closed' : 'recruiting';
    }

    db.run(
      `UPDATE promo_folders SET
        title = ?, categories = ?, image_url = ?, attachment_type = ?, attachment_urls = ?, audio_format = ?,
        post_text = ?, message_format = ?, inline_buttons = ?, min_participants = ?, max_participants = ?,
        min_subscribers = ?, scheduled_at = ?, recruitment_deadline_at = ?, recruitment_closed_at = ?,
        rules_instruction = ?, repeat_post_enabled = ?, repeat_scheduled_at = ?, repeat_message_format = ?,
        repeat_image_url = ?, repeat_attachment_type = ?, repeat_attachment_urls = ?, repeat_post_text = ?,
        repeat_inline_buttons = ?, telegram_folder_link = ?, reminder_before_minutes = ?,
        bot_check_before_minutes = ?, timezone = ?, status = ?, updated_at = ?
      WHERE id = ?`,
      [
        cleanTitle,
        categories ? JSON.stringify(categories) : prev.categories,
        imageUrl !== undefined ? imageUrl : prev.image_url,
        attachmentType !== undefined ? attachmentType : prev.attachment_type || 'none',
        safeAttUrlsJson,
        audioFormat !== undefined ? audioFormat : prev.audio_format || 'audio',
        nextPostText,
        messageFormat || prev.message_format,
        JSON.stringify(nextInlineButtons || []),
        effMinParticipants,
        effMaxParticipants,
        minSubscribers !== undefined ? Number(minSubscribers) : prev.min_subscribers,
        newScheduledAt,
        effDeadlineAt,
        nextClosedAt,
        rulesInstruction !== undefined ? rulesInstruction : prev.rules_instruction,
        repeatPostEnabled !== undefined ? (repeatPostEnabled ? 1 : 0) : prev.repeat_post_enabled,
        repeatScheduledAt !== undefined ? repeatScheduledAt : prev.repeat_scheduled_at,
        repeatMessageFormat !== undefined
          ? repeatMessageFormat === 'v2' ? 'v2' : 'rich'
          : prev.repeat_message_format || prev.message_format || 'rich',
        repeatImageUrl !== undefined ? repeatImageUrl : prev.repeat_image_url,
        repeatAttachmentType !== undefined ? repeatAttachmentType : prev.repeat_attachment_type || 'none',
        safeRepeatAttUrlsJson,
        nextRepeatPostText,
        JSON.stringify(nextRepeatInlineButtons || []),
        hasValidNewLink ? incomingLink : '',
        reminderBeforeMinutes !== undefined ? Number(reminderBeforeMinutes) : prev.reminder_before_minutes || 60,
        botCheckBeforeMinutes !== undefined ? Number(botCheckBeforeMinutes) : prev.bot_check_before_minutes || 60,
        timezone || prev.timezone || 'Europe/Moscow',
        nextStatus,
        nowIso,
        folderId
      ]
    );

    if (isScheduleChanged) {
      if (new Date(newScheduledAt).getTime() > Date.now()) {
        db.run('UPDATE promo_folders SET reminder_sent = 0 WHERE id = ?', [folderId]);
        db.run(
          'UPDATE promo_folder_participants SET post_published = 0, repeat_post_published = 0, reject_reason = NULL WHERE folder_id = ?',
          [folderId]
        );
      }

      const cacheKey = `fld_reschedule_${folderId}`;
      const lastNotified = rescheduleNotificationCache.get(cacheKey) || 0;
      if (Date.now() - lastNotified > 60000) {
        rescheduleNotificationCache.set(cacheKey, Date.now());
        const pStmt = db.prepare("SELECT * FROM promo_folder_participants WHERE folder_id = ? AND status = 'accepted'");
        pStmt.bind([folderId]);
        const participants: any[] = [];
        while (pStmt.step()) participants.push(pStmt.getAsObject());
        pStmt.free();

        await notifyPromoPostponed(db, {
          type: 'folder',
          item: { ...prev, title: cleanTitle },
          participants,
          reason: 'Организатор изменил дату или время публикации папки',
          newScheduledAt,
          newDeadlineAt: effDeadlineAt,
          notifyParticipants: true,
          baseUrl: resolvePublicAppBaseUrl(req)
        });
      }
    }

    if (linkJustAdded || linkChanged) {
      const pStmt = db.prepare("SELECT * FROM promo_folder_participants WHERE folder_id = ? AND status = 'accepted'");
      pStmt.bind([folderId]);
      const participants: any[] = [];
      while (pStmt.step()) participants.push(pStmt.getAsObject());
      pStmt.free();
      await notifyFolderReadyToParticipants(
        db,
        { ...prev, title: cleanTitle, scheduled_at: newScheduledAt },
        participants,
        incomingLink,
        resolvePublicAppBaseUrl(req)
      );
    }

    savePgDB();
    res.json({ success: true, status: nextStatus, telegramFolderLink: hasValidNewLink ? incomingLink : '' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
