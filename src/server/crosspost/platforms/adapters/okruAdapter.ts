import crypto from 'crypto';
import { getCrosspostRuntimeSettings } from '../platformSettingsRepo';
import {
  formatPostTextForPlatform,
  safeFetchExternalMediaBuffer,
  validateExternalHttpUrl,
  type CrosspostAdapter,
  type CrosspostChannelConfig,
  type CrosspostChannelRecord,
  type CrosspostPayload,
  type CrosspostPublishResult,
  type CrosspostValidationResult
} from '../platformTypes';

const OK_API_ENDPOINT = 'https://api.ok.ru/fb.do';

function md5Hex(input: string): string {
  return crypto.createHash('md5').update(input, 'utf8').digest('hex');
}

function parseOkSecret(rawSecret: string): { accessToken: string; appSecret: string } {
  const clean = String(rawSecret || '').trim();
  const runtimeSecret = getCrosspostRuntimeSettings().okAppSecret;
  if (clean.startsWith('{')) {
    try {
      const parsed = JSON.parse(clean);
      return {
        accessToken: String(parsed?.accessToken || '').trim(),
        appSecret: String(parsed?.appSecret || runtimeSecret || '').trim()
      };
    } catch {
      // Fallback to treating as raw token
    }
  }
  return {
    accessToken: clean,
    appSecret: runtimeSecret
  };
}

function resolveOkAppKey(config: CrosspostChannelConfig): string {
  return String(config.okAppKey || getCrosspostRuntimeSettings().okAppKey || '').trim();
}

function signOkParams(
  params: Record<string, string>,
  accessToken: string,
  appSecret: string
): string {
  const sessionSecret = md5Hex(`${accessToken}${appSecret}`);
  const sortedKeys = Object.keys(params)
    .filter((k) => k !== 'access_token' && k !== 'sig')
    .sort();
  const concatenated = sortedKeys.map((k) => `${k}=${params[k]}`).join('');
  return md5Hex(`${concatenated}${sessionSecret}`);
}

async function callOkApi(
  method: string,
  extraParams: Record<string, string>,
  auth: { accessToken: string; appKey: string; appSecret: string }
): Promise<{ ok: boolean; data?: any; error?: string }> {
  const baseParams: Record<string, string> = {
    application_key: auth.appKey,
    format: 'json',
    method,
    ...extraParams
  };
  const sig = signOkParams(baseParams, auth.accessToken, auth.appSecret);
  const body = new URLSearchParams({
    ...baseParams,
    access_token: auth.accessToken,
    sig
  });

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    const res = await fetch(OK_API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller.signal
    });
    clearTimeout(timer);
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, error: `OK.ru вернул HTTP ${res.status}` };
    }
    if (data && typeof data === 'object' && data.error_code) {
      const code = data.error_code;
      const msg = data.error_msg || 'Ошибка API Одноклассников';
      if (code === 104) {
        return { ok: false, error: 'Неверная подпись запроса (error 104). Проверьте Application Key и Secret Key.' };
      }
      if (code === 102 || code === 103) {
        return { ok: false, error: 'Токен OK.ru истёк или недействителен. Выпустите новый вечный токен в настройках приложения.' };
      }
      return { ok: false, error: `OK.ru (${code}): ${msg}` };
    }
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: `Ошибка соединения с OK.ru: ${err?.message || 'timeout'}` };
  }
}

async function uploadPhotoToOk(
  auth: { accessToken: string; appKey: string; appSecret: string },
  groupId: string,
  imageUrl: string
): Promise<string | null> {
  const downloaded = await safeFetchExternalMediaBuffer(imageUrl, 8 * 1024 * 1024);
  if (!downloaded.ok || !downloaded.buffer) return null;
  if (!String(downloaded.contentType || '').startsWith('image/')) return null;

  const extra: Record<string, string> = { count: '1' };
  if (groupId) extra.gid = groupId;

  const init = await callOkApi('photosV2.getUploadUrl', extra, auth);
  const uploadUrl = String(init.data?.upload_url || '').trim();
  if (!init.ok || !uploadUrl) return null;

  const check = validateExternalHttpUrl(uploadUrl, { requireHttps: true });
  if (!check.ok || !check.normalized) return null;

  try {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(downloaded.buffer)], {
      type: downloaded.contentType || 'image/jpeg'
    });
    form.append('pic1', blob, downloaded.filename || 'image.jpg');

    const upRes = await fetch(check.normalized, {
      method: 'POST',
      body: form
    });
    const upJson: any = await upRes.json().catch(() => null);
    if (!upRes.ok || !upJson?.photos || typeof upJson.photos !== 'object') return null;
    const firstKey = Object.keys(upJson.photos)[0];
    const token = firstKey ? String(upJson.photos[firstKey]?.token || '').trim() : '';
    return token || null;
  } catch {
    return null;
  }
}

export const okruAdapter: CrosspostAdapter = {
  platform: 'okru',
  async validate(
    _channel: CrosspostChannelRecord,
    secret: string,
    config: CrosspostChannelConfig
  ): Promise<CrosspostValidationResult> {
    const { accessToken, appSecret } = parseOkSecret(secret);
    const appKey = resolveOkAppKey(config);
    const groupId = String(config.okGroupId || '').replace(/\D+/g, '');

    if (!accessToken) {
      return { ok: false, message: 'Укажите Access Token (вечный токен приложения Одноклассников).' };
    }
    if (!appKey) {
      return { ok: false, message: 'Укажите Application Key (публичный ключ приложения OK.ru) в форме канала или в админке.' };
    }
    if (!appSecret) {
      return { ok: false, message: 'Укажите Application Secret Key приложения OK.ru в форме канала или в админке.' };
    }

    const auth = { accessToken, appKey, appSecret };

    if (groupId) {
      const grp = await callOkApi('group.getInfo', { uids: groupId, fields: 'name,shortname' }, auth);
      if (!grp.ok) return { ok: false, message: grp.error || 'Не удалось получить информацию о группе OK.ru' };
      const info = Array.isArray(grp.data) ? grp.data[0] : null;
      if (!info) {
        return { ok: false, message: `Группа ${groupId} не найдена или нет доступа.` };
      }
      return {
        ok: true,
        message: `OK.ru подключён к группе: ${info.name || groupId}`,
        resolvedMeta: {
          okGroupId: groupId,
          okAppKey: appKey,
          resolvedName: String(info.name || '')
        }
      };
    }

    const user = await callOkApi('users.getCurrentUser', { fields: 'name' }, auth);
    if (!user.ok) return { ok: false, message: user.error || 'Не удалось проверить токен OK.ru' };
    return {
      ok: true,
      message: `OK.ru подключён (личный профиль): ${user.data?.name || 'ОК'}`,
      resolvedMeta: {
        okAppKey: appKey,
        resolvedName: String(user.data?.name || '')
      }
    };
  },

  async publish(
    _channel: CrosspostChannelRecord,
    secret: string,
    config: CrosspostChannelConfig,
    payload: CrosspostPayload
  ): Promise<CrosspostPublishResult> {
    const { accessToken, appSecret } = parseOkSecret(secret);
    const appKey = resolveOkAppKey(config);
    const groupId = String(config.okGroupId || '').replace(/\D+/g, '');

    if (!accessToken || !appKey || !appSecret) {
      return {
        ok: false,
        error: 'Не заполнены ключи OK.ru (Access Token, Application Key или Secret Key).'
      };
    }

    const auth = { accessToken, appKey, appSecret };
    const text = formatPostTextForPlatform('okru', payload.text, payload.title, payload.linkUrl);
    const { publishToOkMediatopic } = await import('../../../ok/okApi');
    const pub = await publishToOkMediatopic({
      auth,
      groupId,
      text,
      linkUrl: payload.linkUrl,
      mediaUrls: payload.mediaUrls,
      videoTitle: payload.title
    });

    if (!pub.ok) {
      return { ok: false, error: pub.error || 'Не удалось опубликовать запись в OK.ru' };
    }

    return {
      ok: true,
      externalPostId: pub.topicId,
      externalPostUrl: pub.postUrl,
      warning: pub.failedMedia > 0 ? `Не удалось загрузить медиа: ${pub.failedMedia} шт.` : undefined
    };
  }
};
