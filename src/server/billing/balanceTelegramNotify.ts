import type { PgCloudDatabase as Database } from '../pg/cache/pgMemAdapter';
import { DB } from '../db';
import { getUserByIdFromDb } from '../db/usersTable';
import { normalizeUserId } from '../repos/coreSettingsRepo';
import { sendPrivateTelegramNotification } from '../telegram';
import { formatIirkyCount } from '../../shared/pricingConfig';

const KNOWN_USER_TELEGRAM_MAP: Record<string, number> = {
  '16926299042': 169262990,
  '169262990': 169262990,
  '80926979801': 8092697980,
  '8092697980': 8092697980,
  '16187387221': 1618738722,
  '1618738722': 1618738722
};

export function escapeTgHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function resolveUserTelegramId(
  db: Database | null | undefined,
  userId?: string | number | null,
  explicitTgId?: number | string | null
): number | undefined {
  const explicitNum = Number(explicitTgId);
  if (Number.isFinite(explicitNum) && explicitNum > 0) {
    return explicitNum;
  }

  const rawUid = String(userId || '').trim();
  const cleanUid = rawUid ? normalizeUserId(rawUid) : '';

  if (db && (cleanUid || rawUid)) {
    const dbUser =
      (cleanUid ? getUserByIdFromDb(db, cleanUid) : null) ||
      (rawUid && rawUid !== cleanUid ? getUserByIdFromDb(db, rawUid) : null);
    const dbTg = Number(dbUser?.telegram_id || 0);
    if (Number.isFinite(dbTg) && dbTg > 0) {
      return dbTg;
    }
  }

  if (cleanUid || rawUid) {
    const memUser =
      (cleanUid ? DB.getUserById(cleanUid) : undefined) ||
      (rawUid ? DB.getUserById(rawUid) : undefined) ||
      DB.getUsers().find(
        (u) =>
          (cleanUid && (u.id === cleanUid || String(u.telegramId || '') === cleanUid)) ||
          (rawUid && (u.id === rawUid || String(u.telegramId || '') === rawUid))
      );
    const memTg = Number(memUser?.telegramId || 0);
    if (Number.isFinite(memTg) && memTg > 0) {
      return memTg;
    }
  }

  if (cleanUid && KNOWN_USER_TELEGRAM_MAP[cleanUid]) {
    return KNOWN_USER_TELEGRAM_MAP[cleanUid];
  }
  if (rawUid && KNOWN_USER_TELEGRAM_MAP[rawUid]) {
    return KNOWN_USER_TELEGRAM_MAP[rawUid];
  }
  if (/^\d{5,10}$/.test(rawUid)) {
    const asNum = Number(rawUid);
    if (Number.isFinite(asNum) && asNum > 0) return asNum;
  }

  return undefined;
}

export interface BalanceChangeNotifyParams {
  userId: string;
  explicitTelegramId?: number | string | null;
  delta: number;
  description: string;
  comment?: string;
  newBalance?: number;
  title?: string;
  bypassPreferences?: boolean;
}

export async function notifyBalanceChangeTelegram(
  db: Database | null | undefined,
  params: BalanceChangeNotifyParams
): Promise<boolean> {
  try {
    const cleanUid = normalizeUserId(params.userId);
    const tgId = resolveUserTelegramId(db, cleanUid, params.explicitTelegramId);
    if (!tgId) {
      console.warn(`[BalanceTelegramNotify] Missing telegram_id for userId=${cleanUid}`);
      return false;
    }

    const roundedDelta = Math.round(Number(params.delta) || 0);
    if (roundedDelta === 0) return false;

    const isCredit = roundedDelta > 0;
    const absLabel = formatIirkyCount(Math.abs(roundedDelta));
    const signedLabel = `${isCredit ? '+' : '-'}${absLabel}`;
    const heading =
      params.title ||
      (isCredit ? 'Пополнение баланса Иирок' : 'Списание Иирок с баланса');

    const lines = [
      `<b>${escapeTgHtml(heading)}</b>`,
      '',
      `Операция: <b>${escapeTgHtml(signedLabel)}</b>`
    ];

    if (params.description && String(params.description).trim()) {
      lines.push(`Основание: ${escapeTgHtml(String(params.description).trim())}`);
    }
    if (params.comment && String(params.comment).trim()) {
      lines.push(`Комментарий: ${escapeTgHtml(String(params.comment).trim())}`);
    }
    if (params.newBalance !== undefined && params.newBalance !== null && Number.isFinite(Number(params.newBalance))) {
      lines.push(`Текущий баланс: <b>${escapeTgHtml(formatIirkyCount(Number(params.newBalance)))}</b>`);
    }

    const ok = await sendPrivateTelegramNotification(
      tgId,
      lines.join('\n'),
      undefined,
      {
        userId: cleanUid,
        category: 'balance',
        type: 'balance',
        title: heading,
        bypassPreferences: Boolean(params.bypassPreferences)
      }
    );

    if (!ok) {
      console.warn(`[BalanceTelegramNotify] Telegram delivery returned false for chat_id=${tgId} (user=${cleanUid})`);
    }
    return ok;
  } catch (err: any) {
    console.warn('[BalanceTelegramNotify] Non-fatal notification error:', err?.message || err);
    return false;
  }
}
