import { BRAND_ASSETS } from '../../../constants/proTalkStorage';
import { InlineButton } from '../../../types';
import { sendRichTelegramMessage } from '../../telegramRich';
import { callParserBotTelegramApi, getParserBotConfig } from '../parserBotConfig';

async function sendBrandedRichCardViaParserBot(params: {
  chatId: string;
  title: string;
  markdown: string;
  inlineButtons: InlineButton[][];
  fallbackPlainText: string;
}): Promise<{ ok: boolean; messageId?: number }> {
  const cfg = await getParserBotConfig(false);
  if (!cfg.botToken) {
    return { ok: false };
  }

  const dummyReq: any = {
    id: `parser_rich_${Date.now()}`,
    channel: String(params.chatId),
    channels: [String(params.chatId)],
    title: params.title,
    messageFormat: 'rich',
    attachmentType: 'photo',
    attachmentUrl: BRAND_ASSETS.logo
  };

  try {
    const res = await sendRichTelegramMessage(params.title, params.markdown, dummyReq, {
      channels: [String(params.chatId)],
      telegramId: params.chatId,
      messageFormat: 'rich',
      includeTitleInPost: false,
      attachmentType: 'photo',
      attachmentUrl: BRAND_ASSETS.logo,
      inlineButtons: params.inlineButtons,
      botTokenOverride: cfg.botToken,
      botApiBaseOverride: cfg.apiBaseUrl,
      botProxyTypeOverride: cfg.proxyType,
      isTest: true
    });

    if (res.ok) {
      return { ok: true, messageId: Number(res.messageId || 0) };
    }
  } catch (err: any) {
    console.warn('[ParserDmRich] sendRichTelegramMessage failed, falling back to sendPhoto:', err?.message || err);
  }

  // Fallback to sendPhoto with caption + inline_keyboard via parser bot gateway
  try {
    const replyMarkup = {
      inline_keyboard: params.inlineButtons.map((row) =>
        row.map((btn) =>
          btn.type === 'callback'
            ? { text: btn.text, callback_data: btn.callbackData || btn.value || 'action' }
            : { text: btn.text, url: btn.url || 'https://iismm.ru' }
        )
      )
    };
    const photoRes = await callParserBotTelegramApi({
      endpoint: 'sendPhoto',
      body: {
        chat_id: params.chatId,
        photo: BRAND_ASSETS.logo,
        caption: params.fallbackPlainText.slice(0, 1020),
        parse_mode: 'HTML',
        reply_markup: replyMarkup
      }
    });
    if (photoRes?.ok) {
      return { ok: true, messageId: Number(photoRes?.result?.message_id || 0) };
    }
  } catch {}

  // Final plain text fallback
  const msgRes = await callParserBotTelegramApi({
    endpoint: 'sendMessage',
    body: {
      chat_id: params.chatId,
      text: params.fallbackPlainText.slice(0, 4096),
      parse_mode: 'HTML',
      disable_web_page_preview: true
    }
  }).catch(() => null);

  return {
    ok: Boolean(msgRes?.ok),
    messageId: Number(msgRes?.result?.message_id || 0)
  };
}

/**
 * Branded Rich welcome message for @iismmAI when user is already registered in ИИsmm.
 */
export async function sendParserWelcomeRichMessage(chatId: string): Promise<void> {
  const markdown = [
    `![ИИsmm](${BRAND_ASSETS.logo})`,
    '',
    '## Парсер и умный рерайтер ИИsmm',
    '',
    'Пересылайте мне любые посты, фото, видео, альбомы и цитаты из Telegram-каналов — я бережно сохраню вложения в облако, распознаю формат (**Rich** или **v2**) и подготовлю публикацию.',
    '',
    '> **Что умеет бот-парсер**',
    '> 1. Принимает пересланные посты из любых каналов и делает рерайт по промпту (**2 Иирки**) или со стилем канала (**3 Иирки**).',
    '> 2. Передаёт пост напрямую в ваши подключённые сценарии или ставит в свободную очередь канала.',
    '> 3. Автоматически отслеживает каналы-источники (**0 Иирок**), когда вы добавляете `@iismmAI` администратором канала.',
    '',
    'Просто **перешлите пост прямо сейчас** в этот чат!'
  ].join('\n');

  const fallbackPlainText = [
    '<b>Парсер и умный рерайтер ИИsmm</b>',
    '',
    'Пересылайте мне любые посты, фото, видео, альбомы и цитаты из Telegram-каналов — я сохраню вложения, распознаю формат (<b>Rich</b> или <b>v2</b>) и помогу сразу отправить их или запустить сценарий.',
    '',
    '<blockquote>1) Рерайт по промпту (2 Иирки) или со стилем (3 Иирки)\n2) Отправка в очередь, сразу в канал, в черновики или в сценарий\n3) Авто-парсинг каналов-источников при добавлении @iismmAI администратором (0 Иирок)</blockquote>',
    '',
    'Просто перешлите пост сюда!'
  ].join('\n');

  const inlineButtons: InlineButton[][] = [
    [
      { id: 'btn_welcome_cab', text: 'Открыть кабинет ИИsmm', type: 'url', url: 'https://iismm.ru' },
      { id: 'btn_welcome_iirki', text: 'Основной бот @IIrkiBot', type: 'url', url: 'https://t.me/IIrkiBot' }
    ]
  ];

  await sendBrandedRichCardViaParserBot({
    chatId,
    title: 'Парсер и умный рерайтер ИИsmm',
    markdown,
    inlineButtons,
    fallbackPlainText
  });
}

/**
 * Branded Rich registration guard card shown when @iismmAI receives a message from an unregistered Telegram account.
 * Primary registration must happen through @IIrkiBot or email on https://iismm.ru.
 */
export async function sendParserRegistrationRequiredRichMessage(
  chatId: string,
  pendingSessionId?: string
): Promise<void> {
  const hasSavedPost = Boolean(pendingSessionId);
  const markdown = [
    `![ИИsmm](${BRAND_ASSETS.logo})`,
    '',
    '## Нужна регистрация в ИИsmm',
    '',
    'Бот `@iismmAI` является дополнительным инструментом парсинга и не создаёт новые кабинеты напрямую.',
    '',
    hasSavedPost
      ? '> Ваш пересланный пост и все медиафайлы уже бережно сохранены и будут готовы к обработке сразу после регистрации.'
      : '> Чтобы пользоваться рерайтом, очередью каналов и сценариями, сначала зарегистрируйтесь в системе.',
    '',
    '**Как создать кабинет за 30 секунд:**',
    '- Откройте основного бота [@IIrkiBot](https://t.me/IIrkiBot?start=parser) и нажмите Запустить — ваш Telegram ID привяжется автоматически.',
    '- Либо зарегистрируйтесь по почте на сайте [iismm.ru](https://iismm.ru) и подключите Telegram в настройках профиля.',
    '',
    hasSavedPost
      ? 'После регистрации нажмите кнопку **«Проверить регистрацию и продолжить»** ниже — мы сразу откроем ваш пост!'
      : 'После регистрации вернитесь сюда и нажмите **«Проверить регистрацию»** или перешлите пост.'
  ].join('\n');

  const fallbackPlainText = [
    '<b>Нужна регистрация в ИИsmm</b>',
    '',
    'Бот @iismmAI является дополнительным парсером и не регистрирует новые аккаунты.',
    hasSavedPost
      ? '<blockquote>Ваш пересланный пост сохранён и сразу откроется после подтверждения регистрации.</blockquote>'
      : '<blockquote>Зарегистрируйтесь через основного бота @IIrkiBot или по почте на сайте iismm.ru.</blockquote>',
    '',
    'После входа нажмите кнопку проверки ниже.'
  ].join('\n');

  const inlineButtons: InlineButton[][] = [
    [
      {
        id: 'btn_reg_iirki',
        text: 'Регистрация в @IIrkiBot',
        type: 'url',
        url: 'https://t.me/IIrkiBot?start=parser'
      }
    ],
    [
      {
        id: 'btn_reg_email',
        text: 'Регистрация по почте (iismm.ru)',
        type: 'url',
        url: 'https://iismm.ru'
      }
    ]
  ];

  if (pendingSessionId) {
    inlineButtons.push([
      {
        id: 'btn_reg_verify_post',
        text: 'Проверить регистрацию и продолжить',
        type: 'callback',
        callbackData: `ps_verify:${pendingSessionId}`
      }
    ]);
  } else {
    inlineButtons.push([
      {
        id: 'btn_reg_verify_start',
        text: 'Проверить регистрацию',
        type: 'callback',
        callbackData: 'ps_verify:start'
      }
    ]);
  }

  await sendBrandedRichCardViaParserBot({
    chatId,
    title: 'Нужна регистрация в ИИsmm',
    markdown,
    inlineButtons,
    fallbackPlainText
  });
}
