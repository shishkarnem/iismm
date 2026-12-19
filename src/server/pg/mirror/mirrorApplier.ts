import { escapePgLiteral } from '../cache/pgHydrator';
import { pgQueryOnHost } from '../client/pgHttpClient';
import { ensurePostgresSchemaInCloud } from '../schema/schemaInitializer';
import { IDENTITY_TABLES, PG_TABLE_MAP } from '../schema/tableDefinitions';
import { coerceValueForPgColumn } from '../backup/restoreService';
import {
  MIRROR_STATE_TABLE,
  MIRROR_SYNCED_TABLES,
  type MirrorOutboxEvent,
  getHostNodeId,
  getMirrorTablePriority
} from './mirrorConfig';
import { ensureMirrorInfrastructureOnHost } from './mirrorTriggers';

const hostColTypeCache = new Map<string, Map<string, string>>();

async function getHostColumnTypesMap(hostUrl: string, tableName: string): Promise<Map<string, string>> {
  const cleanName = tableName.toLowerCase();
  const cacheKey = `${hostUrl}::${cleanName}`;
  const cached = hostColTypeCache.get(cacheKey);
  if (cached && cached.size > 0) return cached;

  const map = new Map<string, string>();
  try {
    const res = await pgQueryOnHost<{ column_name: string; data_type: string }>(
      hostUrl,
      `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
      [cleanName],
      { timeoutMs: 10000, retries: 1 }
    );
    for (const r of res.rows || []) {
      map.set(String(r.column_name), String(r.data_type || '').toLowerCase());
    }
  } catch {
    // Fallback to DDL inspection
  }

  if (map.size === 0) {
    const meta = PG_TABLE_MAP.get(cleanName);
    const bodyMatch = meta?.ddl?.match(/\(([\s\S]*)\)/);
    if (bodyMatch) {
      for (const rawLine of bodyMatch[1].split('\n')) {
        const line = rawLine.trim().replace(/,$/, '');
        if (!line || /^(PRIMARY\s+KEY|UNIQUE|CONSTRAINT|FOREIGN\s+KEY)/i.test(line)) continue;
        const m = line.match(/^"?([a-zA-Z0-9_]+)"?\s+([A-Z0-9_ ]+)/i);
        if (m) map.set(m[1], m[2].toLowerCase());
      }
    }
  }

  if (map.size > 0) {
    hostColTypeCache.set(cacheKey, map);
  }
  return map;
}

function safeParseJsonObj(raw: string | null | undefined): Record<string, any> | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function applyMirrorEventsOnHost(
  targetHostUrl: string,
  events: MirrorOutboxEvent[]
): Promise<{
  applied: number;
  skipped: number;
  touchedTables: string[];
  errors: Array<{ id: number; table: string; error: string }>;
}> {
  let applied = 0;
  let skipped = 0;
  const touchedSet = new Set<string>();
  const errors: Array<{ id: number; table: string; error: string }> = [];
  const identityTouched = new Set<string>();

  for (const ev of events) {
    const tableName = String(ev.table_name || '').replace(/[^a-zA-Z0-9_]/g, '').toLowerCase();
    const meta = PG_TABLE_MAP.get(tableName);
    if (!meta) {
      skipped++;
      continue;
    }

    const pkObj = safeParseJsonObj(ev.pk_json);
    const pkKeys = pkObj ? Object.keys(pkObj).filter((k) => pkObj[k] !== undefined && pkObj[k] !== null) : [];
    if (pkKeys.length === 0) {
      skipped++;
      continue;
    }

    try {
      if (ev.op === 'DELETE') {
        const whereClause = pkKeys
          .map((k) => `"${k.replace(/"/g, '')}"::text = ${escapePgLiteral(String(pkObj![k]))}`)
          .join(' AND ');
        const sql = `DELETE FROM "${tableName}" USING (SELECT set_config('app.mirror_apply', '1', true)) AS _cfg WHERE ${whereClause};`;
        await pgQueryOnHost(targetHostUrl, sql, [], { timeoutMs: 12000, retries: 1 });
        applied++;
        touchedSet.add(tableName);
        continue;
      }

      const rowObj = safeParseJsonObj(ev.row_json);
      if (!rowObj) {
        skipped++;
        continue;
      }

      const colTypes = await getHostColumnTypesMap(targetHostUrl, tableName);
      const validCols = Array.from(
        Object.keys(rowObj).filter((c) => colTypes.size === 0 || colTypes.has(c))
      );
      if (validCols.length === 0) {
        skipped++;
        continue;
      }

      const isIdentity = IDENTITY_TABLES.has(tableName);
      const quotedCols = validCols.map((c) => `"${c.replace(/"/g, '')}"`).join(', ');
      const valuesList = validCols
        .map((c) => escapePgLiteral(coerceValueForPgColumn(rowObj[c], colTypes.get(c))))
        .join(', ');
      const pkList = pkKeys.map((p) => `"${p.replace(/"/g, '')}"`).join(', ');
      const nonPk = validCols.filter((c) => !pkKeys.includes(c));

      const conflictClause =
        nonPk.length > 0
          ? `ON CONFLICT (${pkList}) DO UPDATE SET ${nonPk
              .map((c) => `"${c.replace(/"/g, '')}" = EXCLUDED."${c.replace(/"/g, '')}"`)
              .join(', ')}`
          : `ON CONFLICT (${pkList}) DO NOTHING`;

      const overriding = isIdentity ? 'OVERRIDING SYSTEM VALUE ' : '';
      const sql = `BEGIN; SET LOCAL app.mirror_apply = '1'; INSERT INTO "${tableName}" (${quotedCols}) ${overriding}VALUES (${valuesList}) ${conflictClause}; COMMIT;`;

      await pgQueryOnHost(targetHostUrl, sql, [], { timeoutMs: 15000, retries: 1 });
      if (isIdentity) identityTouched.add(tableName);
      applied++;
      touchedSet.add(tableName);
    } catch (err: any) {
      errors.push({
        id: Number(ev.id || 0),
        table: tableName,
        error: err?.message || String(err)
      });
    }
  }

  for (const idTbl of identityTouched) {
    await pgQueryOnHost(
      targetHostUrl,
      `SELECT setval(pg_get_serial_sequence('${idTbl}', 'id'), COALESCE((SELECT MAX(id) FROM "${idTbl}"), 1))`,
      [],
      { timeoutMs: 8000, retries: 0 }
    ).catch(() => null);
  }

  return {
    applied,
    skipped,
    touchedTables: Array.from(touchedSet),
    errors
  };
}

export async function bootstrapMirrorSnapshot(
  sourceHostUrl: string,
  targetHostUrl: string,
  options?: {
    tables?: string[];
    replaceExisting?: boolean;
  }
): Promise<{
  success: boolean;
  sourceNode: string;
  targetNode: string;
  tablesMigrated: number;
  rowsMigrated: number;
  perTable: Record<string, number>;
  errors: string[];
}> {
  const sourceNode = getHostNodeId(sourceHostUrl);
  const targetNode = getHostNodeId(targetHostUrl);
  const errors: string[] = [];
  const perTable: Record<string, number> = {};
  let tablesMigrated = 0;
  let rowsMigrated = 0;

  // 1. Ensure full 67-table schema & extended columns on target before inserting
  await ensurePostgresSchemaInCloud(targetHostUrl);
  // 2. Ensure outbox + loop-guarded capture triggers on both source and target
  await ensureMirrorInfrastructureOnHost(targetHostUrl);
  await ensureMirrorInfrastructureOnHost(sourceHostUrl).catch(() => null);

  const filterSet =
    options?.tables && options.tables.length > 0
      ? new Set(options.tables.map((t) => t.toLowerCase()))
      : null;

  const orderedTables = [...MIRROR_SYNCED_TABLES]
    .filter((t) => !filterSet || filterSet.has(t.name.toLowerCase()))
    .sort((a, b) => getMirrorTablePriority(a.name) - getMirrorTablePriority(b.name));

  if (options?.replaceExisting) {
    for (const tbl of [...orderedTables].reverse()) {
      await pgQueryOnHost(
        targetHostUrl,
        `BEGIN; SET LOCAL app.mirror_apply = '1'; DELETE FROM "${tbl.name}"; COMMIT;`,
        [],
        { timeoutMs: 15000, retries: 1 }
      ).catch(() => null);
    }
  }

  for (const tbl of orderedTables) {
    try {
      const srcRes = await pgQueryOnHost(sourceHostUrl, `SELECT * FROM "${tbl.name}"`, [], {
        timeoutMs: 25000,
        retries: 1
      });
      const rows = srcRes.rows || [];
      if (rows.length === 0) {
        perTable[tbl.name] = 0;
        continue;
      }

      const colTypes = await getHostColumnTypesMap(targetHostUrl, tbl.name);
      const validColsSet = colTypes.size > 0 ? new Set(colTypes.keys()) : null;
      const isIdentity = IDENTITY_TABLES.has(tbl.name);

      const unionCols = Array.from(
        rows.reduce<Set<string>>((set, r) => {
          Object.keys(r || {}).forEach((k) => {
            if (!validColsSet || validColsSet.has(k)) set.add(k);
          });
          return set;
        }, new Set<string>())
      );

      if (unionCols.length === 0) continue;

      const quotedCols = unionCols.map((c) => `"${c.replace(/"/g, '')}"`).join(', ');
      const pkList = tbl.pk.map((p) => `"${p}"`).join(', ');
      const nonPk = unionCols.filter((c) => !tbl.pk.includes(c));
      const conflictClause =
        nonPk.length > 0
          ? `ON CONFLICT (${pkList}) DO UPDATE SET ${nonPk.map((c) => `"${c}" = EXCLUDED."${c}"`).join(', ')}`
          : `ON CONFLICT (${pkList}) DO NOTHING`;
      const overriding = isIdentity && unionCols.includes('id') ? 'OVERRIDING SYSTEM VALUE ' : '';

      const chunkSize = 50;
      let tblCount = 0;
      for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize);
        const valuesBlock = chunk
          .map((row) => {
            const vals = unionCols.map((col) =>
              escapePgLiteral(coerceValueForPgColumn(row?.[col], colTypes.get(col)))
            );
            return `(${vals.join(', ')})`;
          })
          .join(', ');

        const sql = `BEGIN; SET LOCAL app.mirror_apply = '1'; INSERT INTO "${tbl.name}" (${quotedCols}) ${overriding}VALUES ${valuesBlock} ${conflictClause}; COMMIT;`;
        await pgQueryOnHost(targetHostUrl, sql, [], { timeoutMs: 25000, retries: 2 });
        tblCount += chunk.length;
      }

      if (isIdentity && unionCols.includes('id')) {
        await pgQueryOnHost(
          targetHostUrl,
          `SELECT setval(pg_get_serial_sequence('${tbl.name}', 'id'), COALESCE((SELECT MAX(id) FROM "${tbl.name}"), 1))`,
          [],
          { timeoutMs: 8000, retries: 0 }
        ).catch(() => null);
      }

      perTable[tbl.name] = tblCount;
      rowsMigrated += tblCount;
      tablesMigrated++;
    } catch (err: any) {
      errors.push(`${tbl.name}: ${err?.message || err}`);
    }
  }

  const nowIso = new Date().toISOString();
  await pgQueryOnHost(
    targetHostUrl,
    `INSERT INTO ${MIRROR_STATE_TABLE} (node_id, peer_url, last_full_sync_at, last_sync_at, updated_at)
     VALUES ($1, $2, $3, $3, $3)
     ON CONFLICT (node_id) DO UPDATE SET
       peer_url = EXCLUDED.peer_url,
       last_full_sync_at = EXCLUDED.last_full_sync_at,
       last_sync_at = EXCLUDED.last_sync_at,
       updated_at = EXCLUDED.updated_at`,
    [targetNode, sourceHostUrl, nowIso],
    { timeoutMs: 8000, retries: 0 }
  ).catch(() => null);

  return {
    success: errors.length === 0,
    sourceNode,
    targetNode,
    tablesMigrated,
    rowsMigrated,
    perTable,
    errors
  };
}
