import React from 'react';
import { Sparkles } from 'lucide-react';

interface OkStoriesOptionsSectionProps {
  cfg: Record<string, any>;
  onUpdateConfig: (patch: Record<string, any>, immediateSave?: boolean) => void;
}

/**
 * Opt-in Stories / Moments 9:16 section for OK.ru scenario publish nodes.
 * Disabled by default so users explicitly choose when to announce posts in Stories.
 */
export const OkStoriesOptionsSection: React.FC<OkStoriesOptionsSectionProps> = ({
  cfg,
  onUpdateConfig
}) => {
  const publishToStories = cfg.okPublishToStories === true;
  const storyMode = cfg.okStoryMode || 'single_teaser';
  const resizeMode = cfg.okStoryResizeMode || 'fit_blur';
  const fallbackVertical = cfg.okStoryFallbackVertical !== false;

  return (
    <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 to-sky-100/75 border border-pink-300 space-y-3 text-[14px] min-w-0">
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          checked={publishToStories}
          onChange={(e) => onUpdateConfig({ okPublishToStories: e.target.checked }, true)}
          className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
        />
        <div className="min-w-0">
          <div className="font-extrabold text-slate-900 flex items-center gap-1.5 flex-wrap">
            <Sparkles className="w-4 h-4 text-orange-500 shrink-0" />
            <span>Автоанонс в Истории / Моменты (9:16)</span>
          </div>
          <div className="text-slate-700 break-words">
            По умолчанию выключено. Если включить, после выхода поста с фото/видео появится анонс в вертикальном формате.
          </div>
        </div>
      </label>

      {publishToStories && (
        <div className="space-y-2.5">
          <label className="block space-y-1">
            <span className="font-bold text-slate-900">Формат анонса:</span>
            <select
              value={storyMode}
              onChange={(e) => onUpdateConfig({ okStoryMode: e.target.value }, true)}
              className="w-full h-10 px-3 rounded-xl bg-white/95 border border-pink-300 text-[14px] text-slate-900"
            >
              <option value="single_teaser">Один тизер со ссылкой на пост</option>
              <option value="carousel_series">Серия из слайдов карусели</option>
              <option value="media_only">Только если есть фото или видео</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="font-bold text-slate-900">Подгонка под 9:16:</span>
            <select
              value={resizeMode}
              onChange={(e) => onUpdateConfig({ okStoryResizeMode: e.target.value }, true)}
              className="w-full h-10 px-3 rounded-xl bg-white/95 border border-sky-300 text-[14px] text-slate-900"
            >
              <option value="fit_blur">По центру + размытый фон</option>
              <option value="fill_crop">Заполнить 9:16 с обрезкой краёв</option>
              <option value="fit_bars">Целиком на светлом фоне</option>
            </select>
          </label>

          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={fallbackVertical}
              onChange={(e) => onUpdateConfig({ okStoryFallbackVertical: e.target.checked }, true)}
              className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
            />
            <span className="text-slate-800 break-words">
              Альтернатива при ограничении API «Моментов» OK.ru: выпустить тизер со ссылкой в ленту
            </span>
          </label>
        </div>
      )}
    </div>
  );
};
