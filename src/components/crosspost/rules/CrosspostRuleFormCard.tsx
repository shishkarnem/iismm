import React from 'react';
import { HelpCircle, Loader2, Plus, Save, X } from 'lucide-react';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import { AutoGrowVoiceTextarea } from '../../ui-kit/AutoGrowVoiceTextarea';
import { ResponsiveActionBtn } from '../../ui-kit/ResponsiveActionBtn';
import { PostStyleItem } from '../../post-editor/core/postStylesData';
import { canonicalizeSourceChannelKey } from '../../../utils/telegram/sourceChannelsHelper';
import type { MonitoredChannelItem } from '../ParserMonitorChannelsCard';

export type CrosspostSourceMediaMode =
  | 'keep_original'
  | 'replace_with_generated'
  | 'remove_original';

export interface CrosspostRuleItem {
  id: string;
  title: string;
  enabled: boolean;
  sourceChannelKey: string;
  sourceChannelLabel: string;
  sourceChannels?: string[];
  sourceChannelLabels?: string[];
  targetChannelKey: string;
  targetChannelLabel: string;
  deliveryMode: 'immediate' | 'queue' | 'draft_only';
  rewriteEnabled: boolean;
  useStyle: boolean;
  styleId: string;
  styleTitle: string;
  rewritePrompt: string;
  messageFormat: 'auto' | 'v2' | 'rich';
  includeSourceLink: boolean;
  saveToPosts: boolean;
  useSourceImageReferences?: boolean;
  sourceMediaMode?: CrosspostSourceMediaMode;
  linkedScenarioId: string;
  pausedUntil?: string | null;
  pausedAt?: string | null;
  pauseReason?: string | null;
  runsCount: number;
  lastTriggeredAt: string;
}

interface CrosspostRuleFormCardProps {
  editingRuleId: string | null;
  selectedSourceChannels: string[];
  customSourceChannel: string;
  monitoredChannels: MonitoredChannelItem[];
  checkingAdmin: boolean;
  adminCheckResult: {
    isAdmin: boolean;
    chatTitle?: string;
    chatUsername?: string;
    error?: string;
  } | null;
  targetChannel: string;
  customTargetChannel: string;
  channelOptions: Array<{ value: string; label: string; meta?: string }>;
  deliveryMode: 'queue' | 'immediate' | 'draft_only';
  messageFormat: 'auto' | 'v2' | 'rich';
  rewriteEnabled: boolean;
  autoCreateScenario: boolean;
  saveToPosts: boolean;
  includeSourceLink: boolean;
  sourceMediaMode: CrosspostSourceMediaMode;
  styleId: string;
  useStyle: boolean;
  hasSelectedStyle: boolean;
  availableStyles: PostStyleItem[];
  rewritePrompt: string;
  savingRule: boolean;
  onResetForm: () => void;
  onToggleSourceChannel: (val: string) => void;
  onCustomSourceChannelChange: (val: string) => void;
  onAddCustomSourceChannel: () => void;
  onTargetChannelChange: (val: string) => void;
  onCustomTargetChannelChange: (val: string) => void;
  onDeliveryModeChange: (val: 'queue' | 'immediate' | 'draft_only') => void;
  onMessageFormatChange: (val: 'auto' | 'v2' | 'rich') => void;
  onRewriteEnabledChange: (val: boolean) => void;
  onAutoCreateScenarioChange: (val: boolean) => void;
  onSaveToPostsChange: (val: boolean) => void;
  onIncludeSourceLinkChange: (val: boolean) => void;
  onSourceMediaModeChange: (val: CrosspostSourceMediaMode) => void;
  onStyleIdChange: (val: string) => void;
  onUseStyleChange: (val: boolean) => void;
  onRewritePromptChange: (val: string) => void;
  onSaveRule: () => void;
}

export const CrosspostRuleFormCard: React.FC<CrosspostRuleFormCardProps> = ({
  editingRuleId,
  selectedSourceChannels,
  customSourceChannel,
  monitoredChannels,
  checkingAdmin,
  adminCheckResult,
  targetChannel,
  customTargetChannel,
  channelOptions,
  deliveryMode,
  messageFormat,
  rewriteEnabled,
  autoCreateScenario,
  saveToPosts,
  includeSourceLink,
  sourceMediaMode,
  styleId,
  useStyle,
  hasSelectedStyle,
  availableStyles,
  rewritePrompt,
  savingRule,
  onResetForm,
  onToggleSourceChannel,
  onCustomSourceChannelChange,
  onAddCustomSourceChannel,
  onTargetChannelChange,
  onCustomTargetChannelChange,
  onDeliveryModeChange,
  onMessageFormatChange,
  onRewriteEnabledChange,
  onAutoCreateScenarioChange,
  onSaveToPostsChange,
  onIncludeSourceLinkChange,
  onSourceMediaModeChange,
  onStyleIdChange,
  onUseStyleChange,
  onRewritePromptChange,
  onSaveRule
}) => {
  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-white/80 border border-pink-300 space-y-4 min-w-0 text-[14px]">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h5 className="text-[16px] font-bold text-slate-900">
          {editingRuleId ? 'Редактирование правила кросспостинга' : 'Создать связку кросспостинга'}
        </h5>
        {editingRuleId && (
          <ResponsiveActionBtn
            variant="outline"
            alwaysShowLabel
            icon={<X size={15} />}
            label="Отменить редактирование"
            onClick={onResetForm}
          />
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 min-w-0">
        <div className="space-y-2.5 min-w-0">
          <label className="block text-[14px] font-bold text-slate-800">
            Откуда парсить (один или несколько каналов-источников: {selectedSourceChannels.length})
          </label>

          {selectedSourceChannels.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {selectedSourceChannels.map((src) => (
                <div
                  key={src}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[14px] font-semibold max-w-full"
                >
                  <span className="truncate">{src}</span>
                  <button
                    type="button"
                    onClick={() => onToggleSourceChannel(src)}
                    className="p-0.5 rounded-lg bg-white/25 hover:bg-white/40 cursor-pointer shrink-0"
                    aria-label={`Убрать ${src}`}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {monitoredChannels.length > 0 && (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {monitoredChannels.map((mc) => {
                const val = String(mc.chatUsername || mc.channelKey || '').trim();
                const title = String(mc.chatTitle || val).trim();
                const isChecked = selectedSourceChannels.some(
                  (s) => canonicalizeSourceChannelKey(s) === canonicalizeSourceChannelKey(val)
                );
                return (
                  <label
                    key={mc.id || mc.channelKey}
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer min-w-0 transition ${
                      isChecked
                        ? 'bg-gradient-to-r from-sky-100/90 via-pink-100/90 to-orange-100/90 border-pink-500'
                        : 'bg-white border-pink-200 hover:border-pink-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => onToggleSourceChannel(val)}
                      className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
                    />
                    <span className="min-w-0 flex-1 text-[14px]">
                      <span className="block font-bold text-slate-900 break-words">{title}</span>
                      <span className="block text-slate-700 break-words">
                        {val} · {mc.isAdmin ? 'Админ подтверждён' : 'Нужны права админа'}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2 min-w-0">
            <input
              type="text"
              value={customSourceChannel}
              onChange={(e) => onCustomSourceChannelChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onAddCustomSourceChannel();
                }
              }}
              placeholder="Добавить канал: @source_channel или -100..."
              className="flex-1 min-w-0 bg-white border border-pink-300 rounded-xl px-3.5 py-2.5 text-[14px] text-slate-900"
            />
            <ResponsiveActionBtn
              variant="outline"
              alwaysShowLabel
              icon={checkingAdmin ? <Loader2 size={15} className="animate-spin" /> : <HelpCircle size={15} />}
              label="Добавить и проверить"
              onClick={onAddCustomSourceChannel}
              disabled={checkingAdmin}
            />
          </div>
          {adminCheckResult && (
            <div className="p-2.5 rounded-xl bg-gradient-to-r from-sky-50 via-pink-50 to-orange-50 border border-pink-300 text-[14px] font-semibold text-slate-800 break-words">
              {adminCheckResult.isAdmin
                ? `Бот @iismmAI подтвержден администратором в «${adminCheckResult.chatTitle || adminCheckResult.chatUsername}».`
                : `Бот ещё не добавлен администратором (${adminCheckResult.error || 'нет прав'}).`}
            </div>
          )}
        </div>

        <div className="space-y-2 min-w-0">
          <GradientSelect
            label="Куда публиковать (ваш канал)"
            value={targetChannel}
            onChange={onTargetChannelChange}
            options={channelOptions}
            placeholder="Выберите канал"
          />
          {targetChannel === '__custom__' && (
            <input
              type="text"
              value={customTargetChannel}
              onChange={(e) => onCustomTargetChannelChange(e.target.value)}
              placeholder="@my_channel или -100..."
              className="w-full bg-white border border-pink-300 rounded-xl px-3.5 py-2.5 text-[14px] text-slate-900"
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 min-w-0">
        <GradientSelect
          label="Как выпускать пост после обработки"
          value={deliveryMode}
          onChange={(val) => onDeliveryModeChange(val as 'queue' | 'immediate' | 'draft_only')}
          options={[
            { value: 'queue', label: 'Поставить в очередь канала (по расписанию слотов)', meta: 'Без накладок' },
            { value: 'immediate', label: 'Опубликовать сразу после парсинга', meta: 'Мгновенно' },
            { value: 'draft_only', label: 'Только сохранить в черновики', meta: 'Ручная проверка' }
          ]}
        />
        <GradientSelect
          label="Формат сообщения"
          value={messageFormat}
          onChange={(val) => {
            const nextFmt = val === 'rich' ? 'rich' : val === 'auto' ? 'auto' : 'v2';
            onMessageFormatChange(nextFmt);
          }}
          options={[
            {
              value: 'auto',
              label: 'Авто (сохранять текущий стиль входящего поста · 0 Иирок)',
              meta: 'По умолчанию'
            },
            {
              value: 'v2',
              label: rewriteEnabled
                ? 'Принудительно v2 (рерайт в формате Telegram Html)'
                : 'Принудительно v2 (1 Иирка при переделке из Rich)',
              meta: rewriteEnabled ? 'Для рерайта' : '1 Иирка'
            },
            {
              value: 'rich',
              label: rewriteEnabled
                ? 'Принудительно Rich (рерайт в длинную статью)'
                : 'Принудительно Rich (1 Иирка при переделке из v2)',
              meta: rewriteEnabled ? 'Для рерайта' : '1 Иирка'
            }
          ]}
        />
      </div>

      <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 via-orange-50/90 to-sky-50/90 border border-pink-300 space-y-2">
        <GradientSelect
          label="Что делать с оригинальными медиа из Telegram"
          value={sourceMediaMode}
          onChange={(val) =>
            onSourceMediaModeChange(
              val === 'replace_with_generated'
                ? 'replace_with_generated'
                : val === 'remove_original'
                ? 'remove_original'
                : 'keep_original'
            )
          }
          options={[
            {
              value: 'keep_original',
              label: 'Оставлять оригинальные медиа и в референсы',
              meta: 'По умолчанию'
            },
            {
              value: 'replace_with_generated',
              label: 'Заменять генерацией (оригиналы как референс)',
              meta: 'Своя картинка'
            },
            {
              value: 'remove_original',
              label: 'Убирать оригинальные медиа полностью',
              meta: 'Без медиа'
            }
          ]}
        />
        <p className="text-[14px] text-slate-700 leading-snug">
          При выборе «Заменять генерацией» исходные фото передаются только как референсы для блоков генерации картинок (если они есть в связанном сценарии), без публикации оригиналов.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex items-start gap-3 p-3 rounded-2xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-300 cursor-pointer">
          <input
            type="checkbox"
            checked={rewriteEnabled}
            onChange={(e) => onRewriteEnabledChange(e.target.checked)}
            className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
          />
          <span className="text-[14px] text-slate-900 font-semibold leading-snug">
            Включить нейро-рерайт и автосценарий ({hasSelectedStyle && useStyle ? '3 Иирки' : '2 Иирки'})
          </span>
        </label>

        <label className="flex items-start gap-3 p-3 rounded-2xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-300 cursor-pointer">
          <input
            type="checkbox"
            checked={autoCreateScenario || rewriteEnabled}
            disabled={rewriteEnabled}
            onChange={(e) => onAutoCreateScenarioChange(e.target.checked)}
            className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
          />
          <span className="text-[14px] text-slate-900 font-semibold leading-snug">
            Синхронизировать с автосценарием (двусторонняя связь)
          </span>
        </label>

        <label className="flex items-start gap-3 p-3 rounded-2xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-300 cursor-pointer">
          <input
            type="checkbox"
            checked={saveToPosts}
            onChange={(e) => onSaveToPostsChange(e.target.checked)}
            className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
          />
          <span className="text-[14px] text-slate-900 font-semibold leading-snug">
            Сохранять исходный пост в Историю и Календарь без перезаписи
          </span>
        </label>

        <label className="flex items-start gap-3 p-3 rounded-2xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-300 cursor-pointer">
          <input
            type="checkbox"
            checked={includeSourceLink}
            onChange={(e) => onIncludeSourceLinkChange(e.target.checked)}
            className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
          />
          <span className="text-[14px] text-slate-900 font-semibold leading-snug">
            Добавлять ссылку на исходный пост в подпись
          </span>
        </label>
      </div>

      {rewriteEnabled && (
        <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 to-sky-100/75 border border-pink-300 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
            <GradientSelect
              label="Стиль текста для рерайта (необязательно)"
              value={styleId}
              searchable
              onChange={(val) => {
                onStyleIdChange(val);
                if (val !== 'none') onUseStyleChange(true);
              }}
              options={[
                { value: 'none', label: 'Без стиля — только по промпту (2 Иирки)' },
                ...availableStyles.map((st) => ({
                  value: st.id,
                  label: st.title,
                  hint: st.desc
                }))
              ]}
            />

            {hasSelectedStyle ? (
              <label className="flex items-start gap-3 p-3 rounded-xl bg-white/85 border border-pink-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useStyle}
                  onChange={(e) => onUseStyleChange(e.target.checked)}
                  className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
                />
                <span className="text-[14px] font-semibold text-slate-900 leading-snug">
                  Учитывать стиль (+1 Иирка, итого 3 Иирки). Если выключить — по промпту за 2 Иирки.
                </span>
              </label>
            ) : (
              <div className="p-3 rounded-xl bg-white/80 border border-pink-200 text-[14px] text-slate-700 font-medium">
                Стиль не выбран — рерайт выполнится только по промпту за <b>2 Иирки</b>.
              </div>
            )}
          </div>

          <AutoGrowVoiceTextarea
            label="Промпт / инструкция для рерайта"
            value={rewritePrompt}
            onChange={onRewritePromptChange}
            minRows={2}
            showClearButton
            placeholder="Опишите, как переписать входящий пост"
          />
        </div>
      )}

      <div className="flex justify-end">
        <ResponsiveActionBtn
          variant="vivid"
          alwaysShowLabel
          icon={
            savingRule ? (
              <Loader2 size={16} className="animate-spin" />
            ) : editingRuleId ? (
              <Save size={16} />
            ) : (
              <Plus size={16} />
            )
          }
          label={editingRuleId ? 'Сохранить изменения и синхронизировать' : 'Создать правило кросспостинга'}
          onClick={onSaveRule}
          disabled={savingRule}
        />
      </div>
    </div>
  );
};
