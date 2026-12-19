import { createNotificationInDb } from '../db/notificationsTable';
import { sendPrivateTelegramNotification } from '../telegram';
import { escapeHtml, formatMskDateTime, formatPubDate, resolvePublicAppBaseUrl } from './promoHelpers';

export function resolveOrganizerTelegramId(db: any, item: any): number | null {
  if (item?.author_telegram_id) {
    const n = Number(item.author_telegram_id);
    if (Number.isFinite(n) && n > 0) return n;
  }
  if (item?.author_id) {
    try {
      const uStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? OR CAST(telegram_id AS TEXT) = ? LIMIT 1');
      uStmt.bind([String(item.author_id), String(item.author_id)]);
      if (uStmt.step()) {
        const tgId = Number(uStmt.getAsObject().telegram_id || 0);
        uStmt.free();
        if (tgId > 0) return tgId;
      } else {
        uStmt.free();
      }
    } catch {}
  }
  return null;
}

export function resolveUserTelegramId(db: any, userId: string): number | null {
  if (!userId) return null;
  try {
    const uStmt = db.prepare('SELECT telegram_id FROM users WHERE id = ? OR CAST(telegram_id AS TEXT) = ? LIMIT 1');
    uStmt.bind([String(userId), String(userId)]);
    if (uStmt.step()) {
      const tgId = Number(uStmt.getAsObject().telegram_id || 0);
      uStmt.free();
      if (tgId > 0) return tgId;
    } else {
      uStmt.free();
    }
  } catch {}
  return null;
}

export async function notifyOrganizerRecruitmentClosed(
  db: any,
  folder: any,
  acceptedParticipants: any[],
  baseUrl: string = resolvePublicAppBaseUrl()
): Promise<void> {
  const cleanTitle = String(folder?.title || 'Папка').trim();
  const { dateStr, timeStr } = formatPubDate(folder?.scheduled_at);
  const dateReadable = folder?.scheduled_at ? `${dateStr} в ${timeStr} (МСК)` : 'не указана';
  const organizerLinkPath = `/folders?tab=folders&scope=my_organized&folderId=${folder.id}`;
  const organizerFullUrl = `${baseUrl}${organizerLinkPath}`;

  const lines: string[] = acceptedParticipants.map((p, idx) => {
    const name = escapeHtml(String(p.channel_name || 'Канал').trim());
    const rawUser = String(p.channel_username || '').replace(/^@/, '').trim();
    const userPart = rawUser ? `@${escapeHtml(rawUser)} — https://t.me/${escapeHtml(rawUser)}` : 'без публичного username';
    const subs = Number(p.subscribers_count || 0);
    const sponsorTag = Number(p.is_sponsor || 0) === 1 ? ' [Спонсор]' : '';
    return `${idx + 1}. <b>${name}</b>${sponsorTag} — ${userPart} (${subs} подп.)`;
  });

  const listChunk = lines.length > 0 ? lines.join('\n') : 'Список участников пуст.';
  const minCount = Number(folder?.min_participants ?? 10);

  if (folder?.author_id) {
    createNotificationInDb(db, {
      userId: String(folder.author_id),
      title: `Набор в папку «${cleanTitle}» окончен`,
      message: `Собрано каналов: ${acceptedParticipants.length} (мин. ${minCount}). Сформируйте папку в Telegram и вставьте ссылку в настройках папки до ${dateReadable}.`,
      type: 'publish',
      link: organizerLinkPath,
      dedupKey: `fld_closed_bell:${folder.id}`
    });
  }

  const orgTgId = resolveOrganizerTelegramId(db, folder);
  if (!orgTgId) return;

  const headerMsg =
    `✅ <b>Набор в папку «${escapeHtml(cleanTitle)}» окончен!</b>\n\n` +
    `📅 <b>Дата и время публикации:</b> ${escapeHtml(dateReadable)}\n` +
    `👥 <b>Собрано каналов:</b> ${acceptedParticipants.length} (минимум: ${minCount})\n\n` +
    `📌 <b>Что нужно сделать дальше:</b>\n` +
    `1) Создайте папку в своем Telegram и добавьте в неё каналы из списка ниже.\n` +
    `2) Скопируйте ссылку на папку (<code>https://t.me/addlist/...</code>).\n` +
    `3) Откройте папку на платформе и вставьте ссылку — она автоматически подставится в посты (<code>{{folder_link}}</code>) и кнопки, а статус станет «Папка готова».\n\n` +
    `📋 <b>Список участников (${acceptedParticipants.length}):</b>\n`;

  const fullText = headerMsg + listChunk;
  const replyMarkup = {
    inline_keyboard: [[{ text: '📁 Открыть папку и вставить ссылку', url: organizerFullUrl }]]
  };

  // Telegram limits messages to 4096 chars; split list safely if huge
  if (fullText.length <= 3900) {
    await sendPrivateTelegramNotification(orgTgId, fullText, replyMarkup, {
      category: 'folders',
      title: `Набор в папку «${cleanTitle}» окончен`,
      link: organizerLinkPath,
      dedupKey: `fld_closed_tg:${folder.id}`
    }).catch(() => {});
  } else {
    await sendPrivateTelegramNotification(orgTgId, headerMsg + '(список ниже)', replyMarkup, {
      category: 'folders',
      title: `Набор в папку «${cleanTitle}» окончен`,
      link: organizerLinkPath,
      dedupKey: `fld_closed_tg:${folder.id}`
    }).catch(() => {});
    let buffer = '';
    for (const line of lines) {
      if ((buffer + '\n' + line).length > 3500) {
        await sendPrivateTelegramNotification(orgTgId, buffer).catch(() => {});
        buffer = line;
      } else {
        buffer = buffer ? `${buffer}\n${line}` : line;
      }
    }
    if (buffer) {
      await sendPrivateTelegramNotification(orgTgId, buffer, replyMarkup).catch(() => {});
    }
  }
}

export async function notifyPromoPostponed(
  db: any,
  params: {
    type: 'folder' | 'selection';
    item: any;
    participants: any[];
    reason: string;
    newScheduledAt: string;
    newDeadlineAt?: string | null;
    notifyParticipants: boolean;
    baseUrl?: string;
  }
): Promise<void> {
  const {
    type,
    item,
    participants,
    reason,
    newScheduledAt,
    newDeadlineAt,
    notifyParticipants,
    baseUrl = resolvePublicAppBaseUrl()
  } = params;

  const cleanTitle = String(item?.title || item?.header_title || (type === 'folder' ? 'Папка' : 'Подборка')).trim();
  const newDateReadable = formatMskDateTime(newScheduledAt);
  const deadlineReadable = newDeadlineAt ? formatMskDateTime(newDeadlineAt) : '';
  const entityCap = type === 'folder' ? 'Папка' : 'Подборка';
  const entityGen = type === 'folder' ? 'папки' : 'подборки';
  const emoji = type === 'folder' ? '📁' : '📚';
  const orgPath = `/folders?tab=${type === 'folder' ? 'folders' : 'selections'}&scope=my_organized&${type === 'folder' ? 'folderId' : 'selectionId'}=${item.id}`;
  const joinedPath = `/folders?tab=${type === 'folder' ? 'folders' : 'selections'}&scope=joined&${type === 'folder' ? 'folderId' : 'selectionId'}=${item.id}`;

  const deadlineLine = deadlineReadable ? `\n⏳ <b>Новый дедлайн набора:</b> ${escapeHtml(deadlineReadable)}` : '';

  // 1. Organizer notification
  if (item?.author_id) {
    createNotificationInDb(db, {
      userId: String(item.author_id),
      title: `Перенос ${entityGen} «${cleanTitle}»`,
      message: `${reason}. Новая дата публикации: ${newDateReadable}${deadlineReadable ? `. Дедлайн набора: ${deadlineReadable}` : ''}.`,
      type: 'publish',
      link: orgPath,
      dedupKey: `promo_postpone_bell:${type}:${item.id}:${newScheduledAt}`
    });
  }

  const orgTgId = resolveOrganizerTelegramId(db, item);
  if (orgTgId) {
    const orgMsg =
      `🗓 <b>Автоматический перенос ${entityGen} «${escapeHtml(cleanTitle)}»</b>\n\n` +
      `${emoji} <b>${entityCap}:</b> «${escapeHtml(cleanTitle)}»\n` +
      `ℹ️ <b>Причина:</b> ${escapeHtml(reason)}\n` +
      `📅 <b>Новая дата публикации:</b> ${escapeHtml(newDateReadable)}${deadlineLine}`;

    await sendPrivateTelegramNotification(
      orgTgId,
      orgMsg,
      { inline_keyboard: [[{ text: `${emoji} Открыть на платформе`, url: `${baseUrl}${orgPath}` }]] },
      {
        category: 'folders',
        title: `Перенос ${entityGen} «${cleanTitle}»`,
        link: orgPath,
        dedupKey: `promo_postpone_org_tg:${type}:${item.id}:${newScheduledAt}`
      }
    ).catch(() => {});
  }

  if (!notifyParticipants || !Array.isArray(participants) || participants.length === 0) {
    return;
  }

  const userChannelsMap = new Map<string, string[]>();
  for (const p of participants) {
    const uid = String(p.user_id || '').trim();
    if (!uid) continue;
    if (!userChannelsMap.has(uid)) userChannelsMap.set(uid, []);
    const label = String(p.channel_name || p.channel_username || 'Канал').trim();
    if (!userChannelsMap.get(uid)!.includes(label)) {
      userChannelsMap.get(uid)!.push(label);
    }
  }

  const notifiedTgIds = new Set<number>();
  if (orgTgId) notifiedTgIds.add(orgTgId);

  for (const [uid, channelNames] of userChannelsMap.entries()) {
    const channelsLabel = channelNames.join(', ');
    if (String(uid) !== String(item?.author_id || '')) {
      createNotificationInDb(db, {
        userId: uid,
        title: `Перенос публикации ${entityGen} «${cleanTitle}»`,
        message: `${reason}. Новая дата публикации: ${newDateReadable}. Каналы: ${channelsLabel}.`,
        type: 'publish',
        link: joinedPath,
        dedupKey: `promo_postpone_part_bell:${type}:${item.id}:${newScheduledAt}`
      });
    }

    const tgId = resolveUserTelegramId(db, uid);
    if (tgId && !notifiedTgIds.has(tgId)) {
      notifiedTgIds.add(tgId);
      const partMsg =
        `🔔 <b>Перенос публикации ${entityGen} «${escapeHtml(cleanTitle)}»</b>\n\n` +
        `ℹ️ <b>Причина:</b> ${escapeHtml(reason)}\n` +
        `📅 <b>Новая дата и время выхода:</b> ${escapeHtml(newDateReadable)}${deadlineLine}\n` +
        `📢 <b>Ваши каналы:</b> ${escapeHtml(channelsLabel)}`;

      await sendPrivateTelegramNotification(
        tgId,
        partMsg,
        { inline_keyboard: [[{ text: `${emoji} Открыть «Где я участвую»`, url: `${baseUrl}${joinedPath}` }]] },
        {
          category: 'folders',
          title: `Перенос ${entityGen} «${cleanTitle}»`,
          link: joinedPath,
          dedupKey: `promo_postpone_part_tg:${type}:${item.id}:${newScheduledAt}`
        }
      ).catch(() => {});
    }
  }
}

export async function notifyFolderReadyToParticipants(
  db: any,
  folder: any,
  acceptedParticipants: any[],
  folderLink: string,
  baseUrl: string = resolvePublicAppBaseUrl()
): Promise<void> {
  const cleanTitle = String(folder?.title || 'Папка').trim();
  const dateReadable = formatMskDateTime(folder?.scheduled_at);
  const orgUrl = folder?.author_username
    ? `https://t.me/${String(folder.author_username).replace(/^@/, '')}`
    : '';
  const joinedUrl = `${baseUrl}/folders?tab=folders&scope=joined&folderId=${folder.id}`;

  const buttons: any[] = [[{ text: '📁 Открыть папку в Telegram', url: folderLink }]];
  if (orgUrl) buttons.push([{ text: '👤 Организатор папки', url: orgUrl }]);
  buttons.push([{ text: '🌐 Открыть на платформе', url: joinedUrl }]);

  const notifiedTgIds = new Set<number>();
  for (const p of acceptedParticipants) {
    if (p.user_id) {
      createNotificationInDb(db, {
        userId: String(p.user_id),
        title: `Папка «${cleanTitle}» готова к публикации`,
        message: `Организатор добавил ссылку на папку (${folderLink}). Дата выхода: ${dateReadable}.`,
        type: 'publish',
        link: `/folders?tab=folders&scope=joined&folderId=${folder.id}`,
        dedupKey: `fld_ready_bell:${folder.id}`
      });
    }
    const tgId = resolveUserTelegramId(db, String(p.user_id || ''));
    if (tgId && !notifiedTgIds.has(tgId)) {
      notifiedTgIds.add(tgId);
      sendPrivateTelegramNotification(
        tgId,
        `✅ <b>Папка «${escapeHtml(cleanTitle)}» готова!</b>\n\n` +
          `Организатор сформировал папку и добавил ссылку — она автоматически подставлена в пост.\n` +
          `🔗 <b>Ссылка:</b> ${escapeHtml(folderLink)}\n` +
          `📅 <b>Дата выхода:</b> ${escapeHtml(dateReadable)}\n\n` +
          `Проверьте, что бот @IIrkiBot назначен администратором вашего канала.`,
        { inline_keyboard: buttons },
        {
          category: 'folders',
          title: `Папка «${cleanTitle}» готова`,
          dedupKey: `fld_ready_tg:${folder.id}`
        }
      ).catch(() => {});
    }
  }
}
