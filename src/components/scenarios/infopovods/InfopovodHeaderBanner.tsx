import React, { useState } from 'react';
import { CalendarDays, Check, Edit3, Loader2, X } from 'lucide-react';
import type { InfopovodItem } from '../../../shared/infopovods/russianHolidaysSeed';
import {
  WEEKDAY_ORDER_MON_FIRST,
  formatInfopovodDateRu,
  formatInfopovodEndBadge,
  formatInfopovodPeriodLabel,
  formatRecurrenceBadgeRu,
  parseRecurrenceDays,
  toMonthDay
} from '../../../shared/infopovods/infopovodPromptHelper';
import type { InfopovodFormInput } from './useInfopovods';

interface InfopovodHeaderBannerProps {
  activeItems: InfopovodItem[];
  todayIso: string;
  isLoading: boolean;
  savingId: string | null;
  error: string | null;
  onUpdate: (id: string, patch: Partial<InfopovodFormInput>) => Promise<boolean>;
  onOpenManager: () => void;
}

const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Пн', 2: 'Вт', 3: 'Ср', 4: 'Чт', 5: 'Пт', 6: 'Сб', 0: 'Вс'
};

const MONTHS_NOMINATIVE_RU = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
];

function splitMd(raw: string): { month: string; day: string } {
  const md = toMonthDay(raw) || '01-01';
  const [m, d] = md.split('-');
  return { month: m || '01', day: d || '01' };
}

function joinMd(month: string, day: string): string {
  const m = String(Math.max(1, Math.min(12, Number(month || 1)))).padStart(2, '0');
  const d = String(Math.max(1, Math.min(31, Number(day || 1)))).padStart(2, '0');
  return `${m}-${d}`;
}

export const InfopovodHeaderBanner: React.FC<InfopovodHeaderBannerProps> = ({
  activeItems,
  todayIso,
  isLoading,
  savingId,
  error,
  onUpdate,
  onOpenManager
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<InfopovodFormInput>({
    title: '',
    description: '',
    startDate: todayIso,
    endDate: todayIso,
    recurrence: 'once',
    recurrenceDays: '',
    enabled: true
  });

  const startQuickEdit = (item: InfopovodItem) => {
    setEditingId(item.id);
    setDraft({
      title: item.title,
      description: item.description,
      startDate: item.startDate,
      endDate: item.endDate,
      recurrence: item.recurrence || 'once',
      recurrenceDays: item.recurrenceDays || '',
      enabled: item.enabled
    });
  };

  const toggleDraftWeekday = (wd: number) => {
    const cur = parseRecurrenceDays(draft.recurrenceDays);
    const next = cur.includes(wd) ? cur.filter((x) => x !== wd) : [...cur, wd];
    setDraft((prev) => ({ ...prev, recurrenceDays: next.join(',') }));
  };

  const handleSave = async (id: string) => {
    const ok = await onUpdate(id, draft);
    if (ok) setEditingId(null);
  };

  if (isLoading && activeItems.length === 0) return null;

  return (
    <div className="rounded-2xl border border-pink-300 bg-gradient-to-r from-sky-100/70 via-pink-100/70 via-orange-100/70 via-pink-100/70 to-sky-100/70 backdrop-blur-md p-3 sm:p-4 space-y-2.5 text-[14px]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="p-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shrink-0">
            <CalendarDays size={16} />
          </span>
          <span className="font-bold text-[15px] bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
            {activeItems.length > 0
              ? `Активные инфоповоды (${activeItems.length}) на ${formatInfopovodDateRu(todayIso)}`
              : `Инфоповод на ${formatInfopovodDateRu(todayIso)}: не активен`}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenManager}
          className="w-full sm:w-auto min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-bold text-[14px] cursor-pointer hover:opacity-95 shrink-0"
        >
          Управлять инфоповодами
        </button>
      </div>

      {activeItems.length === 0 ? (
        <p className="text-[14px] text-slate-700 font-medium break-words">
          Сейчас ни один инфоповод не включён для текущей даты. Откройте раздел «Инфоповод», чтобы отметить праздники РФ (ежегодно без года), дни недели или свой период.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {activeItems.map((item) => {
            const isEditing = editingId === item.id;
            const isBusy = savingId === item.id;
            const endBadge = formatInfopovodEndBadge(item);

            if (isEditing) {
              const sMd = splitMd(draft.startDate);
              const eMd = splitMd(draft.endDate);
              const selectedDays = parseRecurrenceDays(draft.recurrenceDays);

              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-pink-400 bg-white/75 backdrop-blur-sm p-3 space-y-2.5"
                >
                  <div className="grid grid-cols-1 gap-2">
                    <input
                      type="text"
                      value={draft.title}
                      onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                      placeholder="Название инфоповода"
                      className="w-full min-h-[40px] rounded-xl border border-pink-300 bg-white/90 px-3 py-2 text-[14px] font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
                    />
                    <textarea
                      value={draft.description}
                      onChange={(e) => setDraft((prev) => ({ ...prev, description: e.target.value }))}
                      placeholder="Описание и акценты для генерации текстов и картинок"
                      rows={2}
                      className="w-full rounded-xl border border-pink-300 bg-white/90 px-3 py-2 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400 resize-y"
                    />
                  </div>

                  {draft.recurrence === 'yearly' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="flex flex-col gap-1">
                        <span className="text-[14px] font-semibold text-slate-800">От (день и месяц, без года)</span>
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={31}
                            value={Number(sMd.day)}
                            onChange={(e) => setDraft((p) => ({ ...p, startDate: joinMd(sMd.month, e.target.value) }))}
                            className="w-20 min-h-[40px] rounded-xl border border-pink-300 bg-white/90 px-2.5 text-[14px] text-slate-900"
                          />
                          <select
                            value={sMd.month}
                            onChange={(e) => setDraft((p) => ({ ...p, startDate: joinMd(e.target.value, sMd.day) }))}
                            className="flex-1 min-h-[40px] rounded-xl border border-pink-300 bg-white/90 px-2.5 text-[14px] text-slate-900"
                          >
                            {MONTHS_NOMINATIVE_RU.map((mName, idx) => (
                              <option key={mName} value={String(idx + 1).padStart(2, '0')}>{mName}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-[14px] font-semibold text-slate-800">До (день и месяц, без года)</span>
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={31}
                            value={Number(eMd.day)}
                            onChange={(e) => setDraft((p) => ({ ...p, endDate: joinMd(eMd.month, e.target.value) }))}
                            className="w-20 min-h-[40px] rounded-xl border border-pink-300 bg-white/90 px-2.5 text-[14px] text-slate-900"
                          />
                          <select
                            value={eMd.month}
                            onChange={(e) => setDraft((p) => ({ ...p, endDate: joinMd(e.target.value, eMd.day) }))}
                            className="flex-1 min-h-[40px] rounded-xl border border-pink-300 bg-white/90 px-2.5 text-[14px] text-slate-900"
                          >
                            {MONTHS_NOMINATIVE_RU.map((mName, idx) => (
                              <option key={mName} value={String(idx + 1).padStart(2, '0')}>{mName}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  )}

                  {draft.recurrence === 'weekly' && (
                    <div className="flex flex-wrap gap-1.5">
                      {WEEKDAY_ORDER_MON_FIRST.map((wd) => {
                        const active = selectedDays.includes(wd);
                        return (
                          <button
                            key={wd}
                            type="button"
                            onClick={() => toggleDraftWeekday(wd)}
                            className={`min-h-[38px] px-3 py-1 rounded-xl font-bold text-[14px] cursor-pointer ${
                              active
                                ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white'
                                : 'border border-pink-300 bg-white/85 text-slate-800'
                            }`}
                          >
                            {WEEKDAY_LABELS[wd]}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {draft.recurrence === 'monthly' && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex flex-col gap-1 text-[14px] font-semibold text-slate-800">
                        <span>С числа</span>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={Number(draft.startDate || 1)}
                          onChange={(e) => setDraft((p) => ({ ...p, startDate: e.target.value }))}
                          className="w-full min-h-[40px] rounded-xl border border-pink-300 bg-white/90 px-3 text-[14px] text-slate-900"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[14px] font-semibold text-slate-800">
                        <span>По число</span>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={Number(draft.endDate || 1)}
                          onChange={(e) => setDraft((p) => ({ ...p, endDate: e.target.value }))}
                          className="w-full min-h-[40px] rounded-xl border border-pink-300 bg-white/90 px-3 text-[14px] text-slate-900"
                        />
                      </label>
                    </div>
                  )}

                  {draft.recurrence === 'once' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="flex flex-col gap-1 text-[14px] font-semibold text-slate-800">
                        <span>Дата от</span>
                        <input
                          type="date"
                          value={draft.startDate}
                          onChange={(e) => setDraft((prev) => ({ ...prev, startDate: e.target.value }))}
                          className="w-full min-h-[40px] rounded-xl border border-pink-300 bg-white/90 px-3 py-1.5 text-[14px] text-slate-900"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[14px] font-semibold text-slate-800">
                        <span>Дата до</span>
                        <input
                          type="date"
                          value={draft.endDate}
                          onChange={(e) => setDraft((prev) => ({ ...prev, endDate: e.target.value }))}
                          className="w-full min-h-[40px] rounded-xl border border-pink-300 bg-white/90 px-3 py-1.5 text-[14px] text-slate-900"
                        />
                      </label>
                    </div>
                  )}

                  <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.enabled}
                      onChange={(e) => setDraft((prev) => ({ ...prev, enabled: e.target.checked }))}
                      className="w-4 h-4 accent-pink-600 cursor-pointer"
                    />
                    <span>Инфоповод включён (учитывать в промптах)</span>
                  </label>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSave(item.id)}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-bold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {isBusy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                      <span>Сохранить в БД</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="min-h-[40px] px-4 py-2 rounded-xl border border-pink-300 bg-white/80 text-slate-800 font-semibold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <X size={15} />
                      <span>Отмена</span>
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={item.id}
                className="rounded-xl border border-pink-300/90 bg-white/65 backdrop-blur-sm px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-bold text-[15px] text-slate-900 break-words">
                      {item.title}
                    </span>
                    {endBadge && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white font-bold text-[14px] shrink-0">
                        {endBadge}
                      </span>
                    )}
                    <span className="inline-flex items-center px-2 py-0.5 rounded-lg border border-pink-300 bg-white/80 text-slate-800 font-semibold text-[14px] shrink-0">
                      {formatRecurrenceBadgeRu(item.recurrence || 'once')}
                    </span>
                  </div>
                  <div className="text-[14px] text-slate-700 font-medium break-words">
                    {formatInfopovodPeriodLabel(item)}
                    {item.description ? ` · ${item.description}` : ''}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => startQuickEdit(item)}
                  className="w-full sm:w-auto min-h-[38px] px-3 py-1.5 rounded-xl border border-pink-300 bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 text-slate-900 font-bold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-90 shrink-0"
                >
                  <Edit3 size={15} />
                  <span>Изменить</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-100/80 px-3 py-2 text-[14px] font-semibold text-rose-900 break-words">
          {error}
        </div>
      )}
    </div>
  );
};
