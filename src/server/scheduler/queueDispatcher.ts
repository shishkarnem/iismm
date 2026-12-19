import { DB } from '../db';
import { flushPendingPgWrites, getPgDB, pgQuery, savePgDB } from '../db/postgres';
import { getScenarioByIdFromDb, upsertScenarioInDb } from '../db/sceneriesTable';
import {
  isOneOffScheduleFrequency,
  isPublishedPostStatus
} from '../domains/posts/postStatusHelpers';
import { computeNextRunTimestamp } from '../cronWorker';
import {
  computeScenarioNextRunFromTrigger,
  computeScenarioSlotKey,
  parseSqlTimestampMs,
  reconcileScenarioCronsInDb
} from '../scenarios/scenarioScheduleCalc';
import { markDueOnceRulesCompletedOnScenario } from '../scenarios/schedule/multiScheduleEngine';
import { isPostRecentlyPublished } from '../telegram/publishDedupGuard';
import { isScenarioPausedNow } from '../../shared/scenarios/pauseScheduleHelpers';
import { processAutoResumePausedScenarios } from '../scenarios/schedule/scenarioPauseService';
import { enqueueScheduledJob } from './jobQueueRepo';

const DISPATCHER_BOOT_MS = Date.now();
const PREBOOT_CATCHUP_GRACE_MS = 10 * 60 * 1000;
const MAX_ENQUEUE_LATENESS_MS = 15 * 60 * 1000;

let isBackgroundBackupRunning = false;
let isBackgroundTariffsRunning = false;

export interface DispatchSummary {
  enqueuedScenarios: number;
  enqueuedPosts: number;
  enqueuedPubs: number;
}

async function enqueueScenarioCronRow(
  cronRow: any,
  db: any
): Promise<boolean> {
  const cronId = String(cronRow?.id || '');
  const itemId = String(cronRow?.item_id || '').trim();

  if (itemId === 'sys_scenarios_runner' || cronId === 'cron_scenarios_runner') {
    reconcileScenarioCronsInDb(db);
    const nextCheck = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    db.run(
      "UPDATE cron SET last_run = datetime('now'), next_run = ?, status = 'active' WHERE id = ?",
      [nextCheck, cronId]
    );
    savePgDB();
    return false;
  }

  if (!itemId) return false;

  const scen =
    getScenarioByIdFromDb(db, itemId) ||
    DB.getScenarios().find((s) => s.id === itemId);

  if (!scen || isScenarioPausedNow(scen)) {
    db.run("UPDATE cron SET status = 'paused' WHERE id = ?", [cronId]);
    savePgDB();
    return false;
  }

  const now = new Date();
  const nowMs = now.getTime();
  const scheduledMs = parseSqlTimestampMs(cronRow?.next_run);
  const futureCalc = computeScenarioNextRunFromTrigger(
    scen,
    new Date(nowMs + 65 * 1000)
  );

  if (!futureCalc.hasScheduleTrigger) {
    db.run("UPDATE cron SET status = 'paused', next_run = NULL WHERE id = ?", [cronId]);
    savePgDB();
    return false;
  }

  if (futureCalc.isCompletedOnce) {
    db.run("UPDATE cron SET status = 'completed', next_run = NULL WHERE id = ?", [cronId]);
    upsertScenarioInDb(db, {
      ...scen,
      enabled: false,
      isSent: true,
      lastRunSlot: 'once',
      lastStatus: 'completed',
      nextRunAt: null
    });
    savePgDB();
    return false;
  }

  // Staleness & pre-boot check applies ONLY at enqueue time, allowing a safe 10m restart catch-up window!
  if (
    !scheduledMs ||
    scheduledMs < DISPATCHER_BOOT_MS - PREBOOT_CATCHUP_GRACE_MS ||
    nowMs - scheduledMs > MAX_ENQUEUE_LATENESS_MS
  ) {
    db.run(
      "UPDATE cron SET next_run = ?, status = 'active' WHERE id = ?",
      [futureCalc.nextRunIso, cronId]
    );
    upsertScenarioInDb(db, {
      ...scen,
      nextRunAt: futureCalc.nextRunIso
    });
    savePgDB();
    console.log(
      `[QueueDispatcher] Skipped pre-boot/stale scenario "${scen.name}" (${itemId}); next run -> ${futureCalc.nextRunIso}`
    );
    return false;
  }

  const slotKey = computeScenarioSlotKey(scen, new Date(scheduledMs));
  if (scen.lastRunSlot && scen.lastRunSlot === slotKey) {
    db.run(
      "UPDATE cron SET next_run = ?, status = 'active' WHERE id = ?",
      [futureCalc.nextRunIso, cronId]
    );
    upsertScenarioInDb(db, {
      ...scen,
      lastRunSlot: slotKey,
      nextRunAt: futureCalc.nextRunIso
    });
    savePgDB();
    return false;
  }

  const scenAfterOnceMark = markDueOnceRulesCompletedOnScenario(scen, new Date(scheduledMs));
  const postOnceCalc = computeScenarioNextRunFromTrigger(
    scenAfterOnceMark,
    new Date(nowMs + 65 * 1000)
  );

  const startedIso = now.toISOString();
  const allDoneOnce = postOnceCalc.isCompletedOnce || futureCalc.isOnce;
  const postRunCronStatus = allDoneOnce ? 'completed' : 'active';
  const postRunNextIso = allDoneOnce ? null : postOnceCalc.nextRunIso;

  // Atomic Cloud PG slot claim so multiple instances or duplicate ticks cannot enqueue twice
  try {
    const claimRes = await pgQuery<{ id: string }>(
      `UPDATE sceneries
       SET last_run_slot = $1, next_run_at = $2, last_run_at = $3
       WHERE id = $4 AND (last_run_slot IS NULL OR last_run_slot <> $1)
       RETURNING id`,
      [slotKey, postRunNextIso, startedIso, itemId],
      { safeMode: false, retries: 1 }
    );
    if (claimRes.rows.length === 0) {
      const existsRes = await pgQuery<{ id: string }>(
        'SELECT id FROM sceneries WHERE id = $1 LIMIT 1',
        [itemId],
        { safeMode: false, retries: 1 }
      );
      if (existsRes.rows.length > 0) {
        db.run('UPDATE cron SET next_run = ?, status = ? WHERE id = ?', [
          postRunNextIso,
          postRunCronStatus,
          cronId
        ]);
        upsertScenarioInDb(db, {
          ...scenAfterOnceMark,
          lastRunSlot: slotKey,
          nextRunAt: postRunNextIso
        });
        savePgDB();
        return false;
      }
    }
  } catch (claimErr: any) {
    console.warn(`[QueueDispatcher] PG slot claim warning (${itemId}):`, claimErr?.message);
  }

  db.run(
    'UPDATE cron SET last_run = ?, next_run = ?, status = ? WHERE id = ?',
    [startedIso, postRunNextIso, postRunCronStatus, cronId]
  );
  upsertScenarioInDb(db, {
    ...scenAfterOnceMark,
    enabled: allDoneOnce ? false : scenAfterOnceMark.enabled,
    lastRunAt: startedIso,
    lastRunSlot: slotKey,
    schedule: postOnceCalc.humanSchedule || futureCalc.humanSchedule,
    nextRunAt: postRunNextIso,
    lastStatus: 'queued'
  });
  try {
    DB.updateScenario(itemId, {
      enabled: allDoneOnce ? false : scenAfterOnceMark.enabled,
      lastRunAt: startedIso,
      lastRunSlot: slotKey,
      schedule: postOnceCalc.humanSchedule || futureCalc.humanSchedule,
      nextRunAt: postRunNextIso || undefined,
      lastStatus: 'queued'
    });
  } catch {}
  savePgDB();

  const runId = `run_scen_${itemId}_${slotKey}`;
  const enq = await enqueueScheduledJob({
    jobType: 'scenario',
    entityId: itemId,
    cronId,
    userId: String(scen.userId || ''),
    slotKey,
    runId,
    scheduledForIso: new Date(scheduledMs).toISOString(),
    priority: 10,
    maxAttempts: 1,
    payload: {
      scheduledSlotKey: slotKey,
      nextRunIsoAfter: postRunNextIso,
      scenarioName: scen.name || 'Сценарий'
    }
  });

  return enq.inserted;
}

async function enqueuePostCronRow(cronRow: any, db: any): Promise<boolean> {
  const cronId = String(cronRow?.id || '');
  const postId = String(cronRow?.item_id || '').trim();

  if (
    !postId ||
    postId.startsWith('pub_cron_') ||
    postId.startsWith('pub_') ||
    postId.startsWith('sched_') ||
    postId.startsWith('blog_') ||
    /^\d{12,}$/.test(postId)
  ) {
    try {
      db.run('DELETE FROM cron WHERE id = ?', [cronId]);
      savePgDB();
    } catch {}
    return false;
  }

  const post = DB.getDayRequests().find((p) => String(p.id) === postId);
  if (!post) {
    db.run("UPDATE cron SET status = 'error_not_found' WHERE id = ?", [cronId]);
    savePgDB();
    return false;
  }

  const schedule: any = post.triggerSchedule || {};
  const postStatusLower = String(post.status || '').toLowerCase().trim();
  const isFailedOneOff =
    (postStatusLower === 'ошибка' || postStatusLower === 'failed' || postStatusLower === 'error') &&
    isOneOffScheduleFrequency(schedule.frequency);
  const alreadyFinishedOneOff =
    (isPublishedPostStatus(post.status) || isFailedOneOff) && isOneOffScheduleFrequency(schedule.frequency);

  if (schedule.enabled !== true || alreadyFinishedOneOff) {
    db.run("UPDATE cron SET status = 'paused' WHERE id = ?", [cronId]);
    savePgDB();
    return false;
  }

  const { nextRunIso, isCompleted } = computeNextRunTimestamp(schedule, (schedule as any).timezone || 'Europe/Moscow');
  const newStatus = isCompleted ? 'completed' : 'active';
  const rawSched = cronRow.next_run ? String(cronRow.next_run) : '';
  const schedMs = rawSched ? Date.parse(rawSched.includes('T') ? rawSched : `${rawSched.replace(' ', 'T')}Z`) : 0;
  const lateByMs = Date.now() - schedMs;
  const isRecurringPreBoot = !isCompleted && schedMs < DISPATCHER_BOOT_MS - PREBOOT_CATCHUP_GRACE_MS;
  const isStalePreBoot = !schedMs || Number.isNaN(schedMs) || isRecurringPreBoot || lateByMs > MAX_ENQUEUE_LATENESS_MS;

  if (isStalePreBoot) {
    if (isCompleted) {
      db.run("UPDATE cron SET status = 'paused' WHERE id = ?", [cronId]);
    } else {
      db.run('UPDATE cron SET next_run = ?, status = ? WHERE id = ?', [nextRunIso, newStatus, cronId]);
    }
    savePgDB();
    return false;
  }

  if (isCompleted && (await isPostRecentlyPublished(postId, MAX_ENQUEUE_LATENESS_MS))) {
    db.run("UPDATE cron SET status = 'paused' WHERE id = ?", [cronId]);
    savePgDB();
    return false;
  }

  const slotStamp = Math.floor((schedMs || Date.now()) / 60000);
  const nowIso = new Date().toISOString();

  // Atomically advance cron row in Cloud PG before enqueueing
  try {
    if (isCompleted) {
      const postPg = await pgQuery<{ status: string }>(
        'SELECT status FROM posts WHERE id = $1 LIMIT 1',
        [postId],
        { safeMode: false, retries: 1 }
      );
      const pgSt = String(postPg.rows[0]?.status || '').toLowerCase().trim();
      if (pgSt && (isPublishedPostStatus(pgSt) || pgSt === 'ошибка' || pgSt === 'failed')) {
        db.run("UPDATE cron SET status = 'paused' WHERE id = ?", [cronId]);
        savePgDB();
        return false;
      }
    }

    const claimRes = await pgQuery<{ id: string }>(
      `UPDATE cron SET last_run = $1, next_run = $2, status = $3 WHERE id = $4 AND status = 'active' RETURNING id`,
      [nowIso, nextRunIso, newStatus, cronId],
      { safeMode: false, retries: 1 }
    );
    if (claimRes.rows.length === 0) {
      const existsRes = await pgQuery<{ id: string }>('SELECT id FROM cron WHERE id = $1 LIMIT 1', [cronId], {
        safeMode: false,
        retries: 1
      });
      if (existsRes.rows.length > 0) {
        db.run('UPDATE cron SET status = ?, next_run = ? WHERE id = ?', [newStatus, nextRunIso, cronId]);
        savePgDB();
        return false;
      }
    }
  } catch (claimErr: any) {
    console.warn(`[QueueDispatcher] PG post cron claim warning (${cronId}):`, claimErr?.message);
  }

  db.run(
    'UPDATE cron SET last_run = ?, next_run = ?, status = ? WHERE id = ?',
    [nowIso, nextRunIso, newStatus, cronId]
  );
  savePgDB();

  const slotKey = isCompleted ? `once:${postId}` : `slot:${postId}:${slotStamp}`;
  const runId = `run_post_${postId}_${slotKey}`;

  const enq = await enqueueScheduledJob({
    jobType: 'post',
    entityId: postId,
    cronId,
    userId: String(post.userId || ''),
    slotKey,
    runId,
    scheduledForIso: new Date(schedMs || Date.now()).toISOString(),
    priority: 100,
    maxAttempts: 2,
    payload: {
      schedMs: schedMs || Date.now(),
      isCompleted,
      nextRunIso,
      newStatus
    }
  });

  return enq.inserted;
}

async function enqueueDuePublicationsToQueue(db: any): Promise<number> {
  let count = 0;
  try {
    const allPubs = DB.getPublications();
    const nowMs = Date.now();
    const duePubs = allPubs.filter((p) => {
      if (p.statusType !== 'scheduled') return false;
      if (
        String(p.id).startsWith('folder_') ||
        String(p.id).startsWith('sel_') ||
        String(p.promptId).startsWith('folder_') ||
        String(p.promptId).startsWith('sel_') ||
        p.category === 'Подборки' ||
        p.category === 'Папки'
      ) {
        return false;
      }
      const schedMs = new Date(p.scheduledFor || p.publishedAt).getTime();
      return Number.isFinite(schedMs) && schedMs <= nowMs;
    });

    if (duePubs.length === 0) return 0;

    // Fetch existing cron_post_* statuses once instead of per-item query
    const cronPostRows = db.exec(`SELECT id, status FROM cron WHERE item_type = 'post'`);
    const cronStatusMap = new Map<string, string>();
    if (cronPostRows?.[0]?.values) {
      for (const [cid, cst] of cronPostRows[0].values) {
        cronStatusMap.set(String(cid), String(cst || '').toLowerCase());
      }
    }

    for (const pub of duePubs) {
      const candidatePostId = pub.promptId || pub.id;
      const ownStatus = candidatePostId ? cronStatusMap.get(`cron_post_${candidatePostId}`) : undefined;

      if (
        (String(pub.id).startsWith('sched_') && ownStatus !== undefined) ||
        ownStatus === 'active' ||
        ownStatus === 'processing' ||
        ownStatus === 'completed'
      ) {
        DB.updatePublication(pub.id, {
          status: false,
          statusType: 'cancelled',
          response: 'Управляется основным расписанием поста'
        });
        continue;
      }

      if (candidatePostId && (await isPostRecentlyPublished(String(candidatePostId), MAX_ENQUEUE_LATENESS_MS))) {
        DB.updatePublication(pub.id, {
          status: false,
          statusType: 'cancelled',
          response: 'Дубликат: пост уже недавно опубликован'
        });
        continue;
      }

      const schedMs = new Date(pub.scheduledFor || pub.publishedAt).getTime();
      const slotKey = `pub:${pub.id}:${Math.floor((schedMs || nowMs) / 60000)}`;
      const runId = `run_pub_${pub.id}`;

      const enq = await enqueueScheduledJob({
        jobType: 'pub',
        entityId: String(pub.id),
        cronId: '',
        userId: String(pub.userId || ''),
        slotKey,
        runId,
        scheduledForIso: new Date(schedMs || nowMs).toISOString(),
        priority: 100,
        maxAttempts: 2,
        payload: {
          candidatePostId: candidatePostId || pub.id
        }
      });

      if (enq.inserted) count++;
    }
  } catch (err: any) {
    console.warn('[QueueDispatcher] enqueueDuePublicationsToQueue warning:', err?.message || err);
  }
  return count;
}

export async function dispatchDueCronAndPostsToQueue(handlers: {
  runBackupTask: (task: any, db: any) => Promise<void>;
  runTariffsTask: (task: any) => Promise<any>;
}): Promise<DispatchSummary> {
  const summary: DispatchSummary = {
    enqueuedScenarios: 0,
    enqueuedPosts: 0,
    enqueuedPubs: 0
  };

  const db = await getPgDB();
  await processAutoResumePausedScenarios(db).catch(() => 0);
  const nowIso = new Date().toISOString();

  let rows: any[] = [];
  try {
    const pgDue = await pgQuery<any>(
      `SELECT * FROM cron
       WHERE status = 'active'
         AND next_run IS NOT NULL
         AND next_run <= $1
       ORDER BY next_run ASC
       LIMIT 1000`,
      [nowIso],
      { safeMode: false, retries: 1 }
    );
    rows = pgDue.rows || [];
  } catch {
    const res = db.exec(`
      SELECT * FROM cron
      WHERE status = 'active'
        AND next_run IS NOT NULL
        AND (next_run <= datetime('now') OR next_run <= '${nowIso}')
      ORDER BY next_run ASC
      LIMIT 1000
    `);
    if (res.length > 0 && res[0].values.length > 0) {
      const columns = res[0].columns;
      rows = res[0].values.map((vArr: any[]) => {
        const obj: Record<string, any> = {};
        columns.forEach((c: string, i: number) => {
          obj[c] = vArr[i];
        });
        return obj;
      });
    }
  }

  let runAutopostCheck = false;

  const postTasks: any[] = [];
  const scenarioTasks: any[] = [];

  for (const task of rows) {
    if (task.item_type === 'post') {
      postTasks.push(task);
    } else if (task.item_type === 'scenery') {
      scenarioTasks.push(task);
    } else if (task.item_type === 'autopost' || task.id === 'cron_autopost_dispatcher') {
      const nextIso = new Date(Date.now() + 30000).toISOString();
      try {
        db.run('UPDATE cron SET last_run = ?, next_run = ? WHERE id = ?', [nowIso, nextIso, task.id]);
        savePgDB();
      } catch {}
      runAutopostCheck = true;
    } else if (task.item_type === 'backup' || task.id === 'cron_backup_daily_0600_msk') {
      if (!isBackgroundBackupRunning) {
        isBackgroundBackupRunning = true;
        void handlers
          .runBackupTask(task, db)
          .catch((e) => console.error('[QueueDispatcher] Async backup error:', e))
          .finally(() => {
            isBackgroundBackupRunning = false;
          });
      }
    } else if (task.item_type === 'tariffs' || task.id === 'cron_tariffs_checker') {
      if (!isBackgroundTariffsRunning) {
        isBackgroundTariffsRunning = true;
        void handlers
          .runTariffsTask(task)
          .catch((e) => console.error('[QueueDispatcher] Async tariffs error:', e))
          .finally(() => {
            isBackgroundTariffsRunning = false;
          });
      }
    }
  }

  const [postResults, scenarioResults] = await Promise.all([
    Promise.allSettled(postTasks.map((task) => enqueuePostCronRow(task, db))),
    Promise.allSettled(scenarioTasks.map((task) => enqueueScenarioCronRow(task, db)))
  ]);
  for (const r of postResults) {
    if (r.status === 'fulfilled' && r.value) summary.enqueuedPosts++;
  }
  for (const r of scenarioResults) {
    if (r.status === 'fulfilled' && r.value) summary.enqueuedScenarios++;
  }

  if (runAutopostCheck) {
    summary.enqueuedPubs += await enqueueDuePublicationsToQueue(db);
  }

  if (summary.enqueuedScenarios > 0 || summary.enqueuedPosts > 0 || summary.enqueuedPubs > 0) {
    await flushPendingPgWrites(3000).catch(() => null);
  }

  return summary;
}
