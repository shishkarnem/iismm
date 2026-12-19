import { pgQueryOnHost } from '../client/pgHttpClient';
import { PRIMARY_PROTALK_DB_URL, MIRROR_PROTALK_DB_URL, PROTALK_DB_CONFIG } from '../client/protalkConfig';
import {
  deployProTalkEdgeFunction,
  listProTalkCronJobs,
  listProTalkEdgeFunctions,
  upsertProTalkCronJob
} from '../client/protalkPlatformApi';
import {
  MIRROR_OUTBOX_TABLE,
  MIRROR_STATE_TABLE,
  MIRROR_SYNCED_TABLES,
  getHostNodeId
} from './mirrorConfig';

const MIRROR_EDGE_SLUG = 'db-mirror-sync';
const MIRROR_CRON_NAME = 'iismm2_mirror_sync_every_min';

const MIRROR_INFRA_DDL = `
CREATE TABLE IF NOT EXISTS ${MIRROR_OUTBOX_TABLE} (
  id BIGSERIAL PRIMARY KEY,
  table_name TEXT NOT NULL,
  op TEXT NOT NULL,
  pk_json TEXT NOT NULL,
  row_json TEXT,
  source_node TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  attempts INT4 NOT NULL DEFAULT 0,
  synced_at TEXT DEFAULT '',
  last_error TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_mirror_outbox_pending ON ${MIRROR_OUTBOX_TABLE}(synced_at, id);
CREATE INDEX IF NOT EXISTS idx_mirror_outbox_table ON ${MIRROR_OUTBOX_TABLE}(table_name, id);

CREATE TABLE IF NOT EXISTS ${MIRROR_STATE_TABLE} (
  node_id TEXT PRIMARY KEY,
  peer_url TEXT NOT NULL DEFAULT '',
  last_full_sync_at TEXT DEFAULT '',
  last_push_outbox_id INT8 DEFAULT 0,
  last_pull_outbox_id INT8 DEFAULT 0,
  last_sync_at TEXT DEFAULT '',
  last_error TEXT DEFAULT '',
  updated_at TEXT NOT NULL
);
`;

const FN_MIRROR_CAPTURE_SQL = `
CREATE OR REPLACE FUNCTION fn_mirror_capture()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_apply TEXT;
  v_pk_cols TEXT[];
  v_col TEXT;
  v_src JSONB;
  v_pk JSONB := '{}'::jsonb;
  v_row JSONB;
  v_node TEXT;
BEGIN
  v_apply := current_setting('app.mirror_apply', true);
  IF v_apply = '1' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    ELSE
      RETURN NEW;
    END IF;
  END IF;

  v_node := COALESCE(NULLIF(TG_ARGV[1], ''), 'db1');
  v_pk_cols := string_to_array(COALESCE(TG_ARGV[0], 'id'), ',');

  IF TG_OP = 'DELETE' THEN
    v_src := to_jsonb(OLD);
    v_row := NULL;
  ELSE
    v_src := to_jsonb(NEW);
    v_row := v_src;
  END IF;

  FOREACH v_col IN ARRAY v_pk_cols LOOP
    v_col := trim(v_col);
    IF v_col <> '' THEN
      v_pk := jsonb_set(v_pk, ARRAY[v_col], COALESCE(v_src -> v_col, 'null'::jsonb), true);
    END IF;
  END LOOP;

  INSERT INTO ${MIRROR_OUTBOX_TABLE} (table_name, op, pk_json, row_json, source_node, changed_at)
  VALUES (
    TG_TABLE_NAME::text,
    TG_OP,
    v_pk::text,
    CASE WHEN v_row IS NULL THEN NULL ELSE v_row::text END,
    v_node,
    to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  ELSE
    RETURN NEW;
  END IF;
END;
$$;
`;

export async function ensureMirrorInfrastructureOnHost(hostUrl: string): Promise<{
  tablesReady: boolean;
  triggersInstalled: number;
  triggersTotal: number;
}> {
  const nodeId = getHostNodeId(hostUrl);
  const peerUrl = nodeId === 'db1' ? MIRROR_PROTALK_DB_URL : PRIMARY_PROTALK_DB_URL;
  const nowIso = new Date().toISOString();

  await pgQueryOnHost(hostUrl, MIRROR_INFRA_DDL, [], { timeoutMs: 15000, retries: 2 });
  await pgQueryOnHost(hostUrl, FN_MIRROR_CAPTURE_SQL, [], { timeoutMs: 15000, retries: 2 });

  await pgQueryOnHost(
    hostUrl,
    `INSERT INTO ${MIRROR_STATE_TABLE} (node_id, peer_url, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (node_id) DO UPDATE SET peer_url = EXCLUDED.peer_url, updated_at = EXCLUDED.updated_at`,
    [nodeId, peerUrl, nowIso],
    { timeoutMs: 10000, retries: 1 }
  ).catch(() => null);

  const [existingTablesRes, existingTriggersRes] = await Promise.all([
    pgQueryOnHost<{ table_name: string }>(
      hostUrl,
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
      [],
      { timeoutMs: 12000, retries: 1 }
    ),
    pgQueryOnHost<{ trg_name: string; tbl_name: string }>(
      hostUrl,
      `SELECT t.tgname AS trg_name, c.relname AS tbl_name
       FROM pg_trigger t
       JOIN pg_class c ON c.oid = t.tgrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND NOT t.tgisinternal AND t.tgname LIKE 'trg_mirror_%'`,
      [],
      { timeoutMs: 12000, retries: 1 }
    )
  ]);

  const existingTables = new Set(
    (existingTablesRes.rows || []).map((r) => String(r.table_name || '').toLowerCase())
  );
  const existingTriggerSet = new Set(
    (existingTriggersRes.rows || []).map((r) => `${String(r.tbl_name).toLowerCase()}::${String(r.trg_name)}`)
  );

  let triggersInstalled = 0;
  const targets = MIRROR_SYNCED_TABLES.filter((t) => existingTables.has(t.name.toLowerCase()));
  const batchSize = 8;

  for (let i = 0; i < targets.length; i += batchSize) {
    const slice = targets.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async (tbl) => {
        const trgName = `trg_mirror_${tbl.name}`;
        if (existingTriggerSet.has(`${tbl.name.toLowerCase()}::${trgName}`)) {
          return;
        }
        const pkCsv = tbl.pk.join(',');
        const sql = `
          DROP TRIGGER IF EXISTS "${trgName}" ON "${tbl.name}";
          CREATE TRIGGER "${trgName}"
          AFTER INSERT OR UPDATE OR DELETE ON "${tbl.name}"
          FOR EACH ROW
          EXECUTE FUNCTION fn_mirror_capture('${pkCsv}', '${nodeId}');
        `;
        await pgQueryOnHost(hostUrl, sql, [], { timeoutMs: 12000, retries: 1 });
        triggersInstalled++;
      })
    );
  }

  return {
    tablesReady: true,
    triggersInstalled,
    triggersTotal: targets.length
  };
}

function buildEdgeMirrorRelayCode(): string {
  const userId = PROTALK_DB_CONFIG.userId;
  const dbName = PROTALK_DB_CONFIG.database;
  return `export default async function handler(req) {
  const start = Date.now();
  const db1Headers = { "Content-Type": "application/json", "X-User-Id": "${userId}" };
  const db1Url = "${PRIMARY_PROTALK_DB_URL}/api/proxy/query";
  const db2McpUrl = "${MIRROR_PROTALK_DB_URL}/api/databases/${dbName}/mcp";

  const q1 = async (query, params = []) => {
    const r = await fetch(db1Url, {
      method: "POST",
      headers: db1Headers,
      body: JSON.stringify({ database: "${dbName}", query, params, safeMode: false })
    });
    const d = await r.json();
    if (!r.ok || d?.error) throw new Error(d?.error || ("db1 HTTP " + r.status));
    return d;
  };

  const q2 = async (query, params = []) => {
    const r = await fetch(db2McpUrl, {
      method: "POST",
      headers: db1Headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method: "tools/call",
        params: { name: "execute_sql", arguments: { query, params } }
      })
    });
    const d = await r.json();
    if (!r.ok || d?.error) throw new Error(d?.error?.message || ("db2 HTTP " + r.status));
    const txt = d?.result?.content?.[0]?.text || "{}";
    const inner = JSON.parse(txt);
    if (inner?.error) throw new Error(inner.error);
    return inner;
  };

  const escId = (s) => '"' + String(s).replace(/"/g, "") + '"';
  const escLit = (v) => {
    if (v === null || v === undefined) return "NULL";
    if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
    if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
    if (typeof v === "object") return "'" + JSON.stringify(v).replace(/'/g, "''") + "'";
    return "'" + String(v).replace(/\\0/g, "").replace(/'/g, "''") + "'";
  };

  const colCache = new Map();
  const getCols = async (qFn, table) => {
    if (colCache.has(table)) return colCache.get(table);
    const res = await qFn(
      "SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1",
      [table]
    );
    const map = {};
    for (const r of (res.rows || [])) {
      map[r.column_name] = String(r.data_type || "").toLowerCase();
    }
    colCache.set(table, map);
    return map;
  };

  const coerce = (val, dt) => {
    if (val === undefined || val === null) return null;
    if (typeof val === "string") {
      const t = val.trim();
      if (t === "" && /(int|bigint|smallint|double|real|numeric|decimal|float|bool|timestamp|date)/i.test(dt)) return null;
      if (/(bigint|integer|smallint|int8|int4|int2)/i.test(dt)) {
        const n = Number(t);
        return Number.isFinite(n) ? Math.trunc(n) : null;
      }
      if (/(double|real|numeric|decimal|float)/i.test(dt)) {
        const n = Number(t);
        return Number.isFinite(n) ? n : null;
      }
      if (/bool/i.test(dt)) {
        if (t === "true" || t === "1" || t === "t") return true;
        if (t === "false" || t === "0" || t === "f") return false;
        return null;
      }
    }
    if (typeof val === "number" && /bool/i.test(dt)) return val !== 0;
    if (typeof val === "boolean" && /(int|bigint|smallint)/i.test(dt)) return val ? 1 : 0;
    return val;
  };

  const applyEvents = async (events, targetQ) => {
    let applied = 0;
    const errors = [];
    for (const ev of events) {
      try {
        const tbl = String(ev.table_name || "").replace(/[^a-zA-Z0-9_]/g, "");
        if (!tbl) continue;
        const pkObj = JSON.parse(ev.pk_json || "{}");
        const pkKeys = Object.keys(pkObj);
        if (pkKeys.length === 0) continue;

        if (ev.op === "DELETE") {
          const whereClause = pkKeys.map((k, idx) => escId(k) + "::text = " + escLit(String(pkObj[k]))).join(" AND ");
          await targetQ("DELETE FROM " + escId(tbl) + " USING (SELECT set_config('app.mirror_apply', '1', true)) AS _cfg WHERE " + whereClause + ";");
        } else {
          const rowObj = JSON.parse(ev.row_json || "{}");
          const colTypes = await getCols(targetQ, tbl);
          const cols = Object.keys(rowObj).filter((c) => Object.prototype.hasOwnProperty.call(colTypes, c));
          if (cols.length === 0) continue;
          const isIdentity = tbl === "file_folders" || tbl === "file_storage";
          const quotedCols = cols.map(escId).join(", ");
          const selectExprs = cols.map((c) => escLit(coerce(rowObj[c], colTypes[c]))).join(", ");
          const pkList = pkKeys.map(escId).join(", ");
          const nonPk = cols.filter((c) => !pkKeys.includes(c));
          const conflict = nonPk.length > 0
            ? "ON CONFLICT (" + pkList + ") DO UPDATE SET " + nonPk.map((c) => escId(c) + " = EXCLUDED." + escId(c)).join(", ")
            : "ON CONFLICT (" + pkList + ") DO NOTHING";
          const overriding = isIdentity ? "OVERRIDING SYSTEM VALUE " : "";
          const sql = "INSERT INTO " + escId(tbl) + " (" + quotedCols + ") " + overriding + "SELECT " + selectExprs + " FROM (SELECT set_config('app.mirror_apply', '1', true)) AS _cfg " + conflict + ";";
          await targetQ(sql);
          if (isIdentity) {
            await targetQ("SELECT setval(pg_get_serial_sequence('" + tbl + "', 'id'), COALESCE((SELECT MAX(id) FROM " + escId(tbl) + "), 1));").catch(() => null);
          }
        }
        applied++;
      } catch (e) {
        errors.push({ id: ev.id, error: e?.message || String(e) });
      }
    }
    return { applied, errors };
  };

  const syncDirection = async (srcQ, dstQ, srcNode) => {
    const pending = await srcQ(
      "SELECT id, table_name, op, pk_json, row_json, source_node, changed_at FROM ${MIRROR_OUTBOX_TABLE} WHERE COALESCE(synced_at, '') = '' AND source_node = $1 ORDER BY id ASC LIMIT 40",
      [srcNode]
    );
    const events = pending.rows || [];
    if (events.length === 0) return { count: 0, applied: 0, errors: [] };
    const res = await applyEvents(events, dstQ);
    const errMap = new Map(res.errors.map((e) => [String(e.id), e.error]));
    const nowIso = new Date().toISOString();
    const okIds = events.filter((e) => !errMap.has(String(e.id))).map((e) => Number(e.id));
    if (okIds.length > 0) {
      await srcQ("UPDATE ${MIRROR_OUTBOX_TABLE} SET synced_at = $1, last_error = '' WHERE id IN (" + okIds.join(",") + ")", [nowIso]);
    }
    for (const errItem of res.errors) {
      await srcQ("UPDATE ${MIRROR_OUTBOX_TABLE} SET attempts = attempts + 1, last_error = $1 WHERE id = $2", [String(errItem.error).slice(0, 500), errItem.id]).catch(() => null);
    }
    return { count: events.length, applied: res.applied, errors: res.errors };
  };

  const [push1to2, pull2to1] = await Promise.all([
    syncDirection(q1, q2, "db1").catch((e) => ({ error: e?.message || String(e) })),
    syncDirection(q2, q1, "db2").catch((e) => ({ error: e?.message || String(e) }))
  ]);

  return {
    ok: true,
    durationMs: Date.now() - start,
    db1ToDb2: push1to2,
    db2ToDb1: pull2to1,
    checkedAt: new Date().toISOString()
  };
}`;
}

export async function ensureMirrorEdgeAndCronOnPrimary(): Promise<{
  edgeDeployed: boolean;
  cronUpserted: boolean;
  error?: string;
}> {
  let edgeDeployed = false;
  let cronUpserted = false;

  try {
    const code = buildEdgeMirrorRelayCode();
    const existingFns = await listProTalkEdgeFunctions(PRIMARY_PROTALK_DB_URL).catch(() => []);
    const existing = existingFns.find((f: any) => f.slug === MIRROR_EDGE_SLUG);
    if (!existing || String(existing.code || '') !== code) {
      await deployProTalkEdgeFunction(
        {
          name: 'ИИSMM Bidirectional Mirror Sync (db1 <-> db2)',
          slug: MIRROR_EDGE_SLUG,
          runtime: 'edge',
          methods: ['GET', 'POST'],
          code,
          enabled: true
        },
        PRIMARY_PROTALK_DB_URL
      );
      edgeDeployed = true;
    }

    const existingCron = await listProTalkCronJobs(PRIMARY_PROTALK_DB_URL).catch(() => []);
    const existingJob = existingCron.find((c: any) => String(c.name || '') === MIRROR_CRON_NAME);
    if (!existingJob || !existingJob.enabled) {
      await upsertProTalkCronJob(
        {
          id: existingJob?.id,
          name: MIRROR_CRON_NAME,
          cronExpression: '* * * * *',
          actionType: 'function',
          actionPayload: MIRROR_EDGE_SLUG,
          enabled: true
        },
        PRIMARY_PROTALK_DB_URL
      );
      cronUpserted = true;
    }

    return { edgeDeployed, cronUpserted };
  } catch (err: any) {
    return {
      edgeDeployed,
      cronUpserted,
      error: err?.message || String(err)
    };
  }
}
