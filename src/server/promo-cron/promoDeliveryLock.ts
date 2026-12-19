import { pgQuery } from '../db/postgres';
import { sendPrivateTelegramNotification } from '../telegram';
import { acquireEntityPublishSlot, finalizePublishDedup } from '../telegram/publishDedupGuard';

const errorAlertCooldownMap = new Map<string, number>();
export const sentPromoReminderKeys = new Set<string>();
const inProgressPromoPublishKeys = new Set<string>();
const sentPromoPublishKeys = new Set<string>();
const promoRetryStateMap = new Map<string, { count: number; lastAttemptMs: number }>();

export const PROMO_MAX_AUTO_RETRIES = 5;
const PROMO_RETRY_COOLDOWN_MS = 5 * 60 * 1000;

export function isAmbiguousNetworkTimeout(errMsg: string): boolean {
  return /timeout|timed out|abort|etimedout|econnreset|socket hang up|und_err_headers_timeout|und_err_body_timeout/i.test(
    errMsg || ''
  );
}

export async function claimPromoReminderInPg(
  table: 'promo_selections' | 'promo_folders',
  rowId: string
): Promise<boolean> {
  try {
    const pgRes = await pgQuery(
      `UPDATE ${table} SET reminder_sent = 1 WHERE id = $1 AND (reminder_sent IS NULL OR reminder_sent = 0) RETURNING id`,
      [rowId]
    );
    if (pgRes) {
      if ((pgRes.rowCount || 0) > 0) return true;
      const checkRes = await pgQuery(`SELECT reminder_sent FROM ${table} WHERE id = $1 LIMIT 1`, [rowId]);
      if (checkRes && checkRes.rows.length > 0 && Number(checkRes.rows[0].reminder_sent || 0) === 1) {
        return false;
      }
    }
  } catch (e) {
    console.warn('[PromoCron] PG reminder claim warning:', (e as any)?.message || e);
  }
  return true;
}

export async function resetPromoReminderInPg(
  table: 'promo_selections' | 'promo_folders',
  rowId: string,
  db?: any
): Promise<void> {
  try {
    if (db) {
      db.run(`UPDATE ${table} SET reminder_sent = 0 WHERE id = ?`, [rowId]);
    }
    await pgQuery(`UPDATE ${table} SET reminder_sent = 0 WHERE id = $1`, [rowId]).catch(() => {});
  } catch {}
}

export async function claimPromoDeliverySlot(params: {
  table: 'promo_selection_channels' | 'promo_folder_participants';
  column: 'post_published' | 'repeat_post_published';
  rowId: string;
  claimKey: string;
  persistentSlotKey?: string;
  entityType?: 'folder' | 'folder_repeat' | 'selection';
  entityId?: string;
  channelKey?: string;
  db: any;
}): Promise<{ claimed: boolean }> {
  const { table, column, rowId, claimKey, persistentSlotKey, entityType, entityId, channelKey, db } = params;

  if (sentPromoPublishKeys.has(claimKey) || inProgressPromoPublishKeys.has(claimKey)) {
    return { claimed: false };
  }

  try {
    const localStmt = db.prepare(`SELECT ${column} AS val FROM ${table} WHERE id = ? LIMIT 1`);
    localStmt.bind([rowId]);
    if (localStmt.step()) {
      const localVal = Number(localStmt.getAsObject().val || 0);
      localStmt.free();
      if (localVal !== 0) return { claimed: false };
    } else {
      localStmt.free();
    }
  } catch {}

  if (persistentSlotKey && entityType && entityId) {
    const slotRes = await acquireEntityPublishSlot({
      slotKey: persistentSlotKey,
      entityType,
      entityId,
      channelKey: channelKey || 'default'
    });
    if (!slotRes.claimed) {
      console.warn(`[PromoCron] Persistent slot lock blocked ${persistentSlotKey} (${slotRes.reason})`);
      return { claimed: false };
    }
  }

  try {
    const pgRes = await pgQuery(
      `UPDATE ${table} SET ${column} = 2 WHERE id = $1 AND (${column} IS NULL OR ${column} = 0) RETURNING id`,
      [rowId],
      { safeMode: false, retries: 1 }
    );
    if (pgRes && (pgRes.rowCount || 0) === 0) {
      const chk = await pgQuery(`SELECT ${column} AS val FROM ${table} WHERE id = $1 LIMIT 1`, [rowId], {
        safeMode: false,
        retries: 1
      });
      if (chk && chk.rows.length > 0) {
        const remoteVal = Number(chk.rows[0].val || 0);
        if (remoteVal !== 0) {
          try {
            db.run(`UPDATE ${table} SET ${column} = ? WHERE id = ?`, [remoteVal, rowId]);
          } catch {}
          if (persistentSlotKey) {
            await finalizePublishDedup([persistentSlotKey], remoteVal === 1 ? 'sent' : 'definite_failure');
          }
          return { claimed: false };
        }
      }
    }
  } catch (pgErr: any) {
    const msg = String(pgErr?.message || pgErr || '');
    console.warn('[PromoCron] PG slot claim warning:', msg);
    if (/duplicate|conflict|constraint/i.test(msg)) {
      if (persistentSlotKey) await finalizePublishDedup([persistentSlotKey], 'definite_failure');
      return { claimed: false };
    }
  }

  inProgressPromoPublishKeys.add(claimKey);
  try {
    db.run(`UPDATE ${table} SET ${column} = 2 WHERE id = ?`, [rowId]);
  } catch {}

  return { claimed: true };
}

export async function finalizePromoDeliverySlot(params: {
  table: 'promo_selection_channels' | 'promo_folder_participants';
  column: 'post_published' | 'repeat_post_published';
  rowId: string;
  claimKey: string;
  persistentSlotKey?: string;
  db: any;
  outcome: 'ok' | 'ambiguous_timeout' | 'failed';
  errorMsg?: string;
}): Promise<number> {
  const { table, column, rowId, claimKey, persistentSlotKey, db, outcome, errorMsg } = params;
  const finalStatus = outcome === 'failed' ? 0 : 1;

  try {
    if (outcome === 'ok' || outcome === 'ambiguous_timeout') {
      sentPromoPublishKeys.add(claimKey);
    }

    if (outcome === 'ok') {
      if (table === 'promo_selection_channels' || column === 'post_published') {
        db.run(`UPDATE ${table} SET ${column} = 1, reject_reason = NULL WHERE id = ?`, [rowId]);
        await pgQuery(`UPDATE ${table} SET ${column} = 1, reject_reason = NULL WHERE id = $1`, [rowId]).catch(() => {});
      } else {
        db.run(`UPDATE ${table} SET ${column} = 1 WHERE id = ?`, [rowId]);
        await pgQuery(`UPDATE ${table} SET ${column} = 1 WHERE id = $1`, [rowId]).catch(() => {});
      }
    } else if (outcome === 'ambiguous_timeout') {
      const warnReason = errorMsg ? `Таймаут сети (вероятно доставлено): ${errorMsg}` : null;
      db.run(`UPDATE ${table} SET ${column} = 1, reject_reason = ? WHERE id = ?`, [warnReason, rowId]);
      await pgQuery(`UPDATE ${table} SET ${column} = 1, reject_reason = $1 WHERE id = $2`, [warnReason, rowId]).catch(
        () => {}
      );
    } else {
      db.run(`UPDATE ${table} SET ${column} = 0, reject_reason = ? WHERE id = ?`, [errorMsg || 'Ошибка отправки', rowId]);
      await pgQuery(`UPDATE ${table} SET ${column} = 0, reject_reason = $1 WHERE id = $2`, [
        errorMsg || 'Ошибка отправки',
        rowId
      ]).catch(() => {});
    }

    if (persistentSlotKey) {
      await finalizePublishDedup(
        [persistentSlotKey],
        outcome === 'ok' ? 'sent' : outcome === 'ambiguous_timeout' ? 'ambiguous_timeout' : 'definite_failure'
      );
    }
  } finally {
    inProgressPromoPublishKeys.delete(claimKey);
  }

  return finalStatus;
}

export function canAttemptPromoRetry(retryKey: string, nowMs: number): boolean {
  const rec = promoRetryStateMap.get(retryKey);
  if (!rec) return true;
  if (rec.count >= PROMO_MAX_AUTO_RETRIES) return false;
  return nowMs - rec.lastAttemptMs >= PROMO_RETRY_COOLDOWN_MS;
}

export function recordPromoRetryFailure(retryKey: string, nowMs: number): number {
  const prev = promoRetryStateMap.get(retryKey);
  const nextCount = (prev?.count || 0) + 1;
  promoRetryStateMap.set(retryKey, { count: nextCount, lastAttemptMs: nowMs });
  return nextCount;
}

export function clearPromoRetry(retryKey: string): void {
  promoRetryStateMap.delete(retryKey);
}

export function isPromoSlotCompletedOrTerminal(publishedFlag: any, retryKey: string): boolean {
  if (Number(publishedFlag || 0) === 1) return true;
  const rec = promoRetryStateMap.get(retryKey);
  return Boolean(rec && rec.count >= PROMO_MAX_AUTO_RETRIES);
}

export function clearRetryKeysForPrefix(prefix: string): void {
  for (const key of promoRetryStateMap.keys()) {
    if (key.startsWith(prefix)) promoRetryStateMap.delete(key);
  }
}

export function sendDeduplicatedAlert(userTelegramId: number, alertKey: string, messageHtml: string): void {
  const now = Date.now();
  const lastSent = errorAlertCooldownMap.get(alertKey) || 0;
  if (now - lastSent < 3600 * 1000) return;
  errorAlertCooldownMap.set(alertKey, now);
  sendPrivateTelegramNotification(userTelegramId, messageHtml, undefined, {
    category: 'folders',
    title: 'Уведомление о папке или подборке',
    dedupKey: `promo_alert:${alertKey}`
  })
    .then((ok) => {
      if (!ok) {
        // Exception: allow immediate retry on error
        errorAlertCooldownMap.delete(alertKey);
      }
    })
    .catch(() => {
      errorAlertCooldownMap.delete(alertKey);
    });
}
