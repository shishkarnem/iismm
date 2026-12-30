import React from 'react';
import { Calendar, Clock, Globe, Layers, Save, Sparkles } from 'lucide-react';
import { WorkflowNode } from '../../../types';
import { GradientSelect } from '../../ui-kit/GradientDropdown';

export interface VkPublishOptionsSectionProps {
  node: WorkflowNode;
  onUpdateConfig: (patch: Record<string, any>, saveImmediate?: boolean) => void;
}

const TIMING_OPTIONS = [
  { id: 'immediate', label: 'Сразу после запуска' },
  { id: 'draft_only', label: 'Только черновик (без отправки в ВК)' },
  { id: 'delay_after_start', label: 'Отложенно через время (ч. / мин.)' },
  { id: 'same_day_time', label: 'Сегодня в заданное время (МСК)' },
  { id: 'offset_days_time', label: 'Через N дней в заданное время (МСК)' },
  { id: 'channel_queue', label: 'По очереди публикаций ВК' }
] as const;

export const VkPublishOptionsSection: React.FC<VkPublishOptionsSectionProps> = ({
  node,
  onUpdateConfig
}) => {
  const cfg = node.config || {};
  const timingMode = String(cfg.vkPublishTimingMode || 'immediate');
  const publishToSocialFeed = Boolean(cfg.vkPublishToSocialFeed);
  const saveToDrafts = Boolean(cfg.vkSaveToDrafts) || timingMode === 'draft_only';

  return (
    <div className="space-y-4 min-w-0 text-[14px]">
      {/* Additional destinations: Social Feed & Drafts */}
      <div className="p-3.5 rounded-2xl bg-gradient-to-br from-sky-100/75 via-pink-100/75 to-orange-100/75 border border-pink-300 space-y-2.5 min-w-0">
        <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
          <Globe className="w-4 h-4 text-sky-600 shrink-0" />
          <span className="break-words">Дополнительно: лента соцсети и черновики</span>
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={publishToSocialFeed}
            disabled={timingMode === 'draft_only'}
            onChange={(e) => onUpdateConfig({ vkPublishToSocialFeed: e.target.checked }, true)}
            className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
          />
          <span className="font-semibold text-slate-900 break-words">
            Опубликовать также в ленту нашей соцсети ИИsmm
          </span>
        </label>

        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={saveToDrafts}
            disabled={timingMode === 'draft_only'}
            onChange={(e) => onUpdateConfig({ vkSaveToDrafts: e.target.checked }, true)}
            className="mt-1 w-4 h-4 accent-sky-500 shrink-0"
          />
          <span className="font-semibold text-slate-900 break-words flex items-center gap-1.5 flex-wrap">
            <Save className="w-4 h-4 text-pink-600 shrink-0" />
            <span>Сохранять копию в черновики постов</span>
          </span>
        </label>
      </div>

      {/* VK Stories auto-publish config */}
      <div className="p-3.5 rounded-2xl bg-gradient-to-br from-sky-100/75 via-pink-100/75 to-orange-100/75 border border-pink-300 space-y-2.5 min-w-0">
        <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-pink-600 shrink-0" />
          <span className="break-words">Истории ВКонтакте (автоподгонка 9:16)</span>
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(cfg.vkPublishStory)}
            disabled={timingMode === 'draft_only'}
            onChange={(e) => onUpdateConfig({ vkPublishStory: e.target.checked }, true)}
            className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
          />
          <span className="font-semibold text-slate-900 break-words">
            Также опубликовать видео (или фото) из поста в Истории ВК на выбранные страницы/сообщества
          </span>
        </label>

        {Boolean(cfg.vkPublishStory) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div className="min-w-0">
              <label className="block font-bold text-slate-800 mb-1">Формат подгонки под 9:16</label>
              <GradientSelect
                value={String(cfg.vkStoryResizeMode || 'fit_blur')}
                onChange={(val) => onUpdateConfig({ vkStoryResizeMode: val }, true)}
                options={[
                  { value: 'fit_blur', label: 'По центру + размытый фон' },
                  { value: 'fill_crop', label: 'Заполнить экран 9:16' },
                  { value: 'fit_bars', label: 'Целиком на светлом фоне' }
                ]}
              />
            </div>
            <div className="min-w-0">
              <label className="block font-bold text-slate-800 mb-1">Длительность истории</label>
              <GradientSelect
                value={String(cfg.vkStoryDurationSec || 15)}
                onChange={(val) => onUpdateConfig({ vkStoryDurationSec: Number(val) || 15 }, true)}
                options={[
                  { value: '15', label: 'До 15 сек.' },
                  { value: '30', label: 'До 30 сек.' },
                  { value: '45', label: 'До 45 сек.' },
                  { value: '60', label: 'До 60 сек.' }
                ]}
              />
            </div>
          </div>
        )}
      </div>

      {/* Timing & Queue */}
      <div className="p-3.5 rounded-2xl bg-gradient-to-br from-sky-100/75 via-pink-100/75 to-orange-100/75 border border-pink-300 space-y-3 min-w-0">
        <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
          <Clock className="w-4 h-4 text-orange-600 shrink-0" />
          <span className="break-words">Когда публиковать (отложка и очередь)</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {TIMING_OPTIONS.map((opt) => {
            const active = timingMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateConfig({ vkPublishTimingMode: opt.id }, true)}
                className={`w-full px-3 py-2 rounded-xl border font-bold text-left break-words cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400'
                    : 'bg-white/85 text-slate-900 border-pink-300'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {timingMode === 'delay_after_start' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div>
              <label className="block font-bold text-slate-800 mb-1">Задержка (часы)</label>
              <input
                type="number"
                min={0}
                max={720}
                value={cfg.vkDelayHours ?? 2}
                onChange={(e) => onUpdateConfig({ vkDelayHours: Number(e.target.value) }, false)}
                onBlur={() => onUpdateConfig({ vkDelayHours: Number(cfg.vkDelayHours ?? 2) }, true)}
                className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 mb-1">Задержка (минуты)</label>
              <input
                type="number"
                min={0}
                max={59}
                value={cfg.vkDelayMinutes ?? 0}
                onChange={(e) => onUpdateConfig({ vkDelayMinutes: Number(e.target.value) }, false)}
                onBlur={() => onUpdateConfig({ vkDelayMinutes: Number(cfg.vkDelayMinutes ?? 0) }, true)}
                className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
            </div>
          </div>
        )}

        {(timingMode === 'same_day_time' || timingMode === 'offset_days_time') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            {timingMode === 'offset_days_time' && (
              <div>
                <label className="block font-bold text-slate-800 mb-1 flex items-center gap-1">
                  <Calendar className="w-4 h-4 text-pink-600 shrink-0" />
                  <span>Через сколько дней</span>
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={cfg.vkOffsetDays ?? 1}
                  onChange={(e) => onUpdateConfig({ vkOffsetDays: Number(e.target.value) }, false)}
                  onBlur={() => onUpdateConfig({ vkOffsetDays: Number(cfg.vkOffsetDays ?? 1) }, true)}
                  className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                />
              </div>
            )}
            <div>
              <label className="block font-bold text-slate-800 mb-1">Время (МСК)</label>
              <input
                type="time"
                value={String(cfg.vkPublishTimeOfDay || '14:00')}
                onChange={(e) => onUpdateConfig({ vkPublishTimeOfDay: e.target.value }, true)}
                className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
            </div>
          </div>
        )}

        {timingMode === 'channel_queue' && (
          <div className="space-y-2.5 pt-1">
            <div className="flex items-start gap-2 text-slate-800 break-words">
              <Layers className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
              <span>
                Посты автоматически встают в ближайший свободный слот очереди ВКонтакте с учётом уже запланированных постов и временных лимитов.
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block font-bold text-slate-800 mb-1">Интервал (ч.)</label>
                <input
                  type="number"
                  min={1}
                  max={72}
                  value={cfg.vkQueueIntervalHours ?? 4}
                  onChange={(e) => onUpdateConfig({ vkQueueIntervalHours: Number(e.target.value) }, false)}
                  onBlur={() => onUpdateConfig({ vkQueueIntervalHours: Number(cfg.vkQueueIntervalHours ?? 4) }, true)}
                  className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">Окно с (МСК)</label>
                <input
                  type="time"
                  value={String(cfg.vkQueueWindowStart || '09:00')}
                  onChange={(e) => onUpdateConfig({ vkQueueWindowStart: e.target.value }, true)}
                  className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">Окно до (МСК)</label>
                <input
                  type="time"
                  value={String(cfg.vkQueueWindowEnd || '21:00')}
                  onChange={(e) => onUpdateConfig({ vkQueueWindowEnd: e.target.value }, true)}
                  className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
