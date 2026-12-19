import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Edit3,
  Loader2,
  PauseCircle,
  Trash2,
  Workflow
} from 'lucide-react';
import { Channel } from '../../types';
import { ResponsiveActionBtn } from '../ui-kit/ResponsiveActionBtn';
import { getPostStylesForFormat, PostStyleItem } from '../post-editor/core/postStylesData';
import {
  deduplicateChannels,
  doesSelectionMatchChannel,
  formatChannelOptionLabel,
  formatChannelOptionSublabel,
  getChannelCanonicalValue
} from '../../utils/telegram/channelCanonicalizer';
import {
  canonicalizeSourceChannelKey,
  deduplicateMonitoredChannelItems,
  extractSourceChannelsFromConfig,
  normalizeSingleSourceChannelInput
} from '../../utils/telegram/sourceChannelsHelper';
import type { MonitoredChannelItem } from './ParserMonitorChannelsCard';
import { getEffectiveScenarioPauseStatus } from '../../shared/scenarios/pauseScheduleHelpers';
import { ScenarioPauseModal } from '../scenarios/schedule/ScenarioPauseModal';
import {
  CrosspostRuleFormCard,
  CrosspostRuleItem,
  CrosspostSourceMediaMode
} from './rules/CrosspostRuleFormCard';

interface TelegramParserCrosspostSectionProps {
  channels?: Channel[];
  currentUser?: any;
}

export const TelegramParserCrosspostSection: React.FC<TelegramParserCrosspostSectionProps> = ({
  channels = [],
  currentUser
}) => {
  const userId = String(currentUser?.id || '').trim();
  const [rules, setRules] = useState<CrosspostRuleItem[]>([]);
  const [monitoredChannels, setMonitoredChannels] = useState<MonitoredChannelItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [checkingAdmin, setCheckingAdmin] = useState<boolean>(false);
  const [savingRule, setSavingRule] = useState<boolean>(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [adminCheckResult, setAdminCheckResult] = useState<{
    isAdmin: boolean;
    chatTitle?: string;
    chatUsername?: string;
    error?: string;
  } | null>(null);

  const dedupedChannels = useMemo(() => deduplicateChannels(channels || []), [channels]);

  const defaultTarget = useMemo(() => {
    const first = dedupedChannels[0];
    return first ? getChannelCanonicalValue(first) : '';
  }, [dedupedChannels]);

  const [selectedSourceChannels, setSelectedSourceChannels] = useState<string[]>([]);
  const [customSourceChannel, setCustomSourceChannel] = useState<string>('');
  const [targetChannel, setTargetChannel] = useState<string>(defaultTarget);
  const [customTargetChannel, setCustomTargetChannel] = useState<string>('');
  const [deliveryMode, setDeliveryMode] = useState<'queue' | 'immediate' | 'draft_only'>('queue');
  const [messageFormat, setMessageFormat] = useState<'auto' | 'v2' | 'rich'>('auto');
  const [rewriteEnabled, setRewriteEnabled] = useState<boolean>(false);
  const [styleId, setStyleId] = useState<string>('none');
  const [useStyle, setUseStyle] = useState<boolean>(true);
  const [rewritePrompt, setRewritePrompt] = useState<string>(
    'Перепиши пост живым авторским языком для Telegram, сохранив суть, цифры и полезный вывод.'
  );
  const [includeSourceLink, setIncludeSourceLink] = useState<boolean>(false);
  const [saveToPosts, setSaveToPosts] = useState<boolean>(true);
  const [sourceMediaMode, setSourceMediaMode] = useState<CrosspostSourceMediaMode>('keep_original');
  const [autoCreateScenario, setAutoCreateScenario] = useState<boolean>(true);
  const [customStyles, setCustomStyles] = useState<PostStyleItem[]>([]);
  const [pauseModalRule, setPauseModalRule] = useState<CrosspostRuleItem | null>(null);
  const [updatingPauseRuleId, setUpdatingPauseRuleId] = useState<string | null>(null);

  useEffect(() => {
    if (!targetChannel && defaultTarget) {
      setTargetChannel(defaultTarget);
    }
  }, [defaultTarget, targetChannel]);

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    try {
      if (userId) {
        const [rulesRes, monRes, tplRes] = await Promise.all([
          fetch(`/api/parser/crosspost-rules?userId=${encodeURIComponent(userId)}`, {
            headers: { 'x-user-id': userId }
          }),
          fetch(`/api/parser/monitored-channels?userId=${encodeURIComponent(userId)}`, {
            headers: { 'x-user-id': userId }
          }),
          fetch(`/api/templates?userId=${encodeURIComponent(userId)}`).catch(() => null)
        ]);

        const rulesData = await rulesRes.json().catch(() => null);
        if (Array.isArray(rulesData?.rules)) setRules(rulesData.rules);

        const monData = await monRes.json().catch(() => null);
        if (Array.isArray(monData?.channels)) {
          setMonitoredChannels(deduplicateMonitoredChannelItems(monData.channels));
        }

        const tplData = tplRes ? await tplRes.json().catch(() => null) : null;
        if (Array.isArray(tplData?.templates)) {
          const loaded = tplData.templates
            .filter((t: any) => t.category === 'post_style' || t.category === 'post_style_rich')
            .map((t: any) => ({
              id: String(t.id),
              category: t.category,
              title: String(t.title || t.id),
              desc: String(t.description || ''),
              prompt: String(t.prompt || ''),
              isCustom: !t.isSystem
            }));
          setCustomStyles(loaded);
        }
      }
    } catch {
      // Ignore silent load errors
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  const effectiveSourceChannels = useMemo(
    () =>
      extractSourceChannelsFromConfig({
        sourceParserChannels: customSourceChannel.trim()
          ? [...selectedSourceChannels, customSourceChannel.trim()]
          : selectedSourceChannels
      }),
    [selectedSourceChannels, customSourceChannel]
  );

  const availableStyles = useMemo(() => {
    if (messageFormat === 'auto') {
      const merged = [...getPostStylesForFormat('v2'), ...getPostStylesForFormat('rich')];
      const seen = new Set<string>();
      const out: PostStyleItem[] = [];
      for (const s of merged) {
        if (!seen.has(s.id)) {
          seen.add(s.id);
          out.push(s);
        }
      }
      for (const cs of customStyles) {
        if (!seen.has(cs.id)) {
          seen.add(cs.id);
          out.push(cs);
        }
      }
      return out;
    }
    const sys = getPostStylesForFormat(messageFormat);
    const cat = messageFormat === 'rich' ? 'post_style_rich' : 'post_style';
    const userFiltered = customStyles.filter((s) => s.category === cat && !sys.some((x) => x.id === s.id));
    return [...sys, ...userFiltered];
  }, [customStyles, messageFormat]);

  const selectedStyleObj = useMemo(
    () => availableStyles.find((s) => s.id === styleId) || null,
    [availableStyles, styleId]
  );

  const hasSelectedStyle = Boolean(styleId && styleId !== 'none' && selectedStyleObj);
  const effectiveRewriteCost = rewriteEnabled
    ? hasSelectedStyle && useStyle
      ? 3
      : 2
    : messageFormat !== 'auto'
    ? 1
    : 0;

  const channelOptions = useMemo(() => {
    const list = dedupedChannels.map((c: any) => ({
      value: getChannelCanonicalValue(c),
      label: formatChannelOptionLabel(c),
      meta: formatChannelOptionSublabel(c)
    }));
    return [...list, { value: '__custom__', label: 'Указать другой канал вручную (@username)', meta: 'Вручную' }];
  }, [dedupedChannels]);

  const toggleSourceChannel = (val: string) => {
    const key = canonicalizeSourceChannelKey(val);
    setAdminCheckResult(null);
    setSelectedSourceChannels((prev) => {
      const exists = prev.some((item) => canonicalizeSourceChannelKey(item) === key);
      if (exists) {
        return prev.filter((item) => canonicalizeSourceChannelKey(item) !== key);
      }
      return extractSourceChannelsFromConfig({ sourceParserChannels: [...prev, val] });
    });
  };

  const resetForm = () => {
    setEditingRuleId(null);
    setSelectedSourceChannels([]);
    setCustomSourceChannel('');
    setTargetChannel(defaultTarget);
    setCustomTargetChannel('');
    setDeliveryMode('queue');
    setMessageFormat('auto');
    setRewriteEnabled(false);
    setStyleId('none');
    setUseStyle(true);
    setRewritePrompt('Перепиши пост живым авторским языком для Telegram, сохранив суть, цифры и полезный вывод.');
    setIncludeSourceLink(false);
    setSaveToPosts(true);
    setSourceMediaMode('keep_original');
    setAutoCreateScenario(true);
    setAdminCheckResult(null);
  };

  const handleStartEditRule = (rule: CrosspostRuleItem) => {
    setEditingRuleId(rule.id);
    setFeedback(null);
    setAdminCheckResult(null);

    const ruleSources = extractSourceChannelsFromConfig({
      sourceChannels: rule.sourceChannelLabels,
      sourceChannel: rule.sourceChannelLabel || rule.sourceChannelKey
    });
    setSelectedSourceChannels(ruleSources);
    setCustomSourceChannel('');

    const tgtVal = String(rule.targetChannelLabel || rule.targetChannelKey || '').trim();
    const matchedTarget = dedupedChannels.find((c) => doesSelectionMatchChannel(tgtVal, c));
    if (matchedTarget) {
      setTargetChannel(getChannelCanonicalValue(matchedTarget));
      setCustomTargetChannel('');
    } else if (tgtVal) {
      setTargetChannel('__custom__');
      setCustomTargetChannel(tgtVal);
    }

    setDeliveryMode(rule.deliveryMode || 'queue');
    setMessageFormat(
      rule.messageFormat === 'rich'
        ? 'rich'
        : rule.messageFormat === 'auto'
        ? 'auto'
        : 'v2'
    );
    setRewriteEnabled(Boolean(rule.rewriteEnabled));
    setStyleId(rule.styleId || 'none');
    setUseStyle(rule.useStyle !== false);
    setRewritePrompt(
      rule.rewritePrompt ||
        'Перепиши пост живым авторским языком для Telegram, сохранив суть, цифры и полезный вывод.'
    );
    setIncludeSourceLink(Boolean(rule.includeSourceLink));
    setSaveToPosts(rule.saveToPosts !== false);
    const derivedMediaMode: CrosspostSourceMediaMode =
      rule.sourceMediaMode === 'replace_with_generated' || rule.sourceMediaMode === 'remove_original'
        ? rule.sourceMediaMode
        : rule.useSourceImageReferences === false
        ? 'remove_original'
        : 'keep_original';
    setSourceMediaMode(derivedMediaMode);
    setAutoCreateScenario(Boolean(rule.linkedScenarioId) || true);
  };

  const handleAddCustomSourceChannel = async () => {
    if (!userId) {
      setFeedback({ type: 'error', text: 'Войдите в аккаунт, чтобы проверить и добавить канал-источник.' });
      return;
    }
    const normalized = normalizeSingleSourceChannelInput(customSourceChannel);
    if (!normalized) {
      setFeedback({ type: 'error', text: 'Укажите конкретный @username или ID канала-источника (маска «*» запрещена).' });
      return;
    }
    setCheckingAdmin(true);
    setAdminCheckResult(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/parser/check-channel-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ userId, channel: normalized })
      });
      const data = await res.json().catch(() => ({}));
      const resolved = String(data?.chatUsername || normalized).trim();
      setSelectedSourceChannels((prev) =>
        extractSourceChannelsFromConfig({ sourceParserChannels: [...prev, resolved] })
      );
      setCustomSourceChannel('');
      setAdminCheckResult({
        isAdmin: Boolean(res.ok && data.isAdmin),
        chatTitle: data.chatTitle || resolved,
        chatUsername: resolved,
        error: data.error
      });
      await loadInitialData();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Ошибка проверки прав бота в канале' });
    } finally {
      setCheckingAdmin(false);
    }
  };

  const handleSaveRule = async () => {
    if (!userId) {
      setFeedback({ type: 'error', text: 'Войдите в аккаунт для сохранения правила рерайта и кросспостинга.' });
      return;
    }
    const finalTarget = (targetChannel === '__custom__' ? customTargetChannel : targetChannel).trim();
    if (effectiveSourceChannels.length === 0 || !finalTarget) {
      setFeedback({
        type: 'error',
        text: 'Выберите хотя бы один канал-источник (где @iismmAI добавлен админом) и целевой канал публикации.'
      });
      return;
    }

    setSavingRule(true);
    setFeedback(null);
    try {
      const url = editingRuleId
        ? `/api/parser/crosspost-rules/${encodeURIComponent(editingRuleId)}`
        : '/api/parser/crosspost-rules';
      const res = await fetch(url, {
        method: editingRuleId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          sourceChannel: effectiveSourceChannels[0],
          sourceChannels: effectiveSourceChannels,
          targetChannel: finalTarget,
          deliveryMode,
          messageFormat,
          rewriteEnabled,
          useStyle: hasSelectedStyle ? useStyle : false,
          styleId: hasSelectedStyle ? styleId : '',
          styleTitle: selectedStyleObj?.title || '',
          rewritePrompt: rewritePrompt.trim(),
          includeSourceLink,
          saveToPosts,
          sourceMediaMode,
          useSourceImageReferences: sourceMediaMode !== 'remove_original',
          autoCreateScenario: autoCreateScenario || rewriteEnabled
        })
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Не удалось сохранить правило');
      }
      setFeedback({
        type: 'success',
        text: editingRuleId
          ? data.linkedScenario
            ? `Правило обновлено, и изменения синхронизированы со сценарием «${data.linkedScenario.name}».`
            : 'Правило рерайта обновлено.'
          : data.linkedScenario
          ? `Правило сохранено, и автоматически создан связанный сценарий «${data.linkedScenario.name}».`
          : 'Правило кросспостинга сохранено.'
      });
      resetForm();
      await loadInitialData();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Ошибка сохранения правила кросспостинга' });
    } finally {
      setSavingRule(false);
    }
  };

  const handleConfirmPauseRule = async (
    ruleId: string,
    payload: { pausedUntil: string | null; durationMinutes?: number; reason: string | null }
  ) => {
    if (!userId) return;
    setUpdatingPauseRuleId(ruleId);
    try {
      const res = await fetch(`/api/parser/crosspost-rules/${encodeURIComponent(ruleId)}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ userId, ...payload })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.rule) {
        throw new Error(data?.error || 'Не удалось поставить правило на паузу');
      }
      setRules((prev) => prev.map((r) => (r.id === ruleId ? data.rule : r)));
      setPauseModalRule(null);
      const status = getEffectiveScenarioPauseStatus(data.rule);
      setFeedback({
        type: 'info',
        text: status.isTimedPause
          ? `Правило и связанный сценарий поставлены на паузу до ${status.resumeAtLabelMsk}.`
          : 'Правило и связанный сценарий поставлены на ручную паузу.'
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Ошибка при постановке на паузу.' });
    } finally {
      setUpdatingPauseRuleId(null);
    }
  };

  const handleConfirmResumeRule = async (ruleId: string) => {
    if (!userId) return;
    setUpdatingPauseRuleId(ruleId);
    try {
      const res = await fetch(`/api/parser/crosspost-rules/${encodeURIComponent(ruleId)}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ userId })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.rule) {
        throw new Error(
          data?.error ||
            'Не удалось возобновить правило. Проверьте, добавлен ли @iismmAI администратором в канал-источник.'
        );
      }
      setRules((prev) => prev.map((r) => (r.id === ruleId ? data.rule : r)));
      setPauseModalRule(null);
      setFeedback({
        type: 'success',
        text: 'Правило кросспостинга и связанный сценарий возобновлены.'
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Ошибка при возобновлении правила.' });
    } finally {
      setUpdatingPauseRuleId(null);
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    if (!userId) return;
    try {
      const res = await fetch(
        `/api/parser/crosspost-rules/${encodeURIComponent(ruleId)}?userId=${encodeURIComponent(userId)}`,
        {
          method: 'DELETE',
          headers: { 'x-user-id': userId }
        }
      );
      if (res.ok) {
        setRules((prev) => prev.filter((r) => r.id !== ruleId));
        if (editingRuleId === ruleId) resetForm();
        setFeedback({ type: 'info', text: 'Правило кросспостинга и связанный автосценарий удалены.' });
      }
    } catch {
      // ignore
    }
  };

  const openLinkedScenario = (scenarioId: string) => {
    window.history.pushState(null, '', `/scenarios?scenarioId=${encodeURIComponent(scenarioId)}`);
    window.dispatchEvent(new Event('popstate'));
  };

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
      <div className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md rounded-[22.5px] p-4 sm:p-6 space-y-5 text-[14px]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pink-300/70 pb-3">
          <div className="space-y-1">
            <h4 className="text-[17px] sm:text-[18px] font-bold bg-gradient-to-r from-sky-700 via-pink-600 to-orange-600 bg-clip-text text-transparent flex items-center gap-2">
              <Workflow size={20} className="text-pink-600 shrink-0" />
              <span>Рерайт, кросспост и связанные автосценарии</span>
            </h4>
            <p className="text-[14px] text-slate-700">
              При включении рерайта автоматически создается связанный сценарий: редактирование правила обновляет сценарий, а редактирование сценария синхронизирует данные сюда. Исходный пост всегда сохраняется в Истории и Календаре, а в Rss-ленту отправляется итоговый рерайт после обработки.
            </p>
          </div>
          <span className="px-3 py-1 rounded-xl bg-white/85 border border-pink-300 text-[14px] font-semibold text-pink-700 shrink-0">
            {rewriteEnabled
              ? `С рерайтом: ${effectiveRewriteCost} Иирки за пост`
              : messageFormat !== 'auto'
              ? 'Переделка формата: 0–1 Иирка'
              : 'Прямой перенос: 0 Иирок'}
          </span>
        </div>

        {feedback && (
          <div className="p-3.5 rounded-2xl bg-white/85 border border-pink-300 flex items-start gap-2.5 text-[14px] font-semibold text-slate-900 break-words">
            <CheckCircle2
              size={18}
              className={`shrink-0 mt-0.5 ${feedback.type === 'error' ? 'text-rose-600' : 'text-pink-600'}`}
            />
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Rule Builder / Editor */}
        <CrosspostRuleFormCard
          editingRuleId={editingRuleId}
          selectedSourceChannels={selectedSourceChannels}
          customSourceChannel={customSourceChannel}
          monitoredChannels={monitoredChannels}
          checkingAdmin={checkingAdmin}
          adminCheckResult={adminCheckResult}
          targetChannel={targetChannel}
          customTargetChannel={customTargetChannel}
          channelOptions={channelOptions}
          deliveryMode={deliveryMode}
          messageFormat={messageFormat}
          rewriteEnabled={rewriteEnabled}
          autoCreateScenario={autoCreateScenario}
          saveToPosts={saveToPosts}
          includeSourceLink={includeSourceLink}
          sourceMediaMode={sourceMediaMode}
          styleId={styleId}
          useStyle={useStyle}
          hasSelectedStyle={hasSelectedStyle}
          availableStyles={availableStyles}
          rewritePrompt={rewritePrompt}
          savingRule={savingRule}
          onResetForm={resetForm}
          onToggleSourceChannel={toggleSourceChannel}
          onCustomSourceChannelChange={(val) => {
            setCustomSourceChannel(val);
            setAdminCheckResult(null);
          }}
          onAddCustomSourceChannel={handleAddCustomSourceChannel}
          onTargetChannelChange={setTargetChannel}
          onCustomTargetChannelChange={setCustomTargetChannel}
          onDeliveryModeChange={setDeliveryMode}
          onMessageFormatChange={(nextFmt) => {
            setMessageFormat(nextFmt);
            setStyleId('none');
          }}
          onRewriteEnabledChange={setRewriteEnabled}
          onAutoCreateScenarioChange={setAutoCreateScenario}
          onSaveToPostsChange={setSaveToPosts}
          onIncludeSourceLinkChange={setIncludeSourceLink}
          onSourceMediaModeChange={setSourceMediaMode}
          onStyleIdChange={setStyleId}
          onUseStyleChange={setUseStyle}
          onRewritePromptChange={setRewritePrompt}
          onSaveRule={handleSaveRule}
        />

        {/* Existing Rules List */}
        <div className="space-y-3">
          <h5 className="text-[16px] font-bold text-slate-900">
            Активные связки рерайта и кросспостинга ({rules.length})
          </h5>

          {loading ? (
            <div className="p-4 rounded-2xl bg-white/75 border border-pink-200 flex items-center gap-2 text-slate-700">
              <Loader2 size={16} className="animate-spin text-pink-600" />
              <span>Загрузка правил кросспостинга...</span>
            </div>
          ) : rules.length === 0 ? (
            <div className="p-4 rounded-2xl bg-white/75 border border-pink-200 text-slate-700">
              У вас пока нет правил рерайта или кросспостинга. Создайте первую связку выше — при включении рерайта система автоматически создаст связанный сценарий.
            </div>
          ) : (
            <div className="space-y-2.5">
              {rules.map((rule) => {
                const pauseStatus = getEffectiveScenarioPauseStatus(rule);
                return (
                  <div
                    key={rule.id}
                    className="p-3.5 rounded-2xl bg-white/85 border border-pink-300 flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 break-words">
                          {rule.sourceChannelLabels && rule.sourceChannelLabels.length > 0
                            ? rule.sourceChannelLabels.join(', ')
                            : rule.sourceChannelLabel}{' '}
                          → {rule.targetChannelLabel}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-xl bg-gradient-to-r from-sky-100 via-pink-100 to-orange-100 border border-pink-200 text-[14px] font-semibold text-pink-700">
                          {rule.deliveryMode === 'immediate'
                            ? 'Сразу в канал'
                            : rule.deliveryMode === 'draft_only'
                            ? 'Только черновик'
                            : 'В очередь канала'}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-xl bg-white border border-pink-200 text-[14px] font-semibold text-slate-800">
                          {rule.messageFormat === 'auto'
                            ? 'Авто (стиль поста)'
                            : rule.messageFormat === 'rich'
                            ? 'Принудительно Rich'
                            : 'Принудительно v2'}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-xl bg-white border border-pink-200 text-[14px] font-semibold text-slate-800">
                          {rule.rewriteEnabled
                            ? rule.useStyle && rule.styleId
                              ? 'Рерайт + стиль (3 Иирки)'
                              : 'Рерайт (2 Иирки)'
                            : rule.messageFormat !== 'auto'
                            ? 'Переделка формата (0–1 Иирка)'
                            : 'Прямой парсинг (0 Иирок)'}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-xl bg-white border border-pink-200 text-[14px] font-semibold text-slate-800">
                          {rule.sourceMediaMode === 'remove_original' || rule.useSourceImageReferences === false
                            ? 'Медиа источника: Удалять'
                            : rule.sourceMediaMode === 'replace_with_generated'
                            ? 'Медиа источника: Заменить генерацией (в реф.)'
                            : 'Медиа источника: Оставлять + реф.'}
                        </span>
                      </div>

                      {pauseStatus.isPaused && (
                        <div className="p-2 rounded-xl bg-gradient-to-r from-sky-50 via-pink-50 to-orange-50 border border-pink-200 text-[14px] text-slate-900 break-words">
                          <span className="font-bold text-pink-700">
                            {pauseStatus.isTimedPause
                              ? `На паузе до ${pauseStatus.resumeAtLabelMsk}`
                              : 'Правило на ручной паузе'}
                          </span>
                          {pauseStatus.reason && (
                            <span className="block text-slate-700">{pauseStatus.reason}</span>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-3 text-[14px] text-slate-600">
                        <span>Запусков: {rule.runsCount || 0}</span>
                        <span>
                          {rule.rewriteEnabled || rule.linkedScenarioId
                            ? 'В Rss идет версия после рерайта'
                            : 'В Rss идет спарсенный пост'}
                        </span>
                        {rule.linkedScenarioId && (
                          <button
                            type="button"
                            onClick={() => openLinkedScenario(rule.linkedScenarioId)}
                            className="font-bold text-pink-700 hover:text-sky-700 underline cursor-pointer"
                          >
                            Открыть связанный сценарий
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <ResponsiveActionBtn
                        variant="outline"
                        alwaysShowLabel
                        icon={<Edit3 size={15} />}
                        label="Редактировать"
                        onClick={() => handleStartEditRule(rule)}
                      />
                      <ResponsiveActionBtn
                        variant={!pauseStatus.isPaused ? 'vivid' : 'outline'}
                        alwaysShowLabel
                        icon={
                          pauseStatus.isTimedPause ? (
                            <Clock size={15} />
                          ) : pauseStatus.isPaused ? (
                            <PauseCircle size={15} />
                          ) : undefined
                        }
                        label={
                          pauseStatus.isPaused
                            ? pauseStatus.isTimedPause
                              ? 'Пауза (таймер)'
                              : 'На паузе'
                            : 'Активен'
                        }
                        onClick={() => setPauseModalRule(rule)}
                      />
                      <ResponsiveActionBtn
                        variant="danger"
                        showLabelFrom="never"
                        icon={<Trash2 size={15} />}
                        label="Удалить правило"
                        onClick={() => handleDeleteRule(rule.id)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <ScenarioPauseModal
        target={
          pauseModalRule
            ? {
                id: pauseModalRule.id,
                name: `${
                  pauseModalRule.sourceChannelLabels?.join(', ') || pauseModalRule.sourceChannelLabel
                } → ${pauseModalRule.targetChannelLabel}`,
                enabled: pauseModalRule.enabled,
                pausedUntil: pauseModalRule.pausedUntil,
                pauseReason: pauseModalRule.pauseReason
              }
            : null
        }
        isSubmitting={Boolean(pauseModalRule && updatingPauseRuleId === pauseModalRule.id)}
        onClose={() => setPauseModalRule(null)}
        onConfirmPause={handleConfirmPauseRule}
        onConfirmResume={handleConfirmResumeRule}
      />
    </div>
  );
};
