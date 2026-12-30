import type { Express, Request, Response } from 'express';
import { normalizeUserId } from '../db/postgres';
import {
  createTelegraphAccount,
  createTelegraphPage,
  editTelegraphAccountInfo,
  editTelegraphPage,
  getTelegraphAccountInfo,
  getTelegraphPageList,
  getTelegraphPageViews,
  revokeTelegraphAccessToken
} from './telegraphApi';
import { buildTelegraphContent } from './telegraphNodeBuilder';
import {
  buildTelegraphTokenHint,
  computeTelegraphDedupHash,
  createTelegraphAccountRecord,
  decryptTelegraphToken,
  deleteTelegraphAccountRecord,
  findDuplicateTelegraphPost,
  getTelegraphAccountByIdInScope,
  getTelegraphPostByIdInScope,
  isSafeTelegraphUrl,
  listTelegraphAccountsInScope,
  listTelegraphPostsForAccount,
  saveTelegraphPostRecord,
  updateTelegraphAccountRecord,
  updateTelegraphPostStats
} from './telegraphDb';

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

export function registerTelegraphRoutes(app: Express): void {
  // List Telegraph accounts in user/team scope
  app.get('/api/telegraph/accounts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const accounts = await listTelegraphAccountsInScope(userId);
      res.json({ ok: true, accounts });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка загрузки аккаунтов Telegraph.' });
    }
  });

  // Create new Telegraph account (1-click) OR connect existing by access_token
  app.post('/api/telegraph/accounts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const mode = req.body?.mode === 'token' ? 'token' : 'create';
      const shortName = String(req.body?.shortName || '').trim().slice(0, 32);
      const authorName = String(req.body?.authorName || '').trim().slice(0, 128);
      const authorUrl = String(req.body?.authorUrl || '').trim().slice(0, 512);

      if (authorUrl && !isSafeTelegraphUrl(authorUrl)) {
        return res.status(400).json({ ok: false, error: 'Ссылка автора должна начинаться с http:// или https://.' });
      }

      if (mode === 'token') {
        const accessToken = String(req.body?.accessToken || '').trim();
        if (!accessToken) {
          return res.status(400).json({ ok: false, error: 'Вставьте access_token от Telegra.ph.' });
        }
        const infoRes = await getTelegraphAccountInfo(accessToken);
        if (!infoRes.ok || !infoRes.result) {
          return res.status(400).json({ ok: false, error: infoRes.error || 'Не удалось проверить токен Telegraph.' });
        }
        const info = infoRes.result;
        const row = await createTelegraphAccountRecord({
          userId,
          shortName: info.short_name || shortName || 'Telegraph',
          authorName: info.author_name || authorName,
          authorUrl: info.author_url || authorUrl,
          accessToken,
          authUrl: info.auth_url || '',
          pageCount: Number(info.page_count || 0),
          checkMessage: `Токен подтверждён · статей: ${Number(info.page_count || 0)}`
        });
        return res.status(201).json({
          ok: true,
          account: {
            id: row.id,
            shortName: row.short_name,
            authorName: row.author_name,
            authorUrl: row.author_url,
            tokenHint: buildTelegraphTokenHint(row.access_token_encrypted),
            pageCount: row.page_count,
            isSelected: true,
            status: row.status,
            lastCheckMessage: row.last_check_message,
            lastCheckedAt: row.last_checked_at,
            ownerUserId: row.user_id,
            ownerName: 'Вы',
            isOwn: true,
            teamName: '',
            postsCount: 0,
            createdAt: row.created_at,
            updatedAt: row.updated_at
          }
        });
      }

      // 1-click createAccount
      if (!shortName) {
        return res.status(400).json({ ok: false, error: 'Укажите короткое имя канала (1–32 символа).' });
      }
      const created = await createTelegraphAccount({ shortName, authorName, authorUrl });
      if (!created.ok || !created.result?.access_token) {
        return res.status(400).json({ ok: false, error: created.error || 'Не удалось создать аккаунт в Telegraph.' });
      }
      const c = created.result;
      const row = await createTelegraphAccountRecord({
        userId,
        shortName: c.short_name || shortName,
        authorName: c.author_name || authorName,
        authorUrl: c.author_url || authorUrl,
        accessToken: c.access_token!,
        authUrl: c.auth_url || '',
        pageCount: 0,
        checkMessage: 'Создан автоматически в Telegra.ph'
      });

      return res.status(201).json({
        ok: true,
        account: {
          id: row.id,
          shortName: row.short_name,
          authorName: row.author_name,
          authorUrl: row.author_url,
          tokenHint: buildTelegraphTokenHint(row.access_token_encrypted),
          pageCount: 0,
          isSelected: true,
          status: row.status,
          lastCheckMessage: row.last_check_message,
          lastCheckedAt: row.last_checked_at,
          ownerUserId: row.user_id,
          ownerName: 'Вы',
          isOwn: true,
          teamName: '',
          postsCount: 0,
          createdAt: row.created_at,
          updatedAt: row.updated_at
        }
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка подключения аккаунта Telegraph.' });
    }
  });

  // Update account metadata (owner only)
  app.put('/api/telegraph/accounts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const account = await getTelegraphAccountByIdInScope(userId, String(req.params.id));
      if (!account) return res.status(404).json({ ok: false, error: 'Аккаунт Telegraph не найден.' });
      if (normalizeUserId(account.user_id) !== userId) {
        return res.status(403).json({ ok: false, error: 'Изменять настройки аккаунта может только владелец.' });
      }

      const shortName = req.body?.shortName !== undefined ? String(req.body.shortName).trim().slice(0, 32) : undefined;
      const authorName = req.body?.authorName !== undefined ? String(req.body.authorName).trim().slice(0, 128) : undefined;
      const authorUrl = req.body?.authorUrl !== undefined ? String(req.body.authorUrl).trim().slice(0, 512) : undefined;
      const isSelected = typeof req.body?.isSelected === 'boolean' ? req.body.isSelected : undefined;

      if (authorUrl && !isSafeTelegraphUrl(authorUrl)) {
        return res.status(400).json({ ok: false, error: 'Ссылка автора должна начинаться с http:// или https://.' });
      }

      if (shortName !== undefined || authorName !== undefined || authorUrl !== undefined) {
        const token = decryptTelegraphToken(account);
        if (token) {
          const remote = await editTelegraphAccountInfo({
            accessToken: token,
            shortName,
            authorName,
            authorUrl
          });
          if (!remote.ok) {
            return res.status(400).json({ ok: false, error: remote.error || 'Не удалось обновить профиль на Telegra.ph.' });
          }
        }
      }

      const updated = await updateTelegraphAccountRecord(account.id, {
        shortName,
        authorName,
        authorUrl,
        isSelected,
        status: 'active',
        lastCheckMessage: 'Настройки обновлены',
        lastCheckedAt: new Date().toISOString()
      });

      res.json({
        ok: true,
        account: updated
          ? {
              id: updated.id,
              shortName: updated.short_name,
              authorName: updated.author_name,
              authorUrl: updated.author_url,
              tokenHint: buildTelegraphTokenHint(updated.access_token_encrypted),
              pageCount: updated.page_count,
              isSelected: Number(updated.is_selected) !== 0,
              status: updated.status,
              lastCheckMessage: updated.last_check_message,
              lastCheckedAt: updated.last_checked_at
            }
          : null
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка обновления аккаунта.' });
    }
  });

  // Verify token & refresh live page count
  app.post('/api/telegraph/accounts/:id/verify', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const account = await getTelegraphAccountByIdInScope(userId, String(req.params.id));
    if (!account) return res.status(404).json({ ok: false, error: 'Аккаунт Telegraph не найден.' });

    const token = decryptTelegraphToken(account);
    if (!token) {
      await updateTelegraphAccountRecord(account.id, {
        status: 'error',
        lastCheckMessage: 'Не удалось расшифровать токен. Переподключите аккаунт.',
        lastCheckedAt: new Date().toISOString()
      });
      return res.status(400).json({ ok: false, error: 'Токен повреждён или утерян. Переподключите аккаунт.' });
    }

    const infoRes = await getTelegraphAccountInfo(token);
    const nowIso = new Date().toISOString();
    if (!infoRes.ok || !infoRes.result) {
      await updateTelegraphAccountRecord(account.id, {
        status: 'error',
        lastCheckMessage: infoRes.error || 'Ошибка проверки токена',
        lastCheckedAt: nowIso
      });
      return res.status(400).json({ ok: false, error: infoRes.error || 'Токен недействителен.' });
    }

    const info = infoRes.result;
    const pageCount = Number(info.page_count || 0);
    await updateTelegraphAccountRecord(account.id, {
      shortName: info.short_name || account.short_name,
      authorName: info.author_name ?? account.author_name,
      authorUrl: info.author_url ?? account.author_url,
      pageCount,
      status: 'active',
      lastCheckMessage: `Активен · статей на Telegra.ph: ${pageCount}`,
      lastCheckedAt: nowIso
    });
    res.json({ ok: true, pageCount, shortName: info.short_name, authorName: info.author_name });
  });

  // Rotate access_token (owner only)
  app.post('/api/telegraph/accounts/:id/revoke', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const account = await getTelegraphAccountByIdInScope(userId, String(req.params.id));
    if (!account) return res.status(404).json({ ok: false, error: 'Аккаунт Telegraph не найден.' });
    if (normalizeUserId(account.user_id) !== userId) {
      return res.status(403).json({ ok: false, error: 'Перевыпускать токен может только владелец.' });
    }

    const oldToken = decryptTelegraphToken(account);
    if (!oldToken) return res.status(400).json({ ok: false, error: 'Нет сохранённого токена для обновления.' });

    const rotated = await revokeTelegraphAccessToken(oldToken);
    if (!rotated.ok || !rotated.result?.access_token) {
      return res.status(400).json({ ok: false, error: rotated.error || 'Не удалось обновить токен.' });
    }

    const updated = await updateTelegraphAccountRecord(account.id, {
      accessToken: rotated.result.access_token,
      authUrl: rotated.result.auth_url || '',
      status: 'active',
      lastCheckMessage: 'Токен успешно перевыпущен',
      lastCheckedAt: new Date().toISOString()
    });
    res.json({
      ok: true,
      tokenHint: updated ? buildTelegraphTokenHint(updated.access_token_encrypted) : '••••'
    });
  });

  // Fetch owner login URL (auth_url) to open Telegra.ph in browser as this account (owner only)
  app.post('/api/telegraph/accounts/:id/auth-link', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const account = await getTelegraphAccountByIdInScope(userId, String(req.params.id));
    if (!account) return res.status(404).json({ ok: false, error: 'Аккаунт Telegraph не найден.' });
    if (normalizeUserId(account.user_id) !== userId) {
      return res.status(403).json({ ok: false, error: 'Открывать вход в Telegra.ph может только владелец аккаунта.' });
    }
    const token = decryptTelegraphToken(account);
    if (!token) return res.status(400).json({ ok: false, error: 'Токен не найден.' });
    const infoRes = await getTelegraphAccountInfo(token);
    if (!infoRes.ok || !infoRes.result?.auth_url) {
      return res.status(400).json({ ok: false, error: infoRes.error || 'Не удалось получить ссылку входа.' });
    }
    res.json({ ok: true, authUrl: infoRes.result.auth_url });
  });

  // Delete account record (owner only)
  app.delete('/api/telegraph/accounts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const result = await deleteTelegraphAccountRecord(String(req.params.id), userId);
    if (!result.ok) return res.status(result.status || 400).json({ ok: false, error: result.error });
    res.json({ ok: true });
  });

  // List published posts (local DB history + optional remote sync)
  app.get('/api/telegraph/posts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const accountId = String(req.query.accountId || '').trim();
    if (!accountId) return res.status(400).json({ ok: false, error: 'Укажите accountId.' });
    const account = await getTelegraphAccountByIdInScope(userId, accountId);
    if (!account) return res.status(404).json({ ok: false, error: 'Аккаунт Telegraph не найден.' });

    const posts = await listTelegraphPostsForAccount(account.id, Number(req.query.limit || 50));
    res.json({
      ok: true,
      posts: posts.map((p) => ({
        id: p.id,
        accountId: p.account_id,
        path: p.path,
        url: p.url,
        title: p.title,
        plainText: p.plain_text,
        coverUrl: p.cover_url,
        views: p.views,
        sourceType: p.source_type,
        publishedAt: p.published_at
      }))
    });
  });

  app.get('/api/telegraph/accounts/:id/remote-pages', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const account = await getTelegraphAccountByIdInScope(userId, String(req.params.id));
    if (!account) return res.status(404).json({ ok: false, error: 'Аккаунт Telegraph не найден.' });
    const token = decryptTelegraphToken(account);
    if (!token) return res.status(400).json({ ok: false, error: 'Токен не найден.' });
    const listRes = await getTelegraphPageList({ accessToken: token, limit: 30 });
    if (!listRes.ok || !listRes.result) {
      return res.status(400).json({ ok: false, error: listRes.error || 'Не удалось получить список статей.' });
    }
    res.json({ ok: true, totalCount: listRes.result.total_count, pages: listRes.result.pages });
  });

  // Publish new article to one or multiple Telegraph accounts
  app.post('/api/telegraph/publish', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const rawIds = Array.isArray(req.body?.accountIds)
        ? req.body.accountIds.map(String).filter(Boolean)
        : req.body?.accountId
        ? [String(req.body.accountId)]
        : [];
      if (!rawIds.length) {
        return res.status(400).json({ ok: false, error: 'Выберите хотя бы один аккаунт Telegraph.' });
      }

      const rawTitle = String(req.body?.title || '').trim();
      const rawBody = String(req.body?.bodyText || req.body?.text || '').trim();
      if (!rawTitle && !rawBody) {
        return res.status(400).json({ ok: false, error: 'Введите заголовок или текст статьи.' });
      }

      const built = buildTelegraphContent({
        title: rawTitle || rawBody.replace(/<[^>]+>/g, ' ').slice(0, 90).trim() || 'Публикация',
        bodyText: rawBody || rawTitle,
        coverUrl: String(req.body?.coverUrl || '').trim(),
        videoUrl: String(req.body?.videoUrl || '').trim(),
        linkUrl: String(req.body?.linkUrl || '').trim(),
        sourceAttribution: String(req.body?.sourceAttribution || '').trim()
      });

      const finalTitle = (rawTitle || built.plainText.slice(0, 90) || 'Публикация').trim().slice(0, 256);
      const skipDedup = Boolean(req.body?.skipDedup);
      const sourceType = req.body?.sourceType === 'test' ? 'test' : 'editor';

      const results: any[] = [];
      for (const accId of rawIds) {
        const account = await getTelegraphAccountByIdInScope(userId, accId);
        if (!account) {
          results.push({ accountId: accId, ok: false, error: 'Аккаунт не найден или нет доступа.' });
          continue;
        }
        const dedupHash = computeTelegraphDedupHash(account.id, finalTitle, built.plainText);
        if (!skipDedup) {
          const dup = await findDuplicateTelegraphPost(account.id, dedupHash);
          if (dup) {
            results.push({
              accountId: account.id,
              accountName: account.short_name,
              postId: dup.id,
              path: dup.path,
              url: dup.url,
              duplicate: true,
              ok: true
            });
            continue;
          }
        }

        const token = decryptTelegraphToken(account);
        if (!token) {
          results.push({ accountId: account.id, accountName: account.short_name, ok: false, error: 'Токен не найден.' });
          continue;
        }

        const authorName = String(req.body?.authorName || account.author_name || account.short_name).trim().slice(0, 128);
        const authorUrl = String(req.body?.authorUrl || account.author_url || '').trim().slice(0, 512);

        const created = await createTelegraphPage({
          accessToken: token,
          title: finalTitle,
          content: built.nodes,
          authorName,
          authorUrl: isSafeTelegraphUrl(authorUrl) ? authorUrl : undefined
        });

        if (!created.ok || !created.result?.url) {
          results.push({
            accountId: account.id,
            accountName: account.short_name,
            ok: false,
            error: created.error || 'Не удалось опубликовать статью.'
          });
          continue;
        }

        const saved = await saveTelegraphPostRecord({
          accountId: account.id,
          userId,
          path: created.result.path,
          url: created.result.url,
          title: finalTitle,
          plainText: built.plainText,
          coverUrl: String(req.body?.coverUrl || '').trim(),
          views: created.result.views || 0,
          sourceType,
          dedupHash
        });

        await updateTelegraphAccountRecord(account.id, {
          pageCount: (account.page_count || 0) + 1,
          status: 'active',
          lastCheckMessage: `Опубликовано: ${finalTitle.slice(0, 60)}`,
          lastCheckedAt: new Date().toISOString()
        });

        results.push({
          accountId: account.id,
          accountName: account.short_name,
          postId: saved.id,
          path: saved.path,
          url: saved.url,
          duplicate: false,
          truncated: built.truncated,
          bytes: built.bytes,
          imageCount: built.imageCount,
          ok: true
        });
      }

      const anyOk = results.some((r) => r.ok);
      res.status(anyOk ? 200 : 400).json({ ok: anyOk, results });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка публикации в Telegraph.' });
    }
  });

  // Edit existing published Telegraph article
  app.put('/api/telegraph/posts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const post = await getTelegraphPostByIdInScope(userId, String(req.params.id));
    if (!post) return res.status(404).json({ ok: false, error: 'Статья не найдена.' });
    const account = await getTelegraphAccountByIdInScope(userId, post.account_id);
    if (!account) return res.status(404).json({ ok: false, error: 'Аккаунт не найден.' });
    const token = decryptTelegraphToken(account);
    if (!token) return res.status(400).json({ ok: false, error: 'Токен не найден.' });

    const nextTitle = String(req.body?.title || post.title).trim().slice(0, 256);
    const nextBody = String(req.body?.bodyText || '').trim();
    if (!nextBody) return res.status(400).json({ ok: false, error: 'Введите обновлённый текст статьи.' });

    const built = buildTelegraphContent({
      title: nextTitle,
      bodyText: nextBody,
      coverUrl: String(req.body?.coverUrl || post.cover_url || '').trim(),
      linkUrl: String(req.body?.linkUrl || '').trim()
    });

    const edited = await editTelegraphPage({
      accessToken: token,
      path: post.path,
      title: nextTitle,
      content: built.nodes,
      authorName: account.author_name || account.short_name,
      authorUrl: account.author_url || undefined
    });
    if (!edited.ok || !edited.result) {
      return res.status(400).json({ ok: false, error: edited.error || 'Не удалось обновить статью.' });
    }

    await updateTelegraphPostStats(post.id, {
      title: nextTitle,
      plainText: built.plainText,
      coverUrl: String(req.body?.coverUrl || post.cover_url || '').trim()
    });
    res.json({ ok: true, url: edited.result.url, truncated: built.truncated });
  });

  // Refresh live views from Telegra.ph
  app.post('/api/telegraph/posts/:id/refresh-views', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const post = await getTelegraphPostByIdInScope(userId, String(req.params.id));
    if (!post) return res.status(404).json({ ok: false, error: 'Статья не найдена.' });
    const viewsRes = await getTelegraphPageViews(post.path);
    if (!viewsRes.ok || !viewsRes.result) {
      return res.status(400).json({ ok: false, error: viewsRes.error || 'Не удалось получить просмотры.' });
    }
    const views = Number(viewsRes.result.views || 0);
    await updateTelegraphPostStats(post.id, { views });
    res.json({ ok: true, views });
  });

  // Soft-delete post from local history (Telegra.ph API does not support deleting remote pages)
  app.delete('/api/telegraph/posts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const post = await getTelegraphPostByIdInScope(userId, String(req.params.id));
    if (!post) return res.status(404).json({ ok: false, error: 'Статья не найдена.' });
    await updateTelegraphPostStats(post.id, { status: 'deleted' });
    res.json({ ok: true });
  });
}
