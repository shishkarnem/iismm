import React, { useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  FileText,
  Film,
  Sparkles,
  User as UserIcon,
  Users
} from 'lucide-react';
import { normalizeProTalkMediaUrl, toBrowserMediaProxyUrl } from '../../../constants/proTalkStorage';

export interface VkPreviewAttachment {
  id: string;
  url: string;
  kind: 'photo' | 'video' | 'doc';
  detectedKind?: 'video' | 'clip';
  needsSquareConvert?: boolean;
  width?: number;
  height?: number;
  durationSec?: number;
}

export interface VkWallPreviewCardProps {
  authorName: string;
  authorAvatar?: string;
  isGroup?: boolean;
  text: string;
  layoutMode: 'carousel' | 'grid';
  attachments: VkPreviewAttachment[];
  sharedVideoTitle: string;
  sharedVideoDescription: string;
  videoKindMode: 'auto' | 'video' | 'clip';
  autoConvertSquare: boolean;
}

export const VkWallPreviewCard: React.FC<VkWallPreviewCardProps> = ({
  authorName,
  authorAvatar,
  isGroup = false,
  text,
  layoutMode,
  attachments,
  sharedVideoTitle,
  sharedVideoDescription,
  videoKindMode,
  autoConvertSquare
}) => {
  const [carouselIdx, setCarouselIdx] = useState(0);
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});
  const markBroken = (url: string) =>
    setBrokenUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));

  const visualItems = attachments.filter((a) => a.kind === 'photo' || a.kind === 'video').slice(0, 10);
  const docItems = attachments.filter((a) => a.kind === 'doc').slice(0, 10);
  const safeIdx = visualItems.length > 0 ? Math.min(carouselIdx, visualItems.length - 1) : 0;
  const currentVisual = visualItems[safeIdx];

  const getVideoBadge = (att: VkPreviewAttachment) => {
    const isClip =
      videoKindMode === 'clip' || (videoKindMode === 'auto' && att.detectedKind === 'clip');
    if (isClip) {
      return att.needsSquareConvert && autoConvertSquare ? 'VK Клип (1:1 → 9:16)' : 'VK Клип';
    }
    return 'VK Видео';
  };

  const textOverLimit = text.length > 16350;
  const attachOverLimit = attachments.length > 10;

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-md min-w-0">
      <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-xl p-4 sm:p-5 space-y-3.5 text-left min-w-0">
        <div className="flex items-center justify-between gap-2 border-b border-pink-300/80 pb-2.5 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            {authorAvatar ? (
              <img
                src={authorAvatar}
                alt={authorName}
                className="w-10 h-10 rounded-full object-cover border border-pink-300 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shrink-0">
                {isGroup ? <Users className="w-5 h-5" /> : <UserIcon className="w-5 h-5" />}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[15px] font-extrabold text-slate-900 break-words">
                {authorName || 'Стена ВКонтакте'}
              </div>
              <div className="text-[14px] text-slate-700">
                Предпросмотр ВКонтакте · {layoutMode === 'carousel' ? 'Карусель' : 'Сетка'}
              </div>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-xl bg-white/80 border border-pink-300 text-[14px] font-bold text-slate-800">
            {Math.min(attachments.length, 10)}/10
          </span>
        </div>

        {(textOverLimit || attachOverLimit) && (
          <div className="p-3 rounded-xl bg-white/80 border border-rose-300 text-rose-900 text-[14px] font-bold flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="break-words">
              {textOverLimit ? 'Текст превышает 16 350 символов — будет обрезан. ' : ''}
              {attachOverLimit ? 'Больше 10 вложений — во ВКонтакте уйдут первые 10.' : ''}
            </span>
          </div>
        )}

        {/* Plain text body */}
        <div className="text-[14px] text-slate-900 whitespace-pre-wrap break-words leading-relaxed min-h-[48px]">
          {text.trim() ? (
            text.slice(0, 16350)
          ) : (
            <span className="text-slate-600 italic">
              Здесь появится чистый текст поста без Telegram-разметки и HTML-тегов...
            </span>
          )}
        </div>

        {/* Visual Media: Carousel or Grid */}
        {visualItems.length > 0 && layoutMode === 'carousel' && currentVisual && (
          <div className="relative rounded-2xl overflow-hidden bg-white/65 border border-pink-300">
            {currentVisual.kind === 'photo' ? (
              brokenUrls[currentVisual.url] ? (
                <div className="p-5 min-h-[160px] flex flex-col items-center justify-center gap-2 text-center bg-gradient-to-br from-sky-100/80 via-pink-100/80 to-orange-100/80">
                  <AlertCircle className="w-8 h-8 text-rose-500" />
                  <div className="text-[14px] font-bold text-slate-900 break-words">
                    Не удалось загрузить изображение (возможна истекшая временная ссылка)
                  </div>
                </div>
              ) : (
                <img
                  src={normalizeProTalkMediaUrl(currentVisual.url) || currentVisual.url}
                  alt="Вложение ВКонтакте"
                  onError={() => markBroken(currentVisual.url)}
                  className="w-auto h-auto max-w-full max-h-[65vh] object-contain mx-auto block bg-white/60"
                />
              )
            ) : (
              <div className="bg-gradient-to-br from-sky-100/80 via-pink-100/80 to-orange-100/80">
                <video
                  src={toBrowserMediaProxyUrl(currentVisual.url)}
                  controls
                  muted
                  playsInline
                  preload="metadata"
                  className="w-full h-auto max-h-[65vh] object-contain mx-auto block"
                />
                <div className="p-3 flex flex-wrap items-center justify-between gap-2 border-t border-pink-200/80">
                  <div className="flex items-center gap-2 min-w-0">
                    <Film className="w-5 h-5 text-pink-600 shrink-0" />
                    <span className="text-[14px] font-extrabold text-slate-900 break-words">
                      {sharedVideoTitle || 'Видео из ИИSMM'}
                    </span>
                  </div>
                  <span className="px-3 py-1 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold shrink-0">
                    {getVideoBadge(currentVisual)}
                  </span>
                </div>
              </div>
            )}

            {visualItems.length > 1 && (
              <div className="flex items-center justify-between gap-2 p-2.5 bg-white/80 border-t border-pink-200">
                <button
                  type="button"
                  onClick={() => setCarouselIdx((i) => (i > 0 ? i - 1 : visualItems.length - 1))}
                  className="p-1.5 rounded-lg bg-white border border-pink-300 cursor-pointer"
                  aria-label="Предыдущий слайд"
                >
                  <ChevronLeft className="w-4 h-4 text-pink-600" />
                </button>
                <span className="text-[14px] font-bold text-slate-800">
                  Слайд {safeIdx + 1} из {visualItems.length}
                </span>
                <button
                  type="button"
                  onClick={() => setCarouselIdx((i) => (i < visualItems.length - 1 ? i + 1 : 0))}
                  className="p-1.5 rounded-lg bg-white border border-pink-300 cursor-pointer"
                  aria-label="Следующий слайд"
                >
                  <ChevronRight className="w-4 h-4 text-pink-600" />
                </button>
              </div>
            )}
          </div>
        )}

        {visualItems.length > 0 && layoutMode === 'grid' && (
          <div className={`grid items-start gap-2 ${visualItems.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
            {visualItems.map((att) => (
              <div
                key={att.id}
                className="rounded-2xl overflow-hidden bg-white/70 border border-pink-300 min-w-0"
              >
                {att.kind === 'photo' ? (
                  brokenUrls[att.url] ? (
                    <div className="min-h-[140px] p-3 flex flex-col items-center justify-center gap-1.5 text-center bg-gradient-to-br from-sky-100/80 via-pink-100/80 to-orange-100/80">
                      <AlertCircle className="w-6 h-6 text-rose-500 shrink-0" />
                      <span className="text-[14px] font-bold text-slate-800 break-words">
                        Изображение недоступно
                      </span>
                    </div>
                  ) : (
                    <img
                      src={normalizeProTalkMediaUrl(att.url) || att.url}
                      alt="Вложение"
                      onError={() => markBroken(att.url)}
                      className="w-full h-auto max-h-[460px] object-contain mx-auto block bg-white/60"
                    />
                  )
                ) : (
                  <div className="bg-gradient-to-br from-sky-100/80 via-pink-100/80 to-orange-100/80">
                    <video
                      src={toBrowserMediaProxyUrl(att.url)}
                      controls
                      muted
                      playsInline
                      preload="metadata"
                      className="w-full h-auto max-h-[360px] object-contain mx-auto block"
                    />
                    <div className="p-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-pink-200/80">
                      <span className="text-[14px] font-bold text-slate-900 line-clamp-1 break-words">
                        {sharedVideoTitle || 'Видео'}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold shrink-0">
                        {getVideoBadge(att)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Shared video album meta preview */}
        {visualItems.some((a) => a.kind === 'video') && (
          <div className="p-3 rounded-xl bg-white/65 border border-sky-300 text-[14px] text-slate-800 space-y-1">
            <div className="font-extrabold flex items-center gap-1.5 text-slate-900">
              <Sparkles className="w-4 h-4 text-sky-600 shrink-0" />
              <span>Общие название и описание для всех видео в альбоме:</span>
            </div>
            <div className="break-words">
              <strong>Название:</strong> {sharedVideoTitle || 'Видео из ИИSMM'} ({sharedVideoTitle.length}/128)
            </div>
            {sharedVideoDescription && (
              <div className="break-words line-clamp-2">
                <strong>Описание:</strong> {sharedVideoDescription} ({sharedVideoDescription.length}/5000)
              </div>
            )}
          </div>
        )}

        {/* Documents list (always rendered underneath in VK) */}
        {docItems.length > 0 && (
          <div className="space-y-1.5 pt-1 border-t border-pink-200/80">
            <div className="text-[14px] font-bold text-slate-800">Документы под постом:</div>
            {docItems.map((doc) => (
              <div
                key={doc.id}
                className="px-3 py-2 rounded-xl bg-white/75 border border-pink-300 flex items-center gap-2 text-[14px] text-slate-900 min-w-0"
              >
                <FileText className="w-4 h-4 text-orange-600 shrink-0" />
                <span className="truncate">{doc.url.split('/').pop() || doc.url}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
