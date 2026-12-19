import { PgCloudDatabase, savePgDB } from '../../db/postgres';
import { getScenarioByIdFromDb, isScenarioDeletedInDb, upsertScenarioInDb } from '../../db/sceneriesTable';
import { computeScenarioNextRunFromTrigger } from '../scenarioScheduleCalc';
import {
  buildRobotRecruiterCarouselWorkflow,
  MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID,
  RESTREAMSAV_CHANNEL_HANDLE,
  RESTREAMSAV_SCENARIO_ID
} from '../../../shared/museRobotCarouselWorkflow';

function normalizeChannelHandle(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\/t\.me\//i, '')
    .replace(/^@+/, '')
    .toLowerCase();
}

/**
 * Seeds the daily 07:00 MSK -> 09:00 MSK Muse 818 3-card robot recruiter carousel scenario
 * for channel @restreamsav under its current owner in PostgreSQL (idempotent, non-destructive).
 */
export async function ensureRestreamsavMuseCarouselSeeded(
  db: PgCloudDatabase
): Promise<void> {
  try {
    const channelRows = db.exec(
      `SELECT id, user_id, username, name, telegram_id FROM channels`
    );
    const cols = channelRows[0]?.columns || [];
    const values = channelRows[0]?.values || [];

    let ownerUserId = '';
    let resolvedHandle = RESTREAMSAV_CHANNEL_HANDLE;

    for (const row of values) {
      const obj: Record<string, any> = {};
      cols.forEach((c, idx) => {
        obj[c] = row[idx];
      });
      const candUser = normalizeChannelHandle(obj.username);
      const candId = normalizeChannelHandle(obj.id);
      const candTgId = normalizeChannelHandle(obj.telegram_id);
      const candName = normalizeChannelHandle(obj.name);

      if (
        candUser === 'restreamsav' ||
        candId === 'restreamsav' ||
        candTgId === 'restreamsav' ||
        candName === 'restreamsav'
      ) {
        ownerUserId = String(obj.user_id || '').trim();
        resolvedHandle = obj.username
          ? obj.username.startsWith('@')
            ? obj.username
            : `@${obj.username}`
          : RESTREAMSAV_CHANNEL_HANDLE;
        if (ownerUserId) break;
      }
    }

    if (!ownerUserId) {
      // @restreamsav is not registered in channels yet (e.g. local sandbox without cloud rows)
      return;
    }

    if (isScenarioDeletedInDb(db, RESTREAMSAV_SCENARIO_ID)) {
      return;
    }

    const existingScenario = getScenarioByIdFromDb(db, RESTREAMSAV_SCENARIO_ID);
    const cronId = `cron_scen_${RESTREAMSAV_SCENARIO_ID}`;

    if (existingScenario) {
      const existingCron = db.exec(`SELECT id FROM cron WHERE id = ? LIMIT 1`, [cronId]);
      if (!existingCron[0]?.values?.length) {
        const calc = computeScenarioNextRunFromTrigger(existingScenario, new Date());
        if (calc.hasScheduleTrigger) {
          db.run(
            `INSERT OR REPLACE INTO cron (
              id, item_type, item_id, title, cron_expression, schedule_human, next_run, last_run, status, created_at
            ) VALUES (?, 'scenery', ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              cronId,
              RESTREAMSAV_SCENARIO_ID,
              `Автосценарий: ${existingScenario.name || 'Карусель Muse 818'}`,
              calc.cronExpr,
              calc.humanSchedule,
              calc.nextRunIso || null,
              existingScenario.lastRunAt || null,
              existingScenario.enabled !== false ? 'active' : 'paused',
              existingScenario.createdAt || new Date().toISOString()
            ]
          );
          savePgDB();
        }
      }
      return;
    }

    const built = buildRobotRecruiterCarouselWorkflow({
      name: 'Робот-рекрутер: карусель Muse 818 (@restreamsav)',
      category: 'Юмор и анекдоты про собеседование с роботом-рекрутером',
      targetChannels: [resolvedHandle],
      triggerTime: '07:00',
      publishTime: '09:00',
      scenarioId: MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID
    });

    const newScenario = {
      id: RESTREAMSAV_SCENARIO_ID,
      userId: ownerUserId,
      name: 'Робот-рекрутер: карусель Muse 818 (@restreamsav)',
      description: built.description,
      category: 'Юмор и анекдоты про собеседование с роботом-рекрутером',
      topicCategory: 'Юмор и анекдоты про собеседование с роботом-рекрутером',
      enabled: true,
      schedule: built.schedule,
      targetChannels: [resolvedHandle],
      messageFormat: 'v2' as const,
      steps: [],
      nodes: built.nodes,
      edges: built.edges,
      testResults: {},
      workflowLayout: 'canvas',
      createdAt: new Date().toISOString()
    };

    const calc = computeScenarioNextRunFromTrigger(newScenario, new Date());
    const finalScenario = {
      ...newScenario,
      schedule: calc.humanSchedule || built.schedule,
      nextRunAt: calc.nextRunIso || null
    };

    upsertScenarioInDb(db, finalScenario);

    if (calc.hasScheduleTrigger) {
      db.run(
        `INSERT OR REPLACE INTO cron (
          id, item_type, item_id, title, cron_expression, schedule_human, next_run, last_run, status, created_at
        ) VALUES (?, 'scenery', ?, ?, ?, ?, ?, NULL, 'active', ?)`,
        [
          cronId,
          RESTREAMSAV_SCENARIO_ID,
          `Автосценарий: ${finalScenario.name}`,
          calc.cronExpr,
          finalScenario.schedule,
          finalScenario.nextRunAt,
          finalScenario.createdAt
        ]
      );
    }

    savePgDB();
    console.log(
      `[Seed @restreamsav] Seeded scenario ${RESTREAMSAV_SCENARIO_ID} for owner=${ownerUserId} (${resolvedHandle})`
    );
  } catch (err: any) {
    console.warn(
      '[Seed @restreamsav] Non-fatal seeding warning:',
      err?.message || err
    );
  }
}
