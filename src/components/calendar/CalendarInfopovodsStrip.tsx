import React, { useEffect, useState } from 'react';
import { CalendarHeart, Settings2 } from 'lucide-react';
import type { InfopovodItem } from '../../shared/infopovods/russianHolidaysSeed';
import {
  formatInfopovodPeriodLabel,
  formatRecurrenceBadgeRu,
  getActiveInfopovods
} from '../../shared/infopovods/infopovodPromptHelper';

export function useCalendarInfopovods(userId?: string | null) {
  const [items, setItems] = useState<InfopovodItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const cleanUid = String(userId || '').trim();
    if (!cleanUid) {
      setItems([]);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    fetch(`/api/infopovods?userId=${encodeURIComponent(cleanUid)}`, { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && Array.isArray(data?.items)) {
          setItems(data.items);
        }
      })
      .catch(() => null)
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const getForDate = (dateIso: string, includeDisabled: boolean): InfopovodItem[] =>
    getActiveInfopovods(items, dateIso, { ignoreEnabled: includeDisabled });

  return { items, isLoading, getForDate };
}

export function buildIsoDateForDay(year: number, monthZeroBased: number, day: number): string {
  const m = String(monthZeroBased + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

export const CalendarDayInfopovodBadges: React.FC<{
  items: InfopovodItem[];
}> = ({ items }) => {
  if (!items || items.length === 0) return null;
  const first = items[0];
  return (
    <>
      {/* Mobile tiny pink/orange dot indicator */}
      <div className="sm:hidden flex items-center justify-center gap-0.5 w-full">
        {items.slice(0, 2).map((it) => (
          <span
            key={it.id}
            className={`w-2 h-2 rounded-full ${
              it.enabled
                ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500'
                : 'bg-pink-300'
            }`}
            title={it.title}
          />
        ))}
      </div>
      {/* Desktop compact pill */}
      <div
        className={`hidden sm:block text-[14px] font-bold px-1.5 py-0.5 rounded-lg truncate leading-tight ${
          first.enabled
            ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white'
            : 'bg-pink-100/90 text-pink-800 border border-pink-300'
        }`}
        title={items.map((x) => `${x.title} (${formatInfopovodPeriodLabel(x)})`).join('\n')}
      >
        {items.length > 1 ? `${first.title} +${items.length - 1}` : first.title}
      </div>
    </>
  );
};

export const CalendarSelectedDayInfopovods: React.FC<{
  items: InfopovodItem[];
  onOpenSettings: () => void;
}> = ({ items, onOpenSettings }) => {
  if (!items || items.length === 0) return null;

  return (
    <div className="space-y-2 rounded-2xl border border-pink-300 bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 backdrop-blur-sm p-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <CalendarHeart size={16} className="text-pink-600 shrink-0" />
          <span className="text-[14px] font-black bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
            Инфоповоды дня ({items.length})
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="min-h-[34px] px-2.5 py-1 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
        >
          <Settings2 size={14} />
          <span>Настроить</span>
        </button>
      </div>

      <div className="flex flex-col gap-2 min-w-0">
        {items.map((item) => (
          <div
            key={item.id}
            className="rounded-xl border border-pink-300/90 bg-white/80 p-2.5 space-y-1 min-w-0"
          >
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="text-[14px] font-bold text-slate-900 break-words">
                {item.title}
              </span>
              <span
                className={`text-[14px] font-bold px-2 py-0.5 rounded-lg shrink-0 ${
                  item.enabled
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white'
                    : 'bg-pink-100 text-pink-800 border border-pink-300'
                }`}
              >
                {item.enabled ? 'Включён' : 'Выключен'}
              </span>
              <span className="text-[14px] font-semibold px-2 py-0.5 rounded-lg border border-sky-300 bg-white/85 text-slate-800 shrink-0">
                {formatRecurrenceBadgeRu(item.recurrence || 'once')}
              </span>
            </div>
            <div className="text-[14px] font-semibold text-slate-700 break-words">
              {formatInfopovodPeriodLabel(item)}
            </div>
            {item.description && (
              <p className="text-[14px] text-slate-700 break-words leading-snug">
                {item.description}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
