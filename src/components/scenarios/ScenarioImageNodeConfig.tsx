import React from 'react';
import {
  ImageTargetMode,
  ImageBuilderSyncedConfig
} from '../image-builder/types';
import { UnifiedImageGeneratorPanel } from '../image-builder/core/UnifiedImageGeneratorPanel';
import {
  GradientSelect,
  DEFAULT_SCENARIO_VARIABLES as UI_KIT_SCENARIO_VARS
} from '../ui-kit/GradientDropdown';
import {
  CENSORSHIP_FALLBACK_OPTIONS,
  type CensorshipFallbackMode
} from '../image-builder/banana829/banana829Presets';
import type { PricingConfig } from '../../shared/pricingConfig';
import { toBrowserMediaProxyUrl } from '../../constants/proTalkStorage';

export type ScenarioImageFunctionMode =
  | 'func_829'
  | 'func_787'
  | 'func_621'
  | 'func_826'
  | 'func_818'
  | 'func_791';
export type ScenarioPromptMode = 'auto_context' | 'custom_template';

export interface ScenarioImageCosts {
  cost829?: number;
  cost787: number;
  cost621: number;
  cost826: number;
  cost818?: number;
  cost791?: number;
  pricingConfig?: PricingConfig;
}

export function isScenarioImageNodeType(type?: string): boolean {
  return (
    type === 'ai_generate_image' ||
    type === 'ai_generate_image_with_text' ||
    type === 'ai_generate_image_free' ||
    type === 'ai_generate_image_no_text'
  );
}

export function isScenarioRichVisualNodeType(type?: string): boolean {
  return (
    type === 'rich_part_image' ||
    type === 'rich_part_slideshow' ||
    type === 'rich_part_collage'
  );
}

export function isAnyScenarioVisualBuilderNode(type?: string): boolean {
  return (
    isScenarioImageNodeType(type) ||
    isScenarioRichVisualNodeType(type) ||
    type === 'v2_media_attachment' ||
    type === 'format_media'
  );
}

export function resolveScenarioImageFunction(node?: {
  type?: string;
  config?: Record<string, any>;
} | null): ScenarioImageFunctionMode {
  if (!node) return 'func_829';
  const cfgMode = node.config?.functionMode;
  if (
    cfgMode === 'func_829' ||
    cfgMode === 'func_787' ||
    cfgMode === 'func_621' ||
    cfgMode === 'func_826' ||
    cfgMode === 'func_818' ||
    cfgMode === 'func_791'
  ) {
    return cfgMode;
  }
  if (cfgMode === '829' || cfgMode === 'banana' || cfgMode === 'nano-banana-3') return 'func_829';
  if (cfgMode === 'func_784' || cfgMode === '784' || cfgMode === '826' || cfgMode === 'flux' || cfgMode === 'with_text') {
    return 'func_826';
  }
  if (cfgMode === '818' || cfgMode === 'muse') return 'func_818';
  if (cfgMode === '791' || cfgMode === 'gpt') return 'func_791';
  if (cfgMode === '787' || cfgMode === 'free') return 'func_787';
  if (cfgMode === '621' || cfgMode === 'grok') return 'func_621';
  if (node.type === 'ai_generate_image_with_text') return 'func_826';
  if (node.type === 'ai_generate_image_free' || node.type === 'ai_generate_image_no_text') {
    return 'func_787';
  }
  return 'func_829';
}

export function computeScenarioImageCost(
  node: { type?: string; config?: Record<string, any> } | null | undefined,
  costs: ScenarioImageCosts
): number {
  if (!node) return 0;
  const fnMode = resolveScenarioImageFunction(node);
  const defaultCount =
    node.type === 'rich_part_slideshow' || node.type === 'rich_part_collage'
      ? Number(node.config?.slidesPerPart || node.config?.imageCount || 3)
      : Number(node.config?.imageCount || 1);
  const count = Math.min(10, Math.max(1, defaultCount));
  const unit =
    fnMode === 'func_829'
      ? costs.cost829 ?? 8
      : fnMode === 'func_818'
      ? costs.cost818 ?? 9
      : fnMode === 'func_791'
      ? costs.cost791 ?? 15
      : fnMode === 'func_826'
      ? costs.cost826
      : fnMode === 'func_621'
      ? costs.cost621
      : costs.cost787;
  return unit * count;
}

export function buildScenarioImageSubtitle(
  node: { type?: string; config?: Record<string, any> } | null | undefined,
  scenarioFormat: 'v2' | 'rich' = 'v2'
): string {
  if (!node) return 'Генерация картинки';
  const fnMode = resolveScenarioImageFunction(node);
  const fnLabel =
    fnMode === 'func_829'
      ? '829 🍌🍌🍌'
      : fnMode === 'func_818'
      ? '818 Muse'
      : fnMode === 'func_791'
      ? '791 GPT'
      : fnMode === 'func_826'
      ? '826 Flux'
      : fnMode === 'func_621'
      ? '621 Grok'
      : '787 Free';

  const rawRatio = String(
    node.config?.aspectRatio ||
      (fnMode === 'func_829' || fnMode === 'func_791' || fnMode === 'func_818' || fnMode === 'func_826'
        ? 'auto'
        : '16:9')
  );
  const ratioLabel = rawRatio === 'auto' ? 'авто' : rawRatio;

  if (node.type === 'rich_part_image') {
    return `${fnLabel} · ${ratioLabel} · к частям`;
  }
  if (node.type === 'rich_part_slideshow') {
    const cnt = Math.min(10, Math.max(2, Number(node.config?.slidesPerPart || node.config?.imageCount || 3)));
    return `${fnLabel} · ${ratioLabel} · слайдер по ${cnt}`;
  }
  if (node.type === 'rich_part_collage') {
    const cnt = Math.min(10, Math.max(2, Number(node.config?.slidesPerPart || node.config?.imageCount || 3)));
    return `${fnLabel} · ${ratioLabel} · коллаж по ${cnt}`;
  }

  const count = Math.min(10, Math.max(1, Number(node.config?.imageCount || 1)));
  if (count <= 1) {
    return `${fnLabel} · ${ratioLabel} · 1 кадр`;
  }

  const fmt = (node.config?.messageFormat || scenarioFormat) === 'rich' ? 'rich' : 'v2';
  const target: ImageTargetMode =
    node.config?.mediaType || (fmt === 'rich' ? 'slideshow' : 'album');
  const targetLabel =
    target === 'slideshow' ? 'слайдер' : target === 'collage' ? 'коллаж' : 'альбом';

  return `${fnLabel} · ${count} шт. (${targetLabel})`;
}

interface ScenarioImageNodeConfigProps {
  config: Record<string, any>;
  nodeType: string;
  lastOutput?: Record<string, any>;
  sourcePreviewUrls?: string[];
  scenarioFormat: 'v2' | 'rich';
  costs: ScenarioImageCosts;
  activeUserId?: string;
  userBalance?: number;
  onUpdateConfig: (patch: Record<string, any>, immediateSave?: boolean) => void;
  onOpenConstructor?: () => void;
  onOpenHelp?: (e: React.MouseEvent, key: string, title: string, text: string) => void;
}

export const ScenarioImageNodeConfig: React.FC<ScenarioImageNodeConfigProps> = ({
  config,
  nodeType,
  lastOutput,
  sourcePreviewUrls = [],
  scenarioFormat,
  activeUserId,
  userBalance,
  onUpdateConfig
}) => {
  const activeFn = resolveScenarioImageFunction({ type: nodeType, config });
  const isCustomPrompt =
    config.promptMode === 'custom_template' ||
    (config.promptMode !== 'auto_context' && Boolean(config.imagePrompt));

  const effectiveFormat: 'v2' | 'rich' =
    config.messageFormat === 'rich' || (config.messageFormat !== 'v2' && scenarioFormat === 'rich')
      ? 'rich'
      : 'v2';

  const isRichPartSingle = nodeType === 'rich_part_image';
  const isRichPartMulti = nodeType === 'rich_part_slideshow' || nodeType === 'rich_part_collage';

  const defaultTargetMode: ImageTargetMode =
    nodeType === 'rich_part_slideshow'
      ? 'slideshow'
      : nodeType === 'rich_part_collage'
      ? 'collage'
      : isRichPartSingle
      ? 'photo'
      : (config.mediaType as ImageTargetMode) || (effectiveFormat === 'rich' ? 'photo' : 'photo');

  const initialCount = isRichPartMulti
    ? Math.min(10, Math.max(2, Number(config.slidesPerPart || config.imageCount || 3)))
    : Math.min(10, Math.max(1, Number(config.imageCount || 1)));

  const richVariables =
    effectiveFormat === 'rich'
      ? [
          ...UI_KIT_SCENARIO_VARS,
          { token: '{{part.heading}}', label: 'Заголовок части {{part.heading}}' },
          { token: '{{part.text}}', label: 'Текст части {{part.text}}' }
        ]
      : UI_KIT_SCENARIO_VARS;

  const handleSyncFromPanel = (synced: ImageBuilderSyncedConfig) => {
    const nextPromptMode: ScenarioPromptMode =
      synced.promptMode === 'custom' ? 'custom_template' : 'auto_context';
    const nextMediaType: ImageTargetMode =
      nodeType === 'rich_part_slideshow'
        ? 'slideshow'
        : nodeType === 'rich_part_collage'
        ? 'collage'
        : isRichPartSingle
        ? 'photo'
        : synced.targetMode;

    const prevPromptText = isCustomPrompt ? config.imagePrompt || '' : config.styleHint || '';
    const isPromptTypingChange =
      synced.prompt !== prevPromptText &&
      synced.mode === activeFn &&
      synced.imageCount === initialCount &&
      nextMediaType === defaultTargetMode;

    const canonicalSharedRef = (
      synced.mode === 'func_829'
        ? synced.func829?.images_urls
        : synced.mode === 'func_818'
        ? synced.func818?.images_urls
        : synced.mode === 'func_791'
        ? synced.func791.images_urls
        : synced.mode === 'func_826'
        ? synced.func826?.filesUrl
        : config.referenceUrl || config.images_urls || config.filesUrl || ''
    ) || '';
    const refCapableModel = synced.mode !== 'func_787' && synced.mode !== 'func_621';
    const nextReferenceUrl = refCapableModel
      ? synced.referenceUrl || canonicalSharedRef
      : String(config.referenceUrl || config.images_urls || config.filesUrl || '');
    const nextFilesUrl =
      synced.mode === 'func_826'
        ? synced.func826?.filesUrl || nextReferenceUrl
        : synced.mode === 'func_787' || synced.mode === 'func_621'
        ? String(config.filesUrl || '')
        : nextReferenceUrl;
    const nextImagesUrls = refCapableModel
      ? nextReferenceUrl
      : String(config.images_urls || config.referenceUrl || '');

    onUpdateConfig(
      {
        functionMode: synced.mode,
        aspectRatio: synced.aspectRatio,
        imageCount: synced.imageCount,
        ...(isRichPartMulti ? { slidesPerPart: Math.max(2, synced.imageCount) } : {}),
        mediaType: nextMediaType,
        promptMode: nextPromptMode,
        ...(nextPromptMode === 'custom_template'
          ? { imagePrompt: synced.prompt }
          : { styleHint: synced.prompt }),
        referenceUrl: nextReferenceUrl,
        filesUrl: nextFilesUrl,
        images_urls: nextImagesUrls,
        ai_model:
          synced.mode === 'func_829'
            ? 'nano-banana-3'
            : synced.mode === 'func_818'
            ? 'muse-image'
            : synced.mode === 'func_826'
            ? 'flux-826'
            : synced.func787.ai_model,
        size: synced.func787.size,
        resolution: synced.mode === 'func_829' || synced.mode === 'func_826' ? '1K' : config.resolution,
        quality: synced.mode === 'func_826' ? 'low' : 'auto',
        output_format:
          synced.mode === 'func_829'
            ? synced.func829?.background === 'transparent'
              ? 'png'
              : 'jpg'
            : synced.mode === 'func_826'
            ? 'png'
            : synced.func787.output_format,
        response_format: 'url',
        images: '',
        images_url: '',
        background:
          synced.mode === 'func_829' ? synced.func829?.background || 'opaque' : 'auto',
        mode: 'sync',
        debug:
          synced.mode === 'func_829'
            ? Boolean(synced.func829?.debug)
            : synced.mode === 'func_818'
            ? Boolean(synced.func818?.debug)
            : synced.mode === 'func_826'
            ? Boolean(synced.func826?.debug)
            : synced.mode === 'func_791'
            ? synced.func791.debug
            : false
      },
      !isPromptTypingChange
    );
  };

  const useSourceRefsEnabled = config.useSourceImageReferences !== false;
  const maxRefsForActiveModel =
    activeFn === 'func_791'
      ? 16
      : activeFn === 'func_829'
      ? 14
      : activeFn === 'func_818' || activeFn === 'func_826'
      ? 10
      : activeFn === 'func_787'
      ? 4
      : 0;
  const effectiveSourceRefsPreview = Array.from(
    new Set([
      ...(Array.isArray(lastOutput?.referenceUrlsUsed) ? lastOutput!.referenceUrlsUsed : []),
      ...sourcePreviewUrls
    ].map((u) => String(u || '').trim()).filter(Boolean))
  ).slice(0, maxRefsForActiveModel);
  const refsSupportedByModel = maxRefsForActiveModel > 0;
  const censorshipFallbackMode: CensorshipFallbackMode =
    config.censorshipFallbackMode === 'retry_safe_787' ||
    config.censorshipFallbackMode === 'continue_without_image'
      ? config.censorshipFallbackMode
      : 'stop_free';

  return (
    <div className="space-y-3">
      <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 space-y-2.5 text-[14px]">
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={useSourceRefsEnabled}
            onChange={(e) =>
              onUpdateConfig({ useSourceImageReferences: e.target.checked }, true)
            }
            className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 cursor-pointer shrink-0"
          />
          <span className="min-w-0">
            <span className="font-bold text-slate-900 block leading-snug">
              Автоматически подгружать оригинальные фото из Rss и Парсера как референсы
            </span>
            <span className="text-[14px] text-slate-700 block leading-snug mt-0.5">
              {refsSupportedByModel
                ? `В сериях и каруселях прошлые сгенерированные кадры также автоматически передаются как референсы до лимита модели (текущая модель — до ${maxRefsForActiveModel} шт.; 791 GPT — до 16, 829 🍌🍌🍌 — до 14, 826 Flux и 818 Muse — до 10, 787 Free — до 4).`
                : 'Для модели 621 Grok референсы не поддерживаются — переключитесь на 829 🍌🍌🍌, 826 Flux, 818 Muse, 791 GPT или 787 Free.'}
            </span>
          </span>
        </label>

        {useSourceRefsEnabled && refsSupportedByModel && effectiveSourceRefsPreview.length > 0 && (
          <div className="pt-2 border-t border-pink-200/80 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">
                Доступные фото-референсы из источника ({effectiveSourceRefsPreview.length}):
              </span>
              <button
                type="button"
                onClick={() => {
                  const joined = effectiveSourceRefsPreview.join(',');
                  onUpdateConfig(
                    activeFn === 'func_826'
                      ? { filesUrl: joined, referenceUrl: joined, images_urls: joined }
                      : { referenceUrl: joined, images_urls: joined },
                    true
                  );
                }}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold cursor-pointer hover:opacity-95"
              >
                Закрепить в ручных референсах
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {effectiveSourceRefsPreview.slice(0, 6).map((url, idx) => (
                <a
                  key={`${url}_${idx}`}
                  href={toBrowserMediaProxyUrl(url, { silent: false })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block w-14 h-14 rounded-xl overflow-hidden border border-pink-300 bg-white/90 shrink-0"
                  title={url}
                >
                  <img src={toBrowserMediaProxyUrl(url)} alt={`Референс ${idx + 1}`} className="w-full h-full object-cover" />
                </a>
              ))}
            </div>
          </div>
        )}
      </div>

      {activeFn === 'func_829' && (
        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 border border-pink-300 text-[14px]">
          <GradientSelect
            label="Защита от цензуры для автосценариев (829 🍌🍌🍌)"
            value={censorshipFallbackMode}
            onChange={(val) =>
              onUpdateConfig({ censorshipFallbackMode: val as CensorshipFallbackMode }, true)
            }
            options={CENSORSHIP_FALLBACK_OPTIONS}
          />
        </div>
      )}

      <UnifiedImageGeneratorPanel
        isScenarioMode={true}
        promptMode={isCustomPrompt ? 'custom' : 'auto'}
      onPromptModeChange={(m) =>
        onUpdateConfig(
          { promptMode: m === 'custom' ? 'custom_template' : 'auto_context' },
          true
        )
      }
      scenarioVariables={richVariables}
      onScenarioChange={handleSyncFromPanel}
      editorFormat={effectiveFormat}
      defaultTargetMode={defaultTargetMode}
      allowMultiple={!isRichPartSingle}
      initialCount={initialCount}
      initialPrompt={isCustomPrompt ? config.imagePrompt || '' : config.styleHint || ''}
      initialMode={activeFn}
      initialAspectRatio={
        config.aspectRatio ||
        (activeFn === 'func_829' || activeFn === 'func_791' || activeFn === 'func_818' || activeFn === 'func_826'
          ? 'auto'
          : '16:9')
      }
      initialReferenceUrl={config.referenceUrl || config.images_urls || config.filesUrl || ''}
      initialFunc829Config={{
        aspect_ratio: config.aspectRatio || 'auto',
        background:
          config.background === 'transparent'
            ? 'transparent'
            : config.background === 'auto'
            ? 'auto'
            : 'opaque',
        images_urls: config.referenceUrl || config.images_urls || config.filesUrl || '',
        resolution: '1K',
        debug: Boolean(config.debug)
      }}
      initialFunc787Config={{
        size: config.size || '1024x1024',
        quality: 'auto',
        output_format: config.output_format || 'png',
        response_format: 'url',
        images: '',
        images_url: '',
        background: 'auto',
        mode: 'sync',
        debug: false
      }}
      initialFunc826Config={{
        aspect_ratio: config.aspectRatio || 'auto',
        filesUrl: config.referenceUrl || config.filesUrl || config.images_urls || '',
        debug: Boolean(config.debug)
      }}
      initialFunc791Config={{
        aspect_ratio: config.aspectRatio || 'auto',
        images_urls: config.referenceUrl || config.images_urls || config.filesUrl || '',
        debug: Boolean(config.debug)
      }}
      initialFunc818Config={{
        aspect_ratio: config.aspectRatio || 'auto',
        images_urls: config.referenceUrl || config.images_urls || config.filesUrl || '',
        debug: Boolean(config.debug)
      }}
      onApplyResult={(urls, targetMode, synced) => {
        handleSyncFromPanel(synced);
        if (urls && urls.length > 0) {
          onUpdateConfig(
            {
              imageUrls: urls,
              imageUrl: urls[0],
              mediaType: isRichPartSingle ? 'photo' : targetMode,
              imageCount: urls.length
            },
            true
          );
        }
      }}
        userId={activeUserId}
        userBalance={userBalance}
      />
    </div>
  );
};
