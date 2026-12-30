import crypto from 'crypto';
import {
  safeFetchExternalMediaBuffer,
  validateExternalHttpUrl
} from '../crosspost/platforms/platformTypes';
import { extractAndSanitizeForOk, type OkSanitizedPoll } from './media/okTextSanitizer';
import { uploadPhotoToOkEnhanced, uploadVideoToOkEnhanced } from './media/okMediaPipeline';

export const OK_API_ENDPOINT = 'https://api.ok.ru/fb.do';
export const OK_OAUTH_AUTHORIZE_URL = 'https://connect.ok.ru/oauth/authorize';
export const OK_OAUTH_TOKEN_URL = 'https://api.ok.ru/oauth/token.do';

// Scopes requested for 1-click OAuth linking
export const OK_OAUTH_SCOPES = 'VALUABLE_ACCESS;LONG_ACCESS_TOKEN;PHOTO_CONTENT;GROUP_CONTENT;VIDEO_CONTENT';

export interface OkAuthCredentials {
  accessToken: string;
  appKey: string;
  appSecret: string;
}

export interface OkApiResult<T = any> {
  ok: boolean;
  data?: T;
  errorCode?: number;
  error?: string;
}

export function md5Hex(input: string): string {
  return crypto.createHash('md5').update(input, 'utf8').digest('hex');
}

export function signOkParams(
  params: Record<string, string>,
  accessToken: string,
  appSecret: string
): string {
  const sessionSecret = md5Hex(`${accessToken}${appSecret}`);
  const sortedKeys = Object.keys(params)
    .filter((k) => k !== 'access_token' && k !== 'sig')
    .sort();
  const concatenated = sortedKeys.map((k) => `${k}=${params[k]}`).join('');
  return md5Hex(`${concatenated}${sessionSecret}`);
}

export async function callOkApi<T = any>(
  method: string,
  extraParams: Record<string, string>,
  auth: OkAuthCredentials,
  timeoutMs = 22000
): Promise<OkApiResult<T>> {
  if (!auth.accessToken || !auth.appKey || !auth.appSecret) {
    return { ok: false, error: 'Не заполнены ключи OK.ru (Access Token, Application Key или Secret Key).' };
  }
  const baseParams: Record<string, string> = {
    application_key: auth.appKey,
    format: 'json',
    method,
    ...extraParams
  };
  const sig = signOkParams(baseParams, auth.accessToken, auth.appSecret);
  const body = new URLSearchParams({
    ...baseParams,
    access_token: auth.accessToken,
    sig
  });

  try {
    const res = await fetch(OK_API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, error: `OK.ru вернул HTTP ${res.status}` };
    }
    if (data && typeof data === 'object' && data.error_code) {
      const code = Number(data.error_code);
      const msg = String(data.error_msg || 'Ошибка API Одноклассников');
      if (code === 104) {
        return {
          ok: false,
          errorCode: code,
          error: 'Неверная подпись запроса (error 104). Проверьте Application Key и Secret Key.'
        };
      }
      if (code === 102 || code === 103) {
        return {
          ok: false,
          errorCode: code,
          error: 'Токен OK.ru истёк или недействителен. Переподключите профиль Одноклассников.'
        };
      }
      if (code === 9 || code === 455 || code === 600) {
        return {
          ok: false,
          errorCode: code,
          error: `Ограничение частоты/антиспам OK.ru (${code}): ${msg}`
        };
      }
      return { ok: false, errorCode: code, error: `OK.ru (${code}): ${msg}` };
    }
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: `Ошибка соединения с OK.ru: ${err?.message || 'timeout'}` };
  }
}

export async function exchangeOkOAuthCode(params: {
  code: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
}): Promise<{ ok: boolean; accessToken?: string; refreshToken?: string; expiresIn?: number; error?: string }> {
  const body = new URLSearchParams({
    code: params.code,
    client_id: params.clientId,
    client_secret: params.clientSecret,
    redirect_uri: params.redirectUri,
    grant_type: 'authorization_code'
  });
  try {
    const res = await fetch(OK_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(20000)
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.access_token) {
      return {
        ok: false,
        error: String(data?.error_description || data?.error || `Не удалось обменять код OAuth OK.ru (HTTP ${res.status})`)
      };
    }
    return {
      ok: true,
      accessToken: String(data.access_token),
      refreshToken: String(data.refresh_token || ''),
      expiresIn: Number(data.expires_in || 0)
    };
  } catch (err: any) {
    return { ok: false, error: `Ошибка обмена кода OAuth OK.ru: ${err?.message || 'timeout'}` };
  }
}

export async function refreshOkAccessToken(params: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
}): Promise<{ ok: boolean; accessToken?: string; refreshToken?: string; expiresIn?: number; error?: string }> {
  if (!params.refreshToken || !params.clientId || !params.clientSecret) {
    return { ok: false, error: 'Недостаточно данных для обновления токена OK.ru' };
  }
  const body = new URLSearchParams({
    refresh_token: params.refreshToken,
    client_id: params.clientId,
    client_secret: params.clientSecret,
    grant_type: 'refresh_token'
  });
  try {
    const res = await fetch(OK_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(20000)
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.access_token) {
      return {
        ok: false,
        error: String(data?.error_description || data?.error || 'Не удалось обновить токен OK.ru')
      };
    }
    return {
      ok: true,
      accessToken: String(data.access_token),
      refreshToken: String(data.refresh_token || params.refreshToken),
      expiresIn: Number(data.expires_in || 0)
    };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || 'timeout') };
  }
}

export interface OkProfileInfo {
  okUserId: string;
  fullName: string;
  avatarUrl: string;
}

export async function fetchOkCurrentUser(auth: OkAuthCredentials): Promise<OkApiResult<OkProfileInfo>> {
  const res = await callOkApi<any>('users.getCurrentUser', { fields: 'uid,name,pic128x128,pic640x480' }, auth);
  if (!res.ok || !res.data) return { ok: false, errorCode: res.errorCode, error: res.error };
  return {
    ok: true,
    data: {
      okUserId: String(res.data.uid || '').trim(),
      fullName: String(res.data.name || 'Профиль OK.ru').trim(),
      avatarUrl: String(res.data.pic128x128 || res.data.pic640x480 || '').trim()
    }
  };
}

export interface OkGroupInfo {
  groupId: string;
  name: string;
  shortName: string;
  avatarUrl: string;
  role: string;
}

export async function fetchOkAdminGroups(auth: OkAuthCredentials): Promise<OkApiResult<OkGroupInfo[]>> {
  const listRes = await callOkApi<any>('group.getUserGroupsV2', { count: '100' }, auth);
  if (!listRes.ok) {
    return { ok: false, errorCode: listRes.errorCode, error: listRes.error };
  }
  const rawGroups: any[] = Array.isArray(listRes.data?.groups) ? listRes.data.groups : [];
  const managed = rawGroups.filter((g) => {
    const role = String(g?.role || '').toUpperCase();
    return role === 'ADMIN' || role === 'SUPER_MODERATOR' || role === 'MODERATOR' || role === 'EDITOR' || !role;
  });
  const ids = managed.map((g) => String(g?.groupId || '').replace(/\D+/g, '')).filter(Boolean).slice(0, 100);
  if (ids.length === 0) return { ok: true, data: [] };

  const infoRes = await callOkApi<any>(
    'group.getInfo',
    { uids: ids.join(','), fields: 'uid,name,shortname,pic_avatar' },
    auth
  );
  if (!infoRes.ok || !Array.isArray(infoRes.data)) {
    return { ok: true, data: [] };
  }
  const roleById = new Map<string, string>();
  for (const g of managed) {
    const gid = String(g?.groupId || '').replace(/\D+/g, '');
    if (gid) roleById.set(gid, String(g?.role || 'ADMIN').toLowerCase());
  }
  const groups: OkGroupInfo[] = infoRes.data
    .map((info: any) => {
      const gid = String(info?.uid || '').replace(/\D+/g, '');
      if (!gid) return null;
      return {
        groupId: gid,
        name: String(info?.name || `Группа ${gid}`).trim(),
        shortName: String(info?.shortname || '').trim(),
        avatarUrl: String(info?.pic_avatar || '').trim(),
        role: roleById.get(gid) || 'admin'
      };
    })
    .filter(Boolean) as OkGroupInfo[];

  return { ok: true, data: groups };
}

export async function fetchOkSingleGroupInfo(
  auth: OkAuthCredentials,
  rawGroupIdOrUrl: string
): Promise<OkApiResult<OkGroupInfo>> {
  let candidate = String(rawGroupIdOrUrl || '').trim();
  const urlMatch = candidate.match(/ok\.ru\/group\/(\d+)/i);
  if (urlMatch?.[1]) candidate = urlMatch[1];
  const digitsOnly = candidate.replace(/\D+/g, '');

  let gid = digitsOnly;
  if (!gid && candidate) {
    const screenMatch = candidate.match(/ok\.ru\/([a-zA-Z0-9._-]+)/i);
    const shortName = screenMatch?.[1] || candidate.replace(/^@/, '');
    const resolved = await callOkApi<any>('url.getInfo', { url: `https://ok.ru/${shortName}` }, auth);
    if (resolved.ok && resolved.data?.objectId) {
      gid = String(resolved.data.objectId).replace(/\D+/g, '');
    }
  }
  if (!gid) {
    return { ok: false, error: 'Не удалось распознать ID группы OK.ru. Укажите ссылку вида ok.ru/group/54... или числовой ID.' };
  }
  const res = await callOkApi<any>(
    'group.getInfo',
    { uids: gid, fields: 'uid,name,shortname,pic_avatar' },
    auth
  );
  if (!res.ok) return { ok: false, errorCode: res.errorCode, error: res.error };
  const info = Array.isArray(res.data) ? res.data[0] : null;
  if (!info) return { ok: false, error: `Группа OK.ru ${gid} не найдена или нет доступа.` };
  return {
    ok: true,
    data: {
      groupId: gid,
      name: String(info.name || `Группа ${gid}`).trim(),
      shortName: String(info.shortname || '').trim(),
      avatarUrl: String(info.pic_avatar || '').trim(),
      role: 'admin'
    }
  };
}

export async function uploadPhotoToOk(
  auth: OkAuthCredentials,
  groupId: string,
  imageUrl: string
): Promise<string | null> {
  const downloaded = await safeFetchExternalMediaBuffer(imageUrl, 10 * 1024 * 1024);
  if (!downloaded.ok || !downloaded.buffer) return null;
  if (!String(downloaded.contentType || '').startsWith('image/')) return null;

  const extra: Record<string, string> = { count: '1' };
  if (groupId) extra.gid = groupId;

  const init = await callOkApi('photosV2.getUploadUrl', extra, auth);
  const uploadUrl = String(init.data?.upload_url || '').trim();
  if (!init.ok || !uploadUrl) return null;

  const check = validateExternalHttpUrl(uploadUrl, { requireHttps: true });
  if (!check.ok || !check.normalized) return null;

  try {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(downloaded.buffer)], {
      type: downloaded.contentType || 'image/jpeg'
    });
    form.append('pic1', blob, downloaded.filename || 'image.jpg');

    const upRes = await fetch(check.normalized, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30000)
    });
    const upJson: any = await upRes.json().catch(() => null);
    if (!upRes.ok || !upJson?.photos || typeof upJson.photos !== 'object') return null;
    const firstKey = Object.keys(upJson.photos)[0];
    const token = firstKey ? String(upJson.photos[firstKey]?.token || '').trim() : '';
    return token || null;
  } catch {
    return null;
  }
}

export async function uploadVideoToOk(
  auth: OkAuthCredentials,
  groupId: string,
  videoUrl: string,
  title = ''
): Promise<string | null> {
  const downloaded = await safeFetchExternalMediaBuffer(videoUrl, 60 * 1024 * 1024);
  if (!downloaded.ok || !downloaded.buffer) return null;
  const isVideo =
    String(downloaded.contentType || '').startsWith('video/') ||
    /\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(videoUrl);
  if (!isVideo) return null;

  const params: Record<string, string> = {
    file_name: downloaded.filename || 'video.mp4',
    file_size: String(downloaded.buffer.length)
  };
  if (groupId) params.gid = groupId;
  if (title) params.title = title.slice(0, 120);

  const init = await callOkApi<any>('video.getUploadUrl', params, auth);
  const uploadUrl = String(init.data?.upload_url || '').trim();
  const videoId = String(init.data?.video_id || '').trim();
  if (!init.ok || !uploadUrl || !videoId) return null;

  const check = validateExternalHttpUrl(uploadUrl, { requireHttps: true });
  if (!check.ok || !check.normalized) return null;

  try {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(downloaded.buffer)], {
      type: downloaded.contentType || 'video/mp4'
    });
    form.append('file', blob, downloaded.filename || 'video.mp4');
    const upRes = await fetch(check.normalized, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(90000)
    });
    if (!upRes.ok) return null;
    return videoId;
  } catch {
    return null;
  }
}

export function buildOkDirectPostUrl(params: {
  topicId: string;
  groupId?: string;
  okUserId?: string;
}): string {
  const tid = String(params.topicId || '').replace(/^"+|"+$/g, '').trim();
  const gid = String(params.groupId || '').replace(/\D+/g, '');
  const uid = String(params.okUserId || '').replace(/\D+/g, '');
  if (gid) {
    return tid ? `https://ok.ru/group/${gid}/topic/${tid}` : `https://ok.ru/group/${gid}`;
  }
  if (uid && tid) {
    return `https://ok.ru/profile/${uid}/statuses/${tid}`;
  }
  return 'https://ok.ru/feed';
}

export function isVideoMediaUrl(url: string): boolean {
  return /\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(String(url || ''));
}

export async function publishToOkMediatopic(params: {
  auth: OkAuthCredentials;
  groupId?: string;
  okUserId?: string;
  text: string;
  linkUrl?: string;
  mediaUrls?: string[];
  videoTitle?: string;
  videoDescription?: string;
  convertToVertical?: boolean;
  resizeMode?: 'fit_blur' | 'fill_crop' | 'fit_bars';
  poll?: OkSanitizedPoll;
}): Promise<{
  ok: boolean;
  topicId?: string;
  postUrl?: string;
  uploadedPhotos: number;
  uploadedVideos: number;
  failedMedia: number;
  warnings?: string[];
  errorCode?: number;
  error?: string;
}> {
  const gid = String(params.groupId || '').replace(/\D+/g, '');
  const sanitized = extractAndSanitizeForOk(params.text || '', params.mediaUrls || [], {
    linkUrl: params.linkUrl,
    poll: params.poll
  });
  const cleanText = sanitized.text;
  const cleanLink = sanitized.linkUrl || '';
  const photoUrls = sanitized.photoUrls;
  const videoUrls = sanitized.videoUrls;

  const mediaBlocks: any[] = [];
  if (cleanText) {
    mediaBlocks.push({ type: 'text', text: cleanText });
  }

  let uploadedPhotos = 0;
  let uploadedVideos = 0;
  let failedMedia = 0;
  const warnings: string[] = [...sanitized.warnings];

  const photoTokens: Array<{ id: string }> = [];
  for (const url of photoUrls) {
    const up = await uploadPhotoToOkEnhanced({
      auth: params.auth,
      groupId: gid,
      imageUrl: url,
      callApi: callOkApi
    });
    if (up.ok && up.id) {
      photoTokens.push({ id: up.id });
      uploadedPhotos += 1;
    } else {
      failedMedia += 1;
      if (up.error) warnings.push(`Фото пропущено: ${up.error}`);
    }
  }
  if (photoTokens.length > 0) {
    mediaBlocks.push({ type: 'photo', list: photoTokens });
  }

  for (const vUrl of videoUrls) {
    const up = await uploadVideoToOkEnhanced({
      auth: params.auth,
      groupId: gid,
      videoUrl: vUrl,
      title: params.videoTitle || '',
      description: params.videoDescription || cleanText.slice(0, 1200),
      convertToVertical: params.convertToVertical,
      resizeMode: params.resizeMode,
      callApi: callOkApi
    });
    if (up.ok && up.id) {
      mediaBlocks.push({ type: 'movie', list: [{ id: up.id }] });
      uploadedVideos += 1;
    } else {
      failedMedia += 1;
      if (up.error) warnings.push(`Видео пропущено: ${up.error}`);
    }
  }

  if (cleanLink && /^https?:\/\//i.test(cleanLink)) {
    mediaBlocks.push({ type: 'link', url: cleanLink });
  }

  if (mediaBlocks.length === 0) {
    return {
      ok: false,
      uploadedPhotos: 0,
      uploadedVideos: 0,
      failedMedia,
      error: 'Добавьте текст, фото, видео или ссылку для публикации в Одноклассники.'
    };
  }

  const reqParams: Record<string, string> = {
    type: gid ? 'GROUP_THEME' : 'USER',
    attachment: JSON.stringify({ media: mediaBlocks })
  };
  if (gid) reqParams.gid = gid;

  const posted = await callOkApi<any>('mediatopic.post', reqParams, params.auth);
  if (!posted.ok) {
    return {
      ok: false,
      uploadedPhotos,
      uploadedVideos,
      failedMedia,
      errorCode: posted.errorCode,
      error: posted.error || 'Не удалось опубликовать запись в OK.ru'
    };
  }

  const topicId = String(posted.data || '').replace(/^"+|"+$/g, '').trim();
  return {
    ok: true,
    topicId,
    postUrl: buildOkDirectPostUrl({ topicId, groupId: gid, okUserId: params.okUserId }),
    uploadedPhotos,
    uploadedVideos,
    failedMedia,
    ...(warnings.length > 0 ? { warnings } : {})
  };
}

export interface OkPolledPost {
  topicId: string;
  text: string;
  mediaUrls: string[];
  postUrl: string;
  createdAtMs: number;
}

/**
 * Fetches latest posts from an OK.ru group for reverse crossposting / scenario triggers.
 */
export async function fetchOkGroupRecentPosts(params: {
  auth: OkAuthCredentials;
  groupId: string;
  count?: number;
}): Promise<OkApiResult<OkPolledPost[]>> {
  const gid = String(params.groupId || '').replace(/\D+/g, '');
  if (!gid) return { ok: false, error: 'Не указан ID группы OK.ru' };

  const count = Math.max(1, Math.min(20, Number(params.count || 10)));
  const streamRes = await callOkApi<any>(
    'stream.get',
    {
      gid,
      patterns: 'POST',
      count: String(count),
      fields: 'media_topic.text,media_topic.media,media_topic.id,media_topic.created_ms,group_photo.pic640x480'
    },
    params.auth
  );
  if (!streamRes.ok) {
    return { ok: false, errorCode: streamRes.errorCode, error: streamRes.error };
  }

  const feeds: any[] = Array.isArray(streamRes.data?.feeds) ? streamRes.data.feeds : [];
  const topicIds: string[] = [];
  for (const f of feeds) {
    const rawRef = String(f?.refs?.[0] || f?.id || '').trim();
    const numMatch = rawRef.match(/(\d{6,})/);
    if (numMatch?.[1] && !topicIds.includes(numMatch[1])) {
      topicIds.push(numMatch[1]);
    }
  }

  if (topicIds.length === 0) return { ok: true, data: [] };

  const topicsRes = await callOkApi<any>(
    'mediatopic.getByIds',
    {
      topic_ids: topicIds.slice(0, count).join(','),
      fields: 'media_topic.id,media_topic.text,media_topic.media,media_topic.created_ms,media_topic.author_ref'
    },
    params.auth
  );

  const rawTopics: any[] = topicsRes.ok && Array.isArray(topicsRes.data?.media_topics)
    ? topicsRes.data.media_topics
    : [];

  // Build entity photo/video lookup map returned by OK.ru mediatopic.getByIds
  const photoUrlByRef = new Map<string, string>();
  const videoUrlByRef = new Map<string, string>();
  const collectEntities = (container: any) => {
    if (!container || typeof container !== 'object') return;
    const photoLists = [container.group_photos, container.photos];
    for (const list of photoLists) {
      if (!Array.isArray(list)) continue;
      for (const ph of list) {
        const refId = String(ph?.id || ph?.fid || '').trim();
        const bestUrl = String(ph?.pic1024max || ph?.pic640x480 || ph?.pic320min || ph?.pic190x190 || '').trim();
        if (refId && /^https?:\/\//i.test(bestUrl)) {
          photoUrlByRef.set(refId, bestUrl);
        }
      }
    }
    const videoLists = [container.videos, container.movies];
    for (const list of videoLists) {
      if (!Array.isArray(list)) continue;
      for (const vd of list) {
        const refId = String(vd?.id || '').trim();
        const bestUrl = String(vd?.url || vd?.url_mp4 || vd?.permalink || '').trim();
        if (refId && /^https?:\/\//i.test(bestUrl)) {
          videoUrlByRef.set(refId, bestUrl);
        }
      }
    }
  };
  collectEntities(streamRes.data?.entities);
  collectEntities(topicsRes.data?.entities);

  const posts: OkPolledPost[] = rawTopics
    .map((t: any) => {
      const tid = String(t?.id || '').replace(/\D+/g, '');
      if (!tid) return null;
      const mediaArr: any[] = Array.isArray(t?.media) ? t.media : [];
      const textParts: string[] = [];
      const mediaUrls: string[] = [];
      if (t?.text) textParts.push(String(t.text).trim());
      for (const m of mediaArr) {
        if (m?.type === 'text' && m?.text) {
          const txt = String(m.text).trim();
          if (txt && !textParts.includes(txt)) textParts.push(txt);
        } else if (m?.type === 'photo') {
          if (Array.isArray(m?.photo_refs)) {
            for (const pr of m.photo_refs) {
              if (typeof pr === 'string' && /^https?:\/\//i.test(pr)) {
                mediaUrls.push(pr);
              } else {
                const refKey = String(pr?.id || pr || '').split(':').pop() || '';
                const resolved = photoUrlByRef.get(refKey) || photoUrlByRef.get(String(pr || ''));
                if (resolved) mediaUrls.push(resolved);
              }
            }
          }
          if (m?.pic1024max || m?.pic640x480) {
            mediaUrls.push(String(m.pic1024max || m.pic640x480));
          }
        } else if (m?.type === 'movie' && Array.isArray(m?.movie_refs)) {
          for (const mr of m.movie_refs) {
            const refKey = String(mr?.id || mr || '').split(':').pop() || '';
            const resolved = videoUrlByRef.get(refKey) || videoUrlByRef.get(String(mr || ''));
            if (resolved) mediaUrls.push(resolved);
          }
        } else if (m?.type === 'link' && m?.url) {
          const link = String(m.url).trim();
          if (/^https?:\/\//i.test(link) && !textParts.some((p) => p.includes(link))) {
            textParts.push(link);
          }
        }
      }
      return {
        topicId: tid,
        text: textParts.join('\n\n').trim(),
        mediaUrls: Array.from(new Set(mediaUrls)).slice(0, 10),
        postUrl: buildOkDirectPostUrl({ topicId: tid, groupId: gid }),
        createdAtMs: Number(t?.created_ms || 0) || Date.now()
      };
    })
    .filter(Boolean) as OkPolledPost[];

  posts.sort((a, b) => b.createdAtMs - a.createdAtMs);
  return { ok: true, data: posts };
}
