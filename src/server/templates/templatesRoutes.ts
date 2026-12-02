import type { Express, Request, Response } from 'express';
import {
  deleteTemplateInDb,
  getTemplateByIdFromDb,
  listTemplatesFromDb,
  upsertTemplateInDb
} from './templatesRepo';
import { recordTemplateExampleFromGeneration } from './templateExampleTracker';
import type { TemplateCategory } from '../../shared/humanPrompts/postAndStructureTemplates';

export function registerTemplatesRoutes(app: Express): void {
  app.get('/api/templates', async (req: Request, res: Response) => {
    try {
      const category = String(req.query.category || '').trim() as TemplateCategory | '';
      const userId = String(req.query.userId || req.headers['x-user-id'] || '').trim();
      const templates = await listTemplatesFromDb({
        category: category || undefined,
        userId: userId || undefined
      });
      res.json({ success: true, templates });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка загрузки шаблонов' });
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
      const body = req.body || {};
      const title = String(body.title ?? existing.title).trim();
      const prompt = String(body.prompt ?? existing.prompt).trim();
      const saved = await upsertTemplateInDb({
        id: targetId,
        category: (String(body.category || existing.category) as TemplateCategory),
        userId: String(body.userId || existing.userId || req.headers['x-user-id'] || 'global'),
        title,
        description: String(body.description ?? body.desc ?? existing.description ?? ''),
        prompt,
        configJson:
          body.configJson && typeof body.configJson === 'object'
            ? body.configJson
            : existing.configJson,
        isPublic: body.isPublic !== undefined ? body.isPublic !== false : existing.isPublic,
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
