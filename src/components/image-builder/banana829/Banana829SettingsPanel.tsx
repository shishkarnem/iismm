import React from 'react';
import { Sparkles } from 'lucide-react';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import { ReferenceImageSelector } from '../ReferenceImageSelector';
import { ASPECT_RATIO_OPTIONS_829 } from '../types';
import {
  BANANA_829_QUICK_STYLE_PRESETS,
  BANANA_829_BACKGROUND_OPTIONS,
  type Banana829QuickPreset
} from './banana829Presets';

interface Banana829QuickPresetsBarProps {
  onApplyStylePreset: (preset: Banana829QuickPreset) => void;
}

export const Banana829QuickPresetsBar: React.FC<Banana829QuickPresetsBarProps> = ({
  onApplyStylePreset
}) => {
  return (
    <div className="p-3 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 border border-pink-300 space-y-2 text-[14px]">
      <div className="flex items-center gap-2 font-bold text-slate-900">
        <Sparkles className="w-4 h-4 text-pink-600 shrink-0" />
        <span>Быстрые пресеты стиля 829 🍌🍌🍌</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {BANANA_829_QUICK_STYLE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => onApplyStylePreset(preset)}
            className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-semibold shadow-2xs hover:opacity-95 transition-all cursor-pointer text-left break-words"
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
};

interface Banana829SettingsPanelProps {
  aspectRatio: string;
  onAspectRatioChange: (val: string) => void;
  background: 'opaque' | 'auto' | 'transparent';
  onBackgroundChange: (val: 'opaque' | 'auto' | 'transparent') => void;
  imagesUrls: string;
  onImagesUrlsChange: (val: string) => void;
  debug: boolean;
  onDebugChange: (val: boolean) => void;
  cost829: number;
  userId?: string;
}

export const Banana829SettingsPanel: React.FC<Banana829SettingsPanelProps> = ({
  aspectRatio,
  onAspectRatioChange,
  background,
  onBackgroundChange,
  imagesUrls,
  onImagesUrlsChange,
  debug,
  onDebugChange,
  cost829,
  userId
}) => {
  return (
    <div className="space-y-3">
      <div className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300 text-[14px] text-slate-800 font-medium break-words">
        Параметры 829 🍌🍌🍌 (Nano Banana 3): разрешение строго 1к ({cost829} Иирок · jpg без прозрачности для Telegram по умолчанию · до 14 референсов).
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
        <GradientSelect
          label="Соотношение сторон (aspect_ratio)"
          value={aspectRatio}
          onChange={onAspectRatioChange}
          options={ASPECT_RATIO_OPTIONS_829}
          searchable
        />
        <GradientSelect
          label="Фон картинки (background)"
          value={background}
          onChange={(val) =>
            onBackgroundChange(
              val === 'transparent' ? 'transparent' : val === 'auto' ? 'auto' : 'opaque'
            )
          }
          options={BANANA_829_BACKGROUND_OPTIONS}
        />
      </div>

      <div className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-50/80 via-pink-50/80 via-orange-50/80 via-pink-50/80 to-sky-50/80 border border-pink-300 flex items-center justify-between gap-2 min-h-[42px]">
        <span className="text-[14px] text-slate-800 font-medium">
          Разрешение: строго 1к · Отладка (debug)
        </span>
        <input
          type="checkbox"
          checked={debug}
          onChange={(e) => onDebugChange(e.target.checked)}
          className="w-5 h-5 accent-pink-600 cursor-pointer shrink-0"
        />
      </div>

      <ReferenceImageSelector
        referenceUrl={imagesUrls}
        onReferenceUrlChange={onImagesUrlsChange}
        userId={userId}
        title="Референсы для 829 🍌🍌🍌 (до 14 фото, images_urls)"
        maxCount={14}
      />
    </div>
  );
};
