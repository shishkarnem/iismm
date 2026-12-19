import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Clock, Loader2, PauseCircle, PlayCircle, X } from 'lucide-react';
import {
  computePausedUntilFromMskInputs,
  computeTomorrowMskTimeIso,
  formatMskDateTimeLabel,
  formatRemainingDurationRu,
  getEffectiveScenarioPauseStatus,
  toMskDateAndTimeInputs
} from '../../../shared/scenarios/pauseScheduleHelpers';
import { ResponsiveActionBtn } from '../../ui-kit/ResponsiveActionBtn';

export interface ScenarioPauseModalTarget {
  id: string;
  name: string;
  enabled?: boolean;
  pausedUntil?: string | null;
  pauseReason?: string | null;
}

interface ScenarioPauseModalProps {
  target: ScenarioPauseModalTarget | null;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirmPause: (
    targetId: string,
    payload: { pausedUntil: string | null; durationMinutes?: number; reason: string | null }
  ) => Promise<void> | void;
  onConfirmResume: (targetId: string) => Promise<void> | void;
}

const DURATION_PRESETS: Array<{ key: string; label: string; minutes?: number; tomorrow09?: boolean }> = [
  { key: '1h', label: 'На 1 час', minutes: 60 },
  { key: '3h', label: 'На 3 часа', minutes: 180 },
  { key: '6h', label: 'На 6 часов', minutes: 360 },
  { key: '12h', label: 'На 12 часов', minutes: 720 },
  { key: '24h', label: 'На 24 часа', minutes: 1440 },
  { key: '3d', label: 'На 3 дня', minutes: 4320 },
  { key: '7d', label: 'На 7 дней', minutes: 10080 },
  { key: 'tomorrow09', label: 'До завтра 09:00 Мск', tomorrow09: true }
];

export const ScenarioPauseModal: React.FC<ScenarioPauseModalProps> = ({
  target,
  isSubmitting = false,
  onClose,
  onConfirmPause,
  onConfirmResume
}) => {
  const [pauseMode, setPauseMode] = useState<'indefinite' | 'timed'>('timed');
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>('3h');
  const [dateInput, setDateInput] = useState<string>('');
  const [timeInput, setTimeInput] = useState<string>('09:00');
  const [reasonInput, setReasonInput] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);

  const currentStatus = useMemo(
    () => (target ? getEffectiveScenarioPauseStatus(target) : null),
    [target]
  );

  useEffect(() => {
    if (!target) return;
    setLocalError(null);
    setReasonInput(String(target.pauseReason || ''));
    if (target.pausedUntil && Number.isFinite(Date.parse(target.pausedUntil))) {
      const msk = toMskDateAndTimeInputs(target.pausedUntil);
      setDateInput(msk.date);
      setTimeInput(msk.time);
      setPauseMode('timed');
      setSelectedPresetKey('custom');
    } else {
      const defIso = new Date(Date.now() + 3 * 3600 * 1000).toISOString();
      const msk = toMskDateAndTimeInputs(defIso);
      setDateInput(msk.date);
      setTimeInput(msk.time);
      setPauseMode('timed');
      setSelectedPresetKey('3h');
    }
  }, [target]);

  if (!target) return null;

  const computedUntilIso =
    pauseMode === 'timed' ? computePausedUntilFromMskInputs(dateInput, timeInput) : null;
  const computedDiffMs = computedUntilIso ? Date.parse(computedUntilIso) - Date.now() : 0;

  const applyPreset = (preset: (typeof DURATION_PRESETS)[number]) => {
    setLocalError(null);
    setPauseMode('timed');
    setSelectedPresetKey(preset.key);
    const targetIso = preset.tomorrow09
      ? computeTomorrowMskTimeIso(9, 0)
      : new Date(Date.now() + (preset.minutes || 180) * 60 * 1000).toISOString();
    const msk = toMskDateAndTimeInputs(targetIso);
    setDateInput(msk.date);
    setTimeInput(msk.time);
  };

  const handleSavePause = async () => {
    setLocalError(null);
    if (pauseMode === 'timed') {
      if (!computedUntilIso || computedDiffMs <= 30 * 1000) {
        setLocalError('Выберите дату и время возобновления в будущем (по московскому времени).');
        return;
      }
      await onConfirmPause(target.id, {
        pausedUntil: computedUntilIso,
        reason: reasonInput.trim() || null
      });
      return;
    }
    await onConfirmPause(target.id, {
      pausedUntil: null,
      reason: reasonInput.trim() || null
    });
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-white/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-sky-100/95 via-pink-100/95 via-orange-100/95 via-pink-100/95 to-sky-100/95 backdrop-blur-md rounded-[22.5px] p-4 sm:p-6 space-y-4 text-[14px] text-slate-900">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-pink-300/70 pb-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="p-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shrink-0 mt-0.5">
                <CalendarClock size={18} />
              </span>
              <div className="min-w-0">
                <h3 className="text-[17px] font-bold bg-gradient-to-r from-sky-700 via-pink-600 to-orange-600 bg-clip-text text-transparent">
                  Пауза и автовозобновление
                </h3>
                <p className="text-[14px] font-semibold text-slate-800 break-words">
                  {target.name}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть окно паузы"
              className="min-w-[38px] min-h-[38px] rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-800 flex items-center justify-center cursor-pointer shrink-0"
            >
              <X size={18} />
            </button>
          </div>

          {/* Current Pause Status Banner */}
          {currentStatus?.isPaused ? (
            <div className="p-3.5 rounded-2xl bg-white/85 border border-pink-300 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <PauseCircle size={16} className="text-pink-600 shrink-0" />
                    <span>
                      {currentStatus.isTimedPause
                        ? `На паузе до ${currentStatus.resumeAtLabelMsk}`
                        : 'Поставлен на бессрочную паузу'}
                    </span>
                  </div>
                  {currentStatus.isTimedPause && currentStatus.remainingText && (
                    <div className="text-slate-700">
                      До автозапуска осталось: <b>{currentStatus.remainingText}</b>
                    </div>
                  )}
                  {currentStatus.reason && (
                    <div className="text-slate-700 break-words">
                      Причина: {currentStatus.reason}
                    </div>
                  )}
                </div>
                <ResponsiveActionBtn
                  variant="vivid"
                  alwaysShowLabel
                  icon={
                    isSubmitting ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <PlayCircle size={15} />
                    )
                  }
                  label="Возобновить сейчас"
                  disabled={isSubmitting}
                  onClick={() => void onConfirmResume(target.id)}
                />
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-2xl bg-white/80 border border-sky-300 text-slate-800">
              Сейчас сценарий <b className="text-sky-700">активен</b>. Вы можете остановить его до ручного включения или задать точное время автоматического возобновления по Мск.
            </div>
          )}

          {/* Mode Selection (vertical-friendly 2 cards) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                setPauseMode('timed');
              }}
              className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                pauseMode === 'timed'
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-white shadow-sm'
                  : 'bg-white/85 text-slate-900 border-pink-300 hover:bg-white'
              }`}
            >
              <div className="font-bold flex items-center gap-1.5">
                <Clock size={15} className="shrink-0" />
                <span>Остановить на время</span>
              </div>
              <div className={`mt-1 text-[14px] ${pauseMode === 'timed' ? 'text-white/95' : 'text-slate-700'}`}>
                Автоматически возобновится в выбранную дату и час Мск
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                setPauseMode('indefinite');
              }}
              className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                pauseMode === 'indefinite'
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-white shadow-sm'
                  : 'bg-white/85 text-slate-900 border-pink-300 hover:bg-white'
              }`}
            >
              <div className="font-bold flex items-center gap-1.5">
                <PauseCircle size={15} className="shrink-0" />
                <span>Бессрочная пауза</span>
              </div>
              <div className={`mt-1 text-[14px] ${pauseMode === 'indefinite' ? 'text-white/95' : 'text-slate-700'}`}>
                Выключен, пока вы сами не нажмёте «Возобновить»
              </div>
            </button>
          </div>

          {/* Timed Pause Presets + Exact Date/Time MSK */}
          {pauseMode === 'timed' && (
            <div className="p-3.5 rounded-2xl bg-white/85 border border-pink-300 space-y-3">
              <div className="font-bold text-slate-900">Быстрый выбор длительности паузы:</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {DURATION_PRESETS.map((preset) => {
                  const active = selectedPresetKey === preset.key;
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`px-2.5 py-2 rounded-xl text-[14px] font-bold border cursor-pointer transition-all text-center ${
                        active
                          ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-white shadow-2xs'
                          : 'bg-gradient-to-r from-sky-50 via-pink-50 to-orange-50 text-slate-900 border-pink-200 hover:border-pink-400'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block font-semibold text-slate-800 mb-1">
                    Дата возобновления (Мск)
                  </label>
                  <input
                    type="date"
                    value={dateInput}
                    onChange={(e) => {
                      setSelectedPresetKey('custom');
                      setDateInput(e.target.value);
                    }}
                    className="w-full bg-white border border-pink-300 rounded-xl px-3 py-2 text-[14px] font-semibold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-800 mb-1">
                    Время возобновления (Мск)
                  </label>
                  <input
                    type="time"
                    value={timeInput}
                    onChange={(e) => {
                      setSelectedPresetKey('custom');
                      setTimeInput(e.target.value);
                    }}
                    className="w-full bg-white border border-pink-300 rounded-xl px-3 py-2 text-[14px] font-semibold text-slate-900"
                  />
                </div>
              </div>

              {computedUntilIso && computedDiffMs > 0 && (
                <div className="p-2.5 rounded-xl bg-gradient-to-r from-sky-50 via-pink-50 to-orange-50 border border-pink-200 text-slate-900 font-medium">
                  Автовозобновление сработает: <b>{formatMskDateTimeLabel(computedUntilIso)}</b> (через{' '}
                  {formatRemainingDurationRu(computedDiffMs)}).
                </div>
              )}
            </div>
          )}

          {/* Optional Reason */}
          <div>
            <label className="block font-semibold text-slate-800 mb-1">
              Комментарий или причина паузы (необязательно)
            </label>
            <input
              type="text"
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              placeholder="Например: пауза на праздники или доработка контент-плана"
              className="w-full bg-white/90 border border-pink-300 rounded-xl px-3.5 py-2 text-[14px] text-slate-900"
            />
          </div>

          {localError && (
            <div className="p-3 rounded-xl bg-rose-100/90 border border-rose-300 text-rose-900 font-semibold">
              {localError}
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 pt-2 border-t border-pink-300/70">
            <ResponsiveActionBtn
              variant="outline"
              alwaysShowLabel
              icon={<X size={15} />}
              label="Отмена"
              disabled={isSubmitting}
              onClick={onClose}
            />
            <ResponsiveActionBtn
              variant="vivid"
              alwaysShowLabel
              icon={
                isSubmitting ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <PauseCircle size={15} />
                )
              }
              label={
                pauseMode === 'timed'
                  ? currentStatus?.isPaused
                    ? 'Обновить таймер паузы'
                    : 'Поставить на паузу по времени'
                  : 'Поставить на бессрочную паузу'
              }
              disabled={isSubmitting}
              onClick={() => void handleSavePause()}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
