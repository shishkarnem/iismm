const DEFAULT_PROTALK_USER_ID = 'recTWyxN1GrSPlSxc';
const DEFAULT_PROTALK_UPLOAD_TOKEN =
  'YGNcVnFsW1lhalh3GH0rBkQgeRQzDS4ZBFAzayQnKgEJcCFwdSdKASYfHRQHPRQYaGtdWGtjUgVvAH9YAmk';

export const PRIMARY_PROTALK_DB_URL = 'https://db.pro-talk.ru';
export const MIRROR_PROTALK_DB_URL = 'https://db2.pro-talk.ru';

function normalizeOriginUrl(rawUrl: string, fallback: string): string {
  const raw = (rawUrl || '').trim();
  if (!raw) return fallback;
  try {
    const parsed = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    return parsed.origin;
  } catch {
    return raw.replace(/\/api\/.*$/i, '').replace(/\/+$/, '') || fallback;
  }
}

export function isGoogleAiStudioEnvironment(): boolean {
  const explicit = (process.env.PROTALK_USE_MIRROR || '').trim().toLowerCase();
  if (explicit === '1' || explicit === 'true') return true;
  if (explicit === '0' || explicit === 'false') return false;

  const kService = (process.env.K_SERVICE || '').trim().toLowerCase();
  const appUrl = (process.env.APP_URL || '').trim().toLowerCase();
  if (kService.startsWith('ais-dev-') || kService.startsWith('ais-pre-')) {
    return true;
  }
  if (/^https?:\/\/ais-(dev|pre)-[a-z0-9-]+\..*\.run\.app/.test(appUrl)) {
    return true;
  }
  return false;
}

function resolveProTalkUserId(): string {
  const raw = (process.env.PROTALK_DB_USER_ID || '').trim();
  if (!raw) return DEFAULT_PROTALK_USER_ID;
  if (raw.startsWith('rec')) return raw;
  if (raw.startsWith('eyJ')) {
    try {
      const decoded = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
      if (decoded?.ruid && String(decoded.ruid).startsWith('rec')) {
        return String(decoded.ruid).trim();
      }
    } catch {
      // Fallback to default
    }
    return DEFAULT_PROTALK_USER_ID;
  }
  return DEFAULT_PROTALK_USER_ID;
}

function resolveProTalkBaseUrl(): string {
  const raw = (process.env.PROTALK_DB_BASE_URL || '').trim();
  const forcePrimary = (process.env.PROTALK_FORCE_PRIMARY || '').trim() === '1';
  const normalized = raw ? normalizeOriginUrl(raw, PRIMARY_PROTALK_DB_URL) : '';

  if (isGoogleAiStudioEnvironment() && !forcePrimary) {
    if (!normalized || normalized === PRIMARY_PROTALK_DB_URL) {
      return MIRROR_PROTALK_DB_URL;
    }
    return normalized;
  }

  return normalized || PRIMARY_PROTALK_DB_URL;
}

function resolveProTalkMirrorBaseUrl(activeBaseUrl: string): string {
  const raw = (process.env.PROTALK_DB_MIRROR_URL || '').trim();
  if (raw) {
    const normalized = normalizeOriginUrl(raw, MIRROR_PROTALK_DB_URL);
    if (normalized !== activeBaseUrl) {
      return normalized;
    }
  }
  return activeBaseUrl === MIRROR_PROTALK_DB_URL ? PRIMARY_PROTALK_DB_URL : MIRROR_PROTALK_DB_URL;
}

export function resolveMirrorNodeId(baseUrl: string): 'db1' | 'db2' {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    if (host.startsWith('db2.') || host.includes('db2.pro-talk')) return 'db2';
  } catch {
    if (baseUrl.includes('db2.pro-talk')) return 'db2';
  }
  return 'db1';
}

export const PROTALK_DB_CONFIG = {
  get database(): string {
    return (process.env.PROTALK_DB_NAME || '').trim() || 'iismm2';
  },
  get userId(): string {
    return resolveProTalkUserId();
  },
  get baseUrl(): string {
    return resolveProTalkBaseUrl();
  },
  get mirrorBaseUrl(): string {
    return resolveProTalkMirrorBaseUrl(resolveProTalkBaseUrl());
  },
  get nodeId(): 'db1' | 'db2' {
    return resolveMirrorNodeId(resolveProTalkBaseUrl());
  },
  get peerNodeId(): 'db1' | 'db2' {
    return resolveMirrorNodeId(resolveProTalkBaseUrl()) === 'db1' ? 'db2' : 'db1';
  },
  get isAiStudioRuntime(): boolean {
    return isGoogleAiStudioEnvironment();
  },
  get tgfUploadUrl(): string {
    return (process.env.PROTALK_TGF_URL || '').trim() || 'https://file.pro-talk.ru/tgf';
  },
  get defaultTgfUploadToken(): string {
    return (process.env.PROTALK_UPLOAD_TOKEN || '').trim() || DEFAULT_PROTALK_UPLOAD_TOKEN;
  },
  get telegramProxyBase(): string {
    return ((process.env.TELEGRAM_PROXY_BASE_URL || '').trim() || 'https://eu1.account.dialog.ai.atiks.org').replace(
      /\/+$/,
      ''
    );
  },
  telegramDirectBase: 'https://eu1.account.dialog.ai.atiks.org'
};

export function getProTalkDbHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'X-User-Id': PROTALK_DB_CONFIG.userId,
    ...(extra || {})
  };
}

export function getProTalkQueryUrl(baseUrl?: string): string {
  const origin = normalizeOriginUrl(baseUrl || PROTALK_DB_CONFIG.baseUrl, PROTALK_DB_CONFIG.baseUrl);
  return `${origin}/api/proxy/query`;
}

export function getProTalkMcpUrl(baseUrl?: string): string {
  const origin = normalizeOriginUrl(baseUrl || PROTALK_DB_CONFIG.baseUrl, PROTALK_DB_CONFIG.baseUrl);
  return `${origin}/api/databases/${PROTALK_DB_CONFIG.database}/mcp`;
}

export function getProTalkDbApiUrl(subPath: string, baseUrl?: string): string {
  const clean = subPath.replace(/^\/+/, '');
  const origin = normalizeOriginUrl(baseUrl || PROTALK_DB_CONFIG.baseUrl, PROTALK_DB_CONFIG.baseUrl);
  return `${origin}/api/databases/${PROTALK_DB_CONFIG.database}/${clean}`;
}
