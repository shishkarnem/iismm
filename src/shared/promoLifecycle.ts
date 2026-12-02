export const FOLDER_LINK_MACRO = '{{folder_link}}';

export type PromoFolderStatus =
  | 'recruiting'
  | 'bot_checking'
  | 'recruitment_closed'
  | 'folder_ready'
  | 'publishing'
  | 'archived'
  | 'confirmed'
  | 'published';

export type PromoSelectionStatus =
  | 'recruiting'
  | 'bot_checking'
  | 'publishing'
  | 'archived'
  | 'confirmed'
  | 'published'
  | 'results';

export interface PromoStatusMeta {
  code: string;
  label: string;
  badgeClass: string;
  description: string;
}

const PLACEHOLDER_FOLDER_URLS = new Set([
  '',
  'https://t.me',
  'https://t.me/',
  'https://t.me/addlist',
  'https://t.me/addlist/',
  'https://t.me/addlist/...',
  'https://t.me/...',
  '{{folder_link}}',
  '{folder_link}'
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isValidTelegramFolderLink(raw?: string | null): boolean {
  const link = String(raw || '').trim();
  if (!link) return false;
  const lower = link.toLowerCase();
  if (PLACEHOLDER_FOLDER_URLS.has(lower)) return false;
  if (lower.includes('{{folder_link}}') || lower.includes('{folder_link}') || lower.includes('...')) {
    return false;
  }
  return /^https?:\/\/(t\.me|telegram\.me)\/(addlist\/[A-Za-z0-9_-]{2,}|[A-Za-z0-9_+/=-]{3,})(\?.*)?$/i.test(link);
}

export function normalizeFolderLinkValue(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (PLACEHOLDER_FOLDER_URLS.has(trimmed.toLowerCase())) return '';
  return trimmed;
}

export function substituteFolderLinkInText(
  text: string | null | undefined,
  newLink: string | null | undefined,
  oldLink?: string | null
): string {
  const source = String(text || '');
  if (!source) return '';
  const cleanNew = normalizeFolderLinkValue(newLink);
  if (!cleanNew) return source;

  let result = source
    .replace(/\{\{\s*folder_link\s*\}\}/gi, cleanNew)
    .replace(/\{\s*folder_link\s*\}/gi, cleanNew)
    .replace(/https?:\/\/(?:t\.me|telegram\.me)\/addlist\/\.\.\./gi, cleanNew);

  const cleanOld = normalizeFolderLinkValue(oldLink);
  if (cleanOld && cleanOld !== cleanNew) {
    result = result.replace(new RegExp(escapeRegExp(cleanOld), 'g'), cleanNew);
  }

  // Also replace empty or placeholder url attributes inside <tg-button ... url="..."> tags
  result = result.replace(
    /<tg-button([^>]*?)\s+url=(["'])(.*?)\2([^>]*)>([\s\S]*?)<\/tg-button>/gi,
    (full, before, quote, urlVal, after, label) => {
      const trimmedUrl = String(urlVal || '').trim();
      const lowerUrl = trimmedUrl.toLowerCase();
      const isPlaceholderOrMacro =
        PLACEHOLDER_FOLDER_URLS.has(lowerUrl) ||
        lowerUrl.includes('{{folder_link}}') ||
        lowerUrl.includes('{folder_link}') ||
        (cleanOld && trimmedUrl === cleanOld);
      if (isPlaceholderOrMacro) {
        return `<tg-button${before} url=${quote}${cleanNew}${quote}${after}>${label}</tg-button>`;
      }
      return full;
    }
  );

  return result;
}

function replaceButtonUrl(
  btn: any,
  cleanNew: string,
  cleanOld: string
): any {
  if (!btn || typeof btn !== 'object') return btn;

  const btnType = String(btn.type || 'url').toLowerCase();
  const nextBtn: any = { ...btn };

  if (typeof nextBtn.text === 'string' && cleanNew) {
    nextBtn.text = nextBtn.text
      .replace(/\{\{\s*folder_link\s*\}\}/gi, cleanNew)
      .replace(/\{\s*folder_link\s*\}/gi, cleanNew);
  }

  if (btnType === 'url' || nextBtn.url !== undefined) {
    const rawUrl = String(nextBtn.url || '').trim();
    const lowerUrl = rawUrl.toLowerCase();

    if (cleanNew) {
      let updatedUrl = rawUrl
        .replace(/\{\{\s*folder_link\s*\}\}/gi, cleanNew)
        .replace(/\{\s*folder_link\s*\}/gi, cleanNew);

      if (
        PLACEHOLDER_FOLDER_URLS.has(lowerUrl) ||
        (cleanOld && rawUrl === cleanOld) ||
        nextBtn.isFolderLink === true
      ) {
        updatedUrl = cleanNew;
      }
      nextBtn.url = updatedUrl;
    }
  }

  return nextBtn;
}

export function substituteFolderLinkInButtons(
  buttons: any,
  newLink: string | null | undefined,
  oldLink?: string | null
): any[] {
  let parsed: any = buttons;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];

  const cleanNew = normalizeFolderLinkValue(newLink);
  const cleanOld = normalizeFolderLinkValue(oldLink);

  if (parsed.length === 0) return [];

  // Handle both 2D rows ([[btn]]) and flat 1D array ([btn])
  if (Array.isArray(parsed[0])) {
    return parsed.map((row: any) =>
      Array.isArray(row) ? row.map((btn: any) => replaceButtonUrl(btn, cleanNew, cleanOld)) : row
    );
  }

  return parsed.map((btn: any) => replaceButtonUrl(btn, cleanNew, cleanOld));
}

export function computeRecruitmentDeadlinePreset(
  scheduledAtIso: string,
  hoursBefore: 1 | 3 | 24
): string {
  const baseMs = scheduledAtIso ? new Date(scheduledAtIso).getTime() : Date.now() + 24 * 3600 * 1000;
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now() + 24 * 3600 * 1000;
  const candidateMs = safeBase - hoursBefore * 3600 * 1000;
  return new Date(candidateMs).toISOString();
}

export function shiftIsoByMs(iso: string | null | undefined, deltaMs: number): string | null {
  if (!iso) return null;
  const parsed = new Date(iso).getTime();
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed + deltaMs).toISOString();
}

export function canJoinFolder(status?: string | null): boolean {
  const s = String(status || 'recruiting').trim().toLowerCase();
  return s === 'recruiting';
}

export function canParticipantLeaveFolder(status?: string | null): boolean {
  const s = String(status || 'recruiting').trim().toLowerCase();
  return s === 'recruiting' || s === 'bot_checking';
}

export function canJoinOrLeaveSelection(status?: string | null): boolean {
  const s = String(status || 'recruiting').trim().toLowerCase();
  return !['publishing', 'published', 'archived', 'results'].includes(s);
}

export function normalizeFolderStatus(status?: string | null): string {
  const s = String(status || 'recruiting').trim().toLowerCase();
  if (s === 'confirmed') return 'folder_ready';
  if (s === 'published') return 'publishing';
  if (s === 'completed') return 'archived';
  return s || 'recruiting';
}

export function normalizeSelectionStatus(status?: string | null): string {
  const s = String(status || 'recruiting').trim().toLowerCase();
  if (s === 'confirmed') return 'recruiting';
  if (s === 'published') return 'publishing';
  if (s === 'results' || s === 'completed') return 'archived';
  return s || 'recruiting';
}

export function getFolderStatusMeta(status?: string | null): PromoStatusMeta {
  const normalized = normalizeFolderStatus(status);
  switch (normalized) {
    case 'recruiting':
      return {
        code: 'recruiting',
        label: 'Идет набор',
        badgeClass: 'bg-sky-50/95 text-sky-900 border border-sky-300',
        description: 'Участники могут добавлять и снимать свои каналы'
      };
    case 'bot_checking':
      return {
        code: 'bot_checking',
        label: 'Идет набор',
        badgeClass: 'bg-sky-50/95 text-sky-900 border border-sky-300',
        description: 'Идет набор и проверка прав бота перед выходом'
      };
    case 'recruitment_closed':
      return {
        code: 'recruitment_closed',
        label: 'Набор окончен',
        badgeClass: 'bg-orange-50/95 text-orange-900 border border-orange-300',
        description: 'Набор закрыт. Организатору нужно создать папку в Telegram и вставить ссылку'
      };
    case 'folder_ready':
      return {
        code: 'folder_ready',
        label: 'Папка готова',
        badgeClass: 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border border-pink-300',
        description: 'Ссылка на папку добавлена и подставлена в посты. Ожидается публикация'
      };
    case 'publishing':
      return {
        code: 'publishing',
        label: 'Публикуется',
        badgeClass: 'bg-pink-50/95 text-pink-900 border border-pink-300',
        description: 'Идет публикация основного и/или повторного поста по каналам участников'
      };
    case 'archived':
      return {
        code: 'archived',
        label: 'В архиве',
        badgeClass: 'bg-white/90 text-slate-700 border border-slate-300',
        description: 'Все запланированные публикации завершены'
      };
    default:
      return {
        code: normalized,
        label: 'Идет набор',
        badgeClass: 'bg-sky-50/95 text-sky-900 border border-sky-300',
        description: 'Сбор каналов в папку'
      };
  }
}

export function getSelectionStatusMeta(status?: string | null): PromoStatusMeta {
  const normalized = normalizeSelectionStatus(status);
  switch (normalized) {
    case 'recruiting':
    case 'bot_checking':
      return {
        code: normalized,
        label: 'Идет набор',
        badgeClass: 'bg-sky-50/95 text-sky-900 border border-sky-300',
        description: 'Участники могут добавлять и удалять каналы до времени публикации'
      };
    case 'publishing':
      return {
        code: 'publishing',
        label: 'Публикуется',
        badgeClass: 'bg-pink-50/95 text-pink-900 border border-pink-300',
        description: 'Идет публикация подборки по каналам участников'
      };
    case 'archived':
      return {
        code: 'archived',
        label: 'В архиве',
        badgeClass: 'bg-white/90 text-slate-700 border border-slate-300',
        description: 'Все публикации подборки завершены'
      };
    default:
      return {
        code: normalized,
        label: 'Идет набор',
        badgeClass: 'bg-sky-50/95 text-sky-900 border border-sky-300',
        description: 'Сбор каналов в подборку'
      };
  }
}
