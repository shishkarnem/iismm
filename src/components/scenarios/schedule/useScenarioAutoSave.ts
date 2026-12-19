import { Dispatch, SetStateAction, useCallback, useEffect, useRef } from 'react';
import { Scenario, WorkflowEdge, WorkflowNode } from '../../../types';
import { buildBasicNodeSubtitle, getScenarioActiveFormat } from '../scenarioDefinitions';
import { stripInlineButtonsFromV2AlbumGraph } from '../../../utils/telegram/v2AlbumButtonsGuard';
import {
  getScenarioStoredFormat,
  ScenarioStoredFormat,
  syncScenarioNodesFormatMode
} from '../../../utils/formatting/scenarioFormatMode';

interface UseScenarioAutoSaveParams {
  currentScenario: Scenario | null;
  setCurrentScenario: Dispatch<SetStateAction<Scenario | null>>;
  setScenarios: Dispatch<SetStateAction<Scenario[]>>;
  activeUserId: string;
  onButtonsAutoRemoved?: () => void;
}

export function useScenarioAutoSave({
  currentScenario,
  setCurrentScenario,
  setScenarios,
  activeUserId,
  onButtonsAutoRemoved
}: UseScenarioAutoSaveParams) {
  const latestScenarioRef = useRef<Scenario | null>(currentScenario);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasPendingChangesRef = useRef<boolean>(false);
  const isSavingRef = useRef<boolean>(false);
  const pendingQueuedSnapshotRef = useRef<Scenario | null>(null);
  const deletedScenarioIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    latestScenarioRef.current = currentScenario;
  }, [currentScenario]);

  const cancelPendingAutoSave = useCallback((scenId?: string) => {
    if (scenId) {
      deletedScenarioIdsRef.current.add(scenId);
    }
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (!scenId || pendingQueuedSnapshotRef.current?.id === scenId) {
      pendingQueuedSnapshotRef.current = null;
    }
    if (!scenId || latestScenarioRef.current?.id === scenId) {
      hasPendingChangesRef.current = false;
      latestScenarioRef.current = null;
    }
  }, []);

  const sendPutWithTimeout = useCallback(
    async (snapshot: Scenario, attempt = 0): Promise<any> => {
      const cleanNodes = (snapshot.nodes || []).map((n) => {
        const copy = { ...n };
        delete copy.lastOutput;
        return copy;
      });
      const edgesToSave = snapshot.edges || [];
      const storedFormat = getScenarioStoredFormat(snapshot);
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
            messageFormat: storedFormat,
            ...(snapshot.enabled !== undefined ? { enabled: snapshot.enabled } : {}),
            userId: snapshot.userId || activeUserId
          })
        });
        clearTimeout(timeoutId);
        if (res.status === 404 || res.status === 410) {
          deletedScenarioIdsRef.current.add(snapshot.id);
          return null;
        }
        if (!res.ok) return null;
        const saved = await res.json();
        return { saved, cleanNodes, edgesToSave };
      } catch (err) {
        clearTimeout(timeoutId);
        if (attempt < 1 && !deletedScenarioIdsRef.current.has(snapshot.id)) {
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
      if (!snapshot?.id || deletedScenarioIdsRef.current.has(snapshot.id)) return;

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
            if (result?.saved && !deletedScenarioIdsRef.current.has(target.id)) {
              const { saved, cleanNodes, edgesToSave } = result;
              const savedId = target.id;
              setScenarios((prev) => {
                const exists = prev.some((s) => s.id === savedId);
                if (!exists) return prev;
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
      const fmt = getScenarioActiveFormat(base);
      const stripped = stripInlineButtonsFromV2AlbumGraph(nodesToSave, edgesToSave, fmt);
      const nextSnap: Scenario = {
        ...base,
        nodes: stripped.nodes,
        edges: stripped.edges
      };
      latestScenarioRef.current = nextSnap;
      if (stripped.removedCount > 0) {
        setCurrentScenario(nextSnap);
        onButtonsAutoRemoved?.();
      }
      await persistSnapshotToServer(nextSnap);
    },
    [onButtonsAutoRemoved, persistSnapshotToServer, setCurrentScenario]
  );

  const handleUpdateNode = useCallback(
    (nodeId: string, updater: (node: WorkflowNode) => WorkflowNode, immediateSave = true) => {
      const base = latestScenarioRef.current;
      if (!base) return;
      let nextSyncedMode: ScenarioStoredFormat | null = null;
      let updatedNodes = (base.nodes || []).map((n) => {
        if (n.id !== nodeId) return n;
        const updated = updater(n);
        if (
          updated.type === 'trigger_telegram_webhook' &&
          updated.config?.outputFormatMode &&
          updated.config?.outputFormatMode !== n.config?.outputFormatMode
        ) {
          const m = String(updated.config.outputFormatMode).toLowerCase();
          if (m === 'auto' || m === 'v2' || m === 'rich') nextSyncedMode = m;
        } else if (
          updated.type === 'trigger_rss_feed' &&
          (updated.config?.rssOutputFormat ?? updated.config?.outputFormatMode) !==
            (n.config?.rssOutputFormat ?? n.config?.outputFormatMode)
        ) {
          const m = String(
            updated.config?.rssOutputFormat ?? updated.config?.outputFormatMode ?? ''
          ).toLowerCase();
          if (m === 'auto' || m === 'v2' || m === 'rich') nextSyncedMode = m;
        } else if (
          updated.type === 'ai_rewrite' &&
          updated.config?.messageFormat &&
          updated.config?.messageFormat !== n.config?.messageFormat
        ) {
          const m = String(updated.config.messageFormat).toLowerCase();
          if (m === 'auto' || m === 'v2' || m === 'rich') nextSyncedMode = m;
        }
        return { ...updated, subtitle: buildBasicNodeSubtitle(updated, base) };
      });
      let nextMessageFormat = base.messageFormat;
      if (nextSyncedMode) {
        const syncedBase: Scenario = { ...base, messageFormat: nextSyncedMode };
        updatedNodes = syncScenarioNodesFormatMode(updatedNodes, nextSyncedMode).map((node) => ({
          ...node,
          subtitle: buildBasicNodeSubtitle(node, syncedBase)
        }));
        nextMessageFormat = nextSyncedMode;
      }
      const nextBase: Scenario = { ...base, messageFormat: nextMessageFormat, nodes: updatedNodes };
      const fmt = getScenarioActiveFormat(nextBase);
      const stripped = stripInlineButtonsFromV2AlbumGraph(
        updatedNodes,
        base.edges || [],
        fmt
      );
      const nextSnap: Scenario = {
        ...nextBase,
        nodes: stripped.nodes,
        edges: stripped.edges
      };
      latestScenarioRef.current = nextSnap;
      setCurrentScenario(nextSnap);
      if (stripped.removedCount > 0) {
        onButtonsAutoRemoved?.();
      }
      scheduleAutoSave(nextSnap, immediateSave || Boolean(nextSyncedMode) || stripped.removedCount > 0);
    },
    [onButtonsAutoRemoved, scheduleAutoSave, setCurrentScenario]
  );

  return {
    latestScenarioRef,
    saveScenarioNodesToDb,
    handleUpdateNode,
    flushPendingSave,
    scheduleAutoSave,
    cancelPendingAutoSave
  };
}
