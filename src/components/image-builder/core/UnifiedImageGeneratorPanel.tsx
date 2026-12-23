import React, { useState, useEffect, useRef } from 'react';
import {
  Wand2,
  AlertCircle,
  Sliders,
  X,
  Check,
  RefreshCw,
  BookmarkPlus,
  Loader2
} from 'lucide-react';
import {
  NormalizedImageFunctionMode,
  ImageTargetMode,
  ImageBuilderSyncedConfig,
  Function829Config,
  Function787Config,
  Function826Config,
  Function791Config,
  Function818Config,
  ASPECT_RATIO_OPTIONS_829,
  ASPECT_RATIO_OPTIONS_826,
  ASPECT_RATIO_OPTIONS_791,
  ASPECT_RATIO_OPTIONS_818,
  normalizeImageFunctionMode
} from '../types';
import {
  Banana829QuickPresetsBar,
  Banana829SettingsPanel
} from '../banana829/Banana829SettingsPanel';
import { buildImageModelTiles } from '../banana829/banana829Presets';
import { LegacyModelSettingsBlocks } from './LegacyModelSettingsBlocks';
import {
  ImageBuilderResultBlock,
  ImageBuilderWaitingModal,
  ImageBuilderFullscreenModal
} from './ImageBuilderOverlays';
import {
  GradientSelect,
  VariableInsertDropdown,
  ScenarioVariableOption,
  DEFAULT_SCENARIO_VARIABLES
} from '../../ui-kit/GradientDropdown';
import { CollapsibleSection } from '../../ui-kit/CollapsibleSection';
import { ResponsiveActionBtn, UnboxedMetaLine } from '../../ui-kit/ResponsiveActionBtn';
import { AutoGrowVoiceTextarea } from '../../ui-kit/AutoGrowVoiceTextarea';
import { usePricingConfig } from '../../../hooks/usePricingConfig';
import { TemplateTilePicker } from '../../templates/TemplateTilePicker';
import type { TemplateCategory } from '../../templates/useTemplatesCatalog';

export interface UnifiedImageGeneratorPanelProps {
  /** Scenario mode shows promptMode ('auto' | 'custom') + variable insertion and syncs every change */
  isScenarioMode?: boolean;
  promptMode?: 'auto' | 'custom';
  onPromptModeChange?: (mode: 'auto' | 'custom') => void;
  scenarioVariables?: ScenarioVariableOption[];
  onScenarioChange?: (config: ImageBuilderSyncedConfig) => void;

  /** Editor / Modal mode props */
  editorFormat?: 'v2' | 'rich';
  defaultTargetMode?: ImageTargetMode;
  allowMultiple?: boolean;
  fixedCountLabel?: string;
  initialCount?: number;
  initialPrompt?: string;
  initialMode?: string;
  initialAspectRatio?: string;
  initialReferenceUrl?: string;
  initialFunc829Config?: Partial<Function829Config>;
  initialFunc787Config?: Partial<Function787Config>;
  initialFunc826Config?: Partial<Function826Config>;
  initialFunc791Config?: Partial<Function791Config>;
  initialFunc818Config?: Partial<Function818Config>;

  onApplyResult?: (urls: string[], targetMode: ImageTargetMode, synced: ImageBuilderSyncedConfig) => void;
  onSaveConfigOnly?: (synced: ImageBuilderSyncedConfig) => void;
  saveConfigButtonLabel?: string;
  onClose?: () => void;

  userId?: string;
  userBalance?: number;
  onRefreshUser?: () => void;
}

export const UnifiedImageGeneratorPanel: React.FC<UnifiedImageGeneratorPanelProps> = ({
  isScenarioMode = false,
  promptMode = 'auto',
  onPromptModeChange,
  scenarioVariables = DEFAULT_SCENARIO_VARIABLES,
  onScenarioChange,
  editorFormat,
  defaultTargetMode,
  allowMultiple = true,
  initialCount,
  initialPrompt = '',
  initialMode = 'func_829',
  initialAspectRatio = 'auto',
  initialReferenceUrl = '',
  initialFunc829Config,
  initialFunc787Config,
  initialFunc826Config,
  initialFunc791Config,
  initialFunc818Config,
  onApplyResult,
  onSaveConfigOnly,
  saveConfigButtonLabel,
  onClose,
  userId,
  userBalance,
  onRefreshUser
}) => {
  const { pricing: dynamicPricing } = usePricingConfig(userId);
  const [cost829, setCost829] = useState(dynamicPricing.imageModels.func_829 ?? 8);
  const [cost787, setCost787] = useState(dynamicPricing.imageModels.func_787);
  const [cost621, setCost621] = useState(dynamicPricing.imageModels.func_621);
  const [cost826, setCost826] = useState(dynamicPricing.imageModels.func_826);
  const [cost818, setCost818] = useState(dynamicPricing.imageModels.func_818);
  const [cost791, setCost791] = useState(dynamicPricing.imageModels.func_791);

  const [mode, setMode] = useState<NormalizedImageFunctionMode>(() => normalizeImageFunctionMode(initialMode));
  const [aspectRatio829, setAspectRatio829] = useState<string>(
    initialFunc829Config?.aspect_ratio ||
      (ASPECT_RATIO_OPTIONS_829.some(o => o.value === initialAspectRatio) ? initialAspectRatio : 'auto')
  );
  const [background829, setBackground829] = useState<'opaque' | 'auto' | 'transparent'>(
    initialFunc829Config?.background === 'transparent'
      ? 'transparent'
      : initialFunc829Config?.background === 'auto'
      ? 'auto'
      : 'opaque'
  );
  const [aspectRatioBasic, setAspectRatioBasic] = useState<'16:9' | '9:16' | '1:1'>(() =>
    initialAspectRatio === '9:16' || initialAspectRatio === '1:1' ? initialAspectRatio : '16:9'
  );
  const [aspectRatio826, setAspectRatio826] = useState<string>(
    initialFunc826Config?.aspect_ratio ||
      (ASPECT_RATIO_OPTIONS_826.some(o => o.value === initialAspectRatio) ? initialAspectRatio : 'auto')
  );
  const [aspectRatio791, setAspectRatio791] = useState<string>(
    initialFunc791Config?.aspect_ratio ||
      (ASPECT_RATIO_OPTIONS_791.some(o => o.value === initialAspectRatio) ? initialAspectRatio : 'auto')
  );
  const [aspectRatio818, setAspectRatio818] = useState<string>(
    initialFunc818Config?.aspect_ratio ||
      (ASPECT_RATIO_OPTIONS_818.some(o => o.value === initialAspectRatio) ? initialAspectRatio : 'auto')
  );
  const [prompt, setPrompt] = useState(initialPrompt || '');
  const [selectedImageStyleId, setSelectedImageStyleId] = useState<string>('none');
  const [appliedStylePromptRef, setAppliedStylePromptRef] = useState<string>('');
  const [customStyleTitle, setCustomStyleTitle] = useState<string>('');
  const [customStylePrompt, setCustomStylePrompt] = useState<string>('');
  const [savingCustomStyle, setSavingCustomStyle] = useState<boolean>(false);
  const [customStyleFeedback, setCustomStyleFeedback] = useState<string>('');
  const [stylePickerRefreshKey, setStylePickerRefreshKey] = useState<number>(0);
  const [imageCount, setImageCount] = useState<number>(() => {
    if (initialCount && initialCount >= 1) return allowMultiple ? Math.min(10, initialCount) : 1;
    return 1;
  });

  // Reference URLs per function (787 Free always uses empty references by default)
  const [imagesUrls829, setImagesUrls829] = useState(
    initialFunc829Config?.images_urls || initialReferenceUrl || ''
  );
  const [filesUrl826, setFilesUrl826] = useState(
    initialFunc826Config?.filesUrl || initialReferenceUrl || ''
  );
  const [imagesUrls791, setImagesUrls791] = useState(
    initialFunc791Config?.images_urls || initialReferenceUrl || ''
  );
  const [imagesUrls818, setImagesUrls818] = useState(
    initialFunc818Config?.images_urls || initialReferenceUrl || ''
  );

  // Function 787 parameters (quality=auto, background=auto, response_format=url, mode=sync, debug=false fixed)
  const aiModel787 = 'am/flux.2-klein-4b';
  const [size787, setSize787] = useState(initialFunc787Config?.size || '1024x1024');
  const [outputFormat787, setOutputFormat787] = useState(initialFunc787Config?.output_format || 'png');
  const [debug829, setDebug829] = useState(Boolean(initialFunc829Config?.debug));
  const [debug826, setDebug826] = useState(Boolean(initialFunc826Config?.debug));
  const [debug791, setDebug791] = useState(Boolean(initialFunc791Config?.debug));
  const [debug818, setDebug818] = useState(Boolean(initialFunc818Config?.debug));
  const didMountSyncRef = useRef(false);

  // Live generation states
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationSeconds, setGenerationSeconds] = useState(0);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number }>({
    current: 1,
    total: 1
  });
  const [errorMessage, setErrorMessage] = useState('');
  const [generatedUrls, setGeneratedUrls] = useState<string[]>([]);
  const [activePreviewIdx, setActivePreviewIdx] = useState(0);
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const handleSharedRefsChange = (nextVal: string) => {
    setImagesUrls829(nextVal);
    setImagesUrls818(nextVal);
    setImagesUrls791(nextVal);
    setFilesUrl826(nextVal);
  };
  const lastExtRefProp = useRef(initialReferenceUrl);
  useEffect(() => {
    if (initialReferenceUrl !== lastExtRefProp.current) {
      lastExtRefProp.current = initialReferenceUrl;
      handleSharedRefsChange(initialReferenceUrl || '');
    }
  }, [initialReferenceUrl]);
  useEffect(() => {
    setCost829(dynamicPricing.imageModels.func_829 ?? 8);
    setCost787(dynamicPricing.imageModels.func_787);
    setCost621(dynamicPricing.imageModels.func_621);
    setCost826(dynamicPricing.imageModels.func_826);
    setCost818(dynamicPricing.imageModels.func_818);
    setCost791(dynamicPricing.imageModels.func_791);
  }, [dynamicPricing]);
  useEffect(() => {
    if (!isGenerating) { setGenerationSeconds(0); return; }
    setGenerationSeconds(0);
    const timer = setInterval(() => setGenerationSeconds(prev => prev + 1), 1000);
    return () => clearInterval(timer);
  }, [isGenerating]);

  const buildSyncedConfig = (
    overrideTargetMode?: ImageTargetMode,
    countOverride?: number
  ): ImageBuilderSyncedConfig => {
    const resolvedCount = countOverride ?? (allowMultiple ? imageCount : 1);
    const fallbackTarget: ImageTargetMode =
      resolvedCount <= 1
        ? 'photo'
        : defaultTargetMode && defaultTargetMode !== 'photo'
        ? defaultTargetMode
        : editorFormat === 'rich'
        ? 'slideshow'
        : 'album';

    const activeAspect =
      mode === 'func_829'
        ? aspectRatio829
        : mode === 'func_818'
        ? aspectRatio818
        : mode === 'func_791'
        ? aspectRatio791
        : mode === 'func_826'
        ? aspectRatio826
        : aspectRatioBasic;
    const activeRef =
      mode === 'func_829'
        ? imagesUrls829.trim()
        : mode === 'func_818'
        ? imagesUrls818.trim()
        : mode === 'func_791'
        ? imagesUrls791.trim()
        : mode === 'func_826'
        ? filesUrl826.trim()
        : '';

    return {
      mode,
      prompt: prompt,
      promptMode: (promptMode === 'auto' ? 'auto' : 'custom') as 'auto' | 'custom',
      aspectRatio: activeAspect,
      imageCount: resolvedCount,
      targetMode: overrideTargetMode || fallbackTarget,
      referenceUrl: activeRef,
      func829: {
        aspect_ratio: aspectRatio829,
        background: background829,
        images_urls: imagesUrls829.trim(),
        resolution: '1K',
        debug: debug829
      },
      func787: {
        ai_model: aiModel787,
        size: size787,
        quality: 'auto',
        output_format: outputFormat787,
        response_format: 'url',
        images: '',
        images_url: '',
        background: 'auto',
        mode: 'sync',
        debug: false
      },
      func826: {
        aspect_ratio: aspectRatio826,
        filesUrl: filesUrl826.trim(),
        debug: debug826
      },
      func791: {
        aspect_ratio: aspectRatio791,
        images_urls: imagesUrls791.trim(),
        debug: debug791
      },
      func818: {
        aspect_ratio: aspectRatio818,
        images_urls: imagesUrls818.trim(),
        debug: debug818
      }
    };
  };

  // Emit updates automatically in Scenario mode (skip initial mount to avoid redundant DB write)
  useEffect(() => {
    if (!didMountSyncRef.current) {
      didMountSyncRef.current = true;
      return;
    }
    if (isScenarioMode && onScenarioChange) {
      onScenarioChange(buildSyncedConfig());
    }
  }, [
    isScenarioMode,
    mode,
    prompt,
    promptMode,
    aspectRatio829,
    background829,
    aspectRatioBasic,
    aspectRatio826,
    aspectRatio791,
    aspectRatio818,
    imageCount,
    imagesUrls829,
    filesUrl826,
    imagesUrls791,
    imagesUrls818,
    size787,
    outputFormat787,
    debug829,
    debug826,
    debug791,
    debug818
  ]);

  const getUnitCost = () => {
    if (mode === 'func_829') return cost829;
    if (mode === 'func_787') return cost787;
    if (mode === 'func_621') return cost621;
    if (mode === 'func_826') return cost826;
    if (mode === 'func_818') return cost818;
    return cost791;
  };

  const getFunctionLabel = () => {
    if (mode === 'func_829') return '829 🍌🍌🍌';
    if (mode === 'func_787') return '787 Free';
    if (mode === 'func_621') return '621 Grok';
    if (mode === 'func_826') return '826 Flux';
    if (mode === 'func_818') return '818 Muse';
    return '791 GPT';
  };

  const batchCountOptions = Array.from(
    { length: defaultTargetMode === 'slideshow' || defaultTargetMode === 'collage' ? 9 : 10 },
    (_, idx) => {
      const num =
        defaultTargetMode === 'slideshow' || defaultTargetMode === 'collage' ? idx + 2 : idx + 1;
      const suffix = num === 1 ? 'картинка' : num <= 4 ? 'картинки' : 'картинок';
      return {
        value: String(num),
        label: `${num} ${suffix}`
      };
    }
  );

  const maxPromptChars =
    mode === 'func_829'
      ? 20000
      : mode === 'func_791' || mode === 'func_818' || mode === 'func_826'
      ? 5000
      : 1500;

  const refCountActive =
    mode === 'func_829'
      ? imagesUrls829.split(/[\n,]+/).filter(s => s.trim()).length
      : mode === 'func_818'
      ? imagesUrls818.split(/[\n,]+/).filter(s => s.trim()).length
      : mode === 'func_791'
      ? imagesUrls791.split(/[\n,]+/).filter(s => s.trim()).length
      : mode === 'func_826'
      ? filesUrl826.split(/[\n,]+/).filter(s => s.trim()).length
      : 0;

  const paramsSummary =
    mode === 'func_829'
      ? `${aspectRatio829} · 1к · ${background829}${refCountActive ? ` · Референсов: ${refCountActive}` : ''}${
          debug829 ? ' · Отладка' : ''
        }`
      : mode === 'func_818'
      ? `${aspectRatio818} · WebP ~2.5 Мп${refCountActive ? ` · Референсов: ${refCountActive}` : ''}${
          debug818 ? ' · Отладка' : ''
        }`
      : mode === 'func_791'
      ? `${aspectRatio791} · 1к${refCountActive ? ` · Референсов: ${refCountActive}` : ''}${
          debug791 ? ' · Отладка' : ''
        }`
      : mode === 'func_826'
      ? `${aspectRatio826} · 1к · low · png${refCountActive ? ` · Референсов: ${refCountActive}` : ''}${
          debug826 ? ' · Отладка' : ''
        }`
      : mode === 'func_787'
      ? `${size787} · ${outputFormat787}`
      : `${aspectRatioBasic}`;

  const handleStopGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsGenerating(false);
    setErrorMessage('Генерация остановлена. Потраченный баланс Иирок не возвращается.');
  };

  const runBatchGeneration = async (countToRun: number, appendToExisting: boolean) => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) {
      setErrorMessage(
        isScenarioMode && promptMode === 'auto'
          ? 'Для тестовой генерации введите пример промпта или переключитесь на свой шаблон'
          : 'Напишите описание изображения в поле промпта'
      );
      return;
    }

    const existingCount = appendToExisting ? generatedUrls.length : 0;
    const maxSlots = Math.max(1, 10 - existingCount);
    const effectiveCount = allowMultiple ? Math.min(Math.max(1, countToRun), maxSlots) : 1;

    if (!appendToExisting) {
      setGeneratedUrls([]);
      setActivePreviewIdx(0);
    }

    setIsGenerating(true);
    setErrorMessage('');
    setBatchProgress({ current: 1, total: effectiveCount });

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      for (let i = 0; i < effectiveCount; i++) {
        if (controller.signal.aborted) break;
        setBatchProgress({ current: i + 1, total: effectiveCount });

        const variationHint =
          effectiveCount > 1 ? ` (вариант композиции ${i + 1} из ${effectiveCount})` : '';

        const payload: Record<string, any> = {
          mode,
          prompt: `${cleanPrompt}${variationHint}`.slice(0, maxPromptChars),
          userId,
          ...(selectedImageStyleId && selectedImageStyleId !== 'none'
            ? { imageStyleId: selectedImageStyleId }
            : {})
        };

        if (mode === 'func_829') {
          payload.aspectRatio = aspectRatio829;
          payload.resolution = '1K';
          payload.ai_model = 'nano-banana-3';
          payload.background = background829;
          payload.debug = debug829;
          if (imagesUrls829.trim()) payload.images_urls = imagesUrls829.trim();
        } else if (mode === 'func_818') {
          payload.aspectRatio = aspectRatio818;
          payload.ai_model = 'muse-image';
          payload.debug = debug818;
          if (imagesUrls818.trim()) payload.images_urls = imagesUrls818.trim();
        } else if (mode === 'func_791') {
          payload.aspectRatio = aspectRatio791;
          payload.resolution = '1K';
          payload.debug = debug791;
          if (imagesUrls791.trim()) payload.images_urls = imagesUrls791.trim();
        } else if (mode === 'func_621') {
          payload.aspectRatio = aspectRatioBasic;
        } else if (mode === 'func_826') {
          payload.aspectRatio = aspectRatio826;
          payload.debug = debug826;
          if (filesUrl826.trim()) {
            payload.filesUrl = filesUrl826.trim();
            payload.referenceUrl = filesUrl826.trim();
          }
        } else {
          payload.ai_model = aiModel787;
          payload.size = size787;
          payload.quality = 'auto';
          payload.output_format = outputFormat787;
          payload.response_format = 'url';
          payload.background = 'auto';
          payload.generation_mode = 'sync';
          payload.debug = false;
          payload.images = '';
          payload.images_url = '';
        }

        const res = await fetch('/api/ai/image-builder/generate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-id': userId || ''
          },
          body: JSON.stringify(payload),
          signal: controller.signal
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Ошибка генерации изображения');
        }

        if (data.imageUrl) {
          setGeneratedUrls(prev => {
            const next = [...prev, data.imageUrl].slice(0, 10);
            setActivePreviewIdx(next.length - 1);
            return next;
          });
          onRefreshUser?.();
        }
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        setErrorMessage('Генерация остановлена пользователем.');
      } else {
        setErrorMessage(err.message || 'Не удалось сгенерировать изображение');
      }
    } finally {
      setIsGenerating(false);
      abortControllerRef.current = null;
    }
  };

  const unitCost = getUnitCost();
  const effectiveBatchCount = allowMultiple ? imageCount : 1;
  const totalCost = unitCost * effectiveBatchCount;

  const metaItems = [
    getFunctionLabel(),
    totalCost === 0 ? 'Бесплатно' : `${totalCost} Иирок`,
    userBalance !== undefined ? `Баланс: ${userBalance} Иирок` : '',
    'Все генерации сохраняются в галерею'
  ].filter(Boolean);

  return (
    <div className="space-y-3.5 min-w-0">
      <UnboxedMetaLine items={metaItems} />

      <div className="space-y-2 min-w-0">
        <div className="text-[14px] font-bold text-slate-900 px-0.5">
          Тип генерации изображения
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
          {buildImageModelTiles({
            cost829,
            cost787,
            cost621,
            cost826,
            cost818,
            cost791
          }).map((tile) => {
            const isSelected = mode === tile.id;
            return (
              <button
                key={tile.id}
                type="button"
                onClick={() => setMode(tile.id)}
                className={`text-left p-[1.5px] rounded-2xl transition-all cursor-pointer min-w-0 ${
                  tile.fullSpan ? 'sm:col-span-2' : ''
                } ${
                  isSelected
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm'
                    : 'bg-pink-300/80 hover:bg-gradient-to-r hover:from-sky-400 hover:via-pink-400 hover:to-orange-400'
                }`}
              >
                <div
                  className={`h-full rounded-[14.5px] p-2.5 sm:p-3 flex flex-col justify-between gap-1.5 min-w-0 ${
                    isSelected
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white'
                      : 'bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 text-slate-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1.5 flex-wrap">
                    <span className="text-[14px] font-extrabold leading-snug break-words">
                      {tile.title}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-xl text-[14px] font-bold shrink-0 ${
                        isSelected
                          ? 'bg-white/25 text-white border border-white/40'
                          : 'bg-white/80 text-pink-700 border border-pink-300'
                      }`}
                    >
                      {tile.costLabel}
                    </span>
                  </div>
                  <p
                    className={`text-[14px] leading-snug break-words ${
                      isSelected ? 'text-white/95 font-medium' : 'text-slate-700'
                    }`}
                  >
                    {tile.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {allowMultiple && (
        <div className="min-w-0">
          <GradientSelect
            label="Количество картинок"
            value={String(imageCount)}
            onChange={(val) => setImageCount(Math.max(1, Math.min(10, Number(val) || 1)))}
            options={batchCountOptions}
          />
        </div>
      )}

      {isScenarioMode && onPromptModeChange && (
        <GradientSelect
          label="Источник промпта в сценарии"
          value={promptMode}
          onChange={(val) => onPromptModeChange(val as 'auto' | 'custom')}
          options={[
            {
              value: 'auto',
              label: 'Автоматически по тексту и теме предыдущего шага',
              hint: 'Сценарий сам составит визуальный промпт из входных данных цепочки'
            },
            {
              value: 'custom',
              label: 'Свой шаблон промпта с переменными',
              hint: 'Использует ваш текст и подставляет переменные сценария'
            }
          ]}
        />
      )}

      <TemplateTilePicker
        category={
          allowMultiple && imageCount > 1
            ? (['image_style', 'album_template'] as TemplateCategory[])
            : 'image_style'
        }
        allowedCategories={
          allowMultiple && imageCount > 1
            ? [
                { value: 'image_style', label: 'Стили одной картинки' },
                { value: 'album_template', label: 'Сюжеты фотоальбомов (серии)' }
              ]
            : undefined
        }
        defaultNewCategory={allowMultiple && imageCount > 1 ? 'album_template' : 'image_style'}
        userId={userId}
        selectedId={selectedImageStyleId}
        title={
          allowMultiple && imageCount > 1
            ? 'Визуальные стили и шаблоны альбомов'
            : 'Стиль картинки и визуальная подача'
        }
        subtitle="Выберите готовый визуальный стиль (комикс, фото из жизни, мем, эстетика...) или создайте свой"
        defaultExpanded={true}
        refreshKey={stylePickerRefreshKey}
        noneOptionLabel="Без стиля (не передавать стиль в нейросеть)"
        onSelect={(tpl) => {
          if (!tpl) {
            setSelectedImageStyleId('none');
            if (appliedStylePromptRef && prompt.includes(appliedStylePromptRef)) {
              setPrompt(prompt.replace(appliedStylePromptRef, '').trim());
            }
            setAppliedStylePromptRef('');
            return;
          }
          setSelectedImageStyleId(tpl.id);
          const snippet = tpl.prompt.trim();
          setPrompt((prev) => {
            const base = appliedStylePromptRef && prev.includes(appliedStylePromptRef)
              ? prev.replace(appliedStylePromptRef, '').trim()
              : prev.trim();
            return base ? `${base}\n\n${snippet}` : snippet;
          });
          setAppliedStylePromptRef(snippet);
        }}
      />

      <div className="p-3 rounded-2xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-200 space-y-2 min-w-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[14px] font-extrabold text-slate-900">
            Свой стиль картинки (введите текстом и сохраните как шаблон)
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 min-w-0">
          <input
            type="text"
            value={customStyleTitle}
            onChange={(e) => setCustomStyleTitle(e.target.value)}
            placeholder="Название стиля"
            className="px-3 py-2 rounded-xl bg-white border border-pink-200 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500 min-w-0"
          />
          <input
            type="text"
            value={customStylePrompt}
            onChange={(e) => setCustomStylePrompt(e.target.value)}
            placeholder="Опишите стиль (например: светлый лофт, тёплое кино, акварель...)"
            className="sm:col-span-2 px-3 py-2 rounded-xl bg-white border border-pink-200 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500 min-w-0"
          />
        </div>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={!customStylePrompt.trim()}
              onClick={() => {
                const snippet = customStylePrompt.trim();
                if (!snippet) return;
                setSelectedImageStyleId('custom_inline');
                setPrompt((prev) => {
                  const base = appliedStylePromptRef && prev.includes(appliedStylePromptRef)
                    ? prev.replace(appliedStylePromptRef, '').trim()
                    : prev.trim();
                  return base ? `${base}\n\n${snippet}` : snippet;
                });
                setAppliedStylePromptRef(snippet);
                setCustomStyleFeedback('Стиль добавлен в промпт');
              }}
              className="px-3 py-1.5 rounded-xl bg-white border border-pink-300 text-[14px] font-bold text-slate-800 hover:bg-pink-50 disabled:opacity-50 cursor-pointer"
            >
              Применить в промпт
            </button>
            <button
              type="button"
              disabled={savingCustomStyle || !customStylePrompt.trim()}
              onClick={async () => {
                const snippet = customStylePrompt.trim();
                if (!snippet) return;
                const title = customStyleTitle.trim() || snippet.slice(0, 42);
                setSavingCustomStyle(true);
                setCustomStyleFeedback('');
                try {
                  const res = await fetch('/api/templates', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      ...(userId ? { 'x-user-id': String(userId) } : {})
                    },
                    body: JSON.stringify({
                      category: 'image_style',
                      title,
                      description: 'Пользовательский стиль изображения',
                      prompt: snippet,
                      userId: userId || undefined,
                      isPublic: false,
                      configJson: { functionMode: mode, aspectRatio: mode === 'func_829' ? aspectRatio829 : aspectRatioBasic }
                    })
                  });
                  const data = await res.json().catch(() => ({}));
                  if (!res.ok) {
                    throw new Error(data?.error || 'Не удалось сохранить шаблон стиля');
                  }
                  const created = data?.template || data;
                  if (created?.id) {
                    setSelectedImageStyleId(String(created.id));
                  }
                  setPrompt((prev) => {
                    const base = appliedStylePromptRef && prev.includes(appliedStylePromptRef)
                      ? prev.replace(appliedStylePromptRef, '').trim()
                      : prev.trim();
                    return base ? `${base}\n\n${snippet}` : snippet;
                  });
                  setAppliedStylePromptRef(snippet);
                  setStylePickerRefreshKey((k) => k + 1);
                  setCustomStyleTitle('');
                  setCustomStylePrompt('');
                  setCustomStyleFeedback('Сохранено в шаблоны стилей и выбрано');
                } catch (err: any) {
                  setCustomStyleFeedback(err?.message || 'Ошибка сохранения стиля');
                } finally {
                  setSavingCustomStyle(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-extrabold hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              {savingCustomStyle ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <BookmarkPlus className="w-4 h-4" />
              )}
              <span>Сохранить как шаблон стиля</span>
            </button>
          </div>
          {customStyleFeedback && (
            <span className="text-[14px] font-semibold text-pink-700">{customStyleFeedback}</span>
          )}
        </div>
      </div>

      {mode === 'func_829' && (
        <Banana829QuickPresetsBar
          onApplyStylePreset={(preset) => {
            if (preset.aspectRatio) setAspectRatio829(preset.aspectRatio);
            setPrompt((prev) => {
              const base =
                appliedStylePromptRef && prev.includes(appliedStylePromptRef)
                  ? prev.replace(appliedStylePromptRef, '').trim()
                  : prev.trim();
              return base ? `${base}\n\n${preset.promptSnippet}` : preset.promptSnippet;
            });
            setAppliedStylePromptRef(preset.promptSnippet);
          }}
        />
      )}

      <div className="space-y-1.5 min-w-0">
        <AutoGrowVoiceTextarea
          label={
            isScenarioMode && promptMode === 'auto'
              ? 'Пожелания к стилю изображения (необязательно)'
              : 'Описание изображения (промпт)'
          }
          minRows={2}
          maxLength={maxPromptChars}
          value={prompt}
          onChange={setPrompt}
          showClearButton={true}
          headerExtra={
            isScenarioMode ? (
              <VariableInsertDropdown
                variables={scenarioVariables}
                onInsert={(token) =>
                  setPrompt((prev) => (prev ? `${prev} ${token}` : token))
                }
              />
            ) : undefined
          }
          placeholder={
            isScenarioMode && promptMode === 'auto'
              ? 'Например: минимализм, пастельные тона, студийное мягкое освещение...'
              : mode === 'func_829'
              ? 'Опишите картинку, обложку и точный текст на русском (829 🍌🍌🍌, до 20000 символов, до 14 референсов)...'
              : mode === 'func_818'
              ? 'Опишите комикс, сцену, надписи на русском языке или правки для загруженных фото (до 5000 символов)...'
              : mode === 'func_791'
              ? 'Опишите сцену, стиль, структуру инфографики или точный текст на кириллице (до 5000 символов, без ограничений)...'
              : mode === 'func_826'
              ? 'Опишите картинку на русском языке с нужными деталями, небольшим текстом и опорой на референсы (до 5000 символов)...'
              : 'Опишите композицию, освещение, стиль и детали без текста на картинке...'
          }
        />
        <div className="flex items-center justify-end text-[14px] text-slate-600">
          <span>
            {prompt.length} / {maxPromptChars}
          </span>
        </div>
      </div>

      <CollapsibleSection
        title="Пропорции, параметры и референсы"
        icon={<Sliders className="w-4 h-4" />}
        summary={paramsSummary}
        defaultOpen={false}
      >
        {mode === 'func_829' && (
          <Banana829SettingsPanel
            aspectRatio={aspectRatio829}
            onAspectRatioChange={setAspectRatio829}
            background={background829}
            onBackgroundChange={setBackground829}
            imagesUrls={imagesUrls829}
            onImagesUrlsChange={handleSharedRefsChange}
            debug={debug829}
            onDebugChange={setDebug829}
            cost829={cost829}
            userId={userId}
          />
        )}
        <LegacyModelSettingsBlocks
          mode={mode}
          userId={userId}
          aspectRatio818={aspectRatio818}
          onAspectRatio818Change={setAspectRatio818}
          debug818={debug818}
          onDebug818Change={setDebug818}
          imagesUrls818={imagesUrls818}
          aspectRatio791={aspectRatio791}
          onAspectRatio791Change={setAspectRatio791}
          debug791={debug791}
          onDebug791Change={setDebug791}
          imagesUrls791={imagesUrls791}
          aspectRatio826={aspectRatio826}
          onAspectRatio826Change={setAspectRatio826}
          debug826={debug826}
          onDebug826Change={setDebug826}
          filesUrl826={filesUrl826}
          aspectRatioBasic={aspectRatioBasic}
          onAspectRatioBasicChange={setAspectRatioBasic}
          size787={size787}
          onSize787Change={setSize787}
          outputFormat787={outputFormat787}
          onOutputFormat787Change={setOutputFormat787}
          onSharedRefsChange={handleSharedRefsChange}
        />
      </CollapsibleSection>

      {errorMessage && (
        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 border border-rose-300 text-rose-800 text-[14px] font-bold flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span className="break-words">{errorMessage}</span>
          </div>
          <button
            type="button"
            disabled={isGenerating || (!prompt.trim() && !(isScenarioMode && promptMode === 'auto'))}
            onClick={() => runBatchGeneration(effectiveBatchCount, false)}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold shadow-xs hover:opacity-95 disabled:opacity-50 transition-all cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Повторить попытку</span>
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
        <div className="flex items-center gap-2 flex-wrap">
          {onClose && (
            <ResponsiveActionBtn
              icon={<X className="w-4 h-4" />}
              label="Закрыть"
              variant="ghost"
              disabled={isGenerating}
              onClick={onClose}
            />
          )}
          {onSaveConfigOnly && saveConfigButtonLabel && (
            <ResponsiveActionBtn
              icon={<Check className="w-4 h-4" />}
              label={saveConfigButtonLabel}
              variant="secondary"
              disabled={isGenerating}
              onClick={() => onSaveConfigOnly(buildSyncedConfig())}
            />
          )}
        </div>

        <ResponsiveActionBtn
          icon={<Wand2 className="w-4 h-4" />}
          label={
            isScenarioMode
              ? `Протестировать генерацию (${totalCost === 0 ? '0' : totalCost} Иирок)`
              : effectiveBatchCount > 1
              ? `Сгенерировать ${effectiveBatchCount} шт. (${totalCost === 0 ? 'бесплатно' : `${totalCost} Иирок`})`
              : `Сгенерировать (${totalCost === 0 ? 'бесплатно' : `${totalCost} Иирок`})`
          }
          alwaysShowLabel
          variant="primary"
          disabled={isGenerating || (!prompt.trim() && !(isScenarioMode && promptMode === 'auto'))}
          onClick={() => runBatchGeneration(effectiveBatchCount, false)}
        />
      </div>

      <ImageBuilderResultBlock
        generatedUrls={generatedUrls}
        activeIndex={activePreviewIdx}
        onSelectIndex={setActivePreviewIdx}
        onRemoveIndex={(idx) => {
          setGeneratedUrls(prev => {
            const next = prev.filter((_, i) => i !== idx);
            setActivePreviewIdx(cur => Math.min(cur, Math.max(0, next.length - 1)));
            return next;
          });
        }}
        onClearAll={() => {
          setGeneratedUrls([]);
          setActivePreviewIdx(0);
        }}
        onOpenFullscreen={() => setIsFullscreenPreview(true)}
        onGenerateMore={() => runBatchGeneration(1, true)}
        isGenerating={isGenerating}
        allowMultiple={allowMultiple}
        editorFormat={editorFormat}
        defaultTargetMode={defaultTargetMode}
        onApply={(targetMode, singleOnly = false) => {
          if (generatedUrls.length === 0) return;
          const safeIdx = Math.min(activePreviewIdx, generatedUrls.length - 1);
          const chosen = singleOnly ? [generatedUrls[safeIdx]] : generatedUrls;
          const synced = buildSyncedConfig(targetMode, chosen.length);
          if (onApplyResult) {
            onApplyResult(chosen, targetMode, synced);
          } else if (isScenarioMode && onScenarioChange) {
            onScenarioChange(synced);
          }
        }}
      />

      <ImageBuilderWaitingModal
        isOpen={isGenerating}
        functionName={getFunctionLabel()}
        generationSeconds={generationSeconds}
        batchCurrent={batchProgress.current}
        batchTotal={batchProgress.total}
        prompt={prompt || 'Тестовый запрос'}
        onStop={handleStopGeneration}
      />

      <ImageBuilderFullscreenModal
        isOpen={isFullscreenPreview}
        urls={generatedUrls}
        activeIndex={activePreviewIdx}
        onChangeIndex={setActivePreviewIdx}
        onClose={() => setIsFullscreenPreview(false)}
      />
    </div>
  );
};
