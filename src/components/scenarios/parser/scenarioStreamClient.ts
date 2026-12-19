import {
  ScenarioTestProgressState,
  ScenarioNodeTestRecord
} from '../../../types';
import { startLiveScenarioStatusPoller } from '../edges/edgeOperations';

export async function runScenarioNodeStreamClient(params: {
  endpoint?: string;
  scenarioId?: string;
  payload: Record<string, any>;
  abortSignal?: AbortSignal;
  onProgressUpdate: (
    updater: (prev: ScenarioTestProgressState | null) => ScenarioTestProgressState | null
  ) => void;
  onStepRecord: (nodeId: string, record: ScenarioNodeTestRecord) => void;
}): Promise<any> {
  const {
    endpoint = '/api/scenarios/test-node-stream',
    scenarioId,
    payload,
    abortSignal,
    onProgressUpdate,
    onStepRecord
  } = params;
  const resolvedScenarioId = String(
    scenarioId || payload?.scenarioId || payload?.scenarioSnapshot?.id || ''
  ).trim();
  const stopLivePoller = startLiveScenarioStatusPoller({
    scenarioId: resolvedScenarioId,
    onProgressUpdate,
    onStepRecord
  });

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: abortSignal
    });

    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Ошибка выполнения сценария');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalData: any = null;
    let stoppedData: any = null;

    const processEvent = (evt: any) => {
      if (!evt || typeof evt !== 'object') return;
      if (evt.type === 'error') {
        throw new Error(evt.error || 'Ошибка выполнения сценария');
      }
      if (evt.type === 'stopped') {
        stoppedData = {
          stopped: true,
          cost: 0,
          noCharge: true,
          message:
            evt.message || 'Запуск сценария остановлен пользователем. Иирки не списаны.'
        };
        return;
      }
      if (evt.type === 'init' && Array.isArray(evt.steps)) {
        onProgressUpdate((prev) =>
          prev
            ? {
                ...prev,
                percent: Math.max(prev.percent, Number(evt.percent || 4)),
                steps: evt.steps
              }
            : prev
        );
      } else if (evt.type === 'step_start') {
        onProgressUpdate((prev) =>
          prev
            ? {
                ...prev,
                percent: Math.max(prev.percent, Number(evt.percent || prev.percent)),
                activeNodeId: evt.nodeId,
                activeNodeTitle: evt.nodeTitle || '',
                statusText: evt.detail || `Работает: ${evt.nodeTitle}`,
                steps: prev.steps.map((s) =>
                  s.nodeId === evt.nodeId
                    ? {
                        ...s,
                        status: 'running',
                        stepPercent: Math.max(s.stepPercent || 0, Number(evt.stepPercent || 10))
                      }
                    : s
                )
              }
            : prev
        );
      } else if (evt.type === 'step_progress') {
        onProgressUpdate((prev) =>
          prev
            ? {
                ...prev,
                percent: Math.max(prev.percent, Number(evt.percent || prev.percent)),
                activeNodeId: evt.nodeId,
                activeNodeTitle: evt.nodeTitle || prev.activeNodeTitle,
                statusText: evt.detail || prev.statusText,
                steps: prev.steps.map((s) =>
                  s.nodeId === evt.nodeId
                    ? {
                        ...s,
                        status: 'running',
                        stepPercent: Math.max(s.stepPercent || 0, Number(evt.stepPercent || s.stepPercent))
                      }
                    : s
                )
              }
            : prev
        );
      } else if (evt.type === 'step_done') {
        if (evt.record) onStepRecord(evt.nodeId, evt.record);
        onProgressUpdate((prev) =>
          prev
            ? {
                ...prev,
                percent: Math.max(prev.percent, Number(evt.percent || prev.percent)),
                statusText: evt.message || `Готово: ${evt.nodeTitle}`,
                steps: prev.steps.map((s) =>
                  s.nodeId === evt.nodeId
                    ? { ...s, status: 'done', stepPercent: 100, cost: evt.cost, message: evt.message }
                    : s
                )
              }
            : prev
        );
      } else if (evt.type === 'step_skipped' && Array.isArray(evt.skippedIds)) {
        onProgressUpdate((prev) =>
          prev
            ? {
                ...prev,
                statusText: evt.detail || prev.statusText,
                steps: prev.steps.map((s) =>
                  evt.skippedIds.includes(s.nodeId)
                    ? { ...s, status: 'skipped', message: evt.detail }
                    : s
                )
              }
            : prev
        );
      } else if (evt.type === 'complete') {
        finalData = evt.result;
        onProgressUpdate((prev) =>
          prev ? { ...prev, percent: 100, statusText: 'Выполнение завершено (100%)' } : prev
        );
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) processEvent(JSON.parse(trimmed));
      }
    }
    if (buffer.trim()) {
      processEvent(JSON.parse(buffer.trim()));
    }
    if (stoppedData) {
      return stoppedData;
    }
    if (!finalData) {
      throw new Error('Не получен итоговый ответ тестирования от сервера');
    }
    return finalData;
  } catch (err: any) {
    if (abortSignal?.aborted || err?.name === 'AbortError') {
      return {
        stopped: true,
        cost: 0,
        noCharge: true,
        message: 'Запуск сценария остановлен пользователем. Иирки не списаны.'
      };
    }
    throw err;
  } finally {
    stopLivePoller();
  }
}
