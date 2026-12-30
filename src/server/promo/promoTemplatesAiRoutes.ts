import { Router, Request, Response } from 'express';
import { getPgDB, savePgDB } from '../db/postgres';
import { addTransactionWithBalanceUpdate } from '../db/transactionsTable';
import {
  sendPromptToTelegram,
  extractEmbeddedMediaFromContent,
  resolvePublicMediaUrl,
  resolveAllPublicUrlsInText
} from '../telegram';
import { sendRichTelegramMessage } from '../telegramRich';
import { generatePollinationsImage } from '../protalk';
import { registerFileInStorage } from '../db/filesTable';
import { getPricingConfig } from '../pricing/pricingService';
import { formatIirkyCount } from '../../shared/pricingConfig';
import { getRequiredScenarioPrompt, renderPromptTemplate } from '../scenarios/prompts/scenarioPromptsRepo';
import { getPromptInfopovodVars } from '../infopovods/infopovodService';
import {
  isValidTelegramFolderLink,
  substituteFolderLinkInText,
  substituteFolderLinkInButtons
} from '../../shared/promoLifecycle';

export const promoTemplatesAiRouter = Router();

promoTemplatesAiRouter.post('/promo/generate-text', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const {
      userId,
      type = 'selection_promo',
      title = '',
      category = '',
      channelName = '',
      currentText = '',
      format = 'v2'
    } = req.body;

    if (!userId) {
      res.status(400).json({ error: 'Не указан ID пользователя' });
      return;
    }

    const pricing = await getPricingConfig(db);
    const aiTextCost = pricing.promoAndFolders.promoAiText;

    const userStmt = db.prepare('SELECT balance FROM users WHERE id = ? LIMIT 1');
    userStmt.bind([userId]);
    let currentBalance = 0;
    if (userStmt.step()) {
      currentBalance = Number(userStmt.getAsObject().balance || 0);
    }
    userStmt.free();

    if (aiTextCost > 0 && currentBalance < aiTextCost) {
      res.status(402).json({ error: `Недостаточно ИИрок на балансе (требуется ${formatIirkyCount(aiTextCost)})` });
      return;
    }

    if (aiTextCost > 0) {
      addTransactionWithBalanceUpdate(db, {
        userId,
        type: 'cost',
        amount: aiTextCost,
        description: `ИИ-улучшение текста (${type === 'folder' || type === 'folder_enhance' ? 'пост папки' : 'описание канала'})`,
        comment: title || channelName || 'Взаимный пиар'
      });
    }

    let generatedText = '';
    const cleanCurrent = String(currentText || '').trim();

    if (type === 'folder_enhance' || (type === 'folder' && cleanCurrent.length > 10)) {
      generatedText =
        `🔥 **Эксклюзивная подборка каналов: «${title || 'Топ Эксперты'}»**\n\n` +
        `🚀 Мы собрали проверенные авторские каналы по направлению **${category || 'Бизнес и саморазвитие'}** в одну удобную папку.\n\n` +
        `✨ **Что вас ждет внутри:**\n` +
        `• Авторские инсайды и свежая аналитика каждый день\n` +
        `• Практические кейсы, проверенные шаблоны и разборы\n` +
        `• Никакого спама и воды — только выжимка опыта\n\n` +
        `👇 *Добавьте папку в 1 клик по ссылке {{folder_link}} и получайте отборный контент прямо сейчас!*`;
    } else if (type === 'folder') {
      generatedText =
        `📂 **Официальная папка экспертных каналов: «${title || 'Бизнес & Медиа'}»**\n\n` +
        `Лучшие каналы по тематике **«${category || 'Бизнес и развитие'}»** теперь в одном месте!\n\n` +
        `💡 Подпишитесь на всю папку разом, чтобы не терять ценные посты и всегда быть в курсе трендов.\n\n` +
        `Жмите {{folder_link}} или кнопку ниже и забирайте доступ! ⬇️`;
    } else {
      generatedText = `Авторский канал «${channelName || 'Эксперт'}». Инсайды, практика и проверенные связки в сфере ${category || 'бизнеса и технологий'}. Без воды и шаблонов — только реальный опыт!`;
      if (generatedText.length > 195) {
        generatedText = generatedText.slice(0, 195);
      }
    }

    if (format === 'v2' && generatedText.length > 900) {
      generatedText = generatedText.slice(0, 897) + '...';
    }

    savePgDB();
    res.json({ success: true, text: generatedText, chargedIirky: aiTextCost });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoTemplatesAiRouter.post('/promo/generate-image', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const { userId, title = '', category = '', prompt = '' } = req.body;

    if (!userId) {
      res.status(400).json({ error: 'Не указан ID пользователя' });
      return;
    }

    const pricing = await getPricingConfig(db);
    const aiImageCost = pricing.promoAndFolders.promoAiImage;

    const userStmt = db.prepare('SELECT balance FROM users WHERE id = ? LIMIT 1');
    userStmt.bind([userId]);
    let currentBalance = 0;
    if (userStmt.step()) {
      currentBalance = Number(userStmt.getAsObject().balance || 0);
    }
    userStmt.free();

    if (aiImageCost > 0 && currentBalance < aiImageCost) {
      res.status(402).json({ error: `Недостаточно ИИрок! Требуется ${formatIirkyCount(aiImageCost)}, ваш баланс: ${currentBalance}` });
      return;
    }

    if (aiImageCost > 0) {
      addTransactionWithBalanceUpdate(db, {
        userId,
        type: 'cost',
        amount: aiImageCost,
        description: 'Генерация обложки папки через ИИ',
        comment: title || category || 'Обложка папки'
      });
    }

    const [coverDbPrompt, coverInfoVars] = await Promise.all([
      getRequiredScenarioPrompt('promo_folder_cover', 'default'),
      getPromptInfopovodVars(userId, 'image')
    ]);
    const imagePrompt = renderPromptTemplate(coverDbPrompt.user_prompt_template, {
      title: title || category || 'Digital Business',
      category: category || 'Telegram',
      custom_prompt: prompt.trim(),
      infopovod_block: coverInfoVars.infopovod_block
    });
    const imageUrl = await generatePollinationsImage(imagePrompt, 'flux');

    try {
      registerFileInStorage(db, {
        userId,
        name: `Обложка папки ${title || 'ИИ'}.jpg`,
        originalUrl: imageUrl,
        mimeType: 'image/jpeg',
        fileSize: 204800
      });
    } catch (e) {
      console.warn('Failed to register generated image in gallery files:', e);
    }

    savePgDB();
    res.json({ success: true, imageUrl, chargedIirky: aiImageCost });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoTemplatesAiRouter.post('/promo-folders/test-send-pm', async (req: Request, res: Response) => {
  try {
    const {
      telegramId,
      text,
      content,
      imageUrl,
      attachmentType,
      attachmentUrl,
      attachmentUrls,
      audioFormat,
      inlineButtons = [],
      messageFormat,
      telegramFolderLink = '',
      title = 'Папка'
    } = req.body;
    if (!telegramId) {
      res.status(400).json({ error: 'Не указан Telegram ID для отправки теста' });
      return;
    }

    const rawSingleMedia = String(attachmentUrl || imageUrl || '').trim();
    const resolvedSingleMedia = rawSingleMedia ? await resolvePublicMediaUrl(rawSingleMedia) : '';
    const rawListMedia = Array.isArray(attachmentUrls)
      ? attachmentUrls.map((u: any) => String(u || '').trim()).filter(Boolean)
      : [];
    const resolvedListMedia =
      rawListMedia.length > 0
        ? await Promise.all(rawListMedia.map((u: string) => resolvePublicMediaUrl(u)))
        : resolvedSingleMedia
        ? [resolvedSingleMedia]
        : [];

    const validLink = isValidTelegramFolderLink(telegramFolderLink) ? String(telegramFolderLink).trim() : '';
    const rawText = String(text || content || `📁 Приглашение в папку «${title}»`);
    const substitutedText = validLink ? substituteFolderLinkInText(rawText, validLink) : rawText;
    const substitutedButtons = validLink ? substituteFolderLinkInButtons(inlineButtons, validLink) : inlineButtons;

    let cleanText = await resolveAllPublicUrlsInText(substitutedText);
    const hasRichTags =
      /<(?:tg-slideshow|tg-collage)>|!\[.*?\]\([^\)]+\)|\[[\u200B\s]*\]\(https?:\/\/[^\s\)]+\)/i.test(cleanText);
    const isRich = messageFormat === 'rich' ? true : messageFormat === 'v2' ? false : hasRichTags || !cleanText;

    const requestedAttType = String(attachmentType || '').trim();
    let effectiveAttachmentType =
      requestedAttType && requestedAttType !== 'none'
        ? requestedAttType
        : resolvedListMedia.length > 1
        ? 'album'
        : resolvedSingleMedia || resolvedListMedia[0]
        ? 'photo'
        : 'none';
    let effectiveAttachmentUrl = resolvedSingleMedia || resolvedListMedia[0] || undefined;
    let effectiveAttachmentUrls: string[] | undefined = resolvedListMedia.length > 0 ? resolvedListMedia : undefined;

    if (isRich) {
      const dummyReq: any = {
        id: `test_folder_${Date.now()}`,
        dayOfWeek: 'Сегодня',
        category: 'Тест',
        requestTemplate: '',
        channel: String(telegramId),
        channels: [String(telegramId)],
        title: title || 'Папка',
        messageFormat: 'rich',
        attachmentType: effectiveAttachmentType,
        audioFormat: audioFormat || (effectiveAttachmentType === 'voice' ? 'voice' : 'audio'),
        inlineButtons: substitutedButtons
      };

      const result = await sendRichTelegramMessage(title || 'Папка', cleanText, dummyReq, {
        messageFormat: 'rich',
        attachmentType: effectiveAttachmentType as any,
        audioFormat: audioFormat || (effectiveAttachmentType === 'voice' ? 'voice' : 'audio'),
        attachmentUrl: effectiveAttachmentUrl,
        attachmentUrls: effectiveAttachmentUrls,
        inlineButtons: substitutedButtons,
        channels: [String(telegramId)],
        telegramId: Number(telegramId) || String(telegramId),
        isTest: true
      });

      if (result.ok) {
        res.json({ success: true, message: 'Тестовый Rich-пост папки успешно отправлен в ваши личные сообщения Telegram!' });
      } else {
        const err = result.error || 'Не удалось отправить сообщение';
        res.status(400).json({
          error:
            err.includes('chat not found') || err.includes('blocked') || err.includes('bot was stopped')
              ? 'Пожалуйста, сначала откройте нашего бота в Telegram и нажмите кнопку СТАРТ (/start), чтобы бот мог присылать вам сообщения.'
              : `Не удалось отправить сообщение: ${err}`
        });
      }
      return;
    }

    if (effectiveAttachmentType === 'none') {
      const extracted = extractEmbeddedMediaFromContent(cleanText);
      if (extracted.attachmentType !== 'none') {
        effectiveAttachmentType = extracted.attachmentType;
        effectiveAttachmentUrl = extracted.attachmentUrl ? await resolvePublicMediaUrl(extracted.attachmentUrl) : undefined;
        effectiveAttachmentUrls = extracted.attachmentUrls
          ? await Promise.all(extracted.attachmentUrls.map((u) => resolvePublicMediaUrl(u)))
          : undefined;
        cleanText = extracted.cleanContent;
      }
    }

    const dummyReq: any = {
      id: `test_folder_${Date.now()}`,
      dayOfWeek: 'Сегодня',
      category: 'Тест',
      requestTemplate: '',
      channel: String(telegramId),
      channels: [String(telegramId)],
      title: title || 'Папка',
      messageFormat: 'v2',
      attachmentType: effectiveAttachmentType,
      audioFormat: audioFormat || (effectiveAttachmentType === 'voice' ? 'voice' : 'audio'),
      inlineButtons: substitutedButtons
    };

    const result = await sendPromptToTelegram(title || 'Папка', cleanText, dummyReq, {
      messageFormat: 'v2',
      attachmentType: effectiveAttachmentType as any,
      audioFormat: audioFormat || (effectiveAttachmentType === 'voice' ? 'voice' : 'audio'),
      attachmentUrl: effectiveAttachmentUrl,
      attachmentUrls: effectiveAttachmentUrls,
      inlineButtons: substitutedButtons,
      channels: [String(telegramId)],
      telegramId: Number(telegramId) || String(telegramId),
      isTest: true
    });

    if (result.ok) {
      res.json({ success: true, message: 'Тестовый пост папки успешно отправлен в ваши личные сообщения Telegram!' });
    } else {
      const err = result.error || 'Не удалось отправить сообщение';
      res.status(400).json({
        error:
          err.includes('chat not found') || err.includes('blocked') || err.includes('bot was stopped')
            ? 'Пожалуйста, сначала откройте нашего бота в Telegram и нажмите кнопку СТАРТ (/start), чтобы бот мог присылать вам сообщения.'
            : `Не удалось отправить сообщение: ${err}`
      });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoTemplatesAiRouter.post('/promo-selections/test-send-pm', async (req: Request, res: Response) => {
  try {
    const {
      telegramId,
      selectionId,
      title = 'Подборка каналов',
      headerTitle = '',
      headerSubtitle = '',
      postText = '',
      imageUrl = '',
      inlineButtons = [],
      channels = []
    } = req.body;

    if (!telegramId) {
      res.status(400).json({ error: 'Не указан Telegram ID для отправки теста' });
      return;
    }

    const db = await getPgDB();
    let activeChannels: any[] = Array.isArray(channels) && channels.length > 0 ? channels : [];
    if (selectionId && activeChannels.length === 0) {
      const cStmt = db.prepare(
        "SELECT * FROM promo_selection_channels WHERE selection_id = ? AND status = 'active' ORDER BY joined_at ASC"
      );
      cStmt.bind([selectionId]);
      while (cStmt.step()) {
        activeChannels.push(cStmt.getAsObject());
      }
      cStmt.free();
    }

    let unifiedText = '';
    const resolvedImageUrl = imageUrl && String(imageUrl).trim() ? await resolvePublicMediaUrl(String(imageUrl).trim()) : '';
    const mainHeader = (headerTitle || title || 'Подборка экспертных каналов').trim();

    if (postText && postText.trim()) {
      unifiedText = postText.trim();
      if (resolvedImageUrl && !unifiedText.includes(resolvedImageUrl)) {
        unifiedText = `![](${resolvedImageUrl})\n\n${unifiedText}`;
      }
    } else {
      const parts: string[] = [];
      if (resolvedImageUrl) parts.push(`![](${resolvedImageUrl})`);
      if (mainHeader) parts.push(`# ${mainHeader}`);
      if (headerSubtitle && headerSubtitle.trim()) parts.push(headerSubtitle.trim());
      if (activeChannels.length > 0) {
        const channelBlocks = activeChannels.map((ch) => {
          const chName = (ch.channel_name || 'Канал').trim();
          const rawUser = (ch.channel_username || '').replace(/^@/, '').trim();
          const directLink = rawUser ? `https://t.me/${rawUser}` : 'https://t.me/';
          const avatar = (ch.channel_avatar_url || '').trim();
          const bio = (ch.promo_text || '').trim().slice(0, 200);
          const topLines = [
            `## [${chName}](${directLink})`,
            avatar ? `![](${avatar})` : '',
            bio ? `<i>${bio}</i>` : ''
          ].filter(Boolean);
          const subscribeLine = `<tg-button-row align="center">\n  <tg-button type="url" style="primary" url="${directLink}">✅ Подписаться на канал</tg-button>\n</tg-button-row>`;
          return `${topLines.join('\n')}\n\n\n${subscribeLine}`;
        });
        parts.push(channelBlocks.join('\n\n'));
      }
      unifiedText = parts.join('\n\n');
    }

    unifiedText = await resolveAllPublicUrlsInText(unifiedText);

    const dummyReq: any = {
      id: `test_selection_${Date.now()}`,
      dayOfWeek: 'Сегодня',
      category: 'Подборка',
      requestTemplate: '',
      channel: String(telegramId),
      channels: [String(telegramId)],
      title: mainHeader,
      messageFormat: 'rich',
      inlineButtons
    };

    const result = await sendRichTelegramMessage(mainHeader, unifiedText, dummyReq, {
      messageFormat: 'rich',
      attachmentUrl: resolvedImageUrl || undefined,
      inlineButtons,
      channels: [String(telegramId)],
      telegramId: Number(telegramId) || String(telegramId),
      isTest: true
    });

    if (result.ok) {
      res.json({ success: true, message: 'Тестовый пост подборки успешно отправлен в ваши личные сообщения Telegram!' });
    } else {
      const err = result.error || 'Не удалось отправить тестовую подборку';
      res.status(400).json({
        error:
          err.includes('chat not found') || err.includes('blocked') || err.includes('bot was stopped')
            ? 'Пожалуйста, сначала откройте нашего бота в Telegram и нажмите кнопку СТАРТ (/start), чтобы бот мог присылать вам сообщения.'
            : `Не удалось отправить сообщение: ${err}`
      });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoTemplatesAiRouter.get('/promo-folders/templates', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const userId = req.query.userId ? String(req.query.userId) : '';
    const type = req.query.type ? String(req.query.type) : '';

    let sql = 'SELECT * FROM promo_folder_templates WHERE 1=1';
    const params: any[] = [];

    if (userId) {
      sql += " AND (user_id = ? OR user_id = 'system')";
      params.push(userId);
    }
    if (type) {
      sql += ' AND template_type = ?';
      params.push(type);
    }
    sql += ' ORDER BY created_at DESC';

    const stmt = db.prepare(sql);
    if (params.length > 0) stmt.bind(params);

    const items: any[] = [];
    while (stmt.step()) {
      const row: any = stmt.getAsObject();
      let parsedCategories = [];
      let parsedButtons = [];
      try {
        if (row.categories) parsedCategories = JSON.parse(String(row.categories));
      } catch {}
      try {
        if (row.inline_buttons) parsedButtons = JSON.parse(String(row.inline_buttons));
      } catch {}
      items.push({ ...row, categories: parsedCategories, inline_buttons: parsedButtons });
    }
    stmt.free();

    res.json({ success: true, templates: items });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoTemplatesAiRouter.post('/promo-folders/templates', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    const {
      userId = '16926299042',
      templateType = 'folder',
      name,
      title,
      categories = [],
      imageUrl = '',
      postText = '',
      messageFormat = 'v2',
      inlineButtons = [],
      rulesInstruction = '48 часов в ленте, 3 часа в топе',
      minSubscribers = 0,
      minParticipants = 10,
      maxParticipants = 10,
      timezone = 'Europe/Moscow'
    } = req.body;

    const cleanName = String(name || title || 'Новый шаблон').trim();
    if (!cleanName) {
      res.status(400).json({ error: 'Пожалуйста, укажите название шаблона' });
      return;
    }

    const templateId = `ftpl_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const nowIso = new Date().toISOString();

    db.run(
      `INSERT INTO promo_folder_templates (
        id, user_id, template_type, name, title, categories, image_url,
        post_text, message_format, inline_buttons, rules_instruction,
        min_subscribers, min_participants, max_participants, timezone, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        templateId,
        userId,
        templateType,
        cleanName,
        title || '',
        JSON.stringify(categories),
        imageUrl || '',
        postText || '',
        messageFormat || 'v2',
        JSON.stringify(inlineButtons),
        rulesInstruction || '',
        Number(minSubscribers) || 0,
        Math.max(1, Number(minParticipants) || 10),
        Number(maxParticipants) || 10,
        timezone || 'Europe/Moscow',
        nowIso,
        nowIso
      ]
    );

    savePgDB();
    res.json({ success: true, templateId });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

promoTemplatesAiRouter.delete('/promo-folders/templates/:id', async (req: Request, res: Response) => {
  try {
    const db = await getPgDB();
    db.run('DELETE FROM promo_folder_templates WHERE id = ?', [req.params.id]);
    savePgDB();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
