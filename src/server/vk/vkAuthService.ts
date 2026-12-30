import crypto from 'crypto';
import { getVkServerConfig } from './vkConfig';
import {
  getCachedVkReadResponse,
  setCachedVkReadResponse,
  waitVkLaneRateLimit
} from './limits/vkProtection';
import {
  VkAccountRow,
  getVkAccount,
  getVkOAuthStateRow,
  saveVkOAuthStateRow,
  updateVkOAuthStateStatus,
  updateVkTokens,
  upsertVkAccount,
  upsertVkTargetsFromSync,
  parseScopeList
} from './vkDb';

interface PendingVkOAuthState {
  userId: string;
  codeVerifier: string;
  nonceHash: string;
  redirectUri: string;
  origin: string;
  expiresAt: number;
}

export interface VkOAuthCallbackResult {
  vkUserId: string;
  fullName: string;
  scopes: string;
}

const STATE_TTL_MS = 10 * 60 * 1000;
const REPLAY_GRACE_MS = 60 * 1000;
const MAX_PENDING_STATES = 1000;

const globalStore = globalThis as typeof globalThis & {
  __vkOauthStates?: Map<string, PendingVkOAuthState>;
  __vkRefreshLocks?: Map<string, Promise<string | null>>;
  __vkCallbackLocks?: Map<string, Promise<VkOAuthCallbackResult>>;
};

const pendingStates = (globalStore.__vkOauthStates ??= new Map<string, PendingVkOAuthState>());
const refreshLocks = (globalStore.__vkRefreshLocks ??= new Map<string, Promise<string | null>>());
const callbackLocks = (globalStore.__vkCallbackLocks ??= new Map<string, Promise<VkOAuthCallbackResult>>());

function pruneExpiredStates(): void {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size > MAX_PENDING_STATES) {
    const firstKey = pendingStates.keys().next().value;
    if (!firstKey) break;
    pendingStates.delete(firstKey);
  }
}

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function sha256Hex(val: string): string {
  return crypto.createHash('sha256').update(val, 'utf8').digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Picks a safe redirect URI matching the configured production domains
 * (`iismm.ru`, `iismm.online`) or `process.env.APP_URL` in preview.
 */
export function resolveVkRedirectUri(configuredUrls: string[], requestOriginHint?: string): {
  redirectUri: string;
  origin: string;
} {
  const hint = String(requestOriginHint || '').trim().replace(/\/+$/, '');
  const appUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');

  // Check exact match with configured production redirect URLs first
  if (hint) {
    const matched = configuredUrls.find((u) => {
      try {
        return new URL(u).origin.toLowerCase() === new URL(hint).origin.toLowerCase();
      } catch {
        return false;
      }
    });
    if (matched) {
      return { redirectUri: matched, origin: new URL(matched).origin };
    }
  }

  // In AI Studio preview / runtime container, prefer APP_URL if configured
  if (appUrl && /^https?:\/\//i.test(appUrl)) {
    const matchedApp = configuredUrls.find((u) => {
      try {
        return new URL(u).origin.toLowerCase() === new URL(appUrl).origin.toLowerCase();
      } catch {
        return false;
      }
    });
    if (matchedApp) {
      return { redirectUri: matchedApp, origin: new URL(matchedApp).origin };
    }
    return {
      redirectUri: `${appUrl}/api/vk/oauth/callback`,
      origin: new URL(appUrl).origin
    };
  }

  const fallback = configuredUrls[0] || 'https://iismm.ru/api/vk/oauth/callback';
  return { redirectUri: fallback, origin: new URL(fallback).origin };
}

export async function createVkAuthUrl(params: {
  userId: string;
  requestOriginHint?: string;
  callbackMode?: 'postmessage' | 'redirect';
}): Promise<{
  url: string;
  nonce: string;
  redirectUri: string;
  state: string;
  appId: string;
  scope: string;
  origin: string;
}> {
  pruneExpiredStates();
  const cfg = await getVkServerConfig();
  if (!cfg.appId) {
    throw new Error('VK ID не настроен: отсутствует vk_app_id в настройках базы данных.');
  }

  const { redirectUri, origin } = resolveVkRedirectUri(cfg.redirectUrls, params.requestOriginHint);
  const state = base64Url(crypto.randomBytes(24));
  const nonce = base64Url(crypto.randomBytes(24));
  const codeVerifier = base64Url(crypto.randomBytes(48));
  const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());

  const stateData: PendingVkOAuthState = {
    userId: String(params.userId),
    codeVerifier,
    nonceHash: sha256Hex(nonce),
    redirectUri,
    origin,
    expiresAt: Date.now() + STATE_TTL_MS
  };

  pendingStates.set(state, stateData);
  await saveVkOAuthStateRow({
    state,
    ...stateData
  }).catch((err) => {
    console.warn('[vkAuthService] Could not persist OAuth state to PG (using memory fallback):', err instanceof Error ? err.message : String(err));
  });

  // Request basic profile scopes + all 14 extended scopes enabled in VK ID cabinet
  const scope =
    'vkid.personal_info email phone groups wall photos video docs stories stats market friends status pages notifications notes';
  const authUrl = new URL('https://id.vk.ru/authorize');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', cfg.appId);
  authUrl.searchParams.set('app_id', cfg.appId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('scope', scope);

  // Use VK ID Web SDK postMessage callback mode by default so id.vk.ru sends
  // { code, device_id, state } directly to window.opener without redirecting
  // through reverse proxies that block percent-encoded query strings.
  if (params.callbackMode !== 'redirect' && origin) {
    authUrl.searchParams.set('origin', origin);
    authUrl.searchParams.set('sdk_type', 'vkid');
    authUrl.searchParams.set('v', '2.6.12');
  }

  return {
    url: authUrl.toString(),
    nonce,
    redirectUri,
    state,
    appId: cfg.appId,
    scope,
    origin
  };
}

export async function consumeVkOAuthState(
  state: string,
  nonceCookie?: string
): Promise<{
  stateData: PendingVkOAuthState | null;
  alreadyDone?: VkOAuthCallbackResult;
  reason?: 'missing' | 'expired' | 'nonce_mismatch';
}> {
  pruneExpiredStates();

  // Check PostgreSQL first so restarts/multi-worker deployments work seamlessly
  const dbRow = await getVkOAuthStateRow(state).catch(() => null);
  const memEntry = pendingStates.get(state) || null;

  if (!dbRow && !memEntry) {
    console.warn('[vkAuthService] OAuth state not found in PG or memory.');
    return { stateData: null, reason: 'missing' };
  }

  // Idempotent replay: if a double-click / SW retry / proxy retry hits callback after success
  if (dbRow && dbRow.status === 'done' && dbRow.result_json) {
    try {
      const parsed = JSON.parse(dbRow.result_json) as VkOAuthCallbackResult;
      if (parsed?.vkUserId) {
        return { stateData: null, alreadyDone: parsed };
      }
    } catch {
      // fall through
    }
  }

  const entry: PendingVkOAuthState = dbRow
    ? {
        userId: dbRow.user_id,
        codeVerifier: dbRow.code_verifier,
        nonceHash: dbRow.nonce_hash,
        redirectUri: dbRow.redirect_uri,
        origin: dbRow.origin,
        expiresAt: Number(dbRow.expires_at || 0)
      }
    : (memEntry as PendingVkOAuthState);

  if (entry.expiresAt <= Date.now()) {
    pendingStates.delete(state);
    return { stateData: null, reason: 'expired' };
  }

  // Enforce browser-bound CSRF cookie match when cookie was delivered
  if (nonceCookie && !safeEqualHex(sha256Hex(nonceCookie), entry.nonceHash)) {
    console.warn('[vkAuthService] OAuth nonce cookie mismatch (possible stale cookie from parallel tab).');
    return { stateData: null, reason: 'nonce_mismatch' };
  }

  return { stateData: entry };
}

/**
 * Deduplicates simultaneous callback requests for the same `state` (double-click,
 * browser prefetch, or Service Worker retry) and persists the completion result
 * for a short grace window so the popup always sees the real outcome.
 */
export async function completeVkOAuthCallback(params: {
  state: string;
  code: string;
  deviceId: string;
  stateData: PendingVkOAuthState;
}): Promise<VkOAuthCallbackResult> {
  const existing = callbackLocks.get(params.state);
  if (existing) return existing;

  const job = (async (): Promise<VkOAuthCallbackResult> => {
    await updateVkOAuthStateStatus(
      params.state,
      'processing',
      '',
      Date.now() + REPLAY_GRACE_MS
    ).catch(() => null);

    try {
      const result = await exchangeVkAuthorizationCode({
        code: params.code,
        deviceId: params.deviceId,
        stateData: params.stateData
      });
      pendingStates.delete(params.state);
      await updateVkOAuthStateStatus(
        params.state,
        'done',
        JSON.stringify(result),
        Date.now() + REPLAY_GRACE_MS
      ).catch(() => null);
      return result;
    } catch (err) {
      pendingStates.delete(params.state);
      await updateVkOAuthStateStatus(
        params.state,
        'error',
        '',
        Date.now() + 10_000
      ).catch(() => null);
      throw err;
    } finally {
      callbackLocks.delete(params.state);
    }
  })();

  callbackLocks.set(params.state, job);
  return job;
}

export async function exchangeVkAuthorizationCode(params: {
  code: string;
  deviceId: string;
  stateData: PendingVkOAuthState;
}): Promise<{ vkUserId: string; fullName: string; scopes: string }> {
  const cfg = await getVkServerConfig();
  if (!cfg.appId) {
    throw new Error('Отсутствует vk_app_id в базе данных.');
  }

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    code_verifier: params.stateData.codeVerifier,
    client_id: cfg.appId,
    redirect_uri: params.stateData.redirectUri
  });
  if (params.deviceId) {
    body.set('device_id', params.deviceId);
  }
  if (cfg.clientSecret) {
    body.set('client_secret', cfg.clientSecret);
  }

  const tokenRes = await fetch('https://id.vk.ru/oauth2/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000)
  });
  const tokenData = await tokenRes.json().catch(() => ({} as any));
  if (!tokenRes.ok || !tokenData?.access_token) {
    const errText = tokenData?.error_description || tokenData?.error || `HTTP ${tokenRes.status}`;
    throw new Error(`Ошибка обмена кода VK ID: ${errText}`);
  }

  const accessToken = String(tokenData.access_token);
  const refreshToken = String(tokenData.refresh_token || '');
  const expiresInSec = Math.max(60, Number(tokenData.expires_in || 3600));
  const expiresAt = Date.now() + expiresInSec * 1000;
  const grantedScope = String(tokenData.scope || '');
  const vkUserId = String(tokenData.user_id || '');

  // Fetch user profile details from VK ID user_info endpoint
  let firstName = '';
  let lastName = '';
  let avatarUrl = '';
  let email = '';
  let resolvedVkUserId = vkUserId;

  try {
    const infoBody = new URLSearchParams({
      client_id: cfg.appId,
      access_token: accessToken
    });
    const infoRes = await fetch('https://id.vk.ru/oauth2/user_info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: infoBody.toString(),
      signal: AbortSignal.timeout(10_000)
    });
    const infoJson = await infoRes.json().catch(() => ({} as any));
    const u = infoJson?.user;
    if (u) {
      resolvedVkUserId = String(u.user_id || resolvedVkUserId);
      firstName = String(u.first_name || '').trim();
      lastName = String(u.last_name || '').trim();
      avatarUrl = String(u.avatar || '').trim();
      email = String(u.email || '').trim();
    }
  } catch {
    // Non-fatal: basic token still stored
  }

  if (!resolvedVkUserId) {
    throw new Error('VK ID не вернул идентификатор пользователя.');
  }

  const fullName = [firstName, lastName].filter(Boolean).join(' ').trim() || `Пользователь VK #${resolvedVkUserId}`;

  await upsertVkAccount({
    userId: params.stateData.userId,
    vkUserId: resolvedVkUserId,
    fullName,
    firstName,
    lastName,
    avatarUrl,
    email,
    accessToken,
    refreshToken,
    deviceId: params.deviceId || '',
    expiresAt,
    scopes: grantedScope
  });

  // Immediately seed personal page target so the callback responds in ~1s instead of hanging
  await upsertVkTargetsFromSync(params.stateData.userId, resolvedVkUserId, [
    {
      targetType: 'user',
      ownerId: resolvedVkUserId,
      groupId: null,
      name: fullName,
      screenName: `id${resolvedVkUserId}`,
      avatarUrl,
      role: 'Личная страница'
    }
  ]).catch(() => null);

  // Sync administered communities asynchronously right after responding
  void syncVkTargetsForUser(params.stateData.userId).catch(() => null);

  return { vkUserId: resolvedVkUserId, fullName, scopes: grantedScope };
}

/**
 * Thread-safe (mutex-locked) access token getter with single-use refresh_token rotation.
 * Prevents parallel cron jobs from double-spending the refresh_token and killing the VK session.
 */
export async function getValidVkAccessToken(
  userId: string,
  options?: { forceRefresh?: boolean }
): Promise<string | null> {
  const key = String(userId);
  const forceRefresh = Boolean(options?.forceRefresh);
  const acc = await getVkAccount(key);
  if (!acc || !acc.access_token) return null;

  // Still valid with 2-minute safety margin (unless caller explicitly requests refresh after error_code 5)
  if (!forceRefresh && Number(acc.expires_at || 0) > Date.now() + 120_000) {
    return acc.access_token;
  }

  if (!acc.refresh_token) {
    return acc.access_token;
  }

  const existingLock = refreshLocks.get(key);
  if (existingLock) return existingLock;

  const job = (async (): Promise<string | null> => {
    try {
      const freshAcc = await getVkAccount(key);
      if (!freshAcc) return null;
      if (!forceRefresh && Number(freshAcc.expires_at || 0) > Date.now() + 120_000) {
        return freshAcc.access_token;
      }
      if (!freshAcc.refresh_token) return freshAcc.access_token;

      const cfg = await getVkServerConfig();
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: freshAcc.refresh_token,
        client_id: cfg.appId
      });
      if (freshAcc.device_id) body.set('device_id', freshAcc.device_id);
      if (cfg.clientSecret) body.set('client_secret', cfg.clientSecret);
      body.set('state', base64Url(crypto.randomBytes(16)));

      const res = await fetch('https://id.vk.ru/oauth2/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(15_000)
      });
      const json = await res.json().catch(() => ({} as any));
      if (!res.ok || !json?.access_token) {
        console.warn('[vkAuthService] Token refresh rejected for user', key);
        return null;
      }

      const nextExpiresAt = Date.now() + Math.max(60, Number(json.expires_in || 3600)) * 1000;
      await updateVkTokens(
        key,
        String(json.access_token),
        String(json.refresh_token || ''),
        nextExpiresAt,
        String(json.device_id || freshAcc.device_id || ''),
        String(json.scope || '')
      );
      return String(json.access_token);
    } catch (err) {
      console.warn('[vkAuthService] Token refresh error:', err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      refreshLocks.delete(key);
    }
  })();

  refreshLocks.set(key, job);
  return job;
}

/**
 * Syncs personal page + administered/edited VK communities into `vk_targets`.
 * Gracefully preserves personal page if `groups` scope is awaiting VK moderation.
 */
export async function syncVkTargetsForUser(userId: string): Promise<{
  syncedCount: number;
  groupsScopeGranted: boolean;
  warning?: string;
}> {
  const acc: VkAccountRow | null = await getVkAccount(userId);
  if (!acc) {
    throw new Error('Аккаунт ВКонтакте не привязан.');
  }

  const items: Array<{
    targetType: 'user' | 'group';
    ownerId: string;
    groupId: string | null;
    name: string;
    screenName: string;
    avatarUrl: string;
    role: string;
  }> = [
    {
      targetType: 'user',
      ownerId: String(acc.vk_user_id),
      groupId: null,
      name: acc.full_name || `Личная страница (${acc.vk_user_id})`,
      screenName: `id${acc.vk_user_id}`,
      avatarUrl: acc.avatar_url || '',
      role: 'Личная страница'
    }
  ];

  const cfg = await getVkServerConfig();
  const token = await getValidVkAccessToken(userId);
  let groupsScopeGranted = parseScopeList(acc.scopes).includes('groups');
  let warning: string | undefined;

  if (token) {
    try {
      const cacheKey = `groups.get:${userId}`;
      let data = getCachedVkReadResponse<any>(cacheKey);
      if (!data) {
        await waitVkLaneRateLimit(userId, 'read');
        const apiUrl = new URL('https://api.vk.ru/method/groups.get');
        apiUrl.searchParams.set('access_token', token);
        apiUrl.searchParams.set('v', cfg.apiVersion || '5.199');
        apiUrl.searchParams.set('filter', 'admin,editor');
        apiUrl.searchParams.set('extended', '1');
        apiUrl.searchParams.set('count', '100');
        apiUrl.searchParams.set('fields', 'photo_100,photo_200,screen_name,type');

        const res = await fetch(apiUrl.toString(), { signal: AbortSignal.timeout(12_000) });
        data = await res.json().catch(() => ({} as any));
        if (!data?.error) setCachedVkReadResponse(cacheKey, data);
      }

      if (data?.error) {
        const code = Number(data.error?.error_code || 0);
        if (code === 15 || code === 7 || code === 27) {
          groupsScopeGranted = false;
          warning = 'Доступ к списку сообществ ожидает подтверждения от поддержки ВКонтакте.';
        } else {
          warning = data.error?.error_msg || `Ошибка VK API (${code})`;
        }
      } else if (Array.isArray(data?.response?.items)) {
        groupsScopeGranted = true;
        for (const g of data.response.items) {
          const gid = String(g.id || '').trim();
          if (!gid) continue;
          const typeLabel =
            g.type === 'page' ? 'Паблик' : g.type === 'event' ? 'Мероприятие' : 'Сообщество';
          items.push({
            targetType: 'group',
            ownerId: `-${gid}`,
            groupId: gid,
            name: String(g.name || `Сообщество ${gid}`),
            screenName: String(g.screen_name || `club${gid}`),
            avatarUrl: String(g.photo_200 || g.photo_100 || ''),
            role: typeLabel
          });
        }
      }
    } catch (err) {
      warning = err instanceof Error ? err.message : 'Не удалось загрузить сообщества ВКонтакте';
    }
  }

  await upsertVkTargetsFromSync(userId, acc.vk_user_id, items);
  return {
    syncedCount: items.length,
    groupsScopeGranted,
    ...(warning ? { warning } : {})
  };
}

export function parseVkCommunityIdentifier(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  // Remove URL prefix if pasted as https://vk.com/my_group or vk.ru/club12345
  let candidate = trimmed;
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const u = new URL(trimmed);
      candidate = u.pathname.replace(/^\/+|\/+$/g, '').split('/')[0] || '';
    } else {
      candidate = trimmed.replace(/^(vk\.com|vk\.ru|m\.vk\.com)\//i, '').replace(/^@+/, '').split(/[/?#]/)[0] || '';
    }
  } catch {
    candidate = trimmed.replace(/^@+/, '');
  }

  // Strip club/public/event prefix for pure numeric IDs
  const numMatch = candidate.match(/^(?:club|public|event)(\d+)$/i);
  if (numMatch) return numMatch[1];

  return candidate.replace(/[^a-zA-Z0-9._-]/g, '');
}

/**
 * Adds a VK community manually by link, screen name, or numeric ID.
 * Uses `vk_service_token` (or user token fallback) with `groups.getById`, which works
 * even before VK support approves extended `groups` OAuth scope.
 */
export async function addVkCommunityByLink(
  userId: string,
  rawInput: string
): Promise<{
  groupId: string;
  name: string;
  screenName: string;
  avatarUrl: string;
  role: string;
}> {
  const acc = await getVkAccount(userId);
  if (!acc) {
    throw new Error('Сначала привяжите свой профиль ВКонтакте.');
  }

  const identifier = parseVkCommunityIdentifier(rawInput);
  if (!identifier) {
    throw new Error('Укажите ссылку на сообщество (например, https://vk.com/my_group), короткое имя или числовой ID.');
  }

  const cfg = await getVkServerConfig();
  const userToken = await getValidVkAccessToken(userId);
  const serviceToken = cfg.serviceToken;

  let groupInfo: {
    groupId: string;
    name: string;
    screenName: string;
    avatarUrl: string;
    role: string;
  } | null = null;

  const tryLookup = async (token: string, laneKey: string): Promise<typeof groupInfo> => {
    if (!token) return null;
    const cacheKey = `groups.getById:${identifier.toLowerCase()}`;
    let data = getCachedVkReadResponse<any>(cacheKey);
    if (!data) {
      await waitVkLaneRateLimit(laneKey, 'read');
      const apiUrl = new URL('https://api.vk.ru/method/groups.getById');
      apiUrl.searchParams.set('access_token', token);
      apiUrl.searchParams.set('v', cfg.apiVersion || '5.199');
      apiUrl.searchParams.set('group_id', identifier);
      apiUrl.searchParams.set('fields', 'photo_100,photo_200,screen_name,type');

      const res = await fetch(apiUrl.toString(), { signal: AbortSignal.timeout(12_000) });
      data = await res.json().catch(() => ({} as any));
      if (!data?.error) setCachedVkReadResponse(cacheKey, data);
    }
    if (data?.error) return null;

    // VK API 5.199 returns { response: { groups: [...] } } or legacy { response: [...] }
    const arr = Array.isArray(data?.response?.groups)
      ? data.response.groups
      : Array.isArray(data?.response)
      ? data.response
      : [];
    const g = arr[0];
    if (!g?.id) return null;

    const gid = String(g.id).trim();
    const role =
      g.type === 'page' ? 'Паблик' : g.type === 'event' ? 'Мероприятие' : 'Сообщество';
    return {
      groupId: gid,
      name: String(g.name || `Сообщество ${gid}`),
      screenName: String(g.screen_name || `club${gid}`),
      avatarUrl: String(g.photo_200 || g.photo_100 || ''),
      role
    };
  };

  groupInfo =
    (await tryLookup(serviceToken, 'service')) ||
    (await tryLookup(userToken || '', userId));

  if (!groupInfo) {
    // Allow fallback when the user pasted a pure numeric group_id
    if (/^\d{4,}$/.test(identifier)) {
      groupInfo = {
        groupId: identifier,
        name: `Сообщество ${identifier}`,
        screenName: `club${identifier}`,
        avatarUrl: '',
        role: 'Сообщество'
      };
    } else {
      throw new Error(
        'Не удалось найти это сообщество ВКонтакте. Проверьте ссылку или укажите числовой ID группы (из адреса vk.com/club123456).'
      );
    }
  }

  await upsertVkTargetsFromSync(userId, acc.vk_user_id, [
    {
      targetType: 'group',
      ownerId: `-${groupInfo.groupId}`,
      groupId: groupInfo.groupId,
      name: groupInfo.name,
      screenName: groupInfo.screenName,
      avatarUrl: groupInfo.avatarUrl,
      role: groupInfo.role
    }
  ]);

  return groupInfo;
}
