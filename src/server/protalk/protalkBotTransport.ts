export class ScenarioAbortedError extends Error {
  public readonly isAborted = true;
  public readonly statusCode = 499;
  public readonly noCharge = true;

  constructor(message = 'Запуск сценария остановлен пользователем. Иирки не списаны.') {
    super(message);
    this.name = 'ScenarioAbortedError';
  }
}

export class ProTalkBotError extends Error {
  public readonly isProTalkError = true;
  public readonly statusCode = 502;
  public readonly noCharge = true;
  public readonly rawError: string;
  public readonly retriedWithRestart: boolean;

  constructor(message: string, rawError = '', retriedWithRestart = false) {
    super(message);
    this.name = 'ProTalkBotError';
    this.rawError = rawError;
    this.retriedWithRestart = retriedWithRestart;
  }
}

export function isScenarioAbortedError(err: unknown): err is ScenarioAbortedError {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as any;
  return (
    anyErr instanceof ScenarioAbortedError ||
    anyErr.isAborted === true ||
    anyErr.name === 'ScenarioAbortedError' ||
    anyErr.name === 'AbortError'
  );
}

export function isProTalkBotError(err: unknown): err is ProTalkBotError {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as any;
  return (
    anyErr instanceof ProTalkBotError ||
    anyErr.isProTalkError === true ||
    anyErr.name === 'ProTalkBotError'
  );
}

export function throwIfAborted(signal?: AbortSignal, customMessage?: string): void {
  if (!signal) return;
  if (signal.aborted) {
    const reason = (signal as any).reason;
    if (isScenarioAbortedError(reason)) {
      throw reason;
    }
    throw new ScenarioAbortedError(customMessage || 'Запуск сценария остановлен пользователем. Иирки не списаны.');
  }
}

export function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(
      isScenarioAbortedError((signal as any).reason)
        ? (signal as any).reason
        : new ScenarioAbortedError()
    );
  }
  return new Promise<void>((resolve, reject) => {
    let onAbort: (() => void) | null = null;
    const timer = setTimeout(() => {
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort);
      }
      resolve();
    }, ms);

    if (signal) {
      onAbort = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort!);
        const reason = (signal as any).reason;
        reject(
          isScenarioAbortedError(reason)
            ? reason
            : new ScenarioAbortedError()
        );
      };
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

export function composeAbortSignal(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new Error(`Request timeout after ${timeoutMs}ms`));
  }, timeoutMs);

  let onExternalAbort: (() => void) | null = null;
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      controller.abort((externalSignal as any).reason || new ScenarioAbortedError());
    } else {
      onExternalAbort = () => {
        clearTimeout(timeoutId);
        controller.abort((externalSignal as any).reason || new ScenarioAbortedError());
      };
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timeoutId);
      if (externalSignal && onExternalAbort) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  };
}

/**
 * Detects ProTalk / upstream LLM error responses such as:
 * "[##ERROR## completion]", "##ERROR## ...", gateway HTML pages, or short completion failure strings.
 */
export function isAiErrorResponse(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  const hashErrorMatch = trimmed.match(/\[?\s*##\s*ERROR\s*##[^\]]*\]?/i);
  if (hashErrorMatch) {
    return hashErrorMatch[0].trim();
  }

  if (/^\s*\[ERROR[^\]]*\]\s*$/i.test(trimmed)) {
    return trimmed;
  }

  if (trimmed.length < 320) {
    if (
      /^\s*(?:error|ошибка)\s*[:\-]\s*(?:completion|rate\s*limit|gateway|timeout|service\s*unavailable|internal\s*server|model|api)/i.test(
        trimmed
      )
    ) {
      return trimmed;
    }
    if (
      /\b(?:completion failed|rate limit exceeded|insufficient[_\s]quota|502 bad gateway|504 gateway time-out|service unavailable)\b/i.test(
        trimmed
      )
    ) {
      return trimmed;
    }
  }

  if (
    trimmed.length < 240 &&
    /^\s*привет[!.]?\s*(?:я\s*(?:ииsmm|ии-?smm|прохор)|чем\s*могу\s*помочь)[^.!?\n]*[.!]?\s*(?:с\s*чего\s*начн[её]м\??|чем\s*помочь\??|о\s*ч[её]м\s*поговорим\??)?\s*$/i.test(
      trimmed
    )
  ) {
    return 'ProTalk bot returned welcome greeting instead of output';
  }

  if (/^\s*<!doctype html/i.test(trimmed) || /^\s*<html[\s>]/i.test(trimmed)) {
    if (/502|503|504|bad gateway|error|cloudflare/i.test(trimmed)) {
      return 'HTTP gateway HTML error response';
    }
  }

  return null;
}

export function extractProTalkFunctionError(resData: any): string | null {
  if (!resData || typeof resData !== 'object') return null;
  const candidateFields = [
    resData.error,
    resData.detail,
    resData.message,
    resData.result?.error,
    resData.result?.message,
    resData.data?.error
  ];
  for (const field of candidateFields) {
    if (typeof field === 'string' && field.trim()) {
      const aiErr = isAiErrorResponse(field);
      if (aiErr) return aiErr;
      if (field === resData.error || field === resData.result?.error || field === resData.data?.error) {
        return field.trim();
      }
    }
  }
  return null;
}

export function resolveProTalkChatId(userChatId?: string, stateless = true): string {
  const raw = String(userChatId || '').trim();
  const isInteractiveSession =
    raw.startsWith('iismm_consultant_') || raw.startsWith('iismm_moderator_iirka_');

  if (!stateless || isInteractiveSession) {
    if (!raw) return 'post16926299042';
    if (raw.startsWith('iismm_moderator_') || raw.startsWith('iismm_consultant_')) {
      return raw;
    }
    const cleanUid = raw.replace(/^post/, '').trim();
    return `post${cleanUid || '16926299042'}`;
  }

  const baseUid = raw
    .replace(/^post/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 24) || '16926299042';
  const nonce = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return `shot_${baseUid}_${nonce}`;
}

async function fetchLastReplySnapshot(params: {
  numericBotId: string | number;
  token: string;
  chatId: string;
  signal?: AbortSignal;
}): Promise<string> {
  const { numericBotId, token, chatId, signal } = params;
  throwIfAborted(signal);
  const { signal: reqSignal, cleanup } = composeAbortSignal(10000, signal);
  try {
    const res = await fetch('https://eu1.api.pro-talk.ru/api/v1.0/get_last_reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bot_id: numericBotId,
        bot_token: token,
        bot_chat_id: chatId
      }),
      signal: reqSignal
    });
    if (!res.ok) return '';
    const data = (await res.json().catch(() => null)) as any;
    const msg = data?.message || data?.data?.message || data?.text || data?.reply;
    return typeof msg === 'string' ? msg.trim() : '';
  } catch (err: any) {
    if (isScenarioAbortedError(err) || signal?.aborted) {
      throwIfAborted(signal);
    }
    return '';
  } finally {
    cleanup();
  }
}

export async function sendProTalkRestartCommand(params: {
  numericBotId: string | number;
  token: string;
  chatId: string;
  signal?: AbortSignal;
}): Promise<string> {
  const { numericBotId, token, chatId, signal } = params;
  throwIfAborted(signal);
  console.warn(`[ProTalk Recovery] Sending /restart to bot_id=${numericBotId}, chat_id=${chatId}...`);

  const { signal: reqSignal, cleanup } = composeAbortSignal(15000, signal);
  try {
    await fetch('https://eu1.api.pro-talk.ru/api/v1.0/send_message_async', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bot_id: numericBotId,
        bot_token: token,
        bot_chat_id: chatId,
        message: '/restart'
      }),
      signal: reqSignal
    }).catch((err) => {
      if (signal?.aborted) throwIfAborted(signal);
      console.warn('[ProTalk Recovery] /restart send warning:', err?.message);
    });
  } finally {
    cleanup();
  }

  await sleepWithSignal(2200, signal);
  const postRestartReply = await fetchLastReplySnapshot({
    numericBotId,
    token,
    chatId,
    signal
  });
  await sleepWithSignal(500, signal);
  return postRestartReply;
}

async function runSingleProTalkAttempt(params: {
  promptText: string;
  numericBotId: string | number;
  token: string;
  chatId: string;
  signal?: AbortSignal;
  staleBaselineReply?: string;
}): Promise<string> {
  const { promptText, numericBotId, token, chatId, signal, staleBaselineReply } = params;
  throwIfAborted(signal);

  console.log(`[ProTalk] Sending async message to bot_id=${numericBotId}, chat_id=${chatId}...`);

  const sendUrl = 'https://eu1.api.pro-talk.ru/api/v1.0/send_message_async';
  const { signal: sendSignal, cleanup: cleanupSend } = composeAbortSignal(15000, signal);
  let sendOk = false;
  let sendStatus = 0;
  let sendErrText = '';
  try {
    const sendRes = await fetch(sendUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bot_id: numericBotId,
        bot_token: token,
        bot_chat_id: chatId,
        message: promptText
      }),
      signal: sendSignal
    });
    sendOk = sendRes.ok;
    sendStatus = sendRes.status;
    if (!sendOk) {
      sendErrText = await sendRes.text().catch(() => '');
    }
  } catch (err: any) {
    if (signal?.aborted || isScenarioAbortedError(err)) {
      throwIfAborted(signal);
    }
    sendErrText = err?.message || 'Network send error';
  } finally {
    cleanupSend();
  }

  if (!sendOk) {
    console.warn(`[ProTalk Send Error] HTTP ${sendStatus}: ${sendErrText}`);
    throwIfAborted(signal);
    const { signal: fbSignal, cleanup: cleanupFb } = composeAbortSignal(25000, signal);
    try {
      const fallbackSend = await fetch(`https://pro-talk.ru/api/v1/bot/${numericBotId}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          bot_id: numericBotId,
          bot_token: token,
          message: promptText
        }),
        signal: fbSignal
      }).catch((err) => {
        if (signal?.aborted || isScenarioAbortedError(err)) {
          throwIfAborted(signal);
        }
        return null;
      });

      if (fallbackSend && fallbackSend.ok) {
        const fbData = (await fallbackSend.json().catch(() => null)) as any;
        const fbErr = extractProTalkFunctionError(fbData);
        if (fbErr) {
          throw new ProTalkBotError(`Ошибка нейросети: ${fbErr}`, fbErr);
        }
        const fbMsg = fbData?.response || fbData?.message || fbData?.text;
        if (typeof fbMsg === 'string' && fbMsg.trim()) {
          const aiErr = isAiErrorResponse(fbMsg);
          if (aiErr) {
            throw new ProTalkBotError(`Ошибка нейросети: ${aiErr}`, fbMsg.trim());
          }
          return fbMsg.trim();
        }
      }
    } finally {
      cleanupFb();
    }
  }

  const pollUrl = 'https://eu1.api.pro-talk.ru/api/v1.0/get_last_reply';
  const timeoutMs = 95000;
  const pollIntervalMs = 3000;
  const startTime = Date.now();

  while (Date.now() - startTime < timeoutMs) {
    await sleepWithSignal(pollIntervalMs, signal);
    throwIfAborted(signal);

    const { signal: pollSignal, cleanup: cleanupPoll } = composeAbortSignal(12000, signal);
    try {
      const pollRes = await fetch(pollUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bot_id: numericBotId,
          bot_token: token,
          bot_chat_id: chatId
        }),
        signal: pollSignal
      });

      if (pollRes.ok) {
        const replyData = (await pollRes.json().catch(() => null)) as any;
        const structErr = extractProTalkFunctionError(replyData);
        if (structErr) {
          throw new ProTalkBotError(`Ошибка нейросети: ${structErr}`, structErr);
        }
        const rawMsg = replyData?.message || replyData?.data?.message || replyData?.text || replyData?.reply;
        if (typeof rawMsg === 'string' && rawMsg.trim().length > 0) {
          const msg = rawMsg.trim();
          const elapsed = Date.now() - startTime;
          // Ignore stale baseline (/restart ack or previous error) during the first 15s on retry
          if (staleBaselineReply && msg === staleBaselineReply && elapsed < 15000) {
            continue;
          }
          const aiErr = isAiErrorResponse(msg);
          if (aiErr) {
            throw new ProTalkBotError(`Ошибка нейросети: ${aiErr}`, msg);
          }
          console.log(
            `[ProTalk Success] Received response for bot_id=${numericBotId} in ${Math.round(elapsed / 1000)}s`
          );
          return msg;
        }
      }
    } catch (pollErr: any) {
      if (isScenarioAbortedError(pollErr) || signal?.aborted) {
        throwIfAborted(signal);
      }
      if (isProTalkBotError(pollErr)) {
        throw pollErr;
      }
      console.warn('[ProTalk Poll Retry Error]:', pollErr?.message);
    } finally {
      cleanupPoll();
    }
  }

  throw new ProTalkBotError(
    `ProTalk API timeout: ответ не получен от бота ${numericBotId} за 95 секунд.`,
    'timeout'
  );
}

/**
 * Executes a ProTalk bot call with:
 * - real-time AbortSignal cancellation support
 * - automatic detection of "[##ERROR## completion]" and upstream failures
 * - automatic "/restart" + max 1 retry on error before failing with ProTalkBotError
 */
export async function executeProTalkBotCall(params: {
  promptText: string;
  botId: string;
  botToken: string;
  userChatId?: string;
  signal?: AbortSignal;
  disableRestartRetry?: boolean;
  preserveChatSession?: boolean;
}): Promise<string> {
  const {
    promptText,
    botId,
    botToken,
    userChatId,
    signal,
    disableRestartRetry,
    preserveChatSession
  } = params;
  throwIfAborted(signal);

  const numericBotId = isNaN(Number(botId)) ? botId : Number(botId);
  const chatId = resolveProTalkChatId(userChatId, !preserveChatSession);

  const { llmTextSemaphore } = await import('../scheduler/concurrencyPools');

  try {
    return await llmTextSemaphore.run(
      () =>
        runSingleProTalkAttempt({
          promptText,
          numericBotId,
          token: botToken,
          chatId,
          signal
        }),
      signal
    );
  } catch (firstErr: any) {
    if (isScenarioAbortedError(firstErr) || signal?.aborted) {
      throwIfAborted(signal);
      throw firstErr;
    }

    if (disableRestartRetry) {
      if (isProTalkBotError(firstErr)) throw firstErr;
      throw new ProTalkBotError(
        `Ошибка нейросети: ${firstErr?.message || 'сбой выполнения запроса'}`,
        String(firstErr?.rawError || firstErr?.message || '')
      );
    }

    const firstReason = firstErr?.rawError || firstErr?.message || 'ошибка ответа нейросети';
    console.warn(
      `[ProTalk Recovery] First attempt failed (${firstReason}). Sending /restart and performing 1 retry...`
    );

    const postRestartBaseline = await sendProTalkRestartCommand({
      numericBotId,
      token: botToken,
      chatId,
      signal
    });

    const staleBaseline = postRestartBaseline || (typeof firstErr?.rawError === 'string' ? firstErr.rawError : '');

    try {
      return await llmTextSemaphore.run(
        () =>
          runSingleProTalkAttempt({
            promptText,
            numericBotId,
            token: botToken,
            chatId,
            signal,
            staleBaselineReply: staleBaseline
          }),
        signal
      );
    } catch (retryErr: any) {
      if (isScenarioAbortedError(retryErr) || signal?.aborted) {
        throwIfAborted(signal);
        throw retryErr;
      }
      const rawDetail = retryErr?.rawError || retryErr?.message || firstReason;
      throw new ProTalkBotError(
        `Нейросеть вернула ошибку (${String(rawDetail).slice(0, 120)}) после перезапуска /restart. Процесс прерван, Иирки не списаны.`,
        String(rawDetail),
        true
      );
    }
  }
}
