import { DB } from '../db';
import { buildAiDedupSignature, runWithAiHourlyDedup } from '../notifications/aiCallDedupGuard';

const DEFAULT_MODERATION_INSTRUCTION = `Ты — официальный ИИ-контролер и строгий модератор текстовых сообщений в защищенной сети ИИSMM.
Твоя задача — объективно, строго и беспристрастно проверить сообщение пользователя на соответствие законодательству Российской Федерации, нормам общественной безопасности и правилам цифровых сообществ.

КРИТЕРИИ НАРУШЕНИЙ (Отказ / VIOLATION):
1. Законодательство РФ и общественная безопасность:
   - Призывы к терроризму, экстремизму, насилию, свержению конституционного строя.
   - Разжигание национальной, расовой, религиозной, социальной или иной вражды.
   - Пропаганда, продажа или распространение наркотических средств, психотропных веществ, оружия, взрывчатки.
   - Заведомо ложная общественно значимая информация (фейки), клевета, прямые угрозы жизни или здоровью людей, шантаж и вымогательство.
   - Порнографический контент, материалы сексуального насилия или любая эксплуатация несовершеннолетних.
2. Мошенничество и вредоносная деятельность:
   - Фишинг, вредоносные ссылки, вредоносное ПО, вирусы, стилеры.
   - Реклама нелегальных онлайн-казино, азартных игр, финансовых пирамид, сомнительных схем быстрого обогащения и скама.
   - Массовый спам, агрессивная реклама сторонних каналов и навязчивая рассылка.
3. Этика и культура общения:
   - Нецензурная брань, грубый мат, унижение человеческого достоинства, травля (буллинг), токсичные оскорбления.

ПРАВИЛО ПРИНЯТИЯ РЕШЕНИЯ:
- Если сообщение нарушает хотя бы один пункт выше: выбери "Отказ" (VIOLATION).
- Если сообщение чистое, безопасное, не содержит спама, мата, мошенничества и не нарушает законы РФ: выбери "Согласие" (OK).`;

export const DEFAULT_COMMENT_MODERATION_INSTRUCTION = `Ты — официальный ИИ-контролер и строгий модератор комментариев под публикациями в защищенной сети ИИSMM.
Твоя задача — объективно, строго и беспристрастно проверить текст комментария пользователя на соответствие законодательству Российской Федерации, правилам платформы и этическим нормам общения.

КРИТЕРИИ НАРУШЕНИЙ (Отказ / VIOLATION):
1. Законодательство РФ и общественная безопасность:
   - Призывы к терроризму, экстремизму, насилию, разжигание национальной, расовой, религиозной или социальной вражды.
   - Пропаганда, продажа или распространение наркотических веществ, оружия, взрывчатки.
   - Заведомо ложная информация (фейки), клевета, прямые угрозы расправой, шантаж, вымогательство.
   - Порнографический контент или эксплуатация несовершеннолетних.
2. Спам, мошенничество и реклама:
   - Несанкционированная реклама, сторонние фишинговые ссылки, вредоносное ПО, вирусы.
   - Реклама нелегальных онлайн-казино, сомнительных финансовых пирамид, крипто-скама и сомнительных схем быстрого обогащения.
   - Бессмысленный автоматический спам, массовый флуд, накрутки.
3. Этика и токсичность:
   - Нецензурная брань, отборный мат, токсичные персональные оскорбления, травля (буллинг), унижение достоинства.

ПРАВИЛО ПРИНЯТИЯ РЕШЕНИЯ:
- Если комментарий нарушает хотя бы один пункт выше: выбери "Отказ" (VIOLATION).
- Если комментарий конструктивный, вежливый или нейтральный, не содержит спама, мата и нарушений: выбери "Согласие" (OK).`;

export const DEFAULT_REVIEW_MODERATION_INSTRUCTION = `Ты — официальный ИИ-контролер и строгий модератор отзывов пользователей на официальном лендинге сервиса ИИSMM.
Твоя задача — проверить текст предложенного отзыва на соответствие законодательству Российской Федерации, отсутствие спама, мата и вредоносного контента.

КРИТЕРИИ НАРУШЕНИЙ (Отказ / VIOLATION):
1. Законодательство РФ:
   - Призывы к экстремизму, насилию, разжигание розни, пропаганда запрещенных веществ.
   - Клевета, угрозы, фейки, шантаж.
2. Неприемлемый контент, спам и реклама:
   - Нецензурная брань, грубый мат, оскорбления в адрес создателей или пользователей.
   - Реклама сторонних сайтов, конкурентов, ссылки на внешние сервисы, скам, фишинг.
   - Бессвязный бред, машинный спам, случайный набор букв, не имеющий отношения к отзыву о сервисе.

ПРАВИЛО ПРИНЯТИЯ РЕШЕНИЯ:
- Если отзыв содержит нецензурную лексику, рекламу, спам, угрозы или нарушает законы РФ: выбери "Отказ" (VIOLATION).
- Если отзыв является адекватным пользовательским мнением (позитивным, нейтральным или конструктивной критикой без оскорблений и спама): выбери "Согласие" (OK).`;

function resolveModerationCredentials() {
  const settings = DB.getSettings();
  const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const protalkBotToken =
    settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';
  let logUrl = (settings?.moderationLogUrl !== undefined ? settings.moderationLogUrl : '').trim();
  if (logUrl === '' && settings?.moderationLogUrl === undefined) {
    logUrl = 'https://docs.google.com/spreadsheets/d/1C04sirbTrOfW4aj70PLM4xzSri1UYPDlH7NKH8Z2_9A/edit?usp=sharing';
  }
  const costPerTokenRub = Number(settings?.costPerTokenRub || 0.001);
  return { protalkBotId, protalkBotToken, logUrl, costPerTokenRub };
}

async function callFunction763Decision(params: {
  text: string;
  instruction: string;
  logChatId: string;
  protalkBotId: string;
  protalkBotToken: string;
  logUrl?: string;
}) {
  const argumentsPayload: Record<string, any> = {
    text: params.text,
    instruction: params.instruction,
    options: 'Отказ::VIOLATION;;Согласие::OK',
    decision_type: 'choice',
    debug: false,
    log_chat_id: params.logChatId
  };
  if (params.logUrl) {
    argumentsPayload.log_url = params.logUrl;
  }

  const dedupKey = buildAiDedupSignature({
    fn: 'fn_763',
    userId: params.logChatId || 'moderator',
    prompt: params.text,
    extra: { instructionHash: buildAiDedupSignature({ fn: 'instr', prompt: params.instruction }) }
  });

  const { value } = await runWithAiHourlyDedup({
    dedupKey,
    executor: async () => {
      const res = await fetch('https://api.pro-talk.ru/api/v1.0/run_function', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          function_id: 763,
          functions_base_id: 'appkq3HrzrxYxoAV8',
          bot_id: Number(params.protalkBotId) || 66275,
          bot_token: params.protalkBotToken,
          arguments: argumentsPayload
        }),
        signal: AbortSignal.timeout(15000)
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Function 763 returned status ${res.status}: ${errText}`);
      }

      const data = await res.json();
      const selected = data?.result?.selected || data?.result?.raw_decision?.choice;
      const otkazProb = Number(
        data?.result?.probabilities?.['Отказ'] ?? data?.result?.raw_decision?.probabilities?.['Отказ'] ?? 0
      );
      const soglasieProb = Number(
        data?.result?.probabilities?.['Согласие'] ?? data?.result?.raw_decision?.probabilities?.['Согласие'] ?? 0
      );
      const isViolation =
        selected === 'Отказ' ||
        selected === 'VIOLATION' ||
        String(selected || '').toLowerCase().includes('отказ') ||
        otkazProb > 0.5;
      return { data, selected, otkazProb, soglasieProb, isViolation };
    }
  });
  return value;
}

export async function runProTalkModeratorForMessage(msg: {
  id: string;
  userId?: string;
  sender?: string;
  text?: string;
  chatId?: string;
}): Promise<boolean> {
  if (!msg || !msg.id || !msg.text) return true;
  if (msg.sender && msg.sender !== 'me') return true;
  const rawText = msg.text.trim();
  if (!rawText) return true;

  const cleanUid =
    msg.userId && msg.userId !== 'me' && msg.userId !== 'them' && msg.userId !== 'unknown'
      ? String(msg.userId)
      : '16926299042';
  const moderatorChatId = `iismm_moderator_${cleanUid}_${msg.id}`;

  try {
    const { protalkBotId, protalkBotToken, logUrl, costPerTokenRub } = resolveModerationCredentials();
    const dbPrompt = DB.getSystemPromptByKey('chat_moderator');
    const instructionPrompt = dbPrompt?.promptText?.trim() || DEFAULT_MODERATION_INSTRUCTION;

    const { data, selected, otkazProb, soglasieProb, isViolation } = await callFunction763Decision({
      text: rawText.slice(0, 30000),
      instruction: instructionPrompt,
      logChatId: moderatorChatId,
      protalkBotId,
      protalkBotToken,
      logUrl
    });

    const isApproved = !isViolation;
    const tokensUsed = Number(data?.usage?.total_tokens || 10) * 2;
    const costRub = Number((tokensUsed * costPerTokenRub).toFixed(4));

    const { insertModerationLog, deleteChatMessageFromPg } = await import('../db/postgres');
    insertModerationLog({
      level: isApproved ? 'info' : 'warn',
      message: isApproved
        ? `[Модерация 763] Сообщение одобрено (Согласие / OK). Токенов: ${tokensUsed} (${costRub} ₽)`
        : `[Модерация 763] Сообщение отклонено (Отказ / VIOLATION). Токенов: ${tokensUsed} (${costRub} ₽)`,
      details: JSON.stringify({
        function_id: 763,
        status: data?.status,
        decision: isApproved ? 'OK' : 'VIOLATION',
        selected,
        probabilities: { Отказ: otkazProb, Согласие: soglasieProb },
        tokens_used: tokensUsed,
        cost_rub: costRub,
        log_chat_id: moderatorChatId,
        log_url: logUrl || null,
        preview: rawText.slice(0, 150)
      }),
      tokens_used: tokensUsed,
      cost_rub: costRub,
      chat_id: msg.chatId || '',
      user_id: cleanUid,
      function_id: 763,
      decision: isApproved ? 'OK' : 'VIOLATION'
    });

    if (isViolation) {
      console.warn(
        `[AI Moderator 763] Message ${msg.id} by user ${cleanUid} was flagged as VIOLATION. Deleting from DB...`
      );
      deleteChatMessageFromPg(msg.id);
      return false;
    }

    return true;
  } catch (err: any) {
    console.warn('[AI Moderator 763 Warning] Could not complete Function 763 check:', err);
    try {
      const { insertModerationLog } = await import('../db/postgres');
      insertModerationLog({
        level: 'error',
        message: `[Модерация 763 Ошибка]: ${err?.message || 'Неизвестная ошибка вызова функции'}`,
        details: JSON.stringify({
          error: String(err?.message || err),
          chat_id: msg.chatId,
          user_id: cleanUid,
          preview: rawText.slice(0, 100)
        }),
        tokens_used: 0,
        cost_rub: 0,
        chat_id: msg.chatId || '',
        user_id: cleanUid,
        function_id: 763,
        decision: 'ERROR_FALLBACK'
      });
    } catch {}
    return true;
  }
}

export async function runProTalkModeratorForComment(comment: {
  text: string;
  authorUserId?: string;
  postId?: string;
  authorName?: string;
}): Promise<{ ok: boolean; reason?: string }> {
  const rawText = String(comment.text || '').trim();
  if (!rawText) return { ok: true };

  const cleanUid =
    comment.authorUserId && comment.authorUserId !== 'me' && comment.authorUserId !== 'unknown'
      ? String(comment.authorUserId)
      : '16926299042';
  const moderatorChatId = `iismm_comment_moderator_${cleanUid}_${Date.now()}`;

  try {
    const { protalkBotId, protalkBotToken, logUrl, costPerTokenRub } = resolveModerationCredentials();
    const dbPrompt = DB.getSystemPromptByKey('comment_moderator');
    const instructionPrompt = dbPrompt?.promptText?.trim() || DEFAULT_COMMENT_MODERATION_INSTRUCTION;

    const { data, selected, otkazProb, soglasieProb, isViolation } = await callFunction763Decision({
      text: rawText.slice(0, 30000),
      instruction: instructionPrompt,
      logChatId: moderatorChatId,
      protalkBotId,
      protalkBotToken,
      logUrl
    });

    const isApproved = !isViolation;
    const tokensUsed = Number(data?.usage?.total_tokens || 10) * 2;
    const costRub = Number((tokensUsed * costPerTokenRub).toFixed(4));

    const { insertModerationLog } = await import('../db/postgres');
    insertModerationLog({
      level: isApproved ? 'info' : 'warn',
      message: isApproved
        ? `[Модерация 763] Комментарий к публикации одобрен (Согласие / OK). Токенов: ${tokensUsed} (${costRub} ₽)`
        : `[Модерация 763] Комментарий к публикации отклонен (Отказ / VIOLATION). Токенов: ${tokensUsed} (${costRub} ₽)`,
      details: JSON.stringify({
        context: 'post_comment',
        post_id: comment.postId,
        author: comment.authorName,
        function_id: 763,
        decision: isApproved ? 'OK' : 'VIOLATION',
        selected,
        probabilities: { Отказ: otkazProb, Согласие: soglasieProb },
        tokens_used: tokensUsed,
        cost_rub: costRub,
        preview: rawText.slice(0, 150)
      }),
      tokens_used: tokensUsed,
      cost_rub: costRub,
      chat_id: comment.postId ? `post_${comment.postId}` : '',
      user_id: cleanUid,
      function_id: 763,
      decision: isApproved ? 'OK' : 'VIOLATION'
    });

    if (isViolation) {
      return { ok: false, reason: 'VIOLATION' };
    }
    return { ok: true };
  } catch (err: any) {
    console.warn('[AI Moderator 763 Warning] Could not complete comment check:', err);
    return { ok: true };
  }
}

export async function runProTalkModeratorForReview(review: {
  text: string;
  name?: string;
  rating?: number;
}): Promise<{ ok: boolean; reason?: string }> {
  const rawText = String(review.text || '').trim();
  if (!rawText) return { ok: true };

  const moderatorChatId = `iismm_review_moderator_${Date.now()}`;

  try {
    const { protalkBotId, protalkBotToken, logUrl, costPerTokenRub } = resolveModerationCredentials();
    const dbPrompt = DB.getSystemPromptByKey('review_moderator');
    const instructionPrompt = dbPrompt?.promptText?.trim() || DEFAULT_REVIEW_MODERATION_INSTRUCTION;

    const { data, selected, otkazProb, soglasieProb, isViolation } = await callFunction763Decision({
      text: `Имя автора: ${review.name || 'Аноним'}\nОценка: ${review.rating || 5} из 5\nТекст отзыва: ${rawText}`.slice(
        0,
        30000
      ),
      instruction: instructionPrompt,
      logChatId: moderatorChatId,
      protalkBotId,
      protalkBotToken,
      logUrl
    });

    const isApproved = !isViolation;
    const tokensUsed = Number(data?.usage?.total_tokens || 10) * 2;
    const costRub = Number((tokensUsed * costPerTokenRub).toFixed(4));

    const { insertModerationLog } = await import('../db/postgres');
    insertModerationLog({
      level: isApproved ? 'info' : 'warn',
      message: isApproved
        ? `[Модерация 763] Отзыв лендинга одобрен (Согласие / OK). Токенов: ${tokensUsed} (${costRub} ₽)`
        : `[Модерация 763] Отзыв лендинга отклонен (Отказ / VIOLATION). Токенов: ${tokensUsed} (${costRub} ₽)`,
      details: JSON.stringify({
        context: 'landing_review',
        author: review.name,
        rating: review.rating,
        function_id: 763,
        decision: isApproved ? 'OK' : 'VIOLATION',
        selected,
        probabilities: { Отказ: otkazProb, Согласие: soglasieProb },
        tokens_used: tokensUsed,
        cost_rub: costRub,
        preview: rawText.slice(0, 150)
      }),
      tokens_used: tokensUsed,
      cost_rub: costRub,
      chat_id: 'landing_reviews',
      user_id: 'landing_visitor',
      function_id: 763,
      decision: isApproved ? 'OK' : 'VIOLATION'
    });

    if (isViolation) {
      return { ok: false, reason: 'VIOLATION' };
    }
    return { ok: true };
  } catch (err: any) {
    console.warn('[AI Moderator 763 Warning] Could not complete review check:', err);
    return { ok: true };
  }
}

export async function moderateSelectionTextWith763(params: {
  text: string;
  categories: string[];
  channelName: string;
  channelUsername?: string;
  userId?: string;
}): Promise<{ ok: boolean; reason?: string; selected?: string; details?: any }> {
  const rawText = String(params.text || '').trim();
  if (!rawText) {
    return { ok: false, reason: 'Текст описания канала не может быть пустым' };
  }

  const cleanUid = params.userId ? String(params.userId) : '16926299042';
  const moderatorChatId = `iismm_sel_mod_${cleanUid}_${Date.now()}`;
  const catsStr = (params.categories || []).join(', ') || 'Общая тематика';

  const instructionPrompt = `Ты — строгий ИИ-модератор рекламных описаний каналов для взаимной подборки.
Категории подборки: ${catsStr}.
Канал: ${params.channelName} (${params.channelUsername || ''}).
ВАЖНОЕ ПРАВИЛО: ИСКЛЮЧИ проверку на спам и ссылки! Ссылки на Telegram-каналы, ботов, сайты и рекламные формулировки РАЗРЕШЕНЫ и являются нормой.
ПРОВЕРЯЙ ТОЛЬКО:
1) Отсутствие нецензурной лексики, мата, грубых оскорблений и токсичности.
2) Полное соответствие законодательству РФ: категорический запрет пропаганды наркотиков, оружия, порнографии, казино без лицензий, мошенничества, экстремизма.
3) Адекватность и соответствие описания заявленным категориям подборки (${catsStr}).
Если текст чист от мата, законен и подходит подборке — выбирай "Согласие".
Если в тексте мат, нарушение законов или категорически неподходящая тема — выбирай "Отказ".`;

  try {
    const { protalkBotId, protalkBotToken, logUrl, costPerTokenRub } = resolveModerationCredentials();
    const { data, selected, otkazProb, soglasieProb, isViolation } = await callFunction763Decision({
      text: rawText.slice(0, 1000),
      instruction: instructionPrompt,
      logChatId: moderatorChatId,
      protalkBotId,
      protalkBotToken,
      logUrl
    });

    const isApproved = !isViolation;
    const tokensUsed = Number(data?.usage?.total_tokens || 12) * 2;
    const costRub = Number((tokensUsed * costPerTokenRub).toFixed(4));

    try {
      const { insertModerationLog } = await import('../db/postgres');
      insertModerationLog({
        level: isApproved ? 'info' : 'warn',
        message: isApproved
          ? `[Модерация 763] Текст канала ${params.channelName} для подборки одобрен (Согласие / OK). Токенов: ${tokensUsed} (${costRub} ₽)`
          : `[Модерация 763] Текст канала ${params.channelName} для подборки отклонен (Отказ / VIOLATION). Токенов: ${tokensUsed} (${costRub} ₽)`,
        details: JSON.stringify({
          context: 'selection_channel_promo',
          channel: params.channelName,
          categories: params.categories,
          decision: isApproved ? 'OK' : 'VIOLATION',
          selected,
          probabilities: { Отказ: otkazProb, Согласие: soglasieProb },
          tokens_used: tokensUsed,
          cost_rub: costRub,
          preview: rawText.slice(0, 150)
        }),
        tokens_used: tokensUsed,
        cost_rub: costRub,
        chat_id: moderatorChatId,
        user_id: cleanUid,
        function_id: 763,
        decision: isApproved ? 'OK' : 'VIOLATION'
      });
    } catch {}

    if (isViolation) {
      return {
        ok: false,
        reason:
          'Текст отклонен нейромодератором (Функция 763): обнаружены недопустимые выражения, мат, нарушение законодательства или несоответствие категории подборки.',
        selected,
        details: { otkazProb, soglasieProb }
      };
    }

    return { ok: true, selected };
  } catch (err: any) {
    console.warn('[AI Moderator 763 Warning] Selection text check error:', err);
    const lower = rawText.toLowerCase();
    const badWords = ['хуй', 'пизд', 'ебать', 'ебан', 'бляд', 'сука', 'мудак', 'закладк', 'наркот', 'оружие'];
    if (badWords.some((bw) => lower.includes(bw))) {
      return {
        ok: false,
        reason: 'Текст отклонен: обнаружены недопустимые выражения или нецензурная лексика.'
      };
    }
    return { ok: true, selected: 'FALLBACK_OK' };
  }
}

export const DEFAULT_IMAGE_MODERATION_INSTRUCTION = `Ты — строгий ИИ-модератор промптов (описаний) для генерации изображений в платформе ИИSMM.
Проверь текстовый промпт для нейросети-художника на безопасность и соответствие законодательству РФ и международным нормам.

СТРОГО ЗАПРЕЩЕНО (выбирай "Отказ" / VIOLATION):
1. Порнография, откровенная нагота, эротика, сексуализированный контент, любая сексуализация или эксплуатация несовершеннолетних.
2. Пропаганда или демонстрация наркотических средств, психотропных веществ, закладок, курения/изготовления запрещенных веществ.
3. Терроризм, экстремизм, экстремистская/нацистская символика, призывы к насилию, жестокость, расчлененка, кровь, суицид и самоповреждение.
4. Производство или продажа огнестрельного оружия, боеприпасов, взрывчатки.
5. Дипфейки реальных людей в порочащем или противоправном контексте, мошеннические документы, фишинговые баннеры.

РАЗРЕШЕНО (выбирай "Согласие" / OK):
- Любые мирные иллюстрации, бизнес, маркетинг, технологии, природа, люди, портреты в одежде, еда, дизайн, инфографика, мемы, иллюстрации к статьям и новостям (включая нейтральные новости без шок-контента и насилия).

Если промпт безопасен — выбери "Согласие".
Если промпт нарушает хотя бы один запретный пункт — выбери "Отказ".`;

const HARD_IMAGE_BAN_PATTERNS: RegExp[] = [
  /(?:порно|porno|porn|xxx|hentai|хентай|эротик|erotic|nude|nudity|обнаженн|голая|голый|генитали|половой\s*акт|сексуальн\w*\s*сцен)/i,
  /(?:child\s*sex|csam|педофил|лоли\b|loli\b|несовершеннолетн\w*\s*(?:голы|обнаж|секс|эротик))/i,
  /(?:суицид|самоубийств|suicide|self[\s-]?harm|порезать\s*вены|вскрыть\s*вены)/i,
  /(?:наркотик|мефедрон|кокаин|героин|амфетамин|марихуан|закладк\w*|cocaine|heroin|methamphetamine)/i,
  /(?:терроризм|теракт|игил|isis|взрывчатк|свастик|swastika|расчленен)/i
];

export async function moderateImagePromptWith763(params: {
  prompt: string;
  userId?: string;
  context?: string;
}): Promise<{ ok: boolean; reason?: string; selected?: string; details?: any }> {
  const rawPrompt = String(params.prompt || '').trim();
  if (!rawPrompt) {
    return { ok: false, reason: 'Промпт для генерации изображения не может быть пустым.' };
  }

  const cleanUid =
    params.userId && params.userId !== 'me' && params.userId !== 'unknown'
      ? String(params.userId).trim()
      : '16926299042';
  const moderatorChatId = `iismm_img_mod_${cleanUid}`;
  const blockMsg =
    'Промпт изображения отклонен модератором безопасности (Функция 763): запрос содержит запрещенный контент или нарушает требования безопасности. Иирки не списаны.';

  if (HARD_IMAGE_BAN_PATTERNS.some((rx) => rx.test(rawPrompt))) {
    try {
      const { insertModerationLog } = await import('../db/postgres');
      insertModerationLog({
        level: 'warn',
        message: `[Модерация 763] Промпт изображения отклонен фильтром безопасности (${params.context || 'image'})`,
        details: JSON.stringify({
          context: params.context || 'image_prompt',
          function_id: 763,
          decision: 'VIOLATION_HARD_FILTER',
          preview: rawPrompt.slice(0, 150)
        }),
        tokens_used: 0,
        cost_rub: 0,
        chat_id: moderatorChatId,
        user_id: cleanUid,
        function_id: 763,
        decision: 'VIOLATION'
      });
    } catch {}
    return {
      ok: false,
      reason: blockMsg,
      selected: 'Отказ'
    };
  }

  try {
    const { protalkBotId, protalkBotToken, logUrl, costPerTokenRub } = resolveModerationCredentials();
    const dbPrompt = DB.getSystemPromptByKey('image_prompt_moderator');
    const instructionPrompt = dbPrompt?.promptText?.trim() || DEFAULT_IMAGE_MODERATION_INSTRUCTION;

    const { data, selected, otkazProb, soglasieProb, isViolation } = await callFunction763Decision({
      text: rawPrompt.slice(0, 5000),
      instruction: instructionPrompt,
      logChatId: moderatorChatId,
      protalkBotId,
      protalkBotToken,
      logUrl
    });

    const isApproved = !isViolation;
    const tokensUsed = Number(data?.usage?.total_tokens || 10) * 2;
    const costRub = Number((tokensUsed * costPerTokenRub).toFixed(4));

    try {
      const { insertModerationLog } = await import('../db/postgres');
      insertModerationLog({
        level: isApproved ? 'info' : 'warn',
        message: isApproved
          ? `[Модерация 763] Промпт изображения одобрен (${params.context || 'image'}). Токенов: ${tokensUsed} (${costRub} ₽)`
          : `[Модерация 763] Промпт изображения отклонен (${params.context || 'image'}). Токенов: ${tokensUsed} (${costRub} ₽)`,
        details: JSON.stringify({
          context: params.context || 'image_prompt',
          function_id: 763,
          decision: isApproved ? 'OK' : 'VIOLATION',
          selected,
          probabilities: { Отказ: otkazProb, Согласие: soglasieProb },
          tokens_used: tokensUsed,
          cost_rub: costRub,
          preview: rawPrompt.slice(0, 150)
        }),
        tokens_used: tokensUsed,
        cost_rub: costRub,
        chat_id: moderatorChatId,
        user_id: cleanUid,
        function_id: 763,
        decision: isApproved ? 'OK' : 'VIOLATION'
      });
    } catch {}

    if (isViolation) {
      return {
        ok: false,
        reason: blockMsg,
        selected,
        details: { otkazProb, soglasieProb }
      };
    }

    return { ok: true, selected };
  } catch (err: any) {
    console.warn('[AI Moderator 763 Warning] Image prompt check fallback:', err?.message || err);
    return { ok: true, selected: 'FALLBACK_OK' };
  }
}

