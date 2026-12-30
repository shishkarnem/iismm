export type ImageGenModeKey =
  | 'func_829'
  | 'func_791'
  | 'func_818'
  | 'func_826'
  | 'func_787'
  | 'func_621';

export interface ImageGenModelProfile {
  mode: ImageGenModeKey;
  label: string;
  /** Real maximum reference image URLs supported by this generator model. */
  maxRefs: number;
  /** Max prompt characters accepted by this generator model. */
  maxPromptChars: number;
  /** Client HTTP timeout per attempt (ms). */
  timeoutMs: number;
  /** Max automatic attempts per single image call. */
  maxAttempts: number;
  /** If an error arrives at or after this elapsed time (ms), never auto-retry to avoid duplicate billing. */
  slowNoRetryMs: number;
  /** Delay before 1 safe retry on fast 429/500/502/503 or network reset (ms). */
  fastTransientRetryDelayMs: number;
  /** Delay before 1 safe retry on fast "Image fetch failed" (CDN propagation) (ms). */
  fastImageFetchRetryDelayMs: number;
  /** Pause after a generated card before sending it as a reference for the next card (ms). */
  cdnPauseMs: number;
  /** Whether the model charges credits per generation. */
  isPaid: boolean;
}

export const IMAGE_GEN_MODEL_PROFILES: Record<ImageGenModeKey, ImageGenModelProfile> = {
  func_829: {
    mode: 'func_829',
    label: 'Функция 829 🍌🍌🍌 (Nano Banana 3)',
    maxRefs: 14,
    maxPromptChars: 20000,
    timeoutMs: 240000,
    maxAttempts: 2,
    slowNoRetryMs: 35000,
    fastTransientRetryDelayMs: 3500,
    fastImageFetchRetryDelayMs: 4000,
    cdnPauseMs: 3500,
    isPaid: true
  },
  func_791: {
    mode: 'func_791',
    label: 'Функция 791 (GPT Image 2.5)',
    maxRefs: 16,
    maxPromptChars: 5000,
    timeoutMs: 240000,
    maxAttempts: 2,
    slowNoRetryMs: 35000,
    fastTransientRetryDelayMs: 3500,
    fastImageFetchRetryDelayMs: 4000,
    cdnPauseMs: 3500,
    isPaid: true
  },
  func_818: {
    mode: 'func_818',
    label: 'Функция 818 (Muse)',
    maxRefs: 10,
    maxPromptChars: 5000,
    timeoutMs: 240000,
    maxAttempts: 2,
    slowNoRetryMs: 35000,
    fastTransientRetryDelayMs: 3500,
    fastImageFetchRetryDelayMs: 4000,
    cdnPauseMs: 3500,
    isPaid: true
  },
  func_826: {
    mode: 'func_826',
    label: 'Функция 826 (Flux)',
    maxRefs: 10,
    maxPromptChars: 5000,
    timeoutMs: 240000,
    maxAttempts: 2,
    slowNoRetryMs: 35000,
    fastTransientRetryDelayMs: 3500,
    fastImageFetchRetryDelayMs: 4000,
    cdnPauseMs: 3500,
    isPaid: true
  },
  func_787: {
    mode: 'func_787',
    label: 'Функция 787 (Free)',
    maxRefs: 4,
    maxPromptChars: 520,
    timeoutMs: 120000,
    maxAttempts: 3,
    slowNoRetryMs: 35000,
    fastTransientRetryDelayMs: 1500,
    fastImageFetchRetryDelayMs: 3000,
    cdnPauseMs: 2500,
    isPaid: false
  },
  func_621: {
    mode: 'func_621',
    label: 'Функция 621 (Grok)',
    maxRefs: 0,
    maxPromptChars: 1100,
    timeoutMs: 120000,
    maxAttempts: 2,
    slowNoRetryMs: 35000,
    fastTransientRetryDelayMs: 2500,
    fastImageFetchRetryDelayMs: 3500,
    cdnPauseMs: 0,
    isPaid: true
  }
};

export function getImageGenModelProfile(mode: string | undefined): ImageGenModelProfile {
  const clean = String(mode || 'func_829').trim().toLowerCase();
  if (clean === 'func_791' || clean === '791' || clean === 'gpt') return IMAGE_GEN_MODEL_PROFILES.func_791;
  if (clean === 'func_818' || clean === '818' || clean === 'muse') return IMAGE_GEN_MODEL_PROFILES.func_818;
  if (
    clean === 'func_826' ||
    clean === '826' ||
    clean === 'flux' ||
    clean === 'func_784' ||
    clean === '784' ||
    clean === 'with_text'
  ) {
    return IMAGE_GEN_MODEL_PROFILES.func_826;
  }
  if (clean === 'func_787' || clean === '787' || clean === 'free') return IMAGE_GEN_MODEL_PROFILES.func_787;
  if (clean === 'func_621' || clean === '621' || clean === 'no_text' || clean === 'grok') {
    return IMAGE_GEN_MODEL_PROFILES.func_621;
  }
  return IMAGE_GEN_MODEL_PROFILES.func_829;
}

export function isSlowGatewayTimeoutError(status: number, text: string): boolean {
  return (
    status === 504 ||
    status === 524 ||
    /\b504\b|\b524\b|gateway\s*time[- ]?out|request\s*timeout|timed?\s*out/i.test(String(text || ''))
  );
}

export function isFastImageFetchError(text: string): boolean {
  return /image\s*fetch\s*failed|failed\s*to\s*fetch\s*image|could\s*not\s*download\s*image|error\s*downloading\s*image|unable\s*to\s*access\s*image/i.test(
    String(text || '')
  );
}

export function shouldNoRetrySlowError(
  status: number,
  text: string,
  elapsedMs: number,
  profile: ImageGenModelProfile
): boolean {
  return elapsedMs >= profile.slowNoRetryMs || isSlowGatewayTimeoutError(status, text);
}

function sanitizeGatewayReasonLabel(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return 'таймаут шлюза';
  if (/<html[\s>]|<body[\s>]|<title[\s>]/i.test(s)) {
    const titleMatch = s.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const h1Match = s.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const serverMatch = s.match(/<hr[^>]*>\s*<center[^>]*>([\s\S]*?)<\/center>/i);
    const core = String(h1Match?.[1] || titleMatch?.[1] || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const srv = String(serverMatch?.[1] || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const httpPrefixMatch = s.match(/^(HTTP\s*\d{3})\s*\(/i);
    const httpPrefix = httpPrefixMatch ? `${httpPrefixMatch[1]}: ` : '';
    const detail = [core, srv].filter(Boolean).join(', ');
    return `${httpPrefix}${detail || '504 Gateway Time-out'}`.slice(0, 180);
  }
  return s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
}

export function buildResilientNoRetryMessage(
  profile: ImageGenModelProfile,
  reasonLabel: string,
  elapsedMs: number
): string {
  const sec = Math.max(1, Math.round(elapsedMs / 1000));
  const clientSec = Math.round(profile.timeoutMs / 1000);
  const cleanReason = sanitizeGatewayReasonLabel(reasonLabel);
  const isUpstreamCut =
    /\b504\b|\b524\b|gateway\s*time[- ]?out|openresty/i.test(cleanReason) &&
    elapsedMs < profile.timeoutMs - 15000;
  const limitNote = isUpstreamCut
    ? ` — соединение оборвал внешний шлюз API (наш сервер ждёт до ${clientSec}с)`
    : '';
  if (profile.isPaid) {
    return `${profile.label}: шлюз превысил ожидание (${cleanReason}, ${sec}с)${limitNote}. Повторный автозапуск отключён, чтобы избежать двойного/тройного списания — дождитесь 1–2 минуты и проверьте галерею или нажмите «Продолжить».`;
  }
  return `${profile.label}: шлюз превысил ожидание (${cleanReason}, ${sec}с)${limitNote}. Повторный автозапуск остановлен — попробуйте повторить шаг или нажмите «Продолжить».`;
}

/**
 * For multi-card/slide prompts (>= 1800 chars containing "Карточка/Слайд/Кадр N" markers),
 * keeps the shared style header plus only the active card's section so generation stays fast and focused.
 */
export function extractCurrentCardPromptSection(
  rawPrompt: string,
  cardNum: number,
  totalCards: number
): string {
  if (totalCards <= 1 || rawPrompt.length < 1800) return rawPrompt;
  const markerRe = /(?:^|[\n\r.!?]\s*)(?:карточка|слайд|кадр)\s*(?:№\s*)?(\d+)\s*(?:[—–\-:]|\s+из\s+\d+)/gi;
  const matches = Array.from(rawPrompt.matchAll(markerRe));
  if (matches.length < 2) return rawPrompt;
  const firstIdx = matches[0].index ?? 0;
  const header = rawPrompt.slice(0, firstIdx).trim();
  const targetMatch = matches.find((m) => Number(m[1]) === cardNum);
  if (!targetMatch || targetMatch.index === undefined) return rawPrompt;
  const nextDifferent = matches.find(
    (m) => (m.index ?? 0) > (targetMatch.index ?? 0) && Number(m[1]) !== cardNum
  );
  const sectionEnd = nextDifferent?.index ?? rawPrompt.length;
  const cardBody = rawPrompt.slice(targetMatch.index, sectionEnd).trim();
  const trimmed = `${header}\n\n${cardBody}`.trim();
  return trimmed.length >= 250 && trimmed.length < rawPrompt.length ? trimmed : rawPrompt;
}
