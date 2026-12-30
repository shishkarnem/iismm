import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import { normalizeUserId, pgQuery } from '../db/postgres';
import {
  OK_OAUTH_AUTHORIZE_URL,
  OK_OAUTH_SCOPES,
  exchangeOkOAuthCode,
  fetchOkAdminGroups,
  fetchOkCurrentUser,
  fetchOkGroupRecentPosts,
  fetchOkSingleGroupInfo,
  publishToOkMediatopic
} from './okApi';
import {
  deleteOkAccountAndTargets,
  getFreshOkRuntimeKeys,
  getOkTargetByIdInScope,
  getValidOkAuthForOwner,
  listOkTargetsInTeamScope,
  upsertOkAccount,
  upsertOkTarget
} from './okDb';
import {
  checkOkTargetLimits,
  enqueueOkDeferredJob,
  getOkLimitsDashboard,
  getOkLimitsPolicy,
  recordOkRateEvent,
  runOkDeferredJobById,
  saveOkLimitsPolicy
} from './okLimits';
import { upsertCrosspostChannel } from '../crosspost/platforms/platformChannelsRepo';

const OK_STATE_SECRET =
  String(process.env.ADMIN_SESSION_SECRET || process.env.SESSION_SECRET || '').trim() ||
  crypto.randomBytes(32).toString('hex');

function signOkOAuthState(userId: string, returnTo: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, ret: returnTo, ts: Date.now() }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', OK_STATE_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyOkOAuthState(rawState: string): { uid: string; ret: string } | null {
  const dot = rawState.indexOf('.');
  if (dot <= 0) return null;
  const payload = rawState.slice(0, dot);
  const sig = rawState.slice(dot + 1);
  const expected = crypto.createHmac('sha256', OK_STATE_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data?.uid || Date.now() - Number(data.ts || 0) > 15 * 60_000) return null;
    const ret = String(data.ret || '/channels');
    const safeRet = ret.startsWith('/') && !ret.startsWith('//') ? ret : '/channels';
    return { uid: normalizeUserId(String(data.uid)), ret: safeRet };
  } catch {
    return null;
  }
}

function resolveActorUserId(req: Request): string {
  const raw =
    (req.headers['x-user-id'] as string) ||
    (req.body?.userId as string) ||
    (req.query?.userId as string) ||
    '';
  const trimmed = String(raw || '').trim();
  return trimmed ? normalizeUserId(trimmed) : '';
}

function resolveOkRedirectUri(req: Request): string {
  const configured = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return `${configured}/api/ok/callback`;
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'iismm.ru').split(',')[0].trim();
  return `${proto}://${host}/api/ok/callback`;
}

export function registerOkRoutes(app: Express): void {
  // 1. Status (own + team safe accounts and targets; zero secrets)
  app.get('/api/ok/status', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация пользователя' });
      return;
    }
    try {
      const keys = await getFreshOkRuntimeKeys();
      const { accounts, targets } = await listOkTargetsInTeamScope(userId);
      const ownAccount = accounts.find((a) => a.isOwn) || null;
      const teamAccounts = accounts.filter((a) => !a.isOwn);
      res.json({
        ok: true,
        configured: Boolean(keys.appKey && keys.appSecret),
        appKey: keys.appKey || '',
        redirectUri: resolveOkRedirectUri(req),
        connected: Boolean(ownAccount || targets.length > 0),
        account: ownAccount,
        teamAccounts,
        targets
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка чтения статуса OK.ru' });
    }
  });

  // 2. Build 1-click OAuth 2.0 URL
  app.get('/api/ok/auth/url', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const keys = await getFreshOkRuntimeKeys();
    const clientId = String(process.env.OK_APP_ID || '').trim() || keys.appKey;
    if (!clientId || !keys.appSecret) {
      res.status(400).json({
        ok: false,
        error: 'Администратор ещё не указал Application Key и Secret Key в разделе «Настройки системы».'
      });
      return;
    }
    const returnTo = String(req.query.returnTo || '/channels');
    const redirectUri = resolveOkRedirectUri(req);
    const state = signOkOAuthState(userId, returnTo);
    const authUrl =
      `${OK_OAUTH_AUTHORIZE_URL}?client_id=${encodeURIComponent(clientId)}` +
      `&scope=${encodeURIComponent(OK_OAUTH_SCOPES)}` +
      `&response_type=code` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&state=${encodeURIComponent(state)}`;
    res.json({ ok: true, authUrl, redirectUri });
  });

  // 3. OAuth callback handler
  app.get('/api/ok/callback', async (req: Request, res: Response) => {
    const code = String(req.query.code || '').trim();
    const stateRaw = String(req.query.state || '').trim();
    const oauthErr = String(req.query.error || '').trim();

    if (oauthErr) {
      res.redirect('/channels?ok=error&reason=' + encodeURIComponent(oauthErr));
      return;
    }
    const state = verifyOkOAuthState(stateRaw);
    if (!state || !code) {
      res.redirect('/channels?ok=error&reason=invalid_state');
      return;
    }
    const keys = await getFreshOkRuntimeKeys();
    const clientId = String(process.env.OK_APP_ID || '').trim() || keys.appKey;
    const redirectUri = resolveOkRedirectUri(req);
    const exchanged = await exchangeOkOAuthCode({
      code,
      redirectUri,
      clientId,
      clientSecret: keys.appSecret
    });
    if (!exchanged.ok || !exchanged.accessToken) {
      res.redirect(`${state.ret}?ok=error&reason=${encodeURIComponent(exchanged.error || 'token_exchange_failed')}`);
      return;
    }

    const auth = { accessToken: exchanged.accessToken, appKey: keys.appKey, appSecret: keys.appSecret };
    const profileRes = await fetchOkCurrentUser(auth);
    const okUserId = profileRes.data?.okUserId || '';
    const fullName = profileRes.data?.fullName || 'Профиль OK.ru';
    const avatarUrl = profileRes.data?.avatarUrl || '';

    await upsertOkAccount({
      userId: state.uid,
      okUserId,
      fullName,
      avatarUrl,
      accessToken: exchanged.accessToken,
      refreshToken: exchanged.refreshToken || '',
      expiresAt: exchanged.expiresIn ? Date.now() + exchanged.expiresIn * 1000 : 0
    });

    // Ensure personal wall target exists
    await upsertOkTarget({
      userId: state.uid,
      okUserId,
      targetType: 'user',
      name: fullName,
      avatarUrl,
      role: 'owner',
      isSelected: 1
    });

    // Auto-pull managed groups
    const groupsRes = await fetchOkAdminGroups(auth);
    if (groupsRes.ok && Array.isArray(groupsRes.data)) {
      for (const g of groupsRes.data) {
        await upsertOkTarget({
          userId: state.uid,
          okUserId,
          targetType: 'group',
          groupId: g.groupId,
          name: g.name,
          shortName: g.shortName,
          avatarUrl: g.avatarUrl,
          role: g.role,
          isSelected: 1
        });
      }
    }

    res.redirect(`${state.ret}?ok=connected`);
  });

  // 4. Manual permanent token connect (fallback / instant setup)
  app.post('/api/ok/connect-token', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const accessToken = String(req.body?.accessToken || '').trim();
    if (!accessToken) {
      res.status(400).json({ ok: false, error: 'Введите Access Token Одноклассников.' });
      return;
    }
    const keys = await getFreshOkRuntimeKeys();
    const appKey = String(req.body?.appKey || keys.appKey || '').trim();
    const appSecret = String(req.body?.appSecret || keys.appSecret || '').trim();
    if (!appKey || !appSecret) {
      res.status(400).json({ ok: false, error: 'Не указаны Application Key или Secret Key в админке.' });
      return;
    }

    const auth = { accessToken, appKey, appSecret };
    const profileRes = await fetchOkCurrentUser(auth);
    if (!profileRes.ok || !profileRes.data) {
      res.status(400).json({ ok: false, error: profileRes.error || 'Не удалось проверить токен OK.ru' });
      return;
    }

    await upsertOkAccount({
      userId,
      okUserId: profileRes.data.okUserId,
      fullName: profileRes.data.fullName,
      avatarUrl: profileRes.data.avatarUrl,
      accessToken
    });

    await upsertOkTarget({
      userId,
      okUserId: profileRes.data.okUserId,
      targetType: 'user',
      name: profileRes.data.fullName,
      avatarUrl: profileRes.data.avatarUrl,
      role: 'owner',
      isSelected: 1
    });

    // Also mirror personal wall into crosspost_channels for unified crossposting
    await upsertCrosspostChannel({
      userId,
      platform: 'okru',
      name: profileRes.data.fullName,
      secretToken: JSON.stringify({ accessToken }),
      config: { okAppKey: appKey, okGroupId: '' },
      status: 'active',
      lastCheckMessage: `OK.ru подключён: ${profileRes.data.fullName}`
    }).catch(() => null);

    let groupsFound = 0;
    const groupsRes = await fetchOkAdminGroups(auth);
    if (groupsRes.ok && Array.isArray(groupsRes.data)) {
      groupsFound = groupsRes.data.length;
      for (const g of groupsRes.data) {
        await upsertOkTarget({
          userId,
          okUserId: profileRes.data.okUserId,
          targetType: 'group',
          groupId: g.groupId,
          name: g.name,
          shortName: g.shortName,
          avatarUrl: g.avatarUrl,
          role: g.role,
          isSelected: 1
        });
      }
    }

    const refreshed = await listOkTargetsInTeamScope(userId);
    res.json({
      ok: true,
      message: `Подключён профиль «${profileRes.data.fullName}». Найдено групп: ${groupsFound}.`,
      targets: refreshed.targets
    });
  });

  // 5. Disconnect own OK.ru profile
  app.post('/api/ok/disconnect', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    await deleteOkAccountAndTargets(userId);
    res.json({ ok: true, message: 'Профиль Одноклассников отключён.' });
  });

  // 6. Refresh managed groups from OK.ru API
  app.post('/api/ok/targets/refresh', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const authRes = await getValidOkAuthForOwner(userId);
    if (!authRes.ok || !authRes.auth) {
      res.status(400).json({ ok: false, error: authRes.error || 'Сначала привяжите профиль OK.ru' });
      return;
    }
    const profileRes = await fetchOkCurrentUser(authRes.auth);
    if (profileRes.ok && profileRes.data) {
      await upsertOkTarget({
        userId,
        okUserId: profileRes.data.okUserId,
        targetType: 'user',
        name: profileRes.data.fullName,
        avatarUrl: profileRes.data.avatarUrl,
        role: 'owner',
        isSelected: 1
      });
    }
    const groupsRes = await fetchOkAdminGroups(authRes.auth);
    const addedCount = groupsRes.ok && Array.isArray(groupsRes.data) ? groupsRes.data.length : 0;
    if (groupsRes.ok && Array.isArray(groupsRes.data)) {
      for (const g of groupsRes.data) {
        await upsertOkTarget({
          userId,
          okUserId: profileRes.data?.okUserId || authRes.okUserId || '',
          targetType: 'group',
          groupId: g.groupId,
          name: g.name,
          shortName: g.shortName,
          avatarUrl: g.avatarUrl,
          role: g.role,
          isSelected: 1
        });
      }
    }
    const scoped = await listOkTargetsInTeamScope(userId);
    res.json({
      ok: true,
      targets: scoped.targets,
      message: groupsRes.ok
        ? `Список обновлён. Доступных групп: ${addedCount}.`
        : groupsRes.error || 'Не удалось получить группы (проверьте право GROUP_CONTENT у токена).'
    });
  });

  // 7. Manually add group by ID or URL (e.g. ok.ru/group/54...)
  app.post('/api/ok/targets/add-group', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const rawInput = String(req.body?.groupIdOrUrl || '').trim();
    if (!rawInput) {
      res.status(400).json({ ok: false, error: 'Укажите ID или ссылку на группу OK.ru.' });
      return;
    }
    const authRes = await getValidOkAuthForOwner(userId);
    if (!authRes.ok || !authRes.auth) {
      res.status(400).json({ ok: false, error: authRes.error || 'Сначала привяжите профиль OK.ru' });
      return;
    }
    const infoRes = await fetchOkSingleGroupInfo(authRes.auth, rawInput);
    if (!infoRes.ok || !infoRes.data) {
      res.status(400).json({ ok: false, error: infoRes.error || 'Группа не найдена' });
      return;
    }
    const saved = await upsertOkTarget({
      userId,
      okUserId: authRes.okUserId || '',
      targetType: 'group',
      groupId: infoRes.data.groupId,
      name: infoRes.data.name,
      shortName: infoRes.data.shortName,
      avatarUrl: infoRes.data.avatarUrl,
      role: infoRes.data.role,
      isSelected: 1
    });
    const scoped = await listOkTargetsInTeamScope(userId);
    res.json({ ok: true, target: saved, targets: scoped.targets, message: `Добавлена группа «${infoRes.data.name}».` });
  });

  // 8. Save selection & crosspost flags for targets
  app.post('/api/ok/targets/select', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const items = Array.isArray(req.body?.targets) ? req.body.targets : [];
    for (const item of items) {
      const existing = await getOkTargetByIdInScope(userId, String(item?.id || ''));
      if (!existing || normalizeUserId(existing.user_id) !== userId) continue;
      await upsertOkTarget({
        id: existing.id,
        userId: existing.user_id,
        okUserId: existing.ok_user_id,
        targetType: existing.target_type,
        groupId: existing.group_id,
        name: existing.name,
        shortName: existing.short_name,
        avatarUrl: existing.avatar_url,
        role: existing.role,
        isSelected: item.isSelected ? 1 : 0,
        crosspostTgToOk: item.crosspostTgToOk ? 1 : 0,
        crosspostOkToTg: item.crosspostOkToTg ? 1 : 0,
        tgChannelId: String(item.tgChannelId || ''),
        sourceChannelId: existing.source_channel_id
      });
    }
    const scoped = await listOkTargetsInTeamScope(userId);
    res.json({ ok: true, targets: scoped.targets, message: 'Настройки целей OK.ru сохранены.' });
  });

  // 9. Multi-target publish (respects limits & queues overflow!)
  app.post('/api/ok/publish', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const targetIds: string[] = Array.isArray(req.body?.targetIds)
      ? req.body.targetIds.map(String).filter(Boolean)
      : [];
    const text = String(req.body?.text || '').trim();
    const title = String(req.body?.title || '').trim();
    const linkUrl = String(req.body?.linkUrl || '').trim();
    const mediaUrls: string[] = Array.isArray(req.body?.mediaUrls)
      ? req.body.mediaUrls.map((u: any) => String(u || '').trim()).filter((u: string) => /^https?:\/\//i.test(u))
      : [];

    if (targetIds.length === 0) {
      res.status(400).json({ ok: false, error: 'Выберите хотя бы одну цель OK.ru (личку или группу).' });
      return;
    }
    const finalText = title && text && !text.startsWith(title) ? `${title}\n\n${text}` : text || title;
    if (!finalText && mediaUrls.length === 0) {
      res.status(400).json({ ok: false, error: 'Добавьте текст или медиа.' });
      return;
    }

    const policy = await getOkLimitsPolicy(userId);
    const results: any[] = [];
    for (let idx = 0; idx < targetIds.length; idx++) {
      const target = await getOkTargetByIdInScope(userId, targetIds[idx]);
      if (!target) {
        results.push({ targetId: targetIds[idx], ok: false, error: 'Цель не найдена или нет доступа' });
        continue;
      }
      const authRes = await getValidOkAuthForOwner(target.user_id);
      if (!authRes.ok || !authRes.auth) {
        results.push({ targetId: target.id, targetName: target.name, ok: false, error: authRes.error });
        continue;
      }
      const photosCount = mediaUrls.filter((u) => !/\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(u)).length;
      const videosCount = mediaUrls.length - photosCount;
      const limitCheck = await checkOkTargetLimits({
        ownerUserId: target.user_id,
        targetId: target.id,
        targetType: target.target_type,
        photosCount,
        videosCount
      });
      if (!limitCheck.allowed) {
        const delayMs = idx * policy.multiTargetStaggerMin * 60_000 + Math.floor(Math.random() * policy.multiTargetJitterSec * 1000);
        await enqueueOkDeferredJob({
          userId: target.user_id,
          targetId: target.id,
          targetName: target.name,
          targetType: target.target_type,
          source: 'manual',
          payload: { text: finalText, linkUrl, mediaUrls, videoTitle: title },
          reasonText: limitCheck.reasonText,
          scheduledForMs: limitCheck.nextSlotMs + delayMs
        });
        results.push({ targetId: target.id, targetName: target.name, ok: true, deferred: true, reason: limitCheck.reasonText });
        continue;
      }

      const pub = await publishToOkMediatopic({
        auth: authRes.auth,
        groupId: target.group_id,
        okUserId: authRes.okUserId || target.ok_user_id,
        text: finalText,
        linkUrl,
        mediaUrls,
        videoTitle: title,
        videoDescription: String(req.body?.videoDescription || '').trim() || undefined,
        convertToVertical: Boolean(req.body?.convertToVertical),
        resizeMode:
          req.body?.resizeMode === 'fill_crop' || req.body?.resizeMode === 'fit_bars'
            ? req.body.resizeMode
            : 'fit_blur',
        poll: req.body?.poll && typeof req.body.poll === 'object' ? req.body.poll : undefined
      });
      if (pub.ok) {
        await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'post', count: 1 });
        if (pub.uploadedPhotos > 0) await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'photo', count: pub.uploadedPhotos });
        if (pub.uploadedVideos > 0) await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'video', count: pub.uploadedVideos });
        let storyNotice = '';
        if (req.body?.publishToStories === true && mediaUrls.length > 0) {
          const { publishOkStoryOrMoment } = await import('./stories/okStoriesService');
          const sRes = await publishOkStoryOrMoment({
            ownerUserId: target.user_id,
            targetId: target.id,
            groupId: target.group_id,
            okUserId: authRes.okUserId || target.ok_user_id,
            mediaUrls,
            caption: title || text.slice(0, 140),
            linkUrl: pub.postUrl || linkUrl,
            config: {
              enabled: true,
              mode: req.body?.storyMode === 'carousel_series' ? 'carousel_series' : req.body?.storyMode === 'media_only' ? 'media_only' : 'single_teaser',
              resizeMode: req.body?.resizeMode === 'fill_crop' || req.body?.resizeMode === 'fit_bars' ? req.body.resizeMode : 'fit_blur',
              fallbackToVerticalVideo: req.body?.fallbackToVerticalVideo !== false
            }
          });
          storyNotice = sRes.notice;
        }
        results.push({
          targetId: target.id,
          targetName: target.name,
          ok: true,
          topicId: pub.topicId,
          postUrl: pub.postUrl,
          uploadedPhotos: pub.uploadedPhotos,
          uploadedVideos: pub.uploadedVideos,
          failedMedia: pub.failedMedia,
          warnings: pub.warnings || [],
          ...(storyNotice ? { storyNotice } : {})
        });
      } else {
        results.push({ targetId: target.id, targetName: target.name, ok: false, error: pub.error });
      }
    }

    const okCount = results.filter((r) => r.ok && !r.deferred).length;
    const defCount = results.filter((r) => r.deferred).length;
    const failCount = results.filter((r) => !r.ok).length;
    res.json({
      ok: true,
      results,
      message: `Опубликовано: ${okCount}, поставлено в очередь: ${defCount}, ошибок: ${failCount}`
    });
  });

  // 10. Limits dashboard & deferred queue
  app.get('/api/ok/limits/dashboard', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    try {
      const data = await getOkLimitsDashboard(userId);
      res.json({ ok: true, ...data });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка загрузки лимитов OK.ru' });
    }
  });

  app.put('/api/ok/limits/policy', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const saved = await saveOkLimitsPolicy(userId, req.body?.policy || req.body || {});
    res.json({ ok: true, policy: saved, message: 'Лимиты Одноклассников сохранены.' });
  });

  app.post('/api/ok/limits/jobs/:id/run', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const out = await runOkDeferredJobById(String(req.params.id || ''), userId);
    res.status(out.ok ? 200 : 400).json(out);
  });

  app.delete('/api/ok/limits/jobs/:id', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    await pgQuery(
      `UPDATE ok_deferred_jobs SET status = 'cancelled', updated_at = $1 WHERE id = $2 AND user_id = $3`,
      [new Date().toISOString(), String(req.params.id || ''), userId],
      { safeMode: false, retries: 1 }
    ).catch(() => null);
    res.json({ ok: true });
  });

  // 11. Reverse trigger preview: read latest posts from a group
  app.post('/api/ok/trigger/poll-preview', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const targetId = String(req.body?.targetId || '').trim();
    const rawGroupId = String(req.body?.groupId || '').replace(/\D+/g, '');
    let ownerId = userId;
    let groupId = rawGroupId;
    if (targetId) {
      const tgt = await getOkTargetByIdInScope(userId, targetId);
      if (!tgt) {
        res.status(404).json({ ok: false, error: 'Группа не найдена или нет доступа' });
        return;
      }
      ownerId = tgt.user_id;
      groupId = tgt.group_id || rawGroupId;
    }
    const authRes = await getValidOkAuthForOwner(ownerId);
    if (!authRes.ok || !authRes.auth) {
      res.status(400).json({ ok: false, error: authRes.error || 'Подключите профиль OK.ru' });
      return;
    }
    const feed = await fetchOkGroupRecentPosts({ auth: authRes.auth, groupId, count: 5 });
    res.status(feed.ok ? 200 : 400).json(feed);
  });

  // 12. Immediate monitoring poll for an OK.ru group trigger scenario
  app.post('/api/ok/trigger/poll-now', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    const scenarioId = String(req.body?.scenarioId || '').trim();
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    if (!scenarioId) {
      res.status(400).json({ ok: false, error: 'Укажите scenarioId.' });
      return;
    }
    try {
      const { getPgDB } = await import('../db/postgres');
      const { getAllSceneriesFromDb } = await import('../db/sceneriesTable');
      const { runSingleOkGroupScenarioPoll } = await import('./okScenarioHelper');
      const db = await getPgDB();
      const scen = getAllSceneriesFromDb(db).find(
        (s: any) => String(s.id) === scenarioId && normalizeUserId(String(s.userId || '')) === userId
      );
      if (!scen) {
        res.status(404).json({ ok: false, error: 'Сценарий не найден или нет доступа' });
        return;
      }
      const out = await runSingleOkGroupScenarioPoll({ scenario: scen, force: true });
      res.json({ ok: !out.error, ...out });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Ошибка опроса группы OK.ru' });
    }
  });

  // 13. Check OK.ru token capabilities (including Moments/Stories API access)
  app.get('/api/ok/capabilities', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const authRes = await getValidOkAuthForOwner(userId);
    if (!authRes.ok || !authRes.auth) {
      res.status(400).json({ ok: false, error: authRes.error || 'Подключите профиль OK.ru' });
      return;
    }
    const { checkOkTokenCapabilities } = await import('./stories/okStoriesService');
    const caps = await checkOkTokenCapabilities(authRes.auth);
    res.json({ ok: true, capabilities: caps });
  });

  // 14. Per-target crosspost (TG->OK / OK->TG) and opt-in Stories/Moments settings
  app.get('/api/ok/targets/:targetId/settings', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const target = await getOkTargetByIdInScope(userId, String(req.params.targetId || ''));
    if (!target) {
      res.status(404).json({ ok: false, error: 'Площадка OK.ru не найдена или нет доступа' });
      return;
    }
    const { getOkStoryConfigForTarget } = await import('./stories/okStoriesService');
    const storyConfig = await getOkStoryConfigForTarget(target.id);
    res.json({
      ok: true,
      targetId: target.id,
      crosspostTgToOk: Number(target.crosspost_tg_to_ok) !== 0,
      crosspostOkToTg: Number(target.crosspost_ok_to_tg) !== 0,
      tgChannelId: String(target.tg_channel_id || ''),
      storyConfig
    });
  });

  app.put('/api/ok/targets/:targetId/settings', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const target = await getOkTargetByIdInScope(userId, String(req.params.targetId || ''));
    if (!target) {
      res.status(404).json({ ok: false, error: 'Площадка OK.ru не найдена или нет доступа' });
      return;
    }
    const nextTgToOk = req.body?.crosspostTgToOk !== undefined ? (req.body.crosspostTgToOk ? 1 : 0) : target.crosspost_tg_to_ok;
    const nextOkToTg = req.body?.crosspostOkToTg !== undefined ? (req.body.crosspostOkToTg ? 1 : 0) : target.crosspost_ok_to_tg;
    const nextTgChannel = req.body?.tgChannelId !== undefined ? String(req.body.tgChannelId || '').trim().slice(0, 120) : target.tg_channel_id;
    await upsertOkTarget({
      id: target.id,
      userId: target.user_id,
      okUserId: target.ok_user_id,
      targetType: target.target_type,
      groupId: target.group_id,
      name: target.name,
      shortName: target.short_name,
      avatarUrl: target.avatar_url,
      role: target.role,
      isSelected: target.is_selected,
      crosspostTgToOk: nextTgToOk,
      crosspostOkToTg: nextOkToTg,
      tgChannelId: nextTgChannel,
      sourceChannelId: target.source_channel_id
    });
    let storyConfig = undefined;
    if (req.body?.storyConfig && typeof req.body.storyConfig === 'object') {
      const { saveOkStoryConfigForTarget } = await import('./stories/okStoriesService');
      storyConfig = await saveOkStoryConfigForTarget(target.id, req.body.storyConfig);
    } else {
      const { getOkStoryConfigForTarget } = await import('./stories/okStoriesService');
      storyConfig = await getOkStoryConfigForTarget(target.id);
    }
    res.json({
      ok: true,
      targetId: target.id,
      crosspostTgToOk: nextTgToOk === 1,
      crosspostOkToTg: nextOkToTg === 1,
      tgChannelId: nextTgChannel,
      storyConfig,
      message: 'Настройки площадки OK.ru сохранены.'
    });
  });

  // 15. One-click test post to a single OK.ru target
  app.post('/api/ok/targets/:targetId/test-post', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const target = await getOkTargetByIdInScope(userId, String(req.params.targetId || ''));
    if (!target) {
      res.status(404).json({ ok: false, error: 'Площадка OK.ru не найдена или нет доступа' });
      return;
    }
    const authRes = await getValidOkAuthForOwner(target.user_id);
    if (!authRes.ok || !authRes.auth) {
      res.status(400).json({ ok: false, error: authRes.error || 'Подключите профиль OK.ru' });
      return;
    }
    const pub = await publishToOkMediatopic({
      auth: authRes.auth,
      groupId: target.group_id,
      okUserId: authRes.okUserId || target.ok_user_id,
      text: `Тестовая публикация из ИИSMM (${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}). Связь с площадкой «${target.name}» работает исправно.`
    });
    if (pub.ok) {
      await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'post', count: 1 });
    }
    res.status(pub.ok ? 200 : 400).json(pub);
  });

  // 16. Live sanitizer preview for OK.ru editor wall card
  app.post('/api/ok/preview-sanitize', async (req: Request, res: Response) => {
    const { extractAndSanitizeForOk } = await import('./media/okTextSanitizer');
    const out = extractAndSanitizeForOk(
      String(req.body?.text || ''),
      Array.isArray(req.body?.mediaUrls) ? req.body.mediaUrls.map(String) : [],
      {
        linkUrl: String(req.body?.linkUrl || '').trim() || undefined,
        poll: req.body?.poll && typeof req.body.poll === 'object' ? req.body.poll : undefined
      }
    );
    res.json({ ok: true, preview: out });
  });

  // 17. Manual Moments/Stories publish endpoint
  app.post('/api/ok/stories/publish', async (req: Request, res: Response) => {
    const userId = resolveActorUserId(req);
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Требуется авторизация' });
      return;
    }
    const targetId = String(req.body?.targetId || '').trim();
    const target = await getOkTargetByIdInScope(userId, targetId);
    if (!target) {
      res.status(404).json({ ok: false, error: 'Площадка OK.ru не найдена или нет доступа' });
      return;
    }
    const mediaUrls = Array.isArray(req.body?.mediaUrls)
      ? req.body.mediaUrls.map((u: any) => String(u || '').trim()).filter((u: string) => /^https?:\/\//i.test(u))
      : [];
    const { publishOkStoryOrMoment } = await import('./stories/okStoriesService');
    const out = await publishOkStoryOrMoment({
      ownerUserId: target.user_id,
      targetId: target.id,
      groupId: target.group_id,
      okUserId: target.ok_user_id,
      mediaUrls,
      caption: String(req.body?.caption || '').trim(),
      linkUrl: String(req.body?.linkUrl || '').trim() || undefined,
      config: {
        enabled: true,
        mode: req.body?.mode === 'carousel_series' ? 'carousel_series' : req.body?.mode === 'media_only' ? 'media_only' : 'single_teaser',
        resizeMode: req.body?.resizeMode === 'fill_crop' || req.body?.resizeMode === 'fit_bars' ? req.body.resizeMode : 'fit_blur',
        fallbackToVerticalVideo: req.body?.fallbackToVerticalVideo !== false
      }
    });
    res.status(out.ok ? 200 : 400).json(out);
  });
}
