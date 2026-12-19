import type { Request, Response, Router } from 'express';
import { PRIMARY_PROTALK_DB_URL, MIRROR_PROTALK_DB_URL, PROTALK_DB_CONFIG } from '../client/protalkConfig';
import { refreshAllTablesCacheFromCloud, refreshTableCacheFromCloud } from '../cache/pgMemAdapter';
import { flushPendingPgWrites } from '../cache/pgWriteQueue';
import {
  type MirrorOutboxEvent,
  getOrInitMirrorSyncSecret,
  probeHostReachability
} from './mirrorConfig';
import { applyMirrorEventsOnHost, bootstrapMirrorSnapshot } from './mirrorApplier';
import { ensureMirrorEdgeAndCronOnPrimary, ensureMirrorInfrastructureOnHost } from './mirrorTriggers';
import { getMirrorSyncStatusSnapshot, runMirrorSyncCycle } from './mirrorRelayWorker';

/**
 * Registers PostgreSQL bidirectional mirror diagnostics, bootstrap, sync, and webhook ingest routes.
 */
export function registerPostgresMirrorRoutes(router: Router): void {
  router.get('/admin/mirror/status', async (_req: Request, res: Response) => {
    try {
      const status = await getMirrorSyncStatusSnapshot();
      res.json({ success: true, ...status });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка статуса зеркалирования' });
    }
  });

  router.post('/admin/mirror/sync-now', async (req: Request, res: Response) => {
    try {
      await flushPendingPgWrites(10000);
      const batchLimit = Math.min(200, Math.max(10, Number(req.body?.batchLimit) || 80));
      const result = await runMirrorSyncCycle({ refreshLocalCache: true, batchLimit });
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка синхронизации зеркала' });
    }
  });

  router.post('/admin/mirror/bootstrap', async (req: Request, res: Response) => {
    try {
      await flushPendingPgWrites(10000);
      const direction = req.body?.direction === 'db2_to_db1' ? 'db2_to_db1' : 'db1_to_db2';
      const sourceUrl = direction === 'db2_to_db1' ? MIRROR_PROTALK_DB_URL : PRIMARY_PROTALK_DB_URL;
      const targetUrl = direction === 'db2_to_db1' ? PRIMARY_PROTALK_DB_URL : MIRROR_PROTALK_DB_URL;

      const [srcProbe, dstProbe] = await Promise.all([
        probeHostReachability(sourceUrl, 6000),
        probeHostReachability(targetUrl, 6000)
      ]);
      if (!srcProbe.reachable) {
        return res.status(502).json({
          success: false,
          error: `Источник ${sourceUrl} недоступен с текущего сервера: ${srcProbe.error || 'timeout'}`
        });
      }
      if (!dstProbe.reachable) {
        return res.status(502).json({
          success: false,
          error: `Приёмник ${targetUrl} недоступен с текущего сервера: ${dstProbe.error || 'timeout'}`
        });
      }

      const summary = await bootstrapMirrorSnapshot(sourceUrl, targetUrl, {
        tables: Array.isArray(req.body?.tables) ? req.body.tables : undefined,
        replaceExisting: Boolean(req.body?.replaceExisting)
      });
      const edgeRes = await ensureMirrorEdgeAndCronOnPrimary().catch((e: any) => ({
        edgeDeployed: false,
        cronUpserted: false,
        error: e?.message || String(e)
      }));

      if (targetUrl === PROTALK_DB_CONFIG.baseUrl) {
        await refreshAllTablesCacheFromCloud().catch(() => null);
      }

      res.json({
        success: summary.success,
        ...summary,
        edgeRelay: edgeRes
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка первичной миграции зеркала' });
    }
  });

  router.post('/admin/mirror/setup-infra', async (_req: Request, res: Response) => {
    try {
      const activeRes = await ensureMirrorInfrastructureOnHost(PROTALK_DB_CONFIG.baseUrl);
      const peerRes = await ensureMirrorInfrastructureOnHost(PROTALK_DB_CONFIG.mirrorBaseUrl).catch((e: any) => ({
        error: e?.message || String(e)
      }));
      const edgeRes = await ensureMirrorEdgeAndCronOnPrimary().catch((e: any) => ({
        error: e?.message || String(e)
      }));
      res.json({
        success: true,
        activeNode: PROTALK_DB_CONFIG.nodeId,
        active: activeRes,
        peer: peerRes,
        edgeRelay: edgeRes
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка установки триггеров зеркалирования' });
    }
  });

  router.post('/mirror/ingest', async (req: Request, res: Response) => {
    try {
      const providedSecret = String(req.headers['x-mirror-secret'] || req.body?.secret || '').trim();
      const expectedSecret = await getOrInitMirrorSyncSecret(PROTALK_DB_CONFIG.baseUrl);
      if (!providedSecret || providedSecret !== expectedSecret) {
        return res.status(401).json({ success: false, error: 'Unauthorized mirror ingest request' });
      }

      const events: MirrorOutboxEvent[] = Array.isArray(req.body?.events) ? req.body.events : [];
      if (events.length === 0) {
        return res.json({ success: true, applied: 0, skipped: 0, errors: [] });
      }

      const result = await applyMirrorEventsOnHost(PROTALK_DB_CONFIG.baseUrl, events);
      for (const tbl of result.touchedTables) {
        await refreshTableCacheFromCloud(tbl).catch(() => null);
      }
      res.json({ success: result.errors.length === 0, ...result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка приёма событий зеркалирования' });
    }
  });
}
