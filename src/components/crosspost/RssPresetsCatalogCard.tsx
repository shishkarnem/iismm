import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  Loader2,
  PauseCircle,
  Plus,
  Rss,
  Sparkles
} from 'lucide-react';
import { Channel, Scenario, WorkflowNode } from '../../types';
import {
  RSS_PRESET_FEEDS,
  RssPresetFeedItem,
  RssSourceMediaMode,
  buildRssStarterWorkflow,
  normalizeRssTriggerConfig
} from '../../shared/rssFeedPresets';
import { getEffectiveScenarioPauseStatus } from '../../shared/scenarios/pauseScheduleHelpers';
import {
  ScenarioStoredFormat,
  getScenarioStoredFormat,
  syncScenarioNodesFormatMode
} from '../../utils/formatting/scenarioFormatMode';
import { GradientSelect } from '../ui-kit/GradientDropdown';
import { ResponsiveActionBtn } from '../ui-kit/ResponsiveActionBtn';
import { MarkdownRenderer } from '../MarkdownRenderer';
import {
  RssPostPreviewModal,
  RssPreviewModalItem
} from '../scenarios/rss/RssPostPreviewModal';
import { ScenarioPauseModal } from '../scenarios/schedule/ScenarioPauseModal';
import { isScenarioImageNodeType } from '../scenarios/ScenarioImageNodeConfig';
import { buildBasicNodeSubtitle } from '../scenarios/scenarioDefinitions';
import {
  formatChannelOptionLabel,
  getChannelCanonicalValue
} from '../../utils/telegram/channelCanonicalizer';

interface RssPresetsCatalogCardProps {
  channels: Channel[];
  currentUser?: any;
}

export const RssPresetsCatalogCard: React.FC<RssPresetsCatalogCardProps> = ({
  channels,
  currentUser
}) => {
  const activeUserId = String(currentUser?.id || currentUser?.telegramId || '16926299042');
  const firstChannel = channels[0] ? getChannelCanonicalValue(channels[0]) : '@restreamsav';

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [targetChannel, setTargetChannel] = useState<string>(firstChannel);
  const [newScenarioFormat, setNewScenarioFormat] = useState<'recommended' | ScenarioStoredFormat>('recommended');
  const [newMaxAgeDays, setNewMaxAgeDays] = useState<number>(7);
  const [newAiSelectBest, setNewAiSelectBest] = useState<boolean>(false);
  const [newAiTopic, setNewAiTopic] = useState<string>('');
  const [newSourceMediaMode, setNewSourceMediaMode] = useState<RssSourceMediaMode>('keep_original');
  const [useSourceImageReferences, setUseSourceImageReferences] = useState<boolean>(true);
  const [rssScenarios, setRssScenarios] = useState<Scenario[]>([]);
  const [loadingScenarios, setLoadingScenarios] = useState<boolean>(true);
  const [updatingScenarioId, setUpdatingScenarioId] = useState<string | null>(null);
  const [pauseModalScenario, setPauseModalScenario] = useState<Scenario | null>(null);
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<{
    feedId: string;
    totalFetched: number;
    sampleItems: RssPreviewModalItem[];
  } | null>(null);
  const [modalItem, setModalItem] = useState<RssPreviewModalItem | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error';
    text: string;
    createdScenarioId?: string;
  } | null>(null);

  const loadRssScenarios = useCallback(async () => {
    setLoadingScenarios(true);
    try {
      const res = await fetch(`/api/scenarios?userId=${encodeURIComponent(activeUserId)}`, {
        headers: { 'x-user-id': activeUserId }
      });
      const list = await res.json().catch(() => []);
      if (Array.isArray(list)) {
        const filtered = list.filter((s: Scenario) =>
          (s.nodes || []).some((n) => n?.type === 'trigger_rss_feed')
        );
        setRssScenarios(filtered);
      }
    } catch {
      // silent
    } finally {
      setLoadingScenarios(false);
    }
  }, [activeUserId]);

  useEffect(() => {
    void loadRssScenarios();
  }, [loadRssScenarios]);

  useEffect(() => {
    if (!targetChannel && firstChannel) setTargetChannel(firstChannel);
  }, [firstChannel, targetChannel]);

  const categories = useMemo(() => {
    const uniq = Array.from(new Set(RSS_PRESET_FEEDS.map((f) => f.category)));
    return [
      { value: 'all', label: `Все категории (${RSS_PRESET_FEEDS.length})` },
      ...uniq.map((c) => ({ value: c, label: c }))
    ];
  }, []);

  const visibleFeeds = useMemo(() => {
    if (selectedCategory === 'all') return RSS_PRESET_FEEDS;
    return RSS_PRESET_FEEDS.filter((f) => f.category === selectedCategory);
  }, [selectedCategory]);

  const channelOptions = useMemo(() => {
    if (channels.length === 0) {
      return [{ value: '@restreamsav', label: '@restreamsav' }];
    }
    return channels.map((c) => ({
      value: getChannelCanonicalValue(c),
      label: formatChannelOptionLabel(c)
    }));
  }, [channels]);

  const openScenarioInConstructor = (scenarioId: string) => {
    window.history.pushState(null, '', `/scenarios?scenarioId=${encodeURIComponent(scenarioId)}`);
    window.dispatchEvent(new Event('popstate'));
  };

  const handleLiveUpdateScenario = async (
    scen: Scenario,
    patch: {
      targetChannel?: string;
      formatMode?: ScenarioStoredFormat;
      useSourceImageReferences?: boolean;
      rssMaxAgeDays?: number;
      rssAiSelectBest?: boolean;
      rssAiAllowOffTopic?: boolean;
      rssAiTopic?: string;
      rssSourceMediaMode?: RssSourceMediaMode;
    }
  ) => {
    setUpdatingScenarioId(scen.id);
    setStatusBanner(null);
    try {
      const nextTargetChannels = patch.targetChannel
        ? [patch.targetChannel]
        : scen.targetChannels || [];
      let nextNodes: WorkflowNode[] = Array.isArray(scen.nodes) ? [...scen.nodes] : [];

      if (patch.formatMode) {
        nextNodes = syncScenarioNodesFormatMode(nextNodes, patch.formatMode);
      }

      if (patch.targetChannel) {
        nextNodes = nextNodes.map((n) =>
          n.type === 'publish_post' || n.type === 'publish_telegram'
            ? {
                ...n,
                config: {
                  ...(n.config || {}),
                  channelId: patch.targetChannel,
                  channels: [patch.targetChannel]
                }
              }
            : n
        );
      }

      if (patch.useSourceImageReferences !== undefined) {
        nextNodes = nextNodes.map((n) =>
          isScenarioImageNodeType(n.type) || n.config?.functionMode
            ? {
                ...n,
                config: {
                  ...(n.config || {}),
                  useSourceImageReferences: patch.useSourceImageReferences
                }
              }
            : n
        );
      }

      if (
        patch.rssMaxAgeDays !== undefined ||
        patch.rssAiSelectBest !== undefined ||
        patch.rssAiAllowOffTopic !== undefined ||
        patch.rssAiTopic !== undefined ||
        patch.rssSourceMediaMode !== undefined
      ) {
        nextNodes = nextNodes.map((n) => {
          if (n.type !== 'trigger_rss_feed') return n;
          const prevCfg = n.config || {};
          const nextDays =
            patch.rssMaxAgeDays !== undefined
              ? Math.max(1, Math.min(7, patch.rssMaxAgeDays))
              : undefined;
          const nextAiBest =
            patch.rssAiSelectBest !== undefined
              ? patch.rssAiSelectBest
              : Boolean(prevCfg.rssAiSelectBest);
          return {
            ...n,
            cost: nextAiBest ? 2 : 0,
            config: {
              ...prevCfg,
              ...(nextDays !== undefined
                ? { rssMaxAgeDays: nextDays, rssMaxAgeHours: nextDays * 24 }
                : {}),
              ...(patch.rssAiSelectBest !== undefined
                ? { rssAiSelectBest: patch.rssAiSelectBest }
                : {}),
              ...(patch.rssAiAllowOffTopic !== undefined
                ? { rssAiAllowOffTopic: patch.rssAiAllowOffTopic }
                : {}),
              ...(patch.rssAiTopic !== undefined ? { rssAiTopic: patch.rssAiTopic } : {}),
              ...(patch.rssSourceMediaMode !== undefined
                ? {
                    rssSourceMediaMode: patch.rssSourceMediaMode,
                    rssFields: {
                      ...(prevCfg.rssFields || {}),
                      media: patch.rssSourceMediaMode !== 'remove_original'
                    }
                  }
                : {})
            }
          };
        });
      }

      const nextScenarioBase: Scenario = {
        ...scen,
        targetChannels: nextTargetChannels,
        messageFormat: patch.formatMode || scen.messageFormat,
        nodes: nextNodes
      };

      const refreshedNodes = nextNodes.map((n) => ({
        ...n,
        subtitle: buildBasicNodeSubtitle(n, nextScenarioBase) || n.subtitle
      }));

      const res = await fetch(`/api/scenarios/${encodeURIComponent(scen.id)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': activeUserId
        },
        body: JSON.stringify({
          ...nextScenarioBase,
          nodes: refreshedNodes
        })
      });
      const updated = await res.json().catch(() => null);
      if (!res.ok || !updated?.id) {
        throw new Error(updated?.error || 'Не удалось сохранить изменения Rss-сценария');
      }
      setRssScenarios((prev) => prev.map((s) => (s.id === scen.id ? updated : s)));
      setStatusBanner({
        type: 'success',
        text: `Настройки сценария «${updated.name}» синхронизированы и сохранены.`
      });
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Ошибка синхронизации настроек Rss-сценария'
      });
    } finally {
      setUpdatingScenarioId(null);
    }
  };

  const handleConfirmPauseScenario = async (
    scenarioId: string,
    payload: { pausedUntil: string | null; durationMinutes?: number; reason: string | null }
  ) => {
    setUpdatingScenarioId(scenarioId);
    try {
      const res = await fetch(`/api/scenarios/${encodeURIComponent(scenarioId)}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': activeUserId },
        body: JSON.stringify({ userId: activeUserId, ...payload })
      });
      const updated = await res.json().catch(() => null);
      if (!res.ok || !updated?.id) {
        throw new Error(updated?.error || 'Не удалось поставить Rss-сценарий на паузу');
      }
      setRssScenarios((prev) => prev.map((s) => (s.id === scenarioId ? updated : s)));
      setPauseModalScenario(null);
      const status = getEffectiveScenarioPauseStatus(updated);
      setStatusBanner({
        type: 'success',
        text: status.isTimedPause
          ? `Rss-сценарий «${updated.name}» поставлен на паузу до ${status.resumeAtLabelMsk}.`
          : `Rss-сценарий «${updated.name}» поставлен на ручную паузу.`
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Ошибка постановки на паузу' });
    } finally {
      setUpdatingScenarioId(null);
    }
  };

  const handleConfirmResumeScenario = async (scenarioId: string) => {
    setUpdatingScenarioId(scenarioId);
    try {
      const res = await fetch(`/api/scenarios/${encodeURIComponent(scenarioId)}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': activeUserId },
        body: JSON.stringify({ userId: activeUserId })
      });
      const updated = await res.json().catch(() => null);
      if (!res.ok || !updated?.id) {
        throw new Error(updated?.error || 'Не удалось возобновить Rss-сценарий');
      }
      setRssScenarios((prev) => prev.map((s) => (s.id === scenarioId ? updated : s)));
      setPauseModalScenario(null);
      setStatusBanner({
        type: 'success',
        text: `Rss-сценарий «${updated.name}» возобновлён и снова проверяет обновления.`
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Ошибка возобновления сценария' });
    } finally {
      setUpdatingScenarioId(null);
    }
  };

  const handlePreviewPreset = async (feed: RssPresetFeedItem) => {
    setPreviewingId(feed.id);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/rss-trigger/preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': activeUserId
        },
        body: JSON.stringify({
          rssUrls: [feed.url],
          rssItemsCount: 1,
          rssMaxAgeHours: 0
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Не удалось загрузить ленту');
      const sampleItems: RssPreviewModalItem[] = Array.isArray(data?.sampleItems)
        ? data.sampleItems
        : data?.previewPost
        ? [
            {
              title: data.previewPost.title || feed.title,
              link: data.previewPost.sourceUrl,
              feedTitle: data.previewPost.rssFeedTitle || feed.title,
              imageUrl: data.previewPost.imageUrl,
              mediaUrls: data.previewPost.imageUrls,
              fullText: data.previewPost.parsedText || data.previewPost.text || '',
              formattedText: data.previewPost.text || '',
              detectedFormat: data.previewPost.detectedFormat === 'rich' ? 'rich' : 'v2'
            }
          ]
        : [];
      setPreviewResult({
        feedId: feed.id,
        totalFetched: Number(data?.totalFetched || 0),
        sampleItems
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Ошибка проверки фида' });
    } finally {
      setPreviewingId(null);
    }
  };

  const handleCreateScenarioFromPreset = async (feed: RssPresetFeedItem) => {
    setCreatingId(feed.id);
    setStatusBanner(null);
    try {
      const destChannel = targetChannel || firstChannel;
      const fmt: ScenarioStoredFormat =
        newScenarioFormat === 'recommended' ? feed.recommendedFormat : newScenarioFormat;
      const built = buildRssStarterWorkflow({
        templateId: `rss_preset_${feed.id}`,
        format: fmt,
        cfg: {
          rssUrls: [feed.url],
          rssTriggerMode: 'on_update',
          rssItemsCount: 1,
          rssDigestCombine: false,
          rssMaxAgeDays: newMaxAgeDays,
          rssMaxAgeHours: newMaxAgeDays * 24,
          rssAiSelectBest: newAiSelectBest,
          rssAiTopic: newAiTopic.trim() || feed.category,
          rssSourceMediaMode: newSourceMediaMode,
          rssOutputFormat: fmt,
          useSourceImageReferences,
          maxChars: fmt === 'rich' ? 5500 : 950
        },
        targetChannels: destChannel ? [destChannel] : [],
        primaryCh: destChannel,
        stylePromptText:
          'Перепиши свежий материал из Rss живым авторским языком для Telegram, сохранив факты и главную пользу.',
        styleLabel: 'Не выбрано',
        matchedStyle: null
      });

      const scenarioPayload = {
        id: `scen_rss_${feed.id}_${Date.now()}`,
        userId: activeUserId,
        name: `Rss: ${feed.title} (${destChannel})`,
        description: feed.description,
        category: feed.category,
        topicCategory: feed.category,
        enabled: true,
        schedule: built.schedule,
        targetChannels: destChannel ? [destChannel] : [],
        messageFormat: fmt,
        steps: [],
        nodes: built.nodes,
        edges: built.edges,
        workflowLayout: 'canvas',
        createdAt: new Date().toISOString()
      };

      const res = await fetch('/api/scenarios', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': activeUserId
        },
        body: JSON.stringify(scenarioPayload)
      });
      const saved = await res.json();
      if (!res.ok) {
        throw new Error(saved?.error || 'Не удалось создать сценарий');
      }
      setStatusBanner({
        type: 'success',
        text: `Сценарий «${saved.name}» создан и включён! Автопроверка каждые 5 минут (0 Иирок за триггер).`,
        createdScenarioId: saved.id
      });
      await loadRssScenarios();
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Не удалось создать сценарий из Rss'
      });
    } finally {
      setCreatingId(null);
    }
  };

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
      <div className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md rounded-[22.5px] p-4 sm:p-6 space-y-5 text-[14px]">
        <div className="flex flex-col gap-2 border-b border-pink-300/70 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
              <Rss size={20} />
            </span>
            <div>
              <h4 className="text-[17px] font-bold text-slate-900">
                Каталог 10 готовых Rss-источников и синхронизация Rss-сценариев
              </h4>
              <p className="text-[14px] text-slate-700 leading-snug">
                Управляйте действующими Rss-сценариями в реальном времени (канал, формат, референсы фото и пауза по таймеру) или создайте новый автосценарий в один клик.
              </p>
            </div>
          </div>
        </div>

        {/* Synced Existing RSS Scenarios */}
        {(loadingScenarios || rssScenarios.length > 0) && (
          <div className="p-4 rounded-2xl bg-white/80 border border-pink-300 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-[16px] font-bold text-slate-900">
                Ваши Rss-сценарии (синхронизация в реальном времени: {rssScenarios.length})
              </h5>
              {loadingScenarios && (
                <span className="inline-flex items-center gap-1.5 text-[14px] text-pink-700 font-semibold">
                  <Loader2 size={15} className="animate-spin" />
                  <span>Загрузка...</span>
                </span>
              )}
            </div>

            {!loadingScenarios && (
              <div className="space-y-3">
                {rssScenarios.map((scen) => {
                  const pauseInfo = getEffectiveScenarioPauseStatus(scen);
                  const storedFmt = getScenarioStoredFormat(scen);
                  const trigNode = (scen.nodes || []).find((n) => n.type === 'trigger_rss_feed');
                  const rssNorm = normalizeRssTriggerConfig(trigNode?.config);
                  const urlsCount = rssNorm.urls.length;
                  const imageNodes = (scen.nodes || []).filter(
                    (n) => isScenarioImageNodeType(n.type) || Boolean(n.config?.functionMode)
                  );
                  const hasImageNodes = imageNodes.length > 0;
                  const refsEnabled =
                    hasImageNodes && imageNodes.every((n) => n.config?.useSourceImageReferences !== false);
                  const curTarget =
                    scen.targetChannels?.[0] ||
                    (scen.nodes || []).find((n) => n.type === 'publish_post' || n.type === 'publish_telegram')
                      ?.config?.channelId ||
                    firstChannel;
                  const isBusy = updatingScenarioId === scen.id;

                  return (
                    <div
                      key={scen.id}
                      className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-300 space-y-3 min-w-0"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 break-words">{scen.name}</div>
                          <div className="text-[14px] text-slate-700 break-words">
                            Источников Rss: {urlsCount} · {scen.schedule || 'Автопроверка каждые 5 мин.'}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <ResponsiveActionBtn
                            variant={!pauseInfo.isPaused ? 'vivid' : 'outline'}
                            alwaysShowLabel
                            disabled={isBusy}
                            icon={
                              isBusy ? (
                                <Loader2 size={14} className="animate-spin" />
                              ) : pauseInfo.isTimedPause ? (
                                <Clock size={14} />
                              ) : pauseInfo.isPaused ? (
                                <PauseCircle size={14} />
                              ) : undefined
                            }
                            label={
                              pauseInfo.isPaused
                                ? pauseInfo.isTimedPause
                                  ? 'Пауза (таймер)'
                                  : 'На паузе'
                                : 'Активен'
                            }
                            onClick={() => setPauseModalScenario(scen)}
                          />
                          <ResponsiveActionBtn
                            variant="outline"
                            alwaysShowLabel
                            icon={<ExternalLink size={14} />}
                            label="В конструктор"
                            onClick={() => openScenarioInConstructor(scen.id)}
                          />
                        </div>
                      </div>

                      {pauseInfo.isPaused && (
                        <div className="p-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 break-words">
                          <span className="font-bold text-pink-700">
                            {pauseInfo.isTimedPause
                              ? `На паузе до ${pauseInfo.resumeAtLabelMsk}`
                              : 'Сценарий на ручной паузе'}
                          </span>
                          {pauseInfo.reason && (
                            <span className="block text-slate-700">{pauseInfo.reason}</span>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <GradientSelect
                          label="Канал публикации"
                          value={curTarget}
                          onChange={(val) => void handleLiveUpdateScenario(scen, { targetChannel: val })}
                          options={
                            channelOptions.some((o) => o.value === curTarget)
                              ? channelOptions
                              : [{ value: curTarget, label: curTarget }, ...channelOptions]
                          }
                        />
                        <GradientSelect
                          label="Формат текста"
                          value={storedFmt}
                          onChange={(val) =>
                            void handleLiveUpdateScenario(scen, {
                              formatMode: val as ScenarioStoredFormat
                            })
                          }
                          options={[
                            { value: 'auto', label: 'Авто (по умолчанию v2)' },
                            { value: 'v2', label: 'Принудительно v2' },
                            { value: 'rich', label: 'Принудительно Rich' }
                          ]}
                        />
                        <GradientSelect
                          label="Период в днях (макс. 7)"
                          value={String(rssNorm.maxAgeDays)}
                          onChange={(val) =>
                            void handleLiveUpdateScenario(scen, {
                              rssMaxAgeDays: Math.max(1, Math.min(7, Number(val) || 7))
                            })
                          }
                          options={[1, 2, 3, 5, 7].map((d) => ({
                            value: String(d),
                            label: `За последние ${d} ${d === 1 ? 'день' : d < 5 ? 'дня' : 'дней'}`
                          }))}
                        />
                        <GradientSelect
                          label="Оригинальные медиа из Rss"
                          value={rssNorm.sourceMediaMode}
                          onChange={(val) =>
                            void handleLiveUpdateScenario(scen, {
                              rssSourceMediaMode: val as RssSourceMediaMode
                            })
                          }
                          options={[
                            { value: 'keep_original', label: 'Оставлять оригинальные медиа' },
                            { value: 'replace_with_generated', label: 'Заменять генерацией (референс)' },
                            { value: 'remove_original', label: 'Убирать оригинальные медиа' }
                          ]}
                        />
                      </div>

                      <div className="p-2.5 rounded-xl bg-white/85 border border-pink-200 space-y-2">
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={isBusy}
                            checked={Boolean(rssNorm.aiSelectBest)}
                            onChange={(e) =>
                              void handleLiveUpdateScenario(scen, {
                                rssAiSelectBest: e.target.checked
                              })
                            }
                            className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
                          />
                          <span className="text-[14px] font-semibold text-slate-900 leading-snug">
                            Нейро-отбор лучшего поста по истории канала и теме (2 Иирки за отбор)
                          </span>
                        </label>
                        {rssNorm.aiSelectBest && (
                          <div className="space-y-2">
                            <input
                              type="text"
                              defaultValue={rssNorm.aiSelectChannelTopic || ''}
                              onBlur={(e) => {
                                const nextVal = e.target.value.trim();
                                if (nextVal !== (rssNorm.aiSelectChannelTopic || '')) {
                                  void handleLiveUpdateScenario(scen, { rssAiTopic: nextVal });
                                }
                              }}
                              placeholder="Тематика отбора (например: смешные жизненные анекдоты без повторов)"
                              className="w-full bg-white border border-pink-300 rounded-xl px-3 py-1.5 text-[14px] text-slate-900"
                            />
                            <label className="flex items-start gap-2.5 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={isBusy}
                                checked={Boolean(rssNorm.aiAllowOffTopic)}
                                onChange={(e) =>
                                  void handleLiveUpdateScenario(scen, {
                                    rssAiAllowOffTopic: e.target.checked
                                  })
                                }
                                className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
                              />
                              <span className="text-[14px] font-semibold text-slate-900 leading-snug">
                                Брать любые записи (даже не по теме) для адаптации нейросетью
                              </span>
                            </label>
                          </div>
                        )}
                      </div>

                      {hasImageNodes ? (
                        <label className="flex items-start gap-3 p-2.5 rounded-xl bg-white/85 border border-pink-200 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={isBusy}
                            checked={refsEnabled}
                            onChange={(e) =>
                              void handleLiveUpdateScenario(scen, {
                                useSourceImageReferences: e.target.checked
                              })
                            }
                            className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
                          />
                          <span className="text-[14px] font-semibold text-slate-900 leading-snug">
                            Подгружать оригинальные фото из Rss как референсы в блоки генерации картинок
                          </span>
                        </label>
                      ) : (
                        <div className="text-[14px] text-slate-600">
                          В этом сценарии нет блоков генерации картинок — при добавлении в конструкторе фото из Rss автоматически подхватятся как референсы.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <GradientSelect
            label="Фильтр по рубрике"
            value={selectedCategory}
            onChange={setSelectedCategory}
            options={categories}
          />
          <GradientSelect
            label="Целевой канал для нового сценария"
            value={targetChannel}
            onChange={setTargetChannel}
            options={channelOptions}
          />
          <GradientSelect
            label="Формат нового Rss-сценария"
            value={newScenarioFormat}
            onChange={(val) =>
              setNewScenarioFormat(
                val === 'auto' || val === 'v2' || val === 'rich' ? val : 'recommended'
              )
            }
            options={[
              { value: 'recommended', label: 'Рекомендуемый для источника' },
              { value: 'auto', label: 'Авто (по умолчанию v2)' },
              { value: 'v2', label: 'Всегда v2' },
              { value: 'rich', label: 'Всегда Rich' }
            ]}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <GradientSelect
            label="Период свежести нового сценария (макс. 7 дней)"
            value={String(newMaxAgeDays)}
            onChange={(val) => setNewMaxAgeDays(Math.max(1, Math.min(7, Number(val) || 7)))}
            options={[1, 2, 3, 5, 7].map((d) => ({
              value: String(d),
              label: `За последние ${d} ${d === 1 ? 'день' : d < 5 ? 'дня' : 'дней'}`
            }))}
          />
          <GradientSelect
            label="Оригинальные медиа из Rss (для нового)"
            value={newSourceMediaMode}
            onChange={(val) => setNewSourceMediaMode(val as RssSourceMediaMode)}
            options={[
              { value: 'keep_original', label: 'Оставлять оригинальные медиа' },
              { value: 'replace_with_generated', label: 'Заменять генерацией (референс)' },
              { value: 'remove_original', label: 'Убирать оригинальные медиа' }
            ]}
          />
        </div>

        <div className="p-3 rounded-2xl bg-white/85 border border-pink-300 space-y-2">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={newAiSelectBest}
              onChange={(e) => setNewAiSelectBest(e.target.checked)}
              className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
            />
            <span className="text-[14px] text-slate-900 font-semibold leading-snug">
              Включить нейро-отбор лучшего материала из истории (2 Иирки за отбор)
            </span>
          </label>
          {newAiSelectBest && (
            <input
              type="text"
              value={newAiTopic}
              onChange={(e) => setNewAiTopic(e.target.value)}
              placeholder="Тематика для нейро-отбора (если пусто — возьмёт из категории источника)"
              className="w-full bg-white border border-pink-300 rounded-xl px-3 py-2 text-[14px] text-slate-900"
            />
          )}
        </div>

        <label className="flex items-start gap-3 p-3 rounded-2xl bg-white/85 border border-pink-300 cursor-pointer">
          <input
            type="checkbox"
            checked={useSourceImageReferences}
            onChange={(e) => setUseSourceImageReferences(e.target.checked)}
            className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
          />
          <span className="text-[14px] text-slate-900 font-semibold leading-snug">
            Передавать оригинальные картинки из Rss как референсы при генерации новых иллюстраций
          </span>
        </label>

        {statusBanner && (
          <div
            className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-semibold ${
              statusBanner.type === 'success'
                ? 'bg-white/90 border-sky-300 text-slate-900'
                : 'bg-rose-100/85 border-rose-300 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 size={17} className="text-pink-600 shrink-0" />
              <span>{statusBanner.text}</span>
            </div>
            {statusBanner.createdScenarioId && (
              <a
                href={`/scenarios?scenarioId=${encodeURIComponent(statusBanner.createdScenarioId)}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-bold shrink-0"
              >
                <span>Открыть сценарий</span>
                <ExternalLink size={14} />
              </a>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {visibleFeeds.map((feed) => {
            const isPreviewOpen = previewResult?.feedId === feed.id;
            const isBusyCreate = creatingId === feed.id;
            const isBusyPreview = previewingId === feed.id;
            return (
              <div
                key={feed.id}
                className="p-4 rounded-2xl bg-white/85 border border-pink-300/90 flex flex-col justify-between gap-3 shadow-2xs"
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold text-pink-700">
                      {feed.category} · {feed.recommendedFormat === 'rich' ? 'Формат Rich' : 'Формат v2'}
                    </span>
                  </div>
                  <h5 className="text-[15px] font-bold text-slate-900 break-words">{feed.title}</h5>
                  <p className="text-[14px] text-slate-700 leading-snug">{feed.description}</p>
                  <div className="font-mono text-[14px] text-slate-600 break-all bg-gradient-to-r from-sky-50 via-pink-50 to-orange-50 px-2.5 py-1.5 rounded-xl border border-pink-200">
                    {feed.url}
                  </div>

                  {isPreviewOpen && previewResult && (
                    <div className="p-3 rounded-xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-sky-300 space-y-2.5">
                      <div className="font-bold text-slate-900 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          <Sparkles size={14} className="text-pink-600 shrink-0" />
                          <span>В ленте {previewResult.totalFetched} зап.</span>
                        </span>
                        {previewResult.sampleItems[0] && (
                          <button
                            type="button"
                            onClick={() => setModalItem(previewResult.sampleItems[0])}
                            className="px-2.5 py-1 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-bold text-[14px] cursor-pointer"
                          >
                            Открыть весь пост
                          </button>
                        )}
                      </div>
                      {previewResult.sampleItems[0] && (
                        <div
                          onClick={() => setModalItem(previewResult.sampleItems[0])}
                          className="p-2.5 rounded-xl bg-white/95 border border-pink-200 max-h-60 overflow-y-auto cursor-pointer hover:border-pink-400 transition-colors"
                        >
                          <MarkdownRenderer
                            content={
                              previewResult.sampleItems[0].formattedText ||
                              previewResult.sampleItems[0].fullText
                            }
                            format={previewResult.sampleItems[0].detectedFormat === 'rich' ? 'rich' : 'v2'}
                            attachmentType={
                              (previewResult.sampleItems[0].mediaUrls?.length || 0) > 1
                                ? 'album'
                                : previewResult.sampleItems[0].imageUrl
                                ? 'photo'
                                : undefined
                            }
                            attachmentUrl={previewResult.sampleItems[0].imageUrl}
                            attachmentUrls={previewResult.sampleItems[0].mediaUrls}
                          />
                        </div>
                      )}
                      {previewResult.sampleItems.length > 1 && (
                        <div className="space-y-1.5">
                          <div className="text-[14px] font-semibold text-slate-800">
                            Другие свежие записи (нажмите для чтения):
                          </div>
                          {previewResult.sampleItems.slice(1, 4).map((it, sIdx) => (
                            <button
                              key={sIdx}
                              type="button"
                              onClick={() => setModalItem(it)}
                              className="w-full text-left px-3 py-2 rounded-xl bg-white/90 hover:bg-white border border-pink-200 text-[14px] font-semibold text-slate-900 break-words cursor-pointer"
                            >
                              {it.title}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-pink-200/70">
                  <ResponsiveActionBtn
                    variant="outline"
                    alwaysShowLabel
                    icon={
                      isBusyPreview ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Eye size={14} />
                      )
                    }
                    label="Проверить"
                    disabled={isBusyPreview}
                    onClick={() => handlePreviewPreset(feed)}
                  />
                  <ResponsiveActionBtn
                    variant="vivid"
                    alwaysShowLabel
                    icon={
                      isBusyCreate ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Plus size={14} />
                      )
                    }
                    label="Создать сценарий из Rss"
                    disabled={isBusyCreate}
                    onClick={() => handleCreateScenarioFromPreset(feed)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <RssPostPreviewModal item={modalItem} onClose={() => setModalItem(null)} />
      <ScenarioPauseModal
        target={
          pauseModalScenario
            ? {
                id: pauseModalScenario.id,
                name: pauseModalScenario.name,
                enabled: pauseModalScenario.enabled,
                pausedUntil: pauseModalScenario.pausedUntil,
                pauseReason: pauseModalScenario.pauseReason
              }
            : null
        }
        isSubmitting={Boolean(pauseModalScenario && updatingScenarioId === pauseModalScenario.id)}
        onClose={() => setPauseModalScenario(null)}
        onConfirmPause={handleConfirmPauseScenario}
        onConfirmResume={handleConfirmResumeScenario}
      />
    </div>
  );
};
