import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Image as ImageIcon, Loader2, Sparkles, X } from 'lucide-react';

/**
 * ONLY Image Builder functions that accept a reference image (image-to-image).
 * Non-reference models (`func_787` Free, `func_621` Grok) are intentionally excluded.
 */
export const VK_REFERENCE_ONLY_IMAGE_MODELS = [
  { id: 'func_829', label: '829 🍌🍌🍌 (Nano Banana 3)', desc: 'До 14 референсов, чёткий русский текст', cost: 8 },
  { id: 'func_826', label: '826 Flux', desc: 'До 10 референсов, точное соответствие промпту', cost: 7 },
  { id: 'func_818', label: '818 Muse', desc: 'До 10 фото, стилизация и правки', cost: 9 },
  { id: 'func_791', label: '791 GPT', desc: 'До 16 референсов, инфографика и надписи', cost: 15 }
] as const;

export interface VkReferenceImagePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceImageUrl: string;
  onPersistedAndSelected: (params: {
    permanentUrl: string;
    modelId: string;
    styleHint: string;
  }) => void;
}

export const VkReferenceImagePickerModal: React.FC<VkReferenceImagePickerModalProps> = ({
  isOpen,
  onClose,
  sourceImageUrl,
  onPersistedAndSelected
}) => {
  const [selectedModel, setSelectedModel] = useState<string>('func_829');
  const [styleHint, setStyleHint] = useState('Освежить композицию, чистый свет и современный стиль без водяных знаков');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen || typeof document === 'undefined') return null;

  const handleConfirm = async () => {
    setErrorMsg('');
    setSaving(true);
    try {
      let permanentUrl = sourceImageUrl;
      // Persist temporary VK image URLs to permanent ProTalk storage first
      if (!/file\.pro-talk\.ru/i.test(sourceImageUrl)) {
        const res = await fetch('/api/vk/media/persist-vk-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: sourceImageUrl })
        });
        const data = await res.json();
        if (!res.ok || !data?.ok || !data?.url) {
          throw new Error(data?.error || 'Не удалось сохранить картинку из ВК в постоянную галерею.');
        }
        permanentUrl = data.url;
      }

      onPersistedAndSelected({
        permanentUrl,
        modelId: selectedModel,
        styleHint: styleHint.trim()
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка подготовки референса');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[280] flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/55 via-pink-200/55 via-orange-200/55 via-pink-200/55 to-sky-200/55 backdrop-blur-md overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="my-auto w-full max-w-lg max-h-[88vh] flex flex-col p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/92 via-pink-100/92 via-orange-100/92 via-pink-100/92 to-sky-100/92 backdrop-blur-xl flex flex-col max-h-[calc(88vh-3px)] min-w-0 overflow-hidden">
          <div className="p-4 border-b border-pink-300/80 flex items-start justify-between gap-3 shrink-0">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="p-2 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[17px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent break-words">
                  Переделать картинку по референсу (в разработке)
                </h3>
                <p className="text-[14px] text-slate-800 break-words">
                  Показаны только функции генератора с поддержкой картинки-референса
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/80 hover:bg-white border border-pink-300 cursor-pointer shrink-0"
              aria-label="Закрыть"
            >
              <X className="w-5 h-5 text-pink-600" />
            </button>
          </div>

          <div className="p-4 overflow-y-auto space-y-3.5 text-left min-w-0">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-white/80 border border-rose-300 text-rose-900 text-[14px] font-bold flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="break-words">{errorMsg}</span>
              </div>
            )}

            <div className="rounded-2xl overflow-hidden bg-white/70 border border-pink-300 flex items-center gap-3 p-2.5">
              {sourceImageUrl ? (
                <img
                  src={sourceImageUrl}
                  alt="Исходник из ВК"
                  className="w-20 h-20 rounded-xl object-cover border border-pink-200 shrink-0"
                />
              ) : (
                <div className="w-20 h-20 rounded-xl bg-white flex items-center justify-center shrink-0">
                  <ImageIcon className="w-7 h-7 text-pink-500" />
                </div>
              )}
              <div className="text-[14px] text-slate-800 break-words min-w-0">
                Временная ссылка ВКонтакте автоматически сохранится в вашу постоянную галерею перед переделкой.
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[14px] font-extrabold text-slate-900">
                Выберите функцию с поддержкой референса:
              </div>
              {VK_REFERENCE_ONLY_IMAGE_MODELS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedModel(m.id)}
                  className={`w-full p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                    selectedModel === m.id
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400'
                      : 'bg-white/75 hover:bg-white text-slate-900 border-pink-300'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[14px] font-extrabold break-words">{m.label}</div>
                    <div className={`text-[14px] break-words ${selectedModel === m.id ? 'text-white/95' : 'text-slate-700'}`}>
                      {m.desc}
                    </div>
                  </div>
                  {selectedModel === m.id && <CheckCircle2 className="w-5 h-5 shrink-0" />}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <label className="block text-[14px] font-bold text-slate-900">
                Пожелания по стилю (использует промпт vk_image_restyle_prompt из БД)
              </label>
              <textarea
                rows={2}
                value={styleHint}
                onChange={(e) => setStyleHint(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
            </div>
          </div>

          <div className="p-4 border-t border-pink-300/80 flex flex-wrap justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleConfirm}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>Сохранить и открыть генератор</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
