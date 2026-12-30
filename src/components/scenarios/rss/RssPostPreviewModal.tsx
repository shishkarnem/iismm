import React from 'react';
import { Calendar, ExternalLink, Image as ImageIcon, Rss, User, X } from 'lucide-react';
import { MarkdownRenderer } from '../../MarkdownRenderer';
import { ResponsiveActionBtn } from '../../ui-kit/ResponsiveActionBtn';

export interface RssPreviewModalItem {
  title: string;
  pubDateIso?: string;
  link?: string;
  feedTitle?: string;
  mediaCount?: number;
  imageUrl?: string;
  mediaUrls?: string[];
  author?: string;
  categories?: string[];
  excerpt?: string;
  fullText: string;
  formattedText?: string;
  detectedFormat?: 'v2' | 'rich';
}

interface RssPostPreviewModalProps {
  item: RssPreviewModalItem | null;
  onClose: () => void;
}

export const RssPostPreviewModal: React.FC<RssPostPreviewModalProps> = ({ item, onClose }) => {
  if (!item) return null;

  const mediaList =
    Array.isArray(item.mediaUrls) && item.mediaUrls.length > 0
      ? item.mediaUrls
      : item.imageUrl
      ? [item.imageUrl]
      : [];
  const attachmentType = mediaList.length > 1 ? 'album' : mediaList.length === 1 ? 'photo' : undefined;
  const displayContent = item.formattedText || item.fullText || item.title;
  const format = item.detectedFormat === 'rich' ? 'rich' : 'v2';

  const formattedDate = item.pubDateIso
    ? (() => {
        const dt = new Date(item.pubDateIso);
        return Number.isNaN(dt.getTime())
          ? item.pubDateIso
          : dt.toLocaleString('ru-RU', {
              timeZone: 'Europe/Moscow',
              day: '2-digit',
              month: 'long',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit'
            });
      })()
    : '';

  return (
    <div
      className="fixed inset-0 z-[120] bg-white/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-sky-100/95 via-pink-100/95 via-orange-100/95 via-pink-100/95 to-sky-100/95 backdrop-blur-md rounded-[22.5px] overflow-hidden flex flex-col max-h-[88vh] text-[14px]">
          <div className="p-4 sm:p-5 bg-gradient-to-r from-sky-500 via-pink-500 via-orange-400 via-pink-500 to-sky-500 text-white flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-white/95">
                <Rss size={16} className="shrink-0" />
                <span>{item.feedTitle || 'Rss-источник'}</span>
                <span className="px-2 py-0.5 rounded-xl bg-white/25 text-white font-bold">
                  {format === 'rich' ? 'Формат Rich' : 'Формат v2'}
                </span>
              </div>
              <h3 className="text-[16px] sm:text-[18px] font-bold leading-snug break-words">
                {item.title || 'Полный текст материала'}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть предпросмотр"
              className="p-2 rounded-xl bg-white/25 hover:bg-white/35 text-white shrink-0 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
            {(formattedDate || item.author || (item.categories && item.categories.length > 0) || mediaList.length > 0) && (
              <div className="flex flex-wrap items-center gap-2 text-[14px] text-slate-800">
                {formattedDate && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/85 border border-pink-300 font-medium">
                    <Calendar size={14} className="text-pink-600 shrink-0" />
                    <span>{formattedDate}</span>
                  </span>
                )}
                {item.author && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/85 border border-pink-300 font-medium">
                    <User size={14} className="text-sky-600 shrink-0" />
                    <span>{item.author}</span>
                  </span>
                )}
                {Array.isArray(item.categories) && item.categories.slice(0, 6).map((cat, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center px-2.5 py-1 rounded-xl bg-gradient-to-r from-sky-100/90 via-pink-100/90 to-orange-100/90 border border-pink-300 font-semibold text-slate-900"
                  >
                    #{cat}
                  </span>
                ))}
                {mediaList.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/85 border border-pink-300 font-medium">
                    <ImageIcon size={14} className="text-orange-600 shrink-0" />
                    <span>Вложений: {mediaList.length}</span>
                  </span>
                )}
              </div>
            )}

            <div className="p-4 rounded-2xl bg-white/90 border border-pink-300 text-slate-900 space-y-2">
              <div className="text-[14px] font-bold text-pink-700">
                Полный текст материала ({displayContent.length} симв.):
              </div>
              <MarkdownRenderer
                content={displayContent}
                format={format}
                attachmentType={attachmentType}
                attachmentUrl={mediaList[0]}
                attachmentUrls={mediaList}
              />
            </div>

            {item.fullText && item.formattedText && item.fullText.trim() !== item.formattedText.trim() && (
              <div className="p-3.5 rounded-2xl bg-sky-50/85 border border-pink-200 text-slate-800 space-y-1.5">
                <div className="text-[14px] font-bold text-sky-800">
                  Исходный текст из ленты:
                </div>
                <div className="text-[14px] whitespace-pre-line break-words leading-relaxed">
                  {item.fullText}
                </div>
              </div>
            )}
          </div>

          <div className="p-4 sm:px-5 border-t border-pink-300/80 bg-white/65 flex flex-wrap items-center justify-between gap-2">
            {item.link ? (
              <a
                href={item.link}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-bold text-[14px]"
              >
                <span>Открыть оригинал</span>
                <ExternalLink size={14} />
              </a>
            ) : (
              <span className="text-slate-700 font-medium">Полный текст готов для передачи в сценарий</span>
            )}
            <ResponsiveActionBtn variant="outline" alwaysShowLabel label="Закрыть" onClick={onClose} />
          </div>
        </div>
      </div>
    </div>
  );
};
