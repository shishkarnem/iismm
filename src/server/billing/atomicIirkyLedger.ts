import crypto from 'crypto';
import { AsyncLocalStorage } from 'async_hooks';
import { pgQuery } from '../db/postgres';
import { ensureQueueAndBillingSchema } from '../scheduler/queueSchema';
import {
  SyncedUserBalanceSnapshot,
  syncLocalBalanceSnapshot,
  syncLocalTransactionAndNotify
} from './billingSyncHelper';

const userBillingQueues = new Map<string, Promise<void>>();
const billingLockStorage = new AsyncLocalStorage<Set<string>>();

/**
 * Serializes balance settlement, live balance snapshot reading, and Telegram
 * report notifications per userId so concurrent scenario runs report strictly
 * sequential balances instead of interleaved or identical snapshots.
 * Re-entrant for the same async context so nested ledger calls never deadlock.
 */
export async function withUserBillingLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const cleanUid = String(userId || '').trim() || 'anonymous';
  const heldLocks = billingLockStorage.getStore();
  if (heldLocks?.has(cleanUid)) {
    return fn();
  }

  const prevChain = userBillingQueues.get(cleanUid) || Promise.resolve();
  let releaseNext!: () => void;
  const nextGate = new Promise<void>((resolve) => {
    releaseNext = resolve;
  });
  const chained = prevChain.then(() => nextGate, () => nextGate);
  userBillingQueues.set(cleanUid, chained);

  try {
    await prevChain.catch(() => null);
    const nextHeld = new Set(heldLocks || []);
    nextHeld.add(cleanUid);
    return await billingLockStorage.run(nextHeld, fn);
  } finally {
    releaseNext();
    if (userBillingQueues.get(cleanUid) === chained) {
      userBillingQueues.delete(cleanUid);
    }
  }
}

export function formatScenarioBalanceLine(
  info?:
    | number
    | {
        balance?: number;
        availableBalance?: number;
        settledBalance?: number;
        activeHeldAmount?: number;
      }
): string {
  if (info === undefined || info === null) {
    return 'Остаток баланса: без изменений Иирок';
  }
  if (typeof info === 'number') {
    if (!Number.isFinite(info)) return 'Остаток баланса: без изменений Иирок';
    return `Остаток баланса: ${Math.max(0, Math.round(info))} Иирок`;
  }
  const available =
    info.availableBalance !== undefined
      ? info.availableBalance
      : info.balance;
  if (available === undefined || available === null || !Number.isFinite(Number(available))) {
    return 'Остаток баланса: без изменений Иирок';
  }
  const availNum = Math.max(0, Math.round(Number(available)));
  const activeHeld = Math.max(0, Math.round(Number(info.activeHeldAmount || 0)));
  const settledNum =
    info.settledBalance !== undefined && Number.isFinite(Number(info.settledBalance))
      ? Math.max(0, Math.round(Number(info.settledBalance)))
      : availNum + activeHeld;

  if (activeHeld > 0) {
    return `Остаток баланса: ${settledNum} Иирок (ещё ${activeHeld} в резерве параллельных запусков, доступно: ${availNum} Иирок)`;
  }
  return `Остаток баланса: ${availNum} Иирок`;
}

export interface ReserveHoldParams {
  idempotencyKey: string;
  userId: string;
  entityType?: string;
  entityId?: string;
  amount: number;
  description: string;
}

export interface ReserveHoldResult {
  ok: boolean;
  holdId?: string;
  heldAmount: number;
  wasDuplicate?: boolean;
  insufficientBalance?: boolean;
  userNotFound?: boolean;
  availableBalance?: number;
  balances?: SyncedUserBalanceSnapshot;
  error?: string;
}

export interface SettleHoldResult {
  ok: boolean;
  txId?: string;
  chargedAmount: number;
  refundedAmount: number;
  balances?: SyncedUserBalanceSnapshot;
  error?: string;
}

function toSnapshot(row: any, userId: string, activeHeldOverride?: number): SyncedUserBalanceSnapshot {
  const balance = Number(row?.new_balance ?? row?.balance ?? 0);
  const activeHeldAmount = Math.max(
    0,
    Number(
      activeHeldOverride !== undefined
        ? activeHeldOverride
        : (row?.active_held_amount ?? 0)
    )
  );
  return {
    userId,
    balance,
    activeHeldAmount,
    settledBalance: balance + activeHeldAmount,
    balance_free: Number(row?.new_balance_free ?? row?.balance_free ?? 0),
    balance_pay: Number(row?.new_balance_pay ?? row?.balance_pay ?? 0),
    balance_start: Number(row?.new_balance_start ?? row?.balance_start ?? 0),
    balance_ref: Number(row?.new_balance_ref ?? row?.balance_ref ?? 0),
    balance_tarif: Number(row?.new_balance_tarif ?? row?.balance_tarif ?? 0),
    balance_admin: Number(row?.new_balance_admin ?? row?.balance_admin ?? 0),
    balance_cost: Number(row?.new_balance_cost ?? row?.balance_cost ?? 0),
    balance_time: row?.new_balance_time || row?.balance_time || null
  };
}

export async function getLiveUserBalancePg(userId: string): Promise<{
  found: boolean;
  balance: number;
  snapshot?: SyncedUserBalanceSnapshot;
}> {
  const cleanUid = String(userId || '').trim();
  if (!cleanUid) return { found: false, balance: 0 };

  const res = await pgQuery<any>(
    `SELECT
       id,
       GREATEST(0, COALESCE(balance_tarif, 0)) AS balance_tarif,
       GREATEST(0, COALESCE(balance_start, 0)) AS balance_start,
       GREATEST(0, COALESCE(balance_ref, 0))   AS balance_ref,
       GREATEST(0, COALESCE(balance_admin, 0)) AS balance_admin,
       GREATEST(0, COALESCE(balance_pay, 0))   AS balance_pay,
       COALESCE(balance_cost, 0)               AS balance_cost,
       balance_time,
       COALESCE((SELECT SUM(held_amount) FROM balance_holds WHERE user_id = users.id AND status = 'held'), 0)::INT8 AS active_held_amount
     FROM users WHERE id = $1 LIMIT 1`,
    [cleanUid],
    { safeMode: false, retries: 2 }
  );

  const row = res.rows?.[0];
  if (!row) return { found: false, balance: 0 };

  const balance_free =
    Number(row.balance_tarif || 0) +
    Number(row.balance_start || 0) +
    Number(row.balance_ref || 0) +
    Number(row.balance_admin || 0);
  const balance = balance_free + Number(row.balance_pay || 0);
  const activeHeldAmount = Math.max(0, Number(row.active_held_amount || 0));

  return {
    found: true,
    balance,
    snapshot: {
      userId: cleanUid,
      balance,
      activeHeldAmount,
      settledBalance: balance + activeHeldAmount,
      balance_free,
      balance_pay: Number(row.balance_pay || 0),
      balance_start: Number(row.balance_start || 0),
      balance_ref: Number(row.balance_ref || 0),
      balance_tarif: Number(row.balance_tarif || 0),
      balance_admin: Number(row.balance_admin || 0),
      balance_cost: Number(row.balance_cost || 0),
      balance_time: row.balance_time || null
    }
  };
}

/**
 * Atomically verifies user balance and reserves estimated Iirky in Cloud PostgreSQL.
 * Priority: balance_tarif -> balance_start -> balance_ref -> balance_admin -> balance_pay.
 */
export async function reserveIirkyHold(params: ReserveHoldParams): Promise<ReserveHoldResult> {
  await ensureQueueAndBillingSchema();

  const cleanUid = String(params.userId || '').trim();
  const idempotencyKey = String(params.idempotencyKey || '').trim();
  const requestedAmount = Math.max(0, Math.round(Number(params.amount) || 0));

  if (!cleanUid || !idempotencyKey) {
    return { ok: false, heldAmount: 0, error: 'Missing userId or idempotencyKey' };
  }

  if (requestedAmount === 0) {
    const live = await getLiveUserBalancePg(cleanUid);
    return {
      ok: true,
      holdId: `hold_zero_${crypto.randomBytes(6).toString('hex')}`,
      heldAmount: 0,
      availableBalance: live.balance,
      balances: live.snapshot
    };
  }

  const nowIso = new Date().toISOString();
  const newHoldId = `hold_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const sql = `
    WITH existing_hold AS (
      SELECT hold_id, status, held_amount
      FROM balance_holds
      WHERE idempotency_key = $1
      LIMIT 1
    ),
    u_calc AS (
      SELECT
        u.id,
        GREATEST(0, COALESCE(u.balance_tarif, 0))::INT8 AS b_tarif,
        GREATEST(0, COALESCE(u.balance_start, 0))::INT8 AS b_start,
        GREATEST(0, COALESCE(u.balance_ref, 0))::INT8   AS b_ref,
        GREATEST(0, COALESCE(u.balance_admin, 0))::INT8 AS b_admin,
        GREATEST(0, COALESCE(u.balance_pay, 0))::INT8   AS b_pay
      FROM users u
      WHERE u.id = $2
        AND NOT EXISTS (SELECT 1 FROM existing_hold)
      FOR UPDATE
    ),
    u_deduct AS (
      SELECT
        id,
        b_tarif, b_start, b_ref, b_admin, b_pay,
        LEAST(b_tarif, $3::INT8)::INT8 AS d_tarif,
        LEAST(b_start, GREATEST(0, $3::INT8 - b_tarif))::INT8 AS d_start,
        LEAST(b_ref,   GREATEST(0, $3::INT8 - b_tarif - b_start))::INT8 AS d_ref,
        LEAST(b_admin, GREATEST(0, $3::INT8 - b_tarif - b_start - b_ref))::INT8 AS d_admin,
        LEAST(b_pay,   GREATEST(0, $3::INT8 - b_tarif - b_start - b_ref - b_admin))::INT8 AS d_pay
      FROM u_calc
      WHERE (b_tarif + b_start + b_ref + b_admin + b_pay) >= $3::INT8
    ),
    upd_user AS (
      UPDATE users u
      SET
        balance_tarif = ud.b_tarif - ud.d_tarif,
        balance_start = ud.b_start - ud.d_start,
        balance_ref   = ud.b_ref   - ud.d_ref,
        balance_admin = ud.b_admin - ud.d_admin,
        balance_pay   = ud.b_pay   - ud.d_pay,
        balance_free  = (ud.b_tarif - ud.d_tarif) + (ud.b_start - ud.d_start) + (ud.b_ref - ud.d_ref) + (ud.b_admin - ud.d_admin),
        balance       = (ud.b_tarif - ud.d_tarif) + (ud.b_start - ud.d_start) + (ud.b_ref - ud.d_ref) + (ud.b_admin - ud.d_admin) + (ud.b_pay - ud.d_pay),
        updated_at    = $4
      FROM u_deduct ud
      WHERE u.id = ud.id
      RETURNING
        u.balance, u.balance_free, u.balance_pay, u.balance_start, u.balance_ref, u.balance_tarif, u.balance_admin, u.balance_cost, u.balance_time,
        ud.d_tarif, ud.d_start, ud.d_ref, ud.d_admin, ud.d_pay
    ),
    ins_hold AS (
      INSERT INTO balance_holds (
        hold_id, idempotency_key, user_id, entity_type, entity_id,
        held_amount, actual_amount, held_tarif, held_start, held_ref, held_admin, held_pay,
        status, description, created_at
      )
      SELECT
        $5, $1, $2, $6, $7,
        $3::INT8, 0, uu.d_tarif, uu.d_start, uu.d_ref, uu.d_admin, uu.d_pay,
        'held', $8, $4
      FROM upd_user uu
      ON CONFLICT (idempotency_key) DO NOTHING
      RETURNING hold_id, status, held_amount
    )
    SELECT
      COALESCE((SELECT hold_id FROM ins_hold), (SELECT hold_id FROM existing_hold)) AS hold_id,
      COALESCE((SELECT status FROM ins_hold), (SELECT status FROM existing_hold)) AS hold_status,
      COALESCE((SELECT held_amount FROM ins_hold), (SELECT held_amount FROM existing_hold)) AS held_amount,
      EXISTS (SELECT 1 FROM existing_hold) AS was_duplicate,
      (SELECT balance FROM upd_user) AS new_balance,
      (SELECT balance_free FROM upd_user) AS new_balance_free,
      (SELECT balance_pay FROM upd_user) AS new_balance_pay,
      (SELECT balance_start FROM upd_user) AS new_balance_start,
      (SELECT balance_ref FROM upd_user) AS new_balance_ref,
      (SELECT balance_tarif FROM upd_user) AS new_balance_tarif,
      (SELECT balance_admin FROM upd_user) AS new_balance_admin,
      (SELECT balance_cost FROM upd_user) AS new_balance_cost,
      (SELECT balance_time FROM upd_user) AS new_balance_time,
      COALESCE((SELECT SUM(held_amount) FROM balance_holds WHERE user_id = $2 AND status = 'held'), 0)::INT8 AS prev_held_amount
  `;

  const res = await pgQuery<any>(
    sql,
    [
      idempotencyKey,
      cleanUid,
      requestedAmount,
      nowIso,
      newHoldId,
      String(params.entityType || 'scenario'),
      String(params.entityId || ''),
      String(params.description || 'Резервирование ИИрок')
    ],
    { safeMode: false, retries: 2 }
  );

  const row = res.rows?.[0];
  if (!row?.hold_id) {
    const live = await getLiveUserBalancePg(cleanUid);
    if (!live.found) {
      return { ok: false, heldAmount: 0, userNotFound: true, availableBalance: 0, error: 'Пользователь не найден' };
    }
    return {
      ok: false,
      heldAmount: 0,
      insufficientBalance: true,
      availableBalance: live.balance,
      balances: live.snapshot
    };
  }

  const wasDuplicate = Boolean(row.was_duplicate);
  let snapshot: SyncedUserBalanceSnapshot | undefined;
  if (!wasDuplicate && row.new_balance !== null && row.new_balance !== undefined) {
    const totalActiveHeld = Math.max(0, Number(row.prev_held_amount || 0)) + Number(row.held_amount || requestedAmount);
    snapshot = toSnapshot(row, cleanUid, totalActiveHeld);
    await syncLocalBalanceSnapshot(snapshot);
  } else {
    const live = await getLiveUserBalancePg(cleanUid);
    snapshot = live.snapshot;
    if (snapshot) await syncLocalBalanceSnapshot(snapshot);
  }

  return {
    ok: true,
    holdId: String(row.hold_id),
    heldAmount: Number(row.held_amount || requestedAmount),
    wasDuplicate,
    availableBalance: snapshot?.balance ?? 0,
    balances: snapshot
  };
}

/**
 * Atomically settles an active hold for the actual step cost:
 * refunds any unused hold in reverse priority (pay -> admin -> ref -> start -> tarif),
 * records the idempotent cost transaction in PostgreSQL, updates balance_cost,
 * and syncs local cache.
 */
export async function settleIirkyHold(params: {
  holdId?: string;
  idempotencyKey: string;
  userId: string;
  actualCost: number;
  description: string;
  comment?: string;
  notify?: boolean;
  telegramNotify?: boolean;
}): Promise<SettleHoldResult> {
  await ensureQueueAndBillingSchema();

  const cleanUid = String(params.userId || '').trim();
  const actualCost = Math.max(0, Math.round(Number(params.actualCost) || 0));
  const nowIso = new Date().toISOString();

  if (!cleanUid) {
    return { ok: false, chargedAmount: 0, refundedAmount: 0, error: 'Missing userId' };
  }

  const holdLookup = params.holdId && !String(params.holdId).startsWith('hold_zero_')
    ? String(params.holdId)
    : '';

  // If no prior real hold exists (e.g. estimatedMaxCost was 0), do atomic direct charge if actualCost > 0
  if (!holdLookup) {
    if (actualCost === 0) {
      const live = await getLiveUserBalancePg(cleanUid);
      return { ok: true, chargedAmount: 0, refundedAmount: 0, balances: live.snapshot };
    }
    return chargeDirectAtomicIirky({
      idempotencyKey: params.idempotencyKey,
      userId: cleanUid,
      cost: actualCost,
      description: params.description,
      comment: params.comment,
      notify: params.notify,
      telegramNotify: params.telegramNotify
    });
  }

  const txId = `tx_scen_${holdLookup}`;

  const sql = `
    WITH target_hold AS (
      SELECT *
      FROM balance_holds
      WHERE hold_id = $1 AND status = 'held'
      FOR UPDATE
    ),
    calc AS (
      SELECT
        th.*,
        GREATEST(0, th.held_amount - $2::INT8)::INT8 AS refund_total,
        GREATEST(0, $2::INT8 - th.held_amount)::INT8 AS extra_needed
      FROM target_hold th
    ),
    refund_split AS (
      SELECT
        c.*,
        LEAST(c.held_pay,   c.refund_total)::INT8 AS r_pay,
        LEAST(c.held_admin, GREATEST(0, c.refund_total - c.held_pay))::INT8 AS r_admin,
        LEAST(c.held_ref,   GREATEST(0, c.refund_total - c.held_pay - c.held_admin))::INT8 AS r_ref,
        LEAST(c.held_start, GREATEST(0, c.refund_total - c.held_pay - c.held_admin - c.held_ref))::INT8 AS r_start,
        LEAST(c.held_tarif, GREATEST(0, c.refund_total - c.held_pay - c.held_admin - c.held_ref - c.held_start))::INT8 AS r_tarif
      FROM calc c
    ),
    u_after_refund AS (
      SELECT
        u.id,
        rs.hold_id,
        rs.held_amount,
        rs.refund_total,
        rs.extra_needed,
        (GREATEST(0, COALESCE(u.balance_tarif, 0)) + rs.r_tarif)::INT8 AS b_tarif,
        (GREATEST(0, COALESCE(u.balance_start, 0)) + rs.r_start)::INT8 AS b_start,
        (GREATEST(0, COALESCE(u.balance_ref, 0))   + rs.r_ref)::INT8   AS b_ref,
        (GREATEST(0, COALESCE(u.balance_admin, 0)) + rs.r_admin)::INT8 AS b_admin,
        (GREATEST(0, COALESCE(u.balance_pay, 0))   + rs.r_pay)::INT8   AS b_pay,
        COALESCE(u.balance_cost, 0)::INT8 AS prev_cost
      FROM users u
      JOIN refund_split rs ON rs.user_id = u.id
      FOR UPDATE OF u
    ),
    u_extra AS (
      SELECT
        uar.*,
        LEAST(uar.b_tarif, uar.extra_needed)::INT8 AS e_tarif,
        LEAST(uar.b_start, GREATEST(0, uar.extra_needed - uar.b_tarif))::INT8 AS e_start,
        LEAST(uar.b_ref,   GREATEST(0, uar.extra_needed - uar.b_tarif - uar.b_start))::INT8 AS e_ref,
        LEAST(uar.b_admin, GREATEST(0, uar.extra_needed - uar.b_tarif - uar.b_start - uar.b_ref))::INT8 AS e_admin,
        LEAST(uar.b_pay,   GREATEST(0, uar.extra_needed - uar.b_tarif - uar.b_start - uar.b_ref - uar.b_admin))::INT8 AS e_pay
      FROM u_after_refund uar
    ),
    final_calc AS (
      SELECT
        ue.*,
        (ue.e_tarif + ue.e_start + ue.e_ref + ue.e_admin + ue.e_pay)::INT8 AS extra_charged,
        GREATEST(0, (ue.held_amount - ue.refund_total) + (ue.e_tarif + ue.e_start + ue.e_ref + ue.e_admin + ue.e_pay))::INT8 AS charged_total
      FROM u_extra ue
    ),
    upd_user AS (
      UPDATE users u
      SET
        balance_tarif = fc.b_tarif - fc.e_tarif,
        balance_start = fc.b_start - fc.e_start,
        balance_ref   = fc.b_ref   - fc.e_ref,
        balance_admin = fc.b_admin - fc.e_admin,
        balance_pay   = fc.b_pay   - fc.e_pay,
        balance_free  = (fc.b_tarif - fc.e_tarif) + (fc.b_start - fc.e_start) + (fc.b_ref - fc.e_ref) + (fc.b_admin - fc.e_admin),
        balance       = (fc.b_tarif - fc.e_tarif) + (fc.b_start - fc.e_start) + (fc.b_ref - fc.e_ref) + (fc.b_admin - fc.e_admin) + (fc.b_pay - fc.e_pay),
        balance_cost  = fc.prev_cost + fc.charged_total,
        balance_time  = $3,
        updated_at    = $3
      FROM final_calc fc
      WHERE u.id = fc.id
      RETURNING
        u.balance, u.balance_free, u.balance_pay, u.balance_start, u.balance_ref, u.balance_tarif, u.balance_admin, u.balance_cost, u.balance_time,
        fc.charged_total, fc.refund_total
    ),
    upd_hold AS (
      UPDATE balance_holds bh
      SET
        status = 'settled',
        actual_amount = COALESCE((SELECT charged_total FROM upd_user), $2::INT8),
        tx_id = CASE WHEN COALESCE((SELECT charged_total FROM upd_user), 0) > 0 THEN $4 ELSE '' END,
        settled_at = $3
      FROM final_calc fc
      WHERE bh.hold_id = fc.hold_id
      RETURNING bh.hold_id, bh.actual_amount
    ),
    ins_tx AS (
      INSERT INTO transactions (
        id, user_id, type, balance_type, amount, description, comment, status, created_at
      )
      SELECT
        $4, $5, 'cost', 'iirky', -uu.charged_total, $6, $7, 'completed', $3
      FROM upd_user uu
      WHERE uu.charged_total > 0
      ON CONFLICT (id) DO NOTHING
      RETURNING id
    )
    SELECT
      (SELECT hold_id FROM upd_hold) AS hold_id,
      (SELECT id FROM ins_tx) AS tx_id,
      (SELECT charged_total FROM upd_user) AS charged_total,
      (SELECT refund_total FROM upd_user) AS refund_total,
      (SELECT balance FROM upd_user) AS new_balance,
      (SELECT balance_free FROM upd_user) AS new_balance_free,
      (SELECT balance_pay FROM upd_user) AS new_balance_pay,
      (SELECT balance_start FROM upd_user) AS new_balance_start,
      (SELECT balance_ref FROM upd_user) AS new_balance_ref,
      (SELECT balance_tarif FROM upd_user) AS new_balance_tarif,
      (SELECT balance_admin FROM upd_user) AS new_balance_admin,
      (SELECT balance_cost FROM upd_user) AS new_balance_cost,
      (SELECT balance_time FROM upd_user) AS new_balance_time,
      COALESCE((SELECT SUM(held_amount) FROM balance_holds WHERE user_id = $5 AND status = 'held' AND hold_id <> $1), 0)::INT8 AS active_held_amount
  `;

  const res = await pgQuery<any>(
    sql,
    [
      holdLookup,
      actualCost,
      nowIso,
      txId,
      cleanUid,
      String(params.description || 'Запуск сценария'),
      String(params.comment || '')
    ],
    { safeMode: false, retries: 2 }
  );

  const row = res.rows?.[0];
  if (!row?.hold_id) {
    // Already settled or released previously; return live balance safely
    const live = await getLiveUserBalancePg(cleanUid);
    if (live.snapshot) await syncLocalBalanceSnapshot(live.snapshot);
    return {
      ok: true,
      chargedAmount: 0,
      refundedAmount: 0,
      balances: live.snapshot
    };
  }

  const chargedAmount = Number(row.charged_total || 0);
  const refundedAmount = Number(row.refund_total || 0);
  const snapshot = toSnapshot(row, cleanUid);
  await syncLocalBalanceSnapshot(snapshot);

  if (chargedAmount > 0) {
    await syncLocalTransactionAndNotify({
      txId: row.tx_id || txId,
      userId: cleanUid,
      amount: chargedAmount,
      description: String(params.description || 'Запуск сценария'),
      comment: params.comment,
      createdAt: nowIso,
      notify: params.notify,
      telegramNotify: params.telegramNotify ?? (params.notify !== false),
      newBalance: snapshot.settledBalance ?? snapshot.balance
    });
  }

  return {
    ok: true,
    txId: row.tx_id || (chargedAmount > 0 ? txId : undefined),
    chargedAmount,
    refundedAmount,
    balances: snapshot
  };
}

/**
 * Releases an active hold completely on aborted/failed runs before charge.
 */
export async function releaseIirkyHold(holdId?: string, userId?: string): Promise<SyncedUserBalanceSnapshot | undefined> {
  if (!holdId || String(holdId).startsWith('hold_zero_')) {
    if (userId) {
      const live = await getLiveUserBalancePg(userId);
      return live.snapshot;
    }
    return undefined;
  }

  await ensureQueueAndBillingSchema();
  const nowIso = new Date().toISOString();

  const sql = `
    WITH released AS (
      UPDATE balance_holds
      SET status = 'released', settled_at = $2
      WHERE hold_id = $1 AND status = 'held'
      RETURNING user_id, held_tarif, held_start, held_ref, held_admin, held_pay
    ),
    upd_user AS (
      UPDATE users u
      SET
        balance_tarif = GREATEST(0, COALESCE(u.balance_tarif, 0)) + r.held_tarif,
        balance_start = GREATEST(0, COALESCE(u.balance_start, 0)) + r.held_start,
        balance_ref   = GREATEST(0, COALESCE(u.balance_ref, 0))   + r.held_ref,
        balance_admin = GREATEST(0, COALESCE(u.balance_admin, 0)) + r.held_admin,
        balance_pay   = GREATEST(0, COALESCE(u.balance_pay, 0))   + r.held_pay,
        balance_free  = (GREATEST(0, COALESCE(u.balance_tarif, 0)) + r.held_tarif)
                      + (GREATEST(0, COALESCE(u.balance_start, 0)) + r.held_start)
                      + (GREATEST(0, COALESCE(u.balance_ref, 0))   + r.held_ref)
                      + (GREATEST(0, COALESCE(u.balance_admin, 0)) + r.held_admin),
        balance       = (GREATEST(0, COALESCE(u.balance_tarif, 0)) + r.held_tarif)
                      + (GREATEST(0, COALESCE(u.balance_start, 0)) + r.held_start)
                      + (GREATEST(0, COALESCE(u.balance_ref, 0))   + r.held_ref)
                      + (GREATEST(0, COALESCE(u.balance_admin, 0)) + r.held_admin)
                      + (GREATEST(0, COALESCE(u.balance_pay, 0))   + r.held_pay),
        updated_at    = $2
      FROM released r
      WHERE u.id = r.user_id
      RETURNING
        u.id, u.balance, u.balance_free, u.balance_pay, u.balance_start, u.balance_ref, u.balance_tarif, u.balance_admin, u.balance_cost, u.balance_time
    )
    SELECT
      id,
      balance AS new_balance,
      balance_free AS new_balance_free,
      balance_pay AS new_balance_pay,
      balance_start AS new_balance_start,
      balance_ref AS new_balance_ref,
      balance_tarif AS new_balance_tarif,
      balance_admin AS new_balance_admin,
      balance_cost AS new_balance_cost,
      balance_time AS new_balance_time,
      COALESCE((SELECT SUM(held_amount) FROM balance_holds WHERE user_id = upd_user.id AND status = 'held' AND hold_id <> $1), 0)::INT8 AS active_held_amount
    FROM upd_user
  `;

  const res = await pgQuery<any>(sql, [String(holdId), nowIso], { safeMode: false, retries: 2 });
  const row = res.rows?.[0];
  if (row?.id) {
    const snap = toSnapshot(row, String(row.id));
    await syncLocalBalanceSnapshot(snap);
    return snap;
  }

  if (userId) {
    const live = await getLiveUserBalancePg(userId);
    if (live.snapshot) await syncLocalBalanceSnapshot(live.snapshot);
    return live.snapshot;
  }
  return undefined;
}

/**
 * Atomic idempotent direct charge when no hold was pre-reserved (e.g. dynamic cost > 0 on zero-estimate scenario).
 */
export async function chargeDirectAtomicIirky(params: {
  idempotencyKey: string;
  userId: string;
  cost: number;
  description: string;
  comment?: string;
  notify?: boolean;
  telegramNotify?: boolean;
}): Promise<SettleHoldResult> {
  await ensureQueueAndBillingSchema();
  const cleanUid = String(params.userId || '').trim();
  const cost = Math.max(0, Math.round(Number(params.cost) || 0));
  const nowIso = new Date().toISOString();
  const txId = `tx_scen_${crypto.createHash('sha1').update(params.idempotencyKey).digest('hex').slice(0, 16)}`;

  if (!cleanUid || cost === 0) {
    const live = await getLiveUserBalancePg(cleanUid);
    return { ok: true, chargedAmount: 0, refundedAmount: 0, balances: live.snapshot };
  }

  const sql = `
    WITH existing_tx AS (
      SELECT id FROM transactions WHERE id = $1 LIMIT 1
    ),
    u_calc AS (
      SELECT
        u.id,
        GREATEST(0, COALESCE(u.balance_tarif, 0))::INT8 AS b_tarif,
        GREATEST(0, COALESCE(u.balance_start, 0))::INT8 AS b_start,
        GREATEST(0, COALESCE(u.balance_ref, 0))::INT8   AS b_ref,
        GREATEST(0, COALESCE(u.balance_admin, 0))::INT8 AS b_admin,
        GREATEST(0, COALESCE(u.balance_pay, 0))::INT8   AS b_pay,
        COALESCE(u.balance_cost, 0)::INT8 AS prev_cost
      FROM users u
      WHERE u.id = $2
        AND NOT EXISTS (SELECT 1 FROM existing_tx)
      FOR UPDATE
    ),
    u_deduct AS (
      SELECT
        id, b_tarif, b_start, b_ref, b_admin, b_pay, prev_cost,
        LEAST(b_tarif, $3::INT8)::INT8 AS d_tarif,
        LEAST(b_start, GREATEST(0, $3::INT8 - b_tarif))::INT8 AS d_start,
        LEAST(b_ref,   GREATEST(0, $3::INT8 - b_tarif - b_start))::INT8 AS d_ref,
        LEAST(b_admin, GREATEST(0, $3::INT8 - b_tarif - b_start - b_ref))::INT8 AS d_admin,
        LEAST(b_pay,   GREATEST(0, $3::INT8 - b_tarif - b_start - b_ref - b_admin))::INT8 AS d_pay
      FROM u_calc
    ),
    upd_user AS (
      UPDATE users u
      SET
        balance_tarif = ud.b_tarif - ud.d_tarif,
        balance_start = ud.b_start - ud.d_start,
        balance_ref   = ud.b_ref   - ud.d_ref,
        balance_admin = ud.b_admin - ud.d_admin,
        balance_pay   = ud.b_pay   - ud.d_pay,
        balance_free  = (ud.b_tarif - ud.d_tarif) + (ud.b_start - ud.d_start) + (ud.b_ref - ud.d_ref) + (ud.b_admin - ud.d_admin),
        balance       = (ud.b_tarif - ud.d_tarif) + (ud.b_start - ud.d_start) + (ud.b_ref - ud.d_ref) + (ud.b_admin - ud.d_admin) + (ud.b_pay - ud.d_pay),
        balance_cost  = ud.prev_cost + (ud.d_tarif + ud.d_start + ud.d_ref + ud.d_admin + ud.d_pay),
        balance_time  = $4,
        updated_at    = $4
      FROM u_deduct ud
      WHERE u.id = ud.id
      RETURNING
        u.balance, u.balance_free, u.balance_pay, u.balance_start, u.balance_ref, u.balance_tarif, u.balance_admin, u.balance_cost, u.balance_time,
        (ud.d_tarif + ud.d_start + ud.d_ref + ud.d_admin + ud.d_pay)::INT8 AS charged_total
    ),
    ins_tx AS (
      INSERT INTO transactions (
        id, user_id, type, balance_type, amount, description, comment, status, created_at
      )
      SELECT
        $1, $2, 'cost', 'iirky', -uu.charged_total, $5, $6, 'completed', $4
      FROM upd_user uu
      WHERE uu.charged_total > 0
      ON CONFLICT (id) DO NOTHING
      RETURNING id
    )
    SELECT
      (SELECT id FROM ins_tx) AS tx_id,
      (SELECT charged_total FROM upd_user) AS charged_total,
      (SELECT balance FROM upd_user) AS new_balance,
      (SELECT balance_free FROM upd_user) AS new_balance_free,
      (SELECT balance_pay FROM upd_user) AS new_balance_pay,
      (SELECT balance_start FROM upd_user) AS new_balance_start,
      (SELECT balance_ref FROM upd_user) AS new_balance_ref,
      (SELECT balance_tarif FROM upd_user) AS new_balance_tarif,
      (SELECT balance_admin FROM upd_user) AS new_balance_admin,
      (SELECT balance_cost FROM upd_user) AS new_balance_cost,
      (SELECT balance_time FROM upd_user) AS new_balance_time,
      COALESCE((SELECT SUM(held_amount) FROM balance_holds WHERE user_id = $2 AND status = 'held'), 0)::INT8 AS active_held_amount
  `;

  const res = await pgQuery<any>(
    sql,
    [txId, cleanUid, cost, nowIso, params.description, params.comment || ''],
    { safeMode: false, retries: 2 }
  );
  const row = res.rows?.[0];
  if (!row || row.new_balance === null || row.new_balance === undefined) {
    const live = await getLiveUserBalancePg(cleanUid);
    if (live.snapshot) await syncLocalBalanceSnapshot(live.snapshot);
    return { ok: true, chargedAmount: 0, refundedAmount: 0, balances: live.snapshot };
  }

  const chargedAmount = Number(row.charged_total || 0);
  const snap = toSnapshot(row, cleanUid);
  await syncLocalBalanceSnapshot(snap);

  if (chargedAmount > 0) {
    await syncLocalTransactionAndNotify({
      txId: row.tx_id || txId,
      userId: cleanUid,
      amount: chargedAmount,
      description: params.description,
      comment: params.comment,
      createdAt: nowIso,
      notify: params.notify,
      telegramNotify: params.telegramNotify ?? (params.notify !== false),
      newBalance: snap.settledBalance ?? snap.balance
    });
  }

  return {
    ok: true,
    txId: row.tx_id || txId,
    chargedAmount,
    refundedAmount: 0,
    balances: snap
  };
}

/**
 * Releases any stale 'held' holds older than maxAgeMs (e.g. after server crash/restart)
 * so reserved user balances are never stranded.
 */
export async function releaseStaleOrphanedHolds(maxAgeMs: number = 45 * 60 * 1000): Promise<number> {
  try {
    await ensureQueueAndBillingSchema();
    const cutoffIso = new Date(Date.now() - maxAgeMs).toISOString();
    const staleRes = await pgQuery<{ hold_id: string; user_id: string }>(
      `SELECT hold_id, user_id FROM balance_holds WHERE status = 'held' AND created_at < $1 LIMIT 100`,
      [cutoffIso],
      { safeMode: false, retries: 1 }
    );
    let releasedCount = 0;
    for (const row of staleRes.rows || []) {
      await releaseIirkyHold(row.hold_id, row.user_id).catch(() => null);
      releasedCount++;
    }
    if (releasedCount > 0) {
      console.log(`[AtomicBilling] Released ${releasedCount} orphaned stale balance hold(s).`);
    }
    return releasedCount;
  } catch (err: any) {
    console.warn('[AtomicBilling] releaseStaleOrphanedHolds warning:', err?.message || err);
    return 0;
  }
}
