import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Gauge,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  X
} from 'lucide-react';
import type { AdaptiveRecommendation } from '../MailingProgressModal';

export interface ColdBotCheckStats {
  total: number;
  unchecked: number;
  active: number;
  notSubscribed: number;
  blocked: number;
  deleted: number;
  error: number;
}

interface CheckLogEntry {
  id: string;
  telegramId: number;
  displayName: string;
  status: string;
  note: string;
}

interface ServerColdVerifyJob {
  id: string;
  botId: string;
  mode: 'unchecked' | 'all' | 'errors';
  status: 'running' | 'paused' | 'completed' | 'stopped' | 'error';
  batchSize: number;
  delayMs: number;
  totalCount: number;
  processedCount: number;
  percent: number;
  stats: ColdBotCheckStats;
  recentLogs: CheckLogEntry[];
  adaptiveRecommendation: AdaptiveRecommendation | null;
  lastError: string;
}

interface ColdBotCheckProgressModalProps {
  isOpen: boolean;
  botId: string;
  botTitle: string;
  userId?: string;
  onlyUnchecked: boolean;
  onlyErrors?: boolean;
  onClose: () => void;
  onReopen?: () => void;
  onCompletedOrUpdated: () => void;
}

const EMPTY_STATS: ColdBotCheckStats = {
  total: 0,
  unchecked: 0,
  active: 0,
  notSubscribed: 0,
  blocked: 0,
  deleted: 0,
  error: 0
};

export const ColdBotCheckProgressModal: React.FC<ColdBotCheckProgressModalProps> = ({
  isOpen,
  botId,
  botTitle,
  userId,
  onlyUnchecked,
  onlyErrors = false,
  onClose,
  onReopen,
  onCompletedOrUpdated
}) => {
  const [liveBatchSize, setLiveBatchSize] = useState(5);
  const [liveDelayMs, setLiveDelayMs] = useState(350);
  const [job, setJob] = useState<ServerColdVerifyJob | null>(null);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const pollTimerRef = useRef<number | null>(null);
  const lastCompletedIdRef = useRef<string | null>(null);

  const authHeaders = useCallback(
    () => ({
      'Content-Type': 'application/json',
      'x-user-id': String(userId || '')
    }),
    [userId]
  );

  const applyJobState = useCallback(
    (nextJob: ServerColdVerifyJob | null) => {
      if (!nextJob) return;
      setJob(nextJob);
      setLiveBatchSize(Number(nextJob.batchSize || 5));
      setLiveDelayMs(Number(nextJob.delayMs || 350));
      if (nextJob.lastError) setErrorMsg(nextJob.lastError);
      if (nextJob.status === 'completed' && lastCompletedIdRef.current !== nextJob.id) {
        lastCompletedIdRef.current = nextJob.id;
        onCompletedOrUpdated();
      }
    },
    [onCompletedOrUpdated]
  );

  const syncConfigToServer = async (batchSize: number, delayMs: number) => {
    if (!job?.id) return;
    try {
      await fetch(`/api/admin/tg-verify-jobs/${job.id}/config`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ batchSize, delayMs })
      });
    } catch {}
  };

  const updateBatchSizeLive = (val: number) => {
    const clamped = Math.min(100, Math.max(1, Math.round(val) || 1));
    setLiveBatchSize(clamped);
    void syncConfigToServer(clamped, liveDelayMs);
  };

  const updateDelayMsLive = (val: number) => {
    const clamped = Math.min(90000, Math.max(150, Math.round(val) || 150));
    setLiveDelayMs(clamped);
    void syncConfigToServer(liveBatchSize, clamped);
  };

  const fetchActiveJob = useCallback(async () => {
    if (!userId || !botId) return null;
    try {
      const res = await fetch(
        `/api/admin/tg-verify-jobs/active?kind=cold_bot&botId=${encodeURIComponent(botId)}`,
        { headers: { 'x-user-id': String(userId) } }
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.success && data.job) return data.job as ServerColdVerifyJob;
    } catch {}
    return null;
  }, [userId, botId]);

  const startJob = useCallback(
    async (mode: 'unchecked' | 'all' | 'errors', forceRestart = false) => {
      if (!botId) return;
      setIsActionLoading(true);
      setErrorMsg('');
      try {
        const res = await fetch('/api/admin/tg-verify-jobs/start', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            kind: 'cold_bot',
            botId,
            mode,
            batchSize: liveBatchSize,
            delayMs: liveDelayMs,
            forceRestart
          })
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || 'Ошибка запуска фоновой проверки подписки');
        }
        if (data.job) {
          lastCompletedIdRef.current = null;
          applyJobState(data.job);
        }
      } catch (err: any) {
        setErrorMsg(err?.message || 'Сбой запуска проверки подписки');
      } finally {
        setIsActionLoading(false);
      }
    },
    [botId, liveBatchSize, liveDelayMs, authHeaders, applyJobState]
  );

  const controlJob = async (action: 'pause' | 'resume' | 'stop') => {
    if (!job?.id) return;
    setIsActionLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/admin/tg-verify-jobs/${job.id}/${action}`, {
        method: 'POST',
        headers: authHeaders()
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Ошибка управления проверкой');
      }
      if (data.job) applyJobState(data.job);
      onCompletedOrUpdated();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка управления фоновой задачей');
    } finally {
      setIsActionLoading(false);
    }
  };

  // Detect active/paused job after reload or bot selection
  useEffect(() => {
    if (!userId || !botId) return;
    let cancelled = false;
    void (async () => {
      const existing = await fetchActiveJob();
      if (cancelled || !existing) return;
      if (existing.status === 'running' || existing.status === 'paused') {
        applyJobState(existing);
        if (!isOpen) setIsMinimized(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, botId]);

  useEffect(() => {
    if (!isOpen || !botId) return;
    setIsMinimized(false);
    const mode: 'unchecked' | 'all' | 'errors' = onlyErrors
      ? 'errors'
      : onlyUnchecked
      ? 'unchecked'
      : 'all';
    void (async () => {
      const existing = await fetchActiveJob();
      if (existing && (existing.status === 'running' || existing.status === 'paused')) {
        applyJobState(existing);
      } else {
        await startJob(mode, true);
      }
    })();
  }, [isOpen, botId, onlyUnchecked, onlyErrors]);

  // Poll server while running (continues even when minimized!)
  useEffect(() => {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (!job?.id || job.status !== 'running') return;

    pollTimerRef.current = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/admin/tg-verify-jobs/${job.id}`, {
          headers: { 'x-user-id': String(userId || '') }
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.success && data.job) {
          applyJobState(data.job);
        }
      } catch {}
    }, 1200);

    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [job?.id, job?.status, userId, applyJobState]);

  const isRunning = job?.status === 'running';
  const isPaused = job?.status === 'paused';
  const isFinished = job?.status === 'completed';
  const stats = job?.stats && typeof job.stats.total === 'number' ? job.stats : EMPTY_STATS;
  const percent = Number(job?.percent || 0);
  const logs = Array.isArray(job?.recentLogs) ? job.recentLogs : [];
  const adaptive = job?.adaptiveRecommendation || null;

  const handleMinimize = () => {
    setIsMinimized(true);
    onClose();
  };

  const handleCloseOrDismiss = () => {
    if (isRunning) {
      setIsMinimized(true);
    } else {
      setIsMinimized(false);
    }
    onClose();
  };

  if (!isOpen && isMinimized && job && (isRunning || isPaused)) {
    return (
      <div className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm p-[2px] rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-xl">
        <button
          type="button"
          onClick={() => {
            setIsMinimized(false);
            onReopen?.();
          }}
          className="w-full rounded-[14px] bg-gradient-to-r from-sky-100/92 via-pink-100/92 via-orange-100/92 via-pink-100/92 to-sky-100/92 backdrop-blur-xl px-4 py-3 text-left cursor-pointer space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {isRunning ? (
                <Loader2 className="w-4 h-4 text-pink-600 animate-spin shrink-0" />
              ) : (
                <Pause className="w-4 h-4 text-orange-600 shrink-0" />
              )}
              <span className="text-[14px] font-extrabold text-slate-900 truncate">
                {isRunning ? `Проверка ${botTitle}` : `Пауза: ${botTitle}`}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold font-mono">
                {percent}%
              </span>
              <Maximize2 className="w-4 h-4 text-pink-600" />
            </div>
          </div>
          <div className="w-full h-2.5 rounded-full bg-white/85 border border-pink-300 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 transition-all duration-300"
              style={{ width: `${Math.max(4, percent)}%` }}
            />
          </div>
          <div className="text-[14px] font-semibold text-slate-800 flex items-center justify-between gap-2 flex-wrap">
            <span>Активны: {stats.active}</span>
            <span>Ост.: {stats.unchecked} • Блок/Уд.: {stats.blocked + stats.deleted}</span>
          </div>
        </button>
      </div>
    );
  }

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/50 via-pink-200/50 via-orange-200/50 via-pink-200/50 to-sky-200/50 backdrop-blur-sm overflow-y-auto">
      <div className="my-auto w-full max-w-2xl p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0">
        <div className="rounded-[22px] bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-xl p-4 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-pink-300/80 pb-3.5 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <span className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-[17px] sm:text-[18px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                  Фоновая проверка подписки: {botTitle}
                </h3>
                <p className="text-[14px] text-slate-700 break-words">
                  Идёт на сервере с сохранением в базе — продолжается даже при сворачивании, обновлении страницы и перезапуске
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              {(isRunning || isPaused) && (
                <button
                  type="button"
                  onClick={handleMinimize}
                  className="px-3 py-1.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Minimize2 className="w-4 h-4" />
                  <span>Свернуть в фон</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleCloseOrDismiss}
                className="px-3 py-1.5 rounded-2xl bg-white/85 border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4 text-pink-600" />
                <span>{isRunning ? 'Свернуть' : 'Закрыть'}</span>
              </button>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-white/75 border border-pink-300 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-[14px] font-extrabold text-slate-900">
                {isRunning ? (
                  <Loader2 className="w-4 h-4 text-pink-600 animate-spin shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                )}
                <span>
                  {isRunning
                    ? `Проверяем базу в фоне (осталось непроверенных: ${stats.unchecked})...`
                    : isPaused
                    ? `Проверка на паузе (осталось: ${stats.unchecked})`
                    : isFinished
                    ? 'Каскадная проверка подписки завершена'
                    : 'Проверка приостановлена'}
                </span>
              </div>
              <span className="px-3 py-0.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-extrabold font-mono">
                {percent}%
              </span>
            </div>

            <div className="w-full h-3.5 rounded-full bg-white border border-pink-300 overflow-hidden p-0.5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 transition-all duration-300"
                style={{ width: `${Math.max(4, percent)}%` }}
              />
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 space-y-3">
            <div className="flex items-center gap-2 text-[14px] font-extrabold text-slate-900">
              <Gauge className="w-4 h-4 text-pink-600 shrink-0" />
              <span>Скорость проверки (можно менять прямо во время процесса)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2 text-[14px] font-semibold text-slate-800 flex-wrap">
                  <span>Проверок в пакете (1–100)</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={liveBatchSize}
                    onChange={(e) => updateBatchSizeLive(Number(e.target.value))}
                    className="w-20 px-2 py-0.5 rounded-lg bg-white border border-pink-300 text-[14px] font-mono font-bold text-pink-700 text-right"
                  />
                </div>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={Math.min(100, Math.max(1, liveBatchSize))}
                  onChange={(e) => updateBatchSizeLive(Number(e.target.value))}
                  className="w-full accent-pink-600 cursor-pointer"
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2 text-[14px] font-semibold text-slate-800 flex-wrap">
                  <span>Пауза (150–90 000 мс)</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={150}
                      max={90000}
                      step={50}
                      value={liveDelayMs}
                      onChange={(e) => updateDelayMsLive(Number(e.target.value))}
                      className="w-24 px-2 py-0.5 rounded-lg bg-white border border-pink-300 text-[14px] font-mono font-bold text-pink-700 text-right"
                    />
                    <span className="text-[14px] text-slate-700">мс</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={150}
                  max={90000}
                  step={50}
                  value={Math.min(90000, Math.max(150, liveDelayMs))}
                  onChange={(e) => updateDelayMsLive(Number(e.target.value))}
                  className="w-full accent-pink-600 cursor-pointer"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white/80 border border-pink-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
              <div className="flex items-start gap-2 min-w-0">
                <Activity className="w-4 h-4 text-pink-600 shrink-0 mt-0.5" />
                <div className="text-[14px] text-slate-900 break-words min-w-0">
                  {adaptive?.reason ||
                    `Собираем статистику первых пакетов... Стартовые параметры: ${liveBatchSize} ID / ${liveDelayMs} мс.`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const recBatch = Math.min(100, Math.max(1, adaptive?.recommendedBatchSize ?? 8));
                  const recDelay = Math.min(90000, Math.max(150, adaptive?.recommendedDelayMs ?? 350));
                  setLiveBatchSize(recBatch);
                  setLiveDelayMs(recDelay);
                  void syncConfigToServer(recBatch, recDelay);
                }}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold flex items-center justify-center gap-1 cursor-pointer shrink-0 text-center max-w-full"
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>
                  {adaptive
                    ? adaptive.shouldAdjust
                      ? `Применить (${adaptive.recommendedBatchSize} / ${adaptive.recommendedDelayMs} мс)`
                      : `Применить оптимум (${adaptive.recommendedBatchSize} / ${adaptive.recommendedDelayMs} мс)`
                    : 'Применить (8 / 350 мс)'}
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-2xl bg-white/80 border border-pink-300">
              <div className="text-[14px] font-bold text-sky-800">Активны</div>
              <div className="text-[20px] font-extrabold font-mono text-slate-900">{stats.active}</div>
            </div>
            <div className="p-3 rounded-2xl bg-white/80 border border-pink-300">
              <div className="text-[14px] font-bold text-orange-700">Не подписаны</div>
              <div className="text-[20px] font-extrabold font-mono text-slate-900">{stats.notSubscribed}</div>
            </div>
            <div className="p-3 rounded-2xl bg-white/80 border border-pink-300">
              <div className="text-[14px] font-bold text-rose-700">Блок / Удалён</div>
              <div className="text-[20px] font-extrabold font-mono text-slate-900">
                {stats.blocked + stats.deleted}
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-white/80 border border-pink-300">
              <div className="text-[14px] font-bold text-pink-700">Не проверено</div>
              <div className="text-[20px] font-extrabold font-mono text-slate-900">{stats.unchecked}</div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-white/85 border border-rose-400 text-rose-800 text-[14px] font-bold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="break-words">{errorMsg}</span>
            </div>
          )}

          <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-300 space-y-2">
            <div className="text-[14px] font-extrabold text-slate-900">Журнал проверки по ID:</div>
            <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
              {logs.length === 0 ? (
                <div className="text-[14px] text-slate-700 py-2">Выполняем проверку первых ID...</div>
              ) : (
                logs.map((entry) => (
                  <div
                    key={`${entry.id}_${entry.telegramId}`}
                    className="px-3 py-1.5 rounded-xl bg-white/90 border border-pink-200 flex items-center justify-between gap-2 flex-wrap text-[14px]"
                  >
                    <div className="font-bold text-slate-900 break-words">
                      {entry.displayName}{' '}
                      <span className="text-slate-600 font-mono">({entry.telegramId})</span>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-[14px] font-bold border ${
                        entry.status === 'Активный'
                          ? 'bg-sky-100 text-sky-900 border-sky-300'
                          : entry.status === 'Не подписан'
                          ? 'bg-orange-100 text-orange-900 border-orange-300'
                          : 'bg-rose-100 text-rose-900 border-rose-300'
                      }`}
                    >
                      {entry.note}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2.5 flex-wrap pt-1">
            <div className="flex items-center gap-2 flex-wrap">
              {isRunning ? (
                <>
                  <button
                    type="button"
                    disabled={isActionLoading}
                    onClick={() => void controlJob('pause')}
                    className="px-4 py-2.5 rounded-2xl bg-white/90 border border-pink-300 text-slate-800 text-[14px] font-extrabold flex items-center gap-2 cursor-pointer"
                  >
                    <Pause className="w-4 h-4 text-orange-600" />
                    <span>Пауза</span>
                  </button>
                  <button
                    type="button"
                    disabled={isActionLoading}
                    onClick={() => void controlJob('stop')}
                    className="px-4 py-2.5 rounded-2xl bg-white/90 border border-rose-300 text-rose-700 text-[14px] font-extrabold flex items-center gap-2 cursor-pointer"
                  >
                    <Square className="w-4 h-4" />
                    <span>Остановить</span>
                  </button>
                </>
              ) : isPaused ? (
                <>
                  <button
                    type="button"
                    disabled={isActionLoading}
                    onClick={() => void controlJob('resume')}
                    className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs"
                  >
                    <Play className="w-4 h-4" />
                    <span>Продолжить</span>
                  </button>
                  <button
                    type="button"
                    disabled={isActionLoading}
                    onClick={() => void controlJob('stop')}
                    className="px-4 py-2.5 rounded-2xl bg-white/90 border border-rose-300 text-rose-700 text-[14px] font-extrabold flex items-center gap-2 cursor-pointer"
                  >
                    <Square className="w-4 h-4" />
                    <span>Остановить</span>
                  </button>
                </>
              ) : (
                <>
                  {stats.unchecked > 0 && (
                    <button
                      type="button"
                      disabled={isActionLoading}
                      onClick={() => void startJob('unchecked', true)}
                      className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs"
                    >
                      <Play className="w-4 h-4" />
                      <span>Продолжить ({stats.unchecked} ост.)</span>
                    </button>
                  )}
                  {stats.error > 0 && (
                    <button
                      type="button"
                      disabled={isActionLoading}
                      onClick={() => void startJob('errors', true)}
                      className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Повторить ошибки ({stats.error})</span>
                    </button>
                  )}
                  {stats.unchecked === 0 && stats.error === 0 && (
                    <span className="text-[14px] font-bold text-sky-800">
                      Доступно для рассылки: {stats.active} активных подписчиков
                    </span>
                  )}
                </>
              )}
            </div>

            <button
              type="button"
              onClick={handleCloseOrDismiss}
              className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-extrabold cursor-pointer shadow-xs"
            >
              {isRunning ? 'Свернуть в фон' : 'Готово'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
