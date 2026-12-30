import { Router } from 'express';
import {
  createUserInfopovod,
  deleteUserInfopovod,
  getNativeAdRuleEnabled,
  listUserInfopovods,
  seedDefaultInfopovodsForUser,
  setNativeAdRuleEnabled,
  updateUserInfopovod
} from './infopovodService';
import {
  getActiveInfopovods,
  getTodayDateIsoMsk
} from '../../shared/infopovods/infopovodPromptHelper';

function resolveUserId(req: any): string {
  const raw =
    req.query?.userId ||
    req.body?.userId ||
    req.headers?.['x-user-id'] ||
    '';
  return String(raw || '').trim();
}

export function registerInfopovodRoutes(apiRouter: Router): void {
  apiRouter.get('/infopovods', async (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    try {
      const userId = resolveUserId(req);
      if (!userId) {
        return res.status(400).json({ success: false, error: 'Не указан userId' });
      }
      const todayIso = getTodayDateIsoMsk();
      const [items, nativeAdNoCtaEnabled] = await Promise.all([
        listUserInfopovods(userId, { autoSeed: true }),
        getNativeAdRuleEnabled(userId)
      ]);
      const active = getActiveInfopovods(items, todayIso);
      return res.json({ success: true, todayIso, items, active, nativeAdNoCtaEnabled });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Ошибка загрузки инфоповодов' });
    }
  });

  apiRouter.put('/infopovods/settings', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const userId = resolveUserId(req);
      if (!userId) {
        return res.status(400).json({ success: false, error: 'Не указан userId' });
      }
      const enabled = Boolean(req.body?.nativeAdNoCtaEnabled);
      const saved = await setNativeAdRuleEnabled(userId, enabled);
      return res.json({ success: true, nativeAdNoCtaEnabled: saved });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Ошибка сохранения настройки' });
    }
  });

  apiRouter.post('/infopovods', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const userId = resolveUserId(req);
      if (!userId) {
        return res.status(400).json({ success: false, error: 'Не указан userId' });
      }
      const created = await createUserInfopovod({
        userId,
        title: req.body?.title,
        description: req.body?.description,
        startDate: req.body?.startDate,
        endDate: req.body?.endDate,
        recurrence: req.body?.recurrence,
        recurrenceDays: req.body?.recurrenceDays,
        enabled: req.body?.enabled
      });
      const items = await listUserInfopovods(userId, { autoSeed: false });
      const todayIso = getTodayDateIsoMsk();
      return res.json({
        success: true,
        item: created,
        items,
        active: getActiveInfopovods(items, todayIso),
        todayIso
      });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Ошибка создания инфоповода' });
    }
  });

  apiRouter.put('/infopovods/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const userId = resolveUserId(req);
      if (!userId) {
        return res.status(400).json({ success: false, error: 'Не указан userId' });
      }
      const updated = await updateUserInfopovod(req.params.id, userId, {
        title: req.body?.title,
        description: req.body?.description,
        startDate: req.body?.startDate,
        endDate: req.body?.endDate,
        recurrence: req.body?.recurrence,
        recurrenceDays: req.body?.recurrenceDays,
        enabled: req.body?.enabled
      });
      const items = await listUserInfopovods(userId, { autoSeed: false });
      const todayIso = getTodayDateIsoMsk();
      return res.json({
        success: true,
        item: updated,
        items,
        active: getActiveInfopovods(items, todayIso),
        todayIso
      });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Ошибка обновления инфоповода' });
    }
  });

  apiRouter.delete('/infopovods/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const userId = resolveUserId(req);
      if (!userId) {
        return res.status(400).json({ success: false, error: 'Не указан userId' });
      }
      await deleteUserInfopovod(req.params.id, userId);
      const items = await listUserInfopovods(userId, { autoSeed: false });
      const todayIso = getTodayDateIsoMsk();
      return res.json({
        success: true,
        items,
        active: getActiveInfopovods(items, todayIso),
        todayIso
      });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Ошибка удаления инфоповода' });
    }
  });

  apiRouter.post('/infopovods/reset-defaults', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const userId = resolveUserId(req);
      if (!userId) {
        return res.status(400).json({ success: false, error: 'Не указан userId' });
      }
      const items = await seedDefaultInfopovodsForUser(userId);
      const todayIso = getTodayDateIsoMsk();
      return res.json({
        success: true,
        items,
        active: getActiveInfopovods(items, todayIso),
        todayIso
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Ошибка восстановления праздников РФ' });
    }
  });
}
