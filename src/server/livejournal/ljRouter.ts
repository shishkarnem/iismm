import type { Express, Request, Response } from 'express';
import { normalizeUserId } from '../db/postgres';
import {
  hashLjPassword,
  ljEditEvent,
  ljGetRecentEvents,
  ljLoginWithPasswordHash,
  ljPostEvent
} from './ljXmlRpc';
import { buildLiveJournalHtml } from './ljContentBuilder';
import {
  buildLjJournalUrl,
  computeLjDedupHash,
  createLjAccountRecord,
  decryptLjPasswordHash,
  deleteLjAccountRecord,
  findDuplicateLjPost,
  getLjAccountByIdInScope,
  getLjPostByIdInScope,
  listLjAccountsInScope,
  listLjPostsForAccount,
  mapLjRowToPublic,
  parseUseJournals,
  sanitizeLjUsername,
  saveLjPostRecord,
  updateLjAccountRecord,
  updateLjPostRecord,
  type LjSecurityMode
} from './ljDb';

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

function normalizeSecurity(raw: unknown): LjSecurityMode {
  return raw === 'friends' || raw === 'private' ? raw : 'public';
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function registerLiveJournalRoutes(app: Express): void {
  // List LiveJournal accounts in user/team scope (password hash is NEVER exposed)
  app.get('/api/livejournal/accounts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const accounts = await listLjAccountsInScope(userId);
      res.json({ ok: true, accounts });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка загрузки аккаунтов LiveJournal.' });
    }
  });

  // Connect a LiveJournal account via username + password (verified live via XML-RPC c0 challenge; only MD5 hash is stored encrypted)
  app.post('/api/livejournal/accounts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const username = sanitizeLjUsername(String(req.body?.username || ''));
      const password = String(req.body?.password || '');
      if (!username) {
        return res.status(400).json({ ok: false, error: 'Укажите логин (имя журнала) LiveJournal.' });
      }
      if (!password) {
        return res.status(400).json({ ok: false, error: 'Введите пароль LiveJournal (или пароль приложения при 2FA).' });
      }

      const passwordMd5Hex = hashLjPassword(password);
      const loginRes = await ljLoginWithPasswordHash(username, passwordMd5Hex);
      if (!loginRes.ok || !loginRes.result) {
        return res.status(400).json({ ok: false, error: loginRes.error || 'Не удалось войти в LiveJournal.' });
      }

      const info = loginRes.result;
      const defaultJournal = sanitizeLjUsername(String(req.body?.defaultJournal || ''));
      const defaultSecurity = normalizeSecurity(req.body?.defaultSecurity);
      const defaultTags = String(req.body?.defaultTags || '').trim().slice(0, 250);
      const defaultNoComments = Boolean(req.body?.defaultNoComments);

      const row = await createLjAccountRecord({
        userId,
        username: info.username || username,
        fullname: info.fullname || username,
        passwordMd5Hex,
        usejournals: info.usejournals || [],
        defaultJournal,
        defaultSecurity,
        defaultTags,
        defaultNoComments,
        avatarUrl: info.defaultpicurl || ''
      });

      return res.status(201).json({
        ok: true,
        account: mapLjRowToPublic(row, userId, 0)
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка подключения аккаунта LiveJournal.' });
    }
  });

  // Update account settings or rotate password (owner only)
  app.put('/api/livejournal/accounts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const account = await getLjAccountByIdInScope(userId, String(req.params.id));
      if (!account) return res.status(404).json({ ok: false, error: 'Аккаунт LiveJournal не найден.' });
      if (normalizeUserId(account.user_id) !== userId) {
        return res.status(403).json({ ok: false, error: 'Изменять настройки аккаунта может только владелец.' });
      }

      const patch: Parameters<typeof updateLjAccountRecord>[1] = {};
      if (req.body?.defaultJournal !== undefined) {
        patch.defaultJournal = sanitizeLjUsername(String(req.body.defaultJournal || ''));
      }
      if (req.body?.defaultSecurity !== undefined) {
        patch.defaultSecurity = normalizeSecurity(req.body.defaultSecurity);
      }
      if (req.body?.defaultTags !== undefined) {
        patch.defaultTags = String(req.body.defaultTags || '').trim().slice(0, 250);
      }
      if (typeof req.body?.defaultNoComments === 'boolean') {
        patch.defaultNoComments = req.body.defaultNoComments;
      }
      if (typeof req.body?.isSelected === 'boolean') {
        patch.isSelected = req.body.isSelected;
      }

      const newPassword = String(req.body?.password || '').trim();
      if (newPassword) {
        const md5 = hashLjPassword(newPassword);
        const loginRes = await ljLoginWithPasswordHash(account.username, md5);
        if (!loginRes.ok || !loginRes.result) {
          return res.status(400).json({ ok: false, error: loginRes.error || 'Новый пароль не подошёл.' });
        }
        patch.passwordMd5Hex = md5;
        patch.fullname = loginRes.result.fullname || account.fullname;
        patch.usejournals = loginRes.result.usejournals || [];
        patch.avatarUrl = loginRes.result.defaultpicurl || account.avatar_url;
        patch.status = 'active';
        patch.lastCheckMessage = `Пароль обновлён · сообществ: ${(loginRes.result.usejournals || []).length}`;
        patch.lastCheckedAt = new Date().toISOString();
      } else {
        patch.lastCheckMessage = 'Настройки обновлены';
        patch.lastCheckedAt = new Date().toISOString();
      }

      const updated = await updateLjAccountRecord(account.id, patch);
      res.json({
        ok: true,
        account: updated ? mapLjRowToPublic(updated, userId, 0) : null
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка обновления аккаунта LiveJournal.' });
    }
  });

  // Verify credentials and refresh live communities (usejournals) + fullname
  app.post('/api/livejournal/accounts/:id/verify', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const account = await getLjAccountByIdInScope(userId, String(req.params.id));
    if (!account) return res.status(404).json({ ok: false, error: 'Аккаунт LiveJournal не найден.' });

    const passwordMd5Hex = decryptLjPasswordHash(account);
    if (!passwordMd5Hex) {
      await updateLjAccountRecord(account.id, {
        status: 'error',
        lastCheckMessage: 'Не удалось расшифровать ключ доступа. Переподключите аккаунт.',
        lastCheckedAt: new Date().toISOString()
      });
      return res.status(400).json({ ok: false, error: 'Данные доступа утеряны. Переподключите аккаунт.' });
    }

    const loginRes = await ljLoginWithPasswordHash(account.username, passwordMd5Hex);
    const nowIso = new Date().toISOString();
    if (!loginRes.ok || !loginRes.result) {
      await updateLjAccountRecord(account.id, {
        status: 'error',
        lastCheckMessage: loginRes.error || 'Ошибка авторизации LiveJournal',
        lastCheckedAt: nowIso
      });
      return res.status(400).json({ ok: false, error: loginRes.error || 'Не удалось авторизоваться в LiveJournal.' });
    }

    const info = loginRes.result;
    await updateLjAccountRecord(account.id, {
      fullname: info.fullname || account.fullname,
      usejournals: info.usejournals || [],
      avatarUrl: info.defaultpicurl || account.avatar_url,
      status: 'active',
      lastCheckMessage: `Активен · сообществ: ${(info.usejournals || []).length}`,
      lastCheckedAt: nowIso
    });

    res.json({
      ok: true,
      fullname: info.fullname,
      usejournals: info.usejournals || [],
      journalUrl: buildLjJournalUrl(account.username)
    });
  });

  // Delete account (owner only)
  app.delete('/api/livejournal/accounts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const result = await deleteLjAccountRecord(String(req.params.id), userId);
    if (!result.ok) return res.status(result.status || 400).json({ ok: false, error: result.error });
    res.json({ ok: true });
  });

  // Local history of published entries
  app.get('/api/livejournal/posts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const accountId = String(req.query.accountId || '').trim();
    if (!accountId) return res.status(400).json({ ok: false, error: 'Укажите accountId.' });
    const account = await getLjAccountByIdInScope(userId, accountId);
    if (!account) return res.status(404).json({ ok: false, error: 'Аккаунт LiveJournal не найден.' });

    const posts = await listLjPostsForAccount(account.id, Number(req.query.limit || 50));
    res.json({
      ok: true,
      posts: posts.map((p) => ({
        id: p.id,
        accountId: p.account_id,
        journal: p.journal,
        itemid: p.itemid,
        url: p.url,
        subject: p.subject,
        plainText: p.plain_text,
        coverUrl: p.cover_url,
        security: p.security,
        tags: p.tags,
        sourceType: p.source_type,
        publishedAt: p.published_at
      }))
    });
  });

  // Fetch recent live entries from LiveJournal XML-RPC
  app.get('/api/livejournal/accounts/:id/remote-posts', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const account = await getLjAccountByIdInScope(userId, String(req.params.id));
    if (!account) return res.status(404).json({ ok: false, error: 'Аккаунт LiveJournal не найден.' });
    const passwordMd5Hex = decryptLjPasswordHash(account);
    if (!passwordMd5Hex) return res.status(400).json({ ok: false, error: 'Данные доступа не найдены.' });

    const usejournal = sanitizeLjUsername(String(req.query.usejournal || ''));
    const remote = await ljGetRecentEvents({
      username: account.username,
      passwordMd5Hex,
      usejournal: usejournal || undefined,
      howmany: Math.min(30, Math.max(1, Number(req.query.limit || 15)))
    });
    if (!remote.ok || !remote.result) {
      return res.status(400).json({ ok: false, error: remote.error || 'Не удалось получить записи из ЖЖ.' });
    }
    res.json({ ok: true, events: remote.result });
  });

  // Publish entry to one or multiple LiveJournal accounts (and optional community usejournal)
  app.post('/api/livejournal/publish', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    try {
      const rawIds = Array.isArray(req.body?.accountIds)
        ? req.body.accountIds.map(String).filter(Boolean)
        : req.body?.accountId
        ? [String(req.body.accountId)]
        : [];
      if (!rawIds.length) {
        return res.status(400).json({ ok: false, error: 'Выберите хотя бы один аккаунт LiveJournal.' });
      }

      const rawSubject = String(req.body?.subject || req.body?.title || '').trim();
      const rawBody = String(req.body?.bodyText || req.body?.text || '').trim();
      if (!rawSubject && !rawBody) {
        return res.status(400).json({ ok: false, error: 'Введите заголовок или текст записи.' });
      }

      const coverUrl = String(req.body?.coverUrl || '').trim();
      const videoUrl = String(req.body?.videoUrl || '').trim();
      const linkUrl = String(req.body?.linkUrl || '').trim();
      const ljCutText = String(req.body?.ljCutText || '').trim().slice(0, 80);
      const sourceAttribution = String(req.body?.sourceAttribution || '').trim();

      const built = buildLiveJournalHtml({
        title: rawSubject || rawBody.replace(/<[^>]+>/g, ' ').slice(0, 90).trim() || 'Публикация',
        bodyText: rawBody || rawSubject,
        coverUrl: isSafeHttpUrl(coverUrl) ? coverUrl : '',
        videoUrl: isSafeHttpUrl(videoUrl) ? videoUrl : '',
        linkUrl: isSafeHttpUrl(linkUrl) ? linkUrl : '',
        ljCutText,
        sourceAttribution
      });

      const finalSubject = (rawSubject || built.plainText.slice(0, 90) || 'Публикация').trim().slice(0, 250);
      const skipDedup = Boolean(req.body?.skipDedup);
      const sourceType = req.body?.sourceType === 'test' ? 'test' : 'editor';

      const results: any[] = [];
      for (const accId of rawIds) {
        const account = await getLjAccountByIdInScope(userId, accId);
        if (!account) {
          results.push({ accountId: accId, ok: false, error: 'Аккаунт не найден или нет доступа.' });
          continue;
        }

        const requestedJournal = sanitizeLjUsername(String(req.body?.usejournal || ''));
        const allowedJournals = new Set([account.username.toLowerCase(), ...parseUseJournals(account.usejournals_json).map((j) => j.toLowerCase())]);
        const targetJournal =
          requestedJournal && allowedJournals.has(requestedJournal)
            ? requestedJournal
            : account.default_journal && allowedJournals.has(account.default_journal.toLowerCase())
            ? account.default_journal
            : account.username;

        const security: LjSecurityMode = req.body?.security
          ? normalizeSecurity(req.body.security)
          : account.default_security || 'public';
        const tags = String(req.body?.tags !== undefined ? req.body.tags : account.default_tags || '').trim().slice(0, 250);
        const noComments =
          typeof req.body?.noComments === 'boolean'
            ? req.body.noComments
            : Number(account.default_no_comments) === 1;

        const dedupHash = computeLjDedupHash(account.id, targetJournal, finalSubject, built.plainText);
        if (!skipDedup) {
          const dup = await findDuplicateLjPost(account.id, dedupHash);
          if (dup) {
            results.push({
              accountId: account.id,
              accountName: account.username,
              journal: dup.journal,
              postId: dup.id,
              url: dup.url,
              duplicate: true,
              ok: true
            });
            continue;
          }
        }

        const passwordMd5Hex = decryptLjPasswordHash(account);
        if (!passwordMd5Hex) {
          results.push({ accountId: account.id, accountName: account.username, ok: false, error: 'Данные доступа не найдены.' });
          continue;
        }

        const posted = await ljPostEvent({
          username: account.username,
          passwordMd5Hex,
          subject: finalSubject,
          eventHtml: built.html,
          usejournal: targetJournal !== account.username ? targetJournal : undefined,
          security,
          tags,
          noComments
        });

        if (!posted.ok || !posted.result?.url) {
          results.push({
            accountId: account.id,
            accountName: account.username,
            journal: targetJournal,
            ok: false,
            error: posted.error || 'Не удалось опубликовать запись в LiveJournal.'
          });
          continue;
        }

        const saved = await saveLjPostRecord({
          accountId: account.id,
          userId,
          journal: targetJournal,
          itemid: posted.result.itemid,
          anum: posted.result.anum,
          url: posted.result.url,
          subject: finalSubject,
          plainText: built.plainText,
          coverUrl: isSafeHttpUrl(coverUrl) ? coverUrl : '',
          security,
          tags,
          sourceType,
          dedupHash
        });

        await updateLjAccountRecord(account.id, {
          status: 'active',
          lastCheckMessage: `Опубликовано в ${targetJournal}: ${finalSubject.slice(0, 50)}`,
          lastCheckedAt: new Date().toISOString()
        });

        results.push({
          accountId: account.id,
          accountName: account.username,
          journal: targetJournal,
          postId: saved.id,
          url: saved.url,
          duplicate: false,
          imageCount: built.imageCount,
          ok: true
        });
      }

      const anyOk = results.some((r) => r.ok);
      res.status(anyOk ? 200 : 400).json({ ok: anyOk, results });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка публикации в LiveJournal.' });
    }
  });

  // Edit an existing LiveJournal post (owner of post or owner of account)
  app.put('/api/livejournal/posts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const post = await getLjPostByIdInScope(userId, String(req.params.id));
    if (!post) return res.status(404).json({ ok: false, error: 'Запись не найдена.' });
    const account = await getLjAccountByIdInScope(userId, post.account_id);
    if (!account) return res.status(404).json({ ok: false, error: 'Аккаунт LiveJournal не найден.' });
    if (normalizeUserId(post.user_id) !== userId && normalizeUserId(account.user_id) !== userId) {
      return res.status(403).json({ ok: false, error: 'Редактировать запись может только автор или владелец аккаунта.' });
    }
    const passwordMd5Hex = decryptLjPasswordHash(account);
    if (!passwordMd5Hex) return res.status(400).json({ ok: false, error: 'Данные доступа не найдены.' });

    const nextSubject = String(req.body?.subject || post.subject).trim().slice(0, 250);
    const nextBody = String(req.body?.bodyText || '').trim();
    if (!nextBody) return res.status(400).json({ ok: false, error: 'Введите обновлённый текст записи.' });
    const nextTags = req.body?.tags !== undefined ? String(req.body.tags).trim().slice(0, 250) : post.tags;
    const nextSecurity: LjSecurityMode = req.body?.security ? normalizeSecurity(req.body.security) : post.security;

    const built = buildLiveJournalHtml({
      title: nextSubject,
      bodyText: nextBody,
      coverUrl: String(req.body?.coverUrl || post.cover_url || '').trim(),
      ljCutText: String(req.body?.ljCutText || '').trim().slice(0, 80)
    });

    const edited = await ljEditEvent({
      username: account.username,
      passwordMd5Hex,
      itemid: post.itemid,
      subject: nextSubject,
      eventHtml: built.html,
      usejournal: post.journal !== account.username ? post.journal : undefined,
      security: nextSecurity,
      tags: nextTags,
      noComments: Boolean(req.body?.noComments)
    });

    if (!edited.ok) {
      return res.status(400).json({ ok: false, error: edited.error || 'Не удалось обновить запись в ЖЖ.' });
    }

    await updateLjPostRecord(post.id, {
      subject: nextSubject,
      plainText: built.plainText,
      tags: nextTags,
      security: nextSecurity
    });

    res.json({ ok: true, url: post.url });
  });

  // Soft-delete from local history (owner of post or owner of account)
  app.delete('/api/livejournal/posts/:id', async (req: Request, res: Response) => {
    const userId = requireActorUserId(req, res);
    if (!userId) return;
    const post = await getLjPostByIdInScope(userId, String(req.params.id));
    if (!post) return res.status(404).json({ ok: false, error: 'Запись не найдена.' });
    const account = await getLjAccountByIdInScope(userId, post.account_id);
    if (
      normalizeUserId(post.user_id) !== userId &&
      (!account || normalizeUserId(account.user_id) !== userId)
    ) {
      return res.status(403).json({ ok: false, error: 'Удалять запись из истории может только автор или владелец аккаунта.' });
    }
    await updateLjPostRecord(post.id, { status: 'deleted' });
    res.json({ ok: true });
  });
}
