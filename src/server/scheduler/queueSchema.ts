import { getPgDB, pgQuery } from '../db/postgres';

export const SCHEDULED_JOBS_DDL = `
  CREATE TABLE IF NOT EXISTS scheduled_jobs (
    id TEXT PRIMARY KEY,
    job_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    cron_id TEXT DEFAULT '',
    user_id TEXT NOT NULL DEFAULT '',
    slot_key TEXT NOT NULL DEFAULT '',
    run_id TEXT NOT NULL UNIQUE,
    scheduled_for TEXT NOT NULL,
    enqueued_at TEXT NOT NULL,
    available_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    priority INT4 NOT NULL DEFAULT 10,
    attempts INT4 NOT NULL DEFAULT 0,
    max_attempts INT4 NOT NULL DEFAULT 2,
    locked_by TEXT DEFAULT '',
    locked_until TEXT DEFAULT '',
    last_heartbeat_at TEXT DEFAULT '',
    payload_json TEXT DEFAULT '{}',
    error_text TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    finished_at TEXT DEFAULT ''
  );
`;

export const SCHEDULED_JOBS_INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_sched_jobs_status_avail ON scheduled_jobs(status, priority DESC, available_at ASC);`,
  `CREATE INDEX IF NOT EXISTS idx_sched_jobs_type_status ON scheduled_jobs(job_type, status, available_at ASC);`,
  `CREATE INDEX IF NOT EXISTS idx_sched_jobs_user_status ON scheduled_jobs(user_id, status);`,
  `CREATE INDEX IF NOT EXISTS idx_sched_jobs_entity ON scheduled_jobs(entity_id, slot_key);`
];

export const BALANCE_HOLDS_DDL = `
  CREATE TABLE IF NOT EXISTS balance_holds (
    hold_id TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL,
    entity_type TEXT NOT NULL DEFAULT 'scenario',
    entity_id TEXT NOT NULL DEFAULT '',
    held_amount INT8 NOT NULL DEFAULT 0,
    actual_amount INT8 NOT NULL DEFAULT 0,
    held_tarif INT8 NOT NULL DEFAULT 0,
    held_start INT8 NOT NULL DEFAULT 0,
    held_ref INT8 NOT NULL DEFAULT 0,
    held_admin INT8 NOT NULL DEFAULT 0,
    held_pay INT8 NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'held',
    description TEXT DEFAULT '',
    tx_id TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    settled_at TEXT DEFAULT ''
  );
`;

export const BALANCE_HOLDS_INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_balance_holds_user_status ON balance_holds(user_id, status);`,
  `CREATE INDEX IF NOT EXISTS idx_balance_holds_entity ON balance_holds(entity_id, status);`
];

let schemaReadyPromise: Promise<void> | null = null;

export async function ensureQueueAndBillingSchema(): Promise<void> {
  if (schemaReadyPromise) {
    return schemaReadyPromise;
  }

  schemaReadyPromise = (async () => {
    try {
      const db = await getPgDB();
      db.mem.public.none(SCHEDULED_JOBS_DDL);
      for (const idx of SCHEDULED_JOBS_INDEXES) {
        db.mem.public.none(idx);
      }
      db.mem.public.none(BALANCE_HOLDS_DDL);
      for (const idx of BALANCE_HOLDS_INDEXES) {
        db.mem.public.none(idx);
      }
    } catch {}

    try {
      await pgQuery(SCHEDULED_JOBS_DDL, [], { safeMode: false, retries: 1 });
      for (const idx of SCHEDULED_JOBS_INDEXES) {
        await pgQuery(idx, [], { safeMode: false, retries: 1 });
      }
      await pgQuery(BALANCE_HOLDS_DDL, [], { safeMode: false, retries: 1 });
      for (const idx of BALANCE_HOLDS_INDEXES) {
        await pgQuery(idx, [], { safeMode: false, retries: 1 });
      }
    } catch (err: any) {
      schemaReadyPromise = null;
      console.warn('[QueueSchema] Cloud PG DDL sync warning:', err?.message || err);
    }
  })();

  return schemaReadyPromise;
}
