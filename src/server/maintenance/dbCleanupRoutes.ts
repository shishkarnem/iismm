import { Router } from 'express';
import { getLastDbCleanupReport, runPeriodicDbCleanup } from './dbCleanupService';

export function registerDbCleanupRoutes(apiRouter: Router): void {
  apiRouter.get('/admin/db-cleanup/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      success: true,
      lastReport: getLastDbCleanupReport()
    });
  });

  apiRouter.post('/admin/db-cleanup/run', async (req, res) => {
    try {
      const dryRun = Boolean(req.body?.dryRun);
      const retentionHours = Number(req.body?.outboxRetentionHours || 24);
      const report = await runPeriodicDbCleanup({
        dryRun,
        outboxRetentionHours: Number.isFinite(retentionHours) && retentionHours >= 1 ? retentionHours : 24
      });
      res.json({ success: true, report });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка очистки базы данных' });
    }
  });
}
