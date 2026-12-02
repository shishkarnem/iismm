import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Gauge,
  Loader2,
  Play,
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

interface ColdBotCheckProgressModalProps {
  isOpen: boolean;
  botId: string;
  botTitle: string;
  userId?: string;
  onlyUnchecked: boolean;
  onClose: () => void;
  onCompletedOrUpdated: () => void;
}

export const ColdBotCheckProgressModal: React.FC<ColdBotCheckProgressModalProps> = ({
  isOpen,
  botId,
  botTitle,
  userId,
  onlyUnchecked,
  onClose,
  onCompletedOrUpdated
}) => {
  const [liveBatchSize, setLiveBatchSize] = useState(5);
  const [liveDelayMs, setLiveDelayMs] = useState(350);
  const batchSizeRef = useRef(5);
  const delayMsRef = useRef(350);

  const [isRunning, setIsRunning] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [percent, setPercent] = useState(0);
  const [stats, setStats] = useState<ColdBotCheckStats>({
    total: 0,
    unchecked: 0,
    active: 0,
    notSubscribed: 0,
    blocked: 0,
    deleted: 0,
    error: 0
  });
  const [logs, setLogs] = useState<CheckLogEntry[]>([]);
  const [adaptive, setAdaptive] = useState<AdaptiveRecommendation | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const abortRef = useRef(false);
  const startedKeyRef = useRef<string | null>(null);

  const updateBatchSizeLive = (val: number) => {
    const clamped = Math.min(20, Math.max(1, Math.round(val) || 1));
    setLiveBatchSize(clamped);
    batchSizeRef.current = clamped;
  };

  const updateDelayMsLive = (val: number) => {
    const clamped = Math.min(5000, Math.max(150, Math.round(val) || 150));
    setLiveDelayMs(clamped);
    delayMsRef.current = clamped;
  };

  const runLoop = async (targetOnlyUnchecked: boolean) => {
    abortRef.current = false;
    setIsRunning(true);
    setIsFinished(false);
    setErrorMsg('');

    try {
      let hasMore = true;
      let passCount = 0;
      while (hasMore && !abortRef.current) {
        passCount++;
        const res = await fetch('/api/admin/mailing/cold/tg-users/check-batch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-id': String(userId || '')
          },
          body: JSON.stringify({
            botId,
            batchSize: batchSizeRef.current,
            delayMs: delayMsRef.current,
            onlyUnchecked: passCount === 1 ? targetOnlyUnchecked : true
          })
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || 'Ошибка каскадной проверки подписки');
        }
        if (data.stats) setStats(data.stats);
        if (typeof data.percent === 'number') setPercent(data.percent);
        if (data.adaptiveRecommendation) setAdaptive(data.adaptiveRecommendation);
        if (Array.isArray(data.batchLogs) && data.batchLogs.length > 0) {
          setLogs((prev) => [...data.batchLogs, ...prev].slice(0, 150));
        }
        hasMore = Boolean(data.hasMore);
        onCompletedOrUpdated();
      }
      if (!abortRef.current) {
        setPercent(100);
        setIsFinished(true);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Сбой при проверке подписки');
    } finally {
      setIsRunning(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !botId) {
      abortRef.current = true;
      startedKeyRef.current = null;
      return;
    }
    const key = `${botId}_${onlyUnchecked ? 'u' : 'all'}`;
    if (startedKeyRef.current !== key) {
      startedKeyRef.current = key;
      setLogs([]);
      setPercent(0);
      setAdaptive(null);
      void runLoop(onlyUnchecked);
    }
    return () => {
      abortRef.current = true;
    };
  }, [isOpen, botId, onlyUnchecked]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/50 via-pink-200/50 via-orange-200/50 via-pink-200/50 to-sky-200/50 backdrop-blur-sm overflow-y-auto">
      <div className="my-auto w-full max-w-2xl p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0">
        <div className="rounded-[22px] bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-xl p-4 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto min-w-0">
          <div className="flex items-start justify-between gap-3 border-b border-pink-300/80 pb-3.5 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <span className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-[17px] sm:text-[18px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                  Каскадная проверка подписки: {botTitle}
                </h3>
                <p className="text-[14px] text-slate-700 break-words">
                  Безопасная проверка диалогов через токен стороннего бота без отправки сообщений
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                abortRef.current = true;
                onClose();
              }}
              className="px-3 py-1.5 rounded-2xl bg-white/85 border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4 text-pink-600" />
              <span>Закрыть</span>
            </button>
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
                    ? `Проверяем базу (осталось непроверенных: ${stats.unchecked})...`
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
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[14px] font-semibold text-slate-800">
                  <span>Проверок в пакете</span>
                  <span className="font-mono font-bold text-pink-700">{liveBatchSize}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={20}
                  value={liveBatchSize}
                  onChange={(e) => updateBatchSizeLive(Number(e.target.value))}
                  className="w-full accent-pink-600 cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[14px] font-semibold text-slate-800">
                  <span>Пауза между запросами</span>
                  <span className="font-mono font-bold text-pink-700">{liveDelayMs} мс</span>
                </div>
                <input
                  type="range"
                  min={150}
                  max={3000}
                  step={50}
                  value={liveDelayMs}
                  onChange={(e) => updateDelayMsLive(Number(e.target.value))}
                  className="w-full accent-pink-600 cursor-pointer"
                />
              </div>
            </div>

            {adaptive && adaptive.shouldAdjust && (
              <div className="p-3 rounded-xl bg-white/80 border border-pink-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <Activity className="w-4 h-4 text-pink-600 shrink-0 mt-0.5" />
                  <span className="text-[14px] text-slate-900 break-words">{adaptive.reason}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    updateBatchSizeLive(adaptive.recommendedBatchSize);
                    updateDelayMsLive(adaptive.recommendedDelayMs);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Применить</span>
                </button>
              </div>
            )}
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
            {isRunning ? (
              <button
                type="button"
                onClick={() => {
                  abortRef.current = true;
                  setIsRunning(false);
                }}
                className="px-4 py-2.5 rounded-2xl bg-white/90 border border-rose-300 text-rose-700 text-[14px] font-extrabold flex items-center gap-2 cursor-pointer"
              >
                <Square className="w-4 h-4" />
                <span>Приостановить</span>
              </button>
            ) : stats.unchecked > 0 ? (
              <button
                type="button"
                onClick={() => void runLoop(true)}
                className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs"
              >
                <Play className="w-4 h-4" />
                <span>Продолжить ({stats.unchecked} ост.)</span>
              </button>
            ) : (
              <span className="text-[14px] font-bold text-sky-800">
                Доступно для рассылки: {stats.active} активных подписчиков
              </span>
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
