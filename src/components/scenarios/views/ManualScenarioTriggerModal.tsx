import React, { useEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Link2,
  Loader2,
  Play,
  Plus,
  Trash2,
  Upload,
  FolderOpen,
  X
} from 'lucide-react';
import { ScenarioModalShell } from './ScenarioModals';
import { ResponsiveActionBtn } from '../../ui-kit/ResponsiveActionBtn';
import { CachedMediaImage } from '../../CachedMediaImage';
import { normalizeProTalkMediaUrl } from '../../../constants/proTalkStorage';

const MAX_MEDIA_ITEMS = 10;

export interface ManualScenarioTriggerPayload {
  text: string;
  parsedText: string;
  messageFormat: 'v2' | 'rich';
  targetFormatOverride: 'v2' | 'rich';
  imageUrls: string[];
  attachmentUrls: string[];
  imageUrl?: string;
  attachmentType: 'none' | 'photo' | 'album' | 'video';
  mediaItems: Array<{ type: 'photo' | 'video'; url: string }>;
}

interface GalleryFileItem {
  id: string;
  name: string;
  url: string;
  fileType: string;
}

interface ManualScenarioTriggerModalProps {
  isOpen: boolean;
  scenarioName: string;
  defaultFormat: 'v2' | 'rich';
  activeUserId: string;
  isExecuting: boolean;
  totalWorkflowCost: number;
  onClose: () => void;
  onSubmit: (payload: ManualScenarioTriggerPayload) => void;
}

function isVideoUrl(url: string): boolean {
  return /\.(mp4|mov|webm|m4v)(\?|$)/i.test(url);
}

export const ManualScenarioTriggerModal: React.FC<ManualScenarioTriggerModalProps> = ({
  isOpen,
  scenarioName,
  defaultFormat,
  activeUserId,
  isExecuting,
  totalWorkflowCost,
  onClose,
  onSubmit
}) => {
  const [text, setText] = useState('');
  const [messageFormat, setMessageFormat] = useState<'v2' | 'rich'>(defaultFormat);
  const [mediaTab, setMediaTab] = useState<'upload' | 'link' | 'gallery'>('upload');
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [linkInput, setLinkInput] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [galleryItems, setGalleryItems] = useState<GalleryFileItem[]>([]);
  const [isLoadingGallery, setIsLoadingGallery] = useState(false);
  const [galleryLoaded, setGalleryLoaded] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMessageFormat(defaultFormat);
      setErrorText(null);
    }
  }, [isOpen, defaultFormat]);

  useEffect(() => {
    if (!isOpen || mediaTab !== 'gallery' || galleryLoaded) return;
    let active = true;
    setIsLoadingGallery(true);
    fetch(`/api/files?userId=${encodeURIComponent(activeUserId || 'admin')}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const rawList = Array.isArray(data?.files) ? data.files : Array.isArray(data) ? data : [];
        const mapped: GalleryFileItem[] = rawList
          .map((f: any) => {
            const rawUrl = String(f.fullUrl || f.url || f.originalUrl || '').trim();
            const normalized = normalizeProTalkMediaUrl(rawUrl) || rawUrl;
            const fullUrl = normalized.startsWith('http')
              ? normalized
              : normalized
              ? `${window.location.origin}${normalized.startsWith('/') ? '' : '/'}${normalized}`
              : '';
            return {
              id: String(f.id || rawUrl),
              name: String(f.name || f.originalName || rawUrl.split('/').pop() || 'Файл'),
              url: fullUrl,
              fileType: String(f.fileType || f.mimeType || f.type || '').toLowerCase()
            };
          })
          .filter(
            (item: GalleryFileItem) =>
              Boolean(item.url) &&
              (item.fileType.includes('image') ||
                item.fileType.includes('video') ||
                /\.(jpg|jpeg|png|webp|gif|mp4|mov|webm)(\?|$)/i.test(item.url))
          );
        setGalleryItems(mapped);
        setGalleryLoaded(true);
      })
      .catch(() => {
        if (active) setGalleryItems([]);
      })
      .finally(() => {
        if (active) setIsLoadingGallery(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, mediaTab, galleryLoaded, activeUserId]);

  if (!isOpen) return null;

  const appendUrl = (rawUrl: string) => {
    const clean = (normalizeProTalkMediaUrl(rawUrl.trim()) || rawUrl.trim());
    if (!clean) return;
    if (!/^https?:\/\//i.test(clean)) {
      setErrorText('Укажите корректную ссылку, начинающуюся с https:// или http://');
      return;
    }
    setMediaUrls((prev) => {
      if (prev.includes(clean)) return prev;
      if (prev.length >= MAX_MEDIA_ITEMS) {
        setErrorText(`Можно прикрепить максимум ${MAX_MEDIA_ITEMS} медиафайлов.`);
        return prev;
      }
      setErrorText(null);
      return [...prev, clean];
    });
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remaining = MAX_MEDIA_ITEMS - mediaUrls.length;
    if (remaining <= 0) {
      setErrorText(`Достигнут лимит в ${MAX_MEDIA_ITEMS} медиафайлов.`);
      return;
    }
    const slice = Array.from(files).slice(0, remaining);
    setIsUploading(true);
    setErrorText(null);
    try {
      for (const file of slice) {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('userId', activeUserId || 'admin');
        const res = await fetch('/api/upload', {
          method: 'POST',
          headers: { 'x-user-id': activeUserId || 'admin' },
          body: formData
        });
        const data = await res.json();
        const url = String(data?.directUrl || data?.url || data?.fullUrl || data?.file?.url || '').trim();
        if (!res.ok || !url) {
          throw new Error(data?.error || 'Не удалось загрузить файл');
        }
        appendUrl(url);
      }
      setGalleryLoaded(false);
    } catch (err: any) {
      setErrorText(err?.message || 'Ошибка загрузки файла');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddLink = () => {
    if (!linkInput.trim()) return;
    appendUrl(linkInput.trim());
    setLinkInput('');
  };

  const handleRemoveMedia = (url: string) => {
    setMediaUrls((prev) => prev.filter((item) => item !== url));
  };

  const handleLaunch = () => {
    const cleanText = text.trim();
    if (!cleanText && mediaUrls.length === 0) {
      setErrorText('Введите свой текст или добавьте хотя бы один медиафайл.');
      return;
    }
    const mediaItems = mediaUrls.map((url) => ({
      type: (isVideoUrl(url) ? 'video' : 'photo') as 'photo' | 'video',
      url
    }));
    const attachmentType: 'none' | 'photo' | 'album' | 'video' =
      mediaUrls.length === 0
        ? 'none'
        : mediaUrls.length > 1
        ? 'album'
        : isVideoUrl(mediaUrls[0])
        ? 'video'
        : 'photo';

    onSubmit({
      text: cleanText,
      parsedText: cleanText,
      messageFormat,
      targetFormatOverride: messageFormat,
      imageUrls: mediaUrls,
      attachmentUrls: mediaUrls,
      imageUrl: mediaUrls[0] || undefined,
      attachmentType,
      mediaItems
    });
  };

  return (
    <ScenarioModalShell
      title="Ручной запуск со своим текстом и медиа"
      subtitle={`Сценарий: ${scenarioName}`}
      icon={<Play size={18} fill="white" />}
      onClose={() => {
        if (!isExecuting) onClose();
      }}
      zIndexClass="z-[80]"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[14px] text-slate-700 font-medium">
            {totalWorkflowCost > 0
              ? `Ориентировочная стоимость: ${totalWorkflowCost} Иирок`
              : 'Запуск бесплатный'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <ResponsiveActionBtn
              variant="secondary"
              icon={<X size={16} />}
              label="Отмена"
              title="Закрыть окно ручного запуска"
              disabled={isExecuting}
              onClick={onClose}
            />
            <ResponsiveActionBtn
              variant="vivid"
              alwaysShowLabel
              icon={isExecuting ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} fill="white" />}
              label={isExecuting ? 'Запуск...' : 'Запустить сценарий'}
              title="Передать указанный текст и медиафайлы в цепочку сценария"
              disabled={isExecuting || isUploading}
              onClick={handleLaunch}
            />
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-[14px]">
        {errorText && (
          <div className="p-3 rounded-2xl bg-rose-100/85 border border-rose-300 text-rose-800 font-medium break-words">
            {errorText}
          </div>
        )}

        {/* Format Switcher */}
        <div className="space-y-2">
          <label className="block font-semibold text-slate-900">Формат публикации</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMessageFormat('v2')}
              className={`min-h-[42px] px-3.5 py-2 rounded-2xl text-[14px] font-semibold transition-all cursor-pointer text-left sm:text-center ${
                messageFormat === 'v2'
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-sm'
                  : 'bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 via-pink-50/85 to-sky-50/85 border border-pink-300 text-slate-800'
              }`}
            >
              Формат v2 (обычный пост Telegram)
            </button>
            <button
              type="button"
              onClick={() => setMessageFormat('rich')}
              className={`min-h-[42px] px-3.5 py-2 rounded-2xl text-[14px] font-semibold transition-all cursor-pointer text-left sm:text-center ${
                messageFormat === 'rich'
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-sm'
                  : 'bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 via-pink-50/85 to-sky-50/85 border border-pink-300 text-slate-800'
              }`}
            >
              Формат Rich (лонгрид / статья)
            </button>
          </div>
        </div>

        {/* Custom Text */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="font-semibold text-slate-900">Текст для запуска сценария</label>
            <span className="text-[14px] text-slate-600">{text.length} симв.</span>
          </div>
          <textarea
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Вставьте готовый текст, новость или черновик, который нужно обработать блоками сценария..."
            className="w-full px-3.5 py-2.5 rounded-2xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-pink-500 resize-y leading-relaxed"
          />
        </div>

        {/* Media Tabs — Vertical stack on mobile to prevent horizontal scroll */}
        <div className="space-y-3 p-3.5 rounded-2xl bg-gradient-to-r from-sky-50/80 via-pink-50/80 via-orange-50/80 via-pink-50/80 to-sky-50/80 border border-pink-300">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-semibold text-slate-900 flex items-center gap-1.5">
              <ImageIcon size={16} className="text-pink-600 shrink-0" />
              <span>Прикрепленные медиафайлы ({mediaUrls.length} / {MAX_MEDIA_ITEMS})</span>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setMediaTab('upload')}
              className={`min-h-[40px] px-3 py-2 rounded-xl text-[14px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                mediaTab === 'upload'
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shadow-xs'
                  : 'bg-white/80 border border-pink-300 text-slate-800'
              }`}
            >
              <Upload size={15} />
              <span>Загрузить</span>
            </button>
            <button
              type="button"
              onClick={() => setMediaTab('link')}
              className={`min-h-[40px] px-3 py-2 rounded-xl text-[14px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                mediaTab === 'link'
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shadow-xs'
                  : 'bg-white/80 border border-pink-300 text-slate-800'
              }`}
            >
              <Link2 size={15} />
              <span>По ссылке</span>
            </button>
            <button
              type="button"
              onClick={() => setMediaTab('gallery')}
              className={`min-h-[40px] px-3 py-2 rounded-xl text-[14px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                mediaTab === 'gallery'
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shadow-xs'
                  : 'bg-white/80 border border-pink-300 text-slate-800'
              }`}
            >
              <FolderOpen size={15} />
              <span>Из галереи</span>
            </button>
          </div>

          {mediaTab === 'upload' && (
            <div className="space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,video/*"
                onChange={(e) => void handleFilesSelected(e.target.files)}
                className="hidden"
              />
              <button
                type="button"
                disabled={isUploading || mediaUrls.length >= MAX_MEDIA_ITEMS}
                onClick={() => fileInputRef.current?.click()}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-semibold text-[14px] flex items-center justify-center gap-2 cursor-pointer shadow-xs disabled:opacity-50"
              >
                {isUploading ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
                <span>{isUploading ? 'Загрузка в хранилище...' : 'Выбрать фото или видео с устройства'}</span>
              </button>
              <p className="text-[14px] text-slate-700 leading-snug">
                Файлы загружаются напрямую с постоянными ссылками. Можно выбрать до {MAX_MEDIA_ITEMS} шт.
              </p>
            </div>
          )}

          {mediaTab === 'link' && (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddLink();
                  }
                }}
                placeholder="https://file.pro-talk.ru/tgf/..."
                className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-pink-500"
              />
              <button
                type="button"
                disabled={mediaUrls.length >= MAX_MEDIA_ITEMS}
                onClick={handleAddLink}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-semibold text-[14px] flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <Plus size={16} />
                <span>Добавить</span>
              </button>
            </div>
          )}

          {mediaTab === 'gallery' && (
            <div className="space-y-2">
              {isLoadingGallery ? (
                <div className="flex items-center justify-center gap-2 py-5 text-slate-700">
                  <Loader2 size={18} className="animate-spin text-pink-600" />
                  <span>Загрузка галереи...</span>
                </div>
              ) : galleryItems.length === 0 ? (
                <p className="text-[14px] text-slate-700 py-3 text-center">
                  В галерее пока нет изображений или видео.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-56 overflow-y-auto pr-1">
                  {galleryItems.slice(0, 24).map((item) => {
                    const selected = mediaUrls.includes(item.url);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => (selected ? handleRemoveMedia(item.url) : appendUrl(item.url))}
                        className={`relative rounded-xl overflow-hidden border-2 transition-all cursor-pointer aspect-square bg-white/70 ${
                          selected ? 'border-pink-600 ring-2 ring-pink-400' : 'border-pink-200 hover:border-pink-400'
                        }`}
                        title={item.name}
                      >
                        {isVideoUrl(item.url) ? (
                          <video src={item.url} muted playsInline className="w-full h-full object-cover" />
                        ) : (
                          <CachedMediaImage src={item.url} alt={item.name} className="w-full h-full object-cover" />
                        )}
                        {selected && (
                          <span className="absolute top-1 right-1 px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold">
                            ✓
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {mediaUrls.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-pink-200/80">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-semibold text-slate-800">Выбрано: {mediaUrls.length} / {MAX_MEDIA_ITEMS}</span>
                <button
                  type="button"
                  onClick={() => setMediaUrls([])}
                  className="text-[14px] font-semibold text-rose-700 hover:underline cursor-pointer"
                >
                  Очистить все
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {mediaUrls.map((url, idx) => (
                  <div key={`${url}_${idx}`} className="relative rounded-xl overflow-hidden border border-pink-300 bg-white/80 aspect-square">
                    {isVideoUrl(url) ? (
                      <video src={url} muted playsInline className="w-full h-full object-cover" />
                    ) : (
                      <CachedMediaImage src={url} alt={`Вложение ${idx + 1}`} className="w-full h-full object-cover" />
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveMedia(url)}
                      aria-label="Удалить файл"
                      className="absolute top-1 right-1 w-7 h-7 rounded-lg bg-gradient-to-r from-rose-500 to-orange-500 text-white flex items-center justify-center shadow-xs cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </ScenarioModalShell>
  );
};
