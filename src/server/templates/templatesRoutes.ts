import type { Express, Request, Response } from 'express';
import {
  deleteTemplateInDb,
  getTemplateByIdFromDb,
  listTemplatesFromDb,
  upsertTemplateInDb
} from './templatesRepo';
import { recordTemplateExampleFromGeneration } from './templateExampleTracker';
import { getPgDB, getUserFromPg, normalizeUserId } from '../db/postgres';
import { DB } from '../db';
import { pgQuery } from '../pg/client/pgHttpClient';
import {
  ensureAndRunAllTemplateScenariosForRestreamsav,
  getTemplateExamplesBatchStatus
} from '../scenarios/runners/seedAllTemplateScenarios';
import type { TemplateCategory } from '../../shared/humanPrompts/postAndStructureTemplates';

const PRIMARY_ADMIN_IDS = new Set(['16926299042', '169262990']);
const PRIMARY_ADMIN_EMAILS = new Set(['airoborent@gmail.com', 'shishkarnem@gmail.com']);

async function isActorAdmin(req: Request): Promise<{ isAdmin: boolean; userId: string }> {
  await getPgDB().catch(() => null);
  const rawUid = String(
    req.headers['x-user-id'] || req.body?.userId || req.query?.userId || ''
  ).trim();
  const rawEmail = String(
    req.headers['x-user-email'] || req.body?.userEmail || req.query?.userEmail || ''
  )
    .trim()
    .toLowerCase();
  const normUid = rawUid ? normalizeUserId(rawUid) : '';

  if (
    PRIMARY_ADMIN_IDS.has(normUid) ||
    PRIMARY_ADMIN_IDS.has(rawUid) ||
    (rawEmail && PRIMARY_ADMIN_EMAILS.has(rawEmail))
  ) {
    return { isAdmin: true, userId: normUid || '16926299042' };
  }

  const pgUser = normUid ? getUserFromPg(normUid) : null;
  const memUser =
    (normUid ? DB.getUserById(normUid) : null) ||
    (rawUid ? DB.getUserById(rawUid) : null) ||
    (rawEmail ? DB.getUsers().find((u) => String(u.email || '').toLowerCase() === rawEmail) : null);

  const email = String(pgUser?.email || memUser?.email || '').trim().toLowerCase();
  const role = String(pgUser?.role || memUser?.role || '').trim().toLowerCase();
  if (
    (email && PRIMARY_ADMIN_EMAILS.has(email)) ||
    role === 'admin' ||
    role === 'superadmin'
  ) {
    return { isAdmin: true, userId: normUid || String(pgUser?.id || memUser?.id || '') };
  }

  if (normUid || rawEmail) {
    try {
      const cloudRes = await pgQuery<{ id?: string; email?: string; role?: string }>(
        `SELECT id, email, role FROM users WHERE id = $1 OR LOWER(COALESCE(email, '')) = $2 LIMIT 1`,
        [normUid || rawUid, rawEmail],
        { safeMode: true }
      );
      const c = cloudRes?.rows?.[0];
      const cEmail = String(c?.email || '').trim().toLowerCase();
      const cRole = String(c?.role || '').trim().toLowerCase();
      if (
        (cEmail && PRIMARY_ADMIN_EMAILS.has(cEmail)) ||
        cRole === 'admin' ||
        cRole === 'superadmin'
      ) {
        return { isAdmin: true, userId: String(c?.id || normUid || '') };
      }
    } catch {}
  }

  return { isAdmin: false, userId: normUid || rawUid };
}

export function registerTemplatesRoutes(app: Express): void {
  app.get('/api/templates', async (req: Request, res: Response) => {
    try {
      const category = String(req.query.category || '').trim() as TemplateCategory | '';
      const userId = String(req.query.userId || req.headers['x-user-id'] || '').trim();
      const rawScope = String(req.query.scope || 'all').trim();
      const scope =
        rawScope === 'public' || rawScope === 'mine' ? rawScope : 'all';
      const templates = await listTemplatesFromDb({
        category: category || undefined,
        userId: userId || undefined,
        scope
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, templates });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка загрузки шаблонов' });
    }
  });

  app.get('/api/templates/run-examples/status', async (_req: Request, res: Response) => {
    res.json({ success: true, status: getTemplateExamplesBatchStatus() });
  });

  app.post('/api/templates/run-examples', async (req: Request, res: Response) => {
    try {
      const actor = await isActorAdmin(req);
      if (!actor.isAdmin) {
        res.status(403).json({
          success: false,
          error: 'Тестовый прогон шаблонов на @restreamsav доступен только администратору'
        });
        return;
      }

      const targetTemplateId = req.body?.templateId ? String(req.body.templateId).trim() : undefined;
      const forceRerunAll = Boolean(req.body?.forceRerunAll);

      if (targetTemplateId) {
        const result = await ensureAndRunAllTemplateScenariosForRestreamsav({
          runMissingTests: true,
          forceRerunAll: true,
          targetTemplateId
        });
        res.json({ success: true, status: result });
        return;
      }

      const currentStatus = getTemplateExamplesBatchStatus();
      if (!currentStatus.running) {
        void ensureAndRunAllTemplateScenariosForRestreamsav({
          runMissingTests: true,
          forceRerunAll
        }).catch((err) => {
          console.warn('[TemplatesRunExamples] Background error:', err?.message || err);
        });
      }

      res.json({
        success: true,
        started: true,
        status: getTemplateExamplesBatchStatus()
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка запуска тестов шаблонов' });
    }
  });

  app.get('/api/templates/:id', async (req: Request, res: Response) => {
    try {
      const tpl = await getTemplateByIdFromDb(String(req.params.id || ''));
      if (!tpl) {
        res.status(404).json({ error: 'Шаблон не найден' });
        return;
      }
      res.json({ success: true, template: tpl });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка получения шаблона' });
    }
  });

  app.post('/api/templates', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const title = String(body.title || '').trim();
      const prompt = String(body.prompt || '').trim();
      if (!title) {
        res.status(400).json({ error: 'Название шаблона не может быть пустым' });
        return;
      }
      if (!prompt) {
        res.status(400).json({ error: 'Инструкция (промпт) шаблона не может быть пустой' });
        return;
      }
      const saved = await upsertTemplateInDb({
        id: body.id ? String(body.id) : undefined,
        category: (String(body.category || 'post_style') as TemplateCategory),
        userId: String(body.userId || req.headers['x-user-id'] || 'global'),
        title,
        description: String(body.description || body.desc || ''),
        prompt,
        configJson: body.configJson && typeof body.configJson === 'object' ? body.configJson : undefined,
        isPublic: body.isPublic !== false,
        isSystem: false,
        exampleText: typeof body.exampleText === 'string' ? body.exampleText : undefined,
        exampleMediaUrls: Array.isArray(body.exampleMediaUrls) ? body.exampleMediaUrls : undefined,
        channelId: body.channelId ? String(body.channelId) : undefined,
        sortOrder: body.sortOrder !== undefined ? Number(body.sortOrder) : undefined
      });
      res.json({ success: true, template: saved });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка сохранения шаблона' });
    }
  });

  app.put('/api/templates/:id', async (req: Request, res: Response) => {
    try {
      const targetId = String(req.params.id || '').trim();
      const existing = await getTemplateByIdFromDb(targetId);
      if (!existing) {
        res.status(404).json({ error: 'Шаблон не найден' });
        return;
      }

      const actor = await isActorAdmin(req);
      if (existing.isSystem && !actor.isAdmin) {
        res.status(403).json({
          error: 'Системный шаблон могут редактировать только администраторы — создайте свой на его основе'
        });
        return;
      }
      if (
        !existing.isSystem &&
        !actor.isAdmin &&
        existing.userId &&
        existing.userId !== 'global' &&
        actor.userId &&
        existing.userId !== actor.userId
      ) {
        res.status(403).json({ error: 'Нет прав на редактирование чужого личного шаблона' });
        return;
      }

      const body = req.body || {};
      const title = String(body.title ?? existing.title).trim();
      const prompt = String(body.prompt ?? existing.prompt).trim();
      const saved = await upsertTemplateInDb({
        id: targetId,
        category: (String(body.category || existing.category) as TemplateCategory),
        userId: existing.isSystem
          ? existing.userId || 'system'
          : String(body.userId || existing.userId || req.headers['x-user-id'] || 'global'),
        title,
        description: String(body.description ?? body.desc ?? existing.description ?? ''),
        prompt,
        configJson:
          body.configJson && typeof body.configJson === 'object'
            ? { ...(existing.configJson || {}), ...body.configJson }
            : existing.configJson,
        isPublic: existing.isSystem
          ? true
          : body.isPublic !== undefined
          ? body.isPublic !== false
          : existing.isPublic,
        isSystem: existing.isSystem,
        exampleText:
          body.exampleText !== undefined ? String(body.exampleText) : undefined,
        exampleMediaUrls: Array.isArray(body.exampleMediaUrls)
          ? body.exampleMediaUrls
          : undefined,
        channelId: body.channelId !== undefined ? String(body.channelId) : existing.channelId,
        sortOrder: body.sortOrder !== undefined ? Number(body.sortOrder) : existing.sortOrder
      });
      res.json({ success: true, template: saved });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка обновления шаблона' });
    }
  });

  app.post('/api/templates/:id/example', async (req: Request, res: Response) => {
    try {
      const targetId = String(req.params.id || '').trim();
      const body = req.body || {};
      await recordTemplateExampleFromGeneration({
        templateIds: [targetId],
        text: typeof body.exampleText === 'string' ? body.exampleText : body.text,
        mediaUrls: Array.isArray(body.exampleMediaUrls)
          ? body.exampleMediaUrls
          : Array.isArray(body.mediaUrls)
          ? body.mediaUrls
          : undefined,
        forceOverwrite: true
      });
      const updated = await getTemplateByIdFromDb(targetId);
      res.json({ success: true, template: updated });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка обновления примера шаблона' });
    }
  });

  app.delete('/api/templates/:id', async (req: Request, res: Response) => {
    try {
      const userId = String(req.query.userId || req.headers['x-user-id'] || '').trim();
      await deleteTemplateInDb(String(req.params.id || ''), userId || undefined);
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Ошибка удаления шаблона' });
    }
  });
}
