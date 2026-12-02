import React, { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Edit3, Eye, Sparkles } from 'lucide-react';
import { GradientModalShell, UnboxedMetaLine } from '../ui-kit/ResponsiveActionBtn';
import type { GenerationTemplateItem } from './useTemplatesCatalog';

interface TemplateExampleModalProps {
  template: GenerationTemplateItem | null;
  onClose: () => void;
  onApply?: (template: GenerationTemplateItem) => void;
  onEdit?: (template: GenerationTemplateItem) => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  post_style: 'Стиль поста',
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

export const TemplateExampleModal: React.FC<TemplateExampleModalProps> = ({
  template,
  onClose,
  onApply,
  onEdit
}) => {
  const [showPrompt, setShowPrompt] = useState(false);

  if (!template) return null;

  const hasText = Boolean(template.exampleText && template.exampleText.trim().length > 0);
  const mediaList = Array.isArray(template.exampleMediaUrls)
    ? template.exampleMediaUrls.filter(Boolean)
    : [];
  const hasExample = hasText || mediaList.length > 0;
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
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-103"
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
      <div className="space-y-4 text-[14px]">
        <UnboxedMetaLine
          items={[
            CATEGORY_LABELS[template.category] || 'Шаблон',
            template.isPublic ? 'Публичный' : 'Личный',
            hasExample ? 'Живой пример сохранён' : 'Пример ожидает первого запуска',
            updatedStr ? `Обновлён ${updatedStr}` : ''
          ]}
        />

        {hasExample ? (
          <div className="space-y-3">
            {mediaList.length > 0 && (
              <div
                className={`grid gap-2.5 ${
                  mediaList.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                }`}
              >
                {mediaList.map((url, idx) => (
                  <div
                    key={`${url}_${idx}`}
                    className="rounded-2xl overflow-hidden border border-pink-300 bg-white/80"
                  >
                    <img
                      src={url}
                      alt={`${template.title} пример ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[300px] object-cover block"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  </div>
                ))}
              </div>
            )}

            {hasText && (
              <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300/90 text-slate-900 whitespace-pre-wrap break-words leading-relaxed">
                {template.exampleText}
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
            className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left font-bold text-slate-900 cursor-pointer hover:brightness-103"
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
