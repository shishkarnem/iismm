export interface BastyonProfileInfo {
  address: string;
  handle: string;
  displayName: string;
  about: string;
  site: string;
  avatarUrl: string;
  subscribersCount: number;
  reputation: number;
  postCount: number;
  profileUrl: string;
  verifiedLive: boolean;
  nodeUsed: string;
}

export interface BastyonRemotePost {
  txid: string;
  caption: string;
  message: string;
  images: string[];
  tags: string[];
  lang: string;
  time: number;
  scoreSum: number;
  url: string;
}

export interface BastyonWebhookPublishResult {
  ok: boolean;
  txid?: string;
  url?: string;
  error?: string;
}

const PUBLIC_RPC_MIRRORS = [
  'https://1.pocketnet.app:8899/rpc-ex',
  'https://pocketnet.app/rpc/public',
  'https://bastyon.com/rpc/public'
];

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h === '::1' || h === '0.0.0.0' || h.endsWith('.local')) {
    return true;
  }
  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  }
  if (/^(fc|fd|fe80)/i.test(h)) return true;
  return false;
}

export function isSafeExternalHttpUrl(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (isPrivateOrLoopbackHost(u.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function isBastyonAddress(value: string): boolean {
  return /^P[1-9A-HJ-NP-Za-km-z]{25,36}$/.test(String(value || '').trim());
}

export function parseBastyonHandle(raw: string): { handle: string; address: string } {
  const clean = String(raw || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?(bastyon\.com|pocketnet\.app)\//i, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '')
    .replace(/^@/, '')
    .trim();

  if (isBastyonAddress(clean)) {
    return { handle: '', address: clean };
  }
  const safeHandle = clean.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 60);
  return { handle: safeHandle, address: '' };
}

export function buildBastyonProfileUrl(handle: string, address: string): string {
  const cleanHandle = String(handle || '').trim().replace(/^@/, '');
  if (cleanHandle) return `https://bastyon.com/${encodeURIComponent(cleanHandle)}`;
  if (address) return `https://bastyon.com/${encodeURIComponent(address)}`;
  return 'https://bastyon.com/';
}

export function buildBastyonPostUrl(txid: string): string {
  const clean = String(txid || '').trim();
  return clean ? `https://bastyon.com/post?s=${encodeURIComponent(clean)}` : 'https://bastyon.com/';
}

async function callPocketnetRpc(
  endpointUrl: string,
  method: string,
  params: any[],
  timeoutMs = 7000
): Promise<{ ok: boolean; data?: any; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'iismm',
        method,
        params
      }),
      signal: controller.signal
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const json: any = await res.json().catch(() => null);
    if (!json) return { ok: false, error: 'Некорректный JSON от ноды Bastyon' };
    if (json.error) {
      return {
        ok: false,
        error: String(json.error?.message || json.error || 'Ошибка RPC Bastyon')
      };
    }
    const payload = json.result ?? json.data ?? json;
    return { ok: true, data: payload };
  } catch (err: any) {
    return { ok: false, error: err?.name === 'AbortError' ? 'Таймаут ответа ноды Bastyon' : String(err?.message || 'Ошибка сети') };
  } finally {
    clearTimeout(timer);
  }
}

function getCandidateEndpoints(customRpcUrl?: string): string[] {
  const list: string[] = [];
  if (customRpcUrl && isSafeExternalHttpUrl(customRpcUrl)) {
    list.push(customRpcUrl.trim());
  }
  for (const m of PUBLIC_RPC_MIRRORS) {
    if (!list.includes(m)) list.push(m);
  }
  return list;
}

function extractFirstProfileObj(raw: any): any | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return raw[0] || null;
  if (Array.isArray(raw.data)) return raw.data[0] || null;
  if (raw.address || raw.name || raw.i) return raw;
  return null;
}

export async function lookupBastyonProfile(
  rawInput: string,
  customRpcUrl?: string
): Promise<{ ok: boolean; profile?: BastyonProfileInfo; error?: string }> {
  const parsed = parseBastyonHandle(rawInput);
  if (!parsed.handle && !parsed.address) {
    return { ok: false, error: 'Укажите имя канала, ссылку bastyon.com/... или адрес P...' };
  }

  const endpoints = getCandidateEndpoints(customRpcUrl);
  let resolvedAddress = parsed.address;
  let usedNode = '';
  let lastError = '';

  // Step 1: resolve username -> P... blockchain address if needed
  if (!resolvedAddress && parsed.handle) {
    for (const ep of endpoints) {
      const r = await callPocketnetRpc(ep, 'getuseraddress', [parsed.handle], 6500);
      if (r.ok && r.data) {
        const candidate =
          typeof r.data === 'string'
            ? r.data
            : Array.isArray(r.data)
            ? String(r.data[0]?.address || r.data[0] || '')
            : String(r.data.address || '');
        if (isBastyonAddress(candidate)) {
          resolvedAddress = candidate;
          usedNode = ep;
          break;
        }
      } else {
        lastError = r.error || lastError;
      }
    }
  }

  // Step 2: fetch full profile metadata via getuserprofile
  if (resolvedAddress) {
    for (const ep of endpoints) {
      const r = await callPocketnetRpc(ep, 'getuserprofile', [[resolvedAddress]], 6500);
      if (r.ok && r.data) {
        const obj = extractFirstProfileObj(r.data);
        if (obj) {
          const name = String(obj.name || parsed.handle || resolvedAddress).trim();
          const avatarRaw = String(obj.i || obj.avatar || '').trim();
          const avatarUrl = isSafeExternalHttpUrl(avatarRaw) ? avatarRaw : '';
          const handle = parsed.handle || String(obj.name || '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 60);
          return {
            ok: true,
            profile: {
              address: resolvedAddress,
              handle: handle || name,
              displayName: name,
              about: String(obj.a || obj.about || '').trim().slice(0, 500),
              site: String(obj.s || obj.site || '').trim().slice(0, 200),
              avatarUrl,
              subscribersCount: Number(obj.subscribers_count ?? obj.subscribers ?? 0) || 0,
              reputation: Math.round((Number(obj.reputation ?? obj.r ?? 0) || 0) * 10) / 10,
              postCount: Number(obj.postcnt ?? obj.posts ?? 0) || 0,
              profileUrl: buildBastyonProfileUrl(handle, resolvedAddress),
              verifiedLive: true,
              nodeUsed: ep
            }
          };
        }
      } else {
        lastError = r.error || lastError;
      }
    }
  }

  // Graceful fallback when node pool is temporarily unreachable: still let user connect cleanly in converter mode
  const fallbackHandle = parsed.handle || (parsed.address ? parsed.address.slice(0, 12) : '');
  return {
    ok: true,
    profile: {
      address: resolvedAddress,
      handle: parsed.handle || fallbackHandle,
      displayName: parsed.handle || parsed.address,
      about: '',
      site: '',
      avatarUrl: '',
      subscribersCount: 0,
      reputation: 0,
      postCount: 0,
      profileUrl: buildBastyonProfileUrl(parsed.handle, resolvedAddress),
      verifiedLive: false,
      nodeUsed: usedNode
    },
    error: lastError ? `Нода Bastyon временно недоступна (${lastError}) — профиль сохранён без автоподгрузки.` : undefined
  };
}

export async function fetchBastyonRemotePosts(
  address: string,
  customRpcUrl?: string,
  limit = 15
): Promise<{ ok: boolean; posts: BastyonRemotePost[]; error?: string }> {
  if (!isBastyonAddress(address)) {
    return { ok: false, posts: [], error: 'Для загрузки ленты нужен Bastyon-адрес (начинается с P...).' };
  }
  const safeLimit = Math.min(30, Math.max(1, Number(limit) || 15));
  const endpoints = getCandidateEndpoints(customRpcUrl);
  let lastError = '';

  for (const ep of endpoints) {
    const r = await callPocketnetRpc(ep, 'getprofilefeed', [0, '', safeLimit, 'ru', [], [], [], [address]], 7500);
    if (!r.ok || !r.data) {
      lastError = r.error || lastError;
      continue;
    }
    const items = Array.isArray(r.data)
      ? r.data
      : Array.isArray(r.data.contents)
      ? r.data.contents
      : Array.isArray(r.data.data)
      ? r.data.data
      : [];

    const posts: BastyonRemotePost[] = items
      .filter((it: any) => it && (it.txid || it.hash))
      .map((it: any) => {
        const txid = String(it.txid || it.hash);
        const safeDecode = (s: any) => {
          const val = String(s || '');
          try {
            return decodeURIComponent(val);
          } catch {
            return val;
          }
        };
        const images = Array.isArray(it.i)
          ? it.i.map((u: any) => String(u || '').trim()).filter((u: string) => isSafeExternalHttpUrl(u))
          : [];
        const tags = Array.isArray(it.t)
          ? it.t.map((t: any) => safeDecode(t).trim()).filter(Boolean)
          : [];
        return {
          txid,
          caption: safeDecode(it.c).trim(),
          message: safeDecode(it.m).trim(),
          images,
          tags,
          lang: String(it.l || 'ru'),
          time: Number(it.time || 0),
          scoreSum: Number(it.scoreSum || 0),
          url: buildBastyonPostUrl(txid)
        };
      });
    return { ok: true, posts };
  }

  return { ok: false, posts: [], error: lastError || 'Не удалось получить записи из ноды Bastyon.' };
}

export async function publishViaBastyonWebhook(params: {
  webhookUrl: string;
  webhookSecret?: string;
  payload: Record<string, any>;
  timeoutMs?: number;
}): Promise<BastyonWebhookPublishResult> {
  if (!isSafeExternalHttpUrl(params.webhookUrl)) {
    return {
      ok: false,
      error: 'Укажите внешний https:// или http:// адрес Webhook / Bastyon-прокси (локальные адреса запрещены).'
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs || 15000);
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    };
    if (params.webhookSecret?.trim()) {
      headers.Authorization = `Bearer ${params.webhookSecret.trim()}`;
      headers['X-Bastyon-Token'] = params.webhookSecret.trim();
    }
    const res = await fetch(params.webhookUrl.trim(), {
      method: 'POST',
      headers,
      body: JSON.stringify(params.payload),
      signal: controller.signal
    });
    const text = await res.text().catch(() => '');
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {}
    if (!res.ok) {
      return {
        ok: false,
        error: String(json?.error || json?.message || `Bastyon Webhook вернул HTTP ${res.status}`).slice(0, 260)
      };
    }
    const txid = String(json?.txid || json?.data?.txid || json?.result?.txid || '').trim();
    const url = String(json?.url || json?.postUrl || (txid ? buildBastyonPostUrl(txid) : '')).trim();
    if (!txid && !url && json?.ok === false) {
      return { ok: false, error: String(json?.error || 'Webhook отклонил публикацию.') };
    }
    return {
      ok: true,
      txid: txid || undefined,
      url: isSafeExternalHttpUrl(url) ? url : txid ? buildBastyonPostUrl(txid) : undefined
    };
  } catch (err: any) {
    return {
      ok: false,
      error:
        err?.name === 'AbortError'
          ? 'Превышено время ожидания Bastyon Webhook (15с).'
          : String(err?.message || 'Ошибка соединения с Bastyon Webhook.')
    };
  } finally {
    clearTimeout(timer);
  }
}
