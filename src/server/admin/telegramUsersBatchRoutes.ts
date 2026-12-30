import type { Express, Request, Response } from 'express';
import { DB } from '../db';
import {
  getPgDB,
  savePgDB,
  fetchAllUsersFromPg,
  getBotDetailsFromPg,
  updateRow
} from '../db/postgres';
import { getTelegramBotConfig } from '../telegram';
import {
  fetchTelegramBotApi,
  normalizeTelegramGatewayUrl,
  TELEGRAM_GATEWAY_PRESETS
} from '../telegram/apiEndpointFallback';
import {
  ensureUserTelegramAvatarInGallery,
  isRealNonDefaultGalleryUrl,
  isUserCustomManualAvatar,
  expandShortGalleryUrlToFull
} from '../channelAvatarService';
import { isDefaultBrandAvatarUrl, normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { analyzeBatchTelemetryAndRecommend } from './mailing/mailingAdaptiveLoad';

async function resolveActiveBotApiAndToken(): Promise<{
  apiBaseUrl: string;
  proxyType: string;
  botToken: string;
}> {
  try {
    const cfg = await getTelegramBotConfig();
    if (cfg?.botToken) {
      return {
        apiBaseUrl: normalizeTelegramGatewayUrl(cfg.apiBaseUrl),
        proxyType: cfg.proxyType || 'dialog_ai',
        botToken: cfg.botToken
      };
    }
  } catch {}

  const botDetails = getBotDetailsFromPg();
  const fallbackToken =
    (botDetails && botDetails.bot_token) ||
    DB.getSettings()?.telegramBotToken ||
    '8142466188:AAHmgvq2mvwvKl4v1IOsSkFxE3FxPmfXn_o';
  return {
    apiBaseUrl: TELEGRAM_GATEWAY_PRESETS.dialog_ai,
    proxyType: 'dialog_ai',
    botToken: fallbackToken
  };
}

export function computeUsersStatsFromRows(rows: any[]) {
  const total = rows.length;
  let withTelegramCount = 0;
  let active = 0;
  let blocked = 0;
  let deleted = 0;
  let admins = 0;
  let fullGalleryPhotos = 0;

  for (const r of rows) {
    const tgNum = Number(r.telegram_id || 0);
    if (tgNum > 0) withTelegramCount += 1;
    if (r.status === 'Активный') active += 1;
    else if (r.status === 'Блок') blocked += 1;
    else if (r.status === 'Удален') deleted += 1;
    if (r.role === 'admin') admins += 1;
    if (isRealNonDefaultGalleryUrl(r.user_avatar) || isRealNonDefaultGalleryUrl(r.photo_url)) {
      fullGalleryPhotos += 1;
    }
  }

  return {
    total,
    withTelegramCount,
    active,
    blocked,
    deleted,
    admins: Math.max(1, admins),
    fullGalleryPhotos
  };
}

export interface MainUsersSyncBatchLog {
  userId: string;
  telegramId: number | null;
  label: string;
  status: string;
  photoUpdated: boolean;
  note: string;
}

export async function runMainUsersSyncBatch(params: {
  offset: number;
  batchSize?: number;
  delayMs?: number;
  syncPhotos?: boolean;
  shouldAbort?: () => boolean;
}) {
  const db = await getPgDB();
  const allRows = fetchAllUsersFromPg();
  const totalUsers = allRows.length;

  const offset = Math.max(0, Number(params.offset) || 0);
  const batchSize = Math.min(100, Math.max(1, Number(params.batchSize) || 8));
  const delayMs = Math.min(90000, Math.max(150, Number(params.delayMs) || 350));
  const syncPhotos = params.syncPhotos !== false;

  if (offset >= totalUsers) {
    const finalStats = computeUsersStatsFromRows(allRows);
    return {
      processedInBatch: 0,
      nextOffset: totalUsers,
      hasMore: false,
      totalUsers,
      percent: 100,
      batchDurationMs: 0,
      stats: finalStats,
      batchLogs: [] as MainUsersSyncBatchLog[],
      adaptiveRecommendation: {
        loadLevel: 'normal' as const,
        avgMsPerRecipient: 0,
        recommendedBatchSize: batchSize,
        recommendedDelayMs: delayMs,
        recommendedConcurrency: 1,
        shouldAdjust: false,
        reason: 'Все пользователи в базе проверены.'
      }
    };
  }

  const slice = allRows.slice(offset, offset + batchSize);
  const { apiBaseUrl, proxyType, botToken } = await resolveActiveBotApiAndToken();
  const startedAt = Date.now();
  let transientErrors = 0;
  let rateLimitCount = 0;
  let maxRetryAfterSec = 0;
  const waveSize = Math.min(8, Math.max(1, slice.length));
  const batchResults: MainUsersSyncBatchLog[] = [];

  for (let wStart = 0; wStart < slice.length; wStart += waveSize) {
    if (params.shouldAbort?.()) break;
    const wave = slice.slice(wStart, wStart + waveSize);
    const waveResults: MainUsersSyncBatchLog[] = await Promise.all(
      wave.map(async (row: any) => {
      const userId = String(row.id || '');
      const tgNum = Number(row.telegram_id || 0);
      const displayLabel =
        row.username || row.first_name || row.email || `Пользователь ${userId}`;

      const hasManualCustom = isUserCustomManualAvatar(db, row.user_avatar, row.photo_url, userId);
      const expandedUserAvatar =
        expandShortGalleryUrlToFull(db, row.user_avatar) || normalizeProTalkMediaUrl(row.user_avatar);
      const cleanUserAvatar = hasManualCustom ? expandedUserAvatar : '';

      if (!tgNum || tgNum <= 0) {
        const expandedPhoto =
          expandShortGalleryUrlToFull(db, row.photo_url) || normalizeProTalkMediaUrl(row.photo_url);
        const cleanPhoto = isDefaultBrandAvatarUrl(expandedPhoto) ? '' : expandedPhoto;
        if (cleanPhoto !== String(row.photo_url || '') || cleanUserAvatar !== String(row.user_avatar || '')) {
          try {
            db.run('UPDATE users SET photo_url = ?, user_avatar = ? WHERE id = ?', [
              cleanPhoto,
              cleanUserAvatar,
              userId
            ]);
            DB.updateUser(userId, { photoUrl: cleanPhoto, userAvatar: cleanUserAvatar });
            updateRow('users', userId, { photo_url: cleanPhoto, user_avatar: cleanUserAvatar }).catch(() => null);
          } catch {}
        }
        return {
          userId,
          telegramId: null,
          label: displayLabel,
          status: String(row.status || 'Активный'),
          photoUpdated: false,
          note: 'Аккаунт по почте (без Telegram)'
        };
      }

      const existingStatus: 'Активный' | 'Блок' | 'Удален' =
        row.status === 'Блок' || row.status === 'Удален' ? row.status : 'Активный';
      let nextStatus: 'Активный' | 'Блок' | 'Удален' = existingStatus;
      let statusUncertainNote = '';
      let parsedFirst = String(row.first_name || '');
      let parsedLast = String(row.last_name || '');
      let parsedUsername = String(row.username || '');
      let parsedBio = String(row.bio || '');

      try {
        const actData = await fetchTelegramBotApi({
          primaryBase: apiBaseUrl,
          proxyType,
          token: botToken,
          endpoint: `sendChatAction?chat_id=${tgNum}&action=typing`,
          timeoutMs: 7000
        });
        if (actData?.ok) {
          nextStatus = 'Активный';
        } else {
          const desc = String(actData?.description || '').toLowerCase();
          const retryMatch = desc.match(/retry[_\s-]*after[:\s]*(\d+)/i);
          if (retryMatch) {
            rateLimitCount++;
            transientErrors++;
            maxRetryAfterSec = Math.max(maxRetryAfterSec, parseInt(retryMatch[1], 10));
            nextStatus = existingStatus;
            statusUncertainNote = 'лимит TG (429), статус сохранён';
          } else if (desc.includes('429') || desc.includes('too many requests')) {
            rateLimitCount++;
            transientErrors++;
            nextStatus = existingStatus;
            statusUncertainNote = 'лимит TG (429), статус сохранён';
          } else if (
            desc.includes('bot was blocked') ||
            desc.includes("can't initiate conversation") ||
            desc.includes('user blocked')
          ) {
            nextStatus = 'Блок';
          } else if (
            desc.includes('user is deactivated') ||
            desc.includes('input_user_deactivated') ||
            desc.includes('chat not found') ||
            desc.includes('peer_id_invalid') ||
            desc.includes('user not found')
          ) {
            nextStatus = 'Удален';
          } else {
            // Rate limit (429), proxy 403/5xx, or unknown response — keep existing status untouched
            transientErrors++;
            nextStatus = existingStatus;
            statusUncertainNote = 'нет явного ответа TG, статус сохранён';
          }
        }
      } catch {
        transientErrors++;
        nextStatus = existingStatus;
        statusUncertainNote = 'ошибка сети, статус сохранён';
      }

      try {
        const chatData = await fetchTelegramBotApi({
          primaryBase: apiBaseUrl,
          proxyType,
          token: botToken,
          endpoint: `getChat?chat_id=${tgNum}`,
          timeoutMs: 7000
        });
        if (chatData?.ok && chatData.result) {
          const ch = chatData.result;
          if (ch.first_name) parsedFirst = String(ch.first_name).trim();
          if (ch.last_name !== undefined) parsedLast = String(ch.last_name || '').trim();
          if (ch.username) {
            const cleanU = String(ch.username).replace(/^@/, '').trim();
            parsedUsername = `@${cleanU}`;
          }
          if (ch.bio) parsedBio = String(ch.bio).trim();
        }
      } catch {}

      const expandedPhoto =
        expandShortGalleryUrlToFull(db, row.photo_url) || normalizeProTalkMediaUrl(row.photo_url);
      let currentPhoto = isDefaultBrandAvatarUrl(expandedPhoto) ? '' : expandedPhoto;
      let photoUpdated = false;

      if (syncPhotos && (nextStatus === 'Активный' || (!currentPhoto && parsedUsername))) {
        if (!hasManualCustom) {
          try {
            const uploadedFull = await ensureUserTelegramAvatarInGallery(
              tgNum,
              userId,
              currentPhoto || undefined,
              true
            );
            if (uploadedFull && isRealNonDefaultGalleryUrl(uploadedFull)) {
              photoUpdated = uploadedFull !== currentPhoto;
              currentPhoto = uploadedFull;
            }
          } catch {}
        } else if (!isRealNonDefaultGalleryUrl(currentPhoto)) {
          try {
            const uploadedFull = await ensureUserTelegramAvatarInGallery(
              tgNum,
              userId,
              undefined,
              true
            );
            if (uploadedFull && isRealNonDefaultGalleryUrl(uploadedFull)) {
              currentPhoto = uploadedFull;
            }
          } catch {}
        }
      }

      try {
        db.run(
          `UPDATE users
           SET status = ?,
               first_name = ?,
               last_name = ?,
               username = ?,
               bio = ?,
               photo_url = ?,
               user_avatar = ?
           WHERE id = ?`,
          [
            nextStatus,
            parsedFirst,
            parsedLast,
            parsedUsername,
            parsedBio,
            currentPhoto,
            cleanUserAvatar,
            userId
          ]
        );
      } catch {}

      try {
        DB.updateUser(userId, {
          firstName: parsedFirst,
          lastName: parsedLast,
          username: parsedUsername,
          photoUrl: currentPhoto,
          userAvatar: cleanUserAvatar
        });
      } catch {}

      updateRow('users', userId, {
        status: nextStatus,
        first_name: parsedFirst,
        last_name: parsedLast,
        username: parsedUsername,
        bio: parsedBio,
        photo_url: currentPhoto,
        user_avatar: cleanUserAvatar
      }).catch(() => null);

      return {
        userId,
        telegramId: tgNum,
        label: parsedUsername || parsedFirst || displayLabel,
        status: nextStatus,
        photoUpdated,
        note: statusUncertainNote
          ? `${nextStatus} • ${statusUncertainNote}`
          : hasManualCustom
          ? `${nextStatus} • своя аватарка сохранена`
          : photoUpdated
          ? `${nextStatus} • фото Telegram обновлено`
          : nextStatus
      };
    })
  );
    batchResults.push(...waveResults);
    if (wStart + waveSize < slice.length && delayMs > 0) {
      let remaining = delayMs;
      while (remaining > 0) {
        if (params.shouldAbort?.()) break;
        const step = Math.min(250, remaining);
        await new Promise((r) => setTimeout(r, step));
        remaining -= step;
      }
    }
  }

  const batchDurationMs = Date.now() - startedAt;
  savePgDB();

  const processedCount = batchResults.length;
  const nextOffset = Math.min(totalUsers, offset + processedCount);
  const hasMore = nextOffset < totalUsers;
  const percent = totalUsers > 0 ? Math.min(100, Math.round((nextOffset / totalUsers) * 100)) : 100;

  const updatedRows = fetchAllUsersFromPg();
  const stats = computeUsersStatsFromRows(updatedRows);

  const adaptiveRecommendation = analyzeBatchTelemetryAndRecommend({
    channel: 'telegram_rich',
    currentBatchSize: batchSize,
    currentDelayMs: delayMs,
    currentConcurrency: Math.min(waveSize, Math.max(1, processedCount)),
    processedInBatch: Math.max(1, processedCount),
    batchDurationMs,
    transientErrors,
    rateLimitCount,
    retryAfterSec: maxRetryAfterSec || undefined,
    weightScore: syncPhotos ? 'medium' : 'light'
  });

  return {
    processedInBatch: processedCount,
    nextOffset,
    hasMore,
    totalUsers,
    percent,
    batchDurationMs,
    stats,
    batchLogs: batchResults,
    adaptiveRecommendation
  };
}

export function registerTelegramUsersBatchRoutes(app: Express) {
  /**
   * 1. Инициализация каскадного обновления пользователей Telegram
   */
  app.get('/api/admin/tg-users-sync/init', async (_req: Request, res: Response) => {
    try {
      await getPgDB();
      const rows = fetchAllUsersFromPg();
      const stats = computeUsersStatsFromRows(rows);
      res.json({
        success: true,
        totalUsers: rows.length,
        withTelegramCount: stats.withTelegramCount,
        recommendedBatchSize: 8,
        stats
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err.message || 'Не удалось получить список пользователей для проверки'
      });
    }
  });

  /**
   * 2. Пакетная каскадная проверка пользователей Telegram (совместимость со старым клиентом)
   */
  app.post('/api/admin/tg-users-sync/batch', async (req: Request, res: Response) => {
    try {
      const result = await runMainUsersSyncBatch({
        offset: parseInt(String(req.body?.offset ?? 0), 10) || 0,
        batchSize: parseInt(String(req.body?.batchSize ?? 8), 10) || 8,
        syncPhotos: req.body?.syncPhotos !== false
      });
      res.json({ success: true, ...result });
    } catch (err: any) {
      console.error('[tg-users-sync/batch] Error:', err);
      res.status(500).json({
        success: false,
        error: err.message || 'Ошибка при пакетном обновлении пользователей Telegram'
      });
    }
  });
}
