import { Scenario, ScenarioLog } from './scenarioTypes';
import { getSyncPgDB, normalizeUserId, savePgDB } from '../../db/postgres';
import { getTeamsByOwnerOrMember } from '../../db/teamsTable';
import {
  upsertScenarioInDb,
  deleteScenarioInDb,
  getAllSceneriesFromDb,
  getScenarioByIdFromDb,
  isScenarioNameTakenInDb
} from '../../db/sceneriesTable';

function resolveTeamMemberIdsSync(sqlDb: any, rawUserId: string): Set<string> {
  const norm = normalizeUserId(rawUserId);
  const ids = new Set<string>([String(rawUserId).trim(), norm]);
  if (norm === '16926299042') ids.add('169262990');
  try {
    const teams = getTeamsByOwnerOrMember(sqlDb, norm);
    for (const t of teams) {
      if (t.ownerId) {
        const o = normalizeUserId(t.ownerId);
        ids.add(o);
        ids.add(String(t.ownerId).trim());
        if (o === '16926299042') ids.add('169262990');
      }
      if (Array.isArray(t.members)) {
        for (const m of t.members as Array<any>) {
          const mid = String(typeof m === 'string' ? m : m?.userId || m?.telegramId || '').trim();
          if (!mid) continue;
          const nm = normalizeUserId(mid);
          ids.add(mid);
          ids.add(nm);
          if (nm === '16926299042') ids.add('169262990');
        }
      }
    }
  } catch {
    // fallback to own ID only
  }
  return ids;
}

function isSameCanonicalScenarioUser(a: string, b: string): boolean {
  const na = normalizeUserId(a);
  const nb = normalizeUserId(b);
  return Boolean(na && nb && na === nb);
}

let scenariosCache: Scenario[] = [];
let scenarioLogsCache: ScenarioLog[] = [];

export class ScenarioDomain {
  public static getCachedScenarios(): Scenario[] {
    return scenariosCache;
  }

  public static setCachedScenarios(scenarios: Scenario[]): void {
    scenariosCache = scenarios;
  }

  public static getScenarios(userId?: string): Scenario[] {
    try {
      const sqlDb = getSyncPgDB();
      if (sqlDb) {
        let pgScenarios = getAllSceneriesFromDb(sqlDb);
        const pgIds = new Set(pgScenarios.map((s: any) => String(s.id)));
        let migratedAny = false;
        scenariosCache.forEach((js) => {
          if (js?.id && !pgIds.has(String(js.id))) {
            upsertScenarioInDb(sqlDb, js);
            migratedAny = true;
          }
        });
        if (migratedAny) {
          savePgDB();
          pgScenarios = getAllSceneriesFromDb(sqlDb);
        }
        if (userId) {
          const teamMemberIds = resolveTeamMemberIdsSync(sqlDb, userId);
          return pgScenarios
            .filter((s: any) => {
              const owner = s.userId ? String(s.userId).trim() : '';
              const isOwn = !owner || isSameCanonicalScenarioUser(owner, userId);
              if (isOwn) return true;
              const ownerNorm = normalizeUserId(owner);
              const isTeammate = teamMemberIds.has(owner) || teamMemberIds.has(ownerNorm);
              return isTeammate && s.visibility !== 'personal';
            })
            .map((s: any) => {
              const owner = s.userId ? String(s.userId).trim() : '';
              const isOwn = !owner || isSameCanonicalScenarioUser(owner, userId);
              return {
                ...s,
                visibility: s.visibility === 'personal' ? 'personal' : 'team',
                isOwn
              };
            });
        }
        return pgScenarios;
      }
    } catch (e) {
      console.error('[ScenarioDomain] Error reading scenarios from PostgreSQL:', e);
    }
    if (userId) {
      return scenariosCache.filter(
        (s) => !s.userId || isSameCanonicalScenarioUser(String(s.userId), userId)
      );
    }
    return scenariosCache;
  }

  public static isScenarioNameTaken(name: string, excludeId?: string): boolean {
    const normalized = String(name || '').trim().toLowerCase();
    if (!normalized) return false;
    try {
      const sqlDb = getSyncPgDB();
      if (sqlDb && isScenarioNameTakenInDb(sqlDb, normalized, excludeId)) {
        return true;
      }
    } catch (e) {}
    return scenariosCache.some(
      (s) =>
        String(s.name || '').trim().toLowerCase() === normalized &&
        (!excludeId || String(s.id) !== String(excludeId))
    );
  }

  public static addScenario(
    scenario: Omit<Scenario, 'id' | 'createdAt'> & { id?: string }
  ): Scenario {
    const newId =
      scenario.id && String(scenario.id).trim()
        ? String(scenario.id).trim()
        : 'scen_' + Math.random().toString(36).substring(2, 11);
    const newScenario: Scenario = {
      description: scenario.description || '',
      steps: scenario.steps || [],
      ...scenario,
      id: newId,
      name: String(scenario.name || 'Сценарий').trim(),
      testResults: scenario.testResults || {},
      createdAt: new Date().toISOString()
    };
    const existingIdx = scenariosCache.findIndex((s) => s.id === newId);
    if (existingIdx !== -1) {
      scenariosCache[existingIdx] = newScenario;
    } else {
      scenariosCache.push(newScenario);
    }

    try {
      const sqlDb = getSyncPgDB();
      if (sqlDb) {
        upsertScenarioInDb(sqlDb, newScenario);
        savePgDB();
      }
    } catch (e) {
      console.error('[ScenarioDomain] Error syncing added scenario:', e);
    }

    return newScenario;
  }

  public static updateScenario(id: string, updated: Partial<Scenario>): Scenario {
    const index = scenariosCache.findIndex((s) => s.id === id);

    let existingFromSql: any = null;
    try {
      const sqlDb = getSyncPgDB();
      if (sqlDb) {
        existingFromSql = getScenarioByIdFromDb(sqlDb, id);
      }
    } catch (e) {}

    if (index !== -1 || existingFromSql) {
      const base = index !== -1 ? scenariosCache[index] : existingFromSql;
      const merged: Scenario = {
        ...base,
        ...updated,
        id,
        testResults:
          updated.testResults !== undefined
            ? updated.testResults
            : existingFromSql?.testResults || base?.testResults || {}
      };
      if (index !== -1) {
        scenariosCache[index] = merged;
      } else {
        scenariosCache.push(merged);
      }

      try {
        const sqlDb = getSyncPgDB();
        if (sqlDb) {
          upsertScenarioInDb(sqlDb, merged);
          savePgDB();
        }
      } catch (e) {
        console.error('[ScenarioDomain] Error syncing updated scenario:', e);
      }

      return merged;
    }
    throw new Error('Сценарий не найден в базе данных');
  }

  public static deleteScenario(id: string): void {
    scenariosCache = scenariosCache.filter((s) => s.id !== id);

    try {
      const sqlDb = getSyncPgDB();
      if (sqlDb) {
        deleteScenarioInDb(sqlDb, id);
        savePgDB();
      }
    } catch (e) {
      console.error('[ScenarioDomain] Error syncing deleted scenario:', e);
    }
  }

  public static getScenarioLogs(): ScenarioLog[] {
    try {
      const sqlDb = getSyncPgDB();
      if (sqlDb) {
        const res = sqlDb.exec(
          `SELECT id, scenario_id, scenario_name, user_id, run_at, status, error, details, generated_text, generated_image_url, published_post_id, executed_steps, cost
           FROM scenario_logs
           ORDER BY run_at DESC
           LIMIT 250`
        );
        const rows = res[0]?.values || [];
        const dbLogs: ScenarioLog[] = rows.map((r: any[]) => {
          let steps: any[] = [];
          try {
            steps = r[11] ? JSON.parse(String(r[11])) : [];
          } catch {}
          return {
            id: String(r[0] || ''),
            scenarioId: String(r[1] || ''),
            scenarioName: String(r[2] || ''),
            userId: r[3] ? String(r[3]) : undefined,
            runAt: String(r[4] || ''),
            status: (r[5] === 'failed' || r[5] === 'partial' ? r[5] : 'success') as ScenarioLog['status'],
            error: r[6] ? String(r[6]) : undefined,
            details: r[7] ? String(r[7]) : '',
            generatedText: r[8] ? String(r[8]) : '',
            generatedImageUrl: r[9] ? String(r[9]) : '',
            publishedPostId: r[10] ? String(r[10]) : undefined,
            executedSteps: Array.isArray(steps) ? steps : [],
            cost: Number(r[12] || 0)
          };
        });
        const seen = new Set(dbLogs.map((l) => l.id));
        for (const cached of scenarioLogsCache) {
          if (cached?.id && !seen.has(cached.id)) {
            dbLogs.push(cached);
          }
        }
        return dbLogs.sort(
          (a, b) => new Date(b.runAt || 0).getTime() - new Date(a.runAt || 0).getTime()
        );
      }
    } catch (e) {
      console.error('[ScenarioDomain] Error reading scenario_logs from PostgreSQL:', e);
    }
    return [...scenarioLogsCache].sort(
      (a, b) => new Date(b.runAt || 0).getTime() - new Date(a.runAt || 0).getTime()
    );
  }

  public static addScenarioLog(log: Omit<ScenarioLog, 'id' | 'runAt'>): ScenarioLog {
    const nowIso = new Date().toISOString();
    const newLog: ScenarioLog = {
      scenarioId: log.scenarioId || '',
      scenarioName: log.scenarioName || '',
      status: log.status || 'success',
      executedSteps: log.executedSteps || [],
      ...log,
      id: (log as any).id || 'slog_' + Math.random().toString(36).substring(2, 11),
      runAt: (log as any).runAt || nowIso
    };
    scenarioLogsCache.unshift(newLog);
    if (scenarioLogsCache.length > 250) {
      scenarioLogsCache = scenarioLogsCache.slice(0, 250);
    }

    try {
      const sqlDb = getSyncPgDB();
      if (sqlDb) {
        sqlDb.run(
          `INSERT OR REPLACE INTO scenario_logs (
            id, scenario_id, scenario_name, user_id, run_at, status, error,
            details, generated_text, generated_image_url, published_post_id,
            executed_steps, cost, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newLog.id,
            newLog.scenarioId || '',
            newLog.scenarioName || '',
            newLog.userId || null,
            newLog.runAt,
            newLog.status || 'success',
            newLog.error || null,
            typeof newLog.details === 'string' ? newLog.details : JSON.stringify(newLog.details || ''),
            newLog.generatedText || '',
            newLog.generatedImageUrl || '',
            newLog.publishedPostId || null,
            JSON.stringify(newLog.executedSteps || []),
            Number(newLog.cost || 0),
            nowIso
          ]
        );
        savePgDB();
      }
    } catch (e) {
      console.error('[ScenarioDomain] Error syncing scenario_log to PostgreSQL:', e);
    }

    return newLog;
  }

  public static deleteScenarioLog(id: string): void {
    const cleanId = String(id || '').trim();
    scenarioLogsCache = scenarioLogsCache.filter((l) => String(l.id || '').trim() !== cleanId);
    try {
      const sqlDb = getSyncPgDB();
      if (sqlDb && cleanId) {
        sqlDb.run('DELETE FROM scenario_logs WHERE id = ?', [cleanId]);
        savePgDB();
      }
    } catch (e) {
      console.error('[ScenarioDomain] Error deleting scenario_log from PostgreSQL:', e);
    }
  }
}
