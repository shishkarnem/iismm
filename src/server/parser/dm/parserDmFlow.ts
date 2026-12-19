import crypto from 'crypto';
import { InlineButton } from '../../../types';
import { formatIirkyCount } from '../../../shared/pricingConfig';
import { DB } from '../../db';
import { getPgDB, pgQuery } from '../../db/postgres';
import { getAllSceneriesFromDb } from '../../db/sceneriesTable';
import { getUserByTelegramIdFromDb } from '../../db/usersTable';
import { reserveIirkyHold, settleIirkyHold, releaseIirkyHold } from '../../billing/atomicIirkyLedger';
import { getPricingConfigFromDb } from '../../pricing/pricingService';
import { normalizeContentForHash } from '../../telegram/publishDedupGuard';
import { rewriteContentWithOptionalStyle } from '../../scenarios/nodes/aiRewriteRunner';
import { listUserPostStylesFromDb } from '../../scenarios/styling/postStylesDb';
import { runFullScenarioGraphExecution } from '../../scenarios/runners/scenarioFullRunner';
import { deliverOrQueuePost } from '../../crosspost/channelQueueService';
import { callParserBotTelegramApi } from '../parserBotConfig';
import { ensureParserSchema } from '../parserSchema';
import { enqueueParsedMessageWithAlbumBuffer, NormalizedParsedPost } from '../parserDedupAndMedia';
import {
  sendParserRegistrationRequiredRichMessage,
  sendParserWelcomeRichMessage
} from './parserDmRichSender';

export interface ParserBotSessionRow {
  id: string;
  telegramUserId: string;
  chatId: string;
  userId: string;
  sourceChannel: string;
  sourceUrl: string;
  originalText: string;
  currentText: string;
  mediaUrls: string[];
  attachmentType: string;
  inlineButtons: InlineButton[][];
  detectedFormat: 'rich' | 'v2';
  formatMode: 'auto' | 'rich' | 'v2';
  targetChannel: string;
  styleId: string;
  styleTitle: string;
  botScenarioId: string;
  duplicateWarning: string;
  status: string;
  controlMessageId: number;
  awaitingPromptReply: boolean;
}

function rowToSession(row: any): ParserBotSessionRow {
  let media: string[] = [];
  try {
    media = JSON.parse(String(row.media_urls_json || row.attachment_urls_json || '[]'));
  } catch {}
  let buttons: InlineButton[][] = [];
  try {
    const parsedBtn = JSON.parse(String(row.inline_buttons_json || '[]'));
    if (Array.isArray(parsedBtn)) buttons = parsedBtn;
  } catch {}
  const rawDetected = String(row.detected_format || row.message_format || 'v2');
  const rawMode = String(row.format_mode || 'auto');

  return {
    id: String(row.id || ''),
    telegramUserId: String(row.telegram_user_id || ''),
    chatId: String(row.chat_id || row.source_chat_id || row.telegram_user_id || ''),
    userId: String(row.user_id || ''),
    sourceChannel: String(row.source_channel || row.source_chat_title || ''),
    sourceUrl: String(row.source_url || ''),
    originalText: String(row.original_text || ''),
    currentText: String(row.current_text || ''),
    mediaUrls: Array.isArray(media) ? media : [],
    attachmentType: String(row.attachment_type || 'none'),
    inlineButtons: buttons,
    detectedFormat: rawDetected === 'rich' ? 'rich' : 'v2',
    formatMode: rawMode === 'rich' || rawMode === 'v2' ? rawMode : 'auto',
    targetChannel: String(row.target_channel || ''),
    styleId: String(row.style_id || ''),
    styleTitle: String(row.style_title || ''),
    botScenarioId: String(row.bot_scenario_id || ''),
    duplicateWarning: String(row.duplicate_warning || ''),
    status: String(row.status || row.state || 'draft'),
    controlMessageId: Number(row.control_message_id || row.last_bot_message_id || 0),
    awaitingPromptReply: Number(row.awaiting_prompt_reply || 0) !== 0
  };
}

function resolveSessionEffectiveFormat(session: ParserBotSessionRow): 'rich' | 'v2' {
  if (session.formatMode === 'rich') return 'rich';
  if (session.formatMode === 'v2') return 'v2';
  return session.detectedFormat === 'rich' ? 'rich' : 'v2';
}

function getFormatButtonLabel(session: ParserBotSessionRow): string {
  if (session.formatMode === 'auto') {
    return session.detectedFormat === 'rich' ? 'Авто (Rich)' : 'Авто (v2)';
  }
  return session.formatMode === 'rich' ? 'Rich' : 'v2';
}

function getUserChannelsForParser(userId: string): Array<{ key: string; name: string }> {
  const channels = DB.getChannels?.(userId) || [];
  const filtered = channels.filter((c) => !c.userId || String(c.userId) === String(userId));
  const list = filtered.length > 0 ? filtered : channels;
  const seen = new Set<string>();
  const out: Array<{ key: string; name: string }> = [];
  for (const c of list) {
    const key = String(c.username || c.id || '').trim();
    if (!key) continue;
    const norm = key.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push({
      key,
      name: String(c.name || c.username || c.id || '').trim()
    });
  }
  return out;
}

async function getUserScenariosForParserDm(userId: string): Promise<Array<{ id: string; name: string; priority: number }>> {
  let all: any[] = [];
  try {
    all = DB.getScenarios?.(userId) || [];
  } catch {}
  if (all.length === 0) {
    try {
      const db = await getPgDB();
      all = getAllSceneriesFromDb(db).filter((s) => String(s.userId || '') === String(userId));
    } catch {}
  }

  return all
    .filter((s) => s && s.enabled !== false && Array.isArray(s.nodes) && s.nodes.length > 0)
    .map((s) => {
      const hasWebhookOrRewrite = s.nodes.some(
        (n: any) => n?.type === 'trigger_telegram_webhook' || n?.type === 'ai_rewrite'
      );
      return {
        id: String(s.id),
        name: String(s.name || 'Сценарий').trim(),
        priority: hasWebhookOrRewrite ? 1 : 0
      };
    })
    .sort((a, b) => b.priority - a.priority);
}

/**
 * Resolves a registered ИИsmm cabinet strictly by Telegram user ID (`users.telegram_id`).
 * Never confuses `telegram_id` with 11-digit `users.id` UID and never auto-registers from @iismmAI.
 */
async function resolveRegisteredUserByTelegramId(tgUserId: string | number): Promise<string | null> {
  const cleanTg = String(tgUserId || '').trim();
  if (!cleanTg || !/^\d+$/.test(cleanTg)) return null;

  try {
    const sqlDb = await getPgDB();
    const row = getUserByTelegramIdFromDb(sqlDb, Number(cleanTg));
    if (row?.id) return String(row.id);
  } catch {}

  try {
    const pgRes = await pgQuery<{ id: string }>(
      `SELECT id FROM users WHERE CAST(telegram_id AS TEXT) = $1 LIMIT 1`,
      [cleanTg],
      { safeMode: true, retries: 1 }
    );
    if (pgRes.rows?.[0]?.id) return String(pgRes.rows[0].id);
  } catch {}

  const memUser = DB.getUsers?.().find((u) => String(u.telegramId || '').trim() === cleanTg);
  return memUser?.id ? String(memUser.id) : null;
}

async function checkUserCrossDuplicate(
  userId: string,
  plainText: string,
  attachmentUrls: string[]
): Promise<string> {
  const norm = normalizeContentForHash(plainText);
  if (!norm || norm.length < 18) return '';

  try {
    const userPosts = DB.getDayRequests?.(userId) || [];
    const matchedPost = userPosts.find((p) => {
      const pNorm = normalizeContentForHash(p.postText || p.title || '');
      if (pNorm && pNorm.length >= 18 && (pNorm === norm || pNorm.includes(norm.slice(0, 80)))) {
        return true;
      }
      if (attachmentUrls.length > 0 && p.attachmentUrl && attachmentUrls.includes(p.attachmentUrl)) {
        return true;
      }
      return false;
    });
    if (matchedPost) {
      return `Похожий пост уже есть в вашей базе («${String(matchedPost.title || 'Без названия').slice(0, 42)}»)`;
    }
  } catch {}

  try {
    const hash = crypto.createHash('sha256').update(norm).digest('hex');
    const rssRes = await pgQuery<{ title: string }>(
      `SELECT title FROM rss_seen_items WHERE user_id = $1 AND content_hash = $2 LIMIT 1`,
      [userId, hash],
      { safeMode: true, retries: 1 }
    );
    if (rssRes.rows?.[0]) {
      return `Совпадает с материалом из вашей RSS-ленты («${String(rssRes.rows[0].title || '').slice(0, 42)}»)`;
    }
  } catch {}

  return '';
}

function buildSessionControlKeyboard(
  session: ParserBotSessionRow,
  userScenarios: Array<{ id: string; name: string }> = []
) {
  const targetLabel = session.targetChannel || 'Выбрать канал';
  const styleShort = session.styleTitle
    ? session.styleTitle.replace(/^👑\s*/, '').slice(0, 15)
    : 'Стиль канала';
  const fmtLabel = getFormatButtonLabel(session);
  const pricing = getPricingConfigFromDb();
  const rwCost = Number(pricing.scenarioAi.aiRewritePrompt ?? 2);
  const rwStyleCost = rwCost + Number(pricing.scenarioAi.aiRewriteStyleExtra ?? 1);

  const selectedScen =
    userScenarios.find((s) => s.id === session.botScenarioId) || userScenarios[0];

  const rows: any[][] = [
    [
      { text: `📡 Канал: ${targetLabel}`, callback_data: `ps_chan:${session.id}` },
      { text: `🎨 Стиль: ${styleShort}`, callback_data: `ps_style:${session.id}` }
    ],
    [
      { text: `🧩 Формат: ${fmtLabel}`, callback_data: `ps_fmt:${session.id}` },
      ...(selectedScen
        ? [{ text: `⚡ Сценарий: ${selectedScen.name.slice(0, 14)}`, callback_data: `ps_scensel:${session.id}` }]
        : [])
    ],
    [
      { text: `✍️ Рерайт ИИ (${formatIirkyCount(rwCost)})`, callback_data: `ps_rw:${session.id}:0` },
      { text: `✨ Рерайт + стиль (${formatIirkyCount(rwStyleCost)})`, callback_data: `ps_rw:${session.id}:1` }
    ],
    [
      { text: '✏️ Изменить по промпту', callback_data: `ps_prompt:${session.id}` },
      { text: '📝 В черновики', callback_data: `ps_draft:${session.id}` }
    ]
  ];

  if (selectedScen) {
    rows.push([
      { text: `🚀 Запустить «${selectedScen.name.slice(0, 24)}»`, callback_data: `ps_scen:${session.id}` }
    ]);
  }

  rows.push([
    { text: '⏳ В очередь канала', callback_data: `ps_queue:${session.id}` },
    { text: '📤 Отправить сейчас', callback_data: `ps_now:${session.id}` }
  ]);

  return { inline_keyboard: rows };
}

function buildSessionPreviewText(session: ParserBotSessionRow, statusNote?: string): string {
  const bodyPlain = session.currentText
    .replace(/<[^>]+>/g, '')
    .trim()
    .slice(0, 2300);
  const lines: string[] = [];
  lines.push(`📥 Пост готов к обработке${session.sourceChannel ? ` (источник: ${session.sourceChannel})` : ''}`);
  lines.push(`📡 Целевой канал: ${session.targetChannel || 'не выбран'}`);
  lines.push(`🧩 Формат публикации: ${getFormatButtonLabel(session)}`);
  if (session.styleTitle) {
    lines.push(`🎨 Выбранный стиль: ${session.styleTitle}`);
  }
  if (session.mediaUrls.length > 0) {
    lines.push(`🖼 Медиа: ${session.mediaUrls.length} шт. (${session.attachmentType})`);
  }
  if (session.inlineButtons.length > 0) {
    const count = session.inlineButtons.reduce((sum, r) => sum + r.length, 0);
    lines.push(`🔘 Сохранены инлайн-кнопки: ${count} шт.`);
  }
  if (session.duplicateWarning) {
    lines.push(`⚠️ Внимание: ${session.duplicateWarning}`);
  }
  lines.push('');
  lines.push(bodyPlain || '(только медиавложение)');
  if (statusNote) {
    lines.push('');
    lines.push(`ℹ️ ${statusNote}`);
  }
  return lines.join('\n').slice(0, 4000);
}

async function saveSession(session: ParserBotSessionRow): Promise<void> {
  await ensureParserSchema();
  const nowIso = new Date().toISOString();
  const effectiveFmt = resolveSessionEffectiveFormat(session);
  const mediaJson = JSON.stringify(session.mediaUrls || []);
  const buttonsJson = JSON.stringify(session.inlineButtons || []);

  await pgQuery(
    `INSERT INTO parser_bot_sessions (
       id, telegram_user_id, chat_id, source_chat_id, user_id,
       source_channel, source_chat_title, source_url,
       original_text, current_text, message_format,
       media_urls_json, attachment_urls_json, attachment_type,
       inline_buttons_json, detected_format, format_mode,
       target_channel, style_id, style_title, bot_scenario_id,
       duplicate_warning, status, state,
       control_message_id, last_bot_message_id, awaiting_prompt_reply,
       created_at, updated_at
     ) VALUES (
       $1, $2, $3, $3, $4,
       $5, $5, $6,
       $7, $8, $9,
       $10, $10, $11,
       $12, $13, $14,
       $15, $16, $17, $18,
       $19, $20, $20,
       $21, $22, $23,
       $24, $24
     )
     ON CONFLICT (id) DO UPDATE SET
       user_id = EXCLUDED.user_id,
       current_text = EXCLUDED.current_text,
       message_format = EXCLUDED.message_format,
       detected_format = EXCLUDED.detected_format,
       format_mode = EXCLUDED.format_mode,
       target_channel = EXCLUDED.target_channel,
       style_id = EXCLUDED.style_id,
       style_title = EXCLUDED.style_title,
       bot_scenario_id = EXCLUDED.bot_scenario_id,
       duplicate_warning = EXCLUDED.duplicate_warning,
       status = EXCLUDED.status,
       state = EXCLUDED.state,
       control_message_id = EXCLUDED.control_message_id,
       last_bot_message_id = EXCLUDED.last_bot_message_id,
       awaiting_prompt_reply = EXCLUDED.awaiting_prompt_reply,
       updated_at = EXCLUDED.updated_at`,
    [
      session.id,
      session.telegramUserId,
      session.chatId,
      session.userId,
      session.sourceChannel,
      session.sourceUrl,
      session.originalText,
      session.currentText,
      effectiveFmt,
      mediaJson,
      session.attachmentType,
      buttonsJson,
      session.detectedFormat,
      session.formatMode,
      session.targetChannel,
      session.styleId,
      session.styleTitle,
      session.botScenarioId,
      session.duplicateWarning,
      session.status,
      session.controlMessageId,
      String(session.controlMessageId || 0),
      session.awaitingPromptReply ? 1 : 0,
      nowIso
    ],
    { safeMode: false, retries: 2 }
  );
}

async function getSessionById(sessionId: string): Promise<ParserBotSessionRow | null> {
  await ensureParserSchema();
  const res = await pgQuery<any>(
    `SELECT * FROM parser_bot_sessions WHERE id = $1 LIMIT 1`,
    [sessionId],
    { safeMode: true, retries: 1 }
  );
  if (!res.rows || res.rows.length === 0) return null;
  return rowToSession(res.rows[0]);
}

async function sendBotMessage(chatId: string, text: string, replyMarkup?: any): Promise<number> {
  const res = await callParserBotTelegramApi({
    endpoint: 'sendMessage',
    body: {
      chat_id: chatId,
      text: text.slice(0, 4096),
      disable_web_page_preview: true,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {})
    }
  });
  return Number(res?.result?.message_id || 0);
}

async function deleteBotMessageQuietly(chatId: string, messageId: number): Promise<void> {
  if (!chatId || !messageId) return;
  await callParserBotTelegramApi({
    endpoint: 'deleteMessage',
    body: { chat_id: chatId, message_id: messageId }
  }).catch(() => null);
}

async function updateBotControlMessage(session: ParserBotSessionRow, statusNote?: string): Promise<void> {
  const userScenarios =
    session.userId && !session.userId.startsWith('pending:')
      ? await getUserScenariosForParserDm(session.userId)
      : [];
  const text = buildSessionPreviewText(session, statusNote);
  const replyMarkup = buildSessionControlKeyboard(session, userScenarios);

  if (session.controlMessageId > 0) {
    const edited = await callParserBotTelegramApi({
      endpoint: 'editMessageText',
      body: {
        chat_id: session.chatId,
        message_id: session.controlMessageId,
        text,
        disable_web_page_preview: true,
        reply_markup: replyMarkup
      }
    }).catch(() => null);
    if (edited?.ok) return;
  }

  const msgId = await sendBotMessage(session.chatId, text, replyMarkup).catch(() => 0);
  if (msgId > 0) {
    session.controlMessageId = msgId;
    await saveSession(session);
  }
}

async function handleAwaitingPromptReply(session: ParserBotSessionRow, promptText: string): Promise<void> {
  const pricing = getPricingConfigFromDb();
  const hasStyle = Boolean(session.styleId && session.styleId !== 'none');
  const cost =
    Number(pricing.scenarioAi.aiRewritePrompt ?? 2) +
    (hasStyle ? Number(pricing.scenarioAi.aiRewriteStyleExtra ?? 1) : 0);
  const effectiveFmt = resolveSessionEffectiveFormat(session);

  const holdKey = `dm_rw_${session.id}_${Date.now()}`;
  const hold = await reserveIirkyHold({
    idempotencyKey: holdKey,
    userId: session.userId,
    entityType: 'parser_dm_rewrite',
    entityId: session.id,
    amount: cost,
    description: 'Рерайт поста в личке бота-парсера'
  });

  if (hold.insufficientBalance) {
    session.awaitingPromptReply = false;
    await saveSession(session);
    await sendBotMessage(
      session.chatId,
      `Недостаточно Иирок для рерайта (нужно ${formatIirkyCount(cost)}, доступно ${hold.availableBalance ?? 0}).`
    );
    return;
  }

  try {
    const rwRes = await rewriteContentWithOptionalStyle({
      sourceText: session.currentText || session.originalText,
      topic: session.sourceChannel,
      sourceUrl: session.sourceUrl,
      messageFormat: effectiveFmt,
      rewriteInstructions: promptText,
      useStyle: hasStyle,
      styleId: session.styleId || undefined,
      styleTitle: session.styleTitle || undefined,
      userId: session.userId,
      hasMedia: session.mediaUrls.length > 0
    });

    if (hold.holdId && !String(hold.holdId).startsWith('hold_zero_')) {
      await settleIirkyHold({
        holdId: hold.holdId,
        idempotencyKey: holdKey,
        userId: session.userId,
        actualCost: rwRes.actualCost,
        description: rwRes.usedStyle
          ? 'Рерайт в боте-парсере со стилем канала'
          : 'Рерайт в боте-парсере по промпту'
      });
    }

    session.currentText = rwRes.text;
    session.awaitingPromptReply = false;
    await saveSession(session);
    await updateBotControlMessage(
      session,
      `Готово! Текст переписан по вашему промпту (формат: ${effectiveFmt}, списано ${formatIirkyCount(rwRes.actualCost)}). Выберите действие ниже.`
    );
  } catch (err: any) {
    if (hold.holdId && !String(hold.holdId).startsWith('hold_zero_')) {
      await releaseIirkyHold(hold.holdId, session.userId).catch(() => null);
    }
    session.awaitingPromptReply = false;
    await saveSession(session);
    await sendBotMessage(
      session.chatId,
      `Ошибка рерайта: ${err?.message || 'попробуйте ещё раз'}. Иирки не списаны.`
    );
  }
}

export async function handleParserBotPrivateMessage(msg: any, updateId?: string): Promise<void> {
  const chatId = String(msg?.chat?.id || '');
  const tgUserId = String(msg?.from?.id || '');
  if (!chatId || !tgUserId || msg?.from?.is_bot) return;

  const text = String(msg?.text || msg?.caption || '').trim();
  const isForwarded = Boolean(
    msg?.forward_origin || msg?.forward_from_chat || msg?.forward_from || msg?.forward_date
  );

  const userId = await resolveRegisteredUserByTelegramId(tgUserId);

  if (text === '/start' || text === '/help' || text.startsWith('/start ')) {
    if (userId) {
      await sendParserWelcomeRichMessage(chatId);
    } else {
      await sendParserRegistrationRequiredRichMessage(chatId);
    }
    return;
  }

  // Check if registered user is replying with a custom rewrite prompt to an active session
  if (userId && !isForwarded && text && !msg?.photo && !msg?.video && !msg?.document) {
    const recentRes = await pgQuery<any>(
      `SELECT * FROM parser_bot_sessions WHERE CAST(telegram_user_id AS TEXT) = $1 AND awaiting_prompt_reply = 1 ORDER BY updated_at DESC LIMIT 1`,
      [tgUserId],
      { safeMode: true, retries: 1 }
    ).catch(() => ({ rows: [] as any[] }));
    if (recentRes.rows && recentRes.rows.length > 0) {
      const activeSess = rowToSession(recentRes.rows[0]);
      if (activeSess.userId === userId) {
        await handleAwaitingPromptReply(activeSess, text);
        return;
      }
    }
  }

  // Immediately acknowledge incoming post/album so heavy video/photo uploads don't look unresponsive
  const mediaGroupId = String(msg?.media_group_id || '').trim();
  let ackMsgId = 0;
  if (!mediaGroupId) {
    ackMsgId = await sendBotMessage(chatId, '⏳ Получаю пост, загружаю медиа в облако и определяю формат…').catch(() => 0);
  }

  enqueueParsedMessageWithAlbumBuffer({
    message: msg,
    updateId: updateId || String(msg?.message_id || Date.now()),
    ownerUserId: userId || `pending:${tgUserId}`,
    onComplete: async (post: NormalizedParsedPost) => {
      if (!userId) {
        await deleteBotMessageQuietly(chatId, ackMsgId);
        const pendingSession: ParserBotSessionRow = {
          id: `ps_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
          telegramUserId: tgUserId,
          chatId,
          userId: `pending:${tgUserId}`,
          sourceChannel: post.forwardSourceTitle || post.chatTitle || 'Личные сообщения',
          sourceUrl: post.postUrl || '',
          originalText: post.text,
          currentText: post.text,
          mediaUrls: post.attachmentUrls,
          attachmentType: post.attachmentType,
          inlineButtons: post.inlineButtons || [],
          detectedFormat: post.detectedFormat,
          formatMode: 'auto',
          targetChannel: '',
          styleId: '',
          styleTitle: '',
          botScenarioId: '',
          duplicateWarning: '',
          status: 'pending_registration',
          controlMessageId: 0,
          awaitingPromptReply: false
        };
        await saveSession(pendingSession);
        await sendParserRegistrationRequiredRichMessage(chatId, pendingSession.id);
        return;
      }

      const userChans = getUserChannelsForParser(userId);
      const defaultTarget = userChans[0]?.key || '';
      const userStyles = await listUserPostStylesFromDb(userId).catch(() => []);
      const firstStyle = userStyles[0];
      const userScenarios = await getUserScenariosForParserDm(userId);
      const duplicateWarning = await checkUserCrossDuplicate(
        userId,
        post.plainText || post.text,
        post.attachmentUrls
      );

      const session: ParserBotSessionRow = {
        id: `ps_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
        telegramUserId: tgUserId,
        chatId,
        userId,
        sourceChannel: post.forwardSourceTitle || post.chatTitle || 'Личные сообщения',
        sourceUrl: post.postUrl || '',
        originalText: post.text,
        currentText: post.text,
        mediaUrls: post.attachmentUrls,
        attachmentType: post.attachmentType,
        inlineButtons: post.inlineButtons || [],
        detectedFormat: post.detectedFormat,
        formatMode: 'auto',
        targetChannel: defaultTarget,
        styleId: firstStyle?.id || '',
        styleTitle: firstStyle?.title || '',
        botScenarioId: userScenarios[0]?.id || '',
        duplicateWarning,
        status: 'draft',
        controlMessageId: ackMsgId,
        awaitingPromptReply: false
      };

      await saveSession(session);
      await updateBotControlMessage(session);
    }
  });
}

export async function handleParserBotCallbackQuery(callbackQuery: any): Promise<void> {
  const cbId = String(callbackQuery?.id || '');
  const data = String(callbackQuery?.data || '');
  const tgUserId = String(callbackQuery?.from?.id || '');
  const chatId = String(callbackQuery?.message?.chat?.id || tgUserId || '');
  if (!cbId || !data) return;

  const ack = async (alertText?: string, showAlert = false) => {
    await callParserBotTelegramApi({
      endpoint: 'answerCallbackQuery',
      body: {
        callback_query_id: cbId,
        ...(alertText ? { text: alertText.slice(0, 190), show_alert: showAlert } : {})
      }
    }).catch(() => null);
  };

  const parts = data.split(':');
  const action = parts[0];
  const sessionId = parts[1] || '';
  const param = parts[2] || '';

  // Handle registration verification check via @IIrkiBot / iismm.ru
  if (action === 'ps_verify') {
    const resolvedUserId = await resolveRegisteredUserByTelegramId(tgUserId);
    if (!resolvedUserId) {
      await ack(
        'Регистрация пока не найдена. Запустите основного бота @IIrkiBot или войдите по почте на iismm.ru, затем нажмите снова.',
        true
      );
      return;
    }

    if (!sessionId || sessionId === 'start') {
      await ack('Регистрация подтверждена! Добро пожаловать в ИИsmm.');
      await sendParserWelcomeRichMessage(chatId);
      return;
    }

    const pending = await getSessionById(sessionId);
    if (!pending || pending.telegramUserId !== tgUserId) {
      await ack('Регистрация подтверждена! Перешлите пост снова.');
      await sendParserWelcomeRichMessage(chatId);
      return;
    }

    const userChans = getUserChannelsForParser(resolvedUserId);
    const userStyles = await listUserPostStylesFromDb(resolvedUserId).catch(() => []);
    const userScenarios = await getUserScenariosForParserDm(resolvedUserId);

    pending.userId = resolvedUserId;
    pending.status = 'draft';
    pending.targetChannel = pending.targetChannel || userChans[0]?.key || '';
    pending.styleId = pending.styleId || userStyles[0]?.id || '';
    pending.styleTitle = pending.styleTitle || userStyles[0]?.title || '';
    pending.botScenarioId = pending.botScenarioId || userScenarios[0]?.id || '';
    pending.duplicateWarning = await checkUserCrossDuplicate(
      resolvedUserId,
      pending.originalText,
      pending.mediaUrls
    );
    await saveSession(pending);
    await ack('Кабинет подтверждён! Открываю ваш пост.');
    await updateBotControlMessage(pending, 'Регистрация подтверждена! Пост готов к обработке.');
    return;
  }

  const session = await getSessionById(sessionId);
  if (!session || session.telegramUserId !== tgUserId) {
    await ack('Сессия не найдена или устарела');
    return;
  }

  if (session.userId.startsWith('pending:')) {
    const resolvedUserId = await resolveRegisteredUserByTelegramId(tgUserId);
    if (!resolvedUserId) {
      await ack('Сначала завершите регистрацию в @IIrkiBot или на iismm.ru', true);
      return;
    }
    session.userId = resolvedUserId;
    await saveSession(session);
  }

  if (action === 'ps_chan') {
    const chans = getUserChannelsForParser(session.userId);
    if (chans.length === 0) {
      await ack('Сначала подключите канал в ИИsmm');
      return;
    }
    const idx = chans.findIndex((c) => c.key === session.targetChannel);
    const nextChan = chans[(idx + 1) % chans.length];
    session.targetChannel = nextChan.key;
    await saveSession(session);
    await ack(`Канал: ${nextChan.key}`);
    await updateBotControlMessage(session, `Целевой канал переключен на ${nextChan.key}`);
    return;
  }

  if (action === 'ps_style') {
    const styles = await listUserPostStylesFromDb(session.userId).catch(() => []);
    if (styles.length === 0) {
      await ack('Пользовательских стилей пока нет — используется обычный промпт');
      return;
    }
    const idx = styles.findIndex((s) => s.id === session.styleId);
    const nextStyle = idx === styles.length - 1 ? null : styles[idx + 1];
    session.styleId = nextStyle ? nextStyle.id : '';
    session.styleTitle = nextStyle ? nextStyle.title : '';
    await saveSession(session);
    await ack(nextStyle ? `Стиль: ${nextStyle.title}` : 'Стиль отключён');
    await updateBotControlMessage(
      session,
      nextStyle ? `Выбран стиль: ${nextStyle.title}` : 'Стиль отключён'
    );
    return;
  }

  if (action === 'ps_fmt') {
    const order: Array<'auto' | 'rich' | 'v2'> = ['auto', 'rich', 'v2'];
    const idx = order.indexOf(session.formatMode);
    session.formatMode = order[(idx + 1) % order.length];
    await saveSession(session);
    const label = getFormatButtonLabel(session);
    await ack(`Формат: ${label}`);
    await updateBotControlMessage(session, `Формат переключен на: ${label}`);
    return;
  }

  if (action === 'ps_scensel') {
    const scenarios = await getUserScenariosForParserDm(session.userId);
    if (scenarios.length === 0) {
      await ack('Активных сценариев не найдено');
      return;
    }
    const idx = scenarios.findIndex((s) => s.id === session.botScenarioId);
    const next = scenarios[(idx + 1) % scenarios.length];
    session.botScenarioId = next.id;
    await saveSession(session);
    await ack(`Сценарий: ${next.name}`);
    await updateBotControlMessage(session, `Выбран сценарий: «${next.name}»`);
    return;
  }

  if (action === 'ps_scen') {
    const scenarios = await getUserScenariosForParserDm(session.userId);
    const scen = scenarios.find((s) => s.id === session.botScenarioId) || scenarios[0];
    if (!scen) {
      await ack('Активных сценариев не найдено');
      return;
    }
    const effectiveFmt = resolveSessionEffectiveFormat(session);
    const effectiveButtons =
      effectiveFmt === 'v2' && session.attachmentType === 'album' ? [] : session.inlineButtons;
    const firstTitle =
      session.currentText
        .replace(/<[^>]+>/g, '')
        .split('\n')
        .map((s) => s.trim())
        .find(Boolean)
        ?.slice(0, 90) || session.sourceChannel || 'Пост из бота-парсера';

    await ack(`Запускаю сценарий «${scen.name.slice(0, 28)}»...`);
    await updateBotControlMessage(session, `⏳ Выполняю сценарий «${scen.name}»...`);

    try {
      const execRes = await runFullScenarioGraphExecution(
        scen.id,
        session.userId,
        Number(session.telegramUserId),
        undefined,
        {
          initialContext: {
            triggerSource: 'parser_bot_dm',
            parsedFromWebhook: true,
            parsedText: session.currentText,
            text: session.currentText,
            title: firstTitle,
            topic: firstTitle,
            sourceChannel: session.sourceChannel,
            sourceUrl: session.sourceUrl,
            postUrl: session.sourceUrl,
            channel: session.targetChannel || undefined,
            detectedFormat: session.detectedFormat,
            messageFormat: effectiveFmt,
            attachmentType: session.attachmentType,
            attachmentUrls: session.mediaUrls,
            imageUrl: session.mediaUrls[0] || '',
            imageUrls: session.mediaUrls,
            inlineButtons: effectiveButtons
          }
        }
      );

      session.status = execRes.success ? 'scenario_completed' : 'scenario_error';
      await saveSession(session);
      const summary = execRes.success
        ? `⚡ Сценарий «${scen.name}» выполнен!${execRes.cost ? ` Списано: ${formatIirkyCount(execRes.cost)}.` : ''}`
        : `❌ Сценарий «${scen.name}» завершился с ошибкой: ${execRes.deliveryError || execRes.message || 'проверьте шаги'}`;
      await updateBotControlMessage(session, summary);
    } catch (err: any) {
      await updateBotControlMessage(session, `❌ Ошибка сценария: ${err?.message || 'повторите позже'}`);
    }
    return;
  }

  if (action === 'ps_prompt') {
    session.awaitingPromptReply = true;
    await saveSession(session);
    await ack('Отправьте текстовую инструкцию следующим сообщением');
    await sendBotMessage(
      session.chatId,
      '✏️ Напишите следующим сообщением, как именно переписать или дополнить этот пост (например: «Сделай короче, добавь практический вывод от первого лица»).'
    );
    return;
  }

  if (action === 'ps_rw') {
    const wantStyle = param === '1';
    const pricing = getPricingConfigFromDb();
    const effectiveUseStyle = Boolean(wantStyle && (session.styleId || 'expert'));
    const effectiveFmt = resolveSessionEffectiveFormat(session);
    const cost =
      Number(pricing.scenarioAi.aiRewritePrompt ?? 2) +
      (effectiveUseStyle ? Number(pricing.scenarioAi.aiRewriteStyleExtra ?? 1) : 0);

    const holdKey = `dm_btn_rw_${session.id}_${Date.now()}`;
    const hold = await reserveIirkyHold({
      idempotencyKey: holdKey,
      userId: session.userId,
      entityType: 'parser_dm_rewrite',
      entityId: session.id,
      amount: cost,
      description: 'Рерайт поста в личке бота-парсера'
    });

    if (hold.insufficientBalance) {
      await ack(`Недостаточно Иирок (нужно ${cost}, на балансе ${hold.availableBalance ?? 0})`);
      return;
    }

    await ack(effectiveUseStyle ? 'Делаю рерайт со стилем...' : 'Делаю рерайт по промпту...');

    try {
      const rwRes = await rewriteContentWithOptionalStyle({
        sourceText: session.currentText || session.originalText,
        topic: session.sourceChannel,
        sourceUrl: session.sourceUrl,
        messageFormat: effectiveFmt,
        useStyle: effectiveUseStyle,
        styleId: effectiveUseStyle ? session.styleId || 'expert' : 'none',
        styleTitle: effectiveUseStyle ? session.styleTitle || undefined : undefined,
        userId: session.userId,
        hasMedia: session.mediaUrls.length > 0
      });

      if (hold.holdId && !String(hold.holdId).startsWith('hold_zero_')) {
        await settleIirkyHold({
          holdId: hold.holdId,
          idempotencyKey: holdKey,
          userId: session.userId,
          actualCost: rwRes.actualCost,
          description: rwRes.usedStyle
            ? 'Рерайт в боте-парсере со стилем'
            : 'Рерайт в боте-парсере по промпту'
        });
      }

      session.currentText = rwRes.text;
      await saveSession(session);
      await updateBotControlMessage(
        session,
        `Рерайт готов (${effectiveFmt}, ${formatIirkyCount(rwRes.actualCost)}). Нажмите «В очередь канала» или «Отправить сейчас».`
      );
    } catch (err: any) {
      if (hold.holdId && !String(hold.holdId).startsWith('hold_zero_')) {
        await releaseIirkyHold(hold.holdId, session.userId).catch(() => null);
      }
      await updateBotControlMessage(
        session,
        `Ошибка рерайта: ${err?.message || 'повторите позже'}. Иирки не списаны.`
      );
    }
    return;
  }

  if (action === 'ps_draft' || action === 'ps_queue' || action === 'ps_now') {
    const mode: 'immediate' | 'queue' | 'draft_only' =
      action === 'ps_now' ? 'immediate' : action === 'ps_queue' ? 'queue' : 'draft_only';

    if (mode !== 'draft_only' && !session.targetChannel) {
      await ack('Сначала выберите целевой канал кнопкой «Канал»');
      return;
    }

    await ack(
      mode === 'immediate'
        ? 'Отправляю пост...'
        : mode === 'queue'
        ? 'Ставлю в очередь канала...'
        : 'Сохраняю в черновики...'
    );

    const effectiveFmt = resolveSessionEffectiveFormat(session);
    const effectiveButtons =
      effectiveFmt === 'v2' && session.attachmentType === 'album' ? [] : session.inlineButtons;

    const firstLine =
      session.currentText
        .replace(/<[^>]+>/g, '')
        .split('\n')
        .map((s) => s.trim())
        .find(Boolean) || `Пост из ${session.sourceChannel}`;

    const delRes = await deliverOrQueuePost({
      userId: session.userId,
      title: firstLine.slice(0, 90),
      text: session.currentText || firstLine,
      category: 'Из лички бота-парсера',
      targetChannel: session.targetChannel,
      deliveryMode: mode,
      messageFormat: effectiveFmt,
      attachmentType: session.attachmentType,
      attachmentUrls: session.mediaUrls,
      inlineButtons: effectiveButtons
    });

    session.status = delRes.published ? 'published' : delRes.queued ? 'queued' : 'draft_saved';
    await saveSession(session);

    const statusMsg = delRes.published
      ? `🚀 Пост опубликован в ${session.targetChannel}!`
      : delRes.queued
      ? `⏳ Пост поставлен в очередь ${session.targetChannel} на ${delRes.scheduledLabel}.`
      : delRes.error
      ? `❌ Ошибка отправки: ${delRes.error}`
      : '📝 Пост сохранён в Черновики в личном кабинете ИИsmm.';

    await updateBotControlMessage(session, statusMsg);
  }
}
