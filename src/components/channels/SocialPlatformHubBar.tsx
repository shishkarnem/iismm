import React from 'react';
import { ChevronDown, Layers } from 'lucide-react';
import { ACTIVE_HUB_PLATFORMS, SocialPlatformId } from '../../shared/social/platformRegistry';

export type HubPlatformFilter = 'all' | SocialPlatformId;

export interface SocialPlatformHubBarProps {
  activePlatform: HubPlatformFilter;
  onChange: (platform: HubPlatformFilter) => void;
  telegramCount: number;
}

/**
 * Unified platform hub switcher for /channels.
 * Uses a mobile dropdown select (no horizontal scrolling!) and full gradient buttons on desktop.
 */
export const SocialPlatformHubBar: React.FC<SocialPlatformHubBarProps> = ({
  activePlatform,
  onChange,
  telegramCount
}) => {
  const options: Array<{ id: HubPlatformFilter; label: string }> = [
    { id: 'all', label: 'Все площадки' },
    ...ACTIVE_HUB_PLATFORMS.map((p) => ({
      id: p.id as HubPlatformFilter,
      label: p.id === 'telegram' ? `${p.label} (${telegramCount})` : p.label
    }))
  ];

  return (
    <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
      <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 backdrop-blur-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-pink-600 shrink-0" />
          <span className="text-[14px] font-extrabold text-slate-900 break-words">
            Площадки для публикаций (вы и ваша команда)
          </span>
        </div>

        {/* Mobile: dropdown select (no horizontal scroll!) */}
        <div className="relative sm:hidden w-full">
          <select
            value={activePlatform}
            onChange={(e) => onChange(e.target.value as HubPlatformFilter)}
            aria-label="Выбор соцсети"
            className="w-full h-11 pl-3.5 pr-9 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold appearance-none cursor-pointer shadow-xs"
          >
            {options.map((opt) => (
              <option key={opt.id} value={opt.id} className="text-slate-900 bg-white">
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="w-4 h-4 text-white absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

        {/* Desktop: gradient switcher buttons */}
        <div className="hidden sm:flex flex-wrap items-center gap-1.5">
          {options.map((opt) => {
            const active = activePlatform === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange(opt.id)}
                className={`h-9 px-3.5 rounded-xl text-[14px] font-extrabold border transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400 shadow-xs'
                    : 'bg-white/80 hover:bg-white text-slate-900 border-pink-300'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
