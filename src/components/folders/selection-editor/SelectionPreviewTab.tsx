import React from 'react';
import { RichPreviewRenderer } from '../../PostTelegramEditor';
import { getInlineButtonStyleClasses } from '../../MarkdownRenderer';
import { CachedMediaImage } from '../../CachedMediaImage';
import { normalizeProTalkMediaUrl } from '../../../constants/proTalkStorage';
import { InlineButton } from '../../../types';

interface SelectionPreviewTabProps {
  imageUrl: string;
  headerTitle: string;
  title: string;
  headerSubtitle: string;
  postText: string;
  inlineButtons: InlineButton[][];
}

export const SelectionPreviewTab: React.FC<SelectionPreviewTabProps> = ({
  imageUrl,
  headerTitle,
  title,
  headerSubtitle,
  postText,
  inlineButtons
}) => {
  return (
    <div className="space-y-4">
      <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-sky-400/15 via-pink-400/15 via-orange-400/15 via-pink-400/15 to-sky-400/15 backdrop-blur-md border border-pink-200/80 space-y-3">
        <div className="text-[14px] text-slate-800 font-bold">
          Живой предварительный просмотр Rich-поста подборки в Telegram:
        </div>
        <div className="p-4 sm:p-5 rounded-2xl bg-white/95 border border-pink-200 shadow-inner space-y-4">
          {imageUrl && !postText.includes(imageUrl) && !postText.includes(normalizeProTalkMediaUrl(imageUrl)) && (
            <div className="w-full flex justify-center bg-gradient-to-r from-sky-50 via-pink-50 to-orange-50 rounded-2xl overflow-hidden p-1 border border-pink-100">
              <CachedMediaImage
                src={imageUrl}
                alt="Обложка подборки"
                className="max-h-80 w-auto max-w-full rounded-xl object-contain mx-auto shadow-2xs"
              />
            </div>
          )}

          <h3 className="text-lg font-black text-slate-900">
            {headerTitle || title || 'Подборка каналов'}
          </h3>

          {headerSubtitle && !postText.includes(headerSubtitle) && (
            <div className="text-[14px] text-slate-700 font-medium">
              <RichPreviewRenderer postText={headerSubtitle} hideEmptyPlaceholder />
            </div>
          )}

          <div className="prose prose-sm max-w-none text-slate-800">
            <RichPreviewRenderer postText={postText || 'Текст описания подборки появится здесь...'} />
          </div>

          {inlineButtons && inlineButtons.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-pink-100">
              <span className="text-[14px] font-extrabold text-slate-700 block">
                Инлайн-кнопки под постом:
              </span>
              {inlineButtons.map((row, rIdx) => (
                <div
                  key={rIdx}
                  className="grid gap-1.5"
                  style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}
                >
                  {row.map((btn, bIdx) => {
                    const colorKey =
                      (btn as any).color ||
                      (btn.style === 'danger' ? 'danger' : btn.style === 'primary' ? 'primary' : 'gradient');
                    const colorClasses = getInlineButtonStyleClasses(btn.style, colorKey);
                    const isWebApp = btn.type === 'webapp';
                    const isUrl = btn.type === 'url' || (!btn.type && Boolean(btn.url));

                    return (
                      <a
                        key={btn.id || bIdx}
                        href={btn.url || '#'}
                        target="_blank"
                        rel="noreferrer"
                        className={`px-3 py-2 rounded-xl text-[14px] font-bold text-center truncate cursor-pointer transition-all flex items-center justify-center gap-1.5 shadow-2xs ${colorClasses}`}
                      >
                        {isWebApp && <span className="text-[14px] font-bold shrink-0">⊞</span>}
                        <span className="truncate">{btn.text || 'Кнопка'}</span>
                        {isUrl && !isWebApp && <span className="text-[14px] font-bold shrink-0">↗</span>}
                      </a>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
