import fs from 'fs';
import FormDataPkg from 'form-data';
import { VkApiError, classifyMediaUrl, vkApiCall } from '../vkMediaAndPublisher';
import { assertSafeExternalUrl, downloadMediaToTempFile, safeUnlink } from '../media/vkVideoProbe';
import { VK_MAX_IMAGE_BYTES, VK_MAX_VIDEO_BYTES } from '../media/vkTextSanitizer';
import { evaluateVkPublishBudget, recordVkUsageEvents } from '../limits/vkLimitsStore';
import { VkStoryConfig, normalizeVkStoryConfig } from './vkStoriesConfig';
import { preparePhotoForVkStory, prepareVideoForVkStory } from './vkStoriesMedia';

export interface VkStoryPublishResult {
  ok: boolean;
  targetId: string;
  targetName: string;
  ownerId: string;
  kind?: 'video' | 'photo';
  storyId?: string;
  storyUrl?: string;
  deferred?: boolean;
  error?: string;
}

async function uploadStoryFileToVk(
  uploadUrl: string,
  fieldName: 'video_file' | 'file',
  filePath: string,
  filename: string,
  contentType: string
): Promise<any> {
  assertSafeExternalUrl(uploadUrl);
  const stat = await fs.promises.stat(filePath);
  const form = new FormDataPkg();
  const stream = fs.createReadStream(filePath);
  form.append(fieldName, stream, {
    filename,
    contentType,
    knownLength: stat.size
  });

  const contentLength = await new Promise<number>((resolve, reject) => {
    form.getLength((err, length) => (err ? reject(err) : resolve(length)));
  }).catch(() => 0);

  const headers: Record<string, string | number> = { ...form.getHeaders() };
  if (contentLength > 0) headers['Content-Length'] = contentLength;

  const parsed = new URL(uploadUrl);
  const httpMod = parsed.protocol === 'https:' ? await import('https') : await import('http');

  return await new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      stream.destroy();
      reject(err);
    };
    const req = httpMod.request(
      uploadUrl,
      { method: 'POST', headers, timeout: 180_000 },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          if (settled) return;
          const text = Buffer.concat(chunks).toString('utf8');
          const status = res.statusCode || 500;
          try {
            const json = JSON.parse(text);
            if (status >= 400 || json?.error) {
              settled = true;
              reject(
                new Error(
                  json?.error?.error_msg ||
                    (typeof json?.error === 'string' ? json.error : '') ||
                    `HTTP ${status}`
                )
              );
              return;
            }
            settled = true;
            resolve(json);
          } catch {
            settled = true;
            if (status >= 400) reject(new Error(`HTTP ${status}: ${text.slice(0, 160)}`));
            else resolve({ raw: text });
          }
        });
      }
    );
    stream.on('error', (err) => fail(err));
    req.on('timeout', () => req.destroy(new Error('Превышено время ожидания загрузки истории ВК.')));
    req.on('error', (err) => fail(err));
    form.pipe(req);
  });
}

function pickStoryCandidate(
  mediaUrls: string[],
  mediaItems?: Array<{ url?: string; type?: string }>
): { url: string; kind: 'video' | 'photo' } | null {
  const urls = (mediaUrls || []).map((u) => String(u || '').trim()).filter((u) => /^https?:\/\//i.test(u));
  if (urls.length === 0) return null;

  const isVideoHint = (url: string) => {
    const meta = (mediaItems || []).find((m) => String(m?.url || '').trim() === url);
    const t = String(meta?.type || '').toLowerCase();
    if (t === 'video' || t === 'animation') return true;
    return classifyMediaUrl(url) === 'video';
  };
  const isPhotoHint = (url: string) => {
    const meta = (mediaItems || []).find((m) => String(m?.url || '').trim() === url);
    const t = String(meta?.type || '').toLowerCase();
    if (t === 'photo' || t === 'image') return true;
    return classifyMediaUrl(url) === 'photo';
  };

  // Prefer video first (matches user request: grab video from post & trim/fit to Story)
  const firstVideo = urls.find(isVideoHint);
  if (firstVideo) return { url: firstVideo, kind: 'video' };

  const firstPhoto = urls.find(isPhotoHint);
  if (firstPhoto) return { url: firstPhoto, kind: 'photo' };

  return null;
}

export async function publishVkStoryForTarget(params: {
  tokenOwnerId: string;
  targetId: string;
  targetOwnerId: string;
  groupId: string | null;
  targetType: 'user' | 'group';
  targetName: string;
  mediaUrls: string[];
  mediaItems?: Array<{ url?: string; type?: string }>;
  config: Partial<VkStoryConfig>;
  linkUrl?: string;
}): Promise<VkStoryPublishResult> {
  const cfg = normalizeVkStoryConfig(params.config);
  const candidate = pickStoryCandidate(params.mediaUrls, params.mediaItems);
  if (!candidate) {
    return {
      ok: false,
      targetId: params.targetId,
      targetName: params.targetName,
      ownerId: params.targetOwnerId,
      error: 'В посте нет видео или фото для публикации в истории ВК.'
    };
  }

  // Respect rolling stories rate limit
  const budget = await evaluateVkPublishBudget({
    tokenOwnerId: params.tokenOwnerId,
    targetOwnerId: params.targetOwnerId,
    targetType: params.targetType,
    photosCount: 0,
    videosCount: 0,
    docsCount: 0,
    storiesCount: 1
  }).catch(() => null);

  if (budget && !budget.decision.allowed && budget.decision.reasonCode.includes('story')) {
    return {
      ok: false,
      deferred: true,
      targetId: params.targetId,
      targetName: params.targetName,
      ownerId: params.targetOwnerId,
      error: budget.decision.reasonText
    };
  }

  let rawTempPath = '';
  let preparedPath = '';
  try {
    const downloaded = await downloadMediaToTempFile(
      candidate.url,
      candidate.kind === 'video' ? VK_MAX_VIDEO_BYTES : VK_MAX_IMAGE_BYTES
    );
    rawTempPath = downloaded.filePath;

    const ct = String(downloaded.contentType || '').toLowerCase();
    const resolvedKind: 'video' | 'photo' =
      ct.startsWith('video/') || candidate.kind === 'video' ? 'video' : 'photo';

    if (resolvedKind === 'video') {
      preparedPath = await prepareVideoForVkStory({
        inputPath: rawTempPath,
        resizeMode: cfg.resizeMode,
        maxDurationSec: cfg.durationSec
      });
    } else {
      preparedPath = await preparePhotoForVkStory({
        inputPath: rawTempPath,
        resizeMode: cfg.resizeMode
      });
    }

    const serverMethod =
      resolvedKind === 'video' ? 'stories.getVideoUploadServer' : 'stories.getPhotoUploadServer';
    const serverParams: Record<string, string | number | undefined> = {
      add_to_news: 1,
      ...(params.groupId ? { group_id: params.groupId } : {})
    };
    if (params.linkUrl && /^https?:\/\//i.test(params.linkUrl)) {
      serverParams.link_url = params.linkUrl;
      serverParams.link_text = cfg.linkText || 'open';
    }

    const server = await vkApiCall<{ upload_url?: string }>(
      params.tokenOwnerId,
      serverMethod,
      serverParams
    );
    if (!server?.upload_url) {
      throw new VkApiError('VK API не вернул адрес загрузки истории.');
    }

    const uploadRes = await uploadStoryFileToVk(
      server.upload_url,
      resolvedKind === 'video' ? 'video_file' : 'file',
      preparedPath,
      resolvedKind === 'video' ? 'story.mp4' : 'story.jpg',
      resolvedKind === 'video' ? 'video/mp4' : 'image/jpeg'
    );

    const uploadResults =
      uploadRes?.response?.upload_result ||
      uploadRes?.upload_result ||
      '';
    if (!uploadResults) {
      throw new VkApiError('Сервер ВКонтакте не вернул результат загрузки истории.');
    }

    const saved = await vkApiCall<{ items?: Array<{ id: number; owner_id: number }> }>(
      params.tokenOwnerId,
      'stories.save',
      { upload_results: uploadResults }
    );
    const storyItem = Array.isArray(saved?.items) ? saved.items[0] : null;
    const storyId = storyItem?.id ? String(storyItem.id) : '';
    const storyOwner = storyItem?.owner_id ? String(storyItem.owner_id) : params.targetOwnerId;
    const storyUrl = storyId ? `https://vk.com/story${storyOwner}_${storyId}` : undefined;

    await recordVkUsageEvents({
      tokenOwnerId: params.tokenOwnerId,
      targetOwnerId: params.targetOwnerId,
      events: ['story']
    }).catch(() => null);

    return {
      ok: true,
      targetId: params.targetId,
      targetName: params.targetName,
      ownerId: params.targetOwnerId,
      kind: resolvedKind,
      storyId,
      storyUrl
    };
  } catch (err) {
    return {
      ok: false,
      targetId: params.targetId,
      targetName: params.targetName,
      ownerId: params.targetOwnerId,
      error: err instanceof Error ? err.message : String(err)
    };
  } finally {
    await safeUnlink(rawTempPath);
    await safeUnlink(preparedPath);
  }
}
