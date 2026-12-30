import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';

export type NetworkTemplateFilter = 'all' | 'telegram' | 'vk' | 'ok' | 'dzen' | 'multi';

export interface ReadyScenarioPreset {
  id: string;
  network: Exclude<NetworkTemplateFilter, 'all'>;
  title: string;
  description: string;
  badge: string;
  defaultTargetFormat: 'v2' | 'rich';
  promptHint: string;
  includeStories?: boolean;
}

export const READY_NETWORK_SCENARIO_PRESETS: ReadyScenarioPreset[] = [
  {
    id: 'preset_vk_only_rss',
    network: 'vk',
    title: 'Только ВК: RSS → стена и группа',
    description: 'Берёт свежую новость из ленты, адаптирует текст под ВКонтакте и публикует с фото/каруселью.',
    badge: 'ВКонтакте',
    defaultTargetFormat: 'v2',
    promptHint: 'Адаптируй новость живым языком для стены и сообщества ВКонтакте (до 2000 символов, без Telegram-разметки).'
  },
  {
    id: 'preset_ok_only_rss',
    network: 'ok',
    title: 'Только OK.ru: RSS → личка и группа',
    description: 'Готовый поток для Одноклассников: чистый текст, фото/видео и учёт лимитов.',
    badge: 'Одноклассники',
    defaultTargetFormat: 'v2',
    promptHint: 'Адаптируй новость простым тёплым языком для Одноклассников с абзацами и понятным финалом (до 2500 символов).'
  },
  {
    id: 'preset_tg_to_ok',
    network: 'ok',
    title: 'TG → Группа и личка OK.ru',
    description: 'Автоматический кросспостинг постов с полным альбомом фото и видео без потери вложений.',
    badge: 'TG → OK.ru',
    defaultTargetFormat: 'v2',
    promptHint: 'Перенеси пост в Одноклассники, сохранив суть, абзацы и ссылки.'
  },
  {
    id: 'preset_ok_to_tg_vk',
    network: 'multi',
    title: 'Группа OK.ru → TG + ВК',
    description: 'Следит за новыми постами в группе Одноклассников и переносит их в Telegram и ВКонтакте.',
    badge: 'Мульти-сеть',
    defaultTargetFormat: 'v2',
    promptHint: 'Адаптируй публикацию из группы Одноклассников для Telegram и ВКонтакте.'
  },
  {
    id: 'preset_rss_carousel_all',
    network: 'multi',
    title: 'RSS → Карусель в TG + ВК + OK',
    description: 'Одна публикация сразу в три сети с отдельной проверкой формата под каждую площадку.',
    badge: 'TG + ВК + OK',
    defaultTargetFormat: 'v2',
    promptHint: 'Подготовь живой пост под карусель из 3–5 карточек для одновременной публикации в TG, ВК и OK.ru.'
  },
  {
    id: 'preset_stories_series',
    network: 'vk',
    title: 'Карусель → Пост + серия Историй 9:16',
    description: 'Опционально выпускает тизер или серию слайдов в Истории ВК / Моменты OK (включается галочкой).',
    badge: 'Истории 9:16',
    defaultTargetFormat: 'v2',
    promptHint: 'Сделай короткий цепляющий анонс для поста и вертикальной истории 9:16.',
    includeStories: true
  },
  {
    id: 'preset_dzen_only_rss',
    network: 'dzen',
    title: 'Только Дзен: RSS → личная лента статей',
    description: 'Готовит статью с понятным заголовком, обложкой и чистым HTML и добавляет в ваш RSS 2.0-канал Дзена.',
    badge: 'Дзен RSS',
    defaultTargetFormat: 'rich',
    promptHint: 'Напиши полезную статью для Дзена с коротким заголовком до 120 символов, подзаголовками и спокойным живым стилем.'
  },
  {
    id: 'preset_tg_and_dzen',
    network: 'multi',
    title: 'TG + Дзен: пост и статья в RSS',
    description: 'Публикует пост в Telegram и одновременно добавляет полную версию с обложкой в личную ленту Дзена.',
    badge: 'TG + Дзен',
    defaultTargetFormat: 'rich',
    promptHint: 'Собери связный материал с заголовком и обложкой, подходящий одновременно для Telegram и RSS-ленты Дзена.'
  }
];

interface OkPresetTemplatesBarProps {
  onSelectPreset: (preset: ReadyScenarioPreset) => void;
  defaultFilter?: NetworkTemplateFilter;
}

export const OkPresetTemplatesBar: React.FC<OkPresetTemplatesBarProps> = ({
  onSelectPreset,
  defaultFilter = 'all'
}) => {
  const [filter, setFilter] = useState<NetworkTemplateFilter>(defaultFilter);

  const visible = READY_NETWORK_SCENARIO_PRESETS.filter(
    (p) => filter === 'all' || p.network === filter
  );

  return (
    <div className="space-y-3 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[14px] font-extrabold text-slate-900">
          <Sparkles className="w-4 h-4 text-pink-600 shrink-0" />
          <span>Быстрые шаблоны по соцсетям</span>
        </div>

        <select
          aria-label="Фильтр шаблонов по соцсети"
          value={filter}
          onChange={(e) => setFilter(e.target.value as NetworkTemplateFilter)}
          className="w-full sm:w-56 h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-bold text-slate-900"
        >
          <option value="all">Все соцсети</option>
          <option value="telegram">Только Telegram</option>
          <option value="vk">Только ВКонтакте</option>
          <option value="ok">Только Одноклассники</option>
          <option value="dzen">Только Дзен</option>
          <option value="multi">Мульти-сеть (TG + ВК + OK + Дзен)</option>
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {visible.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => onSelectPreset(preset)}
            className="text-left p-3 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 hover:border-pink-500 transition-all space-y-1 cursor-pointer min-w-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[14px] font-extrabold text-slate-900 break-words">
                {preset.title}
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold shrink-0">
                {preset.badge}
              </span>
            </div>
            <p className="text-[14px] text-slate-700 leading-snug break-words">
              {preset.description}
            </p>
          </button>
        ))}
      </div>
    </div>
  );
};
