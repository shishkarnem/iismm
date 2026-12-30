import React from 'react';
import { ChevronDown, Eye, Image as ImageIcon, Send, Type } from 'lucide-react';

export type OkEditorStepId = 'text' | 'media' | 'targets' | 'preview';

interface OkUnifiedPublishBarProps {
  activeStep: OkEditorStepId;
  onChangeStep: (step: OkEditorStepId) => void;
  selectedTargetsCount: number;
  mediaCount: number;
}

const STEPS: Array<{
  id: OkEditorStepId;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'text', label: '1. Текст', Icon: Type },
  { id: 'media', label: '2. Медиа и опрос', Icon: ImageIcon },
  { id: 'targets', label: '3. Площадки', Icon: Send },
  { id: 'preview', label: '4. Предпросмотр', Icon: Eye }
];

/**
 * Mobile single-screen editor stepper (zero horizontal tab scroll).
 * Shows a dropdown on small screens and a 4-column bar on desktop.
 */
export const OkUnifiedPublishBar: React.FC<OkUnifiedPublishBarProps> = ({
  activeStep,
  onChangeStep,
  selectedTargetsCount,
  mediaCount
}) => {
  const formatLabel = (s: (typeof STEPS)[number]) => {
    if (s.id === 'media' && mediaCount > 0) return `${s.label} (${mediaCount})`;
    if (s.id === 'targets') return `${s.label} (${selectedTargetsCount})`;
    return s.label;
  };

  return (
    <div className="space-y-2 min-w-0">
      <div className="relative md:hidden">
        <select
          aria-label="Шаг редактора OK.ru"
          value={activeStep}
          onChange={(e) => onChangeStep(e.target.value as OkEditorStepId)}
          className="w-full h-11 pl-3.5 pr-10 rounded-xl bg-gradient-to-r from-sky-100/95 via-pink-100/95 via-orange-100/95 to-sky-100/95 border border-pink-400 text-[14px] font-extrabold text-slate-900 appearance-none"
        >
          {STEPS.map((s) => (
            <option key={s.id} value={s.id}>
              {formatLabel(s)}
            </option>
          ))}
        </select>
        <ChevronDown className="w-4 h-4 text-pink-600 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
      </div>

      <div className="hidden md:grid md:grid-cols-4 gap-2">
        {STEPS.map((s) => {
          const isActive = activeStep === s.id;
          const Icon = s.Icon;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onChangeStep(s.id)}
              className={`min-h-10 px-3 py-2 rounded-xl border text-[14px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                isActive
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400 shadow-sm'
                  : 'bg-white/80 hover:bg-white text-slate-900 border-pink-300'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-pink-600'}`} />
              <span className="truncate">{formatLabel(s)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
