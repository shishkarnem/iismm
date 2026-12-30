import { pgQueryOnHost } from '../client/pgHttpClient';
import { PROTALK_DB_CONFIG } from '../client/protalkConfig';
import { refreshTableCacheFromCloud } from '../cache/pgMemAdapter';
import {
  MIRROR_OUTBOX_TABLE,
  MIRROR_STATE_TABLE,
  type MirrorOutboxEvent,
  getActiveHostUrl,
  getHostNodeId,
  getPeerHostUrl,
  probeHostReachability
} from './mirrorConfig';
import { applyMirrorEventsOnHost } from './mirrorApplier';
import { ensureMirrorEdgeAndCronOnPrimary, ensureMirrorInfrastructureOnHost } from './mirrorTriggers';

let isSyncInFlight = false;
let scheduledPushTimer: NodeJS.Timeout | null = null;
let infraInitialized = false;
let lastInfraAttemptMs = 0;
let lastMirrorStats = {
  lastSyncAt: '',
  pushedCount: 0,
  pulledCount: 0,
  lastError: ''
};

async function ensureMirrorReadyOnce(): Promise<void> {
  if (infraInitialized) return;
  if (Date.now() - lastInfraAttemptMs < 30000) return;
  lastInfraAttemptMs = Date.now();

  const activeUrl = getActiveHostUrl();
  const peerUrl = getPeerHostUrl();

  await ensureMirrorInfrastructureOnHost(activeUrl).catch(() => null);
  await ensureMirrorInfrastructureOnHost(peerUrl).catch(() => null);
  await ensureMirrorEdgeAndCronOnPrimary().catch(() => null);
  infraInitialized = true;
}

async function syncOutboxDirection(
  sourceUrl: string,
  targetUrl: string,
  limit: number = 50
): Promise<{
  fetched: number;
  applied: number;
  touchedTables: string[];
  errors: string[];
}> {
  const sourceNode = getHostNodeId(sourceUrl);
  const res = await pgQueryOnHost<MirrorOutboxEvent>(
    sourceUrl,
    `SELECT id, table_name, op, pk_json, row_json, source_node, changed_at, attempts, synced_at, last_error
     FROM ${MIRROR_OUTBOX_TABLE}
     WHERE COALESCE(synced_at, '') = '' AND source_node = $1
     ORDER BY id ASC
     LIMIT $2`,
    [sourceNode, limit],
    { timeoutMs: 12000, retries: 1 }
  );

  const events = res.rows || [];
  if (events.length === 0) {
    return { fetched: 0, applied: 0, touchedTables: [], errors: [] };
  }

  const applyResult = await applyMirrorEventsOnHost(targetUrl, events);
  const errMap = new Map(applyResult.errors.map((e) => [String(e.id), e.error]));
  const nowIso = new Date().toISOString();

  const okIds = events
    .filter((ev) => !errMap.has(String(ev.id)))
    .map((ev) => Number(ev.id))
    .filter((n) => Number.isFinite(n) && n > 0);

  if (okIds.length > 0) {
    await pgQueryOnHost(
      sourceUrl,
      `UPDATE ${MIRROR_OUTBOX_TABLE}
       SET synced_at = $1, last_error = ''
       WHERE id IN (${okIds.join(',')})`,
      [nowIso],
      { timeoutMs: 10000, retries: 1 }
    ).catch(() => null);
  }

  for (const errItem of applyResult.errors) {
    await pgQueryOnHost(
      sourceUrl,
      `UPDATE ${MIRROR_OUTBOX_TABLE}
       SET attempts = attempts + 1, last_error = $1
       WHERE id = $2`,
      [String(errItem.error).slice(0, 500), errItem.id],
      { timeoutMs: 8000, retries: 0 }
    ).catch(() => null);
  }

  return {
    fetched: events.length,
    applied: applyResult.applied,
    touchedTables: applyResult.touchedTables,
    errors: applyResult.errors.map((e) => `#${e.id}(${e.table}): ${e.error}`)
  };
}

/**
 * Runs a bidirectional synchronization cycle between active DB and peer mirror DB.
 * Safe when peer DB is temporarily unreachable (e.g. db1 blocked from Google AI Studio IP).
 */
export async function runMirrorSyncCycle(options?: {
  refreshLocalCache?: boolean;
  batchLimit?: number;
}): Promise<{
  ok: boolean;
  activeNode: string;
  peerNode: string;
  peerReachable: boolean;
  pushed: number;
  pulled: number;
  refreshedTables: string[];
  errors: string[];
}> {
  if (isSyncInFlight) {
    return {
      ok: true,
      activeNode: PROTALK_DB_CONFIG.nodeId,
      peerNode: PROTALK_DB_CONFIG.peerNodeId,
      peerReachable: true,
      pushed: 0,
      pulled: 0,
      refreshedTables: [],
      errors: []
    };
  }

  isSyncInFlight = true;
  const activeUrl = getActiveHostUrl();
  const peerUrl = getPeerHostUrl();
  const activeNode = getHostNodeId(activeUrl);
  const peerNode = getHostNodeId(peerUrl);
  const errors: string[] = [];
  const refreshedTables: string[] = [];
  let pushed = 0;
  let pulled = 0;
  let peerReachable = false;

  try {
    await ensureMirrorReadyOnce();

    const peerProbe = await probeHostReachability(peerUrl, 4500);
    peerReachable = peerProbe.reachable;
    if (!peerReachable) {
      return {
        ok: true,
        activeNode,
        peerNode,
        peerReachable: false,
        pushed: 0,
        pulled: 0,
        refreshedTables: [],
        errors: peerProbe.error ? [`Peer ${peerNode} unreachable: ${peerProbe.error}`] : []
      };
    }

    const limit = options?.batchLimit || 50;

    // 1. Push active -> peer
    const pushRes = await syncOutboxDirection(activeUrl, peerUrl, limit).catch((e: any) => {
      errors.push(`Push ${activeNode}->${peerNode}: ${e?.message || e}`);
      return { fetched: 0, applied: 0, touchedTables: [] as string[], errors: [] as string[] };
    });
    pushed = pushRes.applied;
    errors.push(...pushRes.errors);

    // 2. Pull peer -> active
    const pullRes = await syncOutboxDirection(peerUrl, activeUrl, limit).catch((e: any) => {
      errors.push(`Pull ${peerNode}->${activeNode}: ${e?.message || e}`);
      return { fetched: 0, applied: 0, touchedTables: [] as string[], errors: [] as string[] };
    });
    pulled = pullRes.applied;
    errors.push(...pullRes.errors);

    // 3. Hot-refresh local pg-mem projection for any tables modified from peer
    if (options?.refreshLocalCache !== false && pullRes.touchedTables.length > 0) {
      for (const tbl of pullRes.touchedTables) {
        await refreshTableCacheFromCloud(tbl).catch(() => null);
        refreshedTables.push(tbl);
      }
    }

    const nowIso = new Date().toISOString();
    lastMirrorStats = {
      lastSyncAt: nowIso,
      pushedCount: lastMirrorStats.pushedCount + pushed,
      pulledCount: lastMirrorStats.pulledCount + pulled,
      lastError: errors[0] || ''
    };

    if (pushed > 0 || pulled > 0) {
      await pgQueryOnHost(
        activeUrl,
        `UPDATE ${MIRROR_STATE_TABLE}
         SET last_sync_at = $1, last_error = $2, updated_at = $1
         WHERE node_id = $3`,
        [nowIso, errors[0] || '', activeNode],
        { timeoutMs: 6000, retries: 0 }
      ).catch(() => null);
    }

    void import('../../maintenance/dbCleanupService')
      .then((m) => m.maybePruneMirrorOutboxHourly())
      .catch(() => null);

    return {
      ok: errors.length === 0,
      activeNode,
      peerNode,
      peerReachable: true,
      pushed,
      pulled,
      refreshedTables,
      errors
    };
  } finally {
    isSyncInFlight = false;
  }
}

/**
 * Schedules a debounced mirror push right after local writes complete.
 */
export function scheduleMirrorSyncSoon(delayMs: number = 1200): void {
  if (scheduledPushTimer) return;
  scheduledPushTimer = setTimeout(() => {
    scheduledPushTimer = null;
    void runMirrorSyncCycle({ refreshLocalCache: false, batchLimit: 40 }).catch(() => null);
  }, delayMs);
  if (typeof scheduledPushTimer.unref === 'function') {
    scheduledPushTimer.unref();
  }
}

export async function getMirrorSyncStatusSnapshot(): Promise<Record<string, any>> {
  const activeUrl = getActiveHostUrl();
  const peerUrl = getPeerHostUrl();
  const [activeProbe, peerProbe] = await Promise.all([
    probeHostReachability(activeUrl, 5000),
    probeHostReachability(peerUrl, 5000)
  ]);

  const readCounts = async (hostUrl: string, reachable: boolean) => {
    if (!reachable) return null;
    try {
      const [pendingRes, stateRes, usersRes, postsRes, sceneriesRes, tplRes] = await Promise.all([
        pgQueryOnHost<{ cnt: number }>(
          hostUrl,
          `SELECT COUNT(*)::int AS cnt FROM ${MIRROR_OUTBOX_TABLE} WHERE COALESCE(synced_at, '') = ''`,
          [],
          { timeoutMs: 6000, retries: 0 }
        ).catch(() => ({ rows: [{ cnt: -1 }] })),
        pgQueryOnHost(
          hostUrl,
          `SELECT * FROM ${MIRROR_STATE_TABLE} LIMIT 5`,
          [],
          { timeoutMs: 6000, retries: 0 }
        ).catch(() => ({ rows: [] })),
        pgQueryOnHost<{ cnt: number }>(hostUrl, `SELECT COUNT(*)::int AS cnt FROM users`, [], {
          timeoutMs: 6000,
          retries: 0
        }).catch(() => ({ rows: [{ cnt: -1 }] })),
        pgQueryOnHost<{ cnt: number }>(hostUrl, `SELECT COUNT(*)::int AS cnt FROM posts`, [], {
          timeoutMs: 6000,
          retries: 0
        }).catch(() => ({ rows: [{ cnt: -1 }] })),
        pgQueryOnHost<{ cnt: number }>(hostUrl, `SELECT COUNT(*)::int AS cnt FROM sceneries`, [], {
          timeoutMs: 6000,
          retries: 0
        }).catch(() => ({ rows: [{ cnt: -1 }] })),
        pgQueryOnHost<{ cnt: number }>(hostUrl, `SELECT COUNT(*)::int AS cnt FROM generation_templates`, [], {
          timeoutMs: 6000,
          retries: 0
        }).catch(() => ({ rows: [{ cnt: -1 }] }))
      ]);
      return {
        pendingOutbox: Number(pendingRes.rows?.[0]?.cnt ?? -1),
        state: stateRes.rows?.[0] || null,
        counts: {
          users: Number(usersRes.rows?.[0]?.cnt ?? -1),
          posts: Number(postsRes.rows?.[0]?.cnt ?? -1),
          sceneries: Number(sceneriesRes.rows?.[0]?.cnt ?? -1),
          generation_templates: Number(tplRes.rows?.[0]?.cnt ?? -1)
        }
      };
    } catch {
      return null;
    }
  };

  const [activeInfo, peerInfo] = await Promise.all([
    readCounts(activeUrl, activeProbe.reachable),
    readCounts(peerUrl, peerProbe.reachable)
  ]);

  return {
    activeNode: PROTALK_DB_CONFIG.nodeId,
    activeUrl,
    peerNode: PROTALK_DB_CONFIG.peerNodeId,
    peerUrl,
    isAiStudioRuntime: PROTALK_DB_CONFIG.isAiStudioRuntime,
    activeHost: { ...activeProbe, ...(activeInfo || {}) },
    peerHost: { ...peerProbe, ...(peerInfo || {}) },
    workerStats: lastMirrorStats
  };
}
