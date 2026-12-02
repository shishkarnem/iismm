import React from 'react';
import { Globe, Clock, Lock, Unlock, CalendarPlus, AlertTriangle } from 'lucide-react';
import { MiniAudioField } from '../../MiniAudioField';
import {
  TIMEZONE_OPTIONS,
  REMINDER_OPTIONS,
  BOT_CHECK_OPTIONS,
  QUICK_RULES_TEMPLATES
} from './folderEditorTypes';
import {
  computeRecruitmentDeadlinePreset,
  normalizeFolderStatus
} from '../../../shared/promoLifecycle';
import { fromMskInputString, toMskInputString } from '../../../utils/timezones';

interface FolderScheduleSectionProps {
  isEdit: boolean;
  folderStatus?: string;
  acceptedCount?: number;
  minParticipants: number;
  setMinParticipants: (v: number) => void;
  minSubscribers: number;
  setMinSubscribers: (v: number) => void;
  maxParticipants: number;
  setMaxParticipants: (v: number) => void;
  scheduledAt: string;
  setScheduledAt: (v: string) => void;
  recruitmentDeadlineAt: string;
  setRecruitmentDeadlineAt: (v: string) => void;
  timezone: string;
  setTimezone: (v: string) => void;
  reminderBeforeMinutes: number;
  setReminderBeforeMinutes: (v: number) => void;
  botCheckBeforeMinutes: number;
  setBotCheckBeforeMinutes: (v: number) => void;
  rulesInstruction: string;
  setRulesInstruction: (v: string) => void;
  recruitmentActionError?: string | null;
  isRecruitmentBusy?: boolean;
  onCloseRecruitment?: () => void;
  onReopenRecruitment?: () => void;
  onPostponeWeek?: () => void;
  onRequestDeleteFolder?: () => void;
}

export const FolderScheduleSection: React.FC<FolderScheduleSectionProps> = ({
  isEdit,
  folderStatus,
  acceptedCount = 0,
  minParticipants,
  setMinParticipants,
  minSubscribers,
  setMinSubscribers,
  maxParticipants,
  setMaxParticipants,
  scheduledAt,
  setScheduledAt,
  recruitmentDeadlineAt,
  setRecruitmentDeadlineAt,
  timezone,
  setTimezone,
  reminderBeforeMinutes,
  setReminderBeforeMinutes,
  botCheckBeforeMinutes,
  setBotCheckBeforeMinutes,
  rulesInstruction,
  setRulesInstruction,
  recruitmentActionError,
  isRecruitmentBusy,
  onCloseRecruitment,
  onReopenRecruitment,
  onPostponeWeek,
  onRequestDeleteFolder
}) => {
  const normalizedStatus = normalizeFolderStatus(folderStatus);
  const canManageRecruitment =
    isEdit && normalizedStatus !== 'publishing' && normalizedStatus !== 'archived';

  const applyDeadlinePreset = (hoursBefore: 1 | 3 | 24) => {
    const iso = computeRecruitmentDeadlinePreset(fromMskInputString(scheduledAt), hoursBefore);
    setRecruitmentDeadlineAt(toMskInputString(iso));
  };

  return (
    <div className="p-4 sm:p-5 rounded-3xl bg-white/85 border border-pink-200 space-y-4 shadow-2xs">
      <h3 className="text-[14px] font-black text-slate-900 border-b border-pink-100 pb-2">
        4. Параметры набора, сроки, напоминания и правила
      </h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="text-[14px] font-bold text-slate-800 block mb-1">
            Минимум каналов *
          </label>
          <input
            type="number"
            min={1}
            max={200}
            value={minParticipants}
            onChange={(e) => setMinParticipants(Math.max(1, parseInt(e.target.value, 10) || 10))}
            className="w-full bg-white border border-pink-200 rounded-2xl px-4 py-2.5 text-[14px] text-slate-900 font-bold tabular-nums focus:outline-none focus:border-pink-400 shadow-2xs"
          />
          <span className="text-[14px] text-slate-600 mt-1 block">
            Спонсоры тоже учитываются
          </span>
        </div>

        <div>
          <label className="text-[14px] font-bold text-slate-800 block mb-1">
            Максимум каналов
          </label>
          <input
            type="number"
            min={2}
            max={200}
            value={maxParticipants}
            onChange={(e) => setMaxParticipants(Math.max(2, parseInt(e.target.value, 10) || 10))}
            className="w-full bg-white border border-pink-200 rounded-2xl px-4 py-2.5 text-[14px] text-slate-900 font-bold tabular-nums focus:outline-none focus:border-pink-400 shadow-2xs"
          />
        </div>

        <div>
          <label className="text-[14px] font-bold text-slate-800 block mb-1">
            Мин. подписчиков
          </label>
          <input
            type="number"
            min={0}
            value={minSubscribers}
            onChange={(e) => setMinSubscribers(Math.max(0, parseInt(e.target.value, 10) || 0))}
            className="w-full bg-white border border-pink-200 rounded-2xl px-4 py-2.5 text-[14px] text-slate-900 font-bold tabular-nums focus:outline-none focus:border-pink-400 shadow-2xs"
          />
        </div>

        <div>
          <label className="text-[14px] font-bold text-slate-800 block mb-1">
            Дата выхода поста (МСК) *
          </label>
          <input
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            className="w-full bg-white border border-pink-200 rounded-2xl px-3 py-2.5 text-[14px] text-slate-900 font-bold focus:outline-none focus:border-pink-400 shadow-2xs"
            required
          />
        </div>
      </div>

      {/* Срок окончания набора с быстрыми шаблонами */}
      <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-50/80 via-pink-50/80 to-orange-50/80 border border-pink-200 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <label className="text-[14px] font-bold text-slate-900 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-orange-600 shrink-0" />
            <span>Окончание набора участников (МСК):</span>
          </label>
          <div className="flex flex-wrap gap-1.5">
            {([1, 3, 24] as const).map((hrs) => (
              <button
                key={hrs}
                type="button"
                onClick={() => applyDeadlinePreset(hrs)}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold hover:opacity-95 cursor-pointer"
              >
                За {hrs === 1 ? '1 час' : hrs === 3 ? '3 часа' : '24 часа'}
              </button>
            ))}
          </div>
        </div>
        <input
          type="datetime-local"
          value={recruitmentDeadlineAt}
          onChange={(e) => setRecruitmentDeadlineAt(e.target.value)}
          className="w-full bg-white border border-pink-200 rounded-2xl px-4 py-2.5 text-[14px] text-slate-900 font-bold focus:outline-none focus:border-pink-400 shadow-2xs"
        />
        <p className="text-[14px] text-slate-700 leading-relaxed">
          К этому времени при достижении минимума каналов набор закроется автоматически, и вы получите в Telegram список всех участников для создания папки. Если минимум не набран — выход перенесётся на 1 неделю.
        </p>

        {canManageRecruitment && (
          <div className="pt-2 border-t border-pink-200/70 space-y-2">
            <div className="flex flex-wrap gap-2">
              {(normalizedStatus === 'recruiting' || normalizedStatus === 'bot_checking') && onCloseRecruitment && (
                <button
                  type="button"
                  disabled={isRecruitmentBusy}
                  onClick={onCloseRecruitment}
                  className="px-3.5 py-2 rounded-xl bg-white border border-orange-300 text-orange-900 hover:bg-orange-50 text-[14px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Завершить набор сейчас ({acceptedCount} из мин. {minParticipants})</span>
                </button>
              )}
              {(normalizedStatus === 'recruitment_closed' || normalizedStatus === 'folder_ready') && onReopenRecruitment && (
                <button
                  type="button"
                  disabled={isRecruitmentBusy}
                  onClick={onReopenRecruitment}
                  className="px-3.5 py-2 rounded-xl bg-white border border-sky-300 text-sky-900 hover:bg-sky-50 text-[14px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Unlock className="w-4 h-4 shrink-0" />
                  <span>Возобновить набор</span>
                </button>
              )}
              {onPostponeWeek && (
                <button
                  type="button"
                  disabled={isRecruitmentBusy}
                  onClick={onPostponeWeek}
                  className="px-3.5 py-2 rounded-xl bg-white border border-pink-300 text-slate-800 hover:bg-pink-50 text-[14px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CalendarPlus className="w-4 h-4 text-pink-600 shrink-0" />
                  <span>Перенести на 1 неделю (+7 дней)</span>
                </button>
              )}
            </div>

            {recruitmentActionError && (
              <div className="p-3 rounded-2xl bg-amber-50/95 border border-amber-300 text-amber-900 text-[14px] space-y-2">
                <div className="flex items-start gap-2 font-semibold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{recruitmentActionError}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {onPostponeWeek && (
                    <button
                      type="button"
                      onClick={onPostponeWeek}
                      className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold cursor-pointer"
                    >
                      Перенести на 1 неделю
                    </button>
                  )}
                  {onRequestDeleteFolder && (
                    <button
                      type="button"
                      onClick={onRequestDeleteFolder}
                      className="px-3 py-1.5 rounded-xl bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 text-[14px] font-bold cursor-pointer"
                    >
                      Отменить и удалить папку
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div>
        <label className="text-[14px] font-bold text-slate-800 block mb-1">
          Часовой пояс папки (по умолчанию UTC+3 МСК)
        </label>
        <div className="relative">
          <select
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="w-full bg-white border border-pink-200 rounded-2xl px-4 py-2.5 text-[14px] text-slate-900 font-medium focus:outline-none focus:border-pink-400 shadow-2xs pr-10"
          >
            {TIMEZONE_OPTIONS.map((tz) => (
              <option key={tz.value} value={tz.value}>
                {tz.label}
              </option>
            ))}
          </select>
          <Globe className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5 pointer-events-none" />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-[14px] font-bold text-slate-800 block mb-1">
            Напоминание участникам перед стартом
          </label>
          <select
            value={reminderBeforeMinutes}
            onChange={(e) => setReminderBeforeMinutes(Number(e.target.value))}
            className="w-full bg-white border border-pink-200 rounded-2xl px-4 py-2.5 text-[14px] text-slate-900 font-medium focus:outline-none focus:border-pink-400 shadow-2xs"
          >
            {REMINDER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-[14px] font-bold text-slate-800 block mb-1">
            Проверка бота в каналах перед стартом
          </label>
          <select
            value={botCheckBeforeMinutes}
            onChange={(e) => setBotCheckBeforeMinutes(Number(e.target.value))}
            className="w-full bg-white border border-pink-200 rounded-2xl px-4 py-2.5 text-[14px] text-slate-900 font-medium focus:outline-none focus:border-pink-400 shadow-2xs"
          >
            {BOT_CHECK_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="text-[14px] font-bold text-slate-800">
            Инструкции и правила размещения
          </label>
          <MiniAudioField
            onTranscript={(t) => setRulesInstruction(t)}
            currentValue={rulesInstruction}
            buttonText="Голос"
            title="Наговорить правила голосом"
            size="sm"
          />
        </div>

        <div className="flex flex-wrap gap-1.5 mb-2">
          {QUICK_RULES_TEMPLATES.map((tmpl) => (
            <button
              key={tmpl}
              type="button"
              onClick={() => setRulesInstruction(tmpl)}
              className="px-2.5 py-1 rounded-xl bg-pink-50 hover:bg-pink-100 text-pink-700 text-[14px] font-medium border border-pink-200 cursor-pointer transition-all"
            >
              {tmpl}
            </button>
          ))}
        </div>

        <textarea
          value={rulesInstruction}
          onChange={(e) => setRulesInstruction(e.target.value)}
          placeholder="Например: Пост должен находиться 48 часов в ленте и 3 часа в топе без перекрытия другими публикациями."
          rows={2}
          className="w-full bg-white border border-pink-200 rounded-2xl p-3 text-[14px] text-slate-900 leading-relaxed focus:outline-none focus:border-pink-400 shadow-2xs"
        />
      </div>
    </div>
  );
};
