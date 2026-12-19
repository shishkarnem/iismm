import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  History,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Power
} from 'lucide-react';
import { normalizeRssTriggerConfig } from '../../../shared/rssFeedPresets';
import { getEffectiveScenarioPauseStatus } from '../../../shared/scenarios/pauseScheduleHelpers';
import { CollapsibleSection } from '../../ui-kit/CollapsibleSection';
import { ResponsiveActionBtn } from '../../ui-kit/ResponsiveActionBtn';
import { ScenarioPauseModal } from '../schedule/ScenarioPauseModal';

interface RssSeenHistoryItem {
  dedup_key: string;
  title?: string;
  link?: string;
  item_guid?: string;
  item_link?: string;
  item_title?: string;
  pub_date_iso?: string;
  pub_date_ms?: number;
  status?: string;
  created_at?: string;
}

interface RssFeedStateRow {
  scenario_id: string;
  feed_url?: string;
  last_item_guid?: string;
  last_item_pub_date_ms?: number;
  last_item_pub_date_iso?: string;
  last_item_title?: string;
  total_items_count?: number;
  fresh_items_count?: number;
  unseen_items_count?: number;
  seen_items_count?: number;
  last_poll_decision?: string;
  last_triggered_at?: string;
  last_checked_at?: string;
  last_error?: string;
}

interface RssStatusApiResponse {
  ok?: boolean;
  scenarioEnabled?: boolean;
  pausedUntil?: string | null;
  pausedAt?: string | null;
  pauseReason?: string | null;
  isPreviewSandbox?: boolean;
  checkIntervalMinutes?: number;
  state?: RssFeedStateRow | null;
  seenHistory?: RssSeenHistoryItem[];
  error?: string;
}

interface RssPollerStatusPanelProps {
  scenarioId?: string;
  activeUserId: string;
  scenarioEnabled?: boolean;
  config: Record<string, any>;
  onToggleScenarioEnabled?: (scenarioId: string, nextEnabled: boolean) => Promise<boolean> | void;
  onResetComplete?: () => void;
}

function formatMskDate(isoOrMs?: string | number | null): string {
  if (!isoOrMs) return '';
  const dt = new Date(isoOrMs);
  if (Number.isNaN(dt.getTime())) return String(isoOrMs);
  return dt.toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export const RssPollerStatusPanel: React.FC<RssPollerStatusPanelProps> = ({
  scenarioId,
  activeUserId,
  scenarioEnabled,
  config,
  onToggleScenarioEnabled,
  onResetComplete
}) => {
  const norm = normalizeRssTriggerConfig(config);
  const effectiveInterval = norm.checkIntervalMinutes || 5;

  const [loadingStatus, setLoadingStatus] = useState(false);
  const [checkingMode, setCheckingMode] = useState<'dry' | 'run' | null>(null);
  const [resetting, setResetting] = useState(false);
  const [togglingEnabled, setTogglingEnabled] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [statusData, setStatusData] = useState<RssStatusApiResponse | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pauseModalOpen, setPauseModalOpen] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!scenarioId || !activeUserId) return;
    setLoadingStatus(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/rss-trigger/status/${encodeURIComponent(scenarioId)}`,
        {
          headers: { 'x-user-id': activeUserId }
        }
      );
      const data: RssStatusApiResponse = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Не удалось загрузить статус автопроверки Rss');
      }
      setStatusData(data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка загрузки статуса поллера');
    } finally {
      setLoadingStatus(false);
    }
  }, [scenarioId, activeUserId]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  if (!scenarioId) return null;

  const handleCheckNow = async (dryRun: boolean) => {
    setCheckingMode(dryRun ? 'dry' : 'run');
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/rss-trigger/check-now', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': activeUserId
        },
        body: JSON.stringify({
          scenarioId,
          dryRun,
          nodeConfig: config
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Не удалось проверить обновления ленты');
      }
      setStatusData((prev) => ({
        ...(prev || {}),
        ok: true,
        state: data.state ?? prev?.state ?? null,
        seenHistory: Array.isArray(data.seenHistory) ? data.seenHistory : prev?.seenHistory || []
      }));
      const pr = data.pollResult || {};
      const parts = [
        pr.lastDecision || 'Проверка выполнена.',
        !dryRun && Number(pr.enqueuedCount || 0) > 0
          ? `Поставлено в очередь запусков: ${pr.enqueuedCount}.`
          : ''
      ].filter(Boolean);
      setFeedbackMsg(parts.join(' '));
      onResetComplete?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка при проверке обновлений Rss');
    } finally {
      setCheckingMode(null);
    }
  };

  const handleResetSeen = async () => {
    setResetting(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/rss-trigger/reset-seen', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': activeUserId
        },
        body: JSON.stringify({ scenarioId })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Не удалось сбросить историю');
      }
      setConfirmReset(false);
      setStatusData((prev) => ({
        ...(prev || {}),
        ok: true,
        state: data.state ?? prev?.state ?? null,
        seenHistory: []
      }));
      setFeedbackMsg(
        `История обработанных статей очищена (удалено записей: ${data.removedCount || 0}). Теперь можно заново запускать нейро-отбор и проверку ленты.`
      );
      onResetComplete?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка очистки истории Rss');
    } finally {
      setResetting(false);
    }
  };

  const state = statusData?.state || null;
  const seenHistory = Array.isArray(statusData?.seenHistory) ? statusData!.seenHistory : [];
  const pauseStatus = getEffectiveScenarioPauseStatus({
    enabled:
      scenarioEnabled !== undefined
        ? scenarioEnabled
        : statusData?.scenarioEnabled !== false,
    pausedUntil: statusData?.pausedUntil || null,
    pauseReason: statusData?.pauseReason || null
  });
  const effectiveEnabled = !pauseStatus.isPaused;
  const isPreview = Boolean(statusData?.isPreviewSandbox);

  const handleToggleLiveEnabled = async (
    nextVal: boolean,
    pauseOpts?: { pausedUntil: string | null; reason: string | null }
  ) => {
    if (!scenarioId || togglingEnabled) return;
    setTogglingEnabled(true);
    setErrorMsg(null);
    try {
      if (pauseOpts && !nextVal) {
        const res = await fetch(`/api/scenarios/${encodeURIComponent(scenarioId)}/pause`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: activeUserId,
            pausedUntil: pauseOpts.pausedUntil,
            reason: pauseOpts.reason
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Не удалось поставить сценарий на паузу');
        await onToggleScenarioEnabled?.(scenarioId, false);
        setStatusData((prev) => ({
          ...(prev || {}),
          ok: true,
          scenarioEnabled: false,
          pausedUntil: data.pausedUntil || null,
          pauseReason: data.pauseReason || null
        }));
      } else if (onToggleScenarioEnabled) {
        await onToggleScenarioEnabled(scenarioId, nextVal);
        setStatusData((prev) => ({
          ...(prev || {}),
          ok: true,
          scenarioEnabled: nextVal,
          pausedUntil: nextVal ? null : prev?.pausedUntil || null
        }));
      } else {
        const endpoint = nextVal
          ? `/api/scenarios/${encodeURIComponent(scenarioId)}/resume`
          : `/api/scenarios/${encodeURIComponent(scenarioId)}/pause`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: activeUserId })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Не удалось обновить статус сценария');
        setStatusData((prev) => ({
          ...(prev || {}),
          ok: true,
          scenarioEnabled: nextVal,
          pausedUntil: data.pausedUntil || null,
          pauseReason: data.pauseReason || null
        }));
      }
      setPauseModalOpen(false);
      setFeedbackMsg(
        nextVal
          ? `Сценарий включён в реальном времени — автопроверка Rss активна (каждые ${effectiveInterval} мин.).`
          : 'Сценарий поставлен на паузу — автопроверка Rss остановлена.'
      );
      await loadStatus();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка переключения активности сценария');
    } finally {
      setTogglingEnabled(false);
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300 space-y-3 text-[14px] min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-bold text-slate-900 flex items-center gap-2 min-w-0">
          <Clock size={16} className="text-pink-600 shrink-0" />
          <span className="break-words">
            Журнал автопроверки и сравнения Rss (каждые {effectiveInterval} мин.)
          </span>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          disabled={loadingStatus}
          className="px-3 py-1.5 rounded-xl bg-white/85 hover:bg-white border border-pink-300 font-semibold text-pink-700 text-[14px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55 shrink-0"
        >
          {loadingStatus ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          <span>Обновить</span>
        </button>
      </div>

      {/* Scenario ON/OFF & Preview warning */}
      {!effectiveEnabled ? (
        <div className="p-3.5 rounded-xl bg-orange-100/85 border border-orange-300 text-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 leading-snug">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle size={18} className="text-orange-600 shrink-0 mt-0.5" />
            <div className="min-w-0 break-words">
              <strong>
                {pauseStatus.isTimedPause
                  ? `Сценарий на паузе до ${pauseStatus.resumeAtLabelMsk}`
                  : 'Сценарий сейчас выключен (на паузе)'}
              </strong>{' '}
              — автопроверка Rss приостановлена.
              {pauseStatus.reason ? ` Причина: ${pauseStatus.reason}.` : ''}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={togglingEnabled}
              onClick={() => void handleToggleLiveEnabled(true)}
              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-bold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs hover:opacity-95 shrink-0 disabled:opacity-60"
            >
              {togglingEnabled ? <Loader2 size={15} className="animate-spin" /> : <Power size={15} />}
              <span>Возобновить сейчас</span>
            </button>
            <button
              type="button"
              onClick={() => setPauseModalOpen(true)}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-slate-800 font-bold text-[14px] cursor-pointer shrink-0"
            >
              Время паузы
            </button>
          </div>
        </div>
      ) : isPreview ? (
        <div className="p-3.5 rounded-xl bg-white/80 border border-sky-300 text-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 leading-snug">
          <div className="flex items-start gap-2 min-w-0">
            <Clock size={18} className="text-sky-600 shrink-0 mt-0.5" />
            <div className="min-w-0 break-words">
              <strong>Сценарий активен.</strong> В среде предпросмотра фоновый планировщик остановлен для экономии, а на основном сервере автопроверка работает каждые {effectiveInterval} мин.
            </div>
          </div>
          <button
            type="button"
            disabled={togglingEnabled}
            onClick={() => setPauseModalOpen(true)}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-slate-800 font-bold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60"
          >
            {togglingEnabled ? <Loader2 size={14} className="animate-spin" /> : <Power size={14} />}
            <span>Пауза / таймер</span>
          </button>
        </div>
      ) : (
        <div className="p-3.5 rounded-xl bg-white/80 border border-pink-200 text-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 leading-snug">
          <div className="flex items-start gap-2 min-w-0">
            <CheckCircle2 size={18} className="text-pink-600 shrink-0 mt-0.5" />
            <div className="min-w-0 break-words">
              <strong>Автопроверка активна:</strong> планировщик опрашивает ленту каждые {effectiveInterval} мин. и запускает цепочку при появлении подходящих новых записей.
            </div>
          </div>
          <button
            type="button"
            disabled={togglingEnabled}
            onClick={() => setPauseModalOpen(true)}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-slate-800 font-bold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60"
          >
            {togglingEnabled ? <Loader2 size={14} className="animate-spin" /> : <Power size={14} />}
            <span>Пауза / таймер</span>
          </button>
        </div>
      )}

      {/* Comparison explanation */}
      <div className="p-3 rounded-xl bg-white/75 border border-pink-200 text-slate-800 leading-snug break-words">
        Сравнение идет по дате публикации (pubDate), уникальному Id/ссылке и хешу текста в таблице истории — уже обработанные записи повторно не берутся.
      </div>

      {/* Metrics cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        <div className="p-2.5 rounded-xl bg-white/80 border border-pink-200 min-w-0">
          <div className="text-slate-600 font-semibold">Последняя проверка</div>
          <div className="font-bold text-slate-900 break-words mt-0.5">
            {state?.last_checked_at ? `${formatMskDate(state.last_checked_at)} Мск` : 'Ещё не выполнялась'}
          </div>
        </div>

        <div className="p-2.5 rounded-xl bg-white/80 border border-pink-200 min-w-0">
          <div className="text-slate-600 font-semibold">Последний автозапуск</div>
          <div className="font-bold text-slate-900 break-words mt-0.5">
            {state?.last_triggered_at ? `${formatMskDate(state.last_triggered_at)} Мск` : 'Не запускался'}
          </div>
        </div>

        <div className="p-2.5 rounded-xl bg-white/80 border border-pink-200 min-w-0 sm:col-span-2 lg:col-span-1">
          <div className="text-slate-600 font-semibold">Статистика ленты</div>
          <div className="font-bold text-slate-900 break-words mt-0.5">
            {state
              ? `Всего: ${state.total_items_count ?? 0} · Свежих: ${state.fresh_items_count ?? 0} · Новых: ${state.unseen_items_count ?? 0} · В истории: ${state.seen_items_count ?? seenHistory.length}`
              : 'Нажмите «Проверить обновления сейчас»'}
          </div>
        </div>
      </div>

      {(state?.last_item_pub_date_iso || state?.last_item_title) && (
        <div className="p-3 rounded-xl bg-white/80 border border-pink-200 space-y-1 min-w-0">
          <div className="font-semibold text-slate-700">
            Самая свежая статья в ленте при последней проверке:
          </div>
          <div className="font-bold text-slate-900 break-words">
            {state.last_item_title || 'Без заголовка'}
          </div>
          <div className="text-pink-700 font-semibold">
            Дата публикации (pubDate):{' '}
            {state.last_item_pub_date_iso
              ? `${formatMskDate(state.last_item_pub_date_iso)} Мск`
              : 'в ленте не указана'}
          </div>
        </div>
      )}

      {state?.last_poll_decision && (
        <div className="p-3 rounded-xl bg-white/85 border border-pink-300 text-slate-900 break-words">
          <span className="font-bold text-pink-700">Итог последней проверки: </span>
          <span>{state.last_poll_decision}</span>
        </div>
      )}

      {state?.last_error && (
        <div className="p-3 rounded-xl bg-rose-100/85 border border-rose-300 text-rose-900 font-semibold break-words">
          Последняя ошибка: {state.last_error}
        </div>
      )}

      {feedbackMsg && (
        <div className="p-3 rounded-xl bg-gradient-to-r from-sky-100/90 via-pink-100/90 to-orange-100/90 border border-pink-400 text-slate-900 font-semibold break-words">
          {feedbackMsg}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-100/85 border border-rose-300 text-rose-900 font-semibold break-words">
          {errorMsg}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 pt-1">
        <ResponsiveActionBtn
          variant="vivid"
          alwaysShowLabel
          icon={
            checkingMode === 'dry' ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <RefreshCw size={15} />
            )
          }
          label="Проверить обновления сейчас"
          disabled={checkingMode !== null || resetting}
          onClick={() => void handleCheckNow(true)}
        />

        <ResponsiveActionBtn
          variant="outline"
          alwaysShowLabel
          icon={
            checkingMode === 'run' ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Play size={15} />
            )
          }
          label="Проверить и запустить, если есть новые"
          disabled={checkingMode !== null || resetting}
          onClick={() => void handleCheckNow(false)}
        />

        {!confirmReset ? (
          <ResponsiveActionBtn
            variant="outline"
            alwaysShowLabel
            icon={<RotateCcw size={15} />}
            label="Сбросить историю обработанных"
            disabled={checkingMode !== null || resetting}
            onClick={() => setConfirmReset(true)}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2 p-2 rounded-xl bg-white/90 border border-rose-300">
            <span className="font-semibold text-slate-900">
              Очистить список уже взятых статей?
            </span>
            <ResponsiveActionBtn
              variant="danger"
              alwaysShowLabel
              icon={
                resetting ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <RotateCcw size={14} />
                )
              }
              label="Да, сбросить"
              disabled={resetting}
              onClick={() => void handleResetSeen()}
            />
            <ResponsiveActionBtn
              variant="outline"
              alwaysShowLabel
              label="Отмена"
              icon={<Clock size={14} />}
              disabled={resetting}
              onClick={() => setConfirmReset(false)}
            />
          </div>
        )}
      </div>

      {/* Collapsible recent seen history */}
      <CollapsibleSection
        title={`История обработанных записей (${seenHistory.length})`}
        summary={
          seenHistory.length > 0
            ? `Последняя: «${String(seenHistory[0]?.title || seenHistory[0]?.item_title || 'Без заголовка').slice(0, 48)}»`
            : 'История пуста — все свежие статьи считаются новыми'
        }
        icon={<History size={16} />}
        defaultOpen={false}
      >
        {seenHistory.length === 0 ? (
          <div className="text-slate-700">
            Пока нет сохранённых записей в истории этого сценария.
          </div>
        ) : (
          <div className="space-y-2">
            {seenHistory.map((item, idx) => (
              <div
                key={`${item.dedup_key}_${idx}`}
                className="p-2.5 rounded-xl bg-white/85 border border-pink-200 space-y-1 min-w-0"
              >
                <div className="font-bold text-slate-900 break-words leading-snug">
                  {item.title || item.item_title || item.link || item.item_link || 'Запись без заголовка'}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 text-[14px]">
                  <span>
                    Дата в Rss:{' '}
                    <b>
                      {item.pub_date_iso
                        ? `${formatMskDate(item.pub_date_iso)} Мск`
                        : 'не указана'}
                    </b>
                  </span>
                  {item.created_at && (
                    <span>
                      Взято: <b>{formatMskDate(item.created_at)} Мск</b>
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-100 via-pink-100 to-orange-100 border border-pink-300 font-semibold text-pink-700">
                    {item.status === 'queued' ? 'В очереди' : 'Обработано'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </CollapsibleSection>

      <ScenarioPauseModal
        target={
          pauseModalOpen && scenarioId
            ? {
                id: scenarioId,
                name: `Rss-сценарий (${norm.urls[0] || scenarioId})`,
                enabled: effectiveEnabled,
                pausedUntil: statusData?.pausedUntil || null,
                pauseReason: statusData?.pauseReason || null
              }
            : null
        }
        isSubmitting={togglingEnabled}
        onClose={() => setPauseModalOpen(false)}
        onConfirmPause={async (_id, payload) => {
          await handleToggleLiveEnabled(false, {
            pausedUntil: payload.pausedUntil,
            reason: payload.reason
          });
        }}
        onConfirmResume={async () => {
          await handleToggleLiveEnabled(true);
        }}
      />
    </div>
  );
};
