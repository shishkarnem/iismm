import React from 'react';
import {
  NormalizedImageFunctionMode,
  ASPECT_RATIO_OPTIONS_818,
  ASPECT_RATIO_OPTIONS_791,
  ASPECT_RATIO_OPTIONS_826,
  ASPECT_RATIO_OPTIONS_BASIC,
  SIZE_787_OPTIONS,
  FORMAT_787_OPTIONS
} from '../types';
import { ReferenceImageSelector } from '../ReferenceImageSelector';
import { GradientSelect } from '../../ui-kit/GradientDropdown';

interface LegacyModelSettingsBlocksProps {
  mode: NormalizedImageFunctionMode;
  userId?: string;
  aspectRatio818: string;
  onAspectRatio818Change: (val: string) => void;
  debug818: boolean;
  onDebug818Change: (val: boolean) => void;
  imagesUrls818: string;
  aspectRatio791: string;
  onAspectRatio791Change: (val: string) => void;
  debug791: boolean;
  onDebug791Change: (val: boolean) => void;
  imagesUrls791: string;
  aspectRatio826: string;
  onAspectRatio826Change: (val: string) => void;
  debug826: boolean;
  onDebug826Change: (val: boolean) => void;
  filesUrl826: string;
  aspectRatioBasic: '16:9' | '9:16' | '1:1';
  onAspectRatioBasicChange: (val: '16:9' | '9:16' | '1:1') => void;
  size787: string;
  onSize787Change: (val: string) => void;
  outputFormat787: string;
  onOutputFormat787Change: (val: string) => void;
  onSharedRefsChange: (val: string) => void;
}

export const LegacyModelSettingsBlocks: React.FC<LegacyModelSettingsBlocksProps> = ({
  mode,
  userId,
  aspectRatio818,
  onAspectRatio818Change,
  debug818,
  onDebug818Change,
  imagesUrls818,
  aspectRatio791,
  onAspectRatio791Change,
  debug791,
  onDebug791Change,
  imagesUrls791,
  aspectRatio826,
  onAspectRatio826Change,
  debug826,
  onDebug826Change,
  filesUrl826,
  aspectRatioBasic,
  onAspectRatioBasicChange,
  size787,
  onSize787Change,
  outputFormat787,
  onOutputFormat787Change,
  onSharedRefsChange
}) => {
  if (mode === 'func_818') {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <GradientSelect
            label="Соотношение сторон (aspect_ratio)"
            value={aspectRatio818}
            onChange={onAspectRatio818Change}
            options={ASPECT_RATIO_OPTIONS_818}
            searchable
          />
          <div className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-50/80 via-pink-50/80 via-orange-50/80 via-pink-50/80 to-sky-50/80 border border-pink-300 flex items-center justify-between gap-2 min-h-[42px]">
            <span className="text-[14px] text-slate-800 font-medium">
              WebP ~2.5 Мп · Отладка (debug)
            </span>
            <input
              type="checkbox"
              checked={debug818}
              onChange={(e) => onDebug818Change(e.target.checked)}
              className="w-5 h-5 accent-pink-600 cursor-pointer shrink-0"
            />
          </div>
        </div>

        <ReferenceImageSelector
          referenceUrl={imagesUrls818}
          onReferenceUrlChange={onSharedRefsChange}
          userId={userId}
          title="Референсы для правки и комиксов (до 10 фото)"
          maxCount={10}
        />
      </div>
    );
  }

  if (mode === 'func_791') {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <GradientSelect
            label="Соотношение сторон (aspect_ratio)"
            value={aspectRatio791}
            onChange={onAspectRatio791Change}
            options={ASPECT_RATIO_OPTIONS_791}
            searchable
          />
          <div className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-50/80 via-pink-50/80 via-orange-50/80 via-pink-50/80 to-sky-50/80 border border-pink-300 flex items-center justify-between gap-2 min-h-[42px]">
            <span className="text-[14px] text-slate-800 font-medium">
              Разрешение: 1K · Отладка (debug)
            </span>
            <input
              type="checkbox"
              checked={debug791}
              onChange={(e) => onDebug791Change(e.target.checked)}
              className="w-5 h-5 accent-pink-600 cursor-pointer shrink-0"
            />
          </div>
        </div>

        <ReferenceImageSelector
          referenceUrl={imagesUrls791}
          onReferenceUrlChange={onSharedRefsChange}
          userId={userId}
          title="Референсы для редактирования (images_urls)"
          maxCount={16}
        />
      </div>
    );
  }

  if (mode === 'func_826') {
    return (
      <div className="space-y-3">
        <div className="text-[14px] text-slate-700 font-medium px-0.5">
          Параметры 826 Flux: разрешение 1K · качество low · формат png (фиксированные значения)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <GradientSelect
            label="Соотношение сторон (aspect_ratio)"
            value={aspectRatio826}
            onChange={onAspectRatio826Change}
            options={ASPECT_RATIO_OPTIONS_826}
            searchable
          />
          <div className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-50/80 via-pink-50/80 via-orange-50/80 via-pink-50/80 to-sky-50/80 border border-pink-300 flex items-center justify-between gap-2 min-h-[42px]">
            <span className="text-[14px] text-slate-800 font-medium">
              Отладка ответа (debug)
            </span>
            <input
              type="checkbox"
              checked={debug826}
              onChange={(e) => onDebug826Change(e.target.checked)}
              className="w-5 h-5 accent-pink-600 cursor-pointer shrink-0"
            />
          </div>
        </div>

        <ReferenceImageSelector
          referenceUrl={filesUrl826}
          onReferenceUrlChange={onSharedRefsChange}
          userId={userId}
          title="Референсы для 826 Flux (до 10 картинок, filesUrl)"
          maxCount={10}
        />
      </div>
    );
  }

  if (mode === 'func_621') {
    return (
      <GradientSelect
        label="Соотношение сторон"
        value={aspectRatioBasic}
        onChange={(val) => onAspectRatioBasicChange(val as '16:9' | '9:16' | '1:1')}
        options={ASPECT_RATIO_OPTIONS_BASIC}
      />
    );
  }

  if (mode === 'func_787') {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <GradientSelect
          label="Размер кадра"
          value={size787}
          onChange={onSize787Change}
          options={SIZE_787_OPTIONS}
        />
        <GradientSelect
          label="Формат файла"
          value={outputFormat787}
          onChange={onOutputFormat787Change}
          options={FORMAT_787_OPTIONS}
        />
      </div>
    );
  }

  return null;
};
