import dns from 'dns';
import {
  MIRROR_PROTALK_DB_URL,
  PROTALK_DB_CONFIG,
  getProTalkDbHeaders,
  getProTalkMcpUrl,
  getProTalkQueryUrl
} from './protalkConfig';

// Prefer IPv4 to prevent Node 22 undici dual-stack AAAA ConnectTimeoutError
try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // Ignore if unsupported in runtime
}

export interface PgQueryResult<T = Record<string, any>> {
  rows: T[];
  rowCount: number;
  fields?: Array<{ name: string; dataTypeID?: number }>;
}

export interface PgQueryOptions {
  safeMode?: boolean;
  retries?: number;
  timeoutMs?: number;
}

const hostTransportMode = new Map<string, 'proxy' | 'mcp'>([
  [MIRROR_PROTALK_DB_URL, 'mcp']
]);

function cleanHostOrigin(baseUrl: string): string {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return baseUrl.replace(/\/+$/, '');
  }
}

export function normalizePgParams(params?: unknown[]): any[] {
  if (!params || !Array.isArray(params)) return [];
  return params.map((val) => {
    if (val === undefined) return null;
    if (val === null) return null;
    if (val instanceof Date) return val.toISOString();
    if (typeof val === 'boolean') return val;
    if (typeof val === 'object' && !Buffer.isBuffer(val)) {
      return JSON.stringify(val);
    }
    return val;
  });
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isNonRetryableSqlError(msg: string, pgCode?: string): boolean {
  if (pgCode && !['53300', '57P01', '08006', '08003', '40001'].includes(String(pgCode))) {
    return true;
  }
  return /HTTP 40[0134]|Admin privileges required|does not exist|syntax error|violates|duplicate key/i.test(msg);
}

async function executeViaMcpOnHost<T = Record<string, any>>(
  origin: string,
  query: string,
  serializedParams: any[],
  options?: PgQueryOptions
): Promise<PgQueryResult<T>> {
  const maxRetries = options?.retries ?? 3;
  const timeoutMs = options?.timeoutMs ?? 25000;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(getProTalkMcpUrl(origin), {
        method: 'POST',
        headers: getProTalkDbHeaders(),
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now() + attempt,
          method: 'tools/call',
          params: {
            name: 'execute_sql',
            arguments: {
              query,
              params: serializedParams
            }
          }
        }),
        signal: controller.signal
      });
      clearTimeout(timer);

      const rawText = await response.text();
      let parsed: any = null;
      try {
        parsed = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(`Invalid JSON from ProTalk MCP (${response.status}): ${rawText.slice(0, 240)}`);
      }

      if (!response.ok || parsed?.error) {
        const msg = parsed?.error?.message || parsed?.error || `HTTP ${response.status}`;
        const err = new Error(`PostgreSQL ProTalk Error: ${msg}`);
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          throw err;
        }
        if (isNonRetryableSqlError(msg)) {
          throw err;
        }
        lastError = err;
      } else {
        const contentText = parsed?.result?.content?.[0]?.text;
        let payloadObj: any = {};
        if (typeof contentText === 'string' && contentText.trim()) {
          try {
            payloadObj = JSON.parse(contentText);
          } catch {
            payloadObj = {};
          }
        }
        if (payloadObj?.error) {
          const err = new Error(`PostgreSQL ProTalk Error: ${payloadObj.error}`);
          if (isNonRetryableSqlError(payloadObj.error)) {
            throw err;
          }
          lastError = err;
        } else {
          const rows = Array.isArray(payloadObj?.rows) ? payloadObj.rows : [];
          const rowCount = typeof payloadObj?.rowCount === 'number' ? payloadObj.rowCount : rows.length;
          return {
            rows,
            rowCount,
            fields: payloadObj?.fields
          };
        }
      }
    } catch (err: any) {
      clearTimeout(timer);
      lastError = err instanceof Error ? err : new Error(String(err));
      if (isNonRetryableSqlError(lastError.message, err?.pgCode)) {
        throw lastError;
      }
    }

    if (attempt < maxRetries) {
      await sleep(300 * (attempt + 1));
    }
  }

  throw lastError || new Error(`Failed to execute MCP PostgreSQL query on ${origin}`);
}

export async function pgQueryOnHost<T = Record<string, any>>(
  baseUrl: string,
  query: string,
  params: unknown[] = [],
  options?: PgQueryOptions
): Promise<PgQueryResult<T>> {
  const origin = cleanHostOrigin(baseUrl || PROTALK_DB_CONFIG.baseUrl);
  const serializedParams = normalizePgParams(params);
  const preferredMode = hostTransportMode.get(origin) || 'proxy';

  if (preferredMode === 'mcp') {
    return executeViaMcpOnHost<T>(origin, query, serializedParams, options);
  }

  const safeMode = options?.safeMode ?? false;
  const maxRetries = options?.retries ?? 3;
  const timeoutMs = options?.timeoutMs ?? 25000;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(getProTalkQueryUrl(origin), {
        method: 'POST',
        headers: getProTalkDbHeaders(),
        body: JSON.stringify({
          database: PROTALK_DB_CONFIG.database,
          query,
          params: serializedParams,
          safeMode
        }),
        signal: controller.signal
      });
      clearTimeout(timer);

      const rawText = await response.text();
      let parsed: any = null;
      try {
        parsed = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(`Invalid JSON from ProTalk PostgreSQL (${response.status}): ${rawText.slice(0, 240)}`);
      }

      if (!response.ok || parsed?.error) {
        const msg = parsed?.error || `HTTP ${response.status}`;
        const code = parsed?.code ? ` [${parsed.code}]` : '';

        if (safeMode && /admin privileges required|forbidden|proxy access denied/i.test(msg)) {
          return pgQueryOnHost<T>(origin, query, params, { ...options, safeMode: false });
        }
        if (/proxy access denied/i.test(msg)) {
          hostTransportMode.set(origin, 'mcp');
          return executeViaMcpOnHost<T>(origin, query, serializedParams, options);
        }

        const err = new Error(`PostgreSQL ProTalk Error${code}: ${msg}`);
        (err as any).pgCode = parsed?.code;
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          throw err;
        }
        lastError = err;
      } else {
        const rows = Array.isArray(parsed?.rows) ? parsed.rows : [];
        const rowCount = typeof parsed?.rowCount === 'number' ? parsed.rowCount : rows.length;
        return {
          rows,
          rowCount,
          fields: parsed?.fields
        };
      }
    } catch (err: any) {
      clearTimeout(timer);
      lastError = err instanceof Error ? err : new Error(String(err));
      if (isNonRetryableSqlError(lastError.message, err?.pgCode)) {
        throw lastError;
      }
    }

    if (attempt < maxRetries) {
      await sleep(300 * (attempt + 1));
    }
  }

  throw lastError || new Error('Failed to execute PostgreSQL query');
}

export async function pgQuery<T = Record<string, any>>(
  query: string,
  params: unknown[] = [],
  options?: PgQueryOptions
): Promise<PgQueryResult<T>> {
  return pgQueryOnHost<T>(PROTALK_DB_CONFIG.baseUrl, query, params, options);
}

export async function callProTalkMcpTool<T = any>(
  toolName: string,
  args: Record<string, any> = {},
  baseUrl?: string
): Promise<T> {
  const response = await fetch(getProTalkMcpUrl(baseUrl), {
    method: 'POST',
    headers: getProTalkDbHeaders(),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: {
        name: toolName,
        arguments: args
      }
    })
  });

  const data = await response.json();
  if (data?.error) {
    throw new Error(`MCP Tool ${toolName} Error: ${data.error.message || JSON.stringify(data.error)}`);
  }
  return data?.result as T;
}
