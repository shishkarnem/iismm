import fs from 'fs';
import http from 'http';
import https from 'https';
import FormData from 'form-data';
import { assertSafeExternalUrl } from '../vk/media/vkVideoProbe';

export type S3TtlOption = '1h' | '3d' | '7d' | '30d';
export type S3StorageNode = 's01' | 's02';

export const S3_TEMP_ENDPOINT = 'https://file.pro-talk.ru/s3f';
export const S3_TEMP_TTL: S3TtlOption = '1h';
export const S3_BACKUP_TTL: S3TtlOption = '3d';
export const TG_SAFE_VIDEO_MAX_BYTES = 19 * 1024 * 1024;
export const TG_SAFE_VIDEO_TARGET_MB = 18.5;
export const AUTO_COMPRESS_MAX_DURATION_SEC = 300; // 5 minutes
export const AUTO_COMPRESS_MAX_INPUT_BYTES = 250 * 1024 * 1024; // input cap before compressing down to <=19 MB

const ALLOWED_TTLS: ReadonlySet<string> = new Set(['1h', '3d', '7d', '30d']);
const STORAGE_ORDER: readonly S3StorageNode[] = ['s01', 's02'];

export interface S3TtlUploadResult {
  url: string;
  storage: S3StorageNode;
  key: string;
  expiresHuman: string;
  ttlSeconds: number;
  ttl: S3TtlOption;
}

export function normalizeS3Ttl(raw: unknown, fallback: S3TtlOption = S3_TEMP_TTL): S3TtlOption {
  const val = String(raw || '').trim().toLowerCase();
  if (ALLOWED_TTLS.has(val)) return val as S3TtlOption;
  return fallback;
}

function defaultTtlSeconds(ttl: S3TtlOption): number {
  switch (ttl) {
    case '1h':
      return 3600;
    case '3d':
      return 3 * 86400;
    case '7d':
      return 7 * 86400;
    case '30d':
      return 30 * 86400;
  }
}

function defaultExpiresHuman(ttl: S3TtlOption): string {
  switch (ttl) {
    case '1h':
      return 'через 1 час';
    case '3d':
      return 'через 3 дня';
    case '7d':
      return 'через 7 дней';
    case '30d':
      return 'через 30 дней';
  }
}

function postFormDataStream(
  endpointUrl: string,
  form: FormData,
  timeoutMs = 240_000
): Promise<{ statusCode: number; bodyText: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(endpointUrl);
    const transport = parsed.protocol === 'https:' ? https : http;
    const headers = form.getHeaders();

    const req = transport.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'POST',
        headers,
        timeout: timeoutMs
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode || 0,
            bodyText: Buffer.concat(chunks).toString('utf8')
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Превышено время ожидания загрузки в S3 (${Math.round(timeoutMs / 1000)} сек).`));
    });
    req.on('error', (err) => reject(err));

    form.on('error', (err) => {
      req.destroy(err);
      reject(err);
    });

    form.pipe(req);
  });
}

function parseS3UploadResponse(
  statusCode: number,
  bodyText: string,
  storage: S3StorageNode,
  ttl: S3TtlOption
): S3TtlUploadResult {
  let json: any = null;
  try {
    json = bodyText ? JSON.parse(bodyText) : null;
  } catch {
    json = null;
  }

  const url = String(json?.url || json?.file_url || json?.data?.url || '').trim();
  if (statusCode < 200 || statusCode >= 300 || !url) {
    const detail = json?.error || json?.message || (statusCode ? `HTTP ${statusCode}` : 'пустой ответ');
    throw new Error(`Ошибка загрузки в S3 (${storage}): ${String(detail).slice(0, 180)}`);
  }

  return {
    url,
    storage: (json?.storage === 's02' ? 's02' : storage) as S3StorageNode,
    key: String(json?.key || ''),
    expiresHuman: String(json?.expires_human || defaultExpiresHuman(ttl)),
    ttlSeconds: Number(json?.ttl_seconds || defaultTtlSeconds(ttl)),
    ttl
  };
}

/**
 * Streams a local file from disk to ProTalk S3 TTL storage (/s3f).
 * Always requires an explicit TTL so temporary files are never stored permanently by mistake.
 */
export async function uploadFileToS3Ttl(params: {
  filePath: string;
  filename: string;
  mimeType?: string;
  ttl: S3TtlOption;
  preferredStorage?: S3StorageNode;
}): Promise<S3TtlUploadResult> {
  const safeTtl = normalizeS3Ttl(params.ttl, S3_TEMP_TTL);
  const stat = await fs.promises.stat(params.filePath);
  if (!stat.isFile() || stat.size <= 0) {
    throw new Error('Файл для временной загрузки пуст или не найден.');
  }

  const safeFilename = String(params.filename || 'file.bin').replace(/[^a-zA-Z0-9._-]/g, '_') || 'file.bin';
  const mimeType = params.mimeType || 'application/octet-stream';
  const sizeMb = stat.size / (1024 * 1024);
  const timeoutMs = Math.min(480_000, Math.max(60_000, 45_000 + Math.ceil(sizeMb * 2500)));

  const nodes: S3StorageNode[] = params.preferredStorage === 's02' ? ['s02', 's01'] : [...STORAGE_ORDER];
  let lastErr: Error | null = null;

  for (const node of nodes) {
    try {
      const form = new FormData();
      form.append('ttl', safeTtl);
      form.append('storage', node);
      form.append('file', fs.createReadStream(params.filePath), {
        filename: safeFilename,
        contentType: mimeType,
        knownLength: stat.size
      });
      const res = await postFormDataStream(S3_TEMP_ENDPOINT, form, timeoutMs);
      return parseS3UploadResponse(res.statusCode, res.bodyText, node, safeTtl);
    } catch (err: any) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr || new Error('Не удалось загрузить файл во временное хранилище S3.');
}

/**
 * Uploads an in-memory Buffer to ProTalk S3 TTL storage (/s3f) with explicit mandatory TTL.
 */
export async function uploadBufferToS3Ttl(params: {
  buffer: Buffer;
  filename: string;
  mimeType?: string;
  ttl: S3TtlOption;
  preferredStorage?: S3StorageNode;
}): Promise<S3TtlUploadResult> {
  const safeTtl = normalizeS3Ttl(params.ttl, S3_TEMP_TTL);
  if (!params.buffer || params.buffer.length === 0) {
    throw new Error('Буфер для временной загрузки пуст.');
  }

  const safeFilename = String(params.filename || 'file.bin').replace(/[^a-zA-Z0-9._-]/g, '_') || 'file.bin';
  const mimeType = params.mimeType || 'application/octet-stream';
  const sizeMb = params.buffer.length / (1024 * 1024);
  const timeoutMs = Math.min(360_000, Math.max(60_000, 45_000 + Math.ceil(sizeMb * 3000)));

  const nodes: S3StorageNode[] = params.preferredStorage === 's02' ? ['s02', 's01'] : [...STORAGE_ORDER];
  let lastErr: Error | null = null;

  for (const node of nodes) {
    try {
      const form = new FormData();
      form.append('ttl', safeTtl);
      form.append('storage', node);
      form.append('file', params.buffer, {
        filename: safeFilename,
        contentType: mimeType,
        knownLength: params.buffer.length
      });
      const res = await postFormDataStream(S3_TEMP_ENDPOINT, form, timeoutMs);
      return parseS3UploadResponse(res.statusCode, res.bodyText, node, safeTtl);
    } catch (err: any) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr || new Error('Не удалось загрузить данные во временное хранилище S3.');
}

/**
 * Mirrors an external http/https URL into ProTalk S3 TTL storage (/s3f) with explicit mandatory TTL.
 */
export async function uploadUrlToS3Ttl(params: {
  sourceUrl: string;
  ttl: S3TtlOption;
  preferredStorage?: S3StorageNode;
}): Promise<S3TtlUploadResult> {
  const parsed = assertSafeExternalUrl(params.sourceUrl);
  const safeTtl = normalizeS3Ttl(params.ttl, S3_TEMP_TTL);

  const nodes: S3StorageNode[] = params.preferredStorage === 's02' ? ['s02', 's01'] : [...STORAGE_ORDER];
  let lastErr: Error | null = null;

  for (const node of nodes) {
    try {
      const form = new FormData();
      form.append('url', parsed.toString());
      form.append('ttl', safeTtl);
      form.append('storage', node);
      const res = await postFormDataStream(S3_TEMP_ENDPOINT, form, 180_000);
      return parseS3UploadResponse(res.statusCode, res.bodyText, node, safeTtl);
    } catch (err: any) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr || new Error('Не удалось сохранить внешнюю ссылку во временное хранилище S3.');
}

/**
 * Detects temporary ProTalk S3 TTL URLs (/s3f/) that must never be stored permanently
 * or passed into AI models.
 */
export function isTemporaryS3Url(rawUrl: unknown): boolean {
  const value = String(rawUrl || '').trim().toLowerCase();
  if (!value) return false;
  return value.includes('file.pro-talk.ru/s3f/') || /\/s3f\/[a-z0-9]/i.test(value);
}

/**
 * Blocks temporary /s3f/ links (and oversized originals) from being passed to AI models.
 */
export function assertSafeForAiMediaUrl(rawUrl: string): void {
  if (isTemporaryS3Url(rawUrl)) {
    throw new Error(
      'Временные ссылки S3 (/s3f/) нельзя передавать в нейросеть. Используйте постоянную ссылку на сжатую копию до 19 МБ.'
    );
  }
}

/**
 * Strips any accidental temporary /s3f/ URLs from outgoing AI text prompts so large originals
 * are never fetched or processed by AI models.
 */
export function stripTemporaryS3UrlsFromText(text: string): string {
  if (!text || !text.toLowerCase().includes('/s3f/')) return text;
  return text.replace(/https?:\/\/file\.pro-talk\.ru\/s3f\/[^\s"'<>)\]]+/gi, '[временная ссылка скрыта]');
}
