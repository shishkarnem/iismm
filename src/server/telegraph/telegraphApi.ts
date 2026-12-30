export type TelegraphNode = string | TelegraphNodeElement;

export interface TelegraphNodeElement {
  tag: string;
  attrs?: {
    href?: string;
    src?: string;
  };
  children?: TelegraphNode[];
}

export interface TelegraphAccountInfo {
  short_name?: string;
  author_name?: string;
  author_url?: string;
  access_token?: string;
  auth_url?: string;
  page_count?: number;
}

export interface TelegraphPage {
  path: string;
  url: string;
  title: string;
  description?: string;
  author_name?: string;
  author_url?: string;
  image_url?: string;
  views: number;
  can_edit?: boolean;
}

export interface TelegraphPageList {
  total_count: number;
  pages: TelegraphPage[];
}

export interface TelegraphApiResult<T> {
  ok: boolean;
  result?: T;
  error?: string;
}

const TELEGRAPH_API_BASE = 'https://api.telegra.ph';
const TELEGRAPH_TIMEOUT_MS = 18_000;

const ERROR_MESSAGES_RU: Record<string, string> = {
  ACCESS_TOKEN_INVALID: 'Недействительный access_token Telegraph. Проверьте токен или создайте новый аккаунт.',
  SHORT_NAME_REQUIRED: 'Укажите короткое имя канала (от 1 до 32 символов).',
  SHORT_NAME_INVALID: 'Короткое имя канала должно содержать от 1 до 32 символов.',
  AUTHOR_NAME_INVALID: 'Имя автора должно быть короче 128 символов.',
  AUTHOR_URL_INVALID: 'Некорректная ссылка автора (нужен полный http:// или https:// URL до 512 символов).',
  TITLE_REQUIRED: 'Укажите заголовок статьи для Telegraph.',
  TITLE_INVALID: 'Заголовок статьи должен содержать от 1 до 256 символов.',
  CONTENT_REQUIRED: 'Текст статьи не может быть пустым.',
  CONTENT_TOO_BIG: 'Статья превышает лимит Telegraph (64 КБ). Сократите объём или разбейте на части.',
  CONTENT_TEXT_REQUIRED: 'В статье должен быть текст или медиа-блок.',
  PAGE_NOT_FOUND: 'Статья на Telegraph не найдена (возможно, путь изменился или удалён).',
  PAGE_SAVE_FAILED: 'Telegraph не смог сохранить статью. Попробуйте ещё раз чуть позже.',
  FLOOD_WAIT: 'Слишком много запросов к Telegraph. Подождите несколько секунд и повторите.'
};

function translateTelegraphError(raw: string): string {
  const code = String(raw || '').trim();
  if (!code) return 'Неизвестная ошибка Telegraph API.';
  if (ERROR_MESSAGES_RU[code]) return ERROR_MESSAGES_RU[code];
  if (code.startsWith('FLOOD_WAIT_')) {
    const sec = code.replace('FLOOD_WAIT_', '');
    return `Слишком много запросов к Telegraph. Подождите ${sec} сек. и повторите.`;
  }
  return `Ошибка Telegraph: ${code}`;
}

async function callTelegraph<T>(
  method: string,
  payload: Record<string, any>
): Promise<TelegraphApiResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TELEGRAPH_TIMEOUT_MS);
  try {
    const res = await fetch(`${TELEGRAPH_API_BASE}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const rawText = await res.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        error: `Telegraph вернул некорректный ответ (HTTP ${res.status}).`
      };
    }
    if (!parsed?.ok) {
      return {
        ok: false,
        error: translateTelegraphError(parsed?.error || `HTTP_${res.status}`)
      };
    }
    return { ok: true, result: parsed.result as T };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, error: 'Таймаут ответа от api.telegra.ph. Попробуйте ещё раз.' };
    }
    return { ok: false, error: err?.message || 'Не удалось связаться с api.telegra.ph.' };
  } finally {
    clearTimeout(timer);
  }
}

export function createTelegraphAccount(params: {
  shortName: string;
  authorName?: string;
  authorUrl?: string;
}): Promise<TelegraphApiResult<TelegraphAccountInfo>> {
  const body: Record<string, any> = {
    short_name: String(params.shortName || 'IISMM Channel').trim().slice(0, 32)
  };
  const authorName = String(params.authorName || '').trim().slice(0, 128);
  const authorUrl = String(params.authorUrl || '').trim().slice(0, 512);
  if (authorName) body.author_name = authorName;
  if (authorUrl && /^https?:\/\//i.test(authorUrl)) body.author_url = authorUrl;
  return callTelegraph<TelegraphAccountInfo>('createAccount', body);
}

export function getTelegraphAccountInfo(accessToken: string): Promise<TelegraphApiResult<TelegraphAccountInfo>> {
  return callTelegraph<TelegraphAccountInfo>('getAccountInfo', {
    access_token: accessToken,
    fields: ['short_name', 'author_name', 'author_url', 'auth_url', 'page_count']
  });
}

export function editTelegraphAccountInfo(params: {
  accessToken: string;
  shortName?: string;
  authorName?: string;
  authorUrl?: string;
}): Promise<TelegraphApiResult<TelegraphAccountInfo>> {
  const body: Record<string, any> = {
    access_token: params.accessToken
  };
  if (params.shortName !== undefined) body.short_name = String(params.shortName).trim().slice(0, 32);
  if (params.authorName !== undefined) body.author_name = String(params.authorName).trim().slice(0, 128);
  if (params.authorUrl !== undefined) {
    const cleanUrl = String(params.authorUrl).trim().slice(0, 512);
    body.author_url = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : '';
  }
  return callTelegraph<TelegraphAccountInfo>('editAccountInfo', body);
}

export function revokeTelegraphAccessToken(accessToken: string): Promise<TelegraphApiResult<TelegraphAccountInfo>> {
  return callTelegraph<TelegraphAccountInfo>('revokeAccessToken', {
    access_token: accessToken
  });
}

export function createTelegraphPage(params: {
  accessToken: string;
  title: string;
  content: TelegraphNode[];
  authorName?: string;
  authorUrl?: string;
  returnContent?: boolean;
}): Promise<TelegraphApiResult<TelegraphPage>> {
  const body: Record<string, any> = {
    access_token: params.accessToken,
    title: String(params.title || 'Публикация').trim().slice(0, 256),
    content: params.content,
    return_content: Boolean(params.returnContent)
  };
  const authorName = String(params.authorName || '').trim().slice(0, 128);
  const authorUrl = String(params.authorUrl || '').trim().slice(0, 512);
  if (authorName) body.author_name = authorName;
  if (authorUrl && /^https?:\/\//i.test(authorUrl)) body.author_url = authorUrl;
  return callTelegraph<TelegraphPage>('createPage', body);
}

export function editTelegraphPage(params: {
  accessToken: string;
  path: string;
  title: string;
  content: TelegraphNode[];
  authorName?: string;
  authorUrl?: string;
  returnContent?: boolean;
}): Promise<TelegraphApiResult<TelegraphPage>> {
  const body: Record<string, any> = {
    access_token: params.accessToken,
    title: String(params.title || 'Публикация').trim().slice(0, 256),
    content: params.content,
    return_content: Boolean(params.returnContent)
  };
  const authorName = String(params.authorName || '').trim().slice(0, 128);
  const authorUrl = String(params.authorUrl || '').trim().slice(0, 512);
  if (authorName) body.author_name = authorName;
  if (authorUrl && /^https?:\/\//i.test(authorUrl)) body.author_url = authorUrl;
  return callTelegraph<TelegraphPage>(`editPage/${encodeURIComponent(params.path)}`, body);
}

export function getTelegraphPageList(params: {
  accessToken: string;
  offset?: number;
  limit?: number;
}): Promise<TelegraphApiResult<TelegraphPageList>> {
  return callTelegraph<TelegraphPageList>('getPageList', {
    access_token: params.accessToken,
    offset: Math.max(0, Number(params.offset || 0)),
    limit: Math.min(200, Math.max(1, Number(params.limit || 50)))
  });
}

export function getTelegraphPageViews(path: string): Promise<TelegraphApiResult<{ views: number }>> {
  const cleanPath = String(path || '').trim().replace(/^\/+/, '');
  return callTelegraph<{ views: number }>(`getViews/${encodeURIComponent(cleanPath)}`, {});
}
