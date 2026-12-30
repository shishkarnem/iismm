import { pgQuery } from '../../pg/client/pgHttpClient';
import { getSyncPgDB } from '../../db/postgres';
import { createNotificationInDb } from '../../db/notificationsTable';
import { sendPrivateTelegramNotification } from '../../telegram';
import { resolveRichPublicBaseUrl } from '../../telegram/richMediaHelper';
import { VkPublishSource, formatMskDateTime, sourceLabelRu } from './vkLimitsConfig';

function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function resolveTelegramChatIdForUser(userId: string): Promise<string> {
  const clean = String(userId || '').trim();
  if (!clean) return '';
  const variants =
    clean === '169262990' || clean === '16926299042'
      ? ['16926299042', '169262990']
      : [clean];
  const ph = variants.map((_, i) => `$${i + 1}`).join(',');
  try {
    const res = await pgQuery<{ telegram_id: string }>(
      `SELECT telegram_id FROM users WHERE id IN (${ph}) AND telegram_id IS NOT NULL LIMIT 1`,
      variants
    );
    const tg = String(res.rows?.[0]?.telegram_id || '').trim();
    if (tg && tg !== '0') return tg;
  } catch {
    // ignore
  }
  return '';
}

export async function notifyVkDeferred(params: {
  requesterUserId: string;
  tokenOwnerId: string;
  targetName: string;
  targetType: 'user' | 'group';
  source: VkPublishSource;
  reasonText: string;
  scheduledForMs: number;
  jobId: string;
  textPreview?: string;
  photosCount?: number;
  videosCount?: number;
}): Promise<void> {
  const timeLabel = formatMskDateTime(params.scheduledForMs);
  const targetLabel = params.targetType === 'group' ? 'сообщество' : 'личная страница';
  const sourceLabel = sourceLabelRu(params.source);
  const mediaParts: string[] = [];
  if (params.photosCount && params.photosCount > 0) mediaParts.push(`фото: ${params.photosCount}`);
  if (params.videosCount && params.videosCount > 0) mediaParts.push(`видео: ${params.videosCount}`);
  const mediaInfo = mediaParts.length > 0 ? ` (${mediaParts.join(', ')})` : '';
  const preview = String(params.textPreview || '').replace(/\s+/g, ' ').trim().slice(0, 90);

  const plainMsg =
    `Публикация в ${targetLabel} «${params.targetName}»${mediaInfo} из раздела «${sourceLabel}» перенесена на ${timeLabel}.\n` +
    `Причина: ${params.reasonText}` +
    (preview ? `\nТекст: «${preview}...»` : '');

  const recipientIds = Array.from(
    new Set([String(params.requesterUserId || '').trim(), String(params.tokenOwnerId || '').trim()].filter(Boolean))
  );

  const sqlDb = getSyncPgDB();
  for (const uid of recipientIds) {
    if (sqlDb) {
      try {
        createNotificationInDb(sqlDb, {
          userId: uid,
          type: 'system',
          category: 'system',
          title: `Перенос публикации ВК на ${timeLabel}`,
          message: plainMsg,
          link: '/channels',
          dedupKey: `vk_defer_bell:${params.jobId}:${uid}`
        });
      } catch {
        // non-fatal
      }
    }

    const tgChatId = await resolveTelegramChatIdForUser(uid);
    if (tgChatId && /^\d+$/.test(tgChatId)) {
      const appBase = resolveRichPublicBaseUrl().replace(/\/+$/, '');
      const htmlMsg =
        `⏳ <b>Перенос публикации во ВКонтакте</b>\n\n` +
        `<b>Площадка:</b> ${escapeHtml(params.targetName)} (${escapeHtml(targetLabel)})\n` +
        `<b>Источник:</b> ${escapeHtml(sourceLabel)}${escapeHtml(mediaInfo)}\n` +
        `<b>Новое время:</b> ${escapeHtml(timeLabel)}\n` +
        `<blockquote><b>Причина:</b> ${escapeHtml(params.reasonText)}` +
        (preview ? `\n<b>Фрагмент:</b> «${escapeHtml(preview)}...»` : '') +
        `</blockquote>\n\n` +
        `Посмотреть очередь и изменить время можно в разделе «Каналы».`;

      await sendPrivateTelegramNotification(
        Number(tgChatId),
        htmlMsg,
        {
          inline_keyboard: [[{ text: 'Каналы и очередь', url: `${appBase}/channels` }]]
        },
        {
          userId: uid,
          category: 'publish',
          type: 'system',
          title: `Перенос публикации во ВКонтакте`,
          link: '/channels',
          dedupKey: `vk_defer_tg:${params.jobId}:${uid}`
        }
      ).catch(() => null);
    }
  }
}

export async function notifyVkDeferredResult(params: {
  requesterUserId: string;
  targetName: string;
  jobId: string;
  ok: boolean;
  postUrl?: string;
  error?: string;
}): Promise<void> {
  const uid = String(params.requesterUserId || '').trim();
  if (!uid) return;

  const title = params.ok
    ? `Отложенный пост ВК опубликован`
    : `Ошибка публикации отложенного поста ВК`;
  const msg = params.ok
    ? `Перенесённая публикация для «${params.targetName}» успешно вышла.${params.postUrl ? ` Ссылка: ${params.postUrl}` : ''}`
    : `Не удалось опубликовать перенесённый пост для «${params.targetName}»: ${params.error || 'неизвестная ошибка'}`;

  const sqlDb = getSyncPgDB();
  if (sqlDb) {
    try {
      createNotificationInDb(sqlDb, {
        userId: uid,
        type: 'system',
        category: 'system',
        title,
        message: msg,
        link: params.postUrl || '/channels',
        dedupKey: `vk_defer_res:${params.jobId}:${params.ok ? 'ok' : 'err'}`
      });
    } catch {
      // non-fatal
    }
  }

  const tgChatId = await resolveTelegramChatIdForUser(uid);
  if (tgChatId && /^\d+$/.test(tgChatId)) {
    const appBase = resolveRichPublicBaseUrl().replace(/\/+$/, '');
    const html = params.ok
      ? `🚀 <b>Отложенная публикация ВК вышла</b>\n\n<b>Площадка:</b> ${escapeHtml(params.targetName)}`
      : `⚠️ <b>Не удалось опубликовать отложенный пост ВК</b>\n\n<b>Площадка:</b> ${escapeHtml(params.targetName)}\n<blockquote><b>Причина:</b> ${escapeHtml(params.error || 'ошибка')}</blockquote>`;

    const buttons = params.ok
      ? [
          ...(params.postUrl ? [[{ text: 'Открыть пост во ВКонтакте', url: params.postUrl }]] : []),
          [{ text: 'Каналы и очередь', url: `${appBase}/channels` }]
        ]
      : [[{ text: 'Открыть каналы и очередь', url: `${appBase}/channels` }]];

    await sendPrivateTelegramNotification(
      Number(tgChatId),
      html,
      { inline_keyboard: buttons },
      {
        userId: uid,
        category: 'publish',
        type: 'system',
        title,
        link: params.postUrl || '/channels',
        dedupKey: `vk_defer_res_tg:${params.jobId}:${params.ok ? 'ok' : 'err'}`
      }
    ).catch(() => null);
  }
}
