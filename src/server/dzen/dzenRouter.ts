import type { Express, Request, Response } from 'express';
import { DB } from '../db';
import { normalizeUserId, getUserFromPg, getPgDB } from '../db/postgres';
import {
  buildDzenArticleHtml,
  buildDzenRssXml,
  buildDzenValidationSummary,
  escapeXmlDzen,
  type DzenFeedEntry
} from '../crosspost/rss/dzenRssBuilder';
import {
  DZEN_DEFAULT_CATEGORIES,
  buildCanonicalDzenMetaTag,
  createDzenChannel,
  deleteDzenChannel,
  deleteDzenPost,
  getDzenChannelByIdInScope,
  getDzenChannelBySlug,
  getDzenPostByIdForChannel,
  getDzenVerificationConfig,
  isValidDzenSlug,
  listDzenChannelsInScope,
  listDzenPostsForChannel,
  publishDzenPost,
  saveDzenVerificationConfig,
  updateDzenChannel,
  type DzenChannelRow,
  type DzenPostRow
} from './dzenDb';

const PRIMARY_ADMIN_IDS = new Set(['16926299042', '169262990']);

function resolveActorUserId(req: Request): string {
  const raw = String(
    req.headers['x-user-id'] ||
      req.body?.userId ||
      req.query?.userId ||
      ''
  ).trim();
  return raw ? normalizeUserId(raw) : '';
}

function requireActorUserId(req: Request, res: Response): string | null {
  const uid = resolveActorUserId(req);
  if (!uid) {
    res.status(401).json({ ok: false, error: 'Требуется авторизация (не передан идентификатор пользователя).' });
    return null;
  }
  return uid;
}

async function isAdminUserId(rawUid: string): Promise<boolean> {
  const uid = normalizeUserId(rawUid);
  if (!uid) return false;
  if (PRIMARY_ADMIN_IDS.has(uid) || PRIMARY_ADMIN_IDS.has(rawUid)) return true;
  await getPgDB().catch(() => null);
  const pgUser = getUserFromPg(uid);
  const memUser = DB.getUserById(uid) || DB.getUserById(rawUid);
  const role = String(pgUser?.role || memUser?.role || '').toLowerCase();
  return role === 'admin' || role === 'superadmin';
}

function resolveOrigin(req: Request): string {
  const configured = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'iismm.ru').split(',')[0].trim();
  return `${proto}://${host}`;
}

function postRowToDzenEntry(channel: DzenChannelRow, p: DzenPostRow, origin: string): DzenFeedEntry {
  const articleUrl = `${origin}/dzen/${encodeURIComponent(channel.slug)}/${encodeURIComponent(p.id)}`;
  return {
    id: p.id,
    title: p.title,
    text: p.body_text,
    plainText: p.plain_text,
    imageUrl: p.cover_url || channel.cover_url || '',
    publishedAt: p.published_at,
    linkUrl: articleUrl,
    author: channel.author_name || channel.name,
    category: p.category || channel.category || 'Новости',
    adult: Number(p.adult) === 1 || Number(channel.adult) === 1,
    videoUrl: p.video_url || undefined
  };
}

function renderDzenHtmlPage(params: {
  title: string;
  description: string;
  bodyHtml: string;
  rssUrl: string;
  verificationMeta?: { name: string; token: string } | null;
}): string {
  const safeTitle = escapeXmlDzen(params.title);
  const safeDesc = escapeXmlDzen(params.description);
  const safeRss = escapeXmlDzen(params.rssUrl);
  const metaLine = params.verificationMeta?.token
    ? `\n  <meta name="${escapeXmlDzen(params.verificationMeta.name)}" content="${escapeXmlDzen(params.verificationMeta.token)}" />`
    : '';

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <meta name="description" content="${safeDesc}" />
  <link rel="alternate" type="application/rss+xml" title="${safeTitle}" href="${safeRss}" />${metaLine}
  <style>
    body{margin:0;padding:24px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:16px;line-height:1.65;color:#1e293b;background:linear-gradient(135deg,#e0f2fe,#fce7f3,#ffedd5,#fce7f3,#e0f2fe);min-height:100vh}
    main{max-width:780px;margin:0 auto;background:rgba(255,255,255,0.88);border:1px solid #f9a8d4;border-radius:20px;padding:24px}
    h1,h2,h3{color:#0f172a;line-height:1.3}
    figure{margin:16px 0}
    img,video{max-width:100%;height:auto;border-radius:14px;display:block}
    a{color:#db2777}
    .meta{font-size:14px;color:#475569;margin-bottom:14px}
    .card{border-top:1px solid #fbcfe8;padding:16px 0}
  </style>
</head>
<body>
  <main>${params.bodyHtml}</main>
</body>
</html>`;
}

export function registerDzenRoutes(app: Express): void {
  // 1. Dynamic Dzen Studio domain verification HTML file (served safely from DB, zero filesystem access)
  app.use(async (req, res, next) => {
    if (req.method !== 'GET' || !/^\/[a-zA-Z0-9_-]{3,140}\.html$/.test(req.path)) {
      return next();
    }
    try {
      const requestedName = req.path.slice(1);
      const cfg = await getDzenVerificationConfig();
      if (cfg.verificationFilename && cfg.verificationFilename === requestedName && cfg.metaToken) {
        const metaTag = buildCanonicalDzenMetaTag(cfg.metaTagName, cfg.metaToken);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res
          .status(200)
          .send(`<!doctype html><html><head><meta charset="utf-8" />${metaTag}</head><body>${metaTag}</body></html>`);
      }
    } catch {}
    return next();
  });

  // 2. Channels CRUD (auth + strict owner/team scope)
  app.get('/api/dzen/channels', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const channels = await listDzenChannelsInScope(userId);
      const origin = resolveOrigin(req);
      res.json({
        ok: true,
        categories: DZEN_DEFAULT_CATEGORIES,
        channels: channels.map((c) => ({
          ...c,
          feedUrl: `${origin}/rss/dzen/feed/${c.slug}.xml`,
          pageUrl: `${origin}/dzen/${c.slug}`
        }))
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка загрузки каналов Дзена' });
    }
  });

  app.post('/api/dzen/channels', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const name = String(req.body?.name || '').trim();
      if (!name) {
        return res.status(400).json({ ok: false, error: 'Укажите название канала Дзена.' });
      }
      const row = await createDzenChannel({
        userId,
        name,
        slug: req.body?.slug,
        description: req.body?.description,
        authorName: req.body?.authorName,
        category: req.body?.category,
        adult: Boolean(req.body?.adult),
        mode: req.body?.mode === 'zen_sync_bot' ? 'zen_sync_bot' : 'rss',
        tgChannelHandle: req.body?.tgChannelHandle,
        dzenChannelUrl: req.body?.dzenChannelUrl,
        coverUrl: req.body?.coverUrl
      });
      const origin = resolveOrigin(req);
      res.status(201).json({
        ok: true,
        channel: {
          id: row.id,
          name: row.name,
          slug: row.slug,
          description: row.description,
          authorName: row.author_name,
          category: row.category,
          adult: Number(row.adult) === 1,
          mode: row.mode,
          tgChannelHandle: row.tg_channel_handle,
          dzenChannelUrl: row.dzen_channel_url,
          coverUrl: row.cover_url,
          isSelected: Number(row.is_selected) !== 0,
          ownerUserId: row.user_id,
          ownerName: 'Вы',
          isOwn: true,
          teamName: '',
          postsCount: 0,
          feedUrl: `${origin}/rss/dzen/feed/${row.slug}.xml`,
          pageUrl: `${origin}/dzen/${row.slug}`,
          createdAt: row.created_at,
          updatedAt: row.updated_at
        }
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Не удалось создать канал Дзена' });
    }
  });

  app.put('/api/dzen/channels/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const result = await updateDzenChannel(String(req.params.id), userId, {
        name: req.body?.name,
        description: req.body?.description,
        authorName: req.body?.authorName,
        category: req.body?.category,
        adult: req.body?.adult,
        mode: req.body?.mode,
        tgChannelHandle: req.body?.tgChannelHandle,
        dzenChannelUrl: req.body?.dzenChannelUrl,
        coverUrl: req.body?.coverUrl,
        isSelected: req.body?.isSelected
      });
      if (!result.ok) {
        return res.status(result.status || 400).json({ ok: false, error: result.error });
      }
      res.json({ ok: true, channel: result.row });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка обновления канала' });
    }
  });

  app.delete('/api/dzen/channels/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const result = await deleteDzenChannel(String(req.params.id), userId);
      if (!result.ok) {
        return res.status(result.status || 400).json({ ok: false, error: result.error });
      }
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка удаления канала' });
    }
  });

  // 3. Posts in channel feeds (auth + team scope)
  app.get('/api/dzen/posts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const channelId = String(req.query.channelId || '').trim();
      if (!channelId) return res.status(400).json({ ok: false, error: 'Не указан channelId.' });
      const channel = await getDzenChannelByIdInScope(userId, channelId);
      if (!channel) return res.status(404).json({ ok: false, error: 'Канал Дзена не найден или нет доступа.' });
      const posts = await listDzenPostsForChannel(channel.id, Number(req.query.limit || 50));
      const origin = resolveOrigin(req);
      res.json({
        ok: true,
        posts: posts.map((p) => ({
          id: p.id,
          channelId: p.channel_id,
          title: p.title,
          plainText: p.plain_text,
          coverUrl: p.cover_url,
          videoUrl: p.video_url,
          category: p.category,
          adult: Number(p.adult) === 1,
          sourceType: p.source_type,
          publishedAt: p.published_at,
          articleUrl: `${origin}/dzen/${channel.slug}/${p.id}`
        }))
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка загрузки публикаций' });
    }
  });

  app.post('/api/dzen/publish', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const rawIds = Array.isArray(req.body?.channelIds)
        ? req.body.channelIds.map(String).filter(Boolean)
        : req.body?.channelId
        ? [String(req.body.channelId)]
        : [];
      if (rawIds.length === 0) {
        return res.status(400).json({ ok: false, error: 'Выберите хотя бы один канал Дзена.' });
      }
      const title = String(req.body?.title || '').trim();
      const bodyText = String(req.body?.bodyText || req.body?.text || '').trim();
      if (!bodyText && !title) {
        return res.status(400).json({ ok: false, error: 'Введите заголовок или текст публикации.' });
      }

      const origin = resolveOrigin(req);
      const results: any[] = [];
      for (const chId of rawIds) {
        const channel = await getDzenChannelByIdInScope(userId, chId);
        if (!channel) {
          results.push({ channelId: chId, ok: false, error: 'Канал не найден или нет доступа' });
          continue;
        }
        const { row, duplicate } = await publishDzenPost({
          channel,
          actorUserId: userId,
          title,
          bodyText: bodyText || title,
          coverUrl: req.body?.coverUrl,
          videoUrl: req.body?.videoUrl,
          linkUrl: req.body?.linkUrl,
          category: req.body?.category,
          adult: typeof req.body?.adult === 'boolean' ? req.body.adult : undefined,
          sourceType: req.body?.sourceType === 'test' ? 'test' : 'editor',
          skipDedup: Boolean(req.body?.skipDedup)
        });
        results.push({
          channelId: channel.id,
          channelName: channel.name,
          slug: channel.slug,
          postId: row.id,
          duplicate,
          ok: true,
          articleUrl: `${origin}/dzen/${channel.slug}/${row.id}`,
          feedUrl: `${origin}/rss/dzen/feed/${channel.slug}.xml`
        });
      }

      const anyOk = results.some((r) => r.ok);
      res.status(anyOk ? 200 : 403).json({ ok: anyOk, results });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка публикации в RSS-ленту Дзена' });
    }
  });

  app.delete('/api/dzen/posts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const result = await deleteDzenPost(String(req.params.id), userId);
    if (!result.ok) {
      return res.status(result.status || 400).json({ ok: false, error: result.error });
    }
    res.json({ ok: true });
  });

  // 4. Dzen Studio domain verification helper (admin writes, anyone sees readiness status)
  app.get('/api/dzen/verification', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const admin = await isAdminUserId(userId);
    const cfg = await getDzenVerificationConfig();
    const origin = resolveOrigin(req);
    res.json({
      ok: true,
      isAdmin: admin,
      configured: Boolean(cfg.metaToken || cfg.verificationFilename),
      metaTagName: cfg.metaTagName,
      metaToken: admin ? cfg.metaToken : '',
      verificationFilename: cfg.verificationFilename,
      verificationFileUrl: cfg.verificationFilename ? `${origin}/${cfg.verificationFilename}` : '',
      verificationContent: admin ? cfg.verificationContent : '',
      updatedAt: cfg.updatedAt
    });
  });

  app.put('/api/dzen/verification', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    if (!(await isAdminUserId(userId))) {
      return res.status(403).json({ ok: false, error: 'Менять код подтверждения домена может только администратор платформы.' });
    }
    const saved = await saveDzenVerificationConfig({
      metaToken: req.body?.metaToken,
      metaTagName: req.body?.metaTagName,
      verificationFilename: req.body?.verificationFilename,
      verificationContent: req.body?.verificationContent
    });
    if (!saved.ok) {
      return res.status(400).json({ ok: false, error: saved.error });
    }
    const origin = resolveOrigin(req);
    res.json({
      ok: true,
      config: saved.config,
      verificationFileUrl: saved.config?.verificationFilename
        ? `${origin}/${saved.config.verificationFilename}`
        : ''
    });
  });

  // 5. Public Dzen RSS 2.0 + Media RSS feed for a specific user channel slug
  app.get('/rss/dzen/feed/:slug.xml', async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      if (!isValidDzenSlug(slug)) {
        return res.status(400).type('text/plain').send('Invalid channel slug');
      }
      const channel = await getDzenChannelBySlug(slug);
      if (!channel) {
        return res.status(404).type('text/plain').send('Dzen channel feed not found');
      }
      const posts = await listDzenPostsForChannel(channel.id, Number(req.query.limit || 50));
      const origin = resolveOrigin(req);
      const entries = posts.map((p) => postRowToDzenEntry(channel, p, origin));
      const xml = buildDzenRssXml({
        title: channel.name,
        siteLink: `${origin}/dzen/${channel.slug}`,
        feedSelfUrl: `${origin}/rss/dzen/feed/${channel.slug}.xml`,
        description: channel.description || channel.name,
        items: entries
      });
      res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.send(xml);
    } catch (err: any) {
      res.status(500).type('text/plain').send(err?.message || 'RSS generation error');
    }
  });

  // 6. Public readiness validator for a channel feed slug
  app.get('/rss/dzen/feed/:slug/check', async (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (!isValidDzenSlug(slug)) {
      return res.status(400).json({ ok: false, error: 'Некорректный адрес ленты.' });
    }
    const channel = await getDzenChannelBySlug(slug);
    if (!channel) {
      return res.status(404).json({ ok: false, error: 'Канал Дзена не найден.' });
    }
    const posts = await listDzenPostsForChannel(channel.id, 100);
    const origin = resolveOrigin(req);
    const entries = posts.map((p) => postRowToDzenEntry(channel, p, origin));
    const summary = buildDzenValidationSummary(entries);
    res.json({
      ok: true,
      feedUrl: `${origin}/rss/dzen/feed/${channel.slug}.xml`,
      pageUrl: `${origin}/dzen/${channel.slug}`,
      ...summary
    });
  });

  // 7. Public HTML landing & article pages (for Dzen crawler link/pdalink verification)
  app.get('/dzen/:slug', async (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const channel = await getDzenChannelBySlug(slug);
    if (!channel) {
      return res.status(404).type('text/plain').send('Канал Дзена не найден');
    }
    const posts = await listDzenPostsForChannel(channel.id, 40);
    const origin = resolveOrigin(req);
    const ver = await getDzenVerificationConfig();
    const rssUrl = `${origin}/rss/dzen/feed/${channel.slug}.xml`;
    const listHtml = posts.length
      ? posts
          .map(
            (p) =>
              `<article class="card"><h2><a href="/dzen/${escapeXmlDzen(channel.slug)}/${escapeXmlDzen(p.id)}">${escapeXmlDzen(p.title)}</a></h2><div class="meta">${escapeXmlDzen(new Date(p.published_at).toLocaleDateString('ru-RU'))}</div><p>${escapeXmlDzen(p.plain_text.slice(0, 260))}</p></article>`
          )
          .join('\n')
      : '<p>В ленте пока нет публикаций.</p>';

    const bodyHtml = `<h1>${escapeXmlDzen(channel.name)}</h1><p class="meta">${escapeXmlDzen(channel.description || '')} · <a href="${escapeXmlDzen(rssUrl)}">RSS-лента для Дзена</a></p>${listHtml}`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      renderDzenHtmlPage({
        title: channel.name,
        description: channel.description || channel.name,
        bodyHtml,
        rssUrl,
        verificationMeta: ver.metaToken ? { name: ver.metaTagName, token: ver.metaToken } : null
      })
    );
  });

  app.get('/dzen/:slug/:postId', async (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const postId = String(req.params.postId || '').trim();
    const channel = await getDzenChannelBySlug(slug);
    if (!channel) return res.status(404).type('text/plain').send('Канал не найден');
    const post = await getDzenPostByIdForChannel(channel.id, postId);
    if (!post) return res.status(404).type('text/plain').send('Публикация не найдена');

    const origin = resolveOrigin(req);
    const ver = await getDzenVerificationConfig();
    const entry = postRowToDzenEntry(channel, post, origin);
    const articleHtml = buildDzenArticleHtml(entry);
    const bodyHtml = `<div class="meta"><a href="/dzen/${escapeXmlDzen(channel.slug)}">← ${escapeXmlDzen(channel.name)}</a> · ${escapeXmlDzen(new Date(post.published_at).toLocaleDateString('ru-RU'))}</div><h1>${escapeXmlDzen(post.title)}</h1>${articleHtml}`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      renderDzenHtmlPage({
        title: post.title,
        description: post.plain_text.slice(0, 180),
        bodyHtml,
        rssUrl: `${origin}/rss/dzen/feed/${channel.slug}.xml`,
        verificationMeta: ver.metaToken ? { name: ver.metaTagName, token: ver.metaToken } : null
      })
    );
  });
}
