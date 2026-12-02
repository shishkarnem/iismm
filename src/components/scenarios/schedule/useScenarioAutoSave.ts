import { Dispatch, SetStateAction, useCallback, useEffect, useRef } from 'react';
import { Scenario, WorkflowEdge, WorkflowNode } from '../../../types';
import { buildBasicNodeSubtitle, getScenarioActiveFormat } from '../scenarioDefinitions';

interface UseScenarioAutoSaveParams {
  currentScenario: Scenario | null;
  setCurrentScenario: Dispatch<SetStateAction<Scenario | null>>;
  setScenarios: Dispatch<SetStateAction<Scenario[]>>;
  activeUserId: string;
}

export function useScenarioAutoSave({
  currentScenario,
  setCurrentScenario,
  setScenarios,
  activeUserId
}: UseScenarioAutoSaveParams) {
  const latestScenarioRef = useRef<Scenario | null>(currentScenario);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasPendingChangesRef = useRef<boolean>(false);
  const isSavingRef = useRef<boolean>(false);
  const pendingQueuedSnapshotRef = useRef<Scenario | null>(null);

  useEffect(() => {
    latestScenarioRef.current = currentScenario;
  }, [currentScenario]);

  const sendPutWithTimeout = useCallback(
    async (snapshot: Scenario, attempt = 0): Promise<any> => {
      const cleanNodes = (snapshot.nodes || []).map((n) => {
        const copy = { ...n };
        delete copy.lastOutput;
        return copy;
      });
      const edgesToSave = snapshot.edges || [];
      const activeFormat = getScenarioActiveFormat(snapshot);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);

      try {
        const res = await fetch(`/api/scenarios/${encodeURIComponent(snapshot.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            name: String(snapshot.name || '').trim() || undefined,
            nodes: cleanNodes,
            edges: edgesToSave,
            messageFormat: activeFormat,
            userId: snapshot.userId || activeUserId
          })
        });
        clearTimeout(timeoutId);
        if (!res.ok) return null;
        const saved = await res.json();
        return { saved, cleanNodes, edgesToSave };
      } catch (err) {
        clearTimeout(timeoutId);
        if (attempt < 1) {
          await new Promise((r) => setTimeout(r, 1200));
          return sendPutWithTimeout(snapshot, attempt + 1);
        }
        throw err;
      }
    },
    [activeUserId]
  );

  const persistSnapshotToServer = useCallback(
    async (snapshot: Scenario | null) => {
      if (!snapshot?.id) return;

      if (isSavingRef.current) {
        pendingQueuedSnapshotRef.current = snapshot;
        hasPendingChangesRef.current = true;
        return;
      }

      isSavingRef.current = true;
      let target: Scenario | null = snapshot;

      try {
        while (target?.id) {
          pendingQueuedSnapshotRef.current = null;
          hasPendingChangesRef.current = false;

          try {
            const result = await sendPutWithTimeout(target);
            if (result?.saved) {
              const { saved, cleanNodes, edgesToSave } = result;
              const savedId = target.id;
              setScenarios((prev) => {
                const exists = prev.some((s) => s.id === savedId);
                if (!exists) return [saved, ...prev];
                return prev.map((s) =>
                  s.id === savedId
                    ? {
                        ...s,
                        ...saved,
                        nodes: cleanNodes,
                        edges: edgesToSave
                      }
                    : s
                );
              });
              setCurrentScenario((prev) =>
                prev && prev.id === savedId
                  ? {
                      ...prev,
                      schedule: saved.schedule ?? prev.schedule,
                      nextRunAt: saved.nextRunAt ?? prev.nextRunAt
                    }
                  : prev
              );
            }
          } catch (err) {
            hasPendingChangesRef.current = true;
            console.warn('Auto-save scenario retry deferred:', err);
          }

          target = pendingQueuedSnapshotRef.current;
        }
      } finally {
        isSavingRef.current = false;
      }
    },
    [sendPutWithTimeout, setCurrentScenario, setScenarios]
  );

  const scheduleAutoSave = useCallback(
    (snapshot: Scenario, immediate: boolean) => {
      latestScenarioRef.current = snapshot;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      if (immediate) {
        void persistSnapshotToServer(snapshot);
      } else {
        hasPendingChangesRef.current = true;
        debounceTimerRef.current = setTimeout(() => {
          debounceTimerRef.current = null;
          void persistSnapshotToServer(latestScenarioRef.current);
        }, 600);
      }
    },
    [persistSnapshotToServer]
  );

  const flushPendingSave = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (latestScenarioRef.current) {
      persistSnapshotToServer(latestScenarioRef.current);
    }
  }, [persistSnapshotToServer]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (hasPendingChangesRef.current && latestScenarioRef.current) {
        persistSnapshotToServer(latestScenarioRef.current);
      }
    };
  }, [persistSnapshotToServer]);

  const saveScenarioNodesToDb = useCallback(
    async (nodesToSave: WorkflowNode[], edgesToSave: WorkflowEdge[]) => {
      const base = latestScenarioRef.current;
      if (!base?.id) return;
      const nextSnap: Scenario = { ...base, nodes: nodesToSave, edges: edgesToSave };
      latestScenarioRef.current = nextSnap;
      await persistSnapshotToServer(nextSnap);
    },
    [persistSnapshotToServer]
  );

  const handleUpdateNode = useCallback(
    (nodeId: string, updater: (node: WorkflowNode) => WorkflowNode, immediateSave = true) => {
      const base = latestScenarioRef.current;
      if (!base) return;
      const updatedNodes = (base.nodes || []).map((n) => {
        if (n.id !== nodeId) return n;
        const updated = updater(n);
        return { ...updated, subtitle: buildBasicNodeSubtitle(updated, base) };
      });
      const nextSnap: Scenario = { ...base, nodes: updatedNodes };
      latestScenarioRef.current = nextSnap;
      setCurrentScenario(nextSnap);
      scheduleAutoSave(nextSnap, immediateSave);
    },
    [scheduleAutoSave, setCurrentScenario]
  );

  return {
    latestScenarioRef,
    saveScenarioNodesToDb,
    handleUpdateNode,
    flushPendingSave,
    scheduleAutoSave
  };
}
