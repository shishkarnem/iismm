import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  Edit3,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X
} from 'lucide-react';
import type { InfopovodItem, InfopovodRecurrence } from '../../../shared/infopovods/russianHolidaysSeed';
import {
  WEEKDAY_ORDER_MON_FIRST,
  formatInfopovodDateRu,
  formatInfopovodEndBadge,
  formatInfopovodPeriodLabel,
  formatRecurrenceBadgeRu,
  parseRecurrenceDays,
  toMonthDay
} from '../../../shared/infopovods/infopovodPromptHelper';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import type { InfopovodFormInput } from './useInfopovods';

interface InfopovodManagerPanelProps {
  items: InfopovodItem[];
  activeIds: Set<string>;
  todayIso: string;
  nativeAdNoCtaEnabled?: boolean;
  isLoading: boolean;
  isSaving: boolean;
  savingId: string | null;
  error: string | null;
  onClearError: () => void;
  onRefresh: () => Promise<void>;
  onToggleNativeAd?: (enabled: boolean) => Promise<boolean>;
  onCreate: (input: InfopovodFormInput) => Promise<boolean>;
  onUpdate: (id: string, patch: Partial<InfopovodFormInput>) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  onResetDefaults: () => Promise<boolean>;
}

type FilterMode = 'all' | 'active_today' | 'enabled' | 'disabled' | 'holidays' | 'recurring' | 'custom';

const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Пн', 2: 'Вт', 3: 'Ср', 4: 'Чт', 5: 'Пт', 6: 'Сб', 0: 'Вс'
};

const MONTHS_NOMINATIVE_RU = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
];

const RECURRENCE_OPTIONS = [
  { value: 'once', label: 'Единоразово (конкретные даты с годом)' },
  { value: 'yearly', label: 'Ежегодно (день и месяц без года)' },
  { value: 'weekly', label: 'Еженедельно (дни недели, например Пятница)' },
  { value: 'monthly', label: 'Ежемесячно (числа месяца от и до)' },
  { value: 'daily', label: 'Ежедневно' }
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

function RecurrenceFields({
  form,
  onChange,
  isDefaultHoliday
}: {
  form: InfopovodFormInput;
  onChange: (updater: (prev: InfopovodFormInput) => InfopovodFormInput) => void;
  isDefaultHoliday?: boolean;
}) {
  const sMd = splitMd(form.startDate);
  const eMd = splitMd(form.endDate);
  const selectedDays = parseRecurrenceDays(form.recurrenceDays);

  const handleRecurrenceChange = (nextRec: InfopovodRecurrence) => {
    onChange((prev) => {
      if (nextRec === 'yearly') {
        return {
          ...prev,
          recurrence: nextRec,
          startDate: toMonthDay(prev.startDate) || '01-01',
          endDate: toMonthDay(prev.endDate) || toMonthDay(prev.startDate) || '01-01'
        };
      }
      if (nextRec === 'weekly') {
        return {
          ...prev,
          recurrence: nextRec,
          recurrenceDays: prev.recurrenceDays || '5'
        };
      }
      if (nextRec === 'monthly') {
        return {
          ...prev,
          recurrence: nextRec,
          startDate: /^\d{1,2}$/.test(prev.startDate) ? prev.startDate : '1',
          endDate: /^\d{1,2}$/.test(prev.endDate) ? prev.endDate : '5'
        };
      }
      if (nextRec === 'daily') {
        return { ...prev, recurrence: nextRec, startDate: '', endDate: '', recurrenceDays: '' };
      }
      const todayStr = new Date().toISOString().slice(0, 10);
      return {
        ...prev,
        recurrence: nextRec,
        startDate: /^\d{4}-\d{2}-\d{2}$/.test(prev.startDate) ? prev.startDate : todayStr,
        endDate: /^\d{4}-\d{2}-\d{2}$/.test(prev.endDate) ? prev.endDate : todayStr
      };
    });
  };

  const toggleDay = (wd: number) => {
    const next = selectedDays.includes(wd)
      ? selectedDays.filter((x) => x !== wd)
      : [...selectedDays, wd];
    onChange((prev) => ({ ...prev, recurrenceDays: next.join(',') }));
  };

  return (
    <div className="space-y-3">
      {!isDefaultHoliday && (
        <div className="flex flex-col gap-1">
          <span className="text-[14px] font-semibold text-slate-800">Периодичность</span>
          <GradientSelect
            value={form.recurrence}
            onChange={(val) => handleRecurrenceChange(val as InfopovodRecurrence)}
            options={RECURRENCE_OPTIONS}
            buttonVariant="light"
          />
        </div>
      )}

      {form.recurrence === 'yearly' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-[14px] font-semibold text-slate-800">Начало (день и месяц, без года)</span>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                max={31}
                value={Number(sMd.day)}
                onChange={(e) => onChange((p) => ({ ...p, startDate: joinMd(sMd.month, e.target.value) }))}
                className="w-20 min-h-[42px] rounded-xl border border-pink-300 bg-white/90 px-3 text-[14px] text-slate-900"
              />
              <select
                value={sMd.month}
                onChange={(e) => onChange((p) => ({ ...p, startDate: joinMd(e.target.value, sMd.day) }))}
                className="flex-1 min-h-[42px] rounded-xl border border-pink-300 bg-white/90 px-3 text-[14px] text-slate-900"
              >
                {MONTHS_NOMINATIVE_RU.map((mName, idx) => (
                  <option key={mName} value={String(idx + 1).padStart(2, '0')}>{mName}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[14px] font-semibold text-slate-800">Окончание (день и месяц, без года)</span>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                max={31}
                value={Number(eMd.day)}
                onChange={(e) => onChange((p) => ({ ...p, endDate: joinMd(eMd.month, e.target.value) }))}
                className="w-20 min-h-[42px] rounded-xl border border-pink-300 bg-white/90 px-3 text-[14px] text-slate-900"
              />
              <select
                value={eMd.month}
                onChange={(e) => onChange((p) => ({ ...p, endDate: joinMd(e.target.value, eMd.day) }))}
                className="flex-1 min-h-[42px] rounded-xl border border-pink-300 bg-white/90 px-3 text-[14px] text-slate-900"
              >
                {MONTHS_NOMINATIVE_RU.map((mName, idx) => (
                  <option key={mName} value={String(idx + 1).padStart(2, '0')}>{mName}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {form.recurrence === 'weekly' && (
        <div className="space-y-1.5">
          <span className="text-[14px] font-semibold text-slate-800 block">Выберите дни недели</span>
          <div className="flex flex-wrap gap-2">
            {WEEKDAY_ORDER_MON_FIRST.map((wd) => {
              const active = selectedDays.includes(wd);
              return (
                <button
                  key={wd}
                  type="button"
                  onClick={() => toggleDay(wd)}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-xl font-bold text-[14px] cursor-pointer ${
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
        </div>
      )}

      {form.recurrence === 'monthly' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-[14px] font-semibold text-slate-800">
            <span>С числа месяца (1–31)</span>
            <input
              type="number"
              min={1}
              max={31}
              value={Number(form.startDate || 1)}
              onChange={(e) => onChange((p) => ({ ...p, startDate: e.target.value }))}
              className="w-full min-h-[42px] rounded-xl border border-pink-300 bg-white/90 px-3 text-[14px] text-slate-900"
            />
          </label>
          <label className="flex flex-col gap-1 text-[14px] font-semibold text-slate-800">
            <span>По число месяца (1–31)</span>
            <input
              type="number"
              min={1}
              max={31}
              value={Number(form.endDate || 1)}
              onChange={(e) => onChange((p) => ({ ...p, endDate: e.target.value }))}
              className="w-full min-h-[42px] rounded-xl border border-pink-300 bg-white/90 px-3 text-[14px] text-slate-900"
            />
          </label>
        </div>
      )}

      {form.recurrence === 'daily' && (
        <div className="rounded-xl border border-pink-300 bg-white/70 px-3.5 py-2.5 text-[14px] font-medium text-slate-800">
          Этот инфоповод применяется автоматически каждый день, пока включена галочка.
        </div>
      )}

      {form.recurrence === 'once' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-[14px] font-semibold text-slate-800">
            <span>Дата начала (от)</span>
            <input
              type="date"
              required
              value={form.startDate}
              onChange={(e) => onChange((p) => ({ ...p, startDate: e.target.value }))}
              className="w-full min-h-[42px] rounded-xl border border-pink-300 bg-white/90 px-3 py-2 text-[14px] text-slate-900"
            />
          </label>
          <label className="flex flex-col gap-1 text-[14px] font-semibold text-slate-800">
            <span>Дата окончания (до)</span>
            <input
              type="date"
              required
              value={form.endDate}
              onChange={(e) => onChange((p) => ({ ...p, endDate: e.target.value }))}
              className="w-full min-h-[42px] rounded-xl border border-pink-300 bg-white/90 px-3 py-2 text-[14px] text-slate-900"
            />
          </label>
        </div>
      )}
    </div>
  );
}

export const InfopovodManagerPanel: React.FC<InfopovodManagerPanelProps> = ({
  items,
  activeIds,
  todayIso,
  nativeAdNoCtaEnabled = true,
  isLoading,
  isSaving,
  savingId,
  error,
  onClearError,
  onRefresh,
  onToggleNativeAd,
  onCreate,
  onUpdate,
  onDelete,
  onResetDefaults
}) => {
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newForm, setNewForm] = useState<InfopovodFormInput>({
    title: '',
    description: '',
    startDate: todayIso,
    endDate: todayIso,
    recurrence: 'once',
    recurrenceDays: '',
    enabled: true
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<InfopovodFormInput>({
    title: '',
    description: '',
    startDate: todayIso,
    endDate: todayIso,
    recurrence: 'once',
    recurrenceDays: '',
    enabled: false
  });
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    if (filterMode === 'active_today') return items.filter((i) => activeIds.has(i.id));
    if (filterMode === 'enabled') return items.filter((i) => i.enabled);
    if (filterMode === 'disabled') return items.filter((i) => !i.enabled);
    if (filterMode === 'holidays') return items.filter((i) => i.isDefault && i.recurrence === 'yearly');
    if (filterMode === 'recurring') return items.filter((i) => i.recurrence && i.recurrence !== 'once' && i.recurrence !== 'yearly');
    if (filterMode === 'custom') return items.filter((i) => !i.isDefault);
    return items;
  }, [items, activeIds, filterMode]);

  const filterOptions = [
    { value: 'all', label: `Все (${items.length})` },
    { value: 'active_today', label: `Активные сегодня (${activeIds.size})` },
    { value: 'enabled', label: `Включённые (${items.filter((i) => i.enabled).length})` },
    { value: 'disabled', label: `Выключенные (${items.filter((i) => !i.enabled).length})` },
    { value: 'holidays', label: `Праздники РФ без года (${items.filter((i) => i.isDefault && i.recurrence === 'yearly').length})` },
    { value: 'recurring', label: `Периодичные (дни недели / месяц) (${items.filter((i) => i.recurrence && i.recurrence !== 'once' && i.recurrence !== 'yearly').length})` },
    { value: 'custom', label: `Добавленные вручную (${items.filter((i) => !i.isDefault).length})` }
  ];

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onCreate(newForm);
    if (ok) {
      setNewForm({
        title: '',
        description: '',
        startDate: todayIso,
        endDate: todayIso,
        recurrence: 'once',
        recurrenceDays: '',
        enabled: true
      });
      setIsAddOpen(false);
    }
  };

  const startEdit = (item: InfopovodItem) => {
    setConfirmDeleteId(null);
    setEditingId(item.id);
    setEditDraft({
      title: item.title,
      description: item.description,
      startDate: item.startDate,
      endDate: item.endDate,
      recurrence: item.recurrence || 'once',
      recurrenceDays: item.recurrenceDays || '',
      enabled: item.enabled
    });
  };

  const handleSaveEdit = async (id: string) => {
    const ok = await onUpdate(id, editDraft);
    if (ok) setEditingId(null);
  };

  const handleConfirmDelete = async (id: string) => {
    const ok = await onDelete(id);
    if (ok) setConfirmDeleteId(null);
  };

  const isNativeAdBusy = savingId === '__native_ad_setting__';

  return (
    <div className="space-y-4 text-[14px]">
      <div className="rounded-3xl border border-pink-300 bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 backdrop-blur-md p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shrink-0">
              <CalendarDays size={20} />
            </span>
            <div className="min-w-0">
              <h2 className="text-xl font-bold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                Инфоповоды и праздники
              </h2>
              <p className="text-[14px] font-medium text-slate-700 break-words">
                Праздники РФ повторяются каждый год (без указания года). Для своих инфоповодов можно выбрать единоразовые даты или периодичность (ежегодно, по дням недели, ежемесячно, ежедневно). Все активные инфоповоды учитываются во всех промптах текстов и картинок и отображаются в календаре.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsAddOpen((prev) => !prev)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-bold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus size={16} />
              <span>Добавить инфоповод</span>
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void onResetDefaults()}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-pink-300 bg-white/80 text-slate-900 font-semibold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RotateCcw size={15} />
              <span>Восстановить праздники и примеры</span>
            </button>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void onRefresh()}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-pink-300 bg-white/80 text-slate-900 font-semibold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
              <span>Обновить</span>
            </button>
          </div>
        </div>

        {/* Native Advertising Compliance Checkbox (Jan 1 Telegram RF rule) */}
        {onToggleNativeAd && (
          <label className="rounded-2xl border-2 border-pink-400 bg-white/70 backdrop-blur-sm p-3.5 flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={nativeAdNoCtaEnabled}
              disabled={isNativeAdBusy}
              onChange={(e) => void onToggleNativeAd(e.target.checked)}
              className="w-5 h-5 mt-0.5 accent-pink-600 cursor-pointer shrink-0"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldAlert size={16} className="text-orange-600 shrink-0" />
                <span className="font-bold text-[15px] text-slate-900 break-words">
                  Нативная реклама в Telegram в РФ (правило с 1 января)
                </span>
                {isNativeAdBusy && <Loader2 size={15} className="animate-spin text-pink-600" />}
              </div>
              <p className="text-[14px] text-slate-700 font-medium break-words leading-snug">
                Добавляет в текущие промпты генерации текстов, рерайта, оформления, редактора и кнопок запрет явной рекламы: ссылки и рекомендации подаются нативно, без прямых призывов к действию («переходи», «подпишись», «купи») и без повелительного наклонения.
              </p>
            </div>
          </label>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="w-full sm:w-96">
            <GradientSelect
              value={filterMode}
              onChange={(val) => setFilterMode(val as FilterMode)}
              options={filterOptions}
              buttonVariant="vivid"
            />
          </div>
          <div className="text-[14px] font-semibold text-slate-800 break-words">
            Сегодня (МСК): {formatInfopovodDateRu(todayIso)} · Синхронизировано с базой данных
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-300 bg-rose-100/85 px-3 py-2.5 text-[14px] font-semibold text-rose-900 flex items-center justify-between gap-2">
            <span className="break-words min-w-0 flex-1">{error}</span>
            <button
              type="button"
              onClick={onClearError}
              className="p-1.5 rounded-lg hover:bg-white/60 text-rose-900 cursor-pointer shrink-0"
              aria-label="Скрыть ошибку"
            >
              <X size={16} />
            </button>
          </div>
        )}
      </div>

      {isAddOpen && (
        <form
          onSubmit={handleCreateSubmit}
          className="rounded-3xl border-2 border-pink-400 bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 sm:p-5 space-y-3"
        >
          <div className="font-bold text-[16px] bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent">
            Новый инфоповод
          </div>

          <input
            type="text"
            required
            value={newForm.title}
            onChange={(e) => setNewForm((p) => ({ ...p, title: e.target.value }))}
            placeholder="Название инфоповода (например: День рождения канала или Пятничный дайджест)"
            className="w-full min-h-[42px] rounded-xl border border-pink-300 bg-white/90 px-3.5 py-2 text-[14px] font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
          />

          <textarea
            value={newForm.description}
            onChange={(e) => setNewForm((p) => ({ ...p, description: e.target.value }))}
            placeholder="Описание инфоповода: настроение, ключевые смыслы, символы и пожелания для текстов и картинок"
            rows={3}
            className="w-full rounded-xl border border-pink-300 bg-white/90 px-3.5 py-2 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400 resize-y"
          />

          <RecurrenceFields form={newForm} onChange={setNewForm} />

          <label className="flex items-center gap-2.5 text-[14px] font-semibold text-slate-900 cursor-pointer">
            <input
              type="checkbox"
              checked={newForm.enabled}
              onChange={(e) => setNewForm((p) => ({ ...p, enabled: e.target.checked }))}
              className="w-5 h-5 accent-pink-600 cursor-pointer"
            />
            <span>Сразу включить галочку</span>
          </label>

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-bold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
              <span>Сохранить инфоповод</span>
            </button>
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="min-h-[42px] px-5 py-2 rounded-xl border border-pink-300 bg-white/80 text-slate-800 font-semibold text-[14px] cursor-pointer"
            >
              Отмена
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="rounded-3xl border border-pink-300 bg-gradient-to-r from-sky-100/70 via-pink-100/70 to-orange-100/70 p-8 flex items-center justify-center gap-2 text-slate-800 font-semibold text-[14px]">
          <Loader2 size={18} className="animate-spin text-pink-600" />
          <span>Загружаем инфоповоды из базы данных...</span>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-3xl border border-pink-300 bg-gradient-to-r from-sky-100/70 via-pink-100/70 to-orange-100/70 p-6 text-center text-slate-800 font-medium text-[14px]">
          По выбранному фильтру инфоповодов нет.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filteredItems.map((item) => {
            const isTodayActive = activeIds.has(item.id);
            const isEditing = editingId === item.id;
            const isBusy = savingId === item.id;
            const isConfirmingDel = confirmDeleteId === item.id;
            const endBadge = formatInfopovodEndBadge(item);
            const isDefaultHoliday = item.isDefault && item.recurrence === 'yearly';

            return (
              <div
                key={item.id}
                className={`rounded-2xl border backdrop-blur-md p-4 transition-all ${
                  isTodayActive
                    ? 'border-2 border-pink-500 bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 shadow-sm'
                    : 'border-pink-300 bg-gradient-to-r from-sky-100/65 via-pink-100/65 via-orange-100/65 via-pink-100/65 to-sky-100/65'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-3">
                    <input
                      type="text"
                      value={editDraft.title}
                      onChange={(e) => setEditDraft((p) => ({ ...p, title: e.target.value }))}
                      className="w-full min-h-[42px] rounded-xl border border-pink-300 bg-white/90 px-3.5 py-2 text-[14px] font-bold text-slate-900"
                    />
                    <textarea
                      value={editDraft.description}
                      onChange={(e) => setEditDraft((p) => ({ ...p, description: e.target.value }))}
                      rows={3}
                      className="w-full rounded-xl border border-pink-300 bg-white/90 px-3.5 py-2 text-[14px] text-slate-900 resize-y"
                    />
                    <RecurrenceFields
                      form={editDraft}
                      onChange={setEditDraft}
                      isDefaultHoliday={isDefaultHoliday}
                    />
                    <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editDraft.enabled}
                        onChange={(e) => setEditDraft((p) => ({ ...p, enabled: e.target.checked }))}
                        className="w-5 h-5 accent-pink-600 cursor-pointer"
                      />
                      <span>Учитывать в сценариях и картинках</span>
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSaveEdit(item.id)}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-bold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {isBusy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                        <span>Сохранить</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="min-h-[40px] px-4 py-2 rounded-xl border border-pink-300 bg-white/80 text-slate-800 font-semibold text-[14px] cursor-pointer"
                      >
                        Отмена
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <label className="pt-0.5 shrink-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.enabled}
                          disabled={isBusy}
                          onChange={(e) => void onUpdate(item.id, { enabled: e.target.checked })}
                          className="w-5 h-5 accent-pink-600 cursor-pointer"
                          aria-label={`Включить инфоповод ${item.title}`}
                        />
                      </label>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-bold text-[16px] text-slate-900 break-words">
                            {item.title}
                          </span>
                          {isTodayActive && (
                            <span className="px-2.5 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white font-bold text-[14px] shrink-0">
                              Идёт сейчас{endBadge ? ` · ${endBadge}` : ''}
                            </span>
                          )}
                          {!isTodayActive && item.enabled && (
                            <span className="px-2.5 py-0.5 rounded-lg border border-pink-300 bg-white/80 text-pink-700 font-bold text-[14px] shrink-0">
                              Включён
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-lg border border-sky-300 bg-white/75 text-slate-800 font-semibold text-[14px] shrink-0">
                            {formatRecurrenceBadgeRu(item.recurrence || 'once')}
                          </span>
                        </div>

                        <div className="text-[14px] font-semibold text-slate-800 break-words">
                          {formatInfopovodPeriodLabel(item)}
                          {isDefaultHoliday
                            ? ' · Праздник РФ'
                            : item.isDefault
                            ? ' · Пример периодичного'
                            : ' · Свой инфоповод'}
                        </div>

                        {item.description && (
                          <p className="text-[14px] text-slate-700 break-words leading-relaxed">
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEdit(item)}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-pink-300 bg-white/80 text-slate-900 font-bold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Edit3 size={15} />
                        <span>Редактировать</span>
                      </button>

                      {isConfirmingDel ? (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleConfirmDelete(item.id)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-500 text-white font-bold text-[14px] cursor-pointer disabled:opacity-60"
                          >
                            Удалить
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-pink-300 bg-white/80 text-slate-800 font-semibold text-[14px] cursor-pointer"
                          >
                            Нет
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-rose-300 bg-rose-50/80 text-rose-700 font-semibold text-[14px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          aria-label={`Удалить ${item.title}`}
                        >
                          <Trash2 size={15} />
                          <span className="sm:hidden">Удалить</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
