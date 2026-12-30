import type { Express, Request, Response } from 'express';
import { normalizeUserId } from '../db/postgres';
import {
  buildBoostyNewPostUrl,
  buildBoostyPostUrl,
  buildBoostyProfileUrl,
  fetchBoostyRemotePosts,
  isSafeExternalHttpUrl,
  lookupBoostyProfile,
  parseBoostySlug,
  publishViaBoostyWebhook
} from './boostyClient';
import { buildBoostyPost, type BoostyAccessLevel } from './boostyContentBuilder';
import {
  computeBoostyDedupHash,
  createBoostyAccountRecord,
  decryptBoostySecret,
  deleteBoostyAccountRecord,
  deleteBoostyPostSoft,
  findDuplicateBoostyPost,
  getBoostyAccountByIdInScope,
  getBoostyPostByIdInScope,
  listBoostyAccountsInScope,
  listBoostyPostsForAccount,
  mapBoostyRowToPublic,
  saveBoostyPostRecord,
  updateBoostyAccountRecord,
  type BoostyPublishMode
} from './boostyDb';

function resolveActorUserId(req: Request): string {
  const raw = String(req.headers['x-user-id'] || req.body?.userId || req.query?.userId || '').trim();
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

function normalizeAccess(raw: unknown): BoostyAccessLevel {
  return raw === 'subscribers' || raw === 'paid' ? raw : 'public';
}

function normalizeMode(raw: unknown, webhookUrl: string): BoostyPublishMode {
  return raw === 'webhook' && webhookUrl ? 'webhook' : 'converter';
}

export function registerBoostyRoutes(app: Express): void {
  // List Boosty blogs in user/team scope (webhook secrets are NEVER returned)
  app.get('/api/boosty/accounts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const accounts = await listBoostyAccountsInScope(userId);
      res.json({ ok: true, accounts });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка загрузки блогов Boosty.' });
    }
  });

  // Live public profile preview lookup
  app.post('/api/boosty/accounts/lookup', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const input = String(req.body?.slug || req.body?.input || '').trim();
      const result = await lookupBoostyProfile(input);
      if (!result.ok || !result.profile) {
        return res.status(400).json({ ok: false, error: result.error || 'Не удалось распознать блог Boosty.' });
      }
      res.json({ ok: true, profile: result.profile, warning: result.error || '' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка проверки блога Boosty.' });
    }
  });

  // Quick-connect Boosty blog (converter mode works immediately; optional webhook bridge for auto-posting)
  app.post('/api/boosty/accounts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const rawInput = String(req.body?.slug || req.body?.input || '').trim();
      const slug = parseBoostySlug(rawInput);
      if (!slug) {
        return res.status(400).json({ ok: false, error: 'Укажите ссылку boosty.to/ваш-блог или имя блога.' });
      }

      const webhookUrl = String(req.body?.webhookUrl || '').trim();
      if (webhookUrl && !isSafeExternalHttpUrl(webhookUrl)) {
        return res.status(400).json({ ok: false, error: 'URL Webhook / Boosty-моста должен быть внешним https:// или http:// адресом.' });
      }

      const publishMode = normalizeMode(req.body?.publishMode, webhookUrl);
      const webhookSecret = String(req.body?.webhookSecret || '').trim();
      const defaultTags = String(req.body?.defaultTags || '').trim().slice(0, 240);
      const defaultAccessLevel = normalizeAccess(req.body?.defaultAccessLevel);
      const defaultPriceRub = Number(req.body?.defaultPriceRub || 0) || 0;
      const defaultIncludeSource = Boolean(req.body?.defaultIncludeSource);
      const defaultDisableComments = Boolean(req.body?.defaultDisableComments);

      const lookup = await lookupBoostyProfile(slug);
      const prof = lookup.profile;

      const row = await createBoostyAccountRecord({
        userId,
        slug,
        displayName: String(req.body?.displayName || prof?.displayName || slug).trim(),
        description: prof?.description || '',
        avatarUrl: prof?.avatarUrl || '',
        coverUrl: prof?.coverUrl || '',
        followersCount: prof?.followersCount || 0,
        subscribersCount: prof?.subscribersCount || 0,
        postCount: prof?.postCount || 0,
        publishMode,
        webhookUrl,
        webhookSecret,
        defaultTags,
        defaultAccessLevel,
        defaultPriceRub,
        defaultIncludeSource,
        defaultDisableComments,
        lastCheckMessage: prof?.verifiedLive
          ? `Проверен онлайн · подписчиков: ${prof.followersCount}, постов: ${prof.postCount}`
          : publishMode === 'webhook'
          ? 'Подключён (Webhook-автопостинг)'
          : 'Подключён (быстрый режим + конвертер для Boosty)'
      });

      return res.status(201).json({
        ok: true,
        account: mapBoostyRowToPublic(row, userId, 0),
        warning: lookup.error || ''
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка подключения блога Boosty.' });
    }
  });

  // Update account settings or rotate webhook secret (owner only)
  app.put('/api/boosty/accounts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const account = await getBoostyAccountByIdInScope(userId, String(req.params.id));
      if (!account) return res.status(404).json({ ok: false, error: 'Блог Boosty не найден.' });
      if (normalizeUserId(account.user_id) !== userId) {
        return res.status(403).json({ ok: false, error: 'Изменять настройки блога может только владелец.' });
      }

      const webhookUrl = req.body?.webhookUrl !== undefined ? String(req.body.webhookUrl || '').trim() : account.webhook_url;
      if (webhookUrl && !isSafeExternalHttpUrl(webhookUrl)) {
        return res.status(400).json({ ok: false, error: 'Недопустимый URL Webhook / Boosty-моста.' });
      }

      const patch: Parameters<typeof updateBoostyAccountRecord>[1] = {
        webhookUrl,
        publishMode: normalizeMode(req.body?.publishMode ?? account.publish_mode, webhookUrl),
        lastCheckMessage: 'Настройки обновлены',
        lastCheckedAt: new Date().toISOString()
      };
      if (req.body?.displayName !== undefined) patch.displayName = String(req.body.displayName || '').trim();
      if (req.body?.defaultTags !== undefined) patch.defaultTags = String(req.body.defaultTags || '').trim();
      if (req.body?.defaultAccessLevel !== undefined) patch.defaultAccessLevel = normalizeAccess(req.body.defaultAccessLevel);
      if (req.body?.defaultPriceRub !== undefined) patch.defaultPriceRub = Number(req.body.defaultPriceRub || 0) || 0;
      if (typeof req.body?.defaultIncludeSource === 'boolean') patch.defaultIncludeSource = req.body.defaultIncludeSource;
      if (typeof req.body?.defaultDisableComments === 'boolean') patch.defaultDisableComments = req.body.defaultDisableComments;
      if (typeof req.body?.isSelected === 'boolean') patch.isSelected = req.body.isSelected;
      if (req.body?.clearWebhookSecret) patch.clearWebhookSecret = true;
      else if (String(req.body?.webhookSecret || '').trim()) patch.webhookSecret = String(req.body.webhookSecret).trim();

      const updated = await updateBoostyAccountRecord(account.id, patch);
      res.json({ ok: true, account: updated ? mapBoostyRowToPublic(updated, userId, 0) : null });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка обновления блога Boosty.' });
    }
  });

  // Verify live blog metadata via public Boosty API
  app.post('/api/boosty/accounts/:id/verify', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const account = await getBoostyAccountByIdInScope(userId, String(req.params.id));
    if (!account) return res.status(404).json({ ok: false, error: 'Блог Boosty не найден.' });

    const lookup = await lookupBoostyProfile(account.slug);
    const prof = lookup.profile;
    const nowIso = new Date().toISOString();

    if (prof?.verifiedLive) {
      await updateBoostyAccountRecord(account.id, {
        displayName: prof.displayName || account.display_name,
        description: prof.description || account.description,
        avatarUrl: prof.avatarUrl || account.avatar_url,
        coverUrl: prof.coverUrl || account.cover_url,
        followersCount: prof.followersCount,
        subscribersCount: prof.subscribersCount,
        postCount: prof.postCount,
        status: 'active',
        lastCheckMessage: `Онлайн · подписчиков: ${prof.followersCount}, постов: ${prof.postCount}`,
        lastCheckedAt: nowIso
      });
      return res.json({ ok: true, profile: prof });
    }

    await updateBoostyAccountRecord(account.id, {
      status: 'active',
      lastCheckMessage: lookup.error || 'Boosty временно не ответил — конвертер работает.',
      lastCheckedAt: nowIso
    });
    res.json({ ok: true, profile: prof, warning: lookup.error || 'Онлайн-проверка временно недоступна.' });
  });

  // Delete blog (owner only)
  app.delete('/api/boosty/accounts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const result = await deleteBoostyAccountRecord(String(req.params.id), userId);
    if (!result.ok) return res.status(result.status || 400).json({ ok: false, error: result.error });
    res.json({ ok: true });
  });

  // Live Boosty rule converter
  app.post('/api/boosty/convert', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const bodyText = String(req.body?.bodyText || req.body?.text || '').trim();
      const title = String(req.body?.title || '').trim();
      if (!title && !bodyText) {
        return res.status(400).json({ ok: false, error: 'Введите заголовок или текст для конвертации под Boosty.' });
      }
      const result = buildBoostyPost({
        title,
        bodyText: bodyText || title,
        teaserText: String(req.body?.teaserText || '').trim(),
        coverUrl: String(req.body?.coverUrl || '').trim(),
        imageUrls: Array.isArray(req.body?.imageUrls) ? req.body.imageUrls.map(String) : [],
        videoUrl: String(req.body?.videoUrl || '').trim(),
        linkUrl: String(req.body?.linkUrl || '').trim(),
        tags: req.body?.tags,
        accessLevel: normalizeAccess(req.body?.accessLevel),
        priceRub: Number(req.body?.priceRub || 0) || 0,
        disableComments: Boolean(req.body?.disableComments),
        sourceAttribution: req.body?.includeSource && req.body?.linkUrl ? 'Источник' : ''
      });
      res.json({ ok: true, result });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка конвертации под правила Boosty.' });
    }
  });

  // Local history of published / prepared Boosty posts
  app.get('/api/boosty/posts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const accountId = String(req.query.accountId || '').trim();
    if (!accountId) return res.status(400).json({ ok: false, error: 'Укажите accountId.' });
    const account = await getBoostyAccountByIdInScope(userId, accountId);
    if (!account) return res.status(404).json({ ok: false, error: 'Блог Boosty не найден.' });

    const posts = await listBoostyPostsForAccount(account.id, Number(req.query.limit || 50));
    res.json({
      ok: true,
      posts: posts.map((p) => {
        let images: string[] = [];
        try {
          const parsed = JSON.parse(p.images_json || '[]');
          if (Array.isArray(parsed)) images = parsed;
        } catch {}
        return {
          id: p.id,
          accountId: p.account_id,
          slug: p.slug,
          remotePostId: p.remote_post_id,
          url: p.url,
          title: p.title,
          bodyText: p.body_text,
          teaserText: p.teaser_text,
          coverUrl: p.cover_url,
          images,
          tags: p.tags,
          accessLevel: p.access_level,
          priceRub: p.price_rub,
          sourceType: p.source_type,
          publishMode: p.publish_mode,
          status: p.status,
          publishedAt: p.published_at
        };
      })
    });
  });

  // Fetch recent public posts from Boosty (for crossposting/reusing existing posts)
  app.get('/api/boosty/accounts/:id/remote-posts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const account = await getBoostyAccountByIdInScope(userId, String(req.params.id));
    if (!account) return res.status(404).json({ ok: false, error: 'Блог Boosty не найден.' });
    const remote = await fetchBoostyRemotePosts(account.slug, Number(req.query.limit || 15));
    if (!remote.ok) {
      return res.status(400).json({ ok: false, error: remote.error || 'Не удалось получить посты из Boosty.' });
    }
    res.json({ ok: true, posts: remote.posts });
  });

  // Publish via webhook bridge OR save compliant prepared post for 1-click paste into Boosty
  app.post('/api/boosty/publish', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const rawIds = Array.isArray(req.body?.accountIds)
        ? req.body.accountIds.map(String).filter(Boolean)
        : req.body?.accountId
        ? [String(req.body.accountId)]
        : [];
      if (!rawIds.length) {
        return res.status(400).json({ ok: false, error: 'Выберите хотя бы один блог Boosty.' });
      }

      const rawTitle = String(req.body?.title || '').trim();
      const rawBody = String(req.body?.bodyText || req.body?.text || '').trim();
      if (!rawTitle && !rawBody) {
        return res.status(400).json({ ok: false, error: 'Введите заголовок или текст публикации.' });
      }

      const skipDedup = Boolean(req.body?.skipDedup);
      const sourceType = req.body?.sourceType === 'test' ? 'test' : 'editor';
      const coverUrl = String(req.body?.coverUrl || '').trim();
      const imageUrls = Array.isArray(req.body?.imageUrls) ? req.body.imageUrls.map(String) : [];
      const videoUrl = String(req.body?.videoUrl || '').trim();
      const linkUrl = String(req.body?.linkUrl || '').trim();
      const teaserText = String(req.body?.teaserText || '').trim();

      const results: any[] = [];
      for (const accId of rawIds) {
        const account = await getBoostyAccountByIdInScope(userId, accId);
        if (!account) {
          results.push({ accountId: accId, ok: false, error: 'Блог не найден или нет доступа.' });
          continue;
        }

        const effectiveTags = req.body?.tags !== undefined ? String(req.body.tags) : account.default_tags;
        const effectiveAccess: BoostyAccessLevel =
          req.body?.accessLevel !== undefined
            ? normalizeAccess(req.body.accessLevel)
            : account.default_access_level || 'public';
        const effectivePrice =
          effectiveAccess === 'paid'
            ? Number(req.body?.priceRub ?? account.default_price_rub ?? 0) || 0
            : 0;
        const includeSource =
          typeof req.body?.includeSource === 'boolean'
            ? req.body.includeSource
            : Number(account.default_include_source) === 1;
        const disableComments =
          typeof req.body?.disableComments === 'boolean'
            ? req.body.disableComments
            : Number(account.default_disable_comments) === 1;

        const built = buildBoostyPost({
          title: rawTitle || rawBody.replace(/<[^>]+>/g, ' ').slice(0, 120).trim() || 'Публикация',
          bodyText: rawBody || rawTitle,
          teaserText,
          coverUrl: isSafeExternalHttpUrl(coverUrl) ? coverUrl : '',
          imageUrls,
          videoUrl: isSafeExternalHttpUrl(videoUrl) ? videoUrl : '',
          linkUrl: isSafeExternalHttpUrl(linkUrl) ? linkUrl : '',
          tags: effectiveTags,
          accessLevel: effectiveAccess,
          priceRub: effectivePrice,
          disableComments,
          sourceAttribution: includeSource && linkUrl ? 'Источник' : ''
        });

        const dedupHash = computeBoostyDedupHash(account.id, built.title, built.plainText);
        if (!skipDedup) {
          const dup = await findDuplicateBoostyPost(account.id, dedupHash);
          if (dup) {
            results.push({
              accountId: account.id,
              accountName: account.display_name || account.slug,
              postId: dup.id,
              url: dup.url || buildBoostyNewPostUrl(account.slug),
              status: dup.status,
              duplicate: true,
              copyBundle: built.copyBundle,
              warnings: built.warnings,
              ok: true
            });
            continue;
          }
        }

        if (account.publish_mode === 'webhook' && account.webhook_url) {
          const secret = decryptBoostySecret(account);
          const posted = await publishViaBoostyWebhook({
            webhookUrl: account.webhook_url,
            webhookSecret: secret,
            payload: {
              ...built.payload,
              blogSlug: account.slug,
              copyBundle: built.copyBundle
            }
          });
          if (!posted.ok) {
            results.push({
              accountId: account.id,
              accountName: account.display_name || account.slug,
              ok: false,
              error: posted.error || 'Не удалось опубликовать через Boosty Webhook.'
            });
            continue;
          }
          const finalUrl =
            posted.url ||
            (posted.postId ? buildBoostyPostUrl(account.slug, posted.postId) : buildBoostyProfileUrl(account.slug));
          const saved = await saveBoostyPostRecord({
            accountId: account.id,
            userId,
            slug: account.slug,
            remotePostId: posted.postId || '',
            url: finalUrl,
            title: built.title,
            bodyText: built.bodyText,
            teaserText: built.teaserText,
            coverUrl: built.images[0] || '',
            images: built.images,
            tags: built.tags.join(', '),
            accessLevel: effectiveAccess,
            priceRub: effectivePrice,
            sourceType,
            publishMode: 'webhook',
            status: 'published',
            dedupHash
          });
          await updateBoostyAccountRecord(account.id, {
            status: 'active',
            lastCheckMessage: `Опубликовано (Webhook): ${built.title.slice(0, 48)}`,
            lastCheckedAt: new Date().toISOString()
          });
          results.push({
            accountId: account.id,
            accountName: account.display_name || account.slug,
            postId: saved.id,
            remotePostId: saved.remote_post_id,
            url: saved.url,
            status: 'published',
            duplicate: false,
            warnings: built.warnings,
            copyBundle: built.copyBundle,
            ok: true
          });
        } else {
          const newPostUrl = buildBoostyNewPostUrl(account.slug);
          const saved = await saveBoostyPostRecord({
            accountId: account.id,
            userId,
            slug: account.slug,
            url: newPostUrl,
            title: built.title,
            bodyText: built.bodyText,
            teaserText: built.teaserText,
            coverUrl: built.images[0] || '',
            images: built.images,
            tags: built.tags.join(', '),
            accessLevel: effectiveAccess,
            priceRub: effectivePrice,
            sourceType,
            publishMode: 'converter',
            status: 'prepared',
            dedupHash
          });
          await updateBoostyAccountRecord(account.id, {
            status: 'active',
            lastCheckMessage: `Подготовлено для Boosty: ${built.title.slice(0, 48)}`,
            lastCheckedAt: new Date().toISOString()
          });
          results.push({
            accountId: account.id,
            accountName: account.display_name || account.slug,
            postId: saved.id,
            url: newPostUrl,
            status: 'prepared',
            duplicate: false,
            warnings: built.warnings,
            copyBundle: built.copyBundle,
            ok: true
          });
        }
      }

      const anyOk = results.some((r) => r.ok);
      res.status(anyOk ? 200 : 400).json({ ok: anyOk, results });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка публикации в Boosty.' });
    }
  });

  // Soft-delete post from local history (author or blog owner only)
  app.delete('/api/boosty/posts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const post = await getBoostyPostByIdInScope(userId, String(req.params.id));
    if (!post) return res.status(404).json({ ok: false, error: 'Запись не найдена.' });
    const account = await getBoostyAccountByIdInScope(userId, post.account_id);
    if (
      normalizeUserId(post.user_id) !== userId &&
      (!account || normalizeUserId(account.user_id) !== userId)
    ) {
      return res.status(403).json({ ok: false, error: 'Удалять запись из истории может только автор или владелец блога.' });
    }
    await deleteBoostyPostSoft(post.id);
    res.json({ ok: true });
  });
}
