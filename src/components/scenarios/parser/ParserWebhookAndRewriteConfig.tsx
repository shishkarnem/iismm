import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bot, CheckCircle2, ExternalLink, HelpCircle, Loader2, Plus, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { Channel, Scenario, WorkflowNode } from '../../../types';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import { AutoGrowVoiceTextarea } from '../../ui-kit/AutoGrowVoiceTextarea';
import { ResponsiveActionBtn } from '../../ui-kit/ResponsiveActionBtn';
import { ALL_SYSTEM_POST_STYLES, getPostStylesForFormat, PostStyleItem } from '../../post-editor/core/postStylesData';
import { getScenarioActiveFormat } from '../scenarioDefinitions';
import {
  buildSourceParserChannelsPatch,
  canonicalizeSourceChannelKey,
  deduplicateMonitoredChannelItems,
  extractSourceChannelsFromConfig,
  normalizeSingleSourceChannelInput
} from '../../../utils/telegram/sourceChannelsHelper';

interface ParserWebhookAndRewriteConfigProps {
  selectedNode: WorkflowNode;
  currentScenario: Scenario;
  channels: Channel[];
  activeUserId: string;
  onUpdateConfig: (patch: Record<string, any>, immediateSave?: boolean) => void;
}

interface MonitoredChannelOption {
  id?: string;
  channelKey: string;
  chatUsername: string;
  chatTitle: string;
  isAdmin: boolean;
}

const ADMIN_DEEP_LINK = 'https://t.me/iismmAI?startchannel&admin=post_messages+edit_messages+delete_messages';

export const ParserWebhookAndRewriteConfig: React.FC<ParserWebhookAndRewriteConfigProps> = ({
  selectedNode,
  currentScenario,
  activeUserId,
  onUpdateConfig
}) => {
  const cfg = selectedNode.config || {};
  const scenarioFormat = getScenarioActiveFormat(currentScenario);
  const [checkingAdmin, setCheckingAdmin] = useState(false);
  const [adminCheckNote, setAdminCheckNote] = useState<string | null>(null);
  const [customStyles, setCustomStyles] = useState<PostStyleItem[]>([]);
  const [monitoredChannels, setMonitoredChannels] = useState<MonitoredChannelOption[]>([]);
  const [newSourceInput, setNewSourceInput] = useState('');

  const loadMonitoredChannels = useCallback(() => {
    if (selectedNode.type !== 'trigger_telegram_webhook' || !activeUserId) return;
    fetch(`/api/parser/monitored-channels?userId=${encodeURIComponent(activeUserId)}`, {
      headers: { 'x-user-id': activeUserId }
    })
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data?.channels)) {
          setMonitoredChannels(deduplicateMonitoredChannelItems(data.channels));
        }
      })
      .catch(() => null);
  }, [activeUserId, selectedNode.type]);

  useEffect(() => {
    loadMonitoredChannels();
  }, [loadMonitoredChannels]);

  useEffect(() => {
    if (selectedNode.type !== 'ai_rewrite' || !activeUserId) return;
    fetch(`/api/templates?userId=${encodeURIComponent(activeUserId)}`)
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data?.templates)) {
          setCustomStyles(
            data.templates
              .filter((t: any) => t.category === 'post_style' || t.category === 'post_style_rich')
              .map((t: any) => ({
                id: String(t.id),
                category: t.category,
                title: String(t.title || t.id),
                desc: String(t.description || ''),
                prompt: String(t.prompt || ''),
                isCustom: !t.isSystem
              }))
          );
        }
      })
      .catch(() => null);
  }, [activeUserId, selectedNode.type]);

  const detectedSiblingStyle = useMemo(() => {
    for (const n of currentScenario.nodes || []) {
      if (n.id === selectedNode.id || n.enabled === false) continue;
      const c = n.config || {};
      const sid = c.postStyleId || c.styleId || c.rewriteStyleId;
      const stitle = c.postStyle || c.styleTitle;
      if ((sid && sid !== 'none') || (stitle && stitle !== 'Не выбрано') || c.styleDesc || c.stylePromptOverride) {
        return {
          styleId: String(sid || ''),
          styleTitle: String(stitle || sid || 'Стиль сценария')
        };
      }
    }
    return null;
  }, [currentScenario.nodes, selectedNode.id]);

  if (selectedNode.type === 'trigger_telegram_webhook') {
    const selectedSources = extractSourceChannelsFromConfig(cfg);
    const applySources = (nextList: string[]) => {
      onUpdateConfig(buildSourceParserChannelsPatch(nextList), true);
    };

    const isSelectedKey = (candidate: string): boolean => {
      const key = canonicalizeSourceChannelKey(candidate);
      return selectedSources.some((s) => canonicalizeSourceChannelKey(s) === key);
    };

    const toggleMonitoredChannel = (ch: MonitoredChannelOption) => {
      const displayVal = String(ch.chatUsername || ch.channelKey || '').trim();
      if (!displayVal) return;
      const targetKey = canonicalizeSourceChannelKey(displayVal);
      const exists = selectedSources.some((s) => canonicalizeSourceChannelKey(s) === targetKey);
      const next = exists
        ? selectedSources.filter((s) => canonicalizeSourceChannelKey(s) !== targetKey)
        : [...selectedSources, displayVal];
      applySources(next);
      setAdminCheckNote(null);
    };

    const removeSourceChannel = (chToRemove: string) => {
      const targetKey = canonicalizeSourceChannelKey(chToRemove);
      applySources(selectedSources.filter((s) => canonicalizeSourceChannelKey(s) !== targetKey));
      setAdminCheckNote(null);
    };

    const handleAddAndCheckSource = async () => {
      const normalized = normalizeSingleSourceChannelInput(newSourceInput);
      if (!normalized) {
        setAdminCheckNote('Укажите корректный @username или числовой ID канала (например, @sav_ai или -100...).');
        return;
      }
      setCheckingAdmin(true);
      setAdminCheckNote(null);
      try {
        const res = await fetch('/api/parser/check-channel-admin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': activeUserId },
          body: JSON.stringify({ userId: activeUserId, channel: normalized })
        });
        const data = await res.json().catch(() => ({}));
        const resolvedName = String(data?.chatUsername || normalized).trim();
        applySources([...selectedSources, resolvedName]);
        setNewSourceInput('');
        loadMonitoredChannels();
        if (res.ok && data?.isAdmin) {
          setAdminCheckNote(
            `Канал «${data.chatTitle || resolvedName}» добавлен. Бот @iismmAI подтверждён администратором.`
          );
        } else {
          setAdminCheckNote(
            `Канал «${resolvedName}» добавлен в список, но бот @iismmAI пока не найден среди администраторов (${data?.error || 'добавьте бота админом по кнопке выше'}).`
          );
        }
      } catch (err: any) {
        applySources([...selectedSources, normalized]);
        setNewSourceInput('');
        setAdminCheckNote(err?.message || 'Канал добавлен, проверьте права бота @iismmAI.');
      } finally {
        setCheckingAdmin(false);
      }
    };

    const handleCheckAllAdmin = async () => {
      const listToCheck = newSourceInput.trim()
        ? Array.from(new Set([...selectedSources, normalizeSingleSourceChannelInput(newSourceInput)].filter(Boolean)))
        : selectedSources;
      if (listToCheck.length === 0) {
        setAdminCheckNote('Выберите хотя бы один канал из списка или добавьте новый канал-источник.');
        return;
      }
      setCheckingAdmin(true);
      setAdminCheckNote(null);
      try {
        const okTitles: string[] = [];
        const failedNotes: string[] = [];
        for (const ch of listToCheck) {
          const res = await fetch('/api/parser/check-channel-admin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-user-id': activeUserId },
            body: JSON.stringify({ userId: activeUserId, channel: ch })
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.isAdmin) {
            okTitles.push(String(data.chatTitle || ch));
          } else {
            failedNotes.push(`${ch}: ${data?.error || 'нет прав администратора'}`);
          }
        }
        loadMonitoredChannels();
        if (failedNotes.length === 0) {
          setAdminCheckNote(
            `Бот @iismmAI подтверждён администратором в каналах: ${okTitles.join(', ')}.`
          );
        } else {
          setAdminCheckNote(
            `${okTitles.length > 0 ? `Подтверждены: ${okTitles.join(', ')}. ` : ''}Требуют прав: ${failedNotes.join('; ')}.`
          );
        }
      } catch (err: any) {
        setAdminCheckNote(err?.message || 'Ошибка проверки каналов');
      } finally {
        setCheckingAdmin(false);
      }
    };

    return (
      <div className="space-y-4 pt-1 text-[14px]">
        <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 space-y-2.5">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Bot size={18} className="text-pink-600 shrink-0" />
            <span>Триггер парсера Telegram в реальном времени (@iismmAI • 0 Иирок)</span>
          </div>
          <p className="text-slate-800 leading-relaxed">
            Как только в любом из выбранных каналов-источников появляется новый пост или медиа-альбом, вебхук @iismmAI мгновенно запускает этот сценарий. На старте система автоматически отсекает собственные посты от @IIrkiBot и повторные дубли.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={ADMIN_DEEP_LINK}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white font-bold shadow-2xs hover:brightness-105"
            >
              <Plus size={15} />
              <span>Добавить @iismmAI админом в канал</span>
              <ExternalLink size={14} />
            </a>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block font-bold text-slate-800">
              Каналы-источники для парсинга ({selectedSources.length})
            </label>
            {selectedSources.length > 0 && (
              <ResponsiveActionBtn
                variant="outline"
                alwaysShowLabel
                icon={checkingAdmin ? <Loader2 size={15} className="animate-spin" /> : <HelpCircle size={15} />}
                label="Проверить права"
                onClick={handleCheckAllAdmin}
                disabled={checkingAdmin}
              />
            )}
          </div>

          {selectedSources.length === 0 && (
            <div className="p-3 rounded-xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 border border-pink-400 text-slate-900 font-semibold leading-snug">
              Выберите один или несколько каналов ниже либо добавьте новый @username / -100..., чтобы сценарий получал посты по вебхуку.
            </div>
          )}

          {selectedSources.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {selectedSources.map((src) => {
                const matched = monitoredChannels.find(
                  (mc) => canonicalizeSourceChannelKey(mc.chatUsername || mc.channelKey) === canonicalizeSourceChannelKey(src)
                );
                return (
                  <div
                    key={src}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white font-semibold max-w-full"
                  >
                    <span className="truncate">
                      {matched?.chatTitle && matched.chatTitle !== src ? `${matched.chatTitle} (${src})` : src}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeSourceChannel(src)}
                      className="p-0.5 rounded-lg bg-white/25 hover:bg-white/40 cursor-pointer shrink-0"
                      aria-label={`Удалить ${src}`}
                    >
                      <X size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {monitoredChannels.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-semibold text-slate-700">Отслеживаемые каналы с ботом @iismmAI:</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {monitoredChannels.map((mc) => {
                  const displayVal = String(mc.chatUsername || mc.channelKey || '').trim();
                  const checked = isSelectedKey(displayVal);
                  return (
                    <label
                      key={mc.id || mc.channelKey}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer min-w-0 transition ${
                        checked
                          ? 'bg-gradient-to-r from-sky-100/90 via-pink-100/90 to-orange-100/90 border-pink-500'
                          : 'bg-white/85 border-pink-300 hover:border-pink-400'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMonitoredChannel(mc)}
                        className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-bold text-slate-900 break-words">
                          {mc.chatTitle || displayVal}
                        </span>
                        <span className="block text-slate-700 break-words">
                          {displayVal} · {mc.isAdmin ? 'Админ подтверждён' : 'Нужны права админа'}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newSourceInput}
              onChange={(e) => setNewSourceInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleAddAndCheckSource();
                }
              }}
              placeholder="Добавить канал: @source_channel или -100..."
              className="flex-1 min-w-0 bg-white/90 border border-pink-300 rounded-xl px-3.5 py-2.5 text-slate-900"
            />
            <ResponsiveActionBtn
              variant="vivid"
              alwaysShowLabel
              icon={checkingAdmin ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
              label="Добавить и проверить"
              onClick={handleAddAndCheckSource}
              disabled={checkingAdmin}
            />
          </div>

          {adminCheckNote && (
            <div className="p-3 rounded-xl bg-white/85 border border-pink-300 text-slate-900 font-semibold flex items-start gap-2 break-words">
              <CheckCircle2 size={16} className="text-pink-600 shrink-0 mt-0.5" />
              <span>{adminCheckNote}</span>
            </div>
          )}
        </div>

        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 to-sky-50/85 border border-pink-300 space-y-2.5">
          {(() => {
            const hasDownstreamAi = Boolean(
              currentScenario.nodes?.some(
                (n) => n.enabled !== false && (n.type === 'ai_rewrite' || n.type === 'ai_generate_text')
              )
            );
            const fmtMode = cfg.outputFormatMode === 'v2' || cfg.outputFormatMode === 'rich' ? cfg.outputFormatMode : 'auto';
            return (
              <>
                <GradientSelect
                  label="Формат поста на выходе триггера"
                  value={fmtMode}
                  onChange={(val) =>
                    onUpdateConfig(
                      { outputFormatMode: val === 'rich' ? 'rich' : val === 'v2' ? 'v2' : 'auto' },
                      true
                    )
                  }
                  options={[
                    {
                      value: 'auto',
                      label: 'Авто (сохранять стиль входящего поста · 0 Иирок)',
                      meta: 'По умолчанию'
                    },
                    {
                      value: 'v2',
                      label: hasDownstreamAi
                        ? 'Принудительно v2 (Telegram Html · задаст стиль рерайта)'
                        : 'Принудительно v2 (Telegram Html · 1 Иирка при переделке из Rich)',
                      meta: hasDownstreamAi ? 'Для рерайта' : '1 Иирка'
                    },
                    {
                      value: 'rich',
                      label: hasDownstreamAi
                        ? 'Принудительно Rich (Markdown-статья · задаст стиль рерайта)'
                        : 'Принудительно Rich (Markdown-статья · 1 Иирка при переделке из v2)',
                      meta: hasDownstreamAi ? 'Для рерайта' : '1 Иирка'
                    }
                  ]}
                />
                <p className="text-[14px] text-slate-700 leading-snug">
                  {hasDownstreamAi
                    ? 'В цепочке есть нейро-рерайт или генератор текста — он сразу выпустит пост в выбранном формате без доплаты за переделку.'
                    : 'Если в цепочке нет блока рерайта и выбран принудительный режим (v2 или Rich), при несовпадении со стилем входящего поста нейросеть аккуратно переделает его в нужный формат за 1 Иирку.'}
                </p>
              </>
            );
          })()}
        </div>

        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 to-sky-50/85 border border-pink-300 space-y-2">
          <GradientSelect
            label="Что делать с оригинальными медиа из Telegram"
            value={
              cfg.sourceMediaMode === 'replace_with_generated' || cfg.sourceMediaMode === 'remove_original'
                ? cfg.sourceMediaMode
                : 'keep_original'
            }
            onChange={(val) =>
              onUpdateConfig(
                {
                  sourceMediaMode:
                    val === 'replace_with_generated'
                      ? 'replace_with_generated'
                      : val === 'remove_original'
                      ? 'remove_original'
                      : 'keep_original'
                },
                true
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
                meta: 'Своя обложка'
              },
              {
                value: 'remove_original',
                label: 'Убирать оригинальные медиа полностью',
                meta: 'Без медиа'
              }
            ]}
          />
          <p className="text-[14px] text-slate-700 leading-snug">
            В режиме замены оригинальные фото передаются как референс в блоки генерации картинок (если они включены), но не прикрепляются к итоговому посту.
          </p>
        </div>

        <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-white/80 border border-pink-300 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.saveParsedToPosts !== false}
            onChange={(e) => onUpdateConfig({ saveParsedToPosts: e.target.checked }, true)}
            className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
          />
          <span className="font-semibold text-slate-900 leading-snug">
            Сохранять исходный спарсенный пост в общие посты и черновики перед дальнейшей обработкой
          </span>
        </label>

        <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-300 space-y-3">
          <div className="font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck size={16} className="text-sky-600 shrink-0" />
            <span>Фильтры входящих постов (необязательно)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-800 mb-1">Минимальная длина текста (симв.)</label>
              <input
                type="number"
                min={0}
                max={4000}
                value={Number(cfg.filterMinLength || 0)}
                onChange={(e) =>
                  onUpdateConfig({ filterMinLength: Math.max(0, parseInt(e.target.value, 10) || 0) }, true)
                }
                className="w-full bg-white border border-pink-300 rounded-xl px-3 py-2 text-slate-900 font-bold"
              />
            </div>

            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-gradient-to-r from-sky-50 via-pink-50 to-orange-50 border border-pink-200 cursor-pointer self-end">
              <input
                type="checkbox"
                checked={Boolean(cfg.filterMediaOnly)}
                onChange={(e) => onUpdateConfig({ filterMediaOnly: e.target.checked }, true)}
                className="w-4 h-4 rounded border-pink-300 text-pink-600 shrink-0"
              />
              <span className="font-semibold text-slate-900">Только посты с фото/видео</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-800 mb-1">Обязательные ключевые слова (через запятую)</label>
              <input
                type="text"
                value={cfg.filterKeywords || ''}
                onChange={(e) => onUpdateConfig({ filterKeywords: e.target.value }, false)}
                onBlur={() => onUpdateConfig({ filterKeywords: cfg.filterKeywords || '' }, true)}
                placeholder="обзор, кейс, тренд"
                className="w-full bg-white border border-pink-300 rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-800 mb-1">Стоп-слова (через запятую)</label>
              <input
                type="text"
                value={cfg.filterStopWords || ''}
                onChange={(e) => onUpdateConfig({ filterStopWords: e.target.value }, false)}
                onBlur={() => onUpdateConfig({ filterStopWords: cfg.filterStopWords || '' }, true)}
                placeholder="реклама, розыгрыш, erid"
                className="w-full bg-white border border-pink-300 rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (selectedNode.type === 'ai_rewrite') {
    const rwFmt: 'auto' | 'v2' | 'rich' =
      cfg.messageFormat === 'rich'
        ? 'rich'
        : cfg.messageFormat === 'v2'
        ? 'v2'
        : cfg.messageFormat === 'auto'
        ? 'auto'
        : scenarioFormat;
    const isRssChain = Boolean(currentScenario.nodes?.some((n) => n.type === 'trigger_rss_feed'));
    const sysStyles =
      rwFmt === 'auto'
        ? [...getPostStylesForFormat('v2'), ...getPostStylesForFormat('rich')].filter(
            (st, idx, arr) => arr.findIndex((x) => x.id === st.id) === idx
          )
        : getPostStylesForFormat(rwFmt);
    const mergedStyles =
      rwFmt === 'auto'
        ? [
            ...sysStyles,
            ...customStyles.filter((cs) => !sysStyles.some((s) => s.id === cs.id))
          ]
        : [
            ...sysStyles,
            ...customStyles.filter(
              (cs) =>
                cs.category === (rwFmt === 'rich' ? 'post_style_rich' : 'post_style') &&
                !sysStyles.some((s) => s.id === cs.id)
            )
          ];
    const selectedOwnStyleId = String(cfg.rewriteStyleId || cfg.postStyleId || '').trim();
    const effectiveStyleExists = Boolean(
      (selectedOwnStyleId && selectedOwnStyleId !== 'none') || detectedSiblingStyle
    );
    const useStyleActive = effectiveStyleExists && cfg.useScenarioStyle !== false;
    const costLabel = useStyleActive ? '3 Иирки (промпт 2 + стиль 1)' : '2 Иирки (по промпту)';

    return (
      <div className="space-y-4 pt-1 text-[14px]">
        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-900 flex items-center gap-2">
              <RefreshCw size={16} className="text-pink-600 shrink-0" />
              <span>Нейро-рерайт текста из парсера или предыдущего шага</span>
            </span>
            <span className="px-2.5 py-0.5 rounded-xl bg-white/90 border border-pink-300 font-bold text-pink-700">
              {costLabel}
            </span>
          </div>
          <p className="text-slate-700 leading-snug">
            По промпту рерайт стоит 2 Иирки. Если в блоке или сценарии настроен стиль — по умолчанию он включается (+1 Иирка, итого 3 Иирки), но его всегда можно отключить переключателем ниже.
          </p>
        </div>

        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 to-sky-50/85 border border-pink-300">
          <GradientSelect
            label="Формат результата рерайта"
            value={rwFmt}
            onChange={(val) => {
              const nextFmt = val === 'rich' ? 'rich' : val === 'v2' ? 'v2' : 'auto';
              const nextAllowed =
                nextFmt === 'auto'
                  ? [...getPostStylesForFormat('v2'), ...getPostStylesForFormat('rich'), ...customStyles]
                  : [...getPostStylesForFormat(nextFmt), ...customStyles.filter((c) => c.category === (nextFmt === 'rich' ? 'post_style_rich' : 'post_style'))];
              const keepStyle =
                selectedOwnStyleId === 'none' || nextAllowed.some((s) => s.id === selectedOwnStyleId);
              onUpdateConfig(
                {
                  messageFormat: nextFmt,
                  ...(keepStyle
                    ? {}
                    : {
                        rewriteStyleId: 'none',
                        rewriteStyleTitle: 'Не выбрано',
                        useScenarioStyle: Boolean(detectedSiblingStyle)
                      })
                },
                true
              );
            }}
            options={[
              {
                value: 'auto',
                label: isRssChain
                  ? 'Авто (для Rss по умолчанию v2 · иначе стиль источника)'
                  : 'Авто (сохранять текущий стиль входящего поста)',
                meta: 'Умный режим'
              },
              {
                value: 'v2',
                label: 'Принудительно v2 (Telegram Html · 1024 / 4096 симв.)',
                meta: 'Короткий / с медиа'
              },
              {
                value: 'rich',
                label: 'Принудительно Rich (Markdown-статья · до 32 000 симв.)',
                meta: 'Лонгрид'
              }
            ]}
          />
        </div>

        <AutoGrowVoiceTextarea
          label="Промпт и инструкции рерайта"
          value={cfg.rewriteInstructions || ''}
          onChange={(val) => onUpdateConfig({ rewriteInstructions: val }, false)}
          onBlur={() => onUpdateConfig({ rewriteInstructions: cfg.rewriteInstructions || '' }, true)}
          minRows={3}
          showClearButton
          placeholder="Сделай свежий авторский пересказ текста для Telegram, сохранив факты и живой тон"
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
          <GradientSelect
            label={`Стиль оформления (${rwFmt === 'auto' ? 'v2 и Rich' : rwFmt === 'rich' ? 'Rich' : 'v2'})`}
            value={selectedOwnStyleId || 'none'}
            searchable
            onChange={(val) => {
              if (val === 'none') {
                onUpdateConfig(
                  {
                    rewriteStyleId: 'none',
                    rewriteStyleTitle: 'Не выбрано',
                    useScenarioStyle: Boolean(detectedSiblingStyle)
                  },
                  true
                );
                return;
              }
              const found =
                mergedStyles.find((s) => s.id === val) ||
                ALL_SYSTEM_POST_STYLES.find((s) => s.id === val);
              onUpdateConfig(
                {
                  rewriteStyleId: val,
                  rewriteStyleTitle: found?.title || val,
                  useScenarioStyle: true
                },
                true
              );
            }}
            options={[
              {
                value: 'none',
                label: detectedSiblingStyle
                  ? `Не задан здесь (в сценарии найден: ${detectedSiblingStyle.styleTitle})`
                  : 'Не выбран (только по промпту — 2 Иирки)'
              },
              ...mergedStyles.map((st) => ({
                value: st.id,
                label: st.title,
                hint: st.desc
              }))
            ]}
          />

          {effectiveStyleExists ? (
            <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-white/85 border border-pink-300 cursor-pointer">
              <input
                type="checkbox"
                checked={useStyleActive}
                onChange={(e) => onUpdateConfig({ useScenarioStyle: e.target.checked }, true)}
                className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
              />
              <span className="font-semibold text-slate-900 leading-snug">
                Учитывать стиль при рерайте (+1 Иирка, итого 3 Иирки)
              </span>
            </label>
          ) : (
            <div className="p-3.5 rounded-2xl bg-white/80 border border-pink-200 text-slate-700 font-medium">
              Стиль не задан ни в этом блоке, ни в соседних шагах сценария — рерайт выполнится за <b>2 Иирки</b>.
            </div>
          )}
        </div>
      </div>
    );
  }

  return null;
};
