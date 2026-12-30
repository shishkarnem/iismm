import type { Express, Request, Response } from 'express';
import { normalizeUserId } from '../db/postgres';
import {
  buildBastyonProfileUrl,
  fetchBastyonRemotePosts,
  isSafeExternalHttpUrl,
  lookupBastyonProfile,
  parseBastyonHandle,
  publishViaBastyonWebhook
} from './bastyonRpc';
import { buildBastyonPost } from './bastyonContentBuilder';
import {
  computeBastyonDedupHash,
  createBastyonAccountRecord,
  decryptBastyonSecret,
  deleteBastyonAccountRecord,
  deleteBastyonPostSoft,
  findDuplicateBastyonPost,
  getBastyonAccountByIdInScope,
  getBastyonPostByIdInScope,
  listBastyonAccountsInScope,
  listBastyonPostsForAccount,
  mapBastyonRowToPublic,
  saveBastyonPostRecord,
  updateBastyonAccountRecord,
  type BastyonPublishMode
} from './bastyonDb';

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

function normalizeLang(raw: unknown): 'ru' | 'en' {
  return raw === 'en' ? 'en' : 'ru';
}

function normalizeMode(raw: unknown, webhookUrl: string): BastyonPublishMode {
  return raw === 'webhook' && webhookUrl ? 'webhook' : 'converter';
}

export function registerBastyonRoutes(app: Express): void {
  // List Bastyon accounts in user/team scope (webhook secrets are NEVER exposed)
  app.get('/api/bastyon/accounts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const accounts = await listBastyonAccountsInScope(userId);
      res.json({ ok: true, accounts });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка загрузки каналов Bastyon.' });
    }
  });

  // Live preview lookup for quick-connect UX (username / link / P... address)
  app.post('/api/bastyon/accounts/lookup', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const input = String(req.body?.handle || req.body?.input || '').trim();
      const customRpcUrl = String(req.body?.rpcUrl || '').trim();
      if (customRpcUrl && !isSafeExternalHttpUrl(customRpcUrl)) {
        return res.status(400).json({ ok: false, error: 'Недопустимый URL RPC-ноды (разрешены только внешние http/https).' });
      }
      const result = await lookupBastyonProfile(input, customRpcUrl || undefined);
      if (!result.ok || !result.profile) {
        return res.status(400).json({ ok: false, error: result.error || 'Не удалось распознать канал Bastyon.' });
      }
      res.json({ ok: true, profile: result.profile, warning: result.error || '' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка проверки профиля Bastyon.' });
    }
  });

  // Quick-connect a Bastyon channel (converter mode works immediately; optional webhook bridge for auto-posting)
  app.post('/api/bastyon/accounts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const rawInput = String(req.body?.handle || req.body?.address || req.body?.input || '').trim();
      const parsed = parseBastyonHandle(rawInput);
      if (!parsed.handle && !parsed.address) {
        return res.status(400).json({ ok: false, error: 'Укажите имя канала, ссылку bastyon.com/... или адрес P...' });
      }

      const rpcUrl = String(req.body?.rpcUrl || '').trim();
      if (rpcUrl && !isSafeExternalHttpUrl(rpcUrl)) {
        return res.status(400).json({ ok: false, error: 'URL ноды Bastyon должен быть внешним https:// или http:// адресом.' });
      }

      const webhookUrl = String(req.body?.webhookUrl || '').trim();
      if (webhookUrl && !isSafeExternalHttpUrl(webhookUrl)) {
        return res.status(400).json({ ok: false, error: 'URL Webhook / Bastyon-прокси должен быть внешним https:// или http:// адресом.' });
      }

      const publishMode = normalizeMode(req.body?.publishMode, webhookUrl);
      const webhookSecret = String(req.body?.webhookSecret || '').trim();
      const defaultTags = String(req.body?.defaultTags || '').trim().slice(0, 200);
      const defaultLang = normalizeLang(req.body?.defaultLang);
      const defaultIncludeSource = Boolean(req.body?.defaultIncludeSource);

      const lookup = await lookupBastyonProfile(rawInput, rpcUrl || undefined);
      const prof = lookup.profile;

      const row = await createBastyonAccountRecord({
        userId,
        handle: prof?.handle || parsed.handle || parsed.address.slice(0, 12),
        address: prof?.address || parsed.address,
        displayName: String(req.body?.displayName || prof?.displayName || parsed.handle || parsed.address).trim(),
        about: prof?.about || '',
        avatarUrl: prof?.avatarUrl || '',
        subscribersCount: prof?.subscribersCount || 0,
        reputation: prof?.reputation || 0,
        postCount: prof?.postCount || 0,
        publishMode,
        rpcUrl,
        webhookUrl,
        webhookSecret,
        defaultTags,
        defaultLang,
        defaultIncludeSource,
        lastCheckMessage: prof?.verifiedLive
          ? `Проверен онлайн · репутация: ${prof.reputation}, подписчиков: ${prof.subscribersCount}`
          : publishMode === 'webhook'
          ? 'Подключён (Webhook-автопостинг)'
          : 'Подключён (быстрый режим + конвертер под правила Bastyon)'
      });

      return res.status(201).json({
        ok: true,
        account: mapBastyonRowToPublic(row, userId, 0),
        warning: lookup.error || ''
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка подключения канала Bastyon.' });
    }
  });

  // Update account settings or rotate webhook secret (owner only)
  app.put('/api/bastyon/accounts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const account = await getBastyonAccountByIdInScope(userId, String(req.params.id));
      if (!account) return res.status(404).json({ ok: false, error: 'Канал Bastyon не найден.' });
      if (normalizeUserId(account.user_id) !== userId) {
        return res.status(403).json({ ok: false, error: 'Изменять настройки канала может только владелец.' });
      }

      const rpcUrl = req.body?.rpcUrl !== undefined ? String(req.body.rpcUrl || '').trim() : account.rpc_url;
      if (rpcUrl && !isSafeExternalHttpUrl(rpcUrl)) {
        return res.status(400).json({ ok: false, error: 'Недопустимый URL RPC-ноды.' });
      }

      const webhookUrl = req.body?.webhookUrl !== undefined ? String(req.body.webhookUrl || '').trim() : account.webhook_url;
      if (webhookUrl && !isSafeExternalHttpUrl(webhookUrl)) {
        return res.status(400).json({ ok: false, error: 'Недопустимый URL Webhook / Bastyon-прокси.' });
      }

      const patch: Parameters<typeof updateBastyonAccountRecord>[1] = {
        rpcUrl,
        webhookUrl,
        publishMode: normalizeMode(req.body?.publishMode ?? account.publish_mode, webhookUrl),
        lastCheckMessage: 'Настройки обновлены',
        lastCheckedAt: new Date().toISOString()
      };
      if (req.body?.displayName !== undefined) patch.displayName = String(req.body.displayName || '').trim();
      if (req.body?.defaultTags !== undefined) patch.defaultTags = String(req.body.defaultTags || '').trim();
      if (req.body?.defaultLang !== undefined) patch.defaultLang = normalizeLang(req.body.defaultLang);
      if (typeof req.body?.defaultIncludeSource === 'boolean') patch.defaultIncludeSource = req.body.defaultIncludeSource;
      if (typeof req.body?.isSelected === 'boolean') patch.isSelected = req.body.isSelected;
      if (req.body?.clearWebhookSecret) patch.clearWebhookSecret = true;
      else if (String(req.body?.webhookSecret || '').trim()) patch.webhookSecret = String(req.body.webhookSecret).trim();

      const updated = await updateBastyonAccountRecord(account.id, patch);
      res.json({ ok: true, account: updated ? mapBastyonRowToPublic(updated, userId, 0) : null });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка обновления канала Bastyon.' });
    }
  });

  // Verify live profile metadata via Pocketnet RPC
  app.post('/api/bastyon/accounts/:id/verify', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const account = await getBastyonAccountByIdInScope(userId, String(req.params.id));
    if (!account) return res.status(404).json({ ok: false, error: 'Канал Bastyon не найден.' });

    const lookup = await lookupBastyonProfile(account.address || account.handle, account.rpc_url || undefined);
    const prof = lookup.profile;
    const nowIso = new Date().toISOString();

    if (prof?.verifiedLive) {
      await updateBastyonAccountRecord(account.id, {
        address: prof.address || account.address,
        handle: prof.handle || account.handle,
        displayName: prof.displayName || account.display_name,
        about: prof.about || account.about,
        avatarUrl: prof.avatarUrl || account.avatar_url,
        subscribersCount: prof.subscribersCount,
        reputation: prof.reputation,
        postCount: prof.postCount,
        status: 'active',
        lastCheckMessage: `Онлайн · репутация: ${prof.reputation}, подписчиков: ${prof.subscribersCount}, постов: ${prof.postCount}`,
        lastCheckedAt: nowIso
      });
      return res.json({ ok: true, profile: prof });
    }

    await updateBastyonAccountRecord(account.id, {
      status: 'active',
      lastCheckMessage: lookup.error || 'Нода временно не ответила — конвертер Bastyon работает.',
      lastCheckedAt: nowIso
    });
    res.json({ ok: true, profile: prof, warning: lookup.error || 'Онлайн-проверка временно недоступна.' });
  });

  // Delete account (owner only)
  app.delete('/api/bastyon/accounts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const result = await deleteBastyonAccountRecord(String(req.params.id), userId);
    if (!result.ok) return res.status(result.status || 400).json({ ok: false, error: result.error });
    res.json({ ok: true });
  });

  // Live Bastyon rule converter (used by editor, crossposting, rewrite preview)
  app.post('/api/bastyon/convert', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const bodyText = String(req.body?.bodyText || req.body?.text || '').trim();
      const title = String(req.body?.caption || req.body?.title || '').trim();
      if (!title && !bodyText) {
        return res.status(400).json({ ok: false, error: 'Введите заголовок или текст для конвертации под Bastyon.' });
      }
      const result = buildBastyonPost({
        title,
        bodyText: bodyText || title,
        coverUrl: String(req.body?.coverUrl || '').trim(),
        imageUrls: Array.isArray(req.body?.imageUrls) ? req.body.imageUrls.map(String) : [],
        videoUrl: String(req.body?.videoUrl || '').trim(),
        linkUrl: String(req.body?.linkUrl || '').trim(),
        tags: req.body?.tags,
        lang: normalizeLang(req.body?.lang),
        sourceAttribution: req.body?.includeSource && req.body?.linkUrl ? 'Источник' : ''
      });
      res.json({ ok: true, result });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка конвертации под правила Bastyon.' });
    }
  });

  // Local history of published / prepared posts
  app.get('/api/bastyon/posts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const accountId = String(req.query.accountId || '').trim();
    if (!accountId) return res.status(400).json({ ok: false, error: 'Укажите accountId.' });
    const account = await getBastyonAccountByIdInScope(userId, accountId);
    if (!account) return res.status(404).json({ ok: false, error: 'Канал Bastyon не найден.' });

    const posts = await listBastyonPostsForAccount(account.id, Number(req.query.limit || 50));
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
          handle: p.handle,
          txid: p.txid,
          url: p.url,
          caption: p.caption,
          messageMarkdown: p.message_markdown,
          coverUrl: p.cover_url,
          images,
          tags: p.tags,
          lang: p.lang,
          sourceType: p.source_type,
          publishMode: p.publish_mode,
          status: p.status,
          publishedAt: p.published_at
        };
      })
    });
  });

  // Fetch live recent posts from Pocketnet node RPC
  app.get('/api/bastyon/accounts/:id/remote-posts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const account = await getBastyonAccountByIdInScope(userId, String(req.params.id));
    if (!account) return res.status(404).json({ ok: false, error: 'Канал Bastyon не найден.' });
    const remote = await fetchBastyonRemotePosts(account.address, account.rpc_url || undefined, Number(req.query.limit || 15));
    if (!remote.ok) {
      return res.status(400).json({ ok: false, error: remote.error || 'Не удалось получить посты из Bastyon.' });
    }
    res.json({ ok: true, posts: remote.posts });
  });

  // Publish via webhook bridge OR save compliant prepared post for 1-click publish in Bastyon
  app.post('/api/bastyon/publish', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const rawIds = Array.isArray(req.body?.accountIds)
        ? req.body.accountIds.map(String).filter(Boolean)
        : req.body?.accountId
        ? [String(req.body.accountId)]
        : [];
      if (!rawIds.length) {
        return res.status(400).json({ ok: false, error: 'Выберите хотя бы один канал Bastyon.' });
      }

      const rawCaption = String(req.body?.caption || req.body?.title || '').trim();
      const rawBody = String(req.body?.bodyText || req.body?.text || '').trim();
      if (!rawCaption && !rawBody) {
        return res.status(400).json({ ok: false, error: 'Введите заголовок или текст публикации.' });
      }

      const skipDedup = Boolean(req.body?.skipDedup);
      const sourceType = req.body?.sourceType === 'test' ? 'test' : 'editor';
      const coverUrl = String(req.body?.coverUrl || '').trim();
      const imageUrls = Array.isArray(req.body?.imageUrls) ? req.body.imageUrls.map(String) : [];
      const videoUrl = String(req.body?.videoUrl || '').trim();
      const linkUrl = String(req.body?.linkUrl || '').trim();

      const results: any[] = [];
      for (const accId of rawIds) {
        const account = await getBastyonAccountByIdInScope(userId, accId);
        if (!account) {
          results.push({ accountId: accId, ok: false, error: 'Канал не найден или нет доступа.' });
          continue;
        }

        const effectiveTags = req.body?.tags !== undefined ? String(req.body.tags) : account.default_tags;
        const effectiveLang: 'ru' | 'en' = req.body?.lang ? normalizeLang(req.body.lang) : account.default_lang || 'ru';
        const includeSource =
          typeof req.body?.includeSource === 'boolean'
            ? req.body.includeSource
            : Number(account.default_include_source) === 1;

        const built = buildBastyonPost({
          title: rawCaption || rawBody.replace(/<[^>]+>/g, ' ').slice(0, 100).trim() || 'Публикация',
          bodyText: rawBody || rawCaption,
          coverUrl: isSafeExternalHttpUrl(coverUrl) ? coverUrl : '',
          imageUrls,
          videoUrl: isSafeExternalHttpUrl(videoUrl) ? videoUrl : '',
          linkUrl: isSafeExternalHttpUrl(linkUrl) ? linkUrl : '',
          tags: effectiveTags,
          lang: effectiveLang,
          sourceAttribution: includeSource && linkUrl ? 'Источник' : ''
        });

        const dedupHash = computeBastyonDedupHash(account.id, built.caption, built.plainText);
        if (!skipDedup) {
          const dup = await findDuplicateBastyonPost(account.id, dedupHash);
          if (dup) {
            results.push({
              accountId: account.id,
              accountName: account.handle || account.display_name,
              postId: dup.id,
              url: dup.url || buildBastyonProfileUrl(account.handle, account.address),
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
          const secret = decryptBastyonSecret(account);
          const posted = await publishViaBastyonWebhook({
            webhookUrl: account.webhook_url,
            webhookSecret: secret,
            payload: {
              ...built.sharePayload,
              accountHandle: account.handle,
              accountAddress: account.address,
              copyBundle: built.copyBundle
            }
          });
          if (!posted.ok) {
            results.push({
              accountId: account.id,
              accountName: account.handle || account.display_name,
              ok: false,
              error: posted.error || 'Не удалось опубликовать через Bastyon Webhook.'
            });
            continue;
          }
          const finalUrl = posted.url || buildBastyonProfileUrl(account.handle, account.address);
          const saved = await saveBastyonPostRecord({
            accountId: account.id,
            userId,
            handle: account.handle || account.display_name,
            txid: posted.txid || '',
            url: finalUrl,
            caption: built.caption,
            messageMarkdown: built.message,
            coverUrl: built.images[0] || '',
            images: built.images,
            tags: built.tags.join(', '),
            lang: effectiveLang,
            sourceType,
            publishMode: 'webhook',
            status: 'published',
            dedupHash
          });
          await updateBastyonAccountRecord(account.id, {
            status: 'active',
            lastCheckMessage: `Опубликовано (Webhook): ${built.caption.slice(0, 48)}`,
            lastCheckedAt: new Date().toISOString()
          });
          results.push({
            accountId: account.id,
            accountName: account.handle || account.display_name,
            postId: saved.id,
            txid: saved.txid,
            url: saved.url,
            status: 'published',
            duplicate: false,
            warnings: built.warnings,
            copyBundle: built.copyBundle,
            ok: true
          });
        } else {
          const profileUrl = buildBastyonProfileUrl(account.handle, account.address);
          const saved = await saveBastyonPostRecord({
            accountId: account.id,
            userId,
            handle: account.handle || account.display_name,
            url: profileUrl,
            caption: built.caption,
            messageMarkdown: built.message,
            coverUrl: built.images[0] || '',
            images: built.images,
            tags: built.tags.join(', '),
            lang: effectiveLang,
            sourceType,
            publishMode: 'converter',
            status: 'prepared',
            dedupHash
          });
          await updateBastyonAccountRecord(account.id, {
            status: 'active',
            lastCheckMessage: `Подготовлено для Bastyon: ${built.caption.slice(0, 48)}`,
            lastCheckedAt: new Date().toISOString()
          });
          results.push({
            accountId: account.id,
            accountName: account.handle || account.display_name,
            postId: saved.id,
            url: profileUrl,
            status: 'prepared',
            duplicate: false,
            warnings: built.warnings,
            copyBundle: built.copyBundle,
            formattedMarkdown: built.message,
            caption: built.caption,
            tags: built.tags,
            images: built.images,
            ok: true
          });
        }
      }

      const anyOk = results.some((r) => r.ok);
      res.status(anyOk ? 200 : 400).json({ ok: anyOk, results });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка публикации в Bastyon.' });
    }
  });

  // Soft-delete post from local history (owner of post or owner of account)
  app.delete('/api/bastyon/posts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const post = await getBastyonPostByIdInScope(userId, String(req.params.id));
    if (!post) return res.status(404).json({ ok: false, error: 'Запись не найдена.' });
    const account = await getBastyonAccountByIdInScope(userId, post.account_id);
    if (
      normalizeUserId(post.user_id) !== userId &&
      (!account || normalizeUserId(account.user_id) !== userId)
    ) {
      return res.status(403).json({ ok: false, error: 'Удалять запись из истории может только автор или владелец канала.' });
    }
    await deleteBastyonPostSoft(post.id);
    res.json({ ok: true });
  });
}
