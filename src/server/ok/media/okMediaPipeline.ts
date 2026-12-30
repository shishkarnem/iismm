import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  safeFetchExternalMediaBuffer,
  validateExternalHttpUrl
} from '../../crosspost/platforms/platformTypes';
import type { OkAuthCredentials } from '../okApi';

const execFileAsync = promisify(execFile);

const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 250 * 1024 * 1024;

export interface OkUploadDiagnostic {
  ok: boolean;
  id?: string;
  converted?: boolean;
  error?: string;
}

async function convertWebpToJpeg(inputBuf: Buffer): Promise<Buffer | null> {
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const inPath = path.join(os.tmpdir(), `ok_in_${stamp}.webp`);
  const outPath = path.join(os.tmpdir(), `ok_out_${stamp}.jpg`);
  try {
    await fs.promises.writeFile(inPath, inputBuf);
    await execFileAsync('ffmpeg', ['-y', '-i', inPath, '-q:v', '3', outPath], {
      timeout: 25000
    });
    const out = await fs.promises.readFile(outPath);
    return out.length > 0 ? out : null;
  } catch {
    return null;
  } finally {
    await fs.promises.unlink(inPath).catch(() => null);
    await fs.promises.unlink(outPath).catch(() => null);
  }
}

export async function prepareVerticalVideoForOk(params: {
  videoUrl: string;
  resizeMode?: 'fit_blur' | 'fill_crop' | 'fit_bars';
  maxDurationSec?: number;
}): Promise<{ ok: boolean; filePath?: string; cleanup?: () => Promise<void>; error?: string }> {
  const check = validateExternalHttpUrl(params.videoUrl);
  if (!check.ok || !check.normalized) {
    return { ok: false, error: 'Небезопасная или некорректная ссылка на видео.' };
  }
  const downloaded = await safeFetchExternalMediaBuffer(check.normalized, MAX_VIDEO_BYTES);
  if (!downloaded.ok || !downloaded.buffer) {
    return { ok: false, error: 'Не удалось скачать видео для обработки 9:16.' };
  }

  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const inPath = path.join(os.tmpdir(), `ok_vid_in_${stamp}.mp4`);
  const outPath = path.join(os.tmpdir(), `ok_vid_916_${stamp}.mp4`);
  const cleanup = async () => {
    await fs.promises.unlink(inPath).catch(() => null);
    await fs.promises.unlink(outPath).catch(() => null);
  };

  try {
    await fs.promises.writeFile(inPath, downloaded.buffer);
    const mode = params.resizeMode || 'fit_blur';
    const filter =
      mode === 'fill_crop'
        ? 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920'
        : mode === 'fit_bars'
        ? 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=#fce7f3'
        : '[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=20:5[bg];[0:v]scale=1080:1920:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2';

    const args = ['-y', '-i', inPath];
    if (params.maxDurationSec && params.maxDurationSec > 0) {
      args.push('-t', String(Math.min(60, Math.max(5, Math.floor(params.maxDurationSec)))));
    }
    if (mode === 'fit_blur') {
      args.push('-filter_complex', filter);
    } else {
      args.push('-vf', filter);
    }
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', outPath);

    await execFileAsync('ffmpeg', args, { timeout: 120000 });
    return { ok: true, filePath: outPath, cleanup };
  } catch (err: any) {
    await cleanup();
    return { ok: false, error: `Ошибка конвертации видео в 9:16: ${err?.message || 'ffmpeg'}` };
  }
}

export async function uploadPhotoToOkEnhanced(params: {
  auth: OkAuthCredentials;
  groupId: string;
  imageUrl: string;
  callApi: (method: string, extra: Record<string, string>, auth: OkAuthCredentials) => Promise<any>;
}): Promise<OkUploadDiagnostic> {
  const { auth, groupId, imageUrl, callApi } = params;
  const downloaded = await safeFetchExternalMediaBuffer(imageUrl, MAX_PHOTO_BYTES);
  if (!downloaded.ok || !downloaded.buffer) {
    return { ok: false, error: 'Не удалось скачать фото' };
  }

  let buf = downloaded.buffer;
  let contentType = String(downloaded.contentType || 'image/jpeg').toLowerCase();
  let filename = downloaded.filename || 'image.jpg';
  let converted = false;

  if (!contentType.startsWith('image/')) {
    if (/\.(jpg|jpeg|png|gif|webp)(\?|#|$)/i.test(imageUrl)) {
      contentType = /\.webp/i.test(imageUrl) ? 'image/webp' : 'image/jpeg';
    } else {
      return { ok: false, error: 'Файл не является изображением' };
    }
  }

  if (contentType.includes('webp') || /\.webp(\?|#|$)/i.test(filename)) {
    const jpg = await convertWebpToJpeg(buf);
    if (jpg) {
      buf = jpg;
      contentType = 'image/jpeg';
      filename = filename.replace(/\.webp$/i, '.jpg');
      converted = true;
    }
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    const extra: Record<string, string> = { count: '1' };
    if (groupId) extra.gid = groupId;
    const init = await callApi('photosV2.getUploadUrl', extra, auth);
    const uploadUrl = String(init?.data?.upload_url || '').trim();
    if (!init?.ok || !uploadUrl) {
      if (attempt === 2) return { ok: false, error: init?.error || 'Не получен URL загрузки фото OK.ru' };
      await new Promise((r) => setTimeout(r, 700));
      continue;
    }
    const check = validateExternalHttpUrl(uploadUrl, { requireHttps: true });
    if (!check.ok || !check.normalized) return { ok: false, error: 'Небезопасный upload_url OK.ru' };

    try {
      const form = new FormData();
      const blob = new Blob([new Uint8Array(buf)], { type: contentType });
      form.append('pic1', blob, filename);
      const upRes = await fetch(check.normalized, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(35000)
      });
      const upJson: any = await upRes.json().catch(() => null);
      const firstKey = upJson?.photos && typeof upJson.photos === 'object' ? Object.keys(upJson.photos)[0] : '';
      const token = firstKey ? String(upJson.photos[firstKey]?.token || '').trim() : '';
      if (upRes.ok && token) {
        return { ok: true, id: token, converted };
      }
    } catch {
      // retry once
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 800));
  }

  return { ok: false, error: 'OK.ru не принял загрузку фото после 2 попыток' };
}

export async function waitForOkVideoReady(params: {
  auth: OkAuthCredentials;
  videoId: string;
  callApi: (method: string, extra: Record<string, string>, auth: OkAuthCredentials) => Promise<any>;
  maxWaitMs?: number;
}): Promise<boolean> {
  const deadline = Date.now() + (params.maxWaitMs ?? 15000);
  while (Date.now() < deadline) {
    const res = await params.callApi(
      'video.get',
      { vids: params.videoId, fields: 'video.id,video.status' },
      params.auth
    ).catch(() => null);
    const list = Array.isArray(res?.data?.videos) ? res.data.videos : [];
    const status = String(list[0]?.status || '').toUpperCase();
    if (!status || status === 'OK' || status === 'READY' || status === 'ACTIVE') return true;
    if (status === 'ERROR' || status === 'DELETED' || status === 'BLOCKED') return false;
    await new Promise((r) => setTimeout(r, 2000));
  }
  return true;
}

export async function uploadVideoToOkEnhanced(params: {
  auth: OkAuthCredentials;
  groupId: string;
  videoUrl: string;
  title?: string;
  description?: string;
  convertToVertical?: boolean;
  resizeMode?: 'fit_blur' | 'fill_crop' | 'fit_bars';
  maxDurationSec?: number;
  callApi: (method: string, extra: Record<string, string>, auth: OkAuthCredentials) => Promise<any>;
}): Promise<OkUploadDiagnostic> {
  const { auth, groupId, videoUrl, title = '', description = '', callApi } = params;
  let localBuffer: Buffer | null = null;
  let filename = 'video.mp4';
  let contentType = 'video/mp4';
  let cleanup: (() => Promise<void>) | undefined;
  let converted = false;

  try {
    if (params.convertToVertical) {
      const conv = await prepareVerticalVideoForOk({
        videoUrl,
        resizeMode: params.resizeMode,
        maxDurationSec: params.maxDurationSec
      });
      if (conv.ok && conv.filePath) {
        localBuffer = await fs.promises.readFile(conv.filePath);
        cleanup = conv.cleanup;
        converted = true;
      }
    }

    if (!localBuffer) {
      const downloaded = await safeFetchExternalMediaBuffer(videoUrl, MAX_VIDEO_BYTES);
      if (!downloaded.ok || !downloaded.buffer) {
        return { ok: false, error: 'Не удалось скачать видео (лимит до 250 МБ)' };
      }
      const isVideo =
        String(downloaded.contentType || '').startsWith('video/') ||
        /\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(videoUrl);
      if (!isVideo) return { ok: false, error: 'Ссылка не указывает на видеофайл' };
      localBuffer = downloaded.buffer;
      filename = downloaded.filename || 'video.mp4';
      contentType = downloaded.contentType || 'video/mp4';
    }

    const reqParams: Record<string, string> = {
      file_name: filename,
      file_size: String(localBuffer.length)
    };
    if (groupId) reqParams.gid = groupId;
    if (title) reqParams.title = title.slice(0, 128);
    if (description) reqParams.description = description.slice(0, 4000);

    const init = await callApi('video.getUploadUrl', reqParams, auth);
    const uploadUrl = String(init?.data?.upload_url || '').trim();
    const videoId = String(init?.data?.video_id || '').trim();
    if (!init?.ok || !uploadUrl || !videoId) {
      return { ok: false, error: init?.error || 'Не получен URL загрузки видео OK.ru' };
    }

    const check = validateExternalHttpUrl(uploadUrl, { requireHttps: true });
    if (!check.ok || !check.normalized) return { ok: false, error: 'Небезопасный upload_url видео OK.ru' };

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(localBuffer)], { type: contentType }), filename);

    const upRes = await fetch(check.normalized, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(180000)
    });
    if (!upRes.ok) {
      return { ok: false, error: `OK.ru отклонил загрузку видео (HTTP ${upRes.status})` };
    }

    await waitForOkVideoReady({ auth, videoId, callApi, maxWaitMs: 12000 });
    return { ok: true, id: videoId, converted };
  } catch (err: any) {
    return { ok: false, error: `Ошибка загрузки видео OK.ru: ${err?.message || 'timeout'}` };
  } finally {
    if (cleanup) await cleanup().catch(() => null);
  }
}
