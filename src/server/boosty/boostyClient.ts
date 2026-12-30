export interface BoostyProfileInfo {
  slug: string;
  displayName: string;
  description: string;
  avatarUrl: string;
  coverUrl: string;
  followersCount: number;
  subscribersCount: number;
  postCount: number;
  profileUrl: string;
  newPostUrl: string;
  verifiedLive: boolean;
}

export interface BoostyRemotePost {
  id: string;
  title: string;
  text: string;
  teaserText: string;
  images: string[];
  tags: string[];
  hasAccess: boolean;
  isPublished: boolean;
  createdAt: number;
  url: string;
}

export interface BoostyWebhookPublishResult {
  ok: boolean;
  postId?: string;
  url?: string;
  error?: string;
}

const BOOSTY_API_BASE = 'https://api.boosty.to/v1';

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

export function parseBoostySlug(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?boosty\.to\//i, '')
    .replace(/[?#].*$/, '')
    .replace(/^\/+/, '')
    .split('/')[0]
    .replace(/^@/, '')
    .trim();

  if (!cleaned) return '';
  return cleaned.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 80);
}

export function buildBoostyProfileUrl(slug: string): string {
  const safe = parseBoostySlug(slug);
  return safe ? `https://boosty.to/${encodeURIComponent(safe)}` : 'https://boosty.to/';
}

export function buildBoostyNewPostUrl(slug: string): string {
  const safe = parseBoostySlug(slug);
  return safe ? `https://boosty.to/${encodeURIComponent(safe)}/new-post` : 'https://boosty.to/';
}

export function buildBoostyPostUrl(slug: string, postId: string): string {
  const safeSlug = parseBoostySlug(slug);
  const safeId = String(postId || '').trim();
  if (safeSlug && safeId) {
    return `https://boosty.to/${encodeURIComponent(safeSlug)}/posts/${encodeURIComponent(safeId)}`;
  }
  return buildBoostyProfileUrl(slug);
}

function extractTextFromBoostyBlocks(blocks: any[]): string {
  if (!Array.isArray(blocks)) return '';
  const parts: string[] = [];
  for (const b of blocks) {
    if (!b || typeof b !== 'object') continue;
    if (b.type === 'text' && typeof b.content === 'string') {
      try {
        const parsed = JSON.parse(b.content);
        if (Array.isArray(parsed) && typeof parsed[0] === 'string') {
          parts.push(parsed[0]);
        } else if (typeof parsed === 'string') {
          parts.push(parsed);
        }
      } catch {
        if (b.content.trim()) parts.push(b.content);
      }
    }
  }
  return parts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function extractImagesFromBoostyBlocks(blocks: any[]): string[] {
  if (!Array.isArray(blocks)) return [];
  const imgs: string[] = [];
  for (const b of blocks) {
    if (!b || typeof b !== 'object') continue;
    if ((b.type === 'image' || b.type === 'photo') && typeof b.url === 'string' && isSafeExternalHttpUrl(b.url)) {
      if (!imgs.includes(b.url)) imgs.push(b.url);
    }
  }
  return imgs;
}

export async function lookupBoostyProfile(rawInput: string): Promise<{
  ok: boolean;
  profile?: BoostyProfileInfo;
  error?: string;
}> {
  const slug = parseBoostySlug(rawInput);
  if (!slug) {
    return { ok: false, error: 'Укажите ссылку boosty.to/ваш-блог или имя (slug) блога Boosty.' };
  }

  const fallback: BoostyProfileInfo = {
    slug,
    displayName: slug,
    description: '',
    avatarUrl: '',
    coverUrl: '',
    followersCount: 0,
    subscribersCount: 0,
    postCount: 0,
    profileUrl: buildBoostyProfileUrl(slug),
    newPostUrl: buildBoostyNewPostUrl(slug),
    verifiedLive: false
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${BOOSTY_API_BASE}/blog/${encodeURIComponent(slug)}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; ContentPlatform/1.0)'
      },
      redirect: 'error',
      signal: controller.signal
    });

    if (res.status === 404) {
      return {
        ok: true,
        profile: fallback,
        error: `Блог «${slug}» не найден в публичном API Boosty — проверьте написание ссылки или сохраните как черновик.`
      };
    }

    if (!res.ok) {
      return {
        ok: true,
        profile: fallback,
        error: `Boosty временно ограничил запрос (HTTP ${res.status}) — блог сохранён в быстром режиме.`
      };
    }

    const json: any = await res.json().catch(() => null);
    if (!json || typeof json !== 'object') {
      return {
        ok: true,
        profile: fallback,
        error: 'Не удалось прочитать ответ Boosty — блог сохранён без автоподгрузки.'
      };
    }

    const owner = json.owner && typeof json.owner === 'object' ? json.owner : {};
    const title = String(json.title || owner.name || slug).trim().slice(0, 120);
    const avatarRaw = String(owner.avatarUrl || json.avatarUrl || '').trim();
    const coverRaw = String(json.coverUrl || '').trim();
    const descFromBlocks = extractTextFromBoostyBlocks(json.description);
    const description = String(descFromBlocks || json.descriptionText || '').trim().slice(0, 500);
    const countObj = json.count && typeof json.count === 'object' ? json.count : {};

    return {
      ok: true,
      profile: {
        slug,
        displayName: title || slug,
        description,
        avatarUrl: isSafeExternalHttpUrl(avatarRaw) ? avatarRaw : '',
        coverUrl: isSafeExternalHttpUrl(coverRaw) ? coverRaw : '',
        followersCount: Number(countObj.subscribers ?? json.followersCount ?? 0) || 0,
        subscribersCount: Number(countObj.paidSubscribers ?? json.subscribersCount ?? 0) || 0,
        postCount: Number(countObj.posts ?? json.postsCount ?? 0) || 0,
        profileUrl: buildBoostyProfileUrl(slug),
        newPostUrl: buildBoostyNewPostUrl(slug),
        verifiedLive: true
      }
    };
  } catch (err: any) {
    return {
      ok: true,
      profile: fallback,
      error:
        err?.name === 'AbortError'
          ? 'Таймаут ответа Boosty — блог сохранён без онлайн-проверки.'
          : 'Публичный API Boosty временно недоступен — конвертер работает штатно.'
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchBoostyRemotePosts(
  slug: string,
  limit = 15
): Promise<{ ok: boolean; posts: BoostyRemotePost[]; error?: string }> {
  const safeSlug = parseBoostySlug(slug);
  if (!safeSlug) {
    return { ok: false, posts: [], error: 'Некорректное имя блога Boosty.' };
  }
  const safeLimit = Math.min(30, Math.max(1, Number(limit) || 15));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
  try {
    const res = await fetch(`${BOOSTY_API_BASE}/blog/${encodeURIComponent(safeSlug)}/posts?limit=${safeLimit}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; ContentPlatform/1.0)'
      },
      redirect: 'error',
      signal: controller.signal
    });
    if (!res.ok) {
      return { ok: false, posts: [], error: `Boosty вернул HTTP ${res.status} при чтении ленты.` };
    }
    const json: any = await res.json().catch(() => null);
    const items = Array.isArray(json?.data) ? json.data : [];
    const posts: BoostyRemotePost[] = items
      .filter((it: any) => it && it.id)
      .map((it: any) => {
        const id = String(it.id);
        const tags = Array.isArray(it.tags)
          ? it.tags
              .map((t: any) => String(typeof t === 'string' ? t : t?.title || '').trim())
              .filter(Boolean)
          : [];
        return {
          id,
          title: String(it.title || 'Без заголовка').trim(),
          text: extractTextFromBoostyBlocks(it.data),
          teaserText: extractTextFromBoostyBlocks(it.teaser),
          images: extractImagesFromBoostyBlocks(it.data),
          tags,
          hasAccess: Boolean(it.hasAccess),
          isPublished: Boolean(it.isPublished),
          createdAt: Number(it.createdAt || it.publishTime || 0),
          url: buildBoostyPostUrl(safeSlug, id)
        };
      });
    return { ok: true, posts };
  } catch (err: any) {
    return {
      ok: false,
      posts: [],
      error: err?.name === 'AbortError' ? 'Таймаут чтения ленты Boosty.' : String(err?.message || 'Ошибка чтения ленты Boosty.')
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function publishViaBoostyWebhook(params: {
  webhookUrl: string;
  webhookSecret?: string;
  payload: Record<string, any>;
  timeoutMs?: number;
}): Promise<BoostyWebhookPublishResult> {
  if (!isSafeExternalHttpUrl(params.webhookUrl)) {
    return {
      ok: false,
      error: 'Укажите внешний https:// или http:// адрес Webhook / Boosty-моста (локальные и внутренние адреса запрещены).'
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
      headers['X-Boosty-Token'] = params.webhookSecret.trim();
    }
    const res = await fetch(params.webhookUrl.trim(), {
      method: 'POST',
      headers,
      body: JSON.stringify(params.payload),
      redirect: 'manual',
      signal: controller.signal
    });

    if (res.status >= 300 && res.status < 400) {
      return { ok: false, error: `Boosty Webhook вернул редирект (HTTP ${res.status}) — укажите конечный адрес моста.` };
    }

    const text = await res.text().catch(() => '');
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {}
    if (!res.ok) {
      return {
        ok: false,
        error: String(json?.error || json?.message || `Boosty Webhook вернул HTTP ${res.status}`).slice(0, 260)
      };
    }
    const postId = String(json?.postId || json?.id || json?.data?.id || '').trim();
    const url = String(json?.url || json?.postUrl || json?.data?.url || '').trim();
    if (!postId && !url && json?.ok === false) {
      return { ok: false, error: String(json?.error || 'Webhook отклонил публикацию в Boosty.') };
    }
    return {
      ok: true,
      postId: postId || undefined,
      url: isSafeExternalHttpUrl(url) ? url : undefined
    };
  } catch (err: any) {
    return {
      ok: false,
      error:
        err?.name === 'AbortError'
          ? 'Превышено время ожидания Boosty Webhook (15с).'
          : String(err?.message || 'Ошибка соединения с Boosty Webhook.')
    };
  } finally {
    clearTimeout(timer);
  }
}
