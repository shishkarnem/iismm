import type { Express, Request, Response } from 'express';
import { DB } from '../db';
import { fetchAllBlogPostsFromPg } from '../db/postgres';
import { canonicalizeTelegramTarget } from './channelQueueService';
import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { convertMarkdownToRssHtml } from './rss/rssContentHtml';
import {
  buildDzenRssXml,
  buildDzenValidationSummary,
  type DzenFeedEntry
} from './rss/dzenRssBuilder';

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizePublicUrl(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith('/')) return clean;
  return '';
}

function resolveRequestBaseUrl(req: Request): string {
  const rawHost = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'iismm.ru';
  const host = rawHost.split(',')[0].trim();
  const rawProto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const protocol = rawProto.split(',')[0].trim();
  return `${protocol}://${host}`;
}

interface FeedPostEntry {
  id: string;
  title: string;
  text: string;
  plainText: string;
  imageUrl: string;
  publishedAt: string;
  linkUrl: string;
}

function resolveChannelPostsForFeed(
  rawKey: string,
  baseUrl: string,
  limit: number
): { channelTitle: string; channelUsername: string; items: FeedPostEntry[] } {
  const cleanKey = decodeURIComponent(String(rawKey || '').replace(/\.xml$/i, '')).trim();
  const targetCanonical = canonicalizeTelegramTarget(cleanKey);

  const channels = DB.getChannels?.() || [];
  const matchedChan = channels.find(
    (c) =>
      canonicalizeTelegramTarget(c.username || c.id || '') === targetCanonical ||
      String(c.id || '').trim() === cleanKey
  );

  const channelTitle = matchedChan?.name || matchedChan?.username || (cleanKey.startsWith('@') ? cleanKey : `@${cleanKey}`);
  const channelUsername = matchedChan?.username || (cleanKey.startsWith('@') ? cleanKey : cleanKey.startsWith('-') ? '' : `@${cleanKey}`);

  const results: FeedPostEntry[] = [];
  const seenIds = new Set<string>();

  // 1. Pull from public blog posts linked to this channel
  try {
    const blogPosts = fetchAllBlogPostsFromPg();
    for (const bp of blogPosts) {
      if ((bp as any)?.styleMeta?.publishToRss === false || (bp as any)?.styleMeta?.suppressRawFromRss === true) {
        continue;
      }
      const bpChan = canonicalizeTelegramTarget(bp.channel || '');
      if (bpChan && targetCanonical && cleanKey !== 'all' && bpChan !== targetCanonical) continue;
      if (!bpChan && cleanKey !== 'all') continue;
      const pid = String(bp.id || '');
      if (!pid || seenIds.has(pid)) continue;
      seenIds.add(pid);

      const rawText = String((bp as any)?.styleMeta?.markdownContent || bp.content || '');
      const plain = rawText.replace(/```tg-(?:video|gallery|buttons)[\s\S]*?```/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const img = normalizeProTalkMediaUrl(String(bp.image || (bp as any)?.styleMeta?.coverImageUrl || ''));
      const slugOrId = encodeURIComponent(String(bp.slug || bp.id));
      results.push({
        id: pid,
        title: String(bp.title || plain.slice(0, 80) || channelTitle),
        text: rawText,
        plainText: plain,
        imageUrl: sanitizePublicUrl(img),
        publishedAt: String(bp.published_at || bp.created_at || new Date().toISOString()),
        linkUrl: `${baseUrl}/posts/${slugOrId}`
      });
    }
  } catch {}

  // 2. Pull published/parsed posts from dayRequests for this channel
  try {
    const dayRequests = DB.getDayRequests?.() || [];
    for (const dr of dayRequests) {
      const drStatus = String(dr.status || '').toLowerCase();
      const drMeta: any = (dr as any).styleMeta || {};
      const drSched: any = (dr as any).triggerSchedule || {};
      if (
        String(dr.id || '').startsWith('pub_parsed_') ||
        drMeta.historyOnly === true ||
        drSched.historyOnly === true ||
        (dr as any).publishToRss === false ||
        drMeta.publishToRss === false ||
        drMeta.suppressRawFromRss === true ||
        drSched.publishToRss === false ||
        drSched.suppressRawFromRss === true
      ) {
        continue;
      }
      if (drStatus !== 'опубликован' && !String(dr.requestTemplate || '').includes('Бот-парсер') && !drMeta.parsedFromWebhook) {
        continue;
      }

      const drChans = Array.isArray(dr.channels) && dr.channels.length > 0 ? dr.channels : dr.channel ? [dr.channel] : [];
      const srcChan = String(drMeta.sourceChannel || drSched.sourceChannel || '').trim();
      if (srcChan && !drChans.includes(srcChan)) {
        drChans.push(srcChan);
      }
      const matches =
        cleanKey === 'all' ||
        drChans.some((c) => canonicalizeTelegramTarget(c) === targetCanonical) ||
        (matchedChan && drChans.some((c) => String(c) === matchedChan.id));
      if (!matches) continue;

      const idKey = String(dr.id || '');
      if (!idKey || seenIds.has(idKey)) continue;
      seenIds.add(idKey);

      const rawText = String(drMeta.markdownContent || dr.postText || dr.title || '');
      const plain = rawText.replace(/```tg-(?:video|gallery|buttons)[\s\S]*?```/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const rawImgs = Array.isArray(dr.attachmentUrls) && dr.attachmentUrls.length > 0 ? dr.attachmentUrls : dr.attachmentUrl ? [dr.attachmentUrl] : [];
      const firstImg = rawImgs[0]
        ? normalizeProTalkMediaUrl(String(rawImgs[0]))
        : normalizeProTalkMediaUrl(String(drMeta.coverImageUrl || ''));
      results.push({
        id: idKey,
        title: String(dr.title || plain.slice(0, 80) || channelTitle),
        text: rawText,
        plainText: plain,
        imageUrl: sanitizePublicUrl(firstImg),
        publishedAt: String(dr.publishedAt || dr.createdAt || new Date().toISOString()),
        linkUrl: `${baseUrl}/posts/${encodeURIComponent(idKey)}`
      });
    }
  } catch {}

  results.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return {
    channelTitle,
    channelUsername,
    items: results.slice(0, Math.min(30, Math.max(1, limit)))
  };
}

function resolveUserPostsForDzenFeed(
  rawUserId: string,
  baseUrl: string,
  limit: number
): { feedTitle: string; items: DzenFeedEntry[] } {
  const cleanUserId = String(rawUserId || '').replace(/\.xml$/i, '').trim();
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(cleanUserId)) {
    return { feedTitle: 'RSS для Дзена', items: [] };
  }

  const results: DzenFeedEntry[] = [];
  const seenIds = new Set<string>();

  try {
    const blogPosts = fetchAllBlogPostsFromPg();
    for (const bp of blogPosts) {
      if ((bp as any)?.styleMeta?.publishToRss === false || (bp as any)?.styleMeta?.suppressRawFromRss === true) {
        continue;
      }
      const authorId = String((bp as any).author_id || (bp as any).user_id || '').trim();
      if (authorId !== cleanUserId) continue;
      const pid = String(bp.id || '');
      if (!pid || seenIds.has(pid)) continue;
      seenIds.add(pid);

      const rawText = String((bp as any)?.styleMeta?.markdownContent || bp.content || '');
      const plain = rawText.replace(/```tg-(?:video|gallery|buttons)[\s\S]*?```/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const img = normalizeProTalkMediaUrl(String(bp.image || (bp as any)?.styleMeta?.coverImageUrl || ''));
      const slugOrId = encodeURIComponent(String(bp.slug || bp.id));
      results.push({
        id: pid,
        title: String(bp.title || plain.slice(0, 80) || 'Публикация'),
        text: rawText,
        plainText: plain,
        imageUrl: sanitizePublicUrl(img),
        publishedAt: String(bp.published_at || bp.created_at || new Date().toISOString()),
        linkUrl: `${baseUrl}/posts/${slugOrId}`,
        category: String((bp as any).category || '').trim() || undefined
      });
    }
  } catch {}

  try {
    const dayRequests = DB.getDayRequests?.() || [];
    for (const dr of dayRequests) {
      if (String((dr as any).userId || '').trim() !== cleanUserId) continue;
      const drStatus = String(dr.status || '').toLowerCase();
      const drMeta: any = (dr as any).styleMeta || {};
      const drSched: any = (dr as any).triggerSchedule || {};
      if (
        String(dr.id || '').startsWith('pub_parsed_') ||
        drMeta.historyOnly === true ||
        drSched.historyOnly === true ||
        (dr as any).publishToRss === false ||
        drMeta.publishToRss === false ||
        drMeta.suppressRawFromRss === true
      ) {
        continue;
      }
      if (drStatus !== 'опубликован' && !drMeta.parsedFromWebhook) continue;

      const idKey = String(dr.id || '');
      if (!idKey || seenIds.has(idKey)) continue;
      seenIds.add(idKey);

      const rawText = String(drMeta.markdownContent || dr.postText || dr.title || '');
      const plain = rawText.replace(/```tg-(?:video|gallery|buttons)[\s\S]*?```/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const rawImgs = Array.isArray(dr.attachmentUrls) && dr.attachmentUrls.length > 0 ? dr.attachmentUrls : dr.attachmentUrl ? [dr.attachmentUrl] : [];
      const firstImg = rawImgs[0]
        ? normalizeProTalkMediaUrl(String(rawImgs[0]))
        : normalizeProTalkMediaUrl(String(drMeta.coverImageUrl || ''));
      results.push({
        id: idKey,
        title: String(dr.title || plain.slice(0, 80) || 'Публикация'),
        text: rawText,
        plainText: plain,
        imageUrl: sanitizePublicUrl(firstImg),
        publishedAt: String(dr.publishedAt || dr.createdAt || new Date().toISOString()),
        linkUrl: `${baseUrl}/posts/${encodeURIComponent(idKey)}`,
        category: String(dr.category || '').trim() || undefined
      });
    }
  } catch {}

  results.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return {
    feedTitle: 'Статьи и публикации для Дзена',
    items: results.slice(0, Math.min(50, Math.max(1, limit)))
  };
}

function formatTextParagraphsHtml(rawText: string): string {
  const safe = escapeHtml(
    String(rawText || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?(?:b|strong|i|em|u|s|code|blockquote|tg-spoiler|a)[^>]*>/gi, '')
      .trim()
  );
  return safe
    .split(/\n{2,}|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${line}</p>`)
    .join('\n');
}

export function registerPublicRssAndEmbedRoutes(app: Express): void {
  const rssHandler = (req: Request, res: Response) => {
    try {
      const baseUrl = resolveRequestBaseUrl(req);
      const limit = Math.min(30, Math.max(1, Number(req.query.limit || 20)));
      const channelKey = String(req.params.channelKey || 'all');
      const { channelTitle, channelUsername, items } = resolveChannelPostsForFeed(
        channelKey,
        baseUrl,
        limit
      );

      const tgLink = channelUsername.startsWith('@')
        ? `https://t.me/${channelUsername.slice(1)}`
        : `${baseUrl}/posts`;
      const feedSelfUrl = `${baseUrl}/rss/channel/${encodeURIComponent(channelKey.replace(/\.xml$/i, ''))}.xml`;

      const format = String(req.query.format || '').trim().toLowerCase();
      if (format === 'dzen') {
        const dzenXml = buildDzenRssXml({
          title: channelTitle,
          siteLink: `${baseUrl}/posts`,
          feedSelfUrl: `${baseUrl}/rss/dzen/${encodeURIComponent(channelKey.replace(/\.xml$/i, ''))}.xml`,
          description: `RSS-лента канала ${channelTitle} в формате Дзена`,
          items
        });
        res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=120');
        res.send(dzenXml);
        return;
      }

      let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
      xml += `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">\n`;
      xml += `  <channel>\n`;
      xml += `    <title>${escapeXml(channelTitle)}</title>\n`;
      xml += `    <link>${escapeXml(tgLink)}</link>\n`;
      xml += `    <description>${escapeXml(`Публичная RSS-лента канала ${channelTitle}`)}</description>\n`;
      xml += `    <language>ru</language>\n`;
      xml += `    <atom:link href="${escapeXml(feedSelfUrl)}" rel="self" type="application/rss+xml" />\n`;

      for (const item of items) {
        const pubMs = Date.parse(item.publishedAt);
        const pubRfc = Number.isNaN(pubMs) ? new Date().toUTCString() : new Date(pubMs).toUTCString();
        const encodedHtml = convertMarkdownToRssHtml(item.text || item.plainText, item.linkUrl).replace(/\]\]>/g, ']]]]><![CDATA[>');
        xml += `    <item>\n`;
        xml += `      <guid isPermaLink="false">${escapeXml(item.id)}</guid>\n`;
        xml += `      <title>${escapeXml(item.title)}</title>\n`;
        xml += `      <link>${escapeXml(item.linkUrl)}</link>\n`;
        xml += `      <pubDate>${escapeXml(pubRfc)}</pubDate>\n`;
        xml += `      <description>${escapeXml(item.plainText)}</description>\n`;
        if (encodedHtml) {
          xml += `      <content:encoded><![CDATA[${encodedHtml}]]></content:encoded>\n`;
        }
        if (item.imageUrl) {
          xml += `      <enclosure url="${escapeXml(item.imageUrl)}" type="image/jpeg" />\n`;
        }
        xml += `    </item>\n`;
      }

      xml += `  </channel>\n</rss>\n`;

      res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.send(xml);
    } catch (err: any) {
      res.status(500).send(`<?xml version="1.0" encoding="UTF-8"?><error>${escapeXml(err?.message || 'RSS error')}</error>`);
    }
  };

  app.get('/rss/channel/:channelKey.xml', rssHandler);
  app.get('/rss/channel/:channelKey', rssHandler);
  app.get('/api/public/rss/:channelKey', rssHandler);

  // Dedicated Dzen RSS 2.0 + Media RSS routes
  const dzenChannelRssHandler = (req: Request, res: Response) => {
    try {
      const baseUrl = resolveRequestBaseUrl(req);
      const limit = Math.min(50, Math.max(1, Number(req.query.limit || 30)));
      const channelKey = String(req.params.channelKey || 'all').replace(/\.xml$/i, '');
      const { channelTitle, items } = resolveChannelPostsForFeed(channelKey, baseUrl, limit);
      const feedSelfUrl = `${baseUrl}/rss/dzen/${encodeURIComponent(channelKey)}.xml`;
      const xml = buildDzenRssXml({
        title: channelTitle,
        siteLink: `${baseUrl}/posts`,
        feedSelfUrl,
        description: `RSS-лента публикаций ${channelTitle} для Студии Дзена`,
        items
      });
      res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.send(xml);
    } catch (err: any) {
      res.status(500).send(`<?xml version="1.0" encoding="UTF-8"?><error>${escapeXml(err?.message || 'Dzen RSS error')}</error>`);
    }
  };

  const dzenUserRssHandler = (req: Request, res: Response) => {
    try {
      const baseUrl = resolveRequestBaseUrl(req);
      const limit = Math.min(50, Math.max(1, Number(req.query.limit || 30)));
      const rawUserId = String(req.params.userId || '').replace(/\.xml$/i, '');
      if (!/^[a-zA-Z0-9_-]{1,80}$/.test(rawUserId)) {
        res.status(400).send(`<?xml version="1.0" encoding="UTF-8"?><error>Invalid feed id</error>`);
        return;
      }
      const { feedTitle, items } = resolveUserPostsForDzenFeed(rawUserId, baseUrl, limit);
      const feedSelfUrl = `${baseUrl}/rss/dzen/user/${encodeURIComponent(rawUserId)}.xml`;
      const xml = buildDzenRssXml({
        title: feedTitle,
        siteLink: `${baseUrl}/posts`,
        feedSelfUrl,
        description: 'Объединённая RSS-лента сценариев и публикаций для Студии Дзена',
        items
      });
      res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.send(xml);
    } catch (err: any) {
      res.status(500).send(`<?xml version="1.0" encoding="UTF-8"?><error>${escapeXml(err?.message || 'Dzen user RSS error')}</error>`);
    }
  };

  app.get('/rss/dzen/user/:userId.xml', dzenUserRssHandler);
  app.get('/rss/dzen/user/:userId', dzenUserRssHandler);
  app.get('/rss/dzen/:channelKey.xml', dzenChannelRssHandler);
  app.get('/rss/dzen/:channelKey', dzenChannelRssHandler);

  app.get('/api/dzen/rss/validate', (req: Request, res: Response) => {
    try {
      const baseUrl = resolveRequestBaseUrl(req);
      const mode = String(req.query.mode || 'channel').toLowerCase();
      if (mode === 'user') {
        const uid = String(req.query.userId || req.headers['x-user-id'] || '').trim();
        if (!uid || !/^[a-zA-Z0-9_-]{1,80}$/.test(uid)) {
          res.status(401).json({ ok: false, error: 'Требуется вход в аккаунт для проверки личной RSS-ленты.' });
          return;
        }
        const { items } = resolveUserPostsForDzenFeed(uid, baseUrl, 50);
        const summary = buildDzenValidationSummary(items);
        res.json({
          ok: true,
          validation: {
            ...summary,
            feedUrl: `${baseUrl}/rss/dzen/user/${encodeURIComponent(uid)}.xml`
          }
        });
        return;
      }
      const channelKey = String(req.query.channelKey || 'all').replace(/\.xml$/i, '');
      const { items } = resolveChannelPostsForFeed(channelKey, baseUrl, 50);
      const summary = buildDzenValidationSummary(items);
      res.json({
        ok: true,
        validation: {
          ...summary,
          feedUrl: `${baseUrl}/rss/dzen/${encodeURIComponent(channelKey)}.xml`
        }
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка проверки RSS-ленты Дзена.' });
    }
  });

  app.get('/embed/channel/:channelKey', (req: Request, res: Response) => {
    try {
      const baseUrl = resolveRequestBaseUrl(req);
      const limit = Math.min(20, Math.max(1, Number(req.query.limit || 6)));
      const channelKey = String(req.params.channelKey || 'all');
      const { channelTitle, channelUsername, items } = resolveChannelPostsForFeed(
        channelKey,
        baseUrl,
        limit
      );

      // Explicitly allow iframe embedding on user websites/blogs
      res.removeHeader('X-Frame-Options');
      res.setHeader('Content-Security-Policy', 'frame-ancestors *');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=60');

      const tgHref = channelUsername.startsWith('@')
        ? `https://t.me/${encodeURIComponent(channelUsername.slice(1))}`
        : `${baseUrl}/posts`;

      const cardsHtml =
        items.length === 0
          ? `<div class="empty-card">Пока нет опубликованных постов для канала ${escapeHtml(channelTitle)}.</div>`
          : items
              .map((item) => {
                const dateFmt = (() => {
                  const d = new Date(item.publishedAt);
                  return Number.isNaN(d.getTime())
                    ? ''
                    : d.toLocaleDateString('ru-RU', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric'
                      });
                })();
                const imgHtml = item.imageUrl
                  ? `<img class="post-img" src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title)}" loading="lazy" />`
                  : '';
                return `
                  <article class="post-card">
                    ${imgHtml}
                    <div class="post-body">
                      <h2 class="post-title">${escapeHtml(item.title)}</h2>
                      <div class="post-text">${formatTextParagraphsHtml(item.plainText.slice(0, 520))}</div>
                      <div class="post-footer">
                        <span class="post-date">${escapeHtml(dateFmt)}</span>
                        <a class="read-btn" href="${escapeHtml(item.linkUrl)}" target="_blank" rel="noopener noreferrer">Читать полностью</a>
                      </div>
                    </div>
                  </article>`;
              })
              .join('\n');

      const html = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(channelTitle)} — Лента постов</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 14px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 15px;
      line-height: 1.5;
      color: #0f172a;
      background: linear-gradient(135deg, #e0f2fe 0%, #fce7f3 28%, #ffedd5 52%, #fce7f3 78%, #e0f2fe 100%);
    }
    .widget-wrap {
      max-width: 780px;
      margin: 0 auto;
    }
    .widget-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 14px 16px;
      margin-bottom: 14px;
      border-radius: 16px;
      background: rgba(255, 255, 255, 0.78);
      border: 1px solid rgba(236, 72, 153, 0.25);
    }
    .channel-name {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
      background: linear-gradient(90deg, #0284c7, #db2777, #ea580c);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .tg-link {
      display: inline-block;
      padding: 8px 14px;
      border-radius: 12px;
      font-size: 14px;
      font-weight: 600;
      color: #ffffff;
      text-decoration: none;
      background: linear-gradient(90deg, #38bdf8, #ec4899, #fb923c);
    }
    .posts-list {
      display: grid;
      grid-template-columns: 1fr;
      gap: 14px;
    }
    .post-card {
      border-radius: 16px;
      overflow: hidden;
      background: rgba(255, 255, 255, 0.82);
      border: 1px solid rgba(56, 189, 248, 0.28);
    }
    .post-img {
      display: block;
      width: 100%;
      max-height: 320px;
      object-fit: cover;
    }
    .post-body {
      padding: 16px;
    }
    .post-title {
      margin: 0 0 8px;
      font-size: 17px;
      font-weight: 700;
      color: #1e293b;
      word-break: break-word;
    }
    .post-text p {
      margin: 0 0 8px;
      font-size: 15px;
      color: #334155;
      word-break: break-word;
    }
    .post-footer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-top: 12px;
    }
    .post-date {
      font-size: 14px;
      color: #64748b;
    }
    .read-btn {
      display: inline-block;
      padding: 8px 14px;
      border-radius: 10px;
      font-size: 14px;
      font-weight: 600;
      color: #ffffff;
      text-decoration: none;
      background: linear-gradient(90deg, #38bdf8, #ec4899, #fb923c);
    }
    .empty-card {
      padding: 20px;
      border-radius: 16px;
      text-align: center;
      font-size: 15px;
      background: rgba(255, 255, 255, 0.82);
      color: #475569;
    }
  </style>
</head>
<body>
  <div class="widget-wrap">
    <div class="widget-header">
      <h1 class="channel-name">${escapeHtml(channelTitle)}</h1>
      <a class="tg-link" href="${escapeHtml(tgHref)}" target="_blank" rel="noopener noreferrer">Открыть в Telegram</a>
    </div>
    <div class="posts-list">
      ${cardsHtml}
    </div>
  </div>
  <script>
    (function () {
      function sendHeight() {
        try {
          var h = document.documentElement.scrollHeight;
          window.parent.postMessage({ type: 'iismm-embed-height', height: h }, '*');
        } catch (e) {}
      }
      window.addEventListener('load', sendHeight);
      window.addEventListener('resize', sendHeight);
      setTimeout(sendHeight, 300);
    })();
  </script>
</body>
</html>`;

      res.send(html);
    } catch (err: any) {
      res.status(500).send(`<p style="font-size:15px;">Ошибка загрузки ленты: ${escapeHtml(err?.message || 'Error')}</p>`);
    }
  });
}
