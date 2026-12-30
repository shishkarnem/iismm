import { Router, Request, Response } from 'express';
import { getVkPublicConfig } from './vkConfig';
import { computeCanonicalContentHash, findExistingDuplicatePost } from '../dedup/contentDedupGuard';
import {
  VkTargetRow,
  VkTeamAccountPublic,
  deleteVkAccount,
  deleteVkTargetById,
  ensureVkTables,
  findVkTargetsByGroupId,
  getVkAccount,
  getVkCallbackConfirmMap,
  hasCrosspostLink,
  listTeamVkTargetRows,
  listVkTargets,
  recordCrosspostLink,
  saveVkCallbackConfirmCode,
  saveVkTargetsSelection,
  toPublicVkAccount,
  toPublicVkTarget
} from './vkDb';
import {
  addVkCommunityByLink,
  completeVkOAuthCallback,
  consumeVkOAuthState,
  createVkAuthUrl,
  safeEqualHex,
  sha256Hex,
  syncVkTargetsForUser
} from './vkAuthService';
import { publishToVkTargets, vkApiCall } from './vkMediaAndPublisher';
import { vkMediaRouter } from './media/vkMediaRouter';
import { vkLimitsRouter } from './limits/vkLimitsRouter';
import { getVkStoryConfigsForTargets, saveVkStoryConfigForTarget } from './stories/vkStoriesConfig';
import { sendTelegramMessage } from '../telegram';

export const vkRouter = Router();
vkRouter.use('/media', vkMediaRouter);
vkRouter.use('/limits', vkLimitsRouter);

// Ensure VK tables exist on server startup without crashing boot
void ensureVkTables().catch((err) => {
  console.warn('[VK] Initial table bootstrap deferred:', err instanceof Error ? err.message : String(err));
});

const OAUTH_COOKIE_NAME = 'vk_oauth_nonce';
const OAUTH_COOKIE_PATH = '/api/vk/oauth';
const LEGACY_OAUTH_COOKIE_PATH = '/api/vk/oauth/callback';

function clearOAuthNonceCookies(res: Response): void {
  res.clearCookie(OAUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    path: OAUTH_COOKIE_PATH
  });
  res.clearCookie(OAUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    path: LEGACY_OAUTH_COOKIE_PATH
  });
}

function getCookieValue(req: Request, name: string): string {
  const raw = String(req.headers.cookie || '');
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return '';
}

function resolveUserId(req: Request): string {
  const raw =
    req.query?.userId ||
    req.body?.userId ||
    req.headers['x-user-id'] ||
    '';
  return String(raw).trim();
}

function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildOAuthCallbackHtml(payload: {
  ok: boolean;
  message: string;
  vkUserId?: string;
  fullName?: string;
}): string {
  const safeJson = JSON.stringify({
    type: payload.ok ? 'VK_OAUTH_SUCCESS' : 'VK_OAUTH_ERROR',
    ok: payload.ok,
    message: payload.message,
    vkUserId: payload.vkUserId || '',
    fullName: payload.fullName || ''
  }).replace(/</g, '\\u003c');

  const safeMsg = escapeHtml(payload.message);
  const title = payload.ok ? 'ВКонтакте подключен' : 'Не удалось подключить ВКонтакте';

  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: linear-gradient(135deg, #e0f2fe 0%, #fce7f3 25%, #ffedd5 50%, #fce7f3 75%, #e0f2fe 100%);
      color: #0f172a;
      padding: 16px;
      box-sizing: border-box;
    }
    .card {
      max-width: 420px;
      width: 100%;
      background: rgba(255, 255, 255, 0.78);
      border: 1.5px solid #f472b6;
      border-radius: 20px;
      padding: 24px;
      text-align: center;
      backdrop-filter: blur(12px);
      box-shadow: 0 8px 28px rgba(236, 72, 153, 0.14);
    }
    h1 {
      margin: 0 0 10px;
      font-size: 20px;
      background: linear-gradient(90deg, #0284c7, #db2777, #ea580c, #db2777, #0284c7);
      -webkit-background-clip: text;
      color: transparent;
    }
    p {
      margin: 0 0 18px;
      font-size: 14px;
      line-height: 1.45;
      color: #334155;
    }
    button {
      border: none;
      border-radius: 14px;
      padding: 10px 20px;
      font-size: 14px;
      font-weight: 700;
      color: #ffffff;
      cursor: pointer;
      background: linear-gradient(90deg, #0ea5e9, #ec4899, #f97316, #ec4899, #0ea5e9);
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>${safeMsg}</p>
    <button type="button" onclick="window.close()">Закрыть окно</button>
  </div>
  <script>
    (function () {
      var data = ${safeJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(data, window.location.origin);
        }
      } catch (e) {}
      if (data.ok) {
        setTimeout(function () {
          try { window.close(); } catch (e) {}
        }, 900);
      }
    })();
  </script>
</body>
</html>`;
}

function getRequestOriginHint(req: Request): string {
  const explicitOrigin = String(req.headers.origin || '').trim();
  if (explicitOrigin) return explicitOrigin;
  const referer = String(req.headers.referer || '').trim();
  if (referer) {
    try {
      return new URL(referer).origin;
    } catch {
      // ignore
    }
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return host ? `${proto}://${host}` : '';
}

// Public non-secret config
vkRouter.get('/config', async (_req: Request, res: Response) => {
  try {
    const pub = await getVkPublicConfig();
    res.json({ ok: true, ...pub });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка загрузки настроек ВКонтакте'
    });
  }
});

// Generate VK ID OAuth 2.1 + PKCE popup URL (defaults to postMessage callback mode)
vkRouter.get('/oauth/url', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }

    const originHint = getRequestOriginHint(req);
    const modeParam = String(req.query?.mode || '').trim().toLowerCase();
    const { url, nonce, redirectUri, state, appId, scope, origin } = await createVkAuthUrl({
      userId,
      requestOriginHint: originHint,
      callbackMode: modeParam === 'redirect' ? 'redirect' : 'postmessage'
    });

    // Clear stale callback-scoped cookie and set unpartitioned HttpOnly; Secure; SameSite=None cookie
    // covering both POST /api/vk/oauth/exchange and fallback GET /api/vk/oauth/callback
    clearOAuthNonceCookies(res);
    res.cookie(OAUTH_COOKIE_NAME, nonce, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: OAUTH_COOKIE_PATH,
      maxAge: 600_000
    });

    res.json({ ok: true, url, redirectUri, state, appId, scope, origin });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Не удалось сформировать ссылку авторизации ВКонтакте'
    });
  }
});

// Exchange VK ID authorization code received via window.postMessage (JSON POST body avoids
// percent-encoded query strings being blocked by reverse proxies)
vkRouter.post('/oauth/exchange', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');

  try {
    const userId = resolveUserId(req);
    const code = String(req.body?.code || '').trim();
    const state = String(req.body?.state || '').trim();
    const deviceId = String(req.body?.deviceId || req.body?.device_id || '').trim();

    if (!code || !state) {
      res.status(400).json({
        ok: false,
        error: 'ВКонтакте не передал код авторизации или параметр state. Попробуйте привязать аккаунт ещё раз.'
      });
      return;
    }

    const nonceCookie = getCookieValue(req, OAUTH_COOKIE_NAME);
    const check = await consumeVkOAuthState(state, nonceCookie);

    if (check.alreadyDone) {
      clearOAuthNonceCookies(res);
      res.json({
        ok: true,
        vkUserId: check.alreadyDone.vkUserId,
        fullName: check.alreadyDone.fullName,
        scopes: check.alreadyDone.scopes,
        message: `Аккаунт ${check.alreadyDone.fullName} успешно привязан к вашему кабинету!`
      });
      return;
    }

    if (!check.stateData) {
      clearOAuthNonceCookies(res);
      const reasonMsg =
        check.reason === 'nonce_mismatch'
          ? 'Обнаружен конфликт сессии от предыдущей попытки входа. Старая сессия сброшена — нажмите «Подключить ВКонтакте» ещё раз.'
          : check.reason === 'expired'
          ? 'Время ожидания входа истекло (более 10 минут). Нажмите «Подключить ВКонтакте» ещё раз.'
          : 'Сессия авторизации не найдена (возможно, сервер обновлялся). Нажмите «Подключить ВКонтакте» ещё раз.';
      res.status(400).json({ ok: false, error: reasonMsg });
      return;
    }

    if (userId && check.stateData.userId !== userId) {
      clearOAuthNonceCookies(res);
      res.status(403).json({
        ok: false,
        error: 'Сессия авторизации принадлежит другому пользователю кабинета.'
      });
      return;
    }

    const linked = await completeVkOAuthCallback({
      state,
      code,
      deviceId,
      stateData: check.stateData
    });
    clearOAuthNonceCookies(res);

    res.json({
      ok: true,
      vkUserId: linked.vkUserId,
      fullName: linked.fullName,
      scopes: linked.scopes,
      message: `Аккаунт ${linked.fullName} успешно привязан к вашему кабинету!`
    });
  } catch (err) {
    clearOAuthNonceCookies(res);
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка при завершении авторизации ВКонтакте.'
    });
  }
});

// OAuth callback handler (registered with and without trailing slash as redirect fallback)
async function handleOAuthCallback(req: Request, res: Response): Promise<void> {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');

  const clearCookie = () => clearOAuthNonceCookies(res);

  try {
    const oauthErr = String(req.query?.error || '').trim();
    const oauthErrDesc = String(req.query?.error_description || '').trim();
    if (oauthErr) {
      clearCookie();
      res
        .status(200)
        .type('text/html')
        .send(
          buildOAuthCallbackHtml({
            ok: false,
            message: oauthErrDesc || `Авторизация отменена (${oauthErr}).`
          })
        );
      return;
    }

    const code = String(req.query?.code || '').trim();
    const state = String(req.query?.state || '').trim();
    const deviceId = String(req.query?.device_id || '').trim();
    if (!code || !state) {
      clearCookie();
      res
        .status(200)
        .type('text/html')
        .send(
          buildOAuthCallbackHtml({
            ok: false,
            message: 'ВКонтакте не передал код авторизации. Попробуйте привязать аккаунт еще раз.'
          })
        );
      return;
    }

    const nonceCookie = getCookieValue(req, OAUTH_COOKIE_NAME);
    const check = await consumeVkOAuthState(state, nonceCookie);

    if (check.alreadyDone) {
      clearCookie();
      res
        .status(200)
        .type('text/html')
        .send(
          buildOAuthCallbackHtml({
            ok: true,
            message: `Аккаунт ${check.alreadyDone.fullName} успешно привязан к вашему кабинету! Окно закроется автоматически.`,
            vkUserId: check.alreadyDone.vkUserId,
            fullName: check.alreadyDone.fullName
          })
        );
      return;
    }

    if (!check.stateData) {
      clearCookie();
      const reasonMsg =
        check.reason === 'nonce_mismatch'
          ? 'Обнаружен конфликт сессии от предыдущей попытки входа. Старая сессия сброшена — нажмите «Подключить ВКонтакте» ещё раз.'
          : check.reason === 'expired'
          ? 'Время ожидания входа истекло (более 10 минут). Нажмите «Подключить ВКонтакте» ещё раз.'
          : 'Сессия авторизации не найдена (возможно, сервер обновлялся). Нажмите «Подключить ВКонтакте» ещё раз.';
      res
        .status(200)
        .type('text/html')
        .send(
          buildOAuthCallbackHtml({
            ok: false,
            message: reasonMsg
          })
        );
      return;
    }

    const linked = await completeVkOAuthCallback({
      state,
      code,
      deviceId,
      stateData: check.stateData
    });
    clearCookie();

    res
      .status(200)
      .type('text/html')
      .send(
        buildOAuthCallbackHtml({
          ok: true,
          message: `Аккаунт ${linked.fullName} успешно привязан к вашему кабинету! Окно закроется автоматически.`,
          vkUserId: linked.vkUserId,
          fullName: linked.fullName
        })
      );
  } catch (err) {
    clearCookie();
    res
      .status(200)
      .type('text/html')
      .send(
        buildOAuthCallbackHtml({
          ok: false,
          message: err instanceof Error ? err.message : 'Ошибка при завершении авторизации ВКонтакте.'
        })
      );
  }
}

vkRouter.get('/oauth/callback', handleOAuthCallback);
vkRouter.get('/oauth/callback/', handleOAuthCallback);

function isSameCanonicalUser(a: string, b: string): boolean {
  const ca = String(a || '').trim();
  const cb = String(b || '').trim();
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  const set = new Set(['169262990', '16926299042']);
  return set.has(ca) && set.has(cb);
}

async function buildPublicTargetsWithConfirmCodes(
  rows: VkTargetRow[],
  options?: {
    viewerUserId?: string;
    isTeamOwner?: boolean;
    teamName?: string;
    memberNameById?: Map<string, string>;
  }
) {
  const viewerUserId = String(options?.viewerUserId || '').trim();
  const isTeamOwner = Boolean(options?.isTeamOwner);
  const teamName = options?.teamName || '';
  const memberNameById = options?.memberNameById;

  const groupIds = rows.filter((r) => r.target_type === 'group' && r.group_id).map((r) => String(r.group_id));
  const [confirmMap, storyMap] = await Promise.all([
    getVkCallbackConfirmMap(groupIds),
    getVkStoryConfigsForTargets(rows.map((r) => r.id))
  ]);
  return rows.map((row) => {
    const ownerUserId = String(row.user_id || '');
    const isOwn = viewerUserId ? isSameCanonicalUser(ownerUserId, viewerUserId) : true;
    const includeSecrets = isOwn || isTeamOwner;
    const pub = toPublicVkTarget(row, { ownerUserId, ownerName: memberNameById?.get(ownerUserId) || '', isOwn, teamName, includeSecrets });
    const storyConfig = storyMap.get(row.id) || { enabled: false, resizeMode: 'fit_blur' as const, durationSec: 15 };
    const confirmCode = includeSecrets && row.target_type === 'group' && row.group_id ? confirmMap.get(String(row.group_id)) || '' : undefined;
    return confirmCode !== undefined ? { ...pub, confirmationCode: confirmCode, storyConfig } : { ...pub, storyConfig };
  });
}

async function loadTeamVkPayload(userId: string) {
  const { scope, rows, accounts } = await listTeamVkTargetRows(userId);
  const teamTargets = await buildPublicTargetsWithConfirmCodes(rows, {
    viewerUserId: userId,
    isTeamOwner: scope.isTeamOwner,
    teamName: scope.teamName,
    memberNameById: scope.memberNameById
  });
  const teamAccounts: VkTeamAccountPublic[] = accounts.map((a) => {
    const ownerUserId = String(a.user_id || '');
    const isOwn = isSameCanonicalUser(ownerUserId, userId);
    return {
      ownerUserId,
      ownerName: scope.memberNameById.get(ownerUserId) || a.full_name || `ID ${ownerUserId}`,
      vkUserId: String(a.vk_user_id || ''),
      fullName: a.full_name || [a.first_name, a.last_name].filter(Boolean).join(' ') || `VK #${a.vk_user_id}`,
      avatarUrl: a.avatar_url || '',
      isOwn,
      teamName: scope.teamName
    };
  });
  const teamInfo = {
    teamId: scope.teamId,
    teamName: scope.teamName,
    isTeamOwner: scope.isTeamOwner,
    memberCount: scope.teamId ? Math.max(1, new Set(scope.memberIds.map((id) => (id === '169262990' ? '16926299042' : id))).size) : 1
  };
  return { teamTargets, teamAccounts, teamInfo, ownRows: rows.filter((r) => isSameCanonicalUser(String(r.user_id || ''), userId)) };
}

// Connection status & targets + team VK channels (zero tokens exposed)
vkRouter.get('/status', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    const pubConfig = await getVkPublicConfig();
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }

    const [acc, teamPayload] = await Promise.all([
      getVkAccount(userId),
      loadTeamVkPayload(userId)
    ]);

    if (!acc) {
      res.json({
        ok: true,
        configured: pubConfig.configured,
        appId: pubConfig.appId,
        connected: false,
        account: null,
        targets: [],
        teamTargets: teamPayload.teamTargets,
        teamAccounts: teamPayload.teamAccounts,
        teamInfo: teamPayload.teamInfo,
        callbackUrl: 'https://iismm.ru/api/vk/callback'
      });
      return;
    }

    const ownTargets =
      teamPayload.ownRows.length > 0 ? teamPayload.ownRows : await listVkTargets(userId);
    res.json({
      ok: true,
      configured: pubConfig.configured,
      appId: pubConfig.appId,
      connected: true,
      account: toPublicVkAccount(acc),
      targets: await buildPublicTargetsWithConfirmCodes(ownTargets, {
        viewerUserId: userId,
        isTeamOwner: teamPayload.teamInfo.isTeamOwner,
        teamName: teamPayload.teamInfo.teamName
      }),
      teamTargets: teamPayload.teamTargets,
      teamAccounts: teamPayload.teamAccounts,
      teamInfo: teamPayload.teamInfo,
      callbackUrl: 'https://iismm.ru/api/vk/callback'
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка проверки статуса ВКонтакте'
    });
  }
});

// Lightweight list of own + team VK targets (communities & personal pages) for Channels, Posts & Scenarios
vkRouter.get('/team-targets', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }
    const { teamTargets, teamAccounts, teamInfo } = await loadTeamVkPayload(userId);
    res.json({
      ok: true,
      teamTargets,
      teamAccounts,
      teamInfo
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка загрузки командных площадок ВКонтакте'
    });
  }
});

// Sync personal page + administered communities
vkRouter.post('/targets/sync', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }

    const syncRes = await syncVkTargetsForUser(userId);
    const targets = await listVkTargets(userId);
    res.json({
      ok: true,
      ...syncRes,
      targets: await buildPublicTargetsWithConfirmCodes(targets)
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Не удалось обновить список сообществ'
    });
  }
});

// Manually add a VK community by link, screen name, or numeric ID
vkRouter.post('/targets/add-community', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }
    const input = String(req.body?.community || req.body?.url || '').trim();
    const added = await addVkCommunityByLink(userId, input);
    const targets = await listVkTargets(userId);
    res.json({
      ok: true,
      added,
      targets: await buildPublicTargetsWithConfirmCodes(targets)
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Не удалось добавить сообщество ВКонтакте'
    });
  }
});

// Remove a single VK community target from user's list
vkRouter.delete('/targets/:targetId', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }
    const targetId = String(req.params?.targetId || '').trim();
    if (!targetId) {
      res.status(400).json({ ok: false, error: 'Не указана площадка для удаления.' });
      return;
    }
    await deleteVkTargetById(userId, targetId);
    const targets = await listVkTargets(userId);
    res.json({
      ok: true,
      targets: await buildPublicTargetsWithConfirmCodes(targets)
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Не удалось удалить сообщество'
    });
  }
});

// Save multi-select publishing & crossposting settings (+ per-group Callback API confirmation code)
vkRouter.put('/targets/selection', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }

    const updates = Array.isArray(req.body?.targets) ? req.body.targets : [];
    const saved = await saveVkTargetsSelection(userId, updates);

    // Save per-group Callback API confirmation codes & per-target VK Stories settings
    for (const u of updates) {
      const target = saved.find((s) => s.id === String(u?.id));
      if (!target) continue;
      if (u?.confirmationCode !== undefined && target.target_type === 'group' && target.group_id) {
        await saveVkCallbackConfirmCode(String(target.group_id), String(u.confirmationCode || ''));
      }
      if (u?.storyConfig && typeof u.storyConfig === 'object') {
        await saveVkStoryConfigForTarget(target.id, u.storyConfig);
      }
    }

    res.json({
      ok: true,
      targets: await buildPublicTargetsWithConfirmCodes(saved)
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Не удалось сохранить выбор площадок'
    });
  }
});

// Publish post with optional photos/videos/docs to selected VK targets
vkRouter.post('/publish', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }

    const text = String(req.body?.text || '');
    const mediaUrls = Array.isArray(req.body?.mediaUrls)
      ? req.body.mediaUrls.map((u: unknown) => String(u || '').trim()).filter(Boolean)
      : [];
    const targetIds = Array.isArray(req.body?.targetIds)
      ? req.body.targetIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)
      : undefined;
    const videoTitle = req.body?.videoTitle ? String(req.body.videoTitle) : undefined;
    const publishDate = req.body?.publishDate ? Number(req.body.publishDate) : undefined;

    const result = await publishToVkTargets({
      userId,
      targetIds,
      text,
      mediaUrls,
      videoTitle,
      publishDate,
      source: req.body?.source || 'manual'
    });

    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка публикации во ВКонтакте'
    });
  }
});

// Disconnect VK account & remove synced targets
vkRouter.delete('/disconnect', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }
    await deleteVkAccount(userId);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка отвязки аккаунта ВКонтакте'
    });
  }
});

// Extract photos, videos/clips, and docs from VK wall_post_new attachments for TG crossposting
function extractVkPostMediaLinks(attachments: any[]): Array<{ url: string; label: string }> {
  if (!Array.isArray(attachments)) return [];
  const items: Array<{ url: string; label: string }> = [];
  let photoIdx = 0;
  for (const att of attachments) {
    if (att?.type === 'photo' && Array.isArray(att.photo?.sizes) && att.photo.sizes.length > 0) {
      const sorted = [...att.photo.sizes].sort(
        (a, b) => Number(b.width || 0) * Number(b.height || 0) - Number(a.width || 0) * Number(a.height || 0)
      );
      if (sorted[0]?.url) {
        photoIdx += 1;
        items.push({ url: String(sorted[0].url), label: `Фото ${photoIdx}` });
      }
    } else if (att?.type === 'video' && att.video?.id && att.video?.owner_id !== undefined) {
      const vUrl = `https://vk.com/video${att.video.owner_id}_${att.video.id}`;
      const vTitle = String(att.video.title || '').trim().slice(0, 60);
      items.push({ url: vUrl, label: vTitle ? `Видео: ${vTitle}` : 'Видео ВКонтакте' });
    } else if (att?.type === 'doc' && att.doc?.url) {
      const dTitle = String(att.doc.title || '').trim().slice(0, 60);
      items.push({ url: String(att.doc.url), label: dTitle ? `Документ: ${dTitle}` : 'Документ' });
    }
  }
  return items.slice(0, 8);
}

// Escape text for Telegram HTML mode
function escapeTgHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// VK Callback API webhook (must respond plain-text `ok` immediately)
vkRouter.post('/callback', async (req: Request, res: Response) => {
  const event = req.body || {};
  const eventType = String(event?.type || '').trim();
  const groupId = String(event?.group_id || '').trim();
  const incomingSecret = String(event?.secret || '').trim();

  if (eventType === 'confirmation') {
    try {
      const pub = await getVkPublicConfig();
      // Optionally look up per-group confirmation code from app_settings if configured
      const { pgQuery } = await import('../pg/client/pgHttpClient');
      const r = await pgQuery<{ setting_value: string }>(
        `SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1`,
        [`vk_callback_confirm_${groupId}`]
      );
      const specific = String(r.rows?.[0]?.setting_value || '').trim();
      if (specific) {
        res.status(200).type('text/plain').send(specific);
        return;
      }
      const rGlobal = await pgQuery<{ setting_value: string }>(
        `SELECT setting_value FROM app_settings WHERE setting_key = 'vk_callback_confirmation_code' LIMIT 1`
      );
      const globalCode = String(rGlobal.rows?.[0]?.setting_value || '').trim();
      res.status(200).type('text/plain').send(globalCode || (pub.configured ? 'ok' : ''));
    } catch {
      res.status(200).type('text/plain').send('ok');
    }
    return;
  }

  // Always acknowledge quickly so VK does not retry/disable the webhook
  res.status(200).type('text/plain').send('ok');

  if (eventType !== 'wall_post_new' || !groupId) return;

  void (async () => {
    try {
      const postObj = event?.object || {};
      const vkPostId = String(postObj?.id || '').trim();
      const ownerId = String(postObj?.owner_id || `-${groupId}`).trim();
      const rawText = String(postObj?.text || '').trim();
      if (!vkPostId || (!rawText && !Array.isArray(postObj?.attachments))) return;

      const targets = await findVkTargetsByGroupId(groupId);
      const legacyHash = rawText ? sha256Hex(rawText.slice(0, 500)) : '';
      const canonicalHash = computeCanonicalContentHash(rawText);
      const contentHash = canonicalHash || legacyHash;
      const dedupHashes = [canonicalHash, legacyHash].filter(Boolean);

      for (const target of targets) {
        if (Number(target.crosspost_vk_to_tg || 0) !== 1) continue;
        const tgChatId = String(target.tg_channel_id || '').trim();
        if (!tgChatId) continue;

        // Verify callback secret in constant time when stored on the target
        if (target.callback_secret && !safeEqualHex(incomingSecret, target.callback_secret)) {
          continue;
        }

        // Loop protection: skip posts originally bridged from TG->VK or already forwarded (72h, any account)
        const alreadyLinked = await hasCrosspostLink(ownerId, vkPostId, dedupHashes);
        if (alreadyLinked) continue;

        // Cross-account posts table protection: skip if identical post already exists in DB posts
        if (canonicalHash) {
          const existingPost = await findExistingDuplicatePost({
            text: rawText,
            checkAllAccounts: true,
            lookbackHours: 72
          }).catch(() => null);
          if (existingPost) continue;
        }

        const postUrl = `https://vk.com/wall${ownerId}_${vkPostId}`;
        const mediaLinks = extractVkPostMediaLinks(postObj?.attachments || []);
        const { stripVkMarkupToText } = await import('./media/vkTextSanitizer');
        const cleanedText = rawText ? stripVkMarkupToText(rawText) : '';
        const tgParts: string[] = [];
        if (cleanedText) tgParts.push(escapeTgHtml(cleanedText.slice(0, 3400)));
        if (mediaLinks.length > 0) {
          tgParts.push(
            mediaLinks.map((m) => `<a href="${escapeHtml(m.url)}">${escapeTgHtml(m.label)}</a>`).join(' · ')
          );
        }
        tgParts.push(`<a href="${escapeHtml(postUrl)}">Открыть пост во ВКонтакте</a>`);

        const sent = await sendTelegramMessage({
          chatId: tgChatId,
          text: tgParts.join('\n\n'),
          parseMode: 'HTML'
        });

        if (sent.ok) {
          await recordCrosspostLink({
            userId: target.user_id,
            targetOwnerId: ownerId,
            vkPostId,
            tgChatId,
            tgMessageId: String(sent.result?.message_id || ''),
            direction: 'vk_to_tg',
            contentHash
          });
        }
      }
    } catch (err) {
      console.warn('[VK Callback] Async VK->TG forward error:', err instanceof Error ? err.message : String(err));
    }
  })();
});

// Live read-only verification of actually granted VK API scopes for the linked user
vkRouter.get('/scopes/verify', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }
    const acc = await getVkAccount(userId);
    if (!acc) {
      res.status(404).json({ ok: false, error: 'Аккаунт ВКонтакте ещё не привязан.' });
      return;
    }

    const checks: Array<{ key: string; method: string; params?: Record<string, any> }> = [
      { key: 'groups', method: 'groups.get', params: { filter: 'admin,editor', count: 5 } },
      { key: 'wall', method: 'wall.get', params: { count: 1 } },
      { key: 'photos', method: 'photos.getAlbums', params: { count: 1 } },
      { key: 'video', method: 'video.get', params: { count: 1 } },
      { key: 'docs', method: 'docs.get', params: { count: 1 } },
      { key: 'friends', method: 'friends.get', params: { count: 1 } },
      { key: 'stories', method: 'stories.get', params: {} },
      { key: 'status', method: 'status.get', params: {} },
      { key: 'notes', method: 'notes.get', params: { count: 1 } },
      { key: 'notifications', method: 'notifications.get', params: { count: 1 } }
    ];

    const results: Array<{ key: string; method: string; ok: boolean; errorCode?: number; error?: string }> = [];
    for (const c of checks) {
      try {
        await vkApiCall(userId, c.method, c.params || {}, 'GET');
        results.push({ key: c.key, method: c.method, ok: true });
      } catch (err: any) {
        results.push({
          key: c.key,
          method: c.method,
          ok: false,
          errorCode: Number(err?.code || 0) || undefined,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }

    res.json({
      ok: true,
      vkUserId: acc.vk_user_id,
      grantedScopeHeader: acc.scopes,
      results
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка проверки доступов ВКонтакте'
    });
  }
});
