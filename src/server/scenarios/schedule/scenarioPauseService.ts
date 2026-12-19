import { DB } from '../../db';
import { flushPendingPgWrites, getPgDB, pgQuery, savePgDB } from '../../db/postgres';
import {
  getAllSceneriesFromDb,
  getScenarioByIdFromDb,
  upsertScenarioInDb
} from '../../db/sceneriesTable';
import {
  formatMskDateTimeLabel,
  getEffectiveScenarioPauseStatus
} from '../../../shared/scenarios/pauseScheduleHelpers';
import { syncScenarioCronEntry } from '../scenarioCronSync';

export interface PauseScenarioParams {
  scenarioId: string;
  userId?: string;
  pausedUntil?: string | null;
  durationMinutes?: number;
  reason?: string | null;
}

export interface ResumeScenarioParams {
  scenarioId: string;
  userId?: string;
  reason?: string;
}

function loadScenarioRecord(db: any, scenarioId: string): any | null {
  return (
    getScenarioByIdFromDb(db, scenarioId) ||
    DB.getScenarios().find((s) => String(s.id) === String(scenarioId)) ||
    null
  );
}

async function syncLinkedCrosspostRulePauseState(params: {
  scenarioId: string;
  enabled: boolean;
  pausedUntil: string | null;
  pausedAt: string | null;
  pauseReason: string | null;
}): Promise<void> {
  const cleanScenId = String(params.scenarioId || '').trim();
  if (!cleanScenId) return;
  const nowIso = new Date().toISOString();
  await pgQuery(
    `UPDATE parser_crosspost_rules
     SET enabled = $1,
         paused_until = $2,
         paused_at = $3,
         pause_reason = $4,
         updated_at = $5
     WHERE linked_scenario_id = $6`,
    [
      params.enabled ? 1 : 0,
      params.pausedUntil || '',
      params.pausedAt || '',
      params.pauseReason || '',
      nowIso,
      cleanScenId
    ],
    { safeMode: true, retries: 1 }
  ).catch(() => null);
}

export async function pauseScenarioInDb(params: PauseScenarioParams): Promise<any> {
  const scenarioId = String(params.scenarioId || '').trim();
  if (!scenarioId) {
    throw new Error('Не указан идентификатор сценария для постановки на паузу.');
  }

  const db = await getPgDB();
  const existing = loadScenarioRecord(db, scenarioId);
  if (!existing) {
    throw new Error('Сценарий не найден в базе данных.');
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let resolvedUntilIso: string | null = null;

  const rawUntil = String(params.pausedUntil || '').trim();
  if (rawUntil) {
    const parsedMs = Date.parse(rawUntil);
    if (!Number.isFinite(parsedMs) || parsedMs <= nowMs) {
      throw new Error('Укажите дату и время возобновления в будущем (по МСК).');
    }
    resolvedUntilIso = new Date(parsedMs).toISOString();
  } else if (
    typeof params.durationMinutes === 'number' &&
    Number.isFinite(params.durationMinutes) &&
    params.durationMinutes > 0
  ) {
    resolvedUntilIso = new Date(nowMs + Math.round(params.durationMinutes * 60 * 1000)).toISOString();
  }

  const pauseReason = String(params.reason || '').trim() || null;
  const patch = {
    enabled: false,
    pausedUntil: resolvedUntilIso,
    pausedAt: nowIso,
    pauseReason
  };

  let updated: any;
  try {
    updated = DB.updateScenario(scenarioId, patch);
  } catch {
    updated = { ...existing, ...patch };
    upsertScenarioInDb(db, updated);
    savePgDB();
  }

  await syncScenarioCronEntry(updated).catch(() => null);
  await syncLinkedCrosspostRulePauseState({
    scenarioId,
    enabled: false,
    pausedUntil: resolvedUntilIso,
    pausedAt: nowIso,
    pauseReason
  });
  savePgDB();
  await flushPendingPgWrites(3000).catch(() => null);

  return DB.getScenarios().find((s) => s.id === scenarioId) || getScenarioByIdFromDb(db, scenarioId) || updated;
}

export async function resumeScenarioInDb(params: ResumeScenarioParams): Promise<any> {
  const scenarioId = String(params.scenarioId || '').trim();
  if (!scenarioId) {
    throw new Error('Не указан идентификатор сценария для возобновления.');
  }

  const db = await getPgDB();
  const existing = loadScenarioRecord(db, scenarioId);
  if (!existing) {
    throw new Error('Сценарий не найден в базе данных.');
  }

  const patch = {
    enabled: true,
    pausedUntil: null,
    pausedAt: null,
    pauseReason: null
  };

  let updated: any;
  try {
    updated = DB.updateScenario(scenarioId, patch);
  } catch {
    updated = { ...existing, ...patch };
    upsertScenarioInDb(db, updated);
    savePgDB();
  }

  await syncScenarioCronEntry(updated).catch(() => null);
  await syncLinkedCrosspostRulePauseState({
    scenarioId,
    enabled: true,
    pausedUntil: null,
    pausedAt: null,
    pauseReason: null
  });
  savePgDB();
  await flushPendingPgWrites(3000).catch(() => null);

  return DB.getScenarios().find((s) => s.id === scenarioId) || getScenarioByIdFromDb(db, scenarioId) || updated;
}

export async function processAutoResumePausedScenarios(existingDb?: any): Promise<number> {
  const db = existingDb || (await getPgDB());
  const nowMs = Date.now();
  const mergedMap = new Map<string, any>();
  for (const s of DB.getScenarios?.() || []) {
    if (s?.id) mergedMap.set(String(s.id), s);
  }
  for (const s of getAllSceneriesFromDb(db)) {
    if (s?.id) mergedMap.set(String(s.id), s);
  }

  let resumedCount = 0;
  for (const scen of mergedMap.values()) {
    if (!scen?.id || !scen.pausedUntil) continue;
    const status = getEffectiveScenarioPauseStatus(scen, nowMs);
    if (status.isDueForAutoResume) {
      await resumeScenarioInDb({ scenarioId: String(scen.id) }).catch(() => null);
      resumedCount += 1;
      console.log(
        `[ScenarioPause] Автоматически возобновлён сценарий «${scen.name}» (${scen.id}) по расписанию паузы (была до ${formatMskDateTimeLabel(scen.pausedUntil)}).`
      );
    } else if (scen.enabled !== false && !status.isTimedPause) {
      const parsedMs = Date.parse(String(scen.pausedUntil));
      if (Number.isFinite(parsedMs) && parsedMs <= nowMs) {
        try {
          DB.updateScenario(String(scen.id), {
            pausedUntil: null,
            pausedAt: null,
            pauseReason: null
          });
        } catch {
          upsertScenarioInDb(db, {
            ...scen,
            pausedUntil: null,
            pausedAt: null,
            pauseReason: null
          });
        }
      }
    }
  }

  // Also auto-resume standalone crosspost rules paused with paused_until <= nowMs
  const nowIso = new Date(nowMs).toISOString();
  await pgQuery(
    `UPDATE parser_crosspost_rules
     SET enabled = 1, paused_until = '', paused_at = '', pause_reason = '', updated_at = $1
     WHERE enabled = 0 AND paused_until IS NOT NULL AND paused_until != '' AND paused_until <= $1`,
    [nowIso],
    { safeMode: true, retries: 1 }
  ).catch(() => null);

  return resumedCount;
}
