import React from 'react';
import { ChevronDown, ExternalLink, Film, Image as ImageIcon, Video } from 'lucide-react';
import { CachedMediaImage } from '../CachedMediaImage';
import { normalizeProTalkMediaUrl, toBrowserMediaProxyUrl } from '../../constants/proTalkStorage';

export interface TgVideoBlockItem {
  type?: 'photo' | 'video' | 'animation';
  url?: string;
  posterUrl?: string;
  postUrl?: string;
  tooLarge?: boolean;
  sizeMb?: number;
  width?: number;
  height?: number;
  duration?: number;
  caption?: string;
}

export interface TgButtonBlockItem {
  text: string;
  url: string;
}

export interface TgCollapseBlockData {
  markdown: string;
  summary?: string;
  credit?: string;
  isOpen?: boolean;
}

function resolveMediaUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  return normalizeProTalkMediaUrl(s) || s;
}

function renderVideoOrLargeCard(
  item: TgVideoBlockItem,
  isCompact: boolean,
  key?: React.Key,
  onImageClick?: (url: string, alt?: string) => void
) {
  const playableUrl = !item.tooLarge ? resolveMediaUrl(item.url) : '';
  const posterUrl = resolveMediaUrl(item.posterUrl);
  const tgUrl = String(item.postUrl || '').trim();
  const sizeLabel = typeof item.sizeMb === 'number' && item.sizeMb > 0 ? `${item.sizeMb} МБ` : '';

  if (playableUrl) {
    return (
      <figure
        key={key}
        className="w-full max-w-full rounded-2xl overflow-hidden border border-pink-300/80 bg-gradient-to-br from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75"
      >
        <video
          src={toBrowserMediaProxyUrl(playableUrl)}
          controls
          playsInline
          preload="auto"
          className={`w-full h-auto max-w-full object-contain bg-white/40 mx-auto block ${isCompact ? 'max-h-[420px]' : 'max-h-[75vh]'}`}
        />
        {item.caption && (
          <figcaption className="px-3 py-2 text-[14px] text-slate-800 font-medium break-words border-t border-pink-200/70">
            {item.caption}
          </figcaption>
        )}
      </figure>
    );
  }

  return (
    <figure
      key={key}
      className="w-full max-w-full rounded-2xl overflow-hidden border border-pink-300/80 bg-gradient-to-br from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75"
    >
      {posterUrl && (
        <div
          onClick={onImageClick ? () => onImageClick(posterUrl, item.caption || 'Превью видео') : undefined}
          className={`w-full bg-white/50 flex justify-center ${onImageClick ? 'cursor-zoom-in' : ''}`}
        >
          <CachedMediaImage
            src={posterUrl}
            alt={item.caption || 'Превью видео'}
            className={`w-auto h-auto max-w-full object-contain mx-auto block ${isCompact ? 'max-h-[420px]' : 'max-h-[75vh]'}`}
          />
        </div>
      )}
      <div className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shrink-0">
            <Film size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-bold text-slate-900 break-words">
              {item.caption?.trim() || 'Видеозапись в Telegram'}
            </div>
            <div className="text-[14px] text-slate-700 break-words">
              {sizeLabel
                ? `Файл ${sizeLabel} превышает лимит 20 МБ для прямой загрузки`
                : 'Видео открывается напрямую в Telegram'}
            </div>
          </div>
        </div>
        {tgUrl && (
          <a
            href={tgUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-bold text-[14px] no-underline shrink-0 w-full sm:w-auto text-center"
          >
            <Video size={15} className="shrink-0" />
            <span>Смотреть видео в Telegram</span>
            <ExternalLink size={14} className="shrink-0" />
          </a>
        )}
      </div>
    </figure>
  );
}

export const TgVideoBlock: React.FC<{
  item: TgVideoBlockItem;
  isCompact?: boolean;
  onImageClick?: (url: string, alt?: string) => void;
}> = ({ item, isCompact = false, onImageClick }) => {
  if (!item || typeof item !== 'object') return null;
  return <div className="my-2.5 w-full max-w-full">{renderVideoOrLargeCard(item, isCompact, undefined, onImageClick)}</div>;
};

export const TgGalleryBlock: React.FC<{
  items: TgVideoBlockItem[];
  isCompact?: boolean;
  onImageClick?: (url: string, alt?: string) => void;
}> = ({ items, isCompact = false, onImageClick }) => {
  if (!Array.isArray(items) || items.length === 0) return null;

  const gridCols = items.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2';
  return (
    <div className="my-2.5 w-full max-w-full space-y-2 rounded-2xl p-2.5 border border-pink-300/80 bg-gradient-to-br from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75">
      <div className="flex items-center gap-1.5 text-[14px] font-bold text-slate-800 px-1">
        <ImageIcon size={15} className="text-pink-600 shrink-0" />
        <span>Медиагалерея ({items.length})</span>
      </div>
      <div className={`grid items-start gap-2.5 ${gridCols}`}>
        {items.map((item, idx) => {
          if (item.type === 'video' || item.type === 'animation') {
            return renderVideoOrLargeCard(item, isCompact, idx, onImageClick);
          }
          const imgUrl = resolveMediaUrl(item.url);
          if (!imgUrl) return null;
          return (
            <figure
              key={idx}
              className="w-full max-w-full rounded-xl overflow-hidden border border-pink-200/80 bg-white/75 flex flex-col justify-between"
            >
              <div
                onClick={onImageClick ? () => onImageClick(imgUrl, item.caption || `Фото ${idx + 1}`) : undefined}
                className={`w-full flex items-center justify-center ${onImageClick ? 'cursor-zoom-in' : ''}`}
              >
                <CachedMediaImage
                  src={imgUrl}
                  alt={item.caption || `Фото ${idx + 1}`}
                  className={`w-auto h-auto max-w-full object-contain mx-auto block ${isCompact ? 'max-h-[420px]' : 'max-h-[70vh]'}`}
                />
              </div>
              {item.caption && (
                <figcaption className="px-2.5 py-1.5 text-[14px] text-slate-700 break-words border-t border-pink-100">
                  {item.caption}
                </figcaption>
              )}
            </figure>
          );
        })}
      </div>
    </div>
  );
};

export const TgButtonsBlock: React.FC<{
  rows: TgButtonBlockItem[][];
}> = ({ rows }) => {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const validRows = rows.filter((row) => Array.isArray(row) && row.some((b) => b?.text && b?.url));
  if (validRows.length === 0) return null;

  return (
    <div className="my-2.5 w-full max-w-full space-y-2">
      {validRows.map((row, rIdx) => (
        <div key={rIdx} className="flex flex-wrap gap-2 w-full max-w-full">
          {row
            .filter((b) => b?.text && b?.url)
            .map((btn, bIdx) => (
              <a
                key={`${btn.url}_${bIdx}`}
                href={btn.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-[140px] max-w-full min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-bold text-[14px] no-underline inline-flex items-center justify-center gap-1.5 text-center break-words"
                title={btn.url}
              >
                <span className="break-words">{btn.text}</span>
                <ExternalLink size={14} className="shrink-0" />
              </a>
            ))}
        </div>
      ))}
    </div>
  );
};

export const TgCollapseBlock: React.FC<{
  data: TgCollapseBlockData;
  renderInner: (markdown: string) => React.ReactNode;
}> = ({ data, renderInner }) => {
  if (!data || !String(data.markdown || '').trim()) return null;
  const summaryText = String(data.summary || '').trim() || 'Развернуть цитату';

  return (
    <details
      open={Boolean(data.isOpen)}
      className="group my-2.5 w-full max-w-full rounded-2xl border border-pink-300/80 bg-gradient-to-br from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 px-3.5 py-2.5 text-[14px] text-slate-900"
    >
      <summary className="cursor-pointer select-none font-bold text-slate-900 flex items-center justify-between gap-2 text-[14px] list-none">
        <span className="break-words min-w-0 flex-1">{summaryText}</span>
        <ChevronDown
          size={16}
          className="text-pink-600 shrink-0 transition-transform duration-200 group-open:rotate-180"
        />
      </summary>
      <div className="mt-2.5 pt-2.5 border-t border-pink-200/80 space-y-2 text-[14px] text-slate-900 break-words">
        {renderInner(data.markdown)}
        {data.credit && (
          <div className="pt-1 border-t border-pink-200/60 text-[14px] font-semibold text-pink-700 break-words">
            — {data.credit}
          </div>
        )}
      </div>
    </details>
  );
};
