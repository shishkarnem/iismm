import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Users,
  RefreshCw,
  CheckCircle2,
  UserCheck,
  UserX,
  Image as ImageIcon,
  X,
  AlertCircle,
  Loader2,
  Square,
  Minimize2,
  Maximize2,
  Pause,
  Play,
  Activity,
  Gauge,
  Sparkles
} from 'lucide-react';
import type { AdaptiveRecommendation } from './mailing/MailingProgressModal';

export interface TelegramSyncStats {
  total: number;
  withTelegramCount?: number;
  active: number;
  blocked: number;
  deleted: number;
  admins?: number;
  fullGalleryPhotos?: number;
}

interface BatchLogEntry {
  userId: string;
  telegramId: number | null;
  label: string;
  status: string;
  photoUpdated?: boolean;
  note?: string;
}

interface ServerVerifyJob {
  id: string;
  status: 'running' | 'paused' | 'completed' | 'stopped' | 'error';
  batchSize?: number;
  delayMs?: number;
  totalCount: number;
  processedCount: number;
  percent: number;
  photosUpdatedCount: number;
  stats: TelegramSyncStats;
  recentLogs: BatchLogEntry[];
  adaptiveRecommendation?: AdaptiveRecommendation | null;
  lastError: string;
}

export interface TelegramUsersSyncModalProps {
  isOpen: boolean;
  userId?: string;
  onClose: () => void;
  onReopen?: () => void;
  onSyncComplete: (stats: TelegramSyncStats) => void;
}

const EMPTY_STATS: TelegramSyncStats = {
  total: 0,
  withTelegramCount: 0,
  active: 0,
  blocked: 0,
  deleted: 0,
  admins: 1,
  fullGalleryPhotos: 0
};

export const TelegramUsersSyncModal: React.FC<TelegramUsersSyncModalProps> = ({
  isOpen,
  userId,
  onClose,
  onReopen,
  onSyncComplete
}) => {
  const [job, setJob] = useState<ServerVerifyJob | null>(null);
  const [liveBatchSize, setLiveBatchSize] = useState(8);
  const [liveDelayMs, setLiveDelayMs] = useState(350);
  const [isMinimized, setIsMinimized] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isActionLoading, setIsActionLoading] = useState(false);
  const lastCompletedIdRef = useRef<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const authHeaders = useCallback(
    () => ({
      'Content-Type': 'application/json',
      'x-user-id': String(userId || '')
    }),
    [userId]
  );

  const applyJobState = useCallback(
    (nextJob: ServerVerifyJob | null) => {
      if (!nextJob) return;
      setJob(nextJob);
      if (typeof nextJob.batchSize === 'number' && nextJob.batchSize >= 1) {
        setLiveBatchSize(nextJob.batchSize);
      }
      if (typeof nextJob.delayMs === 'number' && nextJob.delayMs >= 150) {
        setLiveDelayMs(nextJob.delayMs);
      }
      if (nextJob.lastError) setErrorMsg(nextJob.lastError);
      if (nextJob.status === 'completed' && lastCompletedIdRef.current !== nextJob.id) {
        lastCompletedIdRef.current = nextJob.id;
        if (nextJob.stats) onSyncComplete(nextJob.stats);
      }
    },
    [onSyncComplete]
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
    if (!userId) return null;
    try {
      const res = await fetch('/api/admin/tg-verify-jobs/active?kind=main_users', {
        headers: { 'x-user-id': String(userId) }
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.success && data.job) {
        return data.job as ServerVerifyJob;
      }
    } catch {}
    return null;
  }, [userId]);

  const startOrAttachJob = useCallback(
    async (forceRestart = false) => {
      setIsActionLoading(true);
      setErrorMsg('');
      try {
        const res = await fetch('/api/admin/tg-verify-jobs/start', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            kind: 'main_users',
            syncPhotos: true,
            batchSize: liveBatchSize,
            delayMs: liveDelayMs,
            forceRestart
          })
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || 'Не удалось запустить фоновую проверку');
        }
        if (data.job) {
          lastCompletedIdRef.current = null;
          applyJobState(data.job);
        }
      } catch (err: any) {
        setErrorMsg(err?.message || 'Ошибка запуска фоновой проверки');
      } finally {
        setIsActionLoading(false);
      }
    },
    [applyJobState, authHeaders, liveBatchSize, liveDelayMs]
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
        throw new Error(data?.error || 'Не удалось обновить состояние проверки');
      }
      if (data.job) applyJobState(data.job);
      if (action === 'stop' && data.job?.stats) {
        onSyncComplete(data.job.stats);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка управления фоновой задачей');
    } finally {
      setIsActionLoading(false);
    }
  };

  // On initial mount (e.g. after reload or redeploy), detect active background job automatically
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      const active = await fetchActiveJob();
      if (cancelled || !active) return;
      if (active.status === 'running' || active.status === 'paused') {
        setJob(active);
        if (!isOpen) setIsMinimized(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // When modal opens: attach to running/paused job or start a fresh background job
  useEffect(() => {
    if (!isOpen) return;
    setIsMinimized(false);
    void (async () => {
      const existing = await fetchActiveJob();
      if (existing && (existing.status === 'running' || existing.status === 'paused')) {
        applyJobState(existing);
      } else {
        await startOrAttachJob(false);
      }
    })();
  }, [isOpen]);

  // Poll server while job is running (even if minimized!)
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
  const processedCount = Number(job?.processedCount || 0);
  const totalUsers = Number(job?.totalCount || 0);
  const photosUploadedCount = Number(job?.photosUpdatedCount || 0);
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

  // Minimized floating background progress pill (survives closing modal / switching views)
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
                {isRunning ? 'Проверка TG ID (в фоне)' : 'Проверка TG ID (пауза)'}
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
            <span>{processedCount} / {totalUsers}</span>
            <span>Актив.: {stats.active} • Блок/Уд.: {stats.blocked + stats.deleted}</span>
          </div>
        </button>
      </div>
    );
  }

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/50 via-pink-200/50 via-orange-200/50 via-pink-200/50 to-sky-200/50 backdrop-blur-sm overflow-y-auto">
      <div className="my-auto w-full max-w-2xl p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0">
        <div className="rounded-[22px] bg-gradient-to-r from-sky-100/88 via-pink-100/88 via-orange-100/88 via-pink-100/88 to-sky-100/88 backdrop-blur-xl p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto min-w-0">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-pink-300/80 pb-3.5 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[17px] sm:text-[18px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent break-words">
                  Фоновая проверка пользователей Telegram
                </h3>
                <p className="text-[14px] text-slate-700 font-medium break-words">
                  Выполняется на сервере и сохраняется в базе — продолжается даже при сворачивании, обновлении страницы и перезапуске
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              {(isRunning || isPaused) && (
                <button
                  type="button"
                  onClick={handleMinimize}
                  className="px-3 py-1.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Minimize2 className="w-4 h-4" />
                  <span>Свернуть в фон</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleCloseOrDismiss}
                className="px-3 py-1.5 rounded-2xl bg-white/85 hover:bg-white border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4 text-pink-600" />
                <span>{isRunning ? 'Свернуть' : 'Закрыть'}</span>
              </button>
            </div>
          </div>

          {/* Live Progress Bar */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 border border-pink-300 space-y-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-[14px] font-extrabold text-slate-900 min-w-0">
                {isRunning ? (
                  <Loader2 className="w-4 h-4 text-pink-600 animate-spin shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-pink-600 shrink-0" />
                )}
                <span className="break-words">
                  {isRunning
                    ? `Обработано ${processedCount} из ${totalUsers} пользователей...`
                    : isPaused
                    ? `На паузе (${processedCount} из ${totalUsers})`
                    : isFinished
                    ? `Проверка завершена и сохранена в базе (${processedCount} из ${totalUsers})`
                    : `Остановлено на ${processedCount} из ${totalUsers}`}
                </span>
              </div>
              <span className="px-3 py-0.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold font-mono shrink-0">
                {percent}%
              </span>
            </div>

            <div className="w-full h-3.5 rounded-full bg-white/85 border border-pink-300 overflow-hidden p-0.5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 transition-all duration-300"
                style={{ width: `${Math.max(4, percent)}%` }}
              />
            </div>

            <div className="text-[14px] text-slate-700 font-medium flex flex-wrap items-center justify-between gap-2">
              <span>Серверный фон • автосохранение прогресса в PostgreSQL</span>
              {photosUploadedCount > 0 && (
                <span className="text-pink-700 font-bold">
                  Новых фото в галерее: +{photosUploadedCount}
                </span>
              )}
            </div>
          </div>

          {/* Live Speed & Always-Visible Adaptive Recommendations */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 border border-pink-300 space-y-3 min-w-0">
            <div className="flex items-center gap-2 text-[14px] font-extrabold text-slate-900">
              <Gauge className="w-4 h-4 text-pink-600 shrink-0" />
              <span>Скорость проверки (можно менять прямо во время процесса)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2 text-[14px] font-semibold text-slate-800 flex-wrap">
                  <span>Аккаунтов в пакете (1–100)</span>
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
                    `Собираем статистику первых пакетов... Стартовые параметры: ${liveBatchSize} акк. / ${liveDelayMs} мс.`}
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

          {/* Live Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
            <div className="p-3 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-sky-100/80 border border-pink-300 min-w-0">
              <div className="text-[14px] font-bold text-sky-800">Всего в базе</div>
              <div className="text-[20px] font-extrabold text-slate-900 font-mono mt-0.5">
                {stats.total}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-pink-300 min-w-0">
              <div className="text-[14px] font-bold text-pink-800 flex items-center gap-1">
                <UserCheck className="w-4 h-4 text-pink-600 shrink-0" />
                <span>Активные</span>
              </div>
              <div className="text-[20px] font-extrabold text-slate-900 font-mono mt-0.5">
                {stats.active}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-gradient-to-r from-pink-100/80 via-orange-100/80 to-pink-100/80 border border-pink-300 min-w-0">
              <div className="text-[14px] font-bold text-orange-800 flex items-center gap-1">
                <UserX className="w-4 h-4 text-orange-600 shrink-0" />
                <span>Блок / Удален</span>
              </div>
              <div className="text-[20px] font-extrabold text-slate-900 font-mono mt-0.5">
                {stats.blocked + stats.deleted}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-sky-100/80 border border-pink-300 min-w-0">
              <div className="text-[14px] font-bold text-sky-800 flex items-center gap-1">
                <ImageIcon className="w-4 h-4 text-sky-600 shrink-0" />
                <span>Фото в галерее</span>
              </div>
              <div className="text-[20px] font-extrabold text-slate-900 font-mono mt-0.5">
                {stats.fullGalleryPhotos ?? 0}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 border border-rose-300 text-rose-800 text-[14px] font-bold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="break-words">{errorMsg}</span>
            </div>
          )}

          {/* Live Batch Log */}
          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300 space-y-2 min-w-0">
            <div className="text-[14px] font-extrabold text-slate-900">
              Журнал хода пакетного обновления:
            </div>
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {logs.length === 0 ? (
                <div className="text-[14px] text-slate-700 font-medium py-2">
                  Запускаем фоновую проверку на сервере...
                </div>
              ) : (
                logs.map((entry, idx) => (
                  <div
                    key={`${entry.userId}-${idx}`}
                    className="px-3 py-1.5 rounded-xl bg-white/80 border border-pink-200/90 flex items-center justify-between gap-2 flex-wrap text-[14px]"
                  >
                    <div className="font-bold text-slate-900 break-words min-w-0">
                      {entry.label}
                      {entry.telegramId ? (
                        <span className="text-slate-600 font-mono ml-1.5">
                          ({entry.telegramId})
                        </span>
                      ) : null}
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-[14px] font-bold border shrink-0 ${
                        entry.status === 'Активный'
                          ? 'bg-sky-100/90 text-sky-900 border-sky-300'
                          : entry.status === 'Блок'
                          ? 'bg-orange-100/90 text-orange-900 border-orange-300'
                          : 'bg-pink-100/90 text-pink-900 border-pink-300'
                      }`}
                    >
                      {entry.note || entry.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Controls */}
          <div className="flex items-center justify-between gap-2.5 flex-wrap pt-1">
            <div className="flex items-center gap-2 flex-wrap">
              {isRunning ? (
                <>
                  <button
                    type="button"
                    disabled={isActionLoading}
                    onClick={() => void controlJob('pause')}
                    className="px-4 py-2.5 rounded-2xl bg-white/90 hover:bg-white border border-pink-300 text-slate-800 text-[14px] font-extrabold flex items-center gap-2 cursor-pointer"
                  >
                    <Pause className="w-4 h-4 text-orange-600" />
                    <span>Пауза</span>
                  </button>
                  <button
                    type="button"
                    disabled={isActionLoading}
                    onClick={() => void controlJob('stop')}
                    className="px-4 py-2.5 rounded-2xl bg-white/90 hover:bg-white border border-rose-300 text-rose-700 text-[14px] font-extrabold flex items-center gap-2 cursor-pointer"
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
                    className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs"
                  >
                    <Play className="w-4 h-4" />
                    <span>Продолжить</span>
                  </button>
                  <button
                    type="button"
                    disabled={isActionLoading}
                    onClick={() => void controlJob('stop')}
                    className="px-4 py-2.5 rounded-2xl bg-white/90 hover:bg-white border border-rose-300 text-rose-700 text-[14px] font-extrabold flex items-center gap-2 cursor-pointer"
                  >
                    <Square className="w-4 h-4" />
                    <span>Остановить</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={isActionLoading}
                  onClick={() => void startOrAttachJob(true)}
                  className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Запустить проверку заново</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleCloseOrDismiss}
              className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-extrabold cursor-pointer shadow-xs"
            >
              {isRunning ? 'Свернуть в фон' : 'Готово'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
