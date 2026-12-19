import React, { useRef, useState } from 'react';
import {
  Scenario,
  ScenarioNodeTestRecord,
  ScenarioTestProgressState,
  WorkflowNode
} from '../../types';
import { ScenarioImageCosts } from './ScenarioImageNodeConfig';
import {
  buildBasicNodeSubtitle,
  calculateTotalCost,
  computeChainToTarget,
  getDynamicNodeCost,
  getScenarioStoredFormat,
  runScenarioNodeStreamClient
} from './scenarioDefinitions';
import { applyScenarioAutoFix } from '../../shared/scenarios/validation';
import { formatMskShortLabel } from '../../shared/scenarios/pauseScheduleHelpers';

interface UseScenarioWorkflowActionsParams {
  scenarios?: Scenario[];
  currentScenario: Scenario | null;
  activeUserId: string;
  telegramId?: number | string;
  costs: ScenarioImageCosts;
  nameError: string | null;
  handleSaveScenario: () => Promise<boolean>;
  fetchScenarioTestResultsFromDb: (scenarioId: string) => Promise<void>;
  fetchScenariosAndLogs: () => Promise<void>;
  onRefreshPosts?: () => Promise<void> | void;
  onUpdateCurrentScenario?: (scen: Scenario) => void;
  onCancelPendingSave?: (scenarioId?: string) => void;
  setScenarios: React.Dispatch<React.SetStateAction<Scenario[]>>;
  setDbTestResults: React.Dispatch<React.SetStateAction<Record<string, ScenarioNodeTestRecord>>>;
  setStatusMessage: React.Dispatch<
    React.SetStateAction<{ type: 'success' | 'error'; text: string } | null>
  >;
  setTestChoiceNode: React.Dispatch<React.SetStateAction<WorkflowNode | null>>;
  setResultModalNode: React.Dispatch<React.SetStateAction<WorkflowNode | null>>;
}

export function useScenarioWorkflowActions({
  scenarios = [],
  currentScenario,
  activeUserId,
  telegramId,
  costs,
  nameError,
  handleSaveScenario,
  fetchScenarioTestResultsFromDb,
  fetchScenariosAndLogs,
  onRefreshPosts,
  onUpdateCurrentScenario,
  onCancelPendingSave,
  setScenarios,
  setDbTestResults,
  setStatusMessage,
  setTestChoiceNode,
  setResultModalNode
}: UseScenarioWorkflowActionsParams) {
  const [isTestingNode, setIsTestingNode] = useState(false);
  const [testProgress, setTestProgress] = useState<ScenarioTestProgressState | null>(null);
  const [isExecutingWorkflow, setIsExecutingWorkflow] = useState(false);
  const [duplicatingScenarioId, setDuplicatingScenarioId] = useState<string | null>(null);
  const [togglingScenarioId, setTogglingScenarioId] = useState<string | null>(null);
  const [pauseModalScenario, setPauseModalScenario] = useState<Scenario | null>(null);
  const [isAutoFixingWorkflow, setIsAutoFixingWorkflow] = useState(false);
  const activeRunAbortRef = useRef<AbortController | null>(null);
  const activeRunScenarioIdRef = useRef<string | null>(null);

  const handleStopScenarioRun = async () => {
    const scenId = activeRunScenarioIdRef.current || currentScenario?.id;
    activeRunAbortRef.current?.abort();
    activeRunAbortRef.current = null;
    if (scenId) {
      await fetch(`/api/scenarios/${encodeURIComponent(scenId)}/stop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: 'Запуск сценария остановлен пользователем. Иирки не списаны.'
        })
      }).catch(() => null);
    }
    setIsExecutingWorkflow(false);
    setIsTestingNode(false);
    setTestProgress(null);
    setStatusMessage({
      type: 'error',
      text: 'Запуск сценария остановлен пользователем. Иирки по цепочке не списаны.'
    });
    fetchScenariosAndLogs();
  };

  const handleRunWholeScenario = async (customInitialContext?: Record<string, any>) => {
    if (!currentScenario) return;
    const savedOk = await handleSaveScenario();
    if (!savedOk) return;

    const controller = new AbortController();
    activeRunAbortRef.current = controller;
    activeRunScenarioIdRef.current = currentScenario.id;

    const activeNodes = (currentScenario.nodes || []).filter((n) => n.enabled !== false);
    setIsExecutingWorkflow(true);
    setStatusMessage(null);
    setTestProgress({
      isRunning: true,
      mode: 'chain',
      percent: 2,
      activeNodeId: activeNodes[0]?.id || '',
      activeNodeTitle: activeNodes[0]?.title || currentScenario.name,
      statusText: `Запуск сценария: ${activeNodes[0]?.title || currentScenario.name}...`,
      steps: activeNodes.map((n, idx) => ({
        nodeId: n.id,
        nodeTitle: n.title || 'Шаг сценария',
        nodeType: n.type,
        status: idx === 0 ? 'running' : 'pending',
        stepPercent: idx === 0 ? 5 : 0
      }))
    });

    try {
      const data = await runScenarioNodeStreamClient({
        endpoint: `/api/scenarios/${encodeURIComponent(currentScenario.id)}/run-stream`,
        scenarioId: currentScenario.id,
        payload: {
          userId: activeUserId,
          telegramId,
          ...(customInitialContext ? { initialContext: customInitialContext } : {})
        },
        abortSignal: controller.signal,
        onProgressUpdate: (updater) => setTestProgress(updater),
        onStepRecord: (nodeId, record) =>
          setDbTestResults((prev) => ({ ...prev, [nodeId]: record }))
      });

      if (data?.stopped) {
        setStatusMessage({
          type: 'error',
          text: data.message || 'Запуск сценария остановлен пользователем. Иирки не списаны.'
        });
        fetchScenariosAndLogs();
        return;
      }

      if (data.testResults) setDbTestResults(data.testResults);
      else await fetchScenarioTestResultsFromDb(currentScenario.id);

      const billed = data.cost !== undefined ? data.cost : calculateTotalCost(currentScenario, costs);
      const runPublishErr =
        data.deliveryError ||
        data.publishError ||
        (data.success === false ? data.message || 'Не удалось доставить публикацию в Telegram' : '');
      if (runPublishErr) {
        setStatusMessage({
          type: 'error',
          text: `Сценарий завершен с ошибкой доставки в канал: ${runPublishErr}`
        });
      } else {
        setStatusMessage({
          type: 'success',
          text: `${data.message ? `${data.message}. ` : 'Сценарий выполнен! '}Списано: ${billed} Иирок.`
        });
      }
      fetchScenariosAndLogs();
      void onRefreshPosts?.();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Ошибка запуска' });
    } finally {
      if (activeRunAbortRef.current === controller) {
        activeRunAbortRef.current = null;
      }
      setIsExecutingWorkflow(false);
      setTestProgress(null);
    }
  };

  const handleRunNodeOrChainTest = async (
    targetNode: WorkflowNode,
    mode: 'single' | 'chain',
    allowLivePublish = false
  ) => {
    if (!currentScenario) return;
    if (nameError) {
      setStatusMessage({ type: 'error', text: nameError });
      return;
    }

    const controller = new AbortController();
    activeRunAbortRef.current = controller;
    activeRunScenarioIdRef.current = currentScenario.id;

    const plannedNodes =
      mode === 'chain'
        ? computeChainToTarget(currentScenario.nodes || [], currentScenario.edges || [], targetNode.id)
        : [targetNode];

    setIsTestingNode(true);
    setStatusMessage(null);
    setTestProgress({
      isRunning: true,
      mode,
      percent: 2,
      activeNodeId: plannedNodes[0]?.id || targetNode.id,
      activeNodeTitle: plannedNodes[0]?.title || targetNode.title,
      statusText: `Запуск проверки: ${plannedNodes[0]?.title || targetNode.title}...`,
      steps: plannedNodes.map((n, idx) => ({
        nodeId: n.id,
        nodeTitle: n.title || 'Шаг сценария',
        nodeType: n.type,
        status: idx === 0 ? 'running' : 'pending',
        stepPercent: idx === 0 ? 5 : 0
      }))
    });

    try {
      const cleanNodes = (currentScenario.nodes || []).map((n) => {
        const copy = { ...n };
        delete copy.lastOutput;
        return copy;
      });

      const finalData = await runScenarioNodeStreamClient({
        scenarioId: currentScenario.id,
        payload: {
          scenarioId: currentScenario.id,
          scenarioSnapshot: {
            ...currentScenario,
            messageFormat: getScenarioStoredFormat(currentScenario),
            userId: activeUserId,
            nodes: cleanNodes
          },
          targetNodeId: targetNode.id,
          testMode: mode,
          allowLivePublish,
          nodeType: targetNode.type,
          config: targetNode.config || {},
          userId: activeUserId,
          telegramId
        },
        abortSignal: controller.signal,
        onProgressUpdate: (updater) => setTestProgress(updater),
        onStepRecord: (nodeId, record) =>
          setDbTestResults((prev) => ({ ...prev, [nodeId]: record }))
      });

      if (finalData?.stopped) {
        setStatusMessage({
          type: 'error',
          text: finalData.message || 'Запуск сценария остановлен пользователем. Иирки не списаны.'
        });
        fetchScenariosAndLogs();
        return;
      }

      if (finalData.testResults) setDbTestResults(finalData.testResults);
      else await fetchScenarioTestResultsFromDb(currentScenario.id);

      setTestChoiceNode(null);
      setResultModalNode(targetNode);
      const testDeliveryErr =
        finalData.deliveryError ||
        finalData.output?.publishError ||
        plannedNodes
          .map((pn) => finalData.testResults?.[pn.id]?.output)
          .find((out) => out?.published === false || out?.publishError)?.publishError ||
        (finalData.success === false ? finalData.message : '');
      setStatusMessage({
        type: testDeliveryErr ? 'error' : 'success',
        text: testDeliveryErr
          ? `Тест завершен с ошибкой доставки в Telegram: ${testDeliveryErr}`
          : `${finalData.message} ${finalData.cost > 0 ? `(Списано: ${finalData.cost} Иирок)` : '(Бесплатно)'}`
      });
      fetchScenariosAndLogs();
      void onRefreshPosts?.();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Ошибка тестирования блока' });
    } finally {
      if (activeRunAbortRef.current === controller) {
        activeRunAbortRef.current = null;
      }
      setIsTestingNode(false);
      setTestProgress(null);
    }
  };

  const handleDuplicateScenario = async (scen: Scenario) => {
    if (!scen?.id || duplicatingScenarioId) return;
    setDuplicatingScenarioId(scen.id);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/scenarios/${encodeURIComponent(scen.id)}/duplicate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: activeUserId })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Не удалось создать копию сценария');
      }
      setScenarios((prev) => [data, ...prev.filter((s) => s.id !== data.id)]);
      setStatusMessage({
        type: 'success',
        text: `Создана копия сценария «${data.name}» и сохранена на сервере.`
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Ошибка при копировании сценария'
      });
    } finally {
      setDuplicatingScenarioId(null);
    }
  };

  const applyScenarioPausePatchLocally = (data: any, fallbackId: string) => {
    setScenarios((prev) =>
      prev.map((s) => (s.id === fallbackId ? { ...s, ...data, enabled: data.enabled !== false } : s))
    );
    if (currentScenario?.id === fallbackId) {
      onUpdateCurrentScenario?.({
        ...currentScenario,
        ...data,
        enabled: data.enabled !== false
      });
    }
  };

  const handlePauseScenario = async (
    scenId: string,
    payload: { pausedUntil: string | null; durationMinutes?: number; reason?: string | null }
  ): Promise<boolean> => {
    if (!scenId || togglingScenarioId === scenId) return false;
    setTogglingScenarioId(scenId);
    onCancelPendingSave?.(scenId);
    try {
      const res = await fetch(`/api/scenarios/${encodeURIComponent(scenId)}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: activeUserId,
          pausedUntil: payload.pausedUntil,
          durationMinutes: payload.durationMinutes,
          reason: payload.reason || null
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Не удалось поставить сценарий на паузу');
      }
      applyScenarioPausePatchLocally(data, scenId);
      setPauseModalScenario(null);
      setStatusMessage({
        type: 'success',
        text: data.pausedUntil
          ? `Сценарий «${data.name || ''}» на паузе до ${formatMskShortLabel(data.pausedUntil)} (запустится автоматически).`
          : `Сценарий «${data.name || ''}» поставлен на бессрочную паузу.`
      });
      return true;
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Ошибка постановки сценария на паузу'
      });
      return false;
    } finally {
      setTogglingScenarioId(null);
    }
  };

  const handleResumeScenario = async (scenId: string): Promise<boolean> => {
    if (!scenId || togglingScenarioId === scenId) return false;
    setTogglingScenarioId(scenId);
    onCancelPendingSave?.(scenId);
    try {
      const res = await fetch(`/api/scenarios/${encodeURIComponent(scenId)}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: activeUserId })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Не удалось возобновить сценарий');
      }
      applyScenarioPausePatchLocally(data, scenId);
      setPauseModalScenario(null);
      setStatusMessage({
        type: 'success',
        text: `Сценарий «${data.name || ''}» возобновлён и активен в реальном времени.`
      });
      return true;
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Ошибка возобновления сценария'
      });
      return false;
    } finally {
      setTogglingScenarioId(null);
    }
  };

  const handleToggleScenarioEnabled = async (
    targetOrId: Scenario | string,
    explicitEnabled?: boolean
  ): Promise<boolean> => {
    const targetObj =
      typeof targetOrId === 'string'
        ? currentScenario?.id === targetOrId
          ? currentScenario
          : scenarios.find((s) => s.id === targetOrId) || null
        : targetOrId;
    const scenId = typeof targetOrId === 'string' ? targetOrId : targetOrId?.id;
    if (!scenId || togglingScenarioId === scenId) return false;

    if (explicitEnabled === true) {
      return handleResumeScenario(scenId);
    }
    if (explicitEnabled === false) {
      return handlePauseScenario(scenId, { pausedUntil: null, reason: null });
    }
    if (targetObj) {
      setPauseModalScenario(targetObj);
      return true;
    }
    return false;
  };

  const handleAutoFixWorkflow = async () => {
    if (!currentScenario || isAutoFixingWorkflow) return;
    setIsAutoFixingWorkflow(true);
    onCancelPendingSave?.(currentScenario.id);
    try {
      const fixedRes = applyScenarioAutoFix(currentScenario);
      const nextScenarioBase = fixedRes.scenario;
      const styledNodes = (nextScenarioBase.nodes || []).map((n) => ({
        ...n,
        cost: getDynamicNodeCost(n, costs, nextScenarioBase),
        subtitle: buildBasicNodeSubtitle(n, nextScenarioBase, costs)
      }));
      const cleanNodes = styledNodes.map((n) => {
        const copy = { ...n };
        delete copy.lastOutput;
        return copy;
      });
      const updatedSnapshot: Scenario = {
        ...nextScenarioBase,
        nodes: styledNodes
      };

      onUpdateCurrentScenario?.(updatedSnapshot);
      const isExisting = scenarios.some((s) => s.id === updatedSnapshot.id);
      if (isExisting) {
        const res = await fetch(`/api/scenarios/${encodeURIComponent(updatedSnapshot.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...updatedSnapshot,
            userId: activeUserId,
            nodes: cleanNodes
          })
        });
        const saved = await res.json().catch(() => null);
        if (res.ok && saved?.id) {
          setScenarios((prev) => prev.map((s) => (s.id === saved.id ? saved : s)));
          onUpdateCurrentScenario?.(saved);
        }
      }
      const summaryText =
        fixedRes.appliedFixes.length > 0
          ? `Цепочка автоматически исправлена: ${fixedRes.appliedFixes.join(' ')}`
          : 'Связи и порядок блоков выровнены и сохранены.';
      setStatusMessage({ type: 'success', text: summaryText });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Не удалось применить автоисправление цепочки'
      });
    } finally {
      setIsAutoFixingWorkflow(false);
    }
  };

  return {
    isTestingNode,
    testProgress,
    isExecutingWorkflow,
    duplicatingScenarioId,
    togglingScenarioId,
    pauseModalScenario,
    setPauseModalScenario,
    isAutoFixingWorkflow,
    handleStopScenarioRun,
    handleRunWholeScenario,
    handleRunNodeOrChainTest,
    handleDuplicateScenario,
    handleToggleScenarioEnabled,
    handlePauseScenario,
    handleResumeScenario,
    handleAutoFixWorkflow
  };
}
