import { DB } from '../db';
import { getPgDB, savePgDB } from '../db/postgres';
import { getAllSceneriesFromDb, upsertScenarioInDb } from '../db/sceneriesTable';

/**
 * Safely reconciles scenarios that were left in `lastStatus === 'running'`
 * because the server process restarted or redeployed mid-execution.
 *
 * Paid AI steps (like Nano Banana 829 / GPT Image 791) are NEVER auto-restarted
 * on boot to prevent duplicate billing. Instead, all previously saved node results
 * (`testResults` and `lastRunAt`) are preserved intact so the user can safely click
 * «Продолжить» from the last saved step.
 */
export async function reconcileInterruptedScenariosOnStartup(): Promise<number> {
  try {
    const db = await getPgDB();
    const scenarios = getAllSceneriesFromDb(db);
    let recoveredCount = 0;

    for (const scen of scenarios) {
      if (scen?.lastStatus !== 'running') continue;
      const runTs = scen.lastRunAt ? Date.parse(String(scen.lastRunAt)) : 0;
      const ageMs = runTs ? Date.now() - runTs : Number.POSITIVE_INFINITY;
      if (ageMs < 10_000) continue;

      const notice =
        'Выполнение прервано обновлением/перезапуском сервера. Ранее выполненные шаги сохранены — нажмите «Продолжить», чтобы безопасно завершить сценарий без повторного списания.';

      upsertScenarioInDb(db, {
        ...scen,
        lastStatus: 'failed',
        lastError: notice
      });
      try {
        DB.updateScenario(scen.id, {
          lastStatus: 'failed',
          lastError: notice
        });
      } catch {}
      recoveredCount++;
    }

    if (recoveredCount > 0) {
      savePgDB();
      console.log(
        `[StartupReconciler] Marked ${recoveredCount} interrupted running scenario(s) as safely resumable.`
      );
    }
    return recoveredCount;
  } catch (err) {
    console.warn('[StartupReconciler] Interrupted scenario reconciliation warning:', err);
    return 0;
  }
}
