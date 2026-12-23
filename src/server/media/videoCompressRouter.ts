import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import multer from 'multer';
import os from 'os';
import path from 'path';
import { assertSafeExternalUrl, safeUnlink } from '../vk/media/vkVideoProbe';
import {
  S3_TEMP_TTL,
  S3TtlOption,
  TG_SAFE_VIDEO_TARGET_MB,
  uploadFileToS3Ttl,
  uploadUrlToS3Ttl
} from './s3TtlClient';
import {
  PRIORITY_COMPRESS_COST_IIRKY,
  boostJobToPriority,
  enqueueVideoCompressJob,
  getQueueOverview,
  getVideoCompressJob
} from './videoCompressQueue';

export const videoCompressRouter = Router();

const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1 GB max input video

const diskUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const ext = path.extname(String(file.originalname || 'file.bin')).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10) || '.bin';
      cb(null, `iismm_up_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`);
    }
  }),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1
  }
});

function resolveRequestUserId(req: Request): string {
  return String(req.headers['x-user-id'] || req.body?.userId || req.query?.userId || '').trim();
}

function resolveUserAllowedTtl(raw: unknown): S3TtlOption {
  const val = String(raw || '').trim().toLowerCase();
  if (val === '3d') return '3d';
  return S3_TEMP_TTL;
}

// Public queue overview (free vs priority count, ETA, cost)
videoCompressRouter.get('/video/queue-status', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    ...getQueueOverview()
  });
});

// Poll status of a single compression job
videoCompressRouter.get('/video/jobs/:jobId', (req: Request, res: Response) => {
  const job = getVideoCompressJob(String(req.params.jobId || ''));
  if (!job) {
    res.status(404).json({ ok: false, error: 'Задача сжатия не найдена или устарела.' });
    return;
  }
  res.json({
    ok: true,
    job,
    priorityCost: PRIORITY_COMPRESS_COST_IIRKY
  });
});

// Boost a queued free job ahead of free jobs for 10 Iirky
videoCompressRouter.post('/video/jobs/:jobId/boost', async (req: Request, res: Response) => {
  const userId = resolveRequestUserId(req);
  const result = await boostJobToPriority(String(req.params.jobId || ''), userId);
  if (!result.ok) {
    res.status(result.statusCode || 400).json({ ok: false, error: result.error });
    return;
  }
  res.json({ ok: true, job: result.job });
});

// Enqueue video compression job (either external URL or uploaded video file)
videoCompressRouter.post('/video/compress', diskUpload.single('file'), async (req: Request, res: Response) => {
  const uploadedFile = req.file;
  try {
    const userId = resolveRequestUserId(req);
    const rawUrl = String(req.body?.url || '').trim();
    const priority = req.body?.priority === true || req.body?.priority === 'true' || req.body?.priority === '1';
    const targetMb = Number(req.body?.targetMb) || TG_SAFE_VIDEO_TARGET_MB;

    if (!uploadedFile && !rawUrl) {
      res.status(400).json({ ok: false, error: 'Передайте видеофайл или укажите ссылку на видео.' });
      return;
    }

    if (rawUrl && !uploadedFile) {
      assertSafeExternalUrl(rawUrl);
    }

    const enqueued = await enqueueVideoCompressJob({
      userId,
      sourceUrl: uploadedFile ? undefined : rawUrl,
      localFilePath: uploadedFile?.path,
      originalFilename: uploadedFile?.originalname || path.basename(rawUrl.split('?')[0] || 'video.mp4'),
      targetMb,
      priority
    });

    if (!enqueued.ok || !enqueued.job) {
      await safeUnlink(uploadedFile?.path);
      res.status(enqueued.statusCode || 400).json({ ok: false, error: enqueued.error });
      return;
    }

    res.json({
      ok: true,
      job: enqueued.job,
      jobId: enqueued.job.jobId,
      priority: enqueued.job.priority,
      cost: enqueued.job.priorityCost,
      position: enqueued.job.queuePosition,
      queueLength: enqueued.job.queueLength,
      estimatedWaitSec: enqueued.job.estimatedWaitSec
    });
  } catch (err: any) {
    await safeUnlink(uploadedFile?.path);
    res.status(400).json({
      ok: false,
      error: err?.message || 'Не удалось запустить сжатие видео.'
    });
  }
});

// Create temporary S3 TTL link (default 1h, max 3d for user uploads — never infinite)
videoCompressRouter.post('/s3/temp-upload', diskUpload.single('file'), async (req: Request, res: Response) => {
  const uploadedFile = req.file;
  try {
    const ttl = resolveUserAllowedTtl(req.body?.ttl);
    const rawUrl = String(req.body?.url || '').trim();

    if (uploadedFile) {
      const result = await uploadFileToS3Ttl({
        filePath: uploadedFile.path,
        filename: uploadedFile.originalname || 'file.bin',
        mimeType: uploadedFile.mimetype || 'application/octet-stream',
        ttl
      });
      res.json({
        ok: true,
        url: result.url,
        storage: result.storage,
        key: result.key,
        expiresHuman: result.expiresHuman,
        ttlSeconds: result.ttlSeconds,
        ttl: result.ttl
      });
      return;
    }

    if (!rawUrl) {
      res.status(400).json({ ok: false, error: 'Передайте файл или ссылку для создания временного адреса.' });
      return;
    }

    assertSafeExternalUrl(rawUrl);
    const result = await uploadUrlToS3Ttl({
      sourceUrl: rawUrl,
      ttl
    });

    res.json({
      ok: true,
      url: result.url,
      storage: result.storage,
      key: result.key,
      expiresHuman: result.expiresHuman,
      ttlSeconds: result.ttlSeconds,
      ttl: result.ttl
    });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'Не удалось создать временную ссылку S3.'
    });
  } finally {
    await safeUnlink(uploadedFile?.path);
  }
});
