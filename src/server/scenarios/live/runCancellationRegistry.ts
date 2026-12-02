import { ScenarioAbortedError } from '../../protalk/protalkBotTransport';

const activeControllersByScenario = new Map<string, Set<AbortController>>();

export function registerScenarioRunController(
  scenarioId: string,
  controller: AbortController
): () => void {
  const cleanId = String(scenarioId || '').trim();
  if (!cleanId) {
    return () => {};
  }

  let set = activeControllersByScenario.get(cleanId);
  if (!set) {
    set = new Set<AbortController>();
    activeControllersByScenario.set(cleanId, set);
  }
  set.add(controller);

  return () => {
    const currentSet = activeControllersByScenario.get(cleanId);
    if (!currentSet) return;
    currentSet.delete(controller);
    if (currentSet.size === 0) {
      activeControllersByScenario.delete(cleanId);
    }
  };
}

export function abortScenarioRuns(
  scenarioId: string,
  reasonMessage = 'Запуск сценария остановлен пользователем. Иирки не списаны.'
): number {
  const cleanId = String(scenarioId || '').trim();
  if (!cleanId) return 0;

  const set = activeControllersByScenario.get(cleanId);
  if (!set || set.size === 0) return 0;

  let abortedCount = 0;
  const abortError = new ScenarioAbortedError(reasonMessage);
  for (const controller of Array.from(set)) {
    if (!controller.signal.aborted) {
      controller.abort(abortError);
      abortedCount += 1;
    }
  }
  return abortedCount;
}

export function hasActiveScenarioRun(scenarioId: string): boolean {
  const cleanId = String(scenarioId || '').trim();
  if (!cleanId) return false;
  const set = activeControllersByScenario.get(cleanId);
  if (!set || set.size === 0) return false;
  for (const controller of set) {
    if (!controller.signal.aborted) return true;
  }
  return false;
}
