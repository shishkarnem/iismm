import crypto from 'crypto';
import { pgQueryOnHost } from '../client/pgHttpClient';
import {
  MIRROR_PROTALK_DB_URL,
  PRIMARY_PROTALK_DB_URL,
  PROTALK_DB_CONFIG,
  resolveMirrorNodeId
} from '../client/protalkConfig';
import { PG_TABLES } from '../schema/tableDefinitions';

export const MIRROR_OUTBOX_TABLE = '_mirror_sync_outbox';
export const MIRROR_STATE_TABLE = '_mirror_sync_state';

/**
 * Ephemeral / node-local tables excluded from cross-cluster trigger capture
 * to prevent circular feedback loops or local lock collisions.
 */
export const MIRROR_EXCLUDED_TABLES = new Set<string>([
  MIRROR_OUTBOX_TABLE,
  MIRROR_STATE_TABLE,
  'logs',
  'telegram_publish_dedup'
]);

export const MIRROR_SYNCED_TABLES = PG_TABLES.filter(
  (t) => !MIRROR_EXCLUDED_TABLES.has(t.name.toLowerCase())
);

export function getMirrorTablePriority(tableName: string): number {
  const t = tableName.toLowerCase();
  if (t === 'file_folders') return 0;
  if (t === 'file_storage') return 1;
  if (t === 'file_folder_relations') return 2;
  if (t === 'users') return 3;
  if (t === 'channels') return 4;
  return 10;
}

export interface MirrorOutboxEvent {
  id: number;
  table_name: string;
  op: 'INSERT' | 'UPDATE' | 'DELETE';
  pk_json: string;
  row_json: string | null;
  source_node: string;
  changed_at: string;
  attempts: number;
  synced_at: string;
  last_error: string;
}

export function getActiveHostUrl(): string {
  return PROTALK_DB_CONFIG.baseUrl;
}

export function getPeerHostUrl(): string {
  return PROTALK_DB_CONFIG.mirrorBaseUrl;
}

export function getHostNodeId(hostUrl: string): 'db1' | 'db2' {
  return resolveMirrorNodeId(hostUrl);
}

export function getAllClusterHosts(): Array<{ nodeId: 'db1' | 'db2'; url: string }> {
  return [
    { nodeId: 'db1', url: PRIMARY_PROTALK_DB_URL },
    { nodeId: 'db2', url: MIRROR_PROTALK_DB_URL }
  ];
}

export function deriveFallbackMirrorSecret(): string {
  const seed = `${PROTALK_DB_CONFIG.database}:${PROTALK_DB_CONFIG.userId}:iismm_mirror_v1`;
  return crypto.createHash('sha256').update(seed).digest('hex');
}

let cachedMirrorSecret = '';

export async function getOrInitMirrorSyncSecret(preferredHostUrl?: string): Promise<string> {
  if (cachedMirrorSecret) return cachedMirrorSecret;
  const host = preferredHostUrl || PROTALK_DB_CONFIG.baseUrl;
  try {
    const res = await pgQueryOnHost<{ setting_value: string }>(
      host,
      `SELECT setting_value FROM app_settings WHERE setting_key = 'mirror_sync_secret' LIMIT 1`,
      [],
      { timeoutMs: 8000, retries: 1 }
    );
    const existing = String(res.rows?.[0]?.setting_value || '').trim();
    if (existing) {
      cachedMirrorSecret = existing;
      return existing;
    }
    const generated = crypto.randomBytes(24).toString('hex');
    await pgQueryOnHost(
      host,
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES ('mirror_sync_secret', $1, $2)
       ON CONFLICT (setting_key) DO NOTHING`,
      [generated, new Date().toISOString()],
      { timeoutMs: 8000, retries: 1 }
    );
    const verify = await pgQueryOnHost<{ setting_value: string }>(
      host,
      `SELECT setting_value FROM app_settings WHERE setting_key = 'mirror_sync_secret' LIMIT 1`,
      [],
      { timeoutMs: 8000, retries: 1 }
    );
    cachedMirrorSecret = String(verify.rows?.[0]?.setting_value || generated).trim();
    return cachedMirrorSecret;
  } catch {
    return deriveFallbackMirrorSecret();
  }
}

export async function probeHostReachability(
  hostUrl: string,
  timeoutMs: number = 5000
): Promise<{ reachable: boolean; latencyMs: number; error?: string }> {
  const started = Date.now();
  try {
    await pgQueryOnHost(hostUrl, `SELECT 1 AS ok`, [], { timeoutMs, retries: 0 });
    return { reachable: true, latencyMs: Date.now() - started };
  } catch (err: any) {
    return {
      reachable: false,
      latencyMs: Date.now() - started,
      error: err?.message || String(err)
    };
  }
}
