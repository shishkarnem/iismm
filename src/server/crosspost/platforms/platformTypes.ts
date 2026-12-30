import crypto from 'crypto';
import net from 'net';

export type CrosspostPlatform = 'discord' | 'okru' | 'pinterest' | 'max' | 'aggregator';

export interface CrosspostChannelConfig {
  // Discord
  discordMode?: 'webhook' | 'bot';
  discordChannelId?: string;
  discordUsername?: string;
  discordAvatarUrl?: string;
  // Odnoklassniki (OK.ru)
  okGroupId?: string;
  okAppKey?: string;
  // Pinterest
  pinterestBoardId?: string;
  pinterestUseSandbox?: boolean;
  // MAX (future self-employment/IP/OOO)
  maxChatId?: string;
  // Generic API Aggregator
  aggregatorMethod?: 'POST' | 'PUT';
  aggregatorAuthType?: 'bearer' | 'x_api_key' | 'custom_header' | 'none';
  aggregatorAuthHeader?: string;
  aggregatorTargetPlatforms?: string[];
  aggregatorPingMode?: 'post_ping' | 'head_check';
}

export interface CrosspostChannelRecord {
  id: string;
  userId: string;
  platform: CrosspostPlatform;
  name: string;
  endpointUrl: string;
  secretTokenEncrypted: string;
  configJson: string;
  status: 'active' | 'error' | 'pending' | 'future';
  lastCheckMessage: string;
  lastCheckedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface SafeCrosspostChannelView {
  id: string;
  userId: string;
  platform: CrosspostPlatform;
  name: string;
  endpointHint: string;
  hasSecret: boolean;
  secretHint: string;
  config: CrosspostChannelConfig;
  status: 'active' | 'error' | 'pending' | 'future';
  lastCheckMessage: string;
  lastCheckedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrosspostJobRecord {
  id: string;
  userId: string;
  postId: string;
  channelId: string;
  channelName: string;
  platform: CrosspostPlatform;
  status: 'pending' | 'published' | 'failed';
  title: string;
  formattedText: string;
  mediaUrlsJson: string;
  externalPostId: string;
  externalPostUrl: string;
  errorText: string;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  publishedAt: string;
}

export interface CrosspostPayload {
  postId?: string;
  title?: string;
  text: string;
  mediaUrls: string[];
  linkUrl?: string;
}

export interface CrosspostValidationResult {
  ok: boolean;
  message: string;
  resolvedMeta?: Partial<CrosspostChannelConfig> & { resolvedName?: string };
}

export interface CrosspostPublishResult {
  ok: boolean;
  externalPostId?: string;
  externalPostUrl?: string;
  error?: string;
  warning?: string;
}

export interface CrosspostAdapter {
  platform: CrosspostPlatform;
  validate: (channel: CrosspostChannelRecord, secret: string, config: CrosspostChannelConfig) => Promise<CrosspostValidationResult>;
  publish: (channel: CrosspostChannelRecord, secret: string, config: CrosspostChannelConfig, payload: CrosspostPayload) => Promise<CrosspostPublishResult>;
}

// Ephemeral fallback key only when neither DB nor env key is configured (never written to disk).
const RUNTIME_FALLBACK_KEY = crypto.randomBytes(32);

interface KeyProviderResult {
  activeKey: string;
  previousKeys: string[];
}

let externalKeyProvider: (() => KeyProviderResult) | null = null;

export function registerCrosspostEncryptionKeyProvider(fn: () => KeyProviderResult): void {
  externalKeyProvider = fn;
}

function deriveAesKey(raw: string): Buffer | null {
  const clean = String(raw || '').trim();
  if (clean.length < 16) return null;
  return crypto.createHash('sha256').update(clean).digest();
}

function getActiveCipherKey(): Buffer {
  if (externalKeyProvider) {
    const provided = externalKeyProvider();
    const derived = deriveAesKey(provided.activeKey);
    if (derived) return derived;
  }
  const envDerived = deriveAesKey(String(process.env.CROSSPOST_ENCRYPTION_KEY || process.env.SESSION_SECRET || ''));
  return envDerived || RUNTIME_FALLBACK_KEY;
}

function getDecryptCipherCandidates(): Buffer[] {
  const candidates: Buffer[] = [];
  const pushUnique = (buf: Buffer | null) => {
    if (!buf) return;
    if (!candidates.some((c) => c.equals(buf))) candidates.push(buf);
  };
  if (externalKeyProvider) {
    const provided = externalKeyProvider();
    pushUnique(deriveAesKey(provided.activeKey));
    for (const prev of provided.previousKeys || []) {
      pushUnique(deriveAesKey(prev));
    }
  }
  pushUnique(deriveAesKey(String(process.env.CROSSPOST_ENCRYPTION_KEY || '')));
  pushUnique(deriveAesKey(String(process.env.SESSION_SECRET || '')));
  pushUnique(RUNTIME_FALLBACK_KEY);
  return candidates;
}

export function encryptChannelSecret(plain: string): string {
  const value = String(plain || '').trim();
  if (!value) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getActiveCipherKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptChannelSecret(stored: string): string {
  const raw = String(stored || '').trim();
  if (!raw) return '';
  if (!raw.startsWith('v1:')) return raw;
  const parts = raw.split(':');
  if (parts.length !== 4) return '';
  const iv = Buffer.from(parts[1], 'hex');
  const tag = Buffer.from(parts[2], 'hex');
  const encrypted = Buffer.from(parts[3], 'hex');
  for (const key of getDecryptCipherCandidates()) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    } catch {
      // Try next candidate key
    }
  }
  return '';
}

export function buildSecretHint(hasSecret: boolean, rawOrEncrypted?: string): string {
  if (!hasSecret) return 'Не указан';
  let dec = rawOrEncrypted ? decryptChannelSecret(rawOrEncrypted) : '';
  if (dec && dec.startsWith('{')) {
    try {
      const parsed = JSON.parse(dec);
      dec = String(parsed?.accessToken || '');
    } catch {}
  }
  if (dec && dec.length >= 6) {
    return `Сохранён (...${dec.slice(-4)})`;
  }
  return 'Сохранён (зашифрован)';
}

export function buildEndpointHint(platform: CrosspostPlatform, url: string): string {
  const clean = String(url || '').trim();
  if (!clean) {
    if (platform === 'okru') return 'api.ok.ru';
    if (platform === 'pinterest') return 'api.pinterest.com/v5';
    if (platform === 'max') return 'platform-api2.max.ru';
    return '';
  }
  try {
    const parsed = new URL(clean);
    if (platform === 'discord' && parsed.pathname.includes('/webhooks/')) {
      const segs = parsed.pathname.split('/').filter(Boolean);
      const id = segs[segs.indexOf('webhooks') + 1] || '';
      return `${parsed.host}/api/webhooks/${id}/***`;
    }
    return `${parsed.host}${parsed.pathname.length > 36 ? parsed.pathname.slice(0, 36) + '…' : parsed.pathname}`;
  } catch {
    return '';
  }
}

export function parseChannelConfig(jsonStr: string): CrosspostChannelConfig {
  try {
    const parsed = JSON.parse(jsonStr || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function isPrivateOrReservedIp(hostname: string): boolean {
  const lower = String(hostname || '').toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }
  const ipType = net.isIP(lower);
  if (ipType === 4) {
    const octets = lower.split('.').map(Number);
    if (octets.some((n) => Number.isNaN(n))) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (ipType === 6) {
    if (lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(lower.slice(7));
    }
  }
  return false;
}

export function validateExternalHttpUrl(
  rawUrl: string,
  options?: { allowedHosts?: string[]; requireHttps?: boolean }
): { ok: boolean; normalized?: string; error?: string } {
  const clean = String(rawUrl || '').trim();
  if (!clean) return { ok: false, error: 'URL не указан' };
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    return { ok: false, error: 'Некорректный формат URL' };
  }
  if (parsed.protocol !== 'https:' && (options?.requireHttps || parsed.protocol !== 'http:')) {
    return { ok: false, error: options?.requireHttps ? 'Разрешён только HTTPS-адрес' : 'Разрешены только HTTP/HTTPS-адреса' };
  }
  if (isPrivateOrReservedIp(parsed.hostname)) {
    return { ok: false, error: 'Локальные и внутренние адреса запрещены по соображениям безопасности' };
  }
  if (options?.allowedHosts && options.allowedHosts.length > 0) {
    const host = parsed.hostname.toLowerCase();
    const matched = options.allowedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
    if (!matched) {
      return { ok: false, error: `Ожидается адрес на домене: ${options.allowedHosts.join(', ')}` };
    }
  }
  return { ok: true, normalized: parsed.toString() };
}

export function formatPostTextForPlatform(
  platform: CrosspostPlatform,
  rawText: string,
  title?: string,
  linkUrl?: string
): string {
  let text = String(rawText || '').replace(/\r\n/g, '\n');

  // Remove custom Telegram Rich wrapper tags cleanly
  text = text
    .replace(/<\/?(?:tg-collage|tg-slideshow|tg-spoiler|tg-blockquote|callout|details|summary)[^>]*>/gi, '')
    .replace(/<tg-emoji[^>]*>(.*?)<\/tg-emoji>/gi, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .trim();

  if (platform === 'okru' || platform === 'pinterest') {
    // Convert markdown markers into crisp plain text for OK.ru and Pinterest
    text = text
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1 ($2)')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1');
  }

  const parts: string[] = [];
  const cleanTitle = String(title || '').trim();
  if (cleanTitle && !text.startsWith(cleanTitle)) {
    parts.push(platform === 'discord' ? `**${cleanTitle}**` : cleanTitle);
  }
  if (text) parts.push(text);
  const cleanLink = String(linkUrl || '').trim();
  if (cleanLink && /^https?:\/\//i.test(cleanLink) && !text.includes(cleanLink)) {
    parts.push(cleanLink);
  }

  const joined = parts.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  if (platform === 'pinterest' && joined.length > 800) {
    return `${joined.slice(0, 795).trimEnd()}…`;
  }
  if (platform === 'max' && joined.length > 3950) {
    return `${joined.slice(0, 3940).trimEnd()}…`;
  }
  return joined;
}

export function splitTextIntoChunks(text: string, maxLen: number): string[] {
  const clean = String(text || '').trim();
  if (!clean) return [''];
  if (clean.length <= maxLen) return [clean];

  const chunks: string[] = [];
  let remaining = clean;
  while (remaining.length > maxLen) {
    let cut = remaining.lastIndexOf('\n\n', maxLen);
    if (cut < Math.floor(maxLen * 0.4)) cut = remaining.lastIndexOf('\n', maxLen);
    if (cut < Math.floor(maxLen * 0.4)) cut = remaining.lastIndexOf(' ', maxLen);
    if (cut < Math.floor(maxLen * 0.3)) cut = maxLen;
    chunks.push(remaining.slice(0, cut).trimEnd());
    remaining = remaining.slice(cut).trimStart();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

export async function safeFetchExternalMediaBuffer(
  rawUrl: string,
  maxBytes = 8 * 1024 * 1024
): Promise<{ ok: boolean; buffer?: Buffer; contentType?: string; filename?: string }> {
  const check = validateExternalHttpUrl(rawUrl);
  if (!check.ok || !check.normalized) return { ok: false };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(check.normalized, { signal: controller.signal, redirect: 'follow' });
    clearTimeout(timer);
    if (!res.ok) return { ok: false };
    const ct = res.headers.get('content-type') || 'application/octet-stream';
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0 || arr.byteLength > maxBytes) return { ok: false };
    const urlPath = new URL(check.normalized).pathname;
    const baseName = urlPath.split('/').pop() || 'media.jpg';
    const filename = /^[A-Za-z0-9._-]{1,80}$/.test(baseName) ? baseName : 'media.jpg';
    return { ok: true, buffer: Buffer.from(arr), contentType: ct.split(';')[0].trim(), filename };
  } catch {
    return { ok: false };
  }
}
