import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CopyPlus,
  Edit3,
  ExternalLink,
  Eye,
  Images,
  Loader2,
  Play,
  Radio,
  Sparkles
} from 'lucide-react';
import { GradientModalShell, UnboxedMetaLine } from '../ui-kit/ResponsiveActionBtn';
import { RichPreviewRenderer } from '../post-editor/preview/RichPreviewRenderer';
import { isVideoMediaUrl } from '../../utils/urlUtils';
import { sanitizeHttpUrl } from '../../shared/ecosystemProductsConfig';
import { toBrowserMediaProxyUrl } from '../../constants/proTalkStorage';
import type {
  GenerationTemplateItem,
  TemplateLastExampleMeta
} from './useTemplatesCatalog';

interface TemplateExampleModalProps {
  template: GenerationTemplateItem | null;
  onClose: () => void;
  onApply?: (template: GenerationTemplateItem) => void;
  onEdit?: (template: GenerationTemplateItem) => void;
  allowEditSystem?: boolean;
  onDuplicateAsCustom?: (template: GenerationTemplateItem) => void;
  onRunExampleTest?: (template: GenerationTemplateItem) => Promise<void> | void;
  isRunningExampleTest?: boolean;
}

const CATEGORY_LABELS: Record<string, string> = {
  post_style: 'Стиль поста v2',
  post_style_rich: 'Стиль статьи Rich',
  v2_structure: 'Макет поста v2',
  rich_structure: 'Макет статьи Rich',
  image_style: 'Стиль картинки',
  carousel_template: 'Шаблон карусели',
  album_template: 'Шаблон фотоальбома',
  scenario_v2: 'Сценарий v2',
  scenario_rich: 'Сценарий Rich',
  neuroplan_template: 'Шаблон нейроплана',
  onboarding_template: 'Шаблон старта'
};

function detectIsRichExample(
  template: GenerationTemplateItem,
  meta?: TemplateLastExampleMeta | null
): boolean {
  if (meta?.messageFormat === 'rich') return true;
  if (meta?.messageFormat === 'v2') return false;
  if (
    template.category === 'rich_structure' ||
    template.category === 'scenario_rich' ||
    template.category === 'post_style_rich'
  ) {
    return true;
  }
  if (
    template.category === 'v2_structure' ||
    template.category === 'scenario_v2' ||
    template.category === 'post_style'
  ) {
    return false;
  }
  const text = String(template.exampleText || '');
  if (!text) return false;
  return /(^|\n)#{1,4}\s|<aside\b|<details\b|<tg-button|\n\|.+\|\n|(^|\n)-\s\[[ xX]\]\s/m.test(text);
}

function buildFullSentPostContent(
  template: GenerationTemplateItem,
  meta: TemplateLastExampleMeta | null,
  isRichExample: boolean
): string {
  const rawBody = String(template.exampleText || '').trim();
  const parts: string[] = [];

  const titleStr = String(meta?.title || '').trim();
  if (meta?.includeTitleInPost && titleStr) {
    const firstLine = rawBody.split('\n')[0]?.trim() || '';
    const alreadyHasTitle =
      firstLine.toLowerCase().includes(titleStr.toLowerCase()) ||
      rawBody.toLowerCase().startsWith(titleStr.toLowerCase());
    if (!alreadyHasTitle) {
      parts.push(isRichExample ? `# ${titleStr}` : `**${titleStr}**`);
    }
  }

  if (rawBody) {
    parts.push(rawBody);
  }

  const sigStr = String(meta?.signature || '').trim();
  if (sigStr && !rawBody.includes(sigStr)) {
    parts.push(sigStr);
  }

  return parts.join('\n\n').trim();
}

export const TemplateExampleModal: React.FC<TemplateExampleModalProps> = ({
  template,
  onClose,
  onApply,
  onEdit,
  allowEditSystem = false,
  onDuplicateAsCustom,
  onRunExampleTest,
  isRunningExampleTest = false
}) => {
  const [showPrompt, setShowPrompt] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);

  useEffect(() => {
    setSlideIdx(0);
    setShowPrompt(false);
  }, [template?.id]);

  if (!template) return null;

  const lastMeta = (
    template.configJson?.lastExampleMeta &&
    typeof template.configJson.lastExampleMeta === 'object'
      ? template.configJson.lastExampleMeta
      : null
  ) as TemplateLastExampleMeta | null;

  const isRichExample = detectIsRichExample(template, lastMeta);
  const fullPostContent = buildFullSentPostContent(template, lastMeta, isRichExample);
  const hasText = fullPostContent.length > 0;
  const mediaList = Array.isArray(template.exampleMediaUrls)
    ? template.exampleMediaUrls.filter(Boolean)
    : [];
  const hasExample = hasText || mediaList.length > 0;
  const safeSlideIdx = mediaList.length > 0 ? Math.min(slideIdx, mediaList.length - 1) : 0;
  const inlineButtonRows = Array.isArray(lastMeta?.inlineButtons)
    ? lastMeta.inlineButtons.filter((row) => Array.isArray(row) && row.length > 0)
    : [];

  const dateSource = lastMeta?.publishedAt || template.exampleUpdatedAt;
  const updatedStr = dateSource
    ? new Date(dateSource).toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
    : '';

  const canEditTemplate = Boolean(onEdit && (!template.isSystem || allowEditSystem));

  return (
    <GradientModalShell
      open={Boolean(template)}
      onClose={onClose}
      title={template.title}
      subtitle={template.description}
      icon={<Eye size={18} />}
      maxWidthClass="max-w-2xl"
      footer={
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {canEditTemplate && onEdit && (
              <button
                type="button"
                onClick={() => {
                  const current = template;
                  onClose();
                  onEdit(current);
                }}
                className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-103"
              >
                <Edit3 size={15} className="text-pink-600 shrink-0" />
                <span>Редактировать</span>
              </button>
            )}
            {onDuplicateAsCustom && (
              <button
                type="button"
                onClick={() => {
                  const current = template;
                  onClose();
                  onDuplicateAsCustom(current);
                }}
                className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CopyPlus size={15} className="text-pink-600 shrink-0" />
                <span>Создать свой</span>
              </button>
            )}
            {onRunExampleTest && (
              <button
                type="button"
                disabled={isRunningExampleTest}
                onClick={() => onRunExampleTest(template)}
                className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-pink-700 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isRunningExampleTest ? (
                  <Loader2 size={15} className="animate-spin shrink-0" />
                ) : (
                  <Play size={15} className="shrink-0" />
                )}
                <span>Обновить пример (@restreamsav)</span>
              </button>
            )}
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-slate-900 text-[14px] font-bold cursor-pointer hover:bg-white"
            >
              Закрыть
            </button>
            {onApply && (
              <button
                type="button"
                onClick={() => {
                  onApply(template);
                  onClose();
                }}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold shadow-md hover:brightness-105 cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Check size={16} />
                <span>Применить этот шаблон</span>
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-[14px] min-w-0">
        <UnboxedMetaLine
          items={[
            CATEGORY_LABELS[template.category] || 'Шаблон',
            template.isPublic ? 'Публичный' : 'Свой',
            lastMeta?.isLastSentPost
              ? 'Последний отправленный пост'
              : mediaList.length > 1
              ? `Карусель: ${mediaList.length} слайда`
              : hasExample
              ? 'Живой пример сохранён'
              : 'Пример ожидает запуска',
            lastMeta?.channel ? `Канал ${lastMeta.channel}` : '',
            updatedStr ? `Отправлен ${updatedStr}` : ''
          ]}
        />

        {hasExample ? (
          <div className="rounded-2xl p-[1.5px] bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-xs min-w-0">
            <div className="rounded-[14.5px] bg-gradient-to-r from-sky-50/92 via-pink-50/92 via-orange-50/92 via-pink-50/92 to-sky-50/92 p-3.5 sm:p-4 space-y-3 min-w-0">
              {/* Header of full Telegram post card preview */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-pink-200/80 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="p-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
                    <Radio size={15} />
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold text-[14px] text-slate-900 break-words">
                      {lastMeta?.channel || '@restreamsav'}
                    </div>
                    <div className="text-[14px] text-slate-700 break-words">
                      {lastMeta?.isLastSentPost
                        ? 'Полный предпоказ последнего отправленного поста'
                        : isRichExample
                        ? 'Полное оформление статьи (Rich)'
                        : 'Полное оформление поста (Telegram v2)'}
                    </div>
                  </div>
                </div>
                {updatedStr && (
                  <span className="text-[14px] font-semibold text-pink-700 shrink-0">
                    {updatedStr}
                  </span>
                )}
              </div>

              {/* Single photo or video */}
              {mediaList.length === 1 && (
                <div className="rounded-2xl overflow-hidden border border-pink-300 bg-white/80 p-1">
                  {isVideoMediaUrl(mediaList[0]) ? (
                    <video
                      src={toBrowserMediaProxyUrl(mediaList[0])}
                      controls
                      playsInline
                      className="w-full max-h-[380px] object-contain rounded-xl mx-auto block"
                    />
                  ) : (
                    <img
                      src={toBrowserMediaProxyUrl(mediaList[0])}
                      alt={`${template.title} пример`}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[420px] object-contain rounded-xl mx-auto block"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  )}
                </div>
              )}

              {/* Carousel / Album */}
              {mediaList.length > 1 && (
                <div className="rounded-2xl border border-pink-300 bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[14px] font-bold text-slate-900">
                    <span className="inline-flex items-center gap-1.5 text-pink-700">
                      <Images size={16} className="shrink-0" />
                      <span>Серия иллюстраций / карусель</span>
                    </span>
                    <span className="px-2.5 py-0.5 rounded-lg bg-white/85 border border-pink-300 text-[14px] text-slate-900">
                      Слайд {safeSlideIdx + 1} из {mediaList.length}
                    </span>
                  </div>

                  <div className="relative rounded-xl overflow-hidden border border-pink-200 bg-white/75">
                    {isVideoMediaUrl(mediaList[safeSlideIdx]) ? (
                      <video
                        src={toBrowserMediaProxyUrl(mediaList[safeSlideIdx])}
                        controls
                        playsInline
                        className="w-full max-h-[360px] object-contain mx-auto block"
                      />
                    ) : (
                      <img
                        src={toBrowserMediaProxyUrl(mediaList[safeSlideIdx])}
                        alt={`${template.title} слайд ${safeSlideIdx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-[380px] object-contain mx-auto block"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setSlideIdx((prev) => (prev - 1 + mediaList.length) % mediaList.length)
                      }
                      title="Предыдущий слайд"
                      className="absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shadow-md cursor-pointer"
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSlideIdx((prev) => (prev + 1) % mediaList.length)}
                      title="Следующий слайд"
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shadow-md cursor-pointer"
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {mediaList.map((mUrl, idx) => (
                      <button
                        key={`${mUrl}_${idx}`}
                        type="button"
                        onClick={() => setSlideIdx(idx)}
                        className={`rounded-xl overflow-hidden border-2 transition-all cursor-pointer bg-white/80 ${
                          idx === safeSlideIdx
                            ? 'border-pink-500 shadow-sm scale-[1.02]'
                            : 'border-pink-200 opacity-85 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={toBrowserMediaProxyUrl(mUrl)}
                          alt={`Кадр ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-16 object-cover block"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Complete formatted body (no clipping) */}
              {hasText && (
                <div className="p-3.5 rounded-2xl bg-white/80 border border-pink-200/90 text-slate-900 min-w-0 break-words">
                  <RichPreviewRenderer content={fullPostContent} isRich={isRichExample} />
                </div>
              )}

              {/* Telegram Inline Keyboard preview underneath post */}
              {inlineButtonRows.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {inlineButtonRows.map((row: any[], rIdx: number) => (
                    <div
                      key={`btn-row-${rIdx}`}
                      className="grid gap-1.5"
                      style={{
                        gridTemplateColumns: `repeat(${Math.max(1, Math.min(4, row.length))}, minmax(0, 1fr))`
                      }}
                    >
                      {row.map((btn: any, bIdx: number) => {
                        const label = String(btn?.text || btn?.label || 'Открыть').trim();
                        const safeHref = sanitizeHttpUrl(btn?.url);
                        if (safeHref) {
                          return (
                            <a
                              key={`btn-${rIdx}-${bIdx}`}
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold flex items-center justify-center gap-1.5 shadow-xs hover:brightness-105 text-center min-w-0 break-words"
                            >
                              <span className="break-words">{label}</span>
                              <ExternalLink size={14} className="shrink-0" />
                            </a>
                          );
                        }
                        return (
                          <div
                            key={`btn-${rIdx}-${bIdx}`}
                            className="px-3 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold flex items-center justify-center gap-1.5 shadow-xs text-center min-w-0 break-words"
                          >
                            <span className="break-words">{label}</span>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/70 via-pink-100/70 via-orange-100/70 via-pink-100/70 to-sky-100/70 border border-pink-300 text-slate-900 space-y-1.5">
            <div className="font-bold flex items-center gap-1.5">
              <Sparkles size={16} className="text-pink-600 shrink-0" />
              <span>Пример появится после первого запуска</span>
            </div>
            <p className="text-[14px] text-slate-700 leading-relaxed">
              При первой реальной отправке поста по этому шаблону сервис сохранит сюда полный вид последнего опубликованного поста (картинки/карусель, текст, подпись и кнопки).
            </p>
          </div>
        )}

        <div className="rounded-2xl border border-pink-300/80 bg-gradient-to-r from-sky-100/60 via-pink-100/60 via-orange-100/60 via-pink-100/60 to-sky-100/60 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowPrompt((prev) => !prev)}
            className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left font-bold text-slate-900 cursor-pointer hover:brightness-103 text-[14px]"
          >
            <span>Как настроена подача и инструкция для нейросети</span>
            {showPrompt ? (
              <ChevronUp size={17} className="text-pink-600 shrink-0" />
            ) : (
              <ChevronDown size={17} className="text-pink-600 shrink-0" />
            )}
          </button>
          {showPrompt && (
            <div className="px-4 pb-3.5 pt-1 text-[14px] text-slate-800 whitespace-pre-wrap break-words leading-relaxed border-t border-pink-200/70">
              {template.prompt}
            </div>
          )}
        </div>
      </div>
    </GradientModalShell>
  );
};
