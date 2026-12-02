import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Gauge,
  Loader2,
  Play,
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
  onClose,
  onCampaignUpdated
}) => {
  const [liveBatchSize, setLiveBatchSize] = useState(initialBatchSize);
  const [liveDelayMs, setLiveDelayMs] = useState(initialDelayMs);
  const batchSizeRef = useRef(initialBatchSize);
  const delayMsRef = useRef(initialDelayMs);

  const [isRunning, setIsRunning] = useState(false);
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

  const abortRef = useRef(false);
  const runningCampaignIdRef = useRef<string | null>(null);

  const updateBatchSizeLive = (val: number) => {
    const maxB = campaign?.channel === 'email_html' ? 15 : 20;
    const clamped = Math.min(maxB, Math.max(1, Math.round(val) || 1));
    setLiveBatchSize(clamped);
    batchSizeRef.current = clamped;
  };

  const updateDelayMsLive = (val: number) => {
    const clamped = Math.min(30000, Math.max(200, Math.round(val) || 200));
    setLiveDelayMs(clamped);
    delayMsRef.current = clamped;
  };

  const runBatchLoop = async (targetCampaign: ActiveMailingCampaign) => {
    abortRef.current = false;
    setIsRunning(true);
    setIsFinished(false);
    setErrorMsg('');

    try {
      let hasMore = true;
      while (hasMore && !abortRef.current) {
        const res = await fetch(`/api/admin/mailing/campaigns/${targetCampaign.id}/batch`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-id': String(userId || '')
          },
          body: JSON.stringify({
            userId,
            batchSize: batchSizeRef.current,
            delayMs: delayMsRef.current
          })
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || 'Ошибка выполнения шага рассылки');
        }

        if (data.campaign) {
          setTotalRecipients(Number(data.campaign.totalRecipients || 0));
          setSentCount(Number(data.campaign.sentCount || 0));
          setFailedCount(Number(data.campaign.failedCount || 0));
          setBlockedDeletedCount(
            Number(data.campaign.blockedCount || 0) + Number(data.campaign.deletedCount || 0)
          );
        }
        if (typeof data.percent === 'number') setPercent(data.percent);
        if (typeof data.batchDurationMs === 'number') setLastBatchDurationMs(data.batchDurationMs);
        if (data.adaptiveRecommendation) setAdaptive(data.adaptiveRecommendation);
        if (Array.isArray(data.batchLogs) && data.batchLogs.length > 0) {
          setLogs((prev) => [...data.batchLogs, ...prev].slice(0, 150));
        }

        hasMore = Boolean(data.hasMore);
      }

      if (!abortRef.current) {
        setPercent(100);
        setIsFinished(true);
      }
      onCampaignUpdated();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Сбой при выполнении рассылки');
    } finally {
      setIsRunning(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !campaign) {
      abortRef.current = true;
      runningCampaignIdRef.current = null;
      return;
    }

    if (runningCampaignIdRef.current !== campaign.id) {
      runningCampaignIdRef.current = campaign.id;
      const b = initialBatchSize || campaign.batchSize || 5;
      const d = initialDelayMs || campaign.delayMs || 1000;
      setLiveBatchSize(b);
      setLiveDelayMs(d);
      batchSizeRef.current = b;
      delayMsRef.current = d;

      setTotalRecipients(campaign.totalRecipients);
      setSentCount(campaign.sentCount);
      setFailedCount(campaign.failedCount);
      setBlockedDeletedCount(campaign.blockedCount + campaign.deletedCount);
      const done = campaign.sentCount + campaign.failedCount + campaign.blockedCount + campaign.deletedCount;
      setPercent(campaign.totalRecipients > 0 ? Math.round((done / campaign.totalRecipients) * 100) : 0);
      setLogs([]);
      setAdaptive(null);
      setLastBatchDurationMs(null);
      void runBatchLoop(campaign);
    }

    return () => {
      abortRef.current = true;
    };
  }, [isOpen, campaign?.id]);

  const handleStopCampaign = async () => {
    abortRef.current = true;
    setIsRunning(false);
    if (campaign) {
      await fetch(`/api/admin/mailing/campaigns/${campaign.id}/stop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
        body: JSON.stringify({ userId })
      }).catch(() => null);
      onCampaignUpdated();
    }
  };

  if (!isOpen || !campaign) return null;

  const processed = sentCount + failedCount + blockedDeletedCount;
  const remaining = Math.max(0, totalRecipients - processed);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/50 via-pink-200/50 via-orange-200/50 via-pink-200/50 to-sky-200/50 backdrop-blur-sm overflow-y-auto">
      <div className="my-auto w-full max-w-2xl p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0">
        <div className="rounded-[22px] bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-xl p-4 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto min-w-0">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-pink-300/80 pb-3.5 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shrink-0">
                <Send className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[17px] sm:text-[18px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                  {campaign.channel === 'telegram_rich' ? 'Рассылка в Telegram (Rich)' : 'Email-рассылка (HTML)'}: {campaign.title}
                </h3>
                <p className="text-[14px] text-slate-700 font-medium break-words">
                  Пакетная отправка с живым управлением скоростью и мониторингом нагрузки
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                abortRef.current = true;
                onClose();
              }}
              className="px-3 py-1.5 rounded-2xl bg-white/85 hover:bg-white border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4 text-pink-600" />
              <span>Закрыть</span>
            </button>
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
                    ? `Отправка: обработано ${processed} из ${totalRecipients}...`
                    : isFinished
                    ? `Рассылка завершена (${processed} из ${totalRecipients})`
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

          {/* Live Speed Adjustment Controls (Editable EVEN DURING Sending) */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-[14px] font-extrabold text-slate-900">
                <Gauge className="w-4 h-4 text-pink-600 shrink-0" />
                <span>Управление скоростью на лету (применяется со следующего пакета)</span>
              </div>
              {lastBatchDurationMs !== null && (
                <span className="text-[14px] font-mono font-semibold text-sky-800">
                  Пакет за {lastBatchDurationMs} мс
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[14px] font-semibold text-slate-800">
                  <span>Размер пакета (получ.)</span>
                  <span className="font-mono font-bold text-pink-700">{liveBatchSize}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={campaign.channel === 'email_html' ? 15 : 20}
                  value={liveBatchSize}
                  onChange={(e) => updateBatchSizeLive(Number(e.target.value))}
                  className="w-full accent-pink-600 cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[14px] font-semibold text-slate-800">
                  <span>Пауза между отправками</span>
                  <span className="font-mono font-bold text-pink-700">{liveDelayMs} мс</span>
                </div>
                <input
                  type="range"
                  min={200}
                  max={6000}
                  step={100}
                  value={liveDelayMs}
                  onChange={(e) => updateDelayMsLive(Number(e.target.value))}
                  className="w-full accent-pink-600 cursor-pointer"
                />
              </div>
            </div>

            {/* Adaptive Load Monitor Recommendation */}
            {adaptive && (
              <div className="p-3 rounded-xl bg-white/80 border border-pink-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
                <div className="flex items-start gap-2 min-w-0">
                  <Activity
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      adaptive.loadLevel === 'high'
                        ? 'text-rose-600'
                        : adaptive.loadLevel === 'low'
                        ? 'text-sky-600'
                        : 'text-pink-600'
                    }`}
                  />
                  <span className="text-[14px] text-slate-900 font-medium break-words">
                    {adaptive.reason}
                  </span>
                </div>
                {adaptive.shouldAdjust && (
                  <button
                    type="button"
                    onClick={() => {
                      updateBatchSizeLive(adaptive.recommendedBatchSize);
                      updateDelayMsLive(adaptive.recommendedDelayMs);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0 shadow-2xs"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Применить рекомендацию</span>
                  </button>
                )}
              </div>
            )}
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
                  Запускаем первый пакет рассылки...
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
          <div className="flex items-center justify-between gap-2.5 flex-wrap pt-1">
            {isRunning ? (
              <button
                type="button"
                onClick={handleStopCampaign}
                className="px-4 py-2.5 rounded-2xl bg-white/90 border border-rose-300 text-rose-700 text-[14px] font-extrabold flex items-center gap-2 cursor-pointer"
              >
                <Square className="w-4 h-4" />
                <span>Остановить рассылку</span>
              </button>
            ) : remaining > 0 ? (
              <button
                type="button"
                onClick={() => void runBatchLoop(campaign)}
                className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs"
              >
                <Play className="w-4 h-4" />
                <span>Продолжить ({remaining} ост.)</span>
              </button>
            ) : (
              <span className="text-[14px] font-bold text-sky-800">Все получатели обработаны</span>
            )}

            <button
              type="button"
              onClick={() => {
                abortRef.current = true;
                onClose();
              }}
              className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-extrabold cursor-pointer shadow-xs"
            >
              Готово
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
