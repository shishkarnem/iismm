import React, { useEffect, useMemo, useState } from 'react';
import {
  GitBranch,
  Plus,
  Trash2,
  FileEdit,
  AlertTriangle
} from 'lucide-react';
import {
  Channel,
  Scenario,
  WorkflowNode,
  ScenarioConditionRule,
  ScenarioPublishTimingMode
} from '../../../../types';
import { GradientSelect, GradientMultiSelect } from '../../../ui-kit/GradientDropdown';
import { ResponsiveActionBtn, UnboxedMetaLine } from '../../../ui-kit/ResponsiveActionBtn';
import { AutoGrowVoiceTextarea } from '../../../ui-kit/AutoGrowVoiceTextarea';
import {
  applyDestinationSelectionsToConfig,
  buildDestinationOptions,
  buildDestinationSelectionArray,
  ChannelQueueConfigLite,
  decomposeDelayHoursAndMinutes,
  formatDelayDurationSummary,
  hasConfiguredChannelQueueForTargets,
  resolvePublishDestinationsState
} from '../../../../utils/schedule/publishDestinations';
import { normalizeSelectedTelegramChannels } from '../../../../utils/telegram/channelCanonicalizer';

interface LogicAndPublishConfigProps {
  selectedNode: WorkflowNode;
  currentScenario: Scenario;
  channels: Channel[];
  onUpdateConfig: (patch: Record<string, any>, immediateSave?: boolean) => void;
}

const WEEKDAY_OPTIONS = [
  { value: '1', label: 'Понедельник (Пн)' },
  { value: '2', label: 'Вторник (Вт)' },
  { value: '3', label: 'Среда (Ср)' },
  { value: '4', label: 'Четверг (Чт)' },
  { value: '5', label: 'Пятница (Пт)' },
  { value: '6', label: 'Суббота (Сб)' },
  { value: '7', label: 'Воскресенье (Вс)' }
];

const RULE_FIELD_OPTIONS: Array<{ value: ScenarioConditionRule['field']; label: string }> = [
  { value: 'has_media', label: 'Есть картинка или медиа-вложение' },
  { value: 'no_media', label: 'Медиа-вложение отсутствует' },
  { value: 'text_length_gte', label: 'Длина текста не менее N символов' },
  { value: 'text_length_lte', label: 'Длина текста не более N символов' },
  { value: 'contains_keyword', label: 'Текст содержит ключевое слово или фразу' },
  { value: 'not_contains_keyword', label: 'Текст не содержит стоп-слово' },
  { value: 'day_of_week_in', label: 'День запуска входит в выбранные дни недели' },
  { value: 'rich_parts_gte', label: 'Количество частей Rich не менее N' },
  { value: 'message_format_is', label: 'Формат входящего поста равен Rich или v2' }
];

export const LogicAndPublishConfig: React.FC<LogicAndPublishConfigProps> = ({
  selectedNode,
  currentScenario,
  channels,
  onUpdateConfig
}) => {
  const cfg = selectedNode.config || {};
  const [customChannelInput, setCustomChannelInput] = useState('');
  const [queueSettingsList, setQueueSettingsList] = useState<ChannelQueueConfigLite[]>([]);

  const isPublishNode =
    selectedNode.type === 'publish_post' ||
    selectedNode.type === 'publish_telegram' ||
    selectedNode.type === 'save_draft';

  useEffect(() => {
    if (!isPublishNode) return;
    const uid = String(currentScenario?.userId || '16926299042').trim();
    let cancelled = false;
    fetch(`/api/channel-queue/settings?userId=${encodeURIComponent(uid)}`, {
      headers: { 'x-user-id': uid }
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.settingsList)) {
          setQueueSettingsList(data.settingsList);
        }
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [isPublishNode, currentScenario?.userId]);

  const destState = useMemo(
    () => resolvePublishDestinationsState(cfg, channels || [], []),
    [cfg, channels]
  );
  const canUseChannelQueue = useMemo(
    () =>
      hasConfiguredChannelQueueForTargets(
        destState.telegramChannels,
        queueSettingsList,
        channels || []
      ),
    [destState.telegramChannels, queueSettingsList, channels]
  );

  /* ========================================================================= */
  /* 1. LOGIC FILTER (IF / ELSE BRANCHING WITH VERTICAL DROPDOWNS)             */
  /* ========================================================================= */
  if (selectedNode.type === 'logic_filter') {
    const logicMode: 'all' | 'any' = cfg.conditionLogic === 'any' ? 'any' : 'all';
    const rules: ScenarioConditionRule[] =
      Array.isArray(cfg.conditionRules) && cfg.conditionRules.length > 0
        ? cfg.conditionRules
        : [
            {
              id: 'rule_1',
              field: cfg.filterCondition === 'has_text' ? 'text_length_gte' : 'has_media',
              value: cfg.filterCondition === 'has_text' ? '100' : 'true'
            }
          ];

    const outgoingEdges = (currentScenario.edges || []).filter(
      (e) => e.sourceNodeId === selectedNode.id
    );
    const yesTargets = outgoingEdges
      .filter((e) => !e.branch || e.branch === 'yes' || e.branch === 'default')
      .map((e) => currentScenario.nodes?.find((n) => n.id === e.targetNodeId)?.title)
      .filter(Boolean);
    const noTargets = outgoingEdges
      .filter((e) => e.branch === 'no')
      .map((e) => currentScenario.nodes?.find((n) => n.id === e.targetNodeId)?.title)
      .filter(Boolean);

    const updateRule = (idx: number, patch: Partial<ScenarioConditionRule>) => {
      const next = rules.map((r, i) => (i === idx ? { ...r, ...patch } : r));
      onUpdateConfig({ conditionRules: next, conditionLogic: logicMode }, true);
    };

    const addRule = () => {
      const next: ScenarioConditionRule[] = [
        ...rules,
        { id: `rule_${Date.now()}`, field: 'text_length_gte', value: '300' }
      ];
      onUpdateConfig({ conditionRules: next, conditionLogic: logicMode }, true);
    };

    const removeRule = (idx: number) => {
      if (rules.length <= 1) return;
      onUpdateConfig(
        { conditionRules: rules.filter((_, i) => i !== idx), conditionLogic: logicMode },
        true
      );
    };

    return (
      <div className="space-y-3.5 pt-1 text-[14px]">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <GitBranch size={16} className="text-pink-600 shrink-0" />
            <span>При истинности идет по ветке «Да», иначе по ветке «Нет» без списания за неактивную ветку.</span>
          </div>
          <UnboxedMetaLine
            items={[
              `Ветка «Да»: ${yesTargets.length > 0 ? yesTargets.join(', ') : 'не подключена'}`,
              `Ветка «Нет»: ${noTargets.length > 0 ? noTargets.join(', ') : 'остановка'}`
            ]}
          />
        </div>

        <GradientSelect
          label="Логика объединения правил"
          value={logicMode}
          onChange={(val) =>
            onUpdateConfig({ conditionLogic: val as 'all' | 'any', conditionRules: rules }, true)
          }
          options={[
            { value: 'all', label: 'Выполнены все правила («И»)' },
            { value: 'any', label: 'Хотя бы одно правило («Или»)' }
          ]}
        />

        <div className="space-y-2.5">
          {rules.map((rule, idx) => {
            const needsInput =
              rule.field === 'text_length_gte' ||
              rule.field === 'text_length_lte' ||
              rule.field === 'contains_keyword' ||
              rule.field === 'not_contains_keyword' ||
              rule.field === 'rich_parts_gte';

            const selectedDays = String(rule.value || '1,2,3,4,5')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);

            return (
              <div
                key={rule.id || idx}
                className="p-3 rounded-2xl bg-gradient-to-r from-sky-100/70 via-pink-100/70 via-orange-100/70 via-pink-100/70 to-sky-100/70 border border-pink-300 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">Правило #{idx + 1}</span>
                  {rules.length > 1 && (
                    <ResponsiveActionBtn
                      variant="danger"
                      showLabelFrom="never"
                      icon={<Trash2 size={14} />}
                      label="Удалить правило"
                      onClick={() => removeRule(idx)}
                    />
                  )}
                </div>

                <GradientSelect
                  value={rule.field}
                  onChange={(val) => {
                    const nextField = val as ScenarioConditionRule['field'];
                    const defaultVal =
                      nextField === 'text_length_gte'
                        ? '300'
                        : nextField === 'text_length_lte'
                        ? '4000'
                        : nextField === 'day_of_week_in'
                        ? '1,2,3,4,5'
                        : nextField === 'rich_parts_gte'
                        ? '2'
                        : nextField === 'message_format_is'
                        ? 'rich'
                        : '';
                    updateRule(idx, { field: nextField, value: defaultVal });
                  }}
                  options={RULE_FIELD_OPTIONS}
                />

                {needsInput &&
                  (rule.field === 'contains_keyword' || rule.field === 'not_contains_keyword' ? (
                    <AutoGrowVoiceTextarea
                      label={
                        rule.field === 'contains_keyword'
                          ? 'Ключевые слова или фразы (через запятую)'
                          : 'Стоп-слова (через запятую)'
                      }
                      value={rule.value || ''}
                      onChange={(val) => updateRule(idx, { value: val })}
                      minRows={2}
                      showClearButton
                      placeholder="Слова или фразы через запятую"
                    />
                  ) : (
                    <input
                      type="number"
                      value={rule.value || ''}
                      onChange={(e) => updateRule(idx, { value: e.target.value })}
                      placeholder="Введите число"
                      className="w-full bg-white/85 border border-pink-300 rounded-xl px-3 py-2 font-medium text-slate-900"
                    />
                  ))}

                {rule.field === 'day_of_week_in' && (
                  <GradientMultiSelect
                    label="Дни недели"
                    values={selectedDays}
                    onChange={(vals) =>
                      updateRule(idx, { value: vals.length > 0 ? vals.join(',') : '1' })
                    }
                    options={WEEKDAY_OPTIONS}
                    selectAllLabel="Вся неделя"
                  />
                )}

                {rule.field === 'message_format_is' && (
                  <GradientSelect
                    label="Если входящий формат (ветка «Да»)"
                    value={String(rule.value || 'rich') === 'v2' ? 'v2' : 'rich'}
                    onChange={(val) => updateRule(idx, { value: val })}
                    options={[
                      { value: 'rich', label: 'Rich-формат (ветка «Да» -> Rich, ветка «Нет» -> v2)' },
                      { value: 'v2', label: 'Telegram v2 (ветка «Да» -> v2, ветка «Нет» -> Rich)' }
                    ]}
                  />
                )}
              </div>
            );
          })}

          <ResponsiveActionBtn
            variant="outline"
            icon={<Plus size={15} />}
            label="Добавить правило"
            onClick={addRule}
          />
        </div>
      </div>
    );
  }

  /* ========================================================================= */
  /* 2. UNIFIED PUBLISH POST (DRAFTS + MULTI-CHANNEL + COMPACT DROPDOWN)       */
  /* ========================================================================= */
  if (isPublishNode) {
    const selectedDestinations = buildDestinationSelectionArray(destState);
    const allDestOptions = buildDestinationOptions(channels || [], destState.telegramChannels).map(
      (opt) => ({
        value: opt.value,
        label: opt.label,
        sublabel: opt.sublabel
      })
    );

    const rawTimingMode: ScenarioPublishTimingMode =
      selectedNode.type === 'save_draft'
        ? cfg.publishTimingMode || 'draft_only'
        : cfg.publishTimingMode || 'immediate';
    const timingMode: ScenarioPublishTimingMode =
      rawTimingMode === 'channel_queue' && !canUseChannelQueue
        ? 'immediate'
        : rawTimingMode;

    const scheduleTrigger = (currentScenario.nodes || []).find(
      (n) => n.type === 'trigger_schedule' && n.enabled !== false
    );
    const startTimeStr = scheduleTrigger?.config?.cronTime || '10:00';
    const [startH, startM] = String(startTimeStr)
      .split(':')
      .map((v) => parseInt(v, 10) || 0);
    const startTotalMins = startH * 60 + startM;

    const { delayDays, delayHours, delayMinutes: delayMins, totalHours } =
      decomposeDelayHoursAndMinutes(cfg);
    const publishTimeOfDay = cfg.publishTimeOfDay || '14:00';
    const [pubH, pubM] = String(publishTimeOfDay)
      .split(':')
      .map((v) => parseInt(v, 10) || 0);
    const pubTotalMins = pubH * 60 + pubM;
    const isSameDayBeforeStart =
      timingMode === 'same_day_time' && Boolean(scheduleTrigger) && pubTotalMins < startTotalMins;

    const computedDelayClock = (() => {
      const sumMins = startTotalMins + totalHours * 60 + delayMins;
      const total = sumMins % (24 * 60);
      const hh = String(Math.floor(total / 60)).padStart(2, '0');
      const mm = String(total % 60).padStart(2, '0');
      const extraDays = Math.floor(sumMins / (24 * 60));
      return `${hh}:${mm}${extraDays > 0 ? ` (+${extraDays} дн.)` : ''}`;
    })();

    const addCustomChannel = () => {
      const clean = customChannelInput.trim();
      if (!clean) return;
      const formatted = clean.startsWith('@') || clean.startsWith('-') ? clean : `@${clean}`;
      const nextTg = normalizeSelectedTelegramChannels(
        [...destState.telegramChannels, formatted],
        channels || []
      );
      const patch = applyDestinationSelectionsToConfig(
        [...selectedDestinations.filter((v) => !destState.telegramChannels.includes(v)), ...nextTg],
        cfg,
        channels || []
      );
      onUpdateConfig(patch, true);
      setCustomChannelInput('');
    };

    const timingOptions: Array<{
      value: ScenarioPublishTimingMode;
      label: string;
      sublabel: string;
    }> = [
      ...(canUseChannelQueue
        ? [
            {
              value: 'channel_queue' as const,
              label: 'В очередь канала (по расписанию слотов)',
              sublabel: 'Ставит пост в ближайшее свободное окно настроенной очереди канала'
            }
          ]
        : []),
      {
        value: 'immediate',
        label: 'Сразу после генерации',
        sublabel: 'Публикация сразу после завершения предыдущих блоков сценария'
      },
      {
        value: 'delay_after_start',
        label: 'Через задержку (дни, часы, минуты)',
        sublabel: 'Выход через указанное количество дней, часов и минут после старта'
      },
      {
        value: 'same_day_time',
        label: 'В точное время того же дня',
        sublabel: `Старт в ${startTimeStr}, выход в ${publishTimeOfDay} того же дня`
      },
      {
        value: 'offset_days_time',
        label: 'Через выбранное число дней в точное время',
        sublabel: 'Отложенная публикация на конкретную дату вперед в заданный час'
      }
    ];

    const timelineSummary = destState.isDraftOnly
      ? 'Только в черновики (без автоотправки)'
      : timingMode === 'channel_queue'
      ? 'В ближайший слот очереди канала'
      : timingMode === 'immediate'
      ? 'Сразу после генерации'
      : timingMode === 'delay_after_start'
      ? `Через ${formatDelayDurationSummary(delayDays, delayHours, delayMins)} (${computedDelayClock})`
      : timingMode === 'same_day_time'
      ? `Тот же день в ${publishTimeOfDay}`
      : `Через ${cfg.offsetDays || 1} дн. в ${publishTimeOfDay}`;

    return (
      <div className="space-y-4 pt-1 text-[14px]">
        <div className="flex items-start gap-2 text-slate-800">
          <FileEdit size={16} className="text-pink-600 shrink-0 mt-0.5" />
          <span>
            Сначала пост сохраняется в черновики редактора, а затем отправляется в выбранные направления.
          </span>
        </div>

        {/* 1. КУДА ПУБЛИКОВАТЬ */}
        <div className="space-y-2 p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300/90">
          <GradientMultiSelect
            label="1. Куда публиковать"
            values={selectedDestinations}
            onChange={(vals) => {
              const patch = applyDestinationSelectionsToConfig(vals, cfg, channels || []);
              onUpdateConfig(patch, true);
            }}
            options={allDestOptions}
            selectAllLabel="Выбрать все каналы"
            placeholder="Выберите каналы, ленту, черновик, RSS или личку"
          />

          <div className="flex items-center gap-2 min-w-0">
            <input
              type="text"
              value={customChannelInput}
              onChange={(e) => setCustomChannelInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomChannel();
                }
              }}
              placeholder="Добавить канал вручную (@канал или ID чата)"
              className="flex-1 min-w-0 bg-white/85 border border-pink-300 rounded-xl px-3.5 py-2 text-slate-900"
            />
            <ResponsiveActionBtn
              variant="outline"
              icon={<Plus size={16} />}
              label="Добавить"
              onClick={addCustomChannel}
            />
          </div>

          {!destState.hasAnyDestination && (
            <div className="text-[14px] text-rose-800 font-semibold">
              Выберите хотя бы одно направление: канал Telegram, ленту, черновик, RSS или личку админу.
            </div>
          )}
        </div>

        {/* 2. КОГДА ПУБЛИКОВАТЬ (скрыто, если выбран только черновик редактора) */}
        {destState.isDraftOnly ? (
          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300 text-slate-800 font-medium">
            Выбран только черновик редактора — выбор времени публикации не требуется, пост будет сохранён для ручной проверки.
          </div>
        ) : (
          <div className="space-y-3">
            <GradientSelect
              label="2. Когда публиковать"
              value={timingMode}
              onChange={(val) =>
                onUpdateConfig({ publishTimingMode: val as ScenarioPublishTimingMode }, true)
              }
              options={timingOptions}
            />

            {destState.telegramChannels.length > 0 && !canUseChannelQueue && (
              <div className="text-[14px] text-slate-700 leading-snug px-1">
                Для режима «В очередь канала» сначала задайте слоты выбранного канала в разделе «Кросспостинг → Очередь канала».
              </div>
            )}

            {timingMode === 'immediate' &&
              (currentScenario.nodes || []).some(
                (n) => n.type === 'logic_delay' && n.enabled !== false
              ) && (
                <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-gradient-to-r from-sky-100/70 via-pink-100/70 via-orange-100/70 via-pink-100/70 to-sky-100/70 border border-pink-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(cfg.applyUpstreamDelay)}
                    onChange={(e) => onUpdateConfig({ applyUpstreamDelay: e.target.checked }, true)}
                    className="w-4 h-4 rounded border-pink-300 text-pink-600 cursor-pointer shrink-0"
                  />
                  <span className="font-semibold text-slate-900">
                    Учитывать паузу из блока задержки выше
                  </span>
                </label>
              )}

            {timingMode === 'delay_after_start' && (
              <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300 space-y-2.5">
                <div className="font-bold text-slate-900">
                  Задержка отправки после старта: дни, часы и минуты
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">Дни (0–30)</label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={delayDays}
                      onChange={(e) => {
                        const nextDays = Math.min(30, Math.max(0, parseInt(e.target.value, 10) || 0));
                        const totalH = nextDays * 24 + delayHours;
                        onUpdateConfig(
                          { delayDays: nextDays, publishDelayDays: nextDays, delayHours, publishDelayHours: totalH },
                          true
                        );
                      }}
                      className="w-full bg-white/85 border border-pink-300 rounded-xl px-3 py-2 font-bold text-slate-900 text-[14px]"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">Часы (0–23)</label>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={delayHours}
                      onChange={(e) => {
                        const nextHours = Math.min(23, Math.max(0, parseInt(e.target.value, 10) || 0));
                        const totalH = delayDays * 24 + nextHours;
                        onUpdateConfig(
                          { delayDays, publishDelayDays: delayDays, delayHours: nextHours, publishDelayHours: totalH },
                          true
                        );
                      }}
                      className="w-full bg-white/85 border border-pink-300 rounded-xl px-3 py-2 font-bold text-slate-900 text-[14px]"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">Минуты (0–59)</label>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={delayMins}
                      onChange={(e) => {
                        const nextMins = Math.min(59, Math.max(0, parseInt(e.target.value, 10) || 0));
                        onUpdateConfig(
                          { delayMinutesAfterStart: nextMins, publishDelayMinutes: nextMins },
                          true
                        );
                      }}
                      className="w-full bg-white/85 border border-pink-300 rounded-xl px-3 py-2 font-bold text-slate-900 text-[14px]"
                    />
                  </div>
                </div>
                <div className="text-[14px] text-slate-800 font-medium">
                  Запланированная отправка: через{' '}
                  <span className="font-bold text-slate-900">
                    {formatDelayDurationSummary(delayDays, delayHours, delayMins)}
                  </span>{' '}
                  (ориентировочно в {computedDelayClock})
                </div>
              </div>
            )}

            {timingMode === 'same_day_time' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">
                      Время публикации (не раньше {startTimeStr})
                    </label>
                    <input
                      type="time"
                      value={publishTimeOfDay}
                      onChange={(e) => onUpdateConfig({ publishTimeOfDay: e.target.value }, true)}
                      className={`w-full bg-white/85 border rounded-xl px-3 py-2 font-bold text-slate-900 ${
                        isSameDayBeforeStart ? 'border-rose-400' : 'border-pink-300'
                      }`}
                    />
                  </div>
                  <GradientSelect
                    label="Если старт прошел позже часа выхода"
                    value={cfg.sameDayFallback || 'plus_15m'}
                    onChange={(val) => onUpdateConfig({ sameDayFallback: val }, true)}
                    options={[
                      { value: 'plus_15m', label: 'Отложить на +15 минут' },
                      { value: 'next_day', label: 'Перенести на следующий день' }
                    ]}
                  />
                </div>

                {isSameDayBeforeStart && (
                  <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-100/80 border border-rose-300 text-rose-900 font-semibold">
                    <AlertTriangle size={16} className="shrink-0 mt-0.5 text-rose-600" />
                    <span>
                      Время выхода ({publishTimeOfDay}) раньше старта триггера ({startTimeStr}) — сработает резервное правило.
                    </span>
                  </div>
                )}
              </div>
            )}

            {timingMode === 'offset_days_time' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    Через сколько дней (1–30)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={Math.max(1, Number(cfg.offsetDays || 1))}
                    onChange={(e) =>
                      onUpdateConfig(
                        { offsetDays: Math.min(30, Math.max(1, parseInt(e.target.value, 10) || 1)) },
                        true
                      )
                    }
                    className="w-full bg-white/85 border border-pink-300 rounded-xl px-3 py-2 font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-800 mb-1">Точное время выхода</label>
                  <input
                    type="time"
                    value={publishTimeOfDay}
                    onChange={(e) => onUpdateConfig({ publishTimeOfDay: e.target.value }, true)}
                    className="w-full bg-white/85 border border-pink-300 rounded-xl px-3 py-2 font-bold text-slate-900"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        <div className="pt-1 border-t border-pink-300/60">
          <UnboxedMetaLine
            items={[
              scheduleTrigger ? `Старт: ${startTimeStr}` : 'Ручной старт',
              `Направлений: ${selectedDestinations.length}`,
              timelineSummary
            ]}
          />
        </div>
      </div>
    );
  }

  return null;
};
