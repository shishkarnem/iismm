import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Edit3,
  Eye,
  Images,
  Sparkles
} from 'lucide-react';
import { GradientModalShell, UnboxedMetaLine } from '../ui-kit/ResponsiveActionBtn';
import { RichPreviewRenderer } from '../post-editor/preview/RichPreviewRenderer';
import type { GenerationTemplateItem } from './useTemplatesCatalog';

interface TemplateExampleModalProps {
  template: GenerationTemplateItem | null;
  onClose: () => void;
  onApply?: (template: GenerationTemplateItem) => void;
  onEdit?: (template: GenerationTemplateItem) => void;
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

function detectIsRichExample(template: GenerationTemplateItem): boolean {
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

export const TemplateExampleModal: React.FC<TemplateExampleModalProps> = ({
  template,
  onClose,
  onApply,
  onEdit
}) => {
  const [showPrompt, setShowPrompt] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);

  useEffect(() => {
    setSlideIdx(0);
    setShowPrompt(false);
  }, [template?.id]);

  if (!template) return null;

  const hasText = Boolean(template.exampleText && template.exampleText.trim().length > 0);
  const mediaList = Array.isArray(template.exampleMediaUrls)
    ? template.exampleMediaUrls.filter(Boolean)
    : [];
  const hasExample = hasText || mediaList.length > 0;
  const isRichExample = detectIsRichExample(template);
  const safeSlideIdx = mediaList.length > 0 ? Math.min(slideIdx, mediaList.length - 1) : 0;

  const updatedStr = template.exampleUpdatedAt
    ? new Date(template.exampleUpdatedAt).toLocaleDateString('ru-RU', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      })
    : '';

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
          <div className="flex items-center gap-2">
            {onEdit && !template.isSystem && (
              <button
                type="button"
                onClick={() => {
                  const current = template;
                  onClose();
                  onEdit(current);
                }}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-103"
              >
                <Edit3 size={15} className="text-pink-600" />
                <span>Редактировать шаблон</span>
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
            template.isPublic ? 'Публичный' : 'Личный',
            mediaList.length > 1
              ? `Карусель: ${mediaList.length} слайда`
              : hasExample
              ? 'Живой пример сохранён'
              : 'Пример ожидает первого запуска',
            updatedStr ? `Обновлён ${updatedStr}` : ''
          ]}
        />

        {hasExample ? (
          <div className="space-y-3 min-w-0">
            {mediaList.length === 1 && (
              <div className="rounded-2xl overflow-hidden border border-pink-300 bg-white/75 p-1">
                <img
                  src={mediaList[0]}
                  alt={`${template.title} пример`}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[340px] object-contain rounded-xl mx-auto block"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
              </div>
            )}

            {mediaList.length > 1 && (
              <div className="rounded-2xl border border-pink-300 bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 p-2.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-[14px] font-bold text-slate-900">
                  <span className="inline-flex items-center gap-1.5 text-pink-700">
                    <Images size={16} className="shrink-0" />
                    <span>Серия иллюстраций</span>
                  </span>
                  <span className="px-2.5 py-0.5 rounded-lg bg-white/85 border border-pink-300 text-[14px] text-slate-900">
                    Слайд {safeSlideIdx + 1} из {mediaList.length}
                  </span>
                </div>

                <div className="relative rounded-xl overflow-hidden border border-pink-200 bg-white/70">
                  <img
                    src={mediaList[safeSlideIdx]}
                    alt={`${template.title} слайд ${safeSlideIdx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-[320px] object-contain mx-auto block"
                  />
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

                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {mediaList.map((mUrl, idx) => (
                    <button
                      key={`${mUrl}_${idx}`}
                      type="button"
                      onClick={() => setSlideIdx(idx)}
                      className={`rounded-xl overflow-hidden border-2 transition-all cursor-pointer bg-white/80 ${
                        idx === safeSlideIdx
                          ? 'border-pink-500 shadow-sm scale-[1.02]'
                          : 'border-pink-200 opacity-80 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={mUrl}
                        alt={`Кадр ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-16 object-cover block"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {hasText && (
              <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300/90 text-slate-900 min-w-0">
                <div className="mb-2 text-[14px] font-bold text-pink-700">
                  {isRichExample ? 'Оформление в формате статьи (Rich):' : 'Оформление для Telegram (v2):'}
                </div>
                <RichPreviewRenderer content={template.exampleText} isRich={isRichExample} />
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/70 via-pink-100/70 via-orange-100/70 via-pink-100/70 to-sky-100/70 border border-pink-300 text-slate-900 space-y-1.5">
            <div className="font-bold flex items-center gap-1.5">
              <Sparkles size={16} className="text-pink-600 shrink-0" />
              <span>Пример появится после первого запуска</span>
            </div>
            <p className="text-[14px] text-slate-700 leading-relaxed">
              При первой реальной генерации текста или картинки по этому шаблону сервис автоматически сохранит сюда живой результат. Свой текст примера можно также добавить при редактировании шаблона.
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
