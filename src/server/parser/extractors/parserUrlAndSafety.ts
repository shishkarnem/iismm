import crypto from 'crypto';
import { pgQuery } from '../../db/postgres';

const ALLOWED_SAFE_URL_RE = /^(https?:\/\/|tg:\/\/|\/[^/])/i;

export function isSafePublicUrl(url?: string | null): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed || !ALLOWED_SAFE_URL_RE.test(trimmed)) return '';
  return trimmed;
}

export function verifyWebhookSecretToken(headerToken: string | undefined, expectedSecret: string): boolean {
  if (!expectedSecret) return true;
  if (!headerToken) return false;
  const a = Buffer.from(String(headerToken).trim(), 'utf8');
  const b = Buffer.from(String(expectedSecret).trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function stripInvisibleWhitespace(value: string): string {
  return String(value || '').replace(/[\s\u200B-\u200D\uFEFF\u00A0]+/g, '');
}

const RU_TO_EN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh',
  з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  і: 'i', ї: 'yi', є: 'ye', ґ: 'g', ў: 'u'
};

export function transliterateToSlug(raw: string, maxLen = 80): string {
  const lower = String(raw || '').toLowerCase();
  let out = '';
  for (let i = 0; i < lower.length; i++) {
    const ch = lower[i];
    out += RU_TO_EN[ch] !== undefined ? RU_TO_EN[ch] : ch;
  }
  const clean = out
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen)
    .replace(/-+$/g, '');
  return clean || `post-${Date.now().toString(36)}`;
}

export async function buildUniqueBlogSlug(title: string): Promise<string> {
  const base = transliterateToSlug(title, 80);
  try {
    const existing = await pgQuery<{ slug: string }>(
      `SELECT slug FROM blog_posts WHERE slug = $1 LIMIT 1`,
      [base],
      { safeMode: true, retries: 1 }
    );
    if ((existing.rows || []).length === 0) return base;
  } catch {
    return base;
  }
  const suffix = crypto.randomBytes(2).toString('hex');
  return `${base.slice(0, 75)}-${suffix}`;
}

function stripMarkdownWrappersFromLine(line: string): string {
  return String(line || '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s?/, '')
    .replace(/<[^>]+>/g, '')
    .replace(/(\*\*|\*|~~|__|`|\\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractSmartTitleAndBody(
  markdown: string,
  fallbackTitle = 'Новый пост'
): { title: string; bodyMarkdown: string; keepFullInBody: boolean } {
  const normalized = String(markdown || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { title: fallbackTitle, bodyMarkdown: '', keepFullInBody: false };
  }

  const lines = normalized.split('\n');
  let firstNonEmptyIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (stripInvisibleWhitespace(lines[i]).length > 0) {
      firstNonEmptyIdx = i;
      break;
    }
  }

  if (firstNonEmptyIdx === -1) {
    return { title: fallbackTitle, bodyMarkdown: normalized, keepFullInBody: false };
  }

  const firstRaw = lines[firstNonEmptyIdx].trim();
  const isFenceOrImage = firstRaw.startsWith('```') || firstRaw.startsWith('![');
  if (isFenceOrImage) {
    const nonMediaLine = lines.find((l) => {
      const t = l.trim();
      return t && !t.startsWith('```') && !t.startsWith('![') && !t.startsWith('{') && !t.startsWith('[');
    });
    const clean = nonMediaLine ? stripMarkdownWrappersFromLine(nonMediaLine) : fallbackTitle;
    const title = clean.length > 150 ? `${clean.slice(0, 120).trim()}...` : clean || fallbackTitle;
    return { title, bodyMarkdown: normalized, keepFullInBody: true };
  }

  const cleanedFirst = stripMarkdownWrappersFromLine(firstRaw);
  if (!cleanedFirst) {
    return { title: fallbackTitle, bodyMarkdown: normalized, keepFullInBody: true };
  }

  if (cleanedFirst.length <= 150) {
    const remaining = [
      ...lines.slice(0, firstNonEmptyIdx),
      ...lines.slice(firstNonEmptyIdx + 1)
    ]
      .join('\n')
      .trim();
    return {
      title: cleanedFirst,
      bodyMarkdown: remaining || normalized,
      keepFullInBody: false
    };
  }

  // Long first line (>150 chars): cut at sentence boundary (25..140) or last space up to 120 + '...'
  let cutTitle = '';
  const sentenceMatch = cleanedFirst.slice(0, 145).match(/^(.{25,140}?[.!?])(?:\s|$)/);
  if (sentenceMatch && sentenceMatch[1]) {
    cutTitle = sentenceMatch[1].trim();
  } else {
    const slice120 = cleanedFirst.slice(0, 120);
    const lastSpace = slice120.lastIndexOf(' ');
    cutTitle = `${(lastSpace > 40 ? slice120.slice(0, lastSpace) : slice120).trim()}...`;
  }

  return {
    title: cutTitle,
    bodyMarkdown: normalized,
    keepFullInBody: true
  };
}

export function cleanExcerptFromMarkdown(markdown: string, maxLen = 180): string {
  const withoutCustomFences = String(markdown || '')
    .replace(/```tg-(?:video|gallery|buttons|collapse)\n[\s\S]*?```/g, (block) => {
      if (block.startsWith('```tg-collapse')) {
        try {
          const jsonStr = block.replace(/^```tg-collapse\n/, '').replace(/```$/, '').trim();
          const parsed = JSON.parse(jsonStr);
          return parsed?.markdown ? String(parsed.markdown) : '';
        } catch {
          return '';
        }
      }
      return '';
    })
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (withoutCustomFences.length <= maxLen) return withoutCustomFences;
  const sub = withoutCustomFences.slice(0, maxLen - 3);
  const lastSpace = sub.lastIndexOf(' ');
  return `${(lastSpace > 40 ? sub.slice(0, lastSpace) : sub).trim()}...`;
}
