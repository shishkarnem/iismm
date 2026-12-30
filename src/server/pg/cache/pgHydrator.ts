import type { IMemoryDb } from 'pg-mem';
import { pgQuery } from '../client/pgHttpClient';
import { PG_TABLES } from '../schema/tableDefinitions';

export function escapePgLiteral(val: any): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : 'NULL';
  }
  if (val instanceof Date) {
    return `'${val.toISOString().replace(/'/g, "''")}'`;
  }
  if (typeof val === 'object') {
    const json = JSON.stringify(val).replace(/'/g, "''");
    return `'${json}'`;
  }
  const str = String(val).replace(/\0/g, '').replace(/'/g, "''");
  return `'${str}'`;
}

export function interpolatePgParams(sql: string, params: any[] = []): string {
  if (!params || params.length === 0) return sql;
  return sql.replace(/\$(\d+)\b/g, (match, numStr) => {
    const idx = parseInt(numStr, 10) - 1;
    if (idx < 0 || idx >= params.length) return match;
    return escapePgLiteral(params[idx]);
  });
}

/**
 * Core tables hydrated first in Phase 1 so auth (/api/auth/login), profile (/api/users/me),
 * channels, and tariffs respond within ~2-3 seconds after server boot instead of waiting
 * for tens of thousands of external Telegram/mailing archive rows.
 */
export const CORE_HYDRATION_TABLES: readonly string[] = [
  'users',
  'app_settings',
  'tarifs',
  'system_configs',
  'channels',
  'channel_branding_settings',
  'user_subscriptions',
  'user_onboarding_tour',
  'teams',
  'crosspost_channels'
];

const PAGE_SIZE = 100;
const PAGE_CONCURRENCY = 6;

async function fetchTableRowsParallel(tableName: string): Promise<any[]> {
  // Fast count probe avoids unnecessary roundtrips on empty tables and enables parallel paging.
  let totalCount = NaN;
  try {
    const countRes = await pgQuery<{ cnt: number | string }>(
      `SELECT COUNT(*)::int AS cnt FROM "${tableName}"`,
      [],
      { safeMode: false }
    );
    totalCount = Number(countRes.rows?.[0]?.cnt ?? NaN);
  } catch {
    totalCount = NaN;
  }

  if (Number.isFinite(totalCount) && totalCount === 0) {
    return [];
  }

  if (Number.isFinite(totalCount) && totalCount > 0 && totalCount <= PAGE_SIZE) {
    try {
      const singleRes = await pgQuery(
        `SELECT * FROM "${tableName}" LIMIT ${PAGE_SIZE}`,
        [],
        { safeMode: false }
      );
      return singleRes.rows || [];
    } catch {
      // Fall through to general fallback below
    }
  }

  if (Number.isFinite(totalCount) && totalCount > PAGE_SIZE) {
    try {
      const pageCount = Math.ceil(totalCount / PAGE_SIZE);
      const offsets: number[] = [];
      for (let p = 0; p < pageCount; p++) {
        offsets.push(p * PAGE_SIZE);
      }

      const rows: any[] = [];
      let lastBatchLength = 0;
      for (let i = 0; i < offsets.length; i += PAGE_CONCURRENCY) {
        const chunkOffsets = offsets.slice(i, i + PAGE_CONCURRENCY);
        const pages = await Promise.all(
          chunkOffsets.map((offset) =>
            pgQuery(
              `SELECT * FROM "${tableName}" ORDER BY ctid LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
              [],
              { safeMode: false }
            )
          )
        );
        for (const pageRes of pages) {
          const batch = pageRes.rows || [];
          rows.push(...batch);
          lastBatchLength = batch.length;
        }
      }

      // Catch any rows inserted concurrently after the initial COUNT(*) snapshot
      if (lastBatchLength === PAGE_SIZE) {
        let extraOffset = pageCount * PAGE_SIZE;
        while (true) {
          const extraRes = await pgQuery(
            `SELECT * FROM "${tableName}" ORDER BY ctid LIMIT ${PAGE_SIZE} OFFSET ${extraOffset}`,
            [],
            { safeMode: false }
          );
          const extraBatch = extraRes.rows || [];
          rows.push(...extraBatch);
          if (extraBatch.length < PAGE_SIZE) break;
          extraOffset += PAGE_SIZE;
        }
      }

      return rows;
    } catch {
      // Fall through to serial/simple fallback below
    }
  }

  // Serial fallback if COUNT(*) or parallel paging is unavailable
  const rows: any[] = [];
  try {
    let offset = 0;
    while (true) {
      const pageRes = await pgQuery(
        `SELECT * FROM "${tableName}" ORDER BY ctid LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
        [],
        { safeMode: false }
      );
      const batch = pageRes.rows || [];
      rows.push(...batch);
      if (batch.length < PAGE_SIZE) {
        break;
      }
      offset += PAGE_SIZE;
    }
    return rows;
  } catch {
    const res = await pgQuery(`SELECT * FROM "${tableName}"`, [], { safeMode: false });
    return res.rows || [];
  }
}

/**
 * Hydrates a single table in pg-mem directly from ProTalk PostgreSQL (iismm2).
 */
export async function hydrateSingleTableFromCloud(memDb: IMemoryDb, tableName: string): Promise<number> {
  const rows = await fetchTableRowsParallel(tableName);

  memDb.public.none(`DELETE FROM "${tableName}";`);
  if (rows.length === 0) return 0;

  let memTable: any = null;
  try {
    memTable = memDb.public.getTable(tableName, true);
  } catch {}
  const validColSet = memTable ? new Set(memTable.columns.map((c: any) => c.id)) : null;
  const cols = validColSet ? Object.keys(rows[0]).filter((c) => validColSet.has(c)) : Object.keys(rows[0]);
  if (cols.length === 0) return 0;
  const quotedCols = cols.map((c) => `"${c.replace(/"/g, '')}"`).join(', ');

  // Insert in chunks of 100 rows for speed
  const chunkSize = 100;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const valuesSql = chunk
      .map((row) => `(${cols.map((c) => escapePgLiteral(row[c])).join(', ')})`)
      .join(', ');
    memDb.public.none(`INSERT INTO "${tableName}" (${quotedCols}) VALUES ${valuesSql} ON CONFLICT DO NOTHING;`);
  }

  // Advance sequence on identity tables so local inserts never collide with existing IDs
  if (tableName === 'file_folders' || tableName === 'file_storage') {
    try {
      const maxId = rows.reduce((acc, r) => Math.max(acc, Number(r.id) || 0), 0);
      if (maxId > 0) {
        const tbl = (memDb.public as any).getTable(tableName, true);
        if (tbl && tbl.serialsId) {
          const currentMap = (memDb as any).data.getMap(tbl.serialsId) || new Map();
          (memDb as any).data.set(tbl.serialsId, currentMap.set('id', maxId));
        }
      }
    } catch {
      // Ignore if table metadata unavailable
    }
  }

  return rows.length;
}

/**
 * Phase 1: Hydrates core auth/profile/channel tables in parallel for fast startup readiness.
 */
export async function hydrateCoreTablesFromCloud(
  memDb: IMemoryDb,
  tableNames: readonly string[] = CORE_HYDRATION_TABLES
): Promise<{
  tablesLoaded: number;
  totalRows: number;
  loadedNames: Set<string>;
}> {
  const validNames = new Set(PG_TABLES.map((t) => t.name));
  const targetNames = tableNames.filter((name) => validNames.has(name));
  const loadedNames = new Set<string>();

  const counts = await Promise.all(
    targetNames.map(async (name) => {
      try {
        const c = await hydrateSingleTableFromCloud(memDb, name);
        loadedNames.add(name);
        return c;
      } catch (err: any) {
        console.warn(`[PostgreSQL Hydrator] Warning hydrating core table ${name}: ${err?.message || err}`);
        return 0;
      }
    })
  );

  return {
    tablesLoaded: loadedNames.size,
    totalRows: counts.reduce((a, b) => a + b, 0),
    loadedNames
  };
}

/**
 * Phase 2: Hydrates remaining tables in parallel batches, preserving file_folders before file_storage.
 */
export async function hydrateRemainingTablesFromCloud(
  memDb: IMemoryDb,
  skipTableNames: Set<string> = new Set()
): Promise<{
  tablesLoaded: number;
  totalRows: number;
}> {
  let totalRows = 0;
  let tablesLoaded = 0;

  // 1. Hydrate file_folders first, then file_storage (FK parent -> child)
  if (!skipTableNames.has('file_folders')) {
    try {
      totalRows += await hydrateSingleTableFromCloud(memDb, 'file_folders');
      tablesLoaded++;
    } catch (err) {
      console.warn('[PostgreSQL Hydrator] Warning hydrating file_folders:', err);
    }
  }

  if (!skipTableNames.has('file_storage')) {
    try {
      totalRows += await hydrateSingleTableFromCloud(memDb, 'file_storage');
      tablesLoaded++;
    } catch (err) {
      console.warn('[PostgreSQL Hydrator] Warning hydrating file_storage:', err);
    }
  }

  // 2. Hydrate remaining tables in parallel batches of 8
  const others = PG_TABLES.filter(
    (t) =>
      t.name !== 'file_folders' &&
      t.name !== 'file_storage' &&
      !skipTableNames.has(t.name)
  );
  const batchSize = 8;

  for (let i = 0; i < others.length; i += batchSize) {
    const slice = others.slice(i, i + batchSize);
    const counts = await Promise.all(
      slice.map(async (tbl) => {
        try {
          const c = await hydrateSingleTableFromCloud(memDb, tbl.name);
          tablesLoaded++;
          return c;
        } catch (err: any) {
          console.warn(`[PostgreSQL Hydrator] Warning hydrating ${tbl.name}: ${err?.message || err}`);
          return 0;
        }
      })
    );
    totalRows += counts.reduce((a, b) => a + b, 0);
  }

  return { tablesLoaded, totalRows };
}

/**
 * Hydrates all tables from ProTalk PostgreSQL (iismm2) into pg-mem in parallel batches.
 * Order ensures file_folders loads before file_storage due to foreign key reference.
 */
export async function hydrateAllTablesFromCloud(memDb: IMemoryDb): Promise<{
  tablesLoaded: number;
  totalRows: number;
}> {
  return hydrateRemainingTablesFromCloud(memDb, new Set());
}

