import type { Express, Request, Response } from 'express';
import { getPgDB, getUserFromPg, normalizeUserId, pgQuery } from '../../db/postgres';
import { DB } from '../../db';
import {
  deleteCrosspostChannel,
  getCrosspostChannelById,
  listCrosspostChannels,
  listCrosspostJobs,
  toSafeChannelView,
  upsertCrosspostChannel
} from './platformChannelsRepo';
import {
  publishToMultipleChannels,
  retryCrosspostJobById,
  validateAndPersistCrosspostChannel
} from './platformDispatchService';
import {
  generateStrongEncryptionKey,
  getCrosspostAdminSettingsPublicView,
  getCrosspostRuntimeSettings,
  loadCrosspostSettingsFromDb,
  saveCrosspostAdminSettings
} from './platformSettingsRepo';
import {
  decryptChannelSecret,
  validateExternalHttpUrl,
  type CrosspostChannelConfig,
  type CrosspostPlatform
} from './platformTypes';

const ALLOWED_PLATFORMS = new Set<CrosspostPlatform>(['discord', 'okru', 'pinterest', 'max', 'aggregator']);
const DISCORD_WEBHOOK_HOSTS = ['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com'];
const PRIMARY_ADMIN_IDS = new Set(['16926299042', '169262990']);
const PRIMARY_ADMIN_EMAILS = new Set(['airoborent@gmail.com', 'shishkarnem@gmail.com']);

function resolveActorUserId(req: Request): string {
  const raw =
    (req.headers['x-user-id'] as string) ||
    (req.body?.userId as string) ||
    (req.query?.userId as string) ||
    '';
  const trimmed = String(raw || '').trim();
  return trimmed ? normalizeUserId(trimmed) : '';
}

function requireActor(req: Request, res: Response): string | null {
  const userId = resolveActorUserId(req);
  if (!userId) {
    res.status(401).json({ success: false, error: 'Требуется авторизация пользователя' });
    return null;
  }
  return userId;
}

async function resolveIsAdmin(req: Request): Promise<{ ok: boolean; userId: string }> {
  const rawUid = String(
    (req.headers['x-user-id'] as string) ||
    (req.body?.userId as string) ||
    (req.query?.userId as string) ||
    ''
  ).trim();
  const normUid = rawUid ? normalizeUserId(rawUid) : '';
  if (!normUid && !rawUid) return { ok: false, userId: '' };
  if (PRIMARY_ADMIN_IDS.has(normUid) || PRIMARY_ADMIN_IDS.has(rawUid)) {
    return { ok: true, userId: normUid || rawUid };
  }
  try {
    await getPgDB().catch(() => null);
    const pgUser = (normUid ? getUserFromPg(normUid) : null) || (rawUid ? getUserFromPg(rawUid) : null);
    const memUser = (normUid ? DB.getUserById(normUid) : null) || (rawUid ? DB.getUserById(rawUid) : null);
    const role = String(pgUser?.role || memUser?.role || '').trim().toLowerCase();
    const email = String(pgUser?.email || memUser?.email || '').trim().toLowerCase();
    if (role === 'admin' || role === 'superadmin' || (email && PRIMARY_ADMIN_EMAILS.has(email))) {
      return { ok: true, userId: normUid || rawUid };
    }
    const dbRes = await pgQuery<{ role?: string; email?: string }>(
      `SELECT role, email FROM users WHERE id = $1 OR id = $2 LIMIT 1`,
      [normUid || rawUid, rawUid || normUid],
      { safeMode: true, timeoutMs: 3000, retries: 0 }
    );
    const row = dbRes?.rows?.[0];
    const dbRole = String(row?.role || '').trim().toLowerCase();
    const dbEmail = String(row?.email || '').trim().toLowerCase();
    if (dbRole === 'admin' || dbRole === 'superadmin' || (dbEmail && PRIMARY_ADMIN_EMAILS.has(dbEmail))) {
      return { ok: true, userId: normUid || rawUid };
    }
  } catch {}
  return { ok: false, userId: normUid || rawUid };
}

async function requireAdmin(req: Request, res: Response): Promise<string | null> {
  const actor = await resolveIsAdmin(req);
  if (!actor.userId) {
    res.status(401).json({ success: false, error: 'Требуется авторизация администратора' });
    return null;
  }
  if (!actor.ok) {
    res.status(403).json({ success: false, error: 'Доступно только администратору системы' });
    return null;
  }
  return actor.userId;
}

async function ensureCrosspostSettingsReady(): Promise<void> {
  const s = getCrosspostRuntimeSettings();
  if (!s.loadedFromDb || !s.okAppKey || !s.okAppSecret) {
    await loadCrosspostSettingsFromDb().catch(() => null);
  }
}

function extractUrlsFromPostRow(row: any): string[] {
  const out: string[] = [];
  const push = (val: any) => {
    const s = String(val || '').trim();
    if (/^https?:\/\//i.test(s) && !out.includes(s)) out.push(s);
  };
  push(row.attachment_url || row.attachmentUrl || row.image_url || row.imageUrl || row.video_url || row.videoUrl);
  const rawArr = row.attachment_urls || row.attachmentUrls || row.album_json || row.albumJson;
  if (typeof rawArr === 'string' && rawArr.trim()) {
    try {
      const parsed = JSON.parse(rawArr);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string') push(item);
          else if (item && typeof item === 'object') push(item.url || item.src || item.file_url || item.mediaUrl);
        }
      }
    } catch {}
  } else if (Array.isArray(rawArr)) {
    for (const item of rawArr) {
      if (typeof item === 'string') push(item);
      else if (item && typeof item === 'object') push(item.url || item.src || item.file_url || item.mediaUrl);
    }
  }
  return out;
}

function sanitizeCrosspostConfig(platform: CrosspostPlatform, raw: any): CrosspostChannelConfig {
  const cfg = raw && typeof raw === 'object' ? raw : {};
  if (platform === 'discord') {
    return {
      discordMode: cfg.discordMode === 'bot' ? 'bot' : 'webhook',
      discordChannelId: String(cfg.discordChannelId || '').trim().slice(0, 64),
      discordUsername: String(cfg.discordUsername || '').trim().slice(0, 80),
      discordAvatarUrl: String(cfg.discordAvatarUrl || '').trim().slice(0, 300)
    };
  }
  if (platform === 'okru') {
    return {
      okGroupId: String(cfg.okGroupId || '').replace(/\D+/g, '').slice(0, 32),
      okAppKey: String(cfg.okAppKey || '').trim().slice(0, 120)
    };
  }
  if (platform === 'pinterest') {
    return {
      pinterestBoardId: String(cfg.pinterestBoardId || '').trim().slice(0, 80),
      pinterestUseSandbox: Boolean(cfg.pinterestUseSandbox)
    };
  }
  if (platform === 'max') {
    return {
      maxChatId: String(cfg.maxChatId || '').trim().slice(0, 80)
    };
  }
  const authType =
    cfg.aggregatorAuthType === 'x_api_key' ||
    cfg.aggregatorAuthType === 'custom_header' ||
    cfg.aggregatorAuthType === 'none'
      ? cfg.aggregatorAuthType
      : 'bearer';
  const targetPlatforms = Array.isArray(cfg.aggregatorTargetPlatforms)
    ? cfg.aggregatorTargetPlatforms.map((x: any) => String(x || '').trim()).filter(Boolean).slice(0, 20)
    : typeof cfg.aggregatorTargetPlatforms === 'string'
    ? cfg.aggregatorTargetPlatforms.split(/[,;\n]+/).map((s: string) => s.trim()).filter(Boolean).slice(0, 20)
    : [];
  return {
    aggregatorMethod: cfg.aggregatorMethod === 'PUT' ? 'PUT' : 'POST',
    aggregatorAuthType: authType,
    aggregatorAuthHeader: String(cfg.aggregatorAuthHeader || 'X-API-Key').trim().slice(0, 64),
    aggregatorTargetPlatforms: targetPlatforms,
    aggregatorPingMode: cfg.aggregatorPingMode === 'head_check' ? 'head_check' : 'post_ping'
  };
}

export function registerExternalCrosspostRoutes(app: Express): void {
  // Warm DB-backed settings cache immediately on server registration
  loadCrosspostSettingsFromDb().catch(() => null);

  // 0. Admin-only settings stored in PostgreSQL app_settings (synchronous cache refresh)
  app.get('/api/crosspost/platforms/admin/settings', async (req: Request, res: Response) => {
    const adminId = await requireAdmin(req, res);
    if (!adminId) return;
    try {
      await loadCrosspostSettingsFromDb();
      res.json({
        success: true,
        settings: getCrosspostAdminSettingsPublicView()
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения настроек кросспостинга' });
    }
  });

  app.post('/api/crosspost/platforms/admin/settings', async (req: Request, res: Response) => {
    const adminId = await requireAdmin(req, res);
    if (!adminId) return;
    try {
      const body = req.body || {};
      const result = await saveCrosspostAdminSettings({
        encryptionKey: typeof body.encryptionKey === 'string' ? body.encryptionKey : undefined,
        clearEncryptionKey: Boolean(body.clearEncryptionKey),
        okAppKey: typeof body.okAppKey === 'string' ? body.okAppKey : undefined,
        okAppSecret: typeof body.okAppSecret === 'string' ? body.okAppSecret : undefined,
        clearOkAppSecret: Boolean(body.clearOkAppSecret)
      });
      res.json({
        success: true,
        settings: result.settings,
        reencryptedCount: result.reencryptedCount,
        message:
          result.reencryptedCount > 0
            ? `Настройки сохранены в базу и сразу применены (перешифровано каналов: ${result.reencryptedCount})`
            : 'Настройки сохранены в базу данных и сразу применены'
      });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'Ошибка сохранения настроек кросспостинга' });
    }
  });

  app.post('/api/crosspost/platforms/admin/generate-key', async (req: Request, res: Response) => {
    const adminId = await requireAdmin(req, res);
    if (!adminId) return;
    try {
      await ensureCrosspostSettingsReady();
      const generated = generateStrongEncryptionKey();
      const result = await saveCrosspostAdminSettings({ encryptionKey: generated });
      res.json({
        success: true,
        settings: result.settings,
        reencryptedCount: result.reencryptedCount,
        message:
          result.reencryptedCount > 0
            ? `Новый ключ шифрования создан и сохранён в базу (перешифровано каналов: ${result.reencryptedCount})`
            : 'Новый надёжный ключ шифрования создан и сохранён в базу данных'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Не удалось сгенерировать ключ' });
    }
  });

  // 1. List user's connected external crosspost channels (secrets masked)
  app.get('/api/crosspost/platforms/channels', async (req: Request, res: Response) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      await ensureCrosspostSettingsReady();
      const channels = await listCrosspostChannels(userId);
      const runtime = getCrosspostRuntimeSettings();
      res.json({
        success: true,
        channels: channels.map(toSafeChannelView),
        globalOkConfigured: Boolean(runtime.okAppKey && runtime.okAppSecret)
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения списка подключений' });
    }
  });

  // 2. Create or update channel
  app.post('/api/crosspost/platforms/channels', async (req: Request, res: Response) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const body = req.body || {};
      const platform = String(body.platform || '').trim() as CrosspostPlatform;
      if (!ALLOWED_PLATFORMS.has(platform)) {
        res.status(400).json({ success: false, error: 'Неподдерживаемая платформа' });
        return;
      }
      const name = String(body.name || '').trim().slice(0, 120);
      if (!name) {
        res.status(400).json({ success: false, error: 'Укажите название подключения' });
        return;
      }

      const config = sanitizeCrosspostConfig(platform, body.config);
      const endpointUrl = String(body.endpointUrl || '').trim();
      const secretToken = String(body.secretToken || '').trim();
      const existing = body.id ? await getCrosspostChannelById(String(body.id), userId) : null;

      if (platform === 'discord' && config.discordMode === 'webhook') {
        const candidateUrl = endpointUrl || existing?.endpointUrl || '';
        const check = validateExternalHttpUrl(candidateUrl, {
          allowedHosts: DISCORD_WEBHOOK_HOSTS,
          requireHttps: true
        });
        if (!check.ok) {
          res.status(400).json({ success: false, error: check.error || 'Укажите корректный Discord Webhook URL' });
          return;
        }
      }
      if (platform === 'aggregator') {
        const candidateUrl = endpointUrl || existing?.endpointUrl || '';
        const check = validateExternalHttpUrl(candidateUrl, { requireHttps: false });
        if (!check.ok) {
          res.status(400).json({ success: false, error: check.error || 'Укажите корректный URL шлюза агрегатора' });
          return;
        }
      }

      let finalSecretToken = secretToken;
      if (platform === 'okru') {
        const incomingAppSecret = String(body.okAppSecret || '').trim();
        let prevAccess = '';
        let prevAppSecret = '';
        if (existing?.secretTokenEncrypted) {
          const dec = decryptChannelSecret(existing.secretTokenEncrypted);
          if (dec.startsWith('{')) {
            try {
              const parsed = JSON.parse(dec);
              prevAccess = String(parsed?.accessToken || '').trim();
              prevAppSecret = String(parsed?.appSecret || '').trim();
            } catch {}
          } else {
            prevAccess = dec.trim();
          }
        }
        const nextAccess = secretToken || prevAccess;
        const nextAppSecret = incomingAppSecret || prevAppSecret;
        if (secretToken || incomingAppSecret) {
          finalSecretToken = JSON.stringify({
            accessToken: nextAccess,
            ...(nextAppSecret ? { appSecret: nextAppSecret } : {})
          });
        } else {
          finalSecretToken = '';
        }
      }

      const saved = await upsertCrosspostChannel({
        id: existing?.id,
        userId,
        platform,
        name,
        endpointUrl,
        secretToken: finalSecretToken,
        config,
        status: platform === 'max' && !finalSecretToken && !existing?.secretTokenEncrypted ? 'future' : 'pending'
      });

      let validationMsg = '';
      if (body.verifyNow !== false && (platform !== 'max' || secretToken || existing?.secretTokenEncrypted)) {
        const check = await validateAndPersistCrosspostChannel(saved.id, userId);
        validationMsg = check.result.message;
        return res.json({
          success: true,
          channel: check.channel ? toSafeChannelView(check.channel) : toSafeChannelView(saved),
          verified: check.result.ok,
          message: validationMsg
        });
      }

      res.json({
        success: true,
        channel: toSafeChannelView(saved),
        verified: false,
        message: platform === 'max'
          ? 'Шаблон канала MAX сохранён на будущее — добавьте токен после оформления НПД/ИП/ООО'
          : 'Подключение сохранено'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка сохранения подключения' });
    }
  });

  // 3. Test connection
  app.post('/api/crosspost/platforms/channels/:id/test', async (req: Request, res: Response) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const { channel, result } = await validateAndPersistCrosspostChannel(String(req.params.id || ''), userId);
      if (!channel) {
        res.status(404).json({ success: false, error: 'Подключение не найдено' });
        return;
      }
      res.json({
        success: true,
        verified: result.ok,
        message: result.message,
        channel: toSafeChannelView(channel)
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка проверки подключения' });
    }
  });

  // 4. Delete channel
  app.delete('/api/crosspost/platforms/channels/:id', async (req: Request, res: Response) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      await deleteCrosspostChannel(String(req.params.id || ''), userId);
      res.json({ success: true, message: 'Подключение удалено' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка удаления подключения' });
    }
  });

  // 5. List recent saved posts owned by user (for one-click crossposting)
  app.get('/api/crosspost/platforms/posts', async (req: Request, res: Response) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      let rows: any[] = [];
      try {
        const q = await pgQuery<any>(
          `SELECT id, title, post_text, content, attachment_url, attachment_urls, image_url, video_url, album_json, created_at
           FROM posts
           WHERE user_id = $1 AND (COALESCE(post_text, '') != '' OR COALESCE(content, '') != '')
           ORDER BY created_at DESC LIMIT 40`,
          [userId],
          { safeMode: true, retries: 1 }
        );
        rows = q.rows || [];
      } catch {
        const db = await getPgDB();
        const local = db.exec(
          `SELECT id, title, post_text, content, attachment_url, attachment_urls, image_url, video_url, album_json, created_at
           FROM posts
           WHERE user_id = ? AND (COALESCE(post_text, '') != '' OR COALESCE(content, '') != '')
           ORDER BY created_at DESC LIMIT 40`,
          [userId]
        );
        if (local[0]) {
          const cols = local[0].columns;
          rows = local[0].values.map((vals) => {
            const obj: Record<string, any> = {};
            cols.forEach((c, idx) => { obj[c] = vals[idx]; });
            return obj;
          });
        }
      }

      const posts = rows.map((r) => ({
        id: String(r.id || ''),
        title: String(r.title || 'Публикация').trim().slice(0, 140),
        text: String(r.post_text || r.content || '').trim(),
        mediaUrls: extractUrlsFromPostRow(r),
        createdAt: String(r.created_at || '')
      }));
      res.json({ success: true, posts });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка загрузки постов' });
    }
  });

  // 6. Publish to one or multiple selected channels
  app.post('/api/crosspost/platforms/publish', async (req: Request, res: Response) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const body = req.body || {};
      const channelIds = Array.isArray(body.channelIds) ? body.channelIds.map(String).filter(Boolean) : [];
      const text = String(body.text || '').trim();
      const title = String(body.title || '').trim();
      const linkUrl = String(body.linkUrl || '').trim();
      const postId = String(body.postId || '').trim();
      const mediaUrls = Array.isArray(body.mediaUrls)
        ? body.mediaUrls.map((u: any) => String(u || '').trim()).filter((u: string) => /^https?:\/\//i.test(u))
        : [];

      if (channelIds.length === 0) {
        res.status(400).json({ success: false, error: 'Выберите хотя бы один канал для публикации' });
        return;
      }
      if (!text && mediaUrls.length === 0) {
        res.status(400).json({ success: false, error: 'Добавьте текст или медиа для публикации' });
        return;
      }

      const outcomes = await publishToMultipleChannels({
        userId,
        channelIds,
        payload: { postId, title, text, mediaUrls, linkUrl }
      });

      const okCount = outcomes.filter((o) => o.ok).length;
      const failCount = outcomes.length - okCount;
      res.json({
        success: true,
        outcomes,
        message:
          failCount === 0
            ? `Успешно опубликовано в ${okCount} канал(ов)`
            : `Опубликовано: ${okCount}, ошибок: ${failCount}`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка публикации' });
    }
  });

  // 7. Job history & retry
  app.get('/api/crosspost/platforms/jobs', async (req: Request, res: Response) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const jobs = await listCrosspostJobs(userId, Number(req.query.limit) || 60);
      res.json({ success: true, jobs });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения журнала публикаций' });
    }
  });

  app.post('/api/crosspost/platforms/jobs/:id/retry', async (req: Request, res: Response) => {
    const userId = requireActor(req, res);
    if (!userId) return;
    try {
      const result = await retryCrosspostJobById(String(req.params.id || ''), userId);
      if ('error' in result) {
        res.status(result.statusCode || 400).json({ success: false, error: result.error });
        return;
      }
      res.json({
        success: true,
        outcome: result,
        message: result.ok ? 'Повторная публикация выполнена успешно' : result.job.errorText || 'Ошибка повторной публикации'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка повтора публикации' });
    }
  });

}
