import { PgCloudDatabase, getPgDB, getSyncPgDB } from '../pg/cache/pgMemAdapter';
import { flushPendingPgWrites } from '../pg/cache/pgWriteQueue';
import { addTransactionWithBalanceUpdate } from './transactionsTable';
import { fixErroneousDefaultCosmosUsers, processTariffsCronLifecycle } from '../tariffs/tariffLifecycle';

export type Database = PgCloudDatabase;

let tariffTimerInitialized = false;

function schedulePeriodicTariffChecks() {
  if (tariffTimerInitialized) return;
  tariffTimerInitialized = true;

  setInterval(() => {
    try {
      const db = getSyncPgDB();
      if (db) {
        checkAndApplyMonthlyTariffs(db);
      }
    } catch (err) {
      console.error('[Tariff Timer] Periodic check failed:', err);
    }
  }, 60 * 1000);
}

export function syncMismatchedUserBalancesFromTransactions(db: PgCloudDatabase): number {
  let fixed = 0;
  try {
    const uStmt = db.prepare(`
      SELECT id, telegram_id, email, created_at,
             balance, balance_free, balance_start, balance_ref, balance_tarif, balance_admin, balance_pay, balance_cost
      FROM users
    `);
    const users: any[] = [];
    while (uStmt.step()) {
      users.push(uStmt.getAsObject());
    }
    uStmt.free();

    for (const u of users) {
      const uid = String(u.id || '').trim();
      if (!uid) continue;
      const txStmt = db.prepare(
        'SELECT type, amount, created_at FROM transactions WHERE user_id = ? ORDER BY created_at ASC'
      );
      txStmt.bind([uid]);
      const txs: any[] = [];
      while (txStmt.step()) {
        txs.push(txStmt.getAsObject());
      }
      txStmt.free();
      if (txs.length === 0) continue;

      const hasTg = Number(u.telegram_id || 0) > 0;
      const hasEm = Boolean(u.email && String(u.email).trim() !== '');
      const maxAllowedStart = hasTg && hasEm ? 600 : 300;
      let b_start = 0;
      let b_ref = 0;
      let b_tarif = 0;
      let b_pay = 0;
      let b_admin = 0;
      let costSum = 0;
      let lastTime: string | null = u.created_at || null;

      for (const t of txs) {
        const amt = Number(t.amount) || 0;
        const tType = String(t.type || '').toLowerCase();
        if (t.created_at && (!lastTime || new Date(t.created_at) > new Date(lastTime))) {
          lastTime = t.created_at;
        }
        if (tType === 'start' || tType === 'start_tma' || tType === 'start_email') {
          b_start = Math.min(maxAllowedStart, Math.max(0, b_start + amt));
        } else if (tType === 'ref' || tType === 'referral_bonus') {
          b_ref = Math.max(0, b_ref + amt);
        } else if (tType === 'tarif') {
          b_tarif = Math.max(0, amt);
        } else if (tType === 'pay') {
          b_pay = Math.max(0, b_pay + amt);
        } else if (tType === 'admin') {
          b_admin = b_admin + amt;
        } else if (tType === 'cost') {
          const c = Math.abs(amt);
          costSum += c;
          let rem = c;
          const dTarif = Math.min(b_tarif, rem); b_tarif -= dTarif; rem -= dTarif;
          const dStart = Math.min(b_start, rem); b_start -= dStart; rem -= dStart;
          const dRef = Math.min(b_ref, rem); b_ref -= dRef; rem -= dRef;
          if (rem > 0 && b_admin > 0) {
            const dAdm = Math.min(b_admin, rem); b_admin -= dAdm; rem -= dAdm;
          }
          if (rem > 0) {
            b_pay = Math.max(0, b_pay - rem);
          }
        }
      }

      const b_free = Math.max(0, b_start + b_ref + b_tarif + b_admin);
      const b_total = Math.max(0, b_pay + b_free);

      const differs =
        Number(u.balance_start ?? -1) !== b_start ||
        Number(u.balance_ref ?? -1) !== b_ref ||
        Number(u.balance_tarif ?? -1) !== b_tarif ||
        Number(u.balance_admin ?? -1) !== b_admin ||
        Number(u.balance_pay ?? -1) !== b_pay ||
        Number(u.balance_cost ?? -1) !== costSum ||
        Number(u.balance_free ?? -1) !== b_free ||
        Number(u.balance ?? -1) !== b_total;

      if (differs) {
        db.run(
          `UPDATE users
           SET balance_start = ?, balance_ref = ?, balance_tarif = ?, balance_admin = ?,
               balance_pay = ?, balance_cost = ?, balance_free = ?, balance = ?, balance_time = ?
           WHERE id = ?`,
          [b_start, b_ref, b_tarif, b_admin, b_pay, costSum, b_free, b_total, lastTime, uid]
        );
        fixed++;
      }
    }
    if (fixed > 0) {
      saveDatabaseToDisk();
    }
  } catch (e) {
    console.warn('[Balance Sync] Startup balance check warning:', e);
  }
  return fixed;
}

export function checkAndApplyMonthlyTariffs(db: PgCloudDatabase) {
  try {
    const now = new Date();
    const nowIso = now.toISOString();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();

    const recentTxStmt = db.prepare(
      "SELECT user_id FROM transactions WHERE type = 'tarif' AND created_at >= ?"
    );
    recentTxStmt.bind([thirtyDaysAgo]);
    const recentlyCreditedUsers = new Set<string>();
    while (recentTxStmt.step()) {
      const r = recentTxStmt.getAsObject() as any;
      if (r.user_id) recentlyCreditedUsers.add(String(r.user_id));
    }
    recentTxStmt.free();

    const stmt = db.prepare(`
      SELECT u.id, u.tariff, u.balance_time, u.tariff_accrued_at, u.created_at
      FROM users u
      WHERE (u.tariff IS NULL OR u.tariff = '' OR u.tariff = 'Старт')
        AND COALESCE(u.tariff_accrued_at, u.balance_time, u.tariff_assigned_at, u.created_at) IS NOT NULL
        AND COALESCE(u.tariff_accrued_at, u.balance_time, u.tariff_assigned_at, u.created_at) < ?
    `);
    stmt.bind([thirtyDaysAgo]);
    const eligibleStartUsers: Array<{ id: string }> = [];
    while (stmt.step()) {
      const row = stmt.getAsObject() as any;
      const uid = String(row.id);
      if (!recentlyCreditedUsers.has(uid)) {
        eligibleStartUsers.push({ id: uid });
      }
    }
    stmt.free();

    for (const u of eligibleStartUsers) {
      addTransactionWithBalanceUpdate(db as any, {
        userId: u.id,
        type: 'tarif',
        balanceType: 'tarif',
        amount: 300,
        description: 'Ежемесячное начисление по тарифу «Старт»: +300 ИИрок',
        createdAt: nowIso
      });
      db.run('UPDATE users SET tariff_accrued_at = ? WHERE id = ?', [nowIso, u.id]);
    }
    if (eligibleStartUsers.length > 0) {
      console.log(`[Tariff Cron] Applied monthly Start 300 Iirky accruals for ${eligibleStartUsers.length} users.`);
      saveDatabaseToDisk();
    }
  } catch (e) {
    console.error('[Tariff Cron] Error processing monthly tariffs:', e);
  }
}

export const getSyncDatabase = getSyncPgDB;

let lifecycleInitialized = false;

export async function getDatabase(): Promise<PgCloudDatabase> {
  const db = await getPgDB();
  if (!lifecycleInitialized) {
    lifecycleInitialized = true;
    try {
      fixErroneousDefaultCosmosUsers(db as any);
      syncMismatchedUserBalancesFromTransactions(db);
      await processTariffsCronLifecycle(db as any);
      checkAndApplyMonthlyTariffs(db);
    } catch (e) {
      console.warn('[PostgreSQL DB] Lifecycle check warning:', e);
    }
    schedulePeriodicTariffChecks();
  }
  return db;
}

export const getPgDBWithLifecycle = getDatabase;

export function saveDatabaseToDisk(): void {
  void flushPendingPgWrites();
}

export const savePgDB = saveDatabaseToDisk;
