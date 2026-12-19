import { DB } from '../db';
import { getPgDB } from '../db/postgres';
import { createNotificationInDb } from '../db/notificationsTable';
import { interpolatePgParams } from '../pg/cache/pgHydrator';

export interface SyncedUserBalanceSnapshot {
  userId: string;
  balance: number;
  activeHeldAmount?: number;
  settledBalance?: number;
  balance_free: number;
  balance_pay: number;
  balance_start: number;
  balance_ref: number;
  balance_tarif: number;
  balance_admin: number;
  balance_cost: number;
  balance_time?: string | null;
}

export async function syncLocalBalanceSnapshot(snapshot: SyncedUserBalanceSnapshot): Promise<void> {
  if (!snapshot?.userId) return;

  try {
    const db = await getPgDB();
    db.mem.public.none(
      interpolatePgParams(
        `UPDATE users
         SET balance = $1,
             balance_free = $2,
             balance_pay = $3,
             balance_start = $4,
             balance_ref = $5,
             balance_tarif = $6,
             balance_admin = $7,
             balance_cost = $8,
             balance_time = COALESCE($9, balance_time)
         WHERE id = $10`,
        [
          snapshot.balance,
          snapshot.balance_free,
          snapshot.balance_pay,
          snapshot.balance_start,
          snapshot.balance_ref,
          snapshot.balance_tarif,
          snapshot.balance_admin,
          snapshot.balance_cost,
          snapshot.balance_time || null,
          snapshot.userId
        ]
      )
    );
  } catch {}

  try {
    DB.updateUser(snapshot.userId, {
      balance: snapshot.balance
    }, { skipPgSync: true });
  } catch {}
}

export async function syncLocalTransactionAndNotify(params: {
  txId: string;
  userId: string;
  amount: number;
  description: string;
  comment?: string;
  createdAt: string;
  notify?: boolean;
  telegramNotify?: boolean;
  newBalance?: number;
}): Promise<void> {
  if (!params.txId || !params.userId) return;

  try {
    const db = await getPgDB();
    const signedAmount = params.amount === 0 ? 0 : -Math.abs(Math.round(params.amount));

    db.mem.public.none(
      interpolatePgParams(
        `INSERT INTO transactions (
           id, user_id, type, balance_type, amount, description, comment, status, created_at
         ) VALUES ($1, $2, 'cost', 'iirky', $3, $4, $5, 'completed', $6)
         ON CONFLICT (id) DO NOTHING`,
        [
          params.txId,
          params.userId,
          signedAmount,
          params.description,
          params.comment || '',
          params.createdAt
        ]
      )
    );

    if (params.notify !== false && signedAmount < 0) {
      createNotificationInDb(db, {
        userId: params.userId,
        type: 'balance',
        title: 'Списание ИИрок',
        message: `${params.description}: списано ${Math.abs(signedAmount)} ИИрок.`
      });
    }

    if (params.telegramNotify && signedAmount < 0) {
      const { notifyBalanceChangeTelegram } = await import('./balanceTelegramNotify');
      await notifyBalanceChangeTelegram(db, {
        userId: params.userId,
        delta: signedAmount,
        description: params.description,
        comment: params.comment,
        newBalance: params.newBalance,
        title: 'Списание ИИрок'
      }).catch(() => null);
    }
  } catch {}
}
