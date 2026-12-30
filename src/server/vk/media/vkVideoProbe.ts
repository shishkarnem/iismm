import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { promisify } from 'util';
import { VK_MAX_VIDEO_BYTES, VkVideoKindMode, buildSafeAsciiUploadFilename } from './vkTextSanitizer';

const execFileAsync = promisify(execFile);

export interface VideoProbeResult {
  width: number;
  height: number;
  durationSec: number;
  sizeBytes: number;
  aspectRatio: number; // width / height
  suggestedKind: 'clip' | 'video';
  needsSquareToVerticalConvert: boolean;
  reason: string;
}

function isBlockedPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:')
  ) {
    return true;
  }
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  }
  return false;
}

export function assertSafeExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Некорректный адрес медиафайла.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Разрешены только ссылки http/https.');
  }
  if (isBlockedPrivateHost(parsed.hostname)) {
    throw new Error('Внутренние и локальные адреса заблокированы.');
  }
  return parsed;
}

export function createTempMediaPath(ext = '.mp4'): string {
  const safeExt = ext.startsWith('.') ? ext : `.${ext}`;
  const cleanExt = safeExt.replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
  return path.join(os.tmpdir(), `iismm_vk_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${cleanExt}`);
}

export async function safeUnlink(filePath?: string | null): Promise<void> {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch {
    // ignore missing file
  }
}

/**
 * Streams a remote media file directly to disk without buffering up to 1 GB in Node RAM.
 * Enforces SSRF check (including post-redirect URL) and strict maxBytes cap.
 */
export async function downloadMediaToTempFile(
  mediaUrl: string,
  maxBytes = VK_MAX_VIDEO_BYTES
): Promise<{ filePath: string; filename: string; contentType: string; sizeBytes: number }> {
  const parsed = assertSafeExternalUrl(mediaUrl);
  const res = await fetch(parsed.toString(), {
    method: 'GET',
    redirect: 'follow',
    signal: AbortSignal.timeout(180_000)
  });
  if (!res.ok || !res.body) {
    throw new Error(`Не удалось скачать медиафайл (HTTP ${res.status}).`);
  }

  if (res.url) {
    assertSafeExternalUrl(res.url);
  }

  const declaredLen = Number(res.headers.get('content-length') || 0);
  if (declaredLen > maxBytes) {
    throw new Error(`Файл превышает лимит (${Math.round(maxBytes / 1024 / 1024)} МБ).`);
  }

  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const safeName = buildSafeAsciiUploadFilename('video', contentType, parsed.toString());
  const ext = path.extname(safeName) || '.mp4';
  const filePath = createTempMediaPath(ext);

  let received = 0;
  const writeStream = fs.createWriteStream(filePath);
  const nodeReadable = Readable.fromWeb(res.body as any);

  nodeReadable.on('data', (chunk: Buffer) => {
    received += chunk.length;
    if (received > maxBytes) {
      nodeReadable.destroy(new Error(`Файл превышает лимит (${Math.round(maxBytes / 1024 / 1024)} МБ).`));
    }
  });

  try {
    await pipeline(nodeReadable, writeStream);
  } catch (err) {
    await safeUnlink(filePath);
    throw err;
  }

  if (received === 0) {
    await safeUnlink(filePath);
    throw new Error('Получен пустой медиафайл.');
  }

  return {
    filePath,
    filename: safeName,
    contentType: res.headers.get('content-type') || 'application/octet-stream',
    sizeBytes: received
  };
}

/**
 * Classifies video dimensions & duration for VK Video vs VK Clips (and future Instagram Reels).
 */
export function classifyVideoDimensions(
  width: number,
  height: number,
  durationSec: number,
  sizeBytes = 0,
  mode: VkVideoKindMode = 'auto',
  autoConvertSquare = true
): VideoProbeResult {
  const safeW = Math.max(0, Math.round(width));
  const safeH = Math.max(0, Math.round(height));
  const safeDur = Math.max(0, Number(durationSec) || 0);
  const aspectRatio = safeH > 0 ? safeW / safeH : 16 / 9;

  const isClipDuration = safeDur >= 3 && safeDur <= 180;
  const isClipSize = sizeBytes === 0 || sizeBytes <= VK_MAX_VIDEO_BYTES;
  const isVertical = aspectRatio > 0 && aspectRatio <= 0.78;
  const isSquareOrNearSquare = aspectRatio > 0.78 && aspectRatio <= 1.12;

  let suggestedKind: 'clip' | 'video' = 'video';
  let needsSquareToVerticalConvert = false;
  let reason = 'Горизонтальный формат или длительность более 3 минут — подходит для VK Видео.';

  if (mode === 'video') {
    suggestedKind = 'video';
    reason = 'Выбрана отправка как VK Видео вручную.';
  } else if (mode === 'clip') {
    suggestedKind = 'clip';
    if (isSquareOrNearSquare && autoConvertSquare) {
      needsSquareToVerticalConvert = true;
      reason = 'Квадратное видео будет автоматически приведено к вертикали 9:16 с размытым фоном для VK Клипа.';
    } else if (!isVertical && autoConvertSquare) {
      needsSquareToVerticalConvert = true;
      reason = 'Видео будет автоматически приведено к вертикали 9:16 с размытым фоном для VK Клипа.';
    } else {
      reason = 'Выбрана отправка как VK Клип вручную.';
    }
  } else {
    // Automatic routing
    if (isClipDuration && isClipSize && isVertical) {
      suggestedKind = 'clip';
      reason = 'Вертикальное видео (3–180 сек) — автоматически отправляется в VK Клипы.';
    } else if (isClipDuration && isClipSize && isSquareOrNearSquare && autoConvertSquare) {
      suggestedKind = 'clip';
      needsSquareToVerticalConvert = true;
      reason = 'Квадратное видео (3–180 сек) — конвертируем в 9:16 с размытым фоном и отправляем в VK Клипы.';
    } else if (safeDur > 180) {
      suggestedKind = 'video';
      reason = 'Длительность больше 3 минут — отправляется как VK Видео.';
    } else if (safeDur > 0 && safeDur < 3) {
      suggestedKind = 'video';
      reason = 'Длительность меньше 3 секунд — отправляется как VK Видео.';
    }
  }

  return {
    width: safeW,
    height: safeH,
    durationSec: Number(safeDur.toFixed(2)),
    sizeBytes,
    aspectRatio: Number(aspectRatio.toFixed(3)),
    suggestedKind,
    needsSquareToVerticalConvert,
    reason
  };
}

/**
 * Uses system `ffprobe` to read real video resolution, duration, and file size.
 */
export async function probeVideoFile(
  filePath: string,
  mode: VkVideoKindMode = 'auto',
  autoConvertSquare = true
): Promise<VideoProbeResult> {
  const stat = await fs.promises.stat(filePath);
  const { stdout } = await execFileAsync(
    'ffprobe',
    [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height,duration:format=duration',
      '-of', 'json',
      filePath
    ],
    { timeout: 30_000 }
  );

  const parsed = JSON.parse(stdout || '{}');
  const stream = Array.isArray(parsed?.streams) ? parsed.streams[0] : null;
  const width = Number(stream?.width || 0);
  const height = Number(stream?.height || 0);
  const durationSec = Number(stream?.duration || parsed?.format?.duration || 0);

  return classifyVideoDimensions(width, height, durationSec, stat.size, mode, autoConvertSquare);
}

/**
 * Converts square (1:1) or landscape video into a clean 1080×1920 (9:16) vertical clip
 * with a blurred background fill — reusable for both VK Clips and future Instagram Reels.
 */
export async function convertVideoToVertical9x16(inputPath: string): Promise<string> {
  const outputPath = createTempMediaPath('.mp4');
  const filterComplex =
    '[0:v]split=2[bg][fg];' +
    '[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:2[bgb];' +
    '[fg]scale=1080:1920:force_original_aspect_ratio=decrease[fg2];' +
    '[bgb][fg2]overlay=(W-w)/2:(H-h)/2,setsar=1[vout]';

  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i', inputPath,
        '-filter_complex', filterComplex,
        '-map', '[vout]',
        '-map', '0:a?',
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '23',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-movflags', '+faststart',
        '-t', '180',
        outputPath
      ],
      { timeout: 300_000, maxBuffer: 8 * 1024 * 1024 }
    );
    return outputPath;
  } catch (err) {
    await safeUnlink(outputPath);
    throw new Error(
      `Не удалось конвертировать видео в вертикальный формат 9:16: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}
