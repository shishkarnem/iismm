import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { promisify } from 'util';
import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { registerFileInStorage } from '../db/filesTable';
import { flushPendingPgWrites, getPgDB, savePgDB } from '../db/postgres';
import { uploadBufferToProTalkTgf } from '../pg/client/tgfUploadClient';
import { createTempMediaPath, probeVideoFile, safeUnlink } from '../vk/media/vkVideoProbe';
import {
  AUTO_COMPRESS_MAX_DURATION_SEC,
  S3_TEMP_TTL,
  TG_SAFE_VIDEO_MAX_BYTES,
  TG_SAFE_VIDEO_TARGET_MB,
  uploadFileToS3Ttl
} from './s3TtlClient';

const execFileAsync = promisify(execFile);

export interface VideoCompressResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  outputPath?: string;
  outputSizeBytes?: number;
  durationSec: number;
  width: number;
  height: number;
  targetWidth?: number;
  targetHeight?: number;
  usedVideoKbps?: number;
  usedAudioKbps?: number;
}

export interface CompressedVideoWorkflowResult {
  permanentUrl: string;
  isPermanent: boolean;
  originalTempUrl: string;
  originalExpiresHuman: string;
  originalSizeBytes: number;
  compressedSizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  targetMb: number;
  compressionRatio: number;
}

function chooseTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  videoKbps: number
): { maxShortSide: number; filter: string } {
  const safeW = Math.max(2, srcWidth || 1280);
  const safeH = Math.max(2, srcHeight || 720);
  const isPortrait = safeH > safeW;
  const isSquare = Math.abs(safeW - safeH) <= 24;

  let maxShortSide = 720;
  if (videoKbps >= 2200) {
    maxShortSide = 1080;
  } else if (videoKbps >= 900) {
    maxShortSide = 720;
  } else if (videoKbps >= 500) {
    maxShortSide = 540;
  } else {
    maxShortSide = 480;
  }

  // Never upscale small sources
  const actualShortSide = Math.min(safeW, safeH);
  const chosenShort = Math.min(actualShortSide, maxShortSide);
  const evenShort = Math.max(2, Math.floor(chosenShort / 2) * 2);

  if (isSquare) {
    const dim = Math.max(2, Math.floor(Math.min(Math.max(safeW, safeH), evenShort) / 2) * 2);
    return {
      maxShortSide: dim,
      filter: `scale=${dim}:${dim}:force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2`
    };
  }
  if (isPortrait) {
    return {
      maxShortSide: evenShort,
      filter: `scale=${evenShort}:-2`
    };
  }
  return {
    maxShortSide: evenShort,
    filter: `scale=-2:${evenShort}`
  };
}

async function cleanupPassLogs(passLogPrefix: string): Promise<void> {
  const candidates = [
    passLogPrefix,
    `${passLogPrefix}-0.log`,
    `${passLogPrefix}-0.log.mbtree`,
    `${passLogPrefix}-1.log`,
    `${passLogPrefix}-1.log.mbtree`
  ];
  await Promise.all(candidates.map((p) => safeUnlink(p)));
}

async function runTwoPassH264Encode(params: {
  inputPath: string;
  outputPath: string;
  scaleFilter: string;
  videoKbps: number;
  audioKbps: number;
  preset?: 'fast' | 'medium';
}): Promise<number> {
  const passLogPrefix = path.join(os.tmpdir(), `iismm_pass_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`);
  const nullDev = process.platform === 'win32' ? 'NUL' : '/dev/null';
  const preset = params.preset || 'medium';
  const maxRate = Math.round(params.videoKbps * 1.35);
  const bufSize = Math.round(params.videoKbps * 2);

  const commonArgs = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    params.inputPath,
    '-vf',
    params.scaleFilter,
    '-c:v',
    'libx264',
    '-preset',
    preset,
    '-pix_fmt',
    'yuv420p',
    '-b:v',
    `${params.videoKbps}k`,
    '-maxrate',
    `${maxRate}k`,
    '-bufsize',
    `${bufSize}k`,
    '-passlogfile',
    passLogPrefix
  ];

  try {
    // Pass 1 (video analysis only)
    await execFileAsync('ffmpeg', [...commonArgs, '-pass', '1', '-an', '-f', 'mp4', nullDev], {
      timeout: 600_000,
      maxBuffer: 10 * 1024 * 1024
    });

    // Pass 2 (final H.264 + AAC MP4 with faststart for Telegram / web streaming)
    await execFileAsync(
      'ffmpeg',
      [
        ...commonArgs,
        '-pass',
        '2',
        '-c:a',
        'aac',
        '-b:a',
        `${params.audioKbps}k`,
        '-ac',
        '2',
        '-movflags',
        '+faststart',
        params.outputPath
      ],
      {
        timeout: 600_000,
        maxBuffer: 10 * 1024 * 1024
      }
    );

    const stat = await fs.promises.stat(params.outputPath);
    return stat.size;
  } finally {
    await cleanupPassLogs(passLogPrefix);
  }
}

/**
 * Compresses a local video file to fit under targetMb using 2-pass H.264 (libx264 + AAC).
 * Preserves aspect ratio cleanly without cropping.
 */
export async function compressVideoFileToTarget(params: {
  inputPath: string;
  targetMb?: number;
  maxDurationForAutoSec?: number;
  autoMode?: boolean;
  onProgress?: (text: string) => void;
}): Promise<VideoCompressResult> {
  const safeTargetMb = Math.min(100, Math.max(2, Number(params.targetMb) || TG_SAFE_VIDEO_TARGET_MB));
  const targetBytes = Math.floor(safeTargetMb * 1024 * 1024);
  const maxAutoSec = Number(params.maxDurationForAutoSec) || AUTO_COMPRESS_MAX_DURATION_SEC;

  const probe = await probeVideoFile(params.inputPath, 'auto', false);
  const durationSec = Math.max(0.5, Number(probe.durationSec) || 0);
  if (!probe.durationSec || probe.durationSec <= 0) {
    return {
      ok: false,
      skipped: true,
      reason: 'Не удалось определить длительность видеофайла.',
      durationSec: 0,
      width: probe.width,
      height: probe.height
    };
  }

  if (params.autoMode && durationSec > maxAutoSec) {
    const mins = (durationSec / 60).toFixed(1);
    return {
      ok: false,
      skipped: true,
      reason: `Видео длиннее 5 минут (${mins} мин) — автосжатие пропущено, чтобы не терять качество.`,
      durationSec,
      width: probe.width,
      height: probe.height
    };
  }

  // Reserve 6% overhead for MP4 container/moov/audio peaks
  const usableBits = targetBytes * 8 * 0.94;
  const totalKbps = Math.floor(usableBits / durationSec / 1000);
  const audioKbps = durationSec > 180 ? 64 : durationSec > 90 ? 80 : 96;
  const initialVideoKbps = Math.max(120, Math.min(4500, totalKbps - audioKbps));

  if (totalKbps - audioKbps < 100) {
    return {
      ok: false,
      skipped: true,
      reason: `Слишком большая длительность (${Math.round(durationSec / 60)} мин) для целевого размера ${safeTargetMb} МБ.`,
      durationSec,
      width: probe.width,
      height: probe.height
    };
  }

  const { filter } = chooseTargetDimensions(probe.width, probe.height, initialVideoKbps);
  const outputPath = createTempMediaPath('.mp4');

  try {
    params.onProgress?.(`Двухпроходное сжатие до ${safeTargetMb} МБ...`);
    let outSize = await runTwoPassH264Encode({
      inputPath: params.inputPath,
      outputPath,
      scaleFilter: filter,
      videoKbps: initialVideoKbps,
      audioKbps,
      preset: durationSec > 180 ? 'fast' : 'medium'
    });

    // Safety retry if container overhead pushed output slightly above targetBytes
    if (outSize > targetBytes) {
      const retryVideoKbps = Math.max(110, Math.floor(initialVideoKbps * (targetBytes / outSize) * 0.88));
      const retryFilter = chooseTargetDimensions(probe.width, probe.height, retryVideoKbps).filter;
      params.onProgress?.('Точная подгонка размера под лимит...');
      outSize = await runTwoPassH264Encode({
        inputPath: params.inputPath,
        outputPath,
        scaleFilter: retryFilter,
        videoKbps: retryVideoKbps,
        audioKbps: Math.min(audioKbps, 64),
        preset: 'fast'
      });
    }

    const outProbe = await probeVideoFile(outputPath, 'auto', false).catch(() => null);
    return {
      ok: true,
      outputPath,
      outputSizeBytes: outSize,
      durationSec,
      width: probe.width,
      height: probe.height,
      targetWidth: outProbe?.width || probe.width,
      targetHeight: outProbe?.height || probe.height,
      usedVideoKbps: initialVideoKbps,
      usedAudioKbps: audioKbps
    };
  } catch (err: any) {
    await safeUnlink(outputPath);
    throw new Error(`Ошибка сжатия видео: ${err?.message || String(err)}`);
  }
}

/**
 * Full approved workflow:
 * 1) Uploads the original video to ProTalk S3 (/s3f) with explicit TTL = 1h (auto-delete after 60 min).
 * 2) Compresses video via 2-pass ffmpeg to targetMb (default 18.5 MB for Telegram 20 MB limit).
 * 3) If compressed copy is <= 19 MB, saves it permanently to ProTalk TGF (/tgf) and registers in file_storage.
 *    If user explicitly chose targetMb > 19 MB, stores the compressed copy temporarily on /s3f (ttl=1h).
 * 4) Deletes all local temporary files.
 */
export async function processAndStoreCompressedVideo(params: {
  inputPath: string;
  originalFilename: string;
  userId?: string;
  targetMb?: number;
  autoMode?: boolean;
  skipOriginalUpload?: boolean;
  onProgress?: (stage: 'uploading_original' | 'compressing' | 'uploading_permanent', text: string) => void;
}): Promise<CompressedVideoWorkflowResult> {
  const safeTargetMb = Math.min(100, Math.max(2, Number(params.targetMb) || TG_SAFE_VIDEO_TARGET_MB));
  const origStat = await fs.promises.stat(params.inputPath);
  const originalSizeBytes = origStat.size;
  const baseName =
    String(params.originalFilename || 'video.mp4')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 60) || 'video';

  let originalTempUrl = '';
  let originalExpiresHuman = 'через 1 час';

  if (!params.skipOriginalUpload) {
    params.onProgress?.('uploading_original', 'Сохраняем временную ссылку на оригинал (60 мин)...');
    const origUploaded = await uploadFileToS3Ttl({
      filePath: params.inputPath,
      filename: `${baseName}_orig.mp4`,
      mimeType: 'video/mp4',
      ttl: S3_TEMP_TTL
    });
    originalTempUrl = origUploaded.url;
    originalExpiresHuman = origUploaded.expiresHuman;
  }

  let compressedPath: string | undefined;
  try {
    params.onProgress?.('compressing', `Сжимаем видео до ${safeTargetMb} МБ...`);
    const compressed = await compressVideoFileToTarget({
      inputPath: params.inputPath,
      targetMb: safeTargetMb,
      autoMode: params.autoMode,
      onProgress: (text) => params.onProgress?.('compressing', text)
    });

    if (!compressed.ok || !compressed.outputPath) {
      throw new Error(compressed.reason || 'Не удалось сжать видео.');
    }
    compressedPath = compressed.outputPath;
    const compressedSizeBytes = compressed.outputSizeBytes || (await fs.promises.stat(compressedPath)).size;

    const outFilename = `${baseName}_${Math.round(safeTargetMb)}mb_${Date.now()}.mp4`;
    let permanentUrl = '';
    let isPermanent = false;

    if (compressedSizeBytes <= TG_SAFE_VIDEO_MAX_BYTES) {
      params.onProgress?.('uploading_permanent', 'Сохраняем сжатую версию до 19 МБ в постоянное хранилище...');
      const buffer = await fs.promises.readFile(compressedPath);
      const tgf = await uploadBufferToProTalkTgf({
        buffer,
        filename: outFilename,
        mimeType: 'video/mp4'
      });
      permanentUrl = normalizeProTalkMediaUrl(tgf.url) || tgf.url;
      isPermanent = true;

      try {
        const db = await getPgDB();
        registerFileInStorage(db, {
          userId: String(params.userId || '16926299042'),
          name: outFilename,
          originalUrl: permanentUrl,
          mimeType: 'video/mp4',
          fileSize: compressedSizeBytes
        });
        savePgDB();
        await flushPendingPgWrites(5000);
      } catch {
        // non-fatal gallery metadata sync
      }
    } else {
      params.onProgress?.('uploading_permanent', 'Файл больше 19 МБ — сохраняем во временное S3 на 1 час...');
      const tempResult = await uploadFileToS3Ttl({
        filePath: compressedPath,
        filename: outFilename,
        mimeType: 'video/mp4',
        ttl: S3_TEMP_TTL
      });
      permanentUrl = tempResult.url;
      isPermanent = false;
    }

    return {
      permanentUrl,
      isPermanent,
      originalTempUrl,
      originalExpiresHuman,
      originalSizeBytes,
      compressedSizeBytes,
      durationSec: compressed.durationSec,
      width: compressed.targetWidth || compressed.width,
      height: compressed.targetHeight || compressed.height,
      targetMb: safeTargetMb,
      compressionRatio: originalSizeBytes > 0 ? Number((compressedSizeBytes / originalSizeBytes).toFixed(2)) : 1
    };
  } finally {
    await safeUnlink(compressedPath);
  }
}
