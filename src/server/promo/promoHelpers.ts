import { getTelegramBotConfig } from '../telegram';
import { fetchTelegramBotApi } from '../telegram/apiEndpointFallback';
import { ensureChannelAvatarInGallery } from '../channelAvatarService';
import { DB } from '../db';
import { substituteFolderLinkInButtons } from '../../shared/promoLifecycle';

export function formatMskDateTime(dateVal: string | Date | number | null | undefined): string {
  if (!dateVal) return '';
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return String(dateVal);
    return (
      d.toLocaleString('ru-RU', {
        timeZone: 'Europe/Moscow',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }) + ' (МСК)'
    );
  } catch {
    return String(dateVal);
  }
}

export function formatPubDate(isoStr?: string | null): { dateStr: string; timeStr: string } {
  if (!isoStr) return { dateStr: 'Не указана', timeStr: 'Не указано' };
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return { dateStr: 'Не указана', timeStr: 'Не указано' };
    const dateStr = d.toLocaleDateString('ru-RU', {
      timeZone: 'Europe/Moscow',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
    const timeStr = d.toLocaleTimeString('ru-RU', {
      timeZone: 'Europe/Moscow',
      hour: '2-digit',
      minute: '2-digit'
    });
    return { dateStr, timeStr };
  } catch {
    return { dateStr: 'Не указана', timeStr: 'Не указано' };
  }
}

export function resolvePublicAppBaseUrl(req?: any): string {
  const envUrl = String(process.env.APP_URL || process.env.PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  const originHost = String(req?.headers?.origin || req?.headers?.host || '').trim();
  if (originHost) {
    const normalized = originHost.startsWith('http') ? originHost : `https://${originHost}`;
    if (!/localhost|127\.0\.0\.1/i.test(normalized)) {
      return normalized.replace(/\/+$/, '');
    }
  }
  if (envUrl && !/localhost|127\.0\.0\.1/i.test(envUrl)) {
    return envUrl;
  }
  return 'https://iismm.ru';
}

export async function verifyBotInChannel(
  usernameOrId: string
): Promise<{ ok: boolean; subscribersCount?: number; photoUrl?: string; error?: string }> {
  let clean = String(usernameOrId || '').trim();
  if (!clean.startsWith('-') && !clean.startsWith('@') && !/^\d+$/.test(clean)) {
    clean = '@' + clean;
  }
  const settings = DB.getSettings();
  let pgToken = '';
  try {
    const { getBotTokenFromPg } = await import('../db/postgres');
    pgToken = getBotTokenFromPg();
  } catch {}
  const token = pgToken || settings.telegramBotToken || '8142466188:AAHmgvq2mvwvKl4v1IOsSkFxE3FxPmfXn_o';

  try {
    const tgConfig = await getTelegramBotConfig().catch(() => null);
    const effectiveToken = tgConfig?.botToken || token;
    const data = await fetchTelegramBotApi({
      primaryBase: tgConfig?.apiBaseUrl,
      proxyType: tgConfig?.proxyType,
      token: effectiveToken,
      endpoint: `getChat?chat_id=${encodeURIComponent(clean)}`,
      timeoutMs: 8000
    });
    if (!data.ok) {
      return { ok: false, error: 'Бот не может найти канал или не добавлен в него' };
    }
    const resolvedChatId = data.result?.id ? String(data.result.id) : clean;
    let subscribersCount: number | undefined = undefined;
    for (const targetId of Array.from(new Set([resolvedChatId, clean].filter(Boolean)))) {
      const countData = await fetchTelegramBotApi({
        primaryBase: tgConfig?.apiBaseUrl,
        proxyType: tgConfig?.proxyType,
        token: effectiveToken,
        endpoint: `getChatMemberCount?chat_id=${encodeURIComponent(targetId)}`,
        timeoutMs: 8000
      });
      if (countData?.ok && typeof countData.result === 'number' && Number.isFinite(countData.result)) {
        subscribersCount = Number(countData.result);
        break;
      }
    }
    const galleryPhoto = data.result?.photo?.small_file_id
      ? await ensureChannelAvatarInGallery(
          data.result?.username ? `@${String(data.result.username).replace(/^@/, '')}` : resolvedChatId
        ).catch(() => '')
      : '';

    return {
      ok: true,
      ...(typeof subscribersCount === 'number' ? { subscribersCount } : {}),
      photoUrl: galleryPhoto || undefined
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Ошибка при проверке канала через Telegram API' };
  }
}

export function canActorManagePromo(db: any, actorUserId: string, item: any): boolean {
  const actor = String(actorUserId || '').trim();
  if (!actor) return true;
  const authorId = String(item?.author_id || '').trim();
  const authorTgId = String(item?.author_telegram_id || '').trim();
  if (actor === authorId || (authorTgId && actor === authorTgId)) return true;
  if (['16926299042', '169262990', '1', 'admin'].includes(actor)) return true;
  try {
    const uStmt = db.prepare('SELECT id, telegram_id, role FROM users WHERE id = ? OR CAST(telegram_id AS TEXT) = ? LIMIT 1');
    uStmt.bind([actor, actor]);
    if (uStmt.step()) {
      const uObj: any = uStmt.getAsObject();
      uStmt.free();
      const role = String(uObj.role || '').toLowerCase();
      if (role === 'admin' || role === 'superadmin') return true;
      if (uObj.telegram_id && authorTgId && String(uObj.telegram_id) === authorTgId) return true;
      if (uObj.id && authorId && String(uObj.id) === authorId) return true;
    } else {
      uStmt.free();
    }
  } catch {}
  return !authorId;
}

export function parseJsonButtonsSafe(raw: any): any[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function serializeSubstitutedButtons(raw: any, newLink: string, oldLink?: string | null): string {
  const arr = parseJsonButtonsSafe(raw);
  const replaced = substituteFolderLinkInButtons(arr, newLink, oldLink);
  return JSON.stringify(replaced);
}

export function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
