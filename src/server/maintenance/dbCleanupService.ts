import { pgQueryOnHost } from '../pg/client/pgHttpClient';
import {
  MIRROR_OUTBOX_TABLE,
  getAllClusterHosts,
  probeHostReachability
} from '../pg/mirror/mirrorConfig';

export interface DbCleanupOptions {
  outboxRetentionHours?: number;
  outboxBatchSize?: number;
  maxOutboxBatches?: number;
  dryRun?: boolean;
}

export interface HostOutboxCleanupResult {
  nodeId: string;
  url: string;
  reachable: boolean;
  deletedSyncedOutbox: number;
  remainingSyncedOutbox: number;
  remainingUnsyncedOutbox: number;
  error?: string;
}

export interface DbCleanupReport {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  dryRun: boolean;
  totalDeletedOutbox: number;
  totalDeletedOther: number;
  outboxByHost: HostOutboxCleanupResult[];
  tableCleanups: Array<{
    nodeId: string;
    table: string;
    deleted: number;
    skipped?: string;
  }>;
}

let cleanupInFlight = false;
let cleanupTimer: NodeJS.Timeout | null = null;
let startupTimer: NodeJS.Timeout | null = null;
let lastCleanupReport: DbCleanupReport | null = null;
let lastOutboxPruneAtMs = 0;

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86400 * 1000).toISOString();
}

function isoHoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

async function countOutboxState(hostUrl: string): Promise<{ synced: number; unsynced: number }> {
  const res = await pgQueryOnHost<{ synced_cnt: number; unsynced_cnt: number }>(
    hostUrl,
    `SELECT
       COUNT(*) FILTER (WHERE COALESCE(synced_at, '') <> '')::int AS synced_cnt,
       COUNT(*) FILTER (WHERE COALESCE(synced_at, '') = '')::int AS unsynced_cnt
     FROM ${MIRROR_OUTBOX_TABLE}`,
    [],
    { timeoutMs: 12000, retries: 1 }
  );
  return {
    synced: Number(res.rows?.[0]?.synced_cnt ?? 0),
    unsynced: Number(res.rows?.[0]?.unsynced_cnt ?? 0)
  };
}

/**
 * Deletes already-synced rows from `_mirror_sync_outbox` older than `retentionHours`
 * in bounded batches. NEVER deletes unsynced events (`COALESCE(synced_at, '') = ''`).
 */
export async function pruneSyncedOutboxOnHost(
  hostUrl: string,
  nodeId: string,
  options?: Pick<DbCleanupOptions, 'outboxRetentionHours' | 'outboxBatchSize' | 'maxOutboxBatches' | 'dryRun'>
): Promise<HostOutboxCleanupResult> {
  const retentionHours = Math.max(1, Number(options?.outboxRetentionHours ?? 24));
  const batchSize = Math.min(5000, Math.max(100, Number(options?.outboxBatchSize ?? 2500)));
  const maxBatches = Math.min(60, Math.max(1, Number(options?.maxOutboxBatches ?? 40)));
  const cutoffIso = isoHoursAgo(retentionHours);

  const probe = await probeHostReachability(hostUrl, 6000);
  if (!probe.reachable) {
    return {
      nodeId,
      url: hostUrl,
      reachable: false,
      deletedSyncedOutbox: 0,
      remainingSyncedOutbox: -1,
      remainingUnsyncedOutbox: -1,
      error: probe.error || 'unreachable'
    };
  }

  try {
    if (options?.dryRun) {
      const cntRes = await pgQueryOnHost<{ cnt: number }>(
        hostUrl,
        `SELECT COUNT(*)::int AS cnt
         FROM ${MIRROR_OUTBOX_TABLE}
         WHERE COALESCE(synced_at, '') <> '' AND changed_at < $1`,
        [cutoffIso],
        { timeoutMs: 12000, retries: 1 }
      );
      const state = await countOutboxState(hostUrl);
      return {
        nodeId,
        url: hostUrl,
        reachable: true,
        deletedSyncedOutbox: Number(cntRes.rows?.[0]?.cnt ?? 0),
        remainingSyncedOutbox: state.synced,
        remainingUnsyncedOutbox: state.unsynced
      };
    }

    let totalDeleted = 0;
    for (let i = 0; i < maxBatches; i++) {
      const delRes = await pgQueryOnHost<{ deleted_count: number }>(
        hostUrl,
        `WITH doomed AS (
           SELECT id
           FROM ${MIRROR_OUTBOX_TABLE}
           WHERE COALESCE(synced_at, '') <> '' AND changed_at < $1
           ORDER BY id ASC
           LIMIT ${batchSize}
         ),
         deleted AS (
           DELETE FROM ${MIRROR_OUTBOX_TABLE} o
           USING doomed d
           WHERE o.id = d.id
           RETURNING o.id
         )
         SELECT COUNT(*)::int AS deleted_count FROM deleted`,
        [cutoffIso],
        { timeoutMs: 25000, retries: 1 }
      );
      const deletedCount = Number(delRes.rows?.[0]?.deleted_count ?? 0);
      totalDeleted += deletedCount;
      if (deletedCount < batchSize) break;
    }

    const state = await countOutboxState(hostUrl).catch(() => ({ synced: -1, unsynced: -1 }));
    return {
      nodeId,
      url: hostUrl,
      reachable: true,
      deletedSyncedOutbox: totalDeleted,
      remainingSyncedOutbox: state.synced,
      remainingUnsyncedOutbox: state.unsynced
    };
  } catch (err: any) {
    return {
      nodeId,
      url: hostUrl,
      reachable: true,
      deletedSyncedOutbox: 0,
      remainingSyncedOutbox: -1,
      remainingUnsyncedOutbox: -1,
      error: err?.message || String(err)
    };
  }
}

interface TableCleanupRule {
  table: string;
  whereSql: string;
  params: () => any[];
  runOnAllHosts: boolean; // true only for tables excluded from mirror replication triggers
}

const TABLE_CLEANUP_RULES: TableCleanupRule[] = [
  {
    table: 'telegram_publish_dedup',
    whereSql: `(created_at_ms > 0 AND created_at_ms < $1) OR (COALESCE(created_at_ms, 0) = 0 AND COALESCE(NULLIF(updated_at, ''), created_at) < $2)`,
    params: () => [Date.now() - 14 * 86400 * 1000, isoDaysAgo(14)],
    runOnAllHosts: true
  },
  {
    table: 'logs',
    whereSql: `created_at <> '' AND created_at < $1`,
    params: () => [isoDaysAgo(30)],
    runOnAllHosts: true
  },
  {
    table: 'hourly_action_dedup',
    whereSql: `(expires_at_ms > 0 AND expires_at_ms < $1) OR (COALESCE(expires_at_ms, 0) = 0 AND updated_at < $2)`,
    params: () => [Date.now() - 7 * 86400 * 1000, isoDaysAgo(7)],
    runOnAllHosts: false
  },
  {
    table: 'parser_seen_posts',
    whereSql: `(created_at_ms > 0 AND created_at_ms < $1) OR (COALESCE(created_at_ms, 0) = 0 AND created_at < $2)`,
    params: () => [Date.now() - 30 * 86400 * 1000, isoDaysAgo(30)],
    runOnAllHosts: false
  },
  {
    table: 'rss_seen_items',
    whereSql: `(created_at_ms > 0 AND created_at_ms < $1) OR (COALESCE(created_at_ms, 0) = 0 AND created_at < $2)`,
    params: () => [Date.now() - 30 * 86400 * 1000, isoDaysAgo(30)],
    runOnAllHosts: false
  },
  {
    table: 'vk_rate_events',
    whereSql: `(created_at_ms > 0 AND created_at_ms < $1) OR (COALESCE(created_at_ms, 0) = 0 AND created_at < $2)`,
    params: () => [Date.now() - 48 * 3600 * 1000, isoHoursAgo(48)],
    runOnAllHosts: false
  },
  {
    table: 'scheduled_jobs',
    whereSql: `status IN ('completed', 'failed', 'cancelled') AND COALESCE(NULLIF(finished_at, ''), NULLIF(updated_at, ''), created_at) < $1`,
    params: () => [isoDaysAgo(14)],
    runOnAllHosts: false
  },
  {
    table: 'balance_holds',
    whereSql: `status IN ('settled', 'released', 'refunded', 'cancelled', 'failed') AND COALESCE(NULLIF(settled_at, ''), created_at) < $1`,
    params: () => [isoDaysAgo(14)],
    runOnAllHosts: false
  },
  {
    table: 'scenario_logs',
    whereSql: `COALESCE(NULLIF(updated_at, ''), run_at) < $1`,
    params: () => [isoDaysAgo(30)],
    runOnAllHosts: false
  },
  {
    table: 'system_logs',
    whereSql: `created_at <> '' AND created_at < $1`,
    params: () => [isoDaysAgo(14)],
    runOnAllHosts: false
  },
  {
    table: 'notifications',
    whereSql: `(COALESCE(is_read, 0) = 1 AND created_at <> '' AND created_at < $1) OR (created_at <> '' AND created_at < $2)`,
    params: () => [isoDaysAgo(30), isoDaysAgo(90)],
    runOnAllHosts: false
  }
];

async function runSingleTableCleanup(
  hostUrl: string,
  nodeId: string,
  rule: TableCleanupRule,
  dryRun: boolean
): Promise<{ nodeId: string; table: string; deleted: number; skipped?: string }> {
  try {
    const params = rule.params();
    if (dryRun) {
      const cnt = await pgQueryOnHost<{ cnt: number }>(
        hostUrl,
        `SELECT COUNT(*)::int AS cnt FROM ${rule.table} WHERE ${rule.whereSql}`,
        params,
        { timeoutMs: 10000, retries: 0 }
      );
      return { nodeId, table: rule.table, deleted: Number(cnt.rows?.[0]?.cnt ?? 0) };
    }

    const del = await pgQueryOnHost(
      hostUrl,
      `DELETE FROM ${rule.table} WHERE ${rule.whereSql}`,
      params,
      { timeoutMs: 15000, retries: 0 }
    );
    return { nodeId, table: rule.table, deleted: Number(del.rowCount ?? 0) };
  } catch (err: any) {
    return { nodeId, table: rule.table, deleted: 0, skipped: err?.message || String(err) };
  }
}

export async function runPeriodicDbCleanup(options?: DbCleanupOptions): Promise<DbCleanupReport> {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const dryRun = Boolean(options?.dryRun);

  if (cleanupInFlight && !dryRun) {
    return (
      lastCleanupReport || {
        startedAt,
        finishedAt: new Date().toISOString(),
        durationMs: 0,
        dryRun,
        totalDeletedOutbox: 0,
        totalDeletedOther: 0,
        outboxByHost: [],
        tableCleanups: []
      }
    );
  }

  if (!dryRun) cleanupInFlight = true;
  try {
    const hosts = getAllClusterHosts();
    const outboxByHost: HostOutboxCleanupResult[] = [];
    for (const h of hosts) {
      const res = await pruneSyncedOutboxOnHost(h.url, h.nodeId, options);
      outboxByHost.push(res);
    }

    const reachableHosts = hosts.filter((h) => outboxByHost.find((o) => o.nodeId === h.nodeId && o.reachable));
    const tableCleanups: DbCleanupReport['tableCleanups'] = [];
    const primaryHost = reachableHosts[0];

    for (const rule of TABLE_CLEANUP_RULES) {
      const targetHosts = rule.runOnAllHosts ? reachableHosts : primaryHost ? [primaryHost] : [];
      for (const h of targetHosts) {
        const res = await runSingleTableCleanup(h.url, h.nodeId, rule, dryRun);
        tableCleanups.push(res);
      }
    }

    // Reclaim space and refresh planner stats on _mirror_sync_outbox after pruning
    if (!dryRun) {
      for (const h of reachableHosts) {
        await pgQueryOnHost(h.url, `VACUUM ${MIRROR_OUTBOX_TABLE}`, [], { timeoutMs: 15000, retries: 0 }).catch(
          () => null
        );
        await pgQueryOnHost(h.url, `ANALYZE ${MIRROR_OUTBOX_TABLE}`, [], { timeoutMs: 8000, retries: 0 }).catch(
          () => null
        );
      }
    }

    const totalDeletedOutbox = outboxByHost.reduce((sum, x) => sum + Math.max(0, x.deletedSyncedOutbox), 0);
    const totalDeletedOther = tableCleanups.reduce((sum, x) => sum + Math.max(0, x.deleted), 0);
    const finishedMs = Date.now();
    const report: DbCleanupReport = {
      startedAt,
      finishedAt: new Date(finishedMs).toISOString(),
      durationMs: finishedMs - startedMs,
      dryRun,
      totalDeletedOutbox,
      totalDeletedOther,
      outboxByHost,
      tableCleanups
    };

    if (!dryRun) {
      lastCleanupReport = report;
      lastOutboxPruneAtMs = finishedMs;
      console.log(
        `[DB Cleanup] Done in ${report.durationMs}ms: outbox=${totalDeletedOutbox}, other=${totalDeletedOther}`
      );
    }
    return report;
  } finally {
    if (!dryRun) cleanupInFlight = false;
  }
}

/**
 * Lightweight hourly outbox prune called from mirrorRelayWorker.
 */
export async function maybePruneMirrorOutboxHourly(): Promise<void> {
  if (Date.now() - lastOutboxPruneAtMs < 60 * 60 * 1000) return;
  lastOutboxPruneAtMs = Date.now();
  const hosts = getAllClusterHosts();
  for (const h of hosts) {
    await pruneSyncedOutboxOnHost(h.url, h.nodeId, {
      outboxRetentionHours: 24,
      outboxBatchSize: 2000,
      maxOutboxBatches: 10
    }).catch(() => null);
  }
}

export function getLastDbCleanupReport(): DbCleanupReport | null {
  return lastCleanupReport;
}

export function startPeriodicDbCleanup(): void {
  if (cleanupTimer || startupTimer) return;
  startupTimer = setTimeout(() => {
    startupTimer = null;
    void runPeriodicDbCleanup({ outboxRetentionHours: 24 }).catch((e) =>
      console.warn('[DB Cleanup] Startup run warning:', e)
    );
  }, 45_000);
  if (typeof startupTimer.unref === 'function') startupTimer.unref();

  cleanupTimer = setInterval(() => {
    void runPeriodicDbCleanup({ outboxRetentionHours: 24 }).catch((e) =>
      console.warn('[DB Cleanup] Scheduled run warning:', e)
    );
  }, 24 * 60 * 60 * 1000);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();
}
