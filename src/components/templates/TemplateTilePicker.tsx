import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Eye,
  Images,
  Loader2,
  Play,
  Plus,
  Radio,
  Search,
  Sparkles
} from 'lucide-react';
import { GradientSelect } from '../ui-kit/GradientDropdown';
import { TemplateExampleModal } from './TemplateExampleModal';
import { TemplateCreateEditModal } from './TemplateCreateEditModal';
import {
  GenerationTemplateItem,
  TemplateBatchRunStatus,
  TemplateCategory,
  TemplateLastExampleMeta,
  TemplateScopeFilter,
  useTemplatesCatalog
} from './useTemplatesCatalog';
import { toBrowserMediaProxyUrl } from '../../constants/proTalkStorage';

const PRIMARY_ADMIN_IDS = new Set(['16926299042', '169262990']);
const PRIMARY_ADMIN_EMAILS = new Set(['airoborent@gmail.com', 'shishkarnem@gmail.com']);

interface TemplateTilePickerProps {
  category: TemplateCategory | TemplateCategory[];
  userId?: string;
  userEmail?: string;
  isAdmin?: boolean;
  enableRestreamsavRun?: boolean;
  selectedId?: string;
  onSelect: (item: GenerationTemplateItem | null) => void;
  title?: string;
  subtitle?: string;
  columns?: 1 | 2 | 3;
  allowCreate?: boolean;
  defaultNewCategory?: TemplateCategory;
  allowedCategories?: Array<{ value: TemplateCategory; label: string }>;
  noneOptionLabel?: string;
  collapsible?: boolean;
  defaultExpanded?: boolean;
  extraItems?: GenerationTemplateItem[];
  activePromptOverride?: string;
  onEditPromptClick?: () => void;
  hideLivePromptPreview?: boolean;
  refreshKey?: number;
}

export const TemplateTilePicker: React.FC<TemplateTilePickerProps> = ({
  category,
  userId,
  userEmail,
  isAdmin,
  enableRestreamsavRun,
  selectedId,
  onSelect,
  title = 'Живые шаблоны',
  subtitle,
  columns = 2,
  allowCreate = true,
  defaultNewCategory,
  allowedCategories,
  noneOptionLabel,
  collapsible = false,
  defaultExpanded = true,
  extraItems = [],
  activePromptOverride,
  onEditPromptClick,
  hideLivePromptPreview = false,
  refreshKey = 0
}) => {
  const categories = Array.isArray(category) ? category : [category];
  const fallbackNewCat = defaultNewCategory || categories[0] || 'post_style';

  const effectiveIsAdmin = Boolean(
    isAdmin ||
      (userId && PRIMARY_ADMIN_IDS.has(String(userId).trim())) ||
      (userEmail && PRIMARY_ADMIN_EMAILS.has(String(userEmail).trim().toLowerCase()))
  );
  const isScenarioPicker = categories.some(
    (c) => c === 'scenario_v2' || c === 'scenario_rich'
  );
  const canRunRestreamsav = Boolean(
    effectiveIsAdmin && (enableRestreamsavRun ?? isScenarioPicker)
  );

  const {
    items,
    loading,
    reload,
    createTemplate,
    updateTemplate,
    deleteTemplate,
    runExamplesOnRestreamsav,
    getRunExamplesStatus
  } = useTemplatesCatalog(category, userId, { scope: 'all', userEmail });

  const [expanded, setExpanded] = useState<boolean>(defaultExpanded);
  const [promptFullOpen, setPromptFullOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [scopeFilter, setScopeFilter] = useState<TemplateScopeFilter>('all');
  const [exampleModalItem, setExampleModalItem] = useState<GenerationTemplateItem | null>(null);
  const [editingItem, setEditingItem] = useState<GenerationTemplateItem | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [batchStatus, setBatchStatus] = useState<TemplateBatchRunStatus | null>(null);
  const [singleRunningId, setSingleRunningId] = useState<string | null>(null);
  const [batchFeedback, setBatchFeedback] = useState<string>('');
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (refreshKey > 0) {
      void reload();
    }
  }, [refreshKey, reload]);

  const mergedItems = useMemo(() => {
    const out: GenerationTemplateItem[] = [];
    const seen = new Set<string>();
    for (const item of [...items, ...extraItems]) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out;
  }, [items, extraItems]);

  const isOwnTemplate = (item: GenerationTemplateItem): boolean => {
    if (item.isSystem) return false;
    if (!userId) return true;
    return String(item.userId || '') === String(userId);
  };

  const isPublicTemplate = (item: GenerationTemplateItem): boolean =>
    Boolean(item.isSystem || item.isPublic);

  const scopeCounts = useMemo(() => {
    let publicCount = 0;
    let mineCount = 0;
    for (const item of mergedItems) {
      if (isPublicTemplate(item)) publicCount++;
      if (isOwnTemplate(item)) mineCount++;
    }
    return {
      all: mergedItems.length,
      public: publicCount,
      mine: mineCount
    };
  }, [mergedItems, userId]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedItems.filter((item) => {
      if (scopeFilter === 'public' && !isPublicTemplate(item)) return false;
      if (scopeFilter === 'mine' && !isOwnTemplate(item)) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.prompt.toLowerCase().includes(q)
      );
    });
  }, [mergedItems, searchQuery, categoryFilter, scopeFilter, userId]);

  const selectedItem = useMemo(
    () =>
      selectedId && selectedId !== 'none'
        ? mergedItems.find((i) => i.id === selectedId) || null
        : null,
    [mergedItems, selectedId]
  );

  // Sync example modal view if items reload after running a test
  useEffect(() => {
    if (!exampleModalItem?.id) return;
    const updated = mergedItems.find((i) => i.id === exampleModalItem.id);
    if (updated && updated !== exampleModalItem) {
      setExampleModalItem(updated);
    }
  }, [mergedItems, exampleModalItem]);

  useEffect(() => {
    setPromptFullOpen(false);
  }, [selectedItem?.id]);

  const categoriesKey = categories.join(',');
  useEffect(() => {
    setSearchQuery('');
    setCategoryFilter('all');
  }, [categoriesKey]);

  const liveAppliedPrompt = useMemo(() => {
    const override = String(activePromptOverride || '').trim();
    if (override) return override;
    return String(selectedItem?.prompt || '').trim();
  }, [activePromptOverride, selectedItem]);

  const gridColsClass =
    columns === 3
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
      : columns === 1
      ? 'grid-cols-1'
      : 'grid-cols-1 sm:grid-cols-2';

  const handleSaveTemplate = async (payload: {
    id?: string;
    category: TemplateCategory;
    title: string;
    description: string;
    prompt: string;
    isPublic: boolean;
    exampleText?: string;
    configJson?: Record<string, any>;
  }) => {
    if (payload.id) {
      const updated = await updateTemplate(payload.id, payload);
      onSelect(updated);
    } else {
      const created = await createTemplate(payload);
      onSelect(created);
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    await deleteTemplate(id);
    if (selectedId === id) {
      onSelect(null);
    }
  };

  const handleDuplicateAsCustom = (source: GenerationTemplateItem) => {
    const forked: GenerationTemplateItem = {
      ...source,
      id: '',
      isSystem: false,
      isPublic: false,
      userId: userId || 'global',
      title: `${source.title} (свой вариант)`
    };
    setEditingItem(forked);
    setCreateOpen(true);
  };

  const handleStartBatchTestRun = async () => {
    setBatchFeedback('');
    try {
      const status = await runExamplesOnRestreamsav({ forceRerunAll: false });
      setBatchStatus(status);
      if (status.running) {
        if (pollTimerRef.current) clearInterval(pollTimerRef.current);
        pollTimerRef.current = setInterval(async () => {
          const next = await getRunExamplesStatus();
          if (next) {
            setBatchStatus(next);
            if (!next.running) {
              if (pollTimerRef.current) {
                clearInterval(pollTimerRef.current);
                pollTimerRef.current = null;
              }
              await reload();
              setBatchFeedback(
                `Тестовый прогон завершён: успешно ${next.succeeded}, ошибок ${next.failed}. Примеры обновлены из базы данных.`
              );
            }
          }
        }, 2500);
      } else {
        await reload();
        setBatchFeedback(
          status.total === 0
            ? 'Все шаблоны уже имеют актуальный пример последнего поста.'
            : `Прогон завершён: успешно ${status.succeeded}, ошибок ${status.failed}.`
        );
      }
    } catch (err: any) {
      setBatchFeedback(err?.message || 'Ошибка запуска тестов для @restreamsav');
    }
  };

  const handleRunSingleTemplateTest = async (tpl: GenerationTemplateItem) => {
    setSingleRunningId(tpl.id);
    setBatchFeedback('');
    try {
      const status = await runExamplesOnRestreamsav({
        templateId: tpl.id,
        forceRerunAll: true
      });
      setBatchFeedback(
        status.succeeded > 0
          ? `Пост по шаблону «${tpl.title}» отправлен в @restreamsav и сохранён в пример.`
          : status.results?.[0]?.message || 'Не удалось выполнить отправку тестового поста'
      );
    } catch (err: any) {
      setBatchFeedback(err?.message || 'Ошибка тестового запуска');
    } finally {
      setSingleRunningId(null);
    }
  };

  return (
    <div className="rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300/90 p-3 sm:p-4 space-y-3 text-[14px] min-w-0">
      {/* Шапка */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 min-w-0">
        <div
          className={`min-w-0 flex-1 space-y-1 ${collapsible ? 'cursor-pointer' : ''}`}
          onClick={collapsible ? () => setExpanded((p) => !p) : undefined}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <Sparkles size={16} className="text-pink-600 shrink-0" />
            <span className="font-bold text-[15px] bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 via-pink-600 to-sky-700 bg-clip-text text-transparent break-words">
              {title}
            </span>
          </div>
          {selectedItem && (
            <div className="text-[14px] text-slate-900 font-bold break-words leading-snug">
              Выбрано: <span className="text-pink-700">{selectedItem.title}</span>
            </div>
          )}
          {subtitle && (
            <p className="text-[14px] text-slate-700 break-words leading-snug">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex flex-col items-stretch gap-1.5 w-full sm:w-[240px] shrink-0">
          {selectedItem && (
            <button
              type="button"
              onClick={() => setExampleModalItem(selectedItem)}
              className="w-full px-3 py-2 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all"
            >
              <Eye size={15} className="text-pink-600 shrink-0" />
              <span className="truncate">Пример выбранного</span>
            </button>
          )}
          {allowCreate && (
            <button
              type="button"
              onClick={() => {
                setEditingItem(null);
                setCreateOpen(true);
              }}
              className="w-full px-3 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold shadow-xs hover:brightness-105 flex items-center justify-center gap-1.5 cursor-pointer transition-all"
            >
              <Plus size={15} className="shrink-0" />
              <span className="truncate">Создать свой</span>
            </button>
          )}
          {canRunRestreamsav && (
            <button
              type="button"
              disabled={Boolean(batchStatus?.running)}
              onClick={handleStartBatchTestRun}
              className="w-full px-3 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold shadow-xs hover:brightness-105 flex items-center justify-center gap-1.5 cursor-pointer transition-all disabled:opacity-60"
            >
              {batchStatus?.running ? (
                <Loader2 size={15} className="animate-spin shrink-0" />
              ) : (
                <Play size={15} className="shrink-0" />
              )}
              <span className="truncate">
                {batchStatus?.running
                  ? `Тест (${batchStatus.processed}/${batchStatus.total})`
                  : 'Тест примеров (@restreamsav)'}
              </span>
            </button>
          )}
          {collapsible && (
            <button
              type="button"
              onClick={() => setExpanded((p) => !p)}
              className="w-full px-3 py-2 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all"
            >
              <span>{expanded ? 'Свернуть' : `Открыть (${mergedItems.length})`}</span>
              {expanded ? (
                <ChevronUp size={15} className="shrink-0" />
              ) : (
                <ChevronDown size={15} className="shrink-0" />
              )}
            </button>
          )}
        </div>
      </div>

      {batchFeedback && (
        <div className="p-2.5 rounded-xl bg-white/85 border border-pink-300 text-slate-900 text-[14px] font-semibold break-words">
          {batchFeedback}
        </div>
      )}

      {/* Промпт выбранного шаблона в реальном времени */}
      {!hideLivePromptPreview && selectedItem && liveAppliedPrompt && (
        <div className="rounded-2xl p-3 bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 via-pink-50/85 to-sky-50/85 border border-pink-300/90 space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="font-bold text-[14px] text-slate-900 break-words">
              Применённый промпт: <span className="text-pink-700">{selectedItem.title}</span>
              <span className="ml-2 font-normal text-slate-600">
                ({liveAppliedPrompt.length.toLocaleString('ru-RU')} симв.)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onEditPromptClick && (
                <button
                  type="button"
                  onClick={onEditPromptClick}
                  className="px-2.5 py-1 rounded-lg bg-white/85 hover:bg-white border border-pink-300 text-[14px] font-semibold text-pink-700 flex items-center gap-1 cursor-pointer"
                >
                  <Edit3 size={14} className="shrink-0" />
                  <span>Изменить</span>
                </button>
              )}
              {liveAppliedPrompt.length > 260 && (
                <button
                  type="button"
                  onClick={() => setPromptFullOpen((prev) => !prev)}
                  className="px-2.5 py-1 rounded-lg bg-white/85 hover:bg-white border border-pink-300 text-[14px] font-semibold text-slate-800 flex items-center gap-1 cursor-pointer"
                >
                  <span>{promptFullOpen ? 'Свернуть промпт' : 'Показать весь промпт'}</span>
                  {promptFullOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
              )}
            </div>
          </div>
          <div
            className={`text-[14px] text-slate-800 whitespace-pre-wrap break-words leading-relaxed bg-white/65 rounded-xl p-2.5 border border-pink-200/80 ${
              promptFullOpen ? 'max-h-[420px] overflow-y-auto' : 'max-h-32 overflow-y-auto'
            }`}
          >
            {liveAppliedPrompt}
          </div>
        </div>
      )}

      {expanded && (
        <div className="space-y-2.5 min-w-0">
          {/* Фильтр: Все / Публичные / Свои (без горизонтальной прокрутки) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 min-w-0">
            {(
              [
                { id: 'all', label: `Все (${scopeCounts.all})` },
                { id: 'public', label: `Публичные (${scopeCounts.public})` },
                { id: 'mine', label: `Свои (${scopeCounts.mine})` }
              ] as Array<{ id: TemplateScopeFilter; label: string }>
            ).map((opt) => {
              const active = scopeFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setScopeFilter(opt.id)}
                  className={`px-3 py-2 rounded-xl text-[14px] font-bold transition-all cursor-pointer text-center break-words ${
                    active
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                      : 'bg-white/90 hover:bg-white border border-pink-300 text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {(mergedItems.length > 4 || (allowedCategories && allowedCategories.length > 1)) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
              {mergedItems.length > 4 && (
                <div className="relative flex items-center min-w-0">
                  <Search size={15} className="text-pink-500 absolute left-3 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Поиск по названию или смыслу..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/95 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
              )}
              {allowedCategories && allowedCategories.length > 1 && (
                <GradientSelect
                  value={categoryFilter}
                  onChange={setCategoryFilter}
                  options={[
                    { value: 'all', label: 'Все разделы шаблонов' },
                    ...allowedCategories.map((c) => ({ value: c.value, label: c.label }))
                  ]}
                />
              )}
            </div>
          )}

          {loading && mergedItems.length === 0 ? (
            <div className="p-4 rounded-xl bg-white/75 border border-pink-200 text-slate-700 text-[14px] text-center">
              Загружаем шаблоны из базы данных...
            </div>
          ) : (
            <div className={`grid ${gridColsClass} gap-2.5 max-h-[420px] overflow-y-auto pr-0.5 min-w-0`}>
              {noneOptionLabel && (
                <div
                  onClick={() => onSelect(null)}
                  className={`rounded-2xl p-3 cursor-pointer transition-all flex flex-col justify-between gap-2 min-w-0 ${
                    !selectedId || selectedId === 'none'
                      ? 'bg-gradient-to-r from-sky-200/85 via-pink-200/85 via-orange-200/85 via-pink-200/85 to-sky-200/85 border-2 border-pink-500 shadow-sm'
                      : 'bg-white/80 border border-pink-200 hover:bg-white'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="font-bold text-slate-900 text-[14px] break-words">
                      {noneOptionLabel}
                    </div>
                    <p className="text-[14px] text-slate-700 leading-snug break-words">
                      Свободный формат без жёсткой привязки к готовому шаблону
                    </p>
                  </div>
                  <div className="flex justify-end">
                    <span className="text-[14px] font-bold text-pink-700">
                      {!selectedId || selectedId === 'none' ? 'Выбрано' : 'Выбрать'}
                    </span>
                  </div>
                </div>
              )}

              {filteredItems.map((item) => {
                const isSelected = selectedId === item.id;
                const mediaArr = Array.isArray(item.exampleMediaUrls)
                  ? item.exampleMediaUrls.filter(Boolean)
                  : [];
                const hasExample =
                  Boolean(item.exampleText && item.exampleText.trim()) ||
                  mediaArr.length > 0;
                const lastMeta = item.configJson?.lastExampleMeta as
                  | TemplateLastExampleMeta
                  | undefined;
                const canEditCard = !item.isSystem || effectiveIsAdmin;

                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl p-[1.5px] transition-all min-w-0 ${
                      isSelected
                        ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm'
                        : 'bg-gradient-to-r from-sky-300/70 via-pink-300/70 via-orange-300/70 via-pink-300/70 to-sky-300/70'
                    }`}
                  >
                    <div
                      onClick={() => onSelect(item)}
                      className={`h-full rounded-[14.5px] p-3 flex flex-col justify-between gap-2.5 cursor-pointer min-w-0 ${
                        isSelected
                          ? 'bg-gradient-to-r from-sky-100/95 via-pink-100/95 via-orange-100/95 via-pink-100/95 to-sky-100/95'
                          : 'bg-gradient-to-r from-sky-50/90 via-pink-50/90 via-orange-50/90 via-pink-50/90 to-sky-50/90 hover:brightness-102'
                      }`}
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <div className="font-bold text-[14px] text-slate-900 break-words leading-snug">
                            {item.title}
                          </div>
                          {isSelected && (
                            <span className="p-1 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
                              <Check size={13} />
                            </span>
                          )}
                        </div>

                        {mediaArr.length === 1 && (
                          <div className="rounded-xl overflow-hidden border border-pink-200 max-h-24 bg-white/80">
                            <img
                              src={toBrowserMediaProxyUrl(mediaArr[0])}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-24 object-cover block"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                            />
                          </div>
                        )}

                        {mediaArr.length > 1 && (
                          <div className="grid grid-cols-3 gap-1 rounded-xl overflow-hidden border border-pink-200 bg-white/80 p-1">
                            {mediaArr.slice(0, 3).map((mUrl, idx) => (
                              <img
                                key={`${item.id}_thumb_${idx}`}
                                src={toBrowserMediaProxyUrl(mUrl)}
                                alt={`${item.title} ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                className="w-full h-20 object-cover rounded-lg block"
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                                }}
                              />
                            ))}
                          </div>
                        )}

                        <p className="text-[14px] text-slate-700 leading-snug line-clamp-2 break-words">
                          {item.description}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[14px] text-slate-700 font-medium leading-snug break-words">
                          {lastMeta?.isLastSentPost ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-pink-700">
                              <Radio size={14} className="shrink-0" />
                              <span>
                                Последний пост {lastMeta.channel ? `(${lastMeta.channel})` : ''}
                              </span>
                            </span>
                          ) : mediaArr.length > 1 ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-pink-700">
                              <Images size={14} className="shrink-0" />
                              <span>Серия из {mediaArr.length} кадров</span>
                            </span>
                          ) : hasExample ? (
                            <span>Есть живой пример</span>
                          ) : (
                            <span>Пример после 1-го запуска</span>
                          )}
                          <span className="text-pink-500 font-bold">·</span>
                          <span>
                            {isOwnTemplate(item)
                              ? item.isPublic
                                ? 'Свой (публичный)'
                                : 'Свой'
                              : 'Публичный'}
                          </span>
                        </div>
                      </div>

                      <div
                        className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-pink-200/70"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => setExampleModalItem(item)}
                          className="px-2.5 py-1.5 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Eye size={14} className="text-pink-600 shrink-0" />
                          <span>Посмотреть пример</span>
                        </button>

                        <div className="flex items-center gap-1.5">
                          {canEditCard && (
                            <button
                              type="button"
                              title="Редактировать шаблон в базе данных"
                              onClick={() => {
                                setEditingItem(item);
                                setCreateOpen(true);
                              }}
                              className="p-2 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-pink-600 cursor-pointer"
                            >
                              <Edit3 size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelect(item)}
                            className={`px-3 py-1.5 rounded-xl text-[14px] font-bold cursor-pointer ${
                              isSelected
                                ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                                : 'bg-white/95 border border-pink-300 text-slate-900 hover:bg-white'
                            }`}
                          >
                            {isSelected ? 'Выбран' : 'Выбрать'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {filteredItems.length === 0 && (
                <div className="col-span-full p-4 rounded-xl bg-white/80 border border-pink-200 text-slate-700 text-[14px] text-center">
                  Ничего не найдено — выберите другой фильтр («Все» / «Публичные» / «Свои») или создайте свой шаблон.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <TemplateExampleModal
        template={exampleModalItem}
        onClose={() => setExampleModalItem(null)}
        onApply={(tpl) => onSelect(tpl)}
        allowEditSystem={effectiveIsAdmin}
        onEdit={(tpl) => {
          setEditingItem(tpl);
          setCreateOpen(true);
        }}
        onDuplicateAsCustom={handleDuplicateAsCustom}
        onRunExampleTest={canRunRestreamsav ? handleRunSingleTemplateTest : undefined}
        isRunningExampleTest={Boolean(exampleModalItem && singleRunningId === exampleModalItem.id)}
      />

      <TemplateCreateEditModal
        open={createOpen}
        initialItem={editingItem}
        defaultCategory={fallbackNewCat}
        allowedCategories={allowedCategories}
        allowEditSystem={effectiveIsAdmin}
        onClose={() => {
          setCreateOpen(false);
          setEditingItem(null);
        }}
        onSave={handleSaveTemplate}
        onDelete={handleDeleteTemplate}
        onDuplicateAsCustom={handleDuplicateAsCustom}
      />
    </div>
  );
};
