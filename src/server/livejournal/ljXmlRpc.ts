import crypto from 'crypto';

const LJ_XMLRPC_URL = 'https://www.livejournal.com/interface/xmlrpc';
const LJ_TIMEOUT_MS = 20_000;
const LJ_USER_AGENT = 'IISMM-AutoPost/1.0 (https://iismm.ru)';

export interface LjApiResult<T> {
  ok: boolean;
  result?: T;
  error?: string;
  faultCode?: number;
}

export interface LjLoginInfo {
  username: string;
  fullname: string;
  usejournals: string[];
  defaultpicurl: string;
  message?: string;
}

export interface LjPostEventResult {
  itemid: number;
  anum: number;
  url: string;
}

export interface LjRemoteEvent {
  itemid: number;
  anum: number;
  subject: string;
  event: string;
  eventtime: string;
  url: string;
  security: string;
}

export function hashLjPassword(password: string): string {
  return crypto.createHash('md5').update(String(password || ''), 'utf8').digest('hex');
}

function escapeXml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXmlEntities(raw: string): string {
  return String(raw || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&');
}

function encodeXmlValue(val: any): string {
  if (val === null || val === undefined) {
    return '<value><string></string></value>';
  }
  if (typeof val === 'boolean') {
    return `<value><boolean>${val ? '1' : '0'}</boolean></value>`;
  }
  if (typeof val === 'number') {
    return Number.isInteger(val)
      ? `<value><int>${val}</int></value>`
      : `<value><double>${val}</double></value>`;
  }
  if (Array.isArray(val)) {
    return `<value><array><data>${val.map(encodeXmlValue).join('')}</data></array></value>`;
  }
  if (typeof val === 'object') {
    const members = Object.entries(val)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `<member><name>${escapeXml(k)}</name>${encodeXmlValue(v)}</member>`)
      .join('');
    return `<value><struct>${members}</struct></value>`;
  }
  return `<value><string>${escapeXml(String(val))}</string></value>`;
}

function buildXmlRpcRequest(methodName: string, structParam?: Record<string, any>): string {
  const paramsXml = structParam
    ? `<params><param>${encodeXmlValue(structParam)}</param></params>`
    : '<params></params>';
  return `<?xml version="1.0" encoding="UTF-8"?><methodCall><methodName>${escapeXml(methodName)}</methodName>${paramsXml}</methodCall>`;
}

// Lightweight recursive XML-RPC <value> parser (zero external deps, safe against prototype pollution)
function findMatchingClose(xml: string, tagName: string, fromIdx: number): number {
  const openRe = new RegExp(`<${tagName}(?:\\s[^>]*)?>`, 'g');
  const closeTag = `</${tagName}>`;
  let depth = 1;
  let pos = fromIdx;
  while (depth > 0 && pos < xml.length) {
    const nextClose = xml.indexOf(closeTag, pos);
    if (nextClose === -1) return -1;
    openRe.lastIndex = pos;
    const nextOpenMatch = openRe.exec(xml);
    if (nextOpenMatch && nextOpenMatch.index < nextClose && !nextOpenMatch[0].endsWith('/>')) {
      depth++;
      pos = nextOpenMatch.index + nextOpenMatch[0].length;
    } else {
      depth--;
      if (depth === 0) return nextClose;
      pos = nextClose + closeTag.length;
    }
  }
  return -1;
}

function parseXmlValueInner(inner: string): any {
  const s = inner.trim();
  if (!s) return '';

  const tagMatch = s.match(/^<(string|int|i4|double|boolean|base64|dateTime\.iso8601|struct|array)(?:\s[^>]*)?>([\s\S]*)$/);
  if (!tagMatch) {
    return decodeXmlEntities(s);
  }
  const tag = tagMatch[1];
  const restStart = tagMatch[0].indexOf('>') + 1;
  const closeIdx = findMatchingClose(s, tag, restStart);
  const content = closeIdx === -1 ? '' : s.slice(restStart, closeIdx);

  if (tag === 'int' || tag === 'i4') return parseInt(content.trim(), 10) || 0;
  if (tag === 'double') return parseFloat(content.trim()) || 0;
  if (tag === 'boolean') return content.trim() === '1' || content.trim().toLowerCase() === 'true';
  if (tag === 'base64') {
    try {
      return Buffer.from(content.trim(), 'base64').toString('utf8');
    } catch {
      return '';
    }
  }
  if (tag === 'string' || tag === 'dateTime.iso8601') {
    return decodeXmlEntities(content);
  }
  if (tag === 'array') {
    const dataStart = content.indexOf('<data>');
    const dataEnd = content.lastIndexOf('</data>');
    if (dataStart === -1 || dataEnd === -1) return [];
    const dataInner = content.slice(dataStart + 6, dataEnd);
    const items: any[] = [];
    let pos = 0;
    while (pos < dataInner.length) {
      const vStart = dataInner.indexOf('<value>', pos);
      if (vStart === -1) break;
      const vClose = findMatchingClose(dataInner, 'value', vStart + 7);
      if (vClose === -1) break;
      items.push(parseXmlValueInner(dataInner.slice(vStart + 7, vClose)));
      pos = vClose + 8;
    }
    return items;
  }
  if (tag === 'struct') {
    const obj: Record<string, any> = Object.create(null);
    let pos = 0;
    while (pos < content.length) {
      const mStart = content.indexOf('<member>', pos);
      if (mStart === -1) break;
      const mClose = findMatchingClose(content, 'member', mStart + 8);
      if (mClose === -1) break;
      const memberInner = content.slice(mStart + 8, mClose);
      const nameMatch = memberInner.match(/<name>([\s\S]*?)<\/name>/);
      const key = nameMatch ? decodeXmlEntities(nameMatch[1]).trim() : '';
      const vStart = memberInner.indexOf('<value>');
      const vClose = vStart !== -1 ? findMatchingClose(memberInner, 'value', vStart + 7) : -1;
      if (key && key !== '__proto__' && key !== 'constructor' && key !== 'prototype' && vClose !== -1) {
        obj[key] = parseXmlValueInner(memberInner.slice(vStart + 7, vClose));
      }
      pos = mClose + 9;
    }
    return obj;
  }
  return decodeXmlEntities(content);
}

function parseXmlRpcResponse(xml: string): LjApiResult<any> {
  const faultIdx = xml.indexOf('<fault>');
  if (faultIdx !== -1) {
    const vStart = xml.indexOf('<value>', faultIdx);
    const vClose = vStart !== -1 ? findMatchingClose(xml, 'value', vStart + 7) : -1;
    const faultObj = vClose !== -1 ? parseXmlValueInner(xml.slice(vStart + 7, vClose)) : {};
    const faultCode = Number(faultObj?.faultCode || 0);
    const faultString = String(faultObj?.faultString || 'LiveJournal XML-RPC fault').trim();
    return { ok: false, faultCode, error: translateLjError(faultString, faultCode) };
  }

  const pStart = xml.indexOf('<param>');
  if (pStart === -1) {
    return { ok: false, error: 'Некорректный ответ LiveJournal XML-RPC.' };
  }
  const vStart = xml.indexOf('<value>', pStart);
  const vClose = vStart !== -1 ? findMatchingClose(xml, 'value', vStart + 7) : -1;
  if (vClose === -1) {
    return { ok: false, error: 'Не удалось разобрать ответ LiveJournal XML-RPC.' };
  }
  return { ok: true, result: parseXmlValueInner(xml.slice(vStart + 7, vClose)) };
}

function translateLjError(raw: string, faultCode?: number): string {
  const msg = String(raw || '').trim();
  const lower = msg.toLowerCase();
  if (lower.includes('invalid password') || faultCode === 101) {
    return 'Неверный пароль LiveJournal. Проверьте логин и пароль (при 2FA используйте пароль приложения).';
  }
  if (lower.includes('invalid username') || faultCode === 100) {
    return 'Пользователь LiveJournal не найден. Проверьте имя журнала (без .livejournal.com).';
  }
  if (lower.includes('client error') && lower.includes('failed')) {
    return `Ошибка LiveJournal: ${msg}`;
  }
  if (lower.includes('challenge expired') || faultCode === 103) {
    return 'Сессия проверки LiveJournal истекла. Повторите попытку.';
  }
  if (lower.includes('too many') || lower.includes('rate limit') || faultCode === 405 || faultCode === 406) {
    return 'Слишком частые запросы к LiveJournal. Подождите минуту и повторите.';
  }
  if (lower.includes('not allowed to post') || lower.includes('don\'t have access') || faultCode === 300) {
    return 'Нет прав на публикацию в выбранное сообщество ЖЖ.';
  }
  if (lower.includes('read-only')) {
    return 'Журнал LiveJournal сейчас в режиме «только чтение».';
  }
  if (lower.includes('suspended') || lower.includes('deleted')) {
    return 'Аккаунт LiveJournal заблокирован или удалён.';
  }
  if (lower.includes('subject') && lower.includes('long')) {
    return 'Заголовок слишком длинный для LiveJournal (сократите до 100–200 символов).';
  }
  if (lower.includes('event') && lower.includes('empty')) {
    return 'Текст записи LiveJournal не может быть пустым.';
  }
  return msg ? `Ошибка LiveJournal: ${msg}` : 'Неизвестная ошибка LiveJournal API.';
}

async function callLjXmlRpc(methodName: string, structParam?: Record<string, any>): Promise<LjApiResult<any>> {
  const body = buildXmlRpcRequest(methodName, structParam);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LJ_TIMEOUT_MS);
  try {
    const res = await fetch(LJ_XMLRPC_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        'User-Agent': LJ_USER_AGENT
      },
      body,
      signal: controller.signal
    });
    const xml = await res.text();
    if (!res.ok && !xml.includes('<methodResponse')) {
      return { ok: false, error: `LiveJournal вернул HTTP ${res.status}. Попробуйте позже.` };
    }
    return parseXmlRpcResponse(xml);
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, error: 'Таймаут ответа от livejournal.com. Попробуйте ещё раз.' };
    }
    return { ok: false, error: err?.message || 'Не удалось связаться с livejournal.com.' };
  } finally {
    clearTimeout(timer);
  }
}

async function buildChallengeAuth(username: string, passwordMd5Hex: string): Promise<LjApiResult<Record<string, any>>> {
  const chRes = await callLjXmlRpc('LJ.XMLRPC.getchallenge');
  if (!chRes.ok || !chRes.result?.challenge) {
    return { ok: false, error: chRes.error || 'Не удалось получить challenge от LiveJournal.' };
  }
  const challenge = String(chRes.result.challenge);
  const authResponse = crypto
    .createHash('md5')
    .update(`${challenge}${passwordMd5Hex}`, 'utf8')
    .digest('hex');

  return {
    ok: true,
    result: {
      username: String(username || '').trim().toLowerCase(),
      auth_method: 'challenge',
      auth_challenge: challenge,
      auth_response: authResponse,
      ver: 1
    }
  };
}

export async function ljLoginWithPasswordHash(
  username: string,
  passwordMd5Hex: string
): Promise<LjApiResult<LjLoginInfo>> {
  const auth = await buildChallengeAuth(username, passwordMd5Hex);
  if (!auth.ok || !auth.result) return { ok: false, error: auth.error };

  const res = await callLjXmlRpc('LJ.XMLRPC.login', {
    ...auth.result,
    clientversion: LJ_USER_AGENT,
    getpickws: 0,
    getpickwurls: 0
  });
  if (!res.ok || !res.result) return { ok: false, error: res.error };

  const rawJournals = Array.isArray(res.result.usejournals) ? res.result.usejournals : [];
  return {
    ok: true,
    result: {
      username: String(username || '').trim().toLowerCase(),
      fullname: String(res.result.fullname || username || '').trim(),
      usejournals: rawJournals.map((j: any) => String(j || '').trim()).filter(Boolean),
      defaultpicurl: String(res.result.defaultpicurl || '').trim(),
      message: res.result.message ? String(res.result.message).trim() : undefined
    }
  };
}

function getNowMoscowParts(): { year: number; mon: number; day: number; hour: number; min: number } {
  // Use UTC+3 (Moscow) cleanly without relying on host TZ
  const msk = new Date(Date.now() + 3 * 60 * 60 * 1000);
  return {
    year: msk.getUTCFullYear(),
    mon: msk.getUTCMonth() + 1,
    day: msk.getUTCDate(),
    hour: msk.getUTCHours(),
    min: msk.getUTCMinutes()
  };
}

export async function ljPostEvent(params: {
  username: string;
  passwordMd5Hex: string;
  subject: string;
  eventHtml: string;
  usejournal?: string;
  security?: 'public' | 'friends' | 'private';
  tags?: string;
  noComments?: boolean;
}): Promise<LjApiResult<LjPostEventResult>> {
  const auth = await buildChallengeAuth(params.username, params.passwordMd5Hex);
  if (!auth.ok || !auth.result) return { ok: false, error: auth.error };

  const now = getNowMoscowParts();
  const ljSecurity =
    params.security === 'private'
      ? 'private'
      : params.security === 'friends'
      ? 'usemask'
      : 'public';

  const props: Record<string, any> = {
    opt_preformatted: 1,
    opt_nocomments: params.noComments ? 1 : 0
  };
  const cleanTags = String(params.tags || '').trim().slice(0, 250);
  if (cleanTags) props.taglist = cleanTags;

  const payload: Record<string, any> = {
    ...auth.result,
    event: params.eventHtml,
    subject: String(params.subject || 'Публикация').trim().slice(0, 250),
    lineendings: 'unix',
    security: ljSecurity,
    ...(ljSecurity === 'usemask' ? { allowmask: 1 } : {}),
    year: now.year,
    mon: now.mon,
    day: now.day,
    hour: now.hour,
    min: now.min,
    props
  };

  const targetJournal = String(params.usejournal || '').trim().toLowerCase();
  if (targetJournal && targetJournal !== params.username.toLowerCase()) {
    payload.usejournal = targetJournal;
  }

  const res = await callLjXmlRpc('LJ.XMLRPC.postevent', payload);
  if (!res.ok || !res.result) return { ok: false, error: res.error };

  const itemid = Number(res.result.itemid || 0);
  const anum = Number(res.result.anum || 0);
  const fallbackHost = (targetJournal || params.username).toLowerCase().replace(/_/g, '-');
  const url = String(res.result.url || `https://${fallbackHost}.livejournal.com/${itemid * 256 + anum}.html`).trim();
  return { ok: true, result: { itemid, anum, url } };
}

export async function ljEditEvent(params: {
  username: string;
  passwordMd5Hex: string;
  itemid: number;
  subject: string;
  eventHtml: string;
  usejournal?: string;
  security?: 'public' | 'friends' | 'private';
  tags?: string;
  noComments?: boolean;
}): Promise<LjApiResult<{ itemid: number }>> {
  const auth = await buildChallengeAuth(params.username, params.passwordMd5Hex);
  if (!auth.ok || !auth.result) return { ok: false, error: auth.error };

  const ljSecurity =
    params.security === 'private'
      ? 'private'
      : params.security === 'friends'
      ? 'usemask'
      : 'public';

  const props: Record<string, any> = {
    opt_preformatted: 1,
    opt_nocomments: params.noComments ? 1 : 0
  };
  const cleanTags = String(params.tags || '').trim().slice(0, 250);
  if (cleanTags) props.taglist = cleanTags;

  const payload: Record<string, any> = {
    ...auth.result,
    itemid: Number(params.itemid),
    event: params.eventHtml,
    subject: String(params.subject || 'Публикация').trim().slice(0, 250),
    lineendings: 'unix',
    security: ljSecurity,
    ...(ljSecurity === 'usemask' ? { allowmask: 1 } : {}),
    props
  };

  const targetJournal = String(params.usejournal || '').trim().toLowerCase();
  if (targetJournal && targetJournal !== params.username.toLowerCase()) {
    payload.usejournal = targetJournal;
  }

  const res = await callLjXmlRpc('LJ.XMLRPC.editevent', payload);
  if (!res.ok || !res.result) return { ok: false, error: res.error };
  return { ok: true, result: { itemid: Number(res.result.itemid || params.itemid) } };
}

export async function ljGetRecentEvents(params: {
  username: string;
  passwordMd5Hex: string;
  usejournal?: string;
  howmany?: number;
}): Promise<LjApiResult<LjRemoteEvent[]>> {
  const auth = await buildChallengeAuth(params.username, params.passwordMd5Hex);
  if (!auth.ok || !auth.result) return { ok: false, error: auth.error };

  const payload: Record<string, any> = {
    ...auth.result,
    selecttype: 'lastn',
    howmany: Math.min(50, Math.max(1, Number(params.howmany || 20))),
    lineendings: 'unix',
    truncate: 240
  };
  const targetJournal = String(params.usejournal || '').trim().toLowerCase();
  if (targetJournal && targetJournal !== params.username.toLowerCase()) {
    payload.usejournal = targetJournal;
  }

  const res = await callLjXmlRpc('LJ.XMLRPC.getevents', payload);
  if (!res.ok || !res.result) return { ok: false, error: res.error };

  const events = Array.isArray(res.result.events) ? res.result.events : [];
  return {
    ok: true,
    result: events.map((ev: any) => {
      const itemid = Number(ev.itemid || 0);
      const anum = Number(ev.anum || 0);
      const host = (targetJournal || params.username).toLowerCase().replace(/_/g, '-');
      return {
        itemid,
        anum,
        subject: String(ev.subject || '(Без заголовка)'),
        event: String(ev.event || ''),
        eventtime: String(ev.eventtime || ''),
        url: String(ev.url || `https://${host}.livejournal.com/${itemid * 256 + anum}.html`),
        security: String(ev.security || 'public')
      };
    })
  };
}
