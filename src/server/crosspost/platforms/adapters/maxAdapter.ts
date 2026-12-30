import {
  formatPostTextForPlatform,
  safeFetchExternalMediaBuffer,
  type CrosspostAdapter,
  type CrosspostChannelConfig,
  type CrosspostChannelRecord,
  type CrosspostPayload,
  type CrosspostPublishResult,
  type CrosspostValidationResult
} from '../platformTypes';

const MAX_API_BASE = 'https://platform-api2.max.ru';

async function uploadImageToMax(token: string, imageUrl: string): Promise<string | null> {
  try {
    const downloaded = await safeFetchExternalMediaBuffer(imageUrl, 10 * 1024 * 1024);
    if (!downloaded.ok || !downloaded.buffer) return null;

    const initRes = await fetch(`${MAX_API_BASE}/uploads?type=image`, {
      method: 'POST',
      headers: { Authorization: token }
    });
    const initData: any = await initRes.json().catch(() => null);
    const uploadUrl = initData?.url;
    if (!initRes.ok || !uploadUrl) return null;

    const form = new FormData();
    form.append(
      'data',
      new Blob([new Uint8Array(downloaded.buffer)], { type: downloaded.contentType || 'image/jpeg' }),
      downloaded.filename || 'image.jpg'
    );
    const upRes = await fetch(uploadUrl, { method: 'POST', body: form });
    const upData: any = await upRes.json().catch(() => null);
    if (!upRes.ok) return null;
    if (upData?.token) return String(upData.token);
    const firstPhoto = upData?.photos ? Object.values(upData.photos)[0] as any : null;
    return firstPhoto?.token ? String(firstPhoto.token) : null;
  } catch {
    return null;
  }
}

export const maxAdapter: CrosspostAdapter = {
  platform: 'max',
  async validate(_channel: CrosspostChannelRecord, secret: string, config: CrosspostChannelConfig): Promise<CrosspostValidationResult> {
    const token = String(secret || '').trim();
    if (!token) {
      return {
        ok: false,
        message: 'Подключение MAX подготовлено на будущее: когда оформите самозанятость/ИП/ООО, создайте бота на dev.max.ru и вставьте токен.'
      };
    }
    try {
      const res = await fetch(`${MAX_API_BASE}/me`, {
        headers: { Authorization: token }
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.user_id) {
        return { ok: false, message: data?.message || `MAX API отклонил токен (HTTP ${res.status})` };
      }
      const chatNote = config.maxChatId ? ` · канал ${config.maxChatId}` : ' · укажите chat_id канала';
      return {
        ok: true,
        message: `Бот MAX подключён: ${data.name || data.username || data.user_id}${chatNote}`,
        resolvedMeta: { resolvedName: String(data.name || data.username || '') }
      };
    } catch (err: any) {
      return { ok: false, message: `Ошибка связи с MAX API: ${err?.message || 'timeout'}` };
    }
  },

  async publish(
    _channel: CrosspostChannelRecord,
    secret: string,
    config: CrosspostChannelConfig,
    payload: CrosspostPayload
  ): Promise<CrosspostPublishResult> {
    const token = String(secret || '').trim();
    if (!token) {
      return {
        ok: false,
        error: 'Токен MAX не задан. Адаптер готов на будущее — понадобится после получения статуса НПД/ИП/ООО и регистрации бота на dev.max.ru.'
      };
    }
    const chatId = String(config.maxChatId || '').trim();
    if (!chatId) {
      return { ok: false, error: 'Укажите chat_id канала или чата MAX' };
    }

    const text = formatPostTextForPlatform('max', payload.text, payload.title, payload.linkUrl);
    const attachments: any[] = [];
    let warning = '';

    for (const url of (payload.mediaUrls || []).slice(0, 5)) {
      if (!/^https?:\/\//i.test(url)) continue;
      const imgToken = await uploadImageToMax(token, url);
      if (imgToken) {
        attachments.push({ type: 'image', payload: { token: imgToken } });
      } else {
        warning = 'Часть медиа не удалось загрузить в MAX';
      }
    }

    try {
      const res = await fetch(`${MAX_API_BASE}/messages?chat_id=${encodeURIComponent(chatId)}`, {
        method: 'POST',
        headers: {
          Authorization: token,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          text,
          format: 'markdown',
          ...(attachments.length > 0 ? { attachments } : {})
        })
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        return { ok: false, error: data?.message || `MAX API вернул HTTP ${res.status}` };
      }
      const msgId = String(data?.message?.body?.mid || data?.message?.id || '');
      return {
        ok: true,
        externalPostId: msgId,
        externalPostUrl: data?.message?.url ? String(data.message.url) : '',
        warning: warning || undefined
      };
    } catch (err: any) {
      return { ok: false, error: `Ошибка публикации в MAX: ${err?.message || 'timeout'}` };
    }
  }
};
