import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Gauge,
  Loader2,
  Minimize2,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  UserX,
  X
} from 'lucide-react';

export interface AdaptiveRecommendation {
  loadLevel: 'low' | 'normal' | 'high';
  avgMsPerRecipient: number;
  recommendedBatchSize: number;
  recommendedDelayMs: number;
  recommendedConcurrency?: number;
  shouldAdjust: boolean;
  reason: string;
}

export interface MailingProgressBatchLog {
  recipientId: string;
  userId: string;
  displayName: string;
  target: string;
  status: 'sent' | 'failed' | 'blocked' | 'deleted';
  note: string;
}

export interface ActiveMailingCampaign {
  id: string;
  channel: 'telegram_rich' | 'email_html';
  title: string;
  status: string;
  batchSize: number;
  delayMs: number;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  blockedCount: number;
  deletedCount: number;
}

interface MailingProgressModalProps {
  isOpen: boolean;
  campaign: ActiveMailingCampaign | null;
  userId?: string;
  initialBatchSize: number;
  initialDelayMs: number;
  initialEstimateSummary?: string;
  modalSource?: 'admin' | 'global';
  onClose: () => void;
  onCampaignUpdated: () => void;
}

export const MailingProgressModal: React.FC<MailingProgressModalProps> = ({
  isOpen,
  campaign,
  userId,
  initialBatchSize,
  initialDelayMs,
  initialEstimateSummary,
  modalSource = 'admin',
  onClose,
  onCampaignUpdated
}) => {
  const [liveBatchSize, setLiveBatchSize] = useState(initialBatchSize);
  const [liveDelayMs, setLiveDelayMs] = useState(initialDelayMs);
  const speedDebounceRef = useRef<number | null>(null);
  const speedTouchedRef = useRef(false);

  const [campaignStatus, setCampaignStatus] = useState<string>(campaign?.status || 'running');
  const [isRunning, setIsRunning] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [isResuming, setIsResuming] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [percent, setPercent] = useState(0);
  const [totalRecipients, setTotalRecipients] = useState(0);
  const [sentCount, setSentCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [blockedDeletedCount, setBlockedDeletedCount] = useState(0);
  const [logs, setLogs] = useState<MailingProgressBatchLog[]>([]);
  const [adaptive, setAdaptive] = useState<AdaptiveRecommendation | null>(null);
  const [lastBatchDurationMs, setLastBatchDurationMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const lastCampaignIdRef = useRef<string | null>(null);
  const prevStatusRef = useRef<string>('');
  const pollSeqRef = useRef<number>(0);
  const stopLockUntilRef = useRef<number>(0);
  const onCampaignUpdatedRef = useRef(onCampaignUpdated);
  onCampaignUpdatedRef.current = onCampaignUpdated;

  const notifyGlobalMonitor = useCallback(() => {
    window.dispatchEvent(new CustomEvent('iismm:mailing-updated'));
  }, []);

  const [liveConcurrency, setLiveConcurrency] = useState<number>(1);

  const pushSpeedToServer = useCallback(
    (nextBatch: number, nextDelay: number, nextConcurrency?: number) => {
      if (!campaign?.id) return;
      if (speedDebounceRef.current) {
        window.clearTimeout(speedDebounceRef.current);
      }
      speedDebounceRef.current = window.setTimeout(() => {
        void fetch(`/api/admin/mailing/campaigns/${encodeURIComponent(campaign.id)}/speed`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-id': String(userId || '')
          },
          body: JSON.stringify({
            userId,
            batchSize: nextBatch,
            delayMs: nextDelay,
            ...(typeof nextConcurrency === 'number' ? { concurrency: nextConcurrency } : {})
          })
        }).catch(() => null);
      }, 250);
    },
    [campaign?.id, userId]
  );

  const updateBatchSizeLive = (val: number) => {
    const clamped = Math.min(100, Math.max(1, Math.round(val) || 1));
    speedTouchedRef.current = true;
    setLiveBatchSize(clamped);
    pushSpeedToServer(clamped, liveDelayMs);
  };

  const updateDelayMsLive = (val: number) => {
    const clamped = Math.min(90000, Math.max(200, Math.round(val) || 200));
    speedTouchedRef.current = true;
    setLiveDelayMs(clamped);
    pushSpeedToServer(liveBatchSize, clamped);
  };

  const applySnapshot = useCallback(
    (data: any) => {
      if (data.campaign) {
        const c = data.campaign;
        const rawStatus = String(c.status || '');
        const isStopLocked = stopLockUntilRef.current > Date.now() && rawStatus !== 'completed';
        const effectiveStatus = isStopLocked ? 'stopped' : rawStatus;
        setCampaignStatus(effectiveStatus);
        setTotalRecipients(Number(c.totalRecipients || 0));
        setSentCount(Number(c.sentCount || 0));
        setFailedCount(Number(c.failedCount || 0));
        setBlockedDeletedCount(Number(c.blockedCount || 0) + Number(c.deletedCount || 0));

        if (!speedTouchedRef.current) {
          if (typeof data.batchSize === 'number' && data.batchSize > 0) {
            setLiveBatchSize(data.batchSize);
          }
          if (typeof data.delayMs === 'number' && data.delayMs >= 200) {
            setLiveDelayMs(data.delayMs);
          }
          if (typeof data.concurrency === 'number' && data.concurrency >= 1) {
            setLiveConcurrency(data.concurrency);
          }
        }

        const runningNow = isStopLocked
          ? false
          : Boolean(data.isWorkerActive) || rawStatus === 'running';
        setIsRunning(runningNow);
        setIsFinished(rawStatus === 'completed');
        if (effectiveStatus === 'stopped' || rawStatus === 'completed') {
          setIsStopping(false);
        }

        if (prevStatusRef.current && prevStatusRef.current !== effectiveStatus) {
          onCampaignUpdatedRef.current();
          notifyGlobalMonitor();
        }
        prevStatusRef.current = effectiveStatus;
      }
      if (typeof data.percent === 'number') setPercent(data.percent);
      if (typeof data.lastBatchDurationMs === 'number') {
        setLastBatchDurationMs(data.lastBatchDurationMs);
      }
      if (data.adaptiveRecommendation) setAdaptive(data.adaptiveRecommendation);
      if (Array.isArray(data.recentLogs)) setLogs(data.recentLogs);
      if (data.errorMsg) setErrorMsg(String(data.errorMsg));
    },
    [notifyGlobalMonitor]
  );

  const pollStatus = useCallback(
    async (targetId: string) => {
      const seq = ++pollSeqRef.current;
      try {
        const res = await fetch(
          `/api/admin/mailing/campaigns/${encodeURIComponent(targetId)}/status`,
          {
            headers: { 'x-user-id': String(userId || '') }
          }
        );
        const data = await res.json();
        if (seq !== pollSeqRef.current) return;
        if (lastCampaignIdRef.current !== targetId) return;
        if (res.ok && data?.success) {
          applySnapshot(data);
        }
      } catch {
        // Keep last visible state on transient poll hiccups; server continues running
      }
    },
    [applySnapshot, userId]
  );

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('iismm:mailing-modal-visibility', {
        detail: { open: Boolean(isOpen && campaign), source: modalSource, campaignId: campaign?.id || null }
      })
    );
    return () => {
      if (isOpen) {
        window.dispatchEvent(
          new CustomEvent('iismm:mailing-modal-visibility', {
            detail: { open: false, source: modalSource, campaignId: null }
          })
        );
      }
    };
  }, [isOpen, campaign, modalSource]);

  useEffect(() => {
    if (!isOpen || !campaign?.id) {
      if (speedDebounceRef.current) window.clearTimeout(speedDebounceRef.current);
      return;
    }

    if (lastCampaignIdRef.current !== campaign.id) {
      lastCampaignIdRef.current = campaign.id;
      prevStatusRef.current = campaign.status || '';
      speedTouchedRef.current = false;
      stopLockUntilRef.current = 0;
      pollSeqRef.current += 1;
      setIsStopping(false);

      const b = initialBatchSize || campaign.batchSize || 5;
      const d = initialDelayMs || campaign.delayMs || 1000;
      setLiveBatchSize(b);
      setLiveDelayMs(d);

      setCampaignStatus(campaign.status || 'running');
      setTotalRecipients(campaign.totalRecipients);
      setSentCount(campaign.sentCount);
      setFailedCount(campaign.failedCount);
      setBlockedDeletedCount(campaign.blockedCount + campaign.deletedCount);
      const done =
        campaign.sentCount + campaign.failedCount + campaign.blockedCount + campaign.deletedCount;
      setPercent(
        campaign.totalRecipients > 0 ? Math.round((done / campaign.totalRecipients) * 100) : 0
      );
      setIsRunning(campaign.status === 'running');
      setIsFinished(campaign.status === 'completed');
      setLogs([]);
      setAdaptive(null);
      setLastBatchDurationMs(null);
      setErrorMsg('');
    }

    void pollStatus(campaign.id);
    const intervalId = window.setInterval(() => {
      void pollStatus(campaign.id);
    }, 1200);

    return () => {
      window.clearInterval(intervalId);
      if (speedDebounceRef.current) window.clearTimeout(speedDebounceRef.current);
    };
  }, [isOpen, campaign?.id, initialBatchSize, initialDelayMs, pollStatus]);

  const handleStopCampaign = async () => {
    if (!campaign || isStopping) return;
    setIsStopping(true);
    setErrorMsg('');
    stopLockUntilRef.current = Date.now() + 8000;
    pollSeqRef.current += 1;
    try {
      const res = await fetch(`/api/admin/mailing/campaigns/${encodeURIComponent(campaign.id)}/stop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
        body: JSON.stringify({ userId })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Не удалось остановить рассылку');
      }
      prevStatusRef.current = 'stopped';
      if (data.snapshot?.campaign) {
        applySnapshot({
          ...data.snapshot,
          isWorkerActive: false,
          campaign: { ...data.snapshot.campaign, status: 'stopped' }
        });
      } else {
        setIsRunning(false);
        setCampaignStatus('stopped');
      }
      onCampaignUpdatedRef.current();
      notifyGlobalMonitor();
    } catch (err: any) {
      stopLockUntilRef.current = 0;
      setErrorMsg(err?.message || 'Ошибка остановки рассылки');
    } finally {
      setIsStopping(false);
    }
  };

  const handleResumeCampaign = async () => {
    if (!campaign || isRunning || isStopping || isResuming || isRetrying) return;
    setIsResuming(true);
    setErrorMsg('');
    stopLockUntilRef.current = 0;
    pollSeqRef.current += 1;
    try {
      const res = await fetch(`/api/admin/mailing/campaigns/${encodeURIComponent(campaign.id)}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
        body: JSON.stringify({
          userId,
          batchSize: liveBatchSize,
          delayMs: liveDelayMs
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Не удалось возобновить рассылку');
      }
      if (data.snapshot) applySnapshot(data.snapshot);
      else setIsRunning(true);
      setIsFinished(false);
      onCampaignUpdatedRef.current();
      notifyGlobalMonitor();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка возобновления рассылки');
    } finally {
      setIsResuming(false);
    }
  };

  const handleRetryFailedInModal = async () => {
    if (!campaign || isRunning || isStopping || isRetrying || failedCount <= 0) return;
    setIsRetrying(true);
    setErrorMsg('');
    stopLockUntilRef.current = 0;
    pollSeqRef.current += 1;
    try {
      const res = await fetch(
        `/api/admin/mailing/campaigns/${encodeURIComponent(campaign.id)}/retry-failed`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-id': String(userId || '')
          },
          body: JSON.stringify({
            userId,
            batchSize: liveBatchSize,
            delayMs: liveDelayMs
          })
        }
      );
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.campaign) {
        throw new Error(data?.error || 'Не удалось запустить повторную отправку по ошибкам');
      }
      setIsRunning(true);
      setIsFinished(false);
      setCampaignStatus('running');
      onCampaignUpdatedRef.current();
      notifyGlobalMonitor();
      await pollStatus(campaign.id);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка повторной отправки по ошибкам');
    } finally {
      setIsRetrying(false);
    }
  };

  const handleMinimizeOrClose = () => {
    // Closing/minimizing NEVER stops the server-side background worker
    onCampaignUpdated();
    notifyGlobalMonitor();
    onClose();
  };

  if (!isOpen || !campaign) return null;

  const processed = sentCount + failedCount + blockedDeletedCount;
  const remaining = Math.max(0, totalRecipients - processed);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/50 via-pink-200/50 via-orange-200/50 via-pink-200/50 to-sky-200/50 backdrop-blur-sm overflow-y-auto">
      <div className="my-auto w-full max-w-2xl p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0">
        <div className="rounded-[22px] bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-xl p-4 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto min-w-0">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-pink-300/80 pb-3.5 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shrink-0">
                <Send className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[17px] sm:text-[18px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                  {campaign.channel === 'telegram_rich' ? 'Рассылка в Telegram (Rich)' : 'Email-рассылка (HTML)'}: {campaign.title}
                </h3>
                <p className="text-[14px] text-slate-800 font-medium break-words">
                  Работает на сервере в фоне — можно свернуть окно или закрыть браузер, отправка не прервётся
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-start">
              {isRunning && (
                <button
                  type="button"
                  onClick={handleMinimizeOrClose}
                  className="px-3 py-1.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                >
                  <Minimize2 className="w-4 h-4" />
                  <span>Свернуть в фон</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleMinimizeOrClose}
                className="px-3 py-1.5 rounded-2xl bg-white/85 hover:bg-white border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4 text-pink-600" />
                <span>{isRunning ? 'Скрыть' : 'Закрыть'}</span>
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="p-4 rounded-2xl bg-white/75 border border-pink-300 space-y-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-[14px] font-extrabold text-slate-900 min-w-0">
                {isRunning ? (
                  <Loader2 className="w-4 h-4 text-pink-600 animate-spin shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                )}
                <span className="break-words">
                  {isRunning
                    ? `Фоновая отправка: обработано ${processed} из ${totalRecipients}...`
                    : isFinished
                    ? `Рассылка завершена (${processed} из ${totalRecipients})`
                    : campaignStatus === 'stopped'
                    ? `Остановлена на ${processed} из ${totalRecipients}`
                    : `Приостановлено на ${processed} из ${totalRecipients}`}
                </span>
              </div>
              <span className="px-3 py-0.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-extrabold font-mono shrink-0">
                {percent}%
              </span>
            </div>

            <div className="w-full h-3.5 rounded-full bg-white border border-pink-300 overflow-hidden p-0.5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 transition-all duration-300"
                style={{ width: `${Math.max(4, percent)}%` }}
              />
            </div>

            {initialEstimateSummary && (
              <div className="text-[14px] text-slate-700 font-medium break-words">
                {initialEstimateSummary}
              </div>
            )}
          </div>

          {/* Live Speed Adjustment Controls */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-[14px] font-extrabold text-slate-900">
                <Gauge className="w-4 h-4 text-pink-600 shrink-0" />
                <span>Управление скоростью на лету (применяется на сервере)</span>
              </div>
              {lastBatchDurationMs !== null && (
                <span className="text-[14px] font-mono font-semibold text-sky-800">
                  Пакет за {lastBatchDurationMs} мс
                  {campaign.channel === 'telegram_rich' && liveConcurrency > 1
                    ? ` • ${liveConcurrency} пот.`
                    : ''}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[14px] font-semibold text-slate-800">
                  <span>Размер пакета (1–100)</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={liveBatchSize}
                    onChange={(e) => updateBatchSizeLive(Number(e.target.value))}
                    className="w-20 px-2 py-0.5 rounded-lg bg-white/90 border border-pink-300 font-mono font-bold text-pink-700 text-[14px] text-right focus:outline-none"
                  />
                </div>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={liveBatchSize}
                  onChange={(e) => updateBatchSizeLive(Number(e.target.value))}
                  className="w-full accent-pink-600 cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[14px] font-semibold text-slate-800">
                  <span>Пауза (мс, до 90 000)</span>
                  <input
                    type="number"
                    min={200}
                    max={90000}
                    step={100}
                    value={liveDelayMs}
                    onChange={(e) => updateDelayMsLive(Number(e.target.value))}
                    className="w-24 px-2 py-0.5 rounded-lg bg-white/90 border border-pink-300 font-mono font-bold text-pink-700 text-[14px] text-right focus:outline-none"
                  />
                </div>
                <input
                  type="range"
                  min={200}
                  max={90000}
                  step={100}
                  value={liveDelayMs}
                  onChange={(e) => updateDelayMsLive(Number(e.target.value))}
                  className="w-full accent-pink-600 cursor-pointer"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white/80 border border-pink-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
              <div className="flex items-start gap-2 min-w-0">
                <Activity
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    adaptive?.loadLevel === 'high'
                      ? 'text-rose-600'
                      : adaptive?.loadLevel === 'low'
                      ? 'text-sky-600'
                      : 'text-pink-600'
                  }`}
                />
                <span className="text-[14px] text-slate-900 font-medium break-words">
                  {adaptive
                    ? adaptive.reason
                    : 'Ожидаем завершения первого пакета для расчёта живой рекомендации скорости...'}
                </span>
              </div>
              {adaptive && (
                <button
                  type="button"
                  onClick={() => {
                    speedTouchedRef.current = true;
                    const recConc = adaptive.recommendedConcurrency;
                    setLiveBatchSize(adaptive.recommendedBatchSize);
                    setLiveDelayMs(adaptive.recommendedDelayMs);
                    if (typeof recConc === 'number' && recConc >= 1) {
                      setLiveConcurrency(recConc);
                    }
                    pushSpeedToServer(
                      adaptive.recommendedBatchSize,
                      adaptive.recommendedDelayMs,
                      recConc
                    );
                  }}
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0 shadow-2xs"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {adaptive.shouldAdjust
                      ? `Применить (${adaptive.recommendedBatchSize} / ${adaptive.recommendedDelayMs} мс)`
                      : `Применить оптимум (${adaptive.recommendedBatchSize} / ${adaptive.recommendedDelayMs} мс)`}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Live Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
            <div className="p-3 rounded-2xl bg-white/80 border border-pink-300 min-w-0">
              <div className="text-[14px] font-bold text-sky-800">Всего выбрано</div>
              <div className="text-[20px] font-extrabold text-slate-900 font-mono mt-0.5">{totalRecipients}</div>
            </div>
            <div className="p-3 rounded-2xl bg-white/80 border border-pink-300 min-w-0">
              <div className="text-[14px] font-bold text-pink-700">Отправлено</div>
              <div className="text-[20px] font-extrabold text-slate-900 font-mono mt-0.5">{sentCount}</div>
            </div>
            <div className="p-3 rounded-2xl bg-white/80 border border-pink-300 min-w-0">
              <div className="text-[14px] font-bold text-rose-700">Ошибки</div>
              <div className="text-[20px] font-extrabold text-slate-900 font-mono mt-0.5">{failedCount}</div>
            </div>
            <div className="p-3 rounded-2xl bg-white/80 border border-pink-300 min-w-0">
              <div className="text-[14px] font-bold text-orange-700 flex items-center gap-1">
                <UserX className="w-4 h-4 shrink-0" />
                <span>{campaign.channel === 'telegram_rich' ? 'Блок / Удален' : 'В очереди'}</span>
              </div>
              <div className="text-[20px] font-extrabold text-slate-900 font-mono mt-0.5">
                {campaign.channel === 'telegram_rich' ? blockedDeletedCount : remaining}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-white/85 border border-rose-400 text-rose-800 text-[14px] font-bold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="break-words">{errorMsg}</span>
            </div>
          )}

          {/* Live Batch Log */}
          <div className="p-3.5 rounded-2xl bg-white/70 border border-pink-300 space-y-2 min-w-0">
            <div className="text-[14px] font-extrabold text-slate-900">
              Статус отправки по получателям:
            </div>
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {logs.length === 0 ? (
                <div className="text-[14px] text-slate-700 font-medium py-2">
                  {isRunning
                    ? 'Идёт обработка пакета на сервере...'
                    : 'Детальный журнал доступен в разделе «История → Детали».'}
                </div>
              ) : (
                logs.map((entry) => (
                  <div
                    key={entry.recipientId}
                    className="px-3 py-1.5 rounded-xl bg-white/90 border border-pink-200 flex items-center justify-between gap-2 flex-wrap text-[14px]"
                  >
                    <div className="font-bold text-slate-900 break-words min-w-0">
                      {entry.displayName}{' '}
                      <span className="text-slate-600 font-mono">({entry.target})</span>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-[14px] font-bold border shrink-0 ${
                        entry.status === 'sent'
                          ? 'bg-sky-100 text-sky-900 border-sky-300'
                          : entry.status === 'blocked' || entry.status === 'deleted'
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

          {/* Controls */}
          <div className="flex items-center justify-between gap-2.5 flex-wrap pt-1 min-h-[48px]">
            <div className="flex items-center gap-2 flex-wrap">
              {isRunning || isStopping ? (
                <button
                  type="button"
                  disabled={isStopping}
                  onClick={() => void handleStopCampaign()}
                  className="px-4 py-2.5 rounded-2xl bg-white/90 border border-rose-300 text-rose-700 text-[14px] font-extrabold flex items-center gap-2 cursor-pointer disabled:opacity-65 disabled:cursor-wait"
                >
                  {isStopping ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Square className="w-4 h-4" />
                  )}
                  <span>{isStopping ? 'Остановка...' : 'Остановить рассылку'}</span>
                </button>
              ) : (
                <>
                  {remaining > 0 && (
                    <button
                      type="button"
                      disabled={isResuming || isRetrying}
                      onClick={() => void handleResumeCampaign()}
                      className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-60"
                    >
                      <Play className="w-4 h-4" />
                      <span>{isResuming ? 'Запуск...' : `Продолжить (${remaining} ост.)`}</span>
                    </button>
                  )}
                  {failedCount > 0 && (
                    <button
                      type="button"
                      disabled={isRetrying || isResuming}
                      onClick={() => void handleRetryFailedInModal()}
                      className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-60"
                    >
                      <RotateCcw className={`w-4 h-4 ${isRetrying ? 'animate-spin' : ''}`} />
                      <span>{isRetrying ? 'Запуск...' : `Повторить по ошибкам (${failedCount})`}</span>
                    </button>
                  )}
                  {remaining === 0 && failedCount === 0 && (
                    <span className="text-[14px] font-bold text-sky-800">Все получатели обработаны</span>
                  )}
                </>
              )}
            </div>

            <button
              type="button"
              onClick={handleMinimizeOrClose}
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
