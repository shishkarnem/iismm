import { InlineButton } from '../../../types';
import { toMskInputString, fromMskInputString } from '../../../utils/timezones';
import { computeRecruitmentDeadlinePreset } from '../../../shared/promoLifecycle';
import { normalizeToRows } from '../folder-editor/folderEditorTypes';

export async function fetchAllFolderTemplates(userId: string) {
  const [fRes, tRes, postTplRes] = await Promise.all([
    fetch(`/api/promo-folders/templates?userId=${encodeURIComponent(userId)}&type=folder`),
    fetch(`/api/promo-folders/templates?userId=${encodeURIComponent(userId)}&type=text`),
    fetch('/api/templates')
  ]);

  const folderTemplates = fRes.ok ? (await fRes.json()).templates || [] : [];
  const textTemplates = tRes.ok ? (await tRes.json()).templates || [] : [];
  let dbPostTemplates: any[] = [];
  if (postTplRes.ok) {
    const pData = await postTplRes.json();
    dbPostTemplates = Array.isArray(pData) ? pData : pData.templates || [];
  }

  return { folderTemplates, textTemplates, dbPostTemplates };
}

export async function saveFolderTemplateApi(payload: Record<string, any>) {
  const res = await fetch('/api/promo-folders/templates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Ошибка сохранения шаблона');
  return data;
}

export async function enhanceFolderTextApi(payload: Record<string, any>) {
  const res = await fetch('/api/promo/generate-text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Ошибка улучшения текста');
  return data;
}

export async function sendFolderTestPmApi(payload: Record<string, any>) {
  const res = await fetch('/api/promo-folders/test-send-pm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Ошибка отправки теста');
  return data;
}

export async function triggerFolderLifecycleActionApi(
  folderId: string,
  action: 'close-recruitment' | 'reopen-recruitment' | 'postpone-week',
  userId?: string
) {
  const res = await fetch(`/api/promo-folders/${folderId}/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId })
  });
  const data = await res.json();
  return { ok: res.ok, data };
}

export async function saveFolderFormApi(folderId: string | undefined, payload: Record<string, any>) {
  const url = folderId ? `/api/promo-folders/${folderId}` : '/api/promo-folders';
  const method = folderId ? 'PUT' : 'POST';
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Ошибка сохранения папки');
  return data.folder || data;
}

export function extractInitialFolderState(folder: any, defaultScheduled: string) {
  const img = folder?.image_url || folder?.imageUrl || '';
  const rawLoadedType = folder?.attachment_type || folder?.attachmentType || (img ? 'photo' : 'none');
  const loadedAttType = rawLoadedType === 'voice' ? 'audio' : rawLoadedType;

  let rawUrls = folder?.attachment_urls || folder?.attachmentUrls || [];
  if (typeof rawUrls === 'string') {
    try {
      rawUrls = JSON.parse(rawUrls);
    } catch {
      rawUrls = [];
    }
  }
  const urlsArr = Array.isArray(rawUrls) ? rawUrls : [];
  const schedMsk =
    folder?.scheduled_at || folder?.scheduledAt
      ? toMskInputString(folder.scheduled_at || folder.scheduledAt)
      : defaultScheduled;
  const loadedDeadline = folder?.recruitment_deadline_at || folder?.recruitmentDeadlineAt;

  return {
    title: folder?.title || '',
    categories:
      Array.isArray(folder?.categories) && folder.categories.length > 0
        ? folder.categories
        : ['Бизнес и стартапы'],
    img,
    loadedAttType,
    audioFormat: (folder?.audio_format || folder?.audioFormat || (rawLoadedType === 'voice' ? 'voice' : 'audio')) as 'audio' | 'voice',
    albumUrls: loadedAttType === 'album' ? (urlsArr.length >= 2 ? urlsArr : [...urlsArr, '', ''].slice(0, 2)) : ['', ''],
    videoUrl: loadedAttType === 'video' ? urlsArr[0] || folder?.attachment_url || '' : '',
    videoNoteUrl: loadedAttType === 'video_note' ? urlsArr[0] || folder?.attachment_url || '' : '',
    voiceUrl: rawLoadedType === 'voice' || folder?.audio_format === 'voice' ? urlsArr[0] || '' : '',
    audioUrls: loadedAttType === 'audio' ? (urlsArr.length >= 1 ? urlsArr : ['']) : [''],
    documentUrls: loadedAttType === 'document' ? (urlsArr.length >= 1 ? urlsArr : ['']) : [''],
    messageFormat: (folder?.message_format || folder?.messageFormat || 'rich') as 'v2' | 'rich',
    postText: folder?.post_text || folder?.postText || '',
    telegramFolderLink: folder?.telegram_folder_link || folder?.telegramFolderLink || '',
    minParticipants: Math.max(1, Number(folder?.min_participants ?? folder?.minParticipants ?? 10)),
    minSubscribers: folder?.min_subscribers ?? folder?.minSubscribers ?? 0,
    maxParticipants: folder?.max_participants ?? folder?.maxParticipants ?? 20,
    schedMsk,
    recruitmentDeadlineAt: loadedDeadline
      ? toMskInputString(loadedDeadline)
      : toMskInputString(computeRecruitmentDeadlinePreset(fromMskInputString(schedMsk), 3)),
    timezone: folder?.timezone || 'Europe/Moscow',
    rulesInstruction: folder?.rules_instruction || folder?.rulesInstruction || '48 часов в ленте, 3 часа в топе',
    reminderBeforeMinutes: folder?.reminder_before_minutes ?? folder?.reminderBeforeMinutes ?? 60,
    botCheckBeforeMinutes: folder?.bot_check_before_minutes ?? folder?.botCheckBeforeMinutes ?? 60,
    repeatPostEnabled: Boolean(folder?.repeat_post_enabled ?? folder?.repeatPostEnabled),
    repeatScheduledAt: folder?.repeat_scheduled_at || folder?.repeatScheduledAt
      ? toMskInputString(folder.repeat_scheduled_at || folder.repeatScheduledAt)
      : '',
    repeatImageUrl: folder?.repeat_image_url || folder?.repeatImageUrl || '',
    repeatPostText: folder?.repeat_post_text || folder?.repeatPostText || '',
    repeatMessageFormat: (folder?.repeat_message_format || folder?.repeatMessageFormat || 'v2') as 'v2' | 'rich',
    inlineButtons: normalizeToRows(folder?.inline_buttons || folder?.inlineButtons) as InlineButton[][],
    repeatInlineButtons: normalizeToRows(folder?.repeat_inline_buttons || folder?.repeatInlineButtons) as InlineButton[][]
  };
}
