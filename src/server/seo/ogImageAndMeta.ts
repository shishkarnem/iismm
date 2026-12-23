import type { Express } from "express";
import { execFile } from "child_process";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";
import { BRAND_ASSETS, normalizeProTalkMediaUrl } from "../../constants/proTalkStorage";
import { fetchAllBlogPostsFromPg, getPgDB } from "../db/postgres";

const execFileAsync = promisify(execFile);

export interface PageSeoMeta {
  title: string;
  description: string;
  keywords?: string;
}

const DEFAULT_SEO: PageSeoMeta = {
  title: "ИИSMM — Сервис ИИ автопостинга, нейросетей и управления соцсетями",
  description:
    "Умный SMM-комбайн на базе ИИ: генерация постов, обложек и автопостинг в Telegram, ВКонтакте, Одноклассники, Дзен, Max и Сетку.",
};

const ROUTE_SEO_LIST: Array<{ prefix: string; exact?: boolean; meta: PageSeoMeta }> = [
  {
    prefix: "/academy",
    meta: {
      title: "Академия ИИSMM — Пошаговое обучение автопостингу и настройкам",
      description:
        "Подробные гайды со скриншотами по настройке Telegram-каналов, редактора постов V2/Rich, сценариев автопилота, календаря и папок.",
    },
  },
  {
    prefix: "/partner",
    meta: {
      title: "ИИSMM — +300 ИИрок бонусом на старт за регистрацию по приглашению",
      description:
        "Присоединяйтесь к ИИSMM по приглашению: умный автопостинг, генерация постов и обложек нейросетью, кросспостинг и +300 ИИрок на баланс.",
    },
  },
  {
    prefix: "/tarif",
    meta: {
      title: "Тарифы и цены ИИSMM — Выберите план для автопостинга и ИИ",
      description:
        "Сравните тарифы ИИSMM для ведения Telegram-каналов и соцсетей. Гибкий баланс ИИрок, автопилот сценариев и генерация контента.",
    },
  },
  {
    prefix: "/market",
    meta: {
      title: "Биржа рекламы ИИSMM — Безопасные сделки для Telegram-каналов",
      description:
        "Покупайте и продавайте рекламу в проверенных Telegram-каналах с защитой баланса и автоматической проверкой выхода публикаций.",
    },
  },
  {
    prefix: "/channels",
    meta: {
      title: "Подключение каналов — Telegram, ВКонтакте и кросспостинг | ИИSMM",
      description:
        "Управляйте Telegram-каналами, личной страницей и сообществами ВКонтакте, настраивайте кросспостинг и очереди публикаций.",
    },
  },
  {
    prefix: "/folders",
    meta: {
      title: "Папки взаимного пиара и подборки каналов | ИИSMM",
      description:
        "Объединяйте Telegram-каналы в папки для взаимного пиара, отслеживайте охваты и автоматизируйте обмен аудиторией.",
    },
  },
  {
    prefix: "/scenarios",
    meta: {
      title: "Сценарии автопилота и автопостинга нейросетью | ИИSMM",
      description:
        "Собирайте визуальные сценарии автоматического создания постов из RSS, Telegram и ВКонтакте с рерайтом и генерацией картинок.",
    },
  },
  {
    prefix: "/templates",
    meta: {
      title: "Шаблоны стилей и структур постов для нейросети | ИИSMM",
      description:
        "Готовые стили, структуры и промпты для генерации вовлекающих постов в форматах Telegram V2, Rich и ВКонтакте.",
    },
  },
  {
    prefix: "/calendar",
    meta: {
      title: "Календарь публикаций и отложенный постинг | ИИSMM",
      description:
        "Планируйте публикации в Telegram и соцсети на дни и недели вперёд с удобным контент-календарём и автоочередью.",
    },
  },
  {
    prefix: "/history",
    meta: {
      title: "История публикаций и архив постов | ИИSMM",
      description:
        "Просматривайте вышедшие посты, статусы доставки по каналам и быстро повторяйте или редактируйте удачные публикации.",
    },
  },
  {
    prefix: "/gallery",
    meta: {
      title: "Медиа-галерея и ИИ-генератор изображений | ИИSMM",
      description:
        "Храните фото, видео и создавайте обложки для постов в единой постоянной галерее ИИSMM.",
    },
  },
  {
    prefix: "/social",
    meta: {
      title: "Социальная лента и обмен опытом авторов | ИИSMM",
      description:
        "Читайте кейсы, публикации авторов и свежие материалы сообщества платформы ИИSMM.",
    },
  },
  {
    prefix: "/bundles",
    meta: {
      title: "Пакеты каналов и совместные размещения | ИИSMM",
      description:
        "Подбирайте выгодные пакеты Telegram-каналов для масштабных рекламных кампаний и автоматического размещения.",
    },
  },
  {
    prefix: "/ai",
    meta: {
      title: "Нейросети ИИSMM — Генерация текстов, картинок и сценариев",
      description:
        "Все ИИ-инструменты для SMM в одном окне: рерайт, генерация постов V2/Rich, подбор инлайн-кнопок и создание иллюстраций.",
    },
  },
  {
    prefix: "/profile",
    meta: {
      title: "Личный кабинет и баланс ИИрок | ИИSMM",
      description:
        "Управляйте аккаунтом ИИSMM, балансом ИИрок, привязкой Telegram и ВКонтакте, реферальной программой и уведомлениями.",
    },
  },
  {
    prefix: "/oferta",
    meta: {
      title: "Публичная оферта сервиса ИИSMM",
      description: "Условия использования платформы автопостинга и нейросетей ИИSMM.",
    },
  },
  {
    prefix: "/payment/oferta",
    meta: {
      title: "Условия оплаты и публичная оферта | ИИSMM",
      description: "Правила оплаты подписок, пополнения баланса ИИрок и возврата средств в сервисе ИИSMM.",
    },
  },
  {
    prefix: "/privacy",
    meta: {
      title: "Политика конфиденциальности | ИИSMM",
      description: "Как сервис ИИSMM обрабатывает и защищает персональные данные пользователей.",
    },
  },
  {
    prefix: "/agreement",
    meta: {
      title: "Пользовательское соглашение | ИИSMM",
      description: "Правила работы с платформой автопостинга и генерации контента ИИSMM.",
    },
  },
  {
    prefix: "/consent",
    meta: {
      title: "Согласие на обработку персональных данных | ИИSMM",
      description: "Текст согласия пользователя на обработку персональных данных в сервисе ИИSMM.",
    },
  },
  {
    prefix: "/blog",
    meta: {
      title: "Публикации и блог ИИSMM — Автопостинг, нейросети и Telegram",
      description:
        "Свежие статьи, кейсы и публикации по продвижению в Telegram, автопостингу и работе с нейросетями.",
    },
  },
  {
    prefix: "/posts",
    meta: {
      title: "Публикации и блог ИИSMM — Автопостинг, нейросети и Telegram",
      description:
        "Свежие статьи, кейсы и публикации по продвижению в Telegram, автопостингу и работе с нейросетями.",
    },
  },
];

export function resolvePageSeoMeta(reqPath: string, hasRefQuery: boolean): PageSeoMeta {
  if (hasRefQuery) {
    const partner = ROUTE_SEO_LIST.find((r) => r.prefix === "/partner");
    if (partner) return partner.meta;
  }
  const clean = (reqPath || "/").replace(/\/+$/, "") || "/";
  for (const entry of ROUTE_SEO_LIST) {
    if (entry.exact ? clean === entry.prefix : clean === entry.prefix || clean.startsWith(`${entry.prefix}/`)) {
      return entry.meta;
    }
  }
  return DEFAULT_SEO;
}

const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|avi|m4v)(\?|$|#)/i;

export function isVideoMediaUrl(url: string): boolean {
  return VIDEO_EXT_RE.test(String(url || "").trim());
}

export function extractBestPostImageUrl(post: any): string {
  if (!post) return "";
  const candidates: string[] = [];
  if (post.image) candidates.push(String(post.image));
  if (post.attachmentUrl) candidates.push(String(post.attachmentUrl));
  if (Array.isArray(post.attachmentUrls)) {
    for (const u of post.attachmentUrls) {
      if (u) candidates.push(String(u));
    }
  }
  if (Array.isArray(post.album)) {
    for (const item of post.album) {
      const u = typeof item === "string" ? item : item?.url || item?.src || "";
      if (u) candidates.push(String(u));
    }
  }

  const richSources = [
    String(post?.styleMeta?.markdownContent || ""),
    String(post?.content || ""),
  ];
  for (const src of richSources) {
    if (!src) continue;
    const mdMatches = src.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/gi);
    for (const m of mdMatches) {
      if (m[1]) candidates.push(m[1]);
    }
    const imgMatches = src.matchAll(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/gi);
    for (const m of imgMatches) {
      if (m[1]) candidates.push(m[1]);
    }
  }

  for (const raw of candidates) {
    const normalized = normalizeProTalkMediaUrl(raw);
    if (!normalized || isVideoMediaUrl(normalized)) continue;
    if (/^https?:\/\//i.test(normalized)) return normalized;
  }
  return "";
}

export function extractBestPostVideoUrl(post: any): string {
  if (!post) return "";
  const candidates = [post.attachmentUrl, post.image, ...(Array.isArray(post.attachmentUrls) ? post.attachmentUrls : [])];
  for (const raw of candidates) {
    const normalized = normalizeProTalkMediaUrl(String(raw || ""));
    if (normalized && isVideoMediaUrl(normalized) && /^https?:\/\//i.test(normalized)) {
      return normalized;
    }
  }
  return "";
}

export function stripHtmlForMeta(raw: string): string {
  return String(raw || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/[*_`~#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildCleanPostDescription(post: any): string {
  const cleanTitle = stripHtmlForMeta(String(post?.title || "")).toLowerCase();
  const trimTo180 = (s: string) => (s.length > 180 ? `${s.slice(0, 177).trimEnd()}...` : s);
  const rawDesc = stripHtmlForMeta(String(post?.desc || ""));
  const isGenericAutoDesc = /^Сгенерировано сценарием:/i.test(rawDesc);
  const isTitleDuplicate = rawDesc.toLowerCase() === cleanTitle;

  if (rawDesc && !isGenericAutoDesc && !isTitleDuplicate && rawDesc.length >= 25) {
    return trimTo180(rawDesc);
  }

  const richBody = stripHtmlForMeta(
    String(post?.styleMeta?.markdownContent || post?.content || "")
  );
  if (richBody && richBody.toLowerCase() !== cleanTitle) {
    return trimTo180(richBody);
  }

  const plainBody = stripHtmlForMeta(String(post?.content || ""));
  if (plainBody && plainBody.toLowerCase() !== cleanTitle) {
    return trimTo180(plainBody);
  }

  return rawDesc || stripHtmlForMeta(String(post?.title || "Публикация ИИSMM"));
}

export function findBlogPostFlexible(slugOrId: string): any | null {
  const raw = String(slugOrId || "").trim().replace(/\/+$/, "");
  if (!raw) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {}
  const posts = fetchAllBlogPostsFromPg();
  return (
    posts.find(
      (p: any) =>
        String(p.slug || "") === decoded ||
        String(p.slug || "") === raw ||
        String(p.id || "") === decoded ||
        String(p.id || "") === raw ||
        String(p.sourcePostId || "") === decoded
    ) || null
  );
}

/**
 * Ensures Cloud PostgreSQL cache is hydrated before resolving a blog post on SSR / OG image routes
 * so cold-start social crawlers (TelegramBot, vkShare) never cache fallback previews.
 */
export async function findBlogPostFlexibleAsync(slugOrId: string): Promise<any | null> {
  const immediate = findBlogPostFlexible(slugOrId);
  if (immediate) return immediate;
  try {
    await Promise.race([
      getPgDB(),
      new Promise((resolve) => setTimeout(resolve, 6000)),
    ]);
  } catch {}
  return findBlogPostFlexible(slugOrId);
}

interface CachedOgImage {
  buffer: Buffer;
  contentType: string;
  ext: string;
  width?: number;
  height?: number;
  cachedAt: number;
}

const OG_CACHE_MAX = 60;
const OG_CACHE_TTL_MS = 10 * 60 * 1000;
const OG_MAX_BYTES = 5 * 1024 * 1024;
const ogImageCache = new Map<string, CachedOgImage>();

function mimeToExt(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "gif";
  return "jpg";
}

function detectImageMimeFromBuffer(buf: Buffer, headerMime: string): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png";
  }
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  if (buf.length >= 6 && buf.toString("ascii", 0, 3) === "GIF") {
    return "image/gif";
  }
  const clean = headerMime.split(";")[0].trim().toLowerCase();
  if (clean.startsWith("image/")) return clean;
  return null;
}

/**
 * Dependency-free image dimension parser for JPEG, PNG, GIF, and WebP buffers
 * so OpenGraph SSR always emits accurate og:image:width and og:image:height.
 */
function readImageDimensions(buf: Buffer, mime: string): { width: number; height: number } | null {
  try {
    if (mime === "image/png" && buf.length >= 24) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (mime === "image/gif" && buf.length >= 10) {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (mime === "image/webp" && buf.length >= 30) {
      const chunk = buf.toString("ascii", 12, 16);
      if (chunk === "VP8X") {
        const width = 1 + buf.readUIntLE(24, 3);
        const height = 1 + buf.readUIntLE(27, 3);
        return { width, height };
      }
      if (chunk === "VP8 " && buf.length >= 30) {
        const width = buf.readUInt16LE(26) & 0x3fff;
        const height = buf.readUInt16LE(28) & 0x3fff;
        return { width, height };
      }
      if (chunk === "VP8L" && buf.length >= 25) {
        const b1 = buf[21], b2 = buf[22], b3 = buf[23], b4 = buf[24];
        const width = 1 + (((b2 & 0x3f) << 8) | b1);
        const height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
        return { width, height };
      }
    }
    if (mime === "image/jpeg" && buf.length >= 4) {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) {
          offset++;
          continue;
        }
        const marker = buf[offset + 1];
        if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
          offset += 2;
          continue;
        }
        const len = buf.readUInt16BE(offset + 2);
        if (marker >= 0xc0 && marker <= 0xc3) {
          const height = buf.readUInt16BE(offset + 5);
          const width = buf.readUInt16BE(offset + 7);
          if (width > 0 && height > 0) return { width, height };
          return null;
        }
        if (len < 2) break;
        offset += 2 + len;
      }
    }
  } catch {}
  return null;
}

/**
 * Checks whether a JPEG buffer uses progressive encoding (SOF2 marker 0xFF 0xC2).
 * Telegram's link preview crawler intermittently rejects progressive JPEGs.
 */
export function isProgressiveJpeg(buf: Buffer): boolean {
  if (!buf || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return false;
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buf[offset + 1];
    if (marker === 0xc2) return true;
    if (marker === 0xc0 || marker === 0xda) return false;
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const len = buf.readUInt16BE(offset + 2);
    if (len < 2) break;
    offset += 2 + len;
  }
  return false;
}

/**
 * Converts progressive or oversized JPEGs (and WebP) into clean Baseline sRGB JPEG
 * via ImageMagick `convert` (with `ffmpeg` fallback), preserving aspect ratio.
 */
export async function ensureBaselineSocialJpeg(
  buffer: Buffer,
  contentType: string,
  maxSide = 1280
): Promise<{ buffer: Buffer; contentType: string; ext: string }> {
  const needsConvert =
    contentType === "image/webp" ||
    (contentType === "image/jpeg" && (isProgressiveJpeg(buffer) || buffer.length > 900 * 1024));
  if (!needsConvert) {
    return { buffer, contentType, ext: mimeToExt(contentType) };
  }

  const token = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const inExt = mimeToExt(contentType);
  const inPath = path.join(os.tmpdir(), `iismm_og_in_${token}.${inExt}`);
  const outPath = path.join(os.tmpdir(), `iismm_og_out_${token}.jpg`);

  try {
    await fs.promises.writeFile(inPath, buffer);
    let converted = false;
    try {
      await execFileAsync(
        "convert",
        [
          inPath,
          "-auto-orient",
          "-strip",
          "-colorspace",
          "sRGB",
          "-interlace",
          "none",
          "-resize",
          `${maxSide}x${maxSide}>`,
          "-quality",
          "86",
          outPath,
        ],
        { timeout: 8000 }
      );
      converted = fs.existsSync(outPath);
    } catch {
      converted = false;
    }

    if (!converted) {
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-loglevel",
          "error",
          "-i",
          inPath,
          "-vf",
          `scale='min(${maxSide},iw)':'min(${maxSide},ih)':force_original_aspect_ratio=decrease`,
          "-q:v",
          "4",
          "-pix_fmt",
          "yuvj420p",
          outPath,
        ],
        { timeout: 8000 }
      );
    }

    if (fs.existsSync(outPath)) {
      const outBuf = await fs.promises.readFile(outPath);
      if (outBuf.length > 0 && outBuf.length <= OG_MAX_BYTES) {
        return { buffer: outBuf, contentType: "image/jpeg", ext: "jpg" };
      }
    }
  } catch {
    // Return original buffer safely if image tools are unavailable
  } finally {
    await fs.promises.unlink(inPath).catch(() => {});
    await fs.promises.unlink(outPath).catch(() => {});
  }
  return { buffer, contentType, ext: mimeToExt(contentType) };
}

async function readLocalFallbackOgLight(): Promise<CachedOgImage | null> {
  const candidates = [
    path.join(process.cwd(), "public", "social", "og-light.jpg"),
    path.join(process.cwd(), "dist", "social", "og-light.jpg"),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const buffer = fs.readFileSync(filePath);
        const dims = readImageDimensions(buffer, "image/jpeg");
        return {
          buffer,
          contentType: "image/jpeg",
          ext: "jpg",
          width: dims?.width || 1200,
          height: dims?.height || 675,
          cachedAt: Date.now(),
        };
      }
    } catch {}
  }
  try {
    const res = await fetch(BRAND_ASSETS.socialLight, { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const rawBuf = Buffer.from(await res.arrayBuffer());
      const normalized = await ensureBaselineSocialJpeg(rawBuf, "image/jpeg", 1200);
      const dims = readImageDimensions(normalized.buffer, normalized.contentType);
      return {
        buffer: normalized.buffer,
        contentType: normalized.contentType,
        ext: normalized.ext,
        width: dims?.width || 1200,
        height: dims?.height || 675,
        cachedAt: Date.now(),
      };
    }
  } catch {}
  return null;
}

function storeOgCache(key: string, entry: CachedOgImage): void {
  if (ogImageCache.size >= OG_CACHE_MAX) {
    const oldestKey = ogImageCache.keys().next().value;
    if (oldestKey) ogImageCache.delete(oldestKey);
  }
  ogImageCache.set(key, entry);
}

async function fetchAndCacheOgImage(imageUrl: string, timeoutMs = 10_000): Promise<CachedOgImage | null> {
  const cached = ogImageCache.get(imageUrl);
  if (cached && Date.now() - cached.cachedAt < OG_CACHE_TTL_MS) {
    return cached;
  }
  try {
    const upstream = await fetch(imageUrl, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!upstream.ok) return null;
    const len = Number(upstream.headers.get("content-length") || 0);
    if (len > OG_MAX_BYTES) return null;
    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (buffer.length === 0 || buffer.length > OG_MAX_BYTES) return null;
    const rawContentType = detectImageMimeFromBuffer(
      buffer,
      upstream.headers.get("content-type") || ""
    );
    if (!rawContentType) return null;
    const normalized = await ensureBaselineSocialJpeg(buffer, rawContentType, 1280);
    const dims = readImageDimensions(normalized.buffer, normalized.contentType);
    const entry: CachedOgImage = {
      buffer: normalized.buffer,
      contentType: normalized.contentType,
      ext: normalized.ext,
      width: dims?.width,
      height: dims?.height,
      cachedAt: Date.now(),
    };
    storeOgCache(imageUrl, entry);
    return entry;
  } catch {
    return null;
  }
}

export interface ResolvedOgImageMeta {
  url: string;
  mime: string;
  width?: number;
  height?: number;
  isFallbackBanner: boolean;
}

export const OG_BANNER_VERSION = "3";

/**
 * Resolves the exact OG image URL, extension, MIME type, and dimensions for a blog post
 * so og:image URL extension, og:image:type, and actual HTTP Content-Type always match.
 */
export async function resolvePostOgImageMeta(
  post: any,
  baseUrl: string
): Promise<ResolvedOgImageMeta> {
  const fallbackUrl = `${baseUrl}/social/og-light.jpg?v=${OG_BANNER_VERSION}`;
  const rawPostImage = extractBestPostImageUrl(post);
  if (!post || !rawPostImage) {
    return {
      url: fallbackUrl,
      mime: "image/jpeg",
      width: 1200,
      height: 675,
      isFallbackBanner: true,
    };
  }
  const entry = await fetchAndCacheOgImage(rawPostImage, 3500);
  if (!entry) {
    return {
      url: fallbackUrl,
      mime: "image/jpeg",
      width: 1200,
      height: 675,
      isFallbackBanner: true,
    };
  }
  return {
    url: `${baseUrl}/og/post/${encodeURIComponent(String(post.id))}.${entry.ext}?v=${OG_BANNER_VERSION}`,
    mime: entry.contentType,
    width: entry.width,
    height: entry.height,
    isFallbackBanner: false,
  };
}

/**
 * Proxies blog post OG images from the app's own domain (https://iismm.ru/og/post/:id.jpg)
 * so Telegram, VK, Discord and WhatsApp crawlers always receive a fast, short, cached HTTPS image
 * with valid Content-Type and Content-Length (never video/mp4 or slow external no-cache URLs).
 */
export function registerOgImageProxyRoutes(app: Express): void {
  app.get("/og/post/:idAndExt", async (req, res) => {
    const rawParam = String(req.params.idAndExt || "").trim();
    const idWithoutExt = rawParam.replace(/\.(?:jpe?g|png|webp|gif)$/i, "");
    const post = await findBlogPostFlexibleAsync(idWithoutExt);
    const imageUrl = extractBestPostImageUrl(post);

    const sendEntry = (entry: CachedOgImage) => {
      res.setHeader("Content-Type", entry.contentType);
      res.setHeader("Content-Length", String(entry.buffer.length));
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.status(200).send(entry.buffer);
    };

    if (!imageUrl) {
      const fallback = await readLocalFallbackOgLight();
      if (fallback) return sendEntry(fallback);
      return res.status(404).end();
    }

    const fetched = await fetchAndCacheOgImage(imageUrl, 10_000);
    if (fetched) return sendEntry(fetched);

    const fallback = await readLocalFallbackOgLight();
    if (fallback) return sendEntry(fallback);
    return res.status(404).end();
  });
}
