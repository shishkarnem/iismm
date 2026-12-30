import React from 'react';
import { ChevronDown, Gauge, ShieldCheck, UserCircle2, Users } from 'lucide-react';

export type OkMobileSectionId = 'status' | 'targets' | 'limits' | 'rights';

interface OkMobileSectionNavProps {
  activeSection: OkMobileSectionId;
  onChange: (section: OkMobileSectionId) => void;
  targetsCount: number;
}

const SECTIONS: Array<{
  id: OkMobileSectionId;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'status', label: 'Профиль и статус', Icon: UserCircle2 },
  { id: 'targets', label: 'Личка и группы', Icon: Users },
  { id: 'limits', label: 'Лимиты и очередь', Icon: Gauge },
  { id: 'rights', label: 'Права и Моменты', Icon: ShieldCheck }
];

/**
 * Mobile single-screen section switcher for OK.ru (zero horizontal tab scroll).
 * Renders a native select on compact screens and a vertical/wrapped grid on wider views.
 */
export const OkMobileSectionNav: React.FC<OkMobileSectionNavProps> = ({
  activeSection,
  onChange,
  targetsCount
}) => {
  return (
    <div className="space-y-2 min-w-0">
      <div className="relative sm:hidden">
        <select
          aria-label="Раздел Одноклассников"
          value={activeSection}
          onChange={(e) => onChange(e.target.value as OkMobileSectionId)}
          className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 to-sky-100/90 border border-pink-400 text-[14px] font-extrabold text-slate-900 appearance-none"
        >
          {SECTIONS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id === 'targets' ? `${s.label} (${targetsCount})` : s.label}
            </option>
          ))}
        </select>
        <ChevronDown className="w-4 h-4 text-pink-600 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
      </div>

      <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {SECTIONS.map(({ id, label, Icon }) => {
          const isActive = activeSection === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              className={`min-h-10 px-3 py-2 rounded-xl border text-[14px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-all break-words text-center ${
                isActive
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400 shadow-sm'
                  : 'bg-white/75 hover:bg-white/95 text-slate-900 border-pink-300'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-pink-600'}`} />
              <span>{id === 'targets' ? `${label} (${targetsCount})` : label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
