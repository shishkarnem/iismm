import React from 'react';
import { AlertCircle } from 'lucide-react';
import { InlineButton } from '../../../types';
import { renderV2Mode, getInlineButtonStyleClasses } from '../../MarkdownRenderer';
import { RichPreviewRenderer } from '../../PostTelegramEditor';
import { CachedMediaImage } from '../../CachedMediaImage';
import { normalizeProTalkMediaUrl } from '../../../constants/proTalkStorage';
import {
  isValidTelegramFolderLink,
  substituteFolderLinkInButtons,
  substituteFolderLinkInText
} from '../../../shared/promoLifecycle';

interface FolderPreviewTabProps {
  previewPostTab: 'main' | 'repeat';
  setPreviewPostTab: (tab: 'main' | 'repeat') => void;
  repeatPostEnabled: boolean;
  messageFormat: 'v2' | 'rich';
  repeatMessageFormat: 'v2' | 'rich';
  imageUrl: string;
  repeatImageUrl: string;
  postText: string;
  repeatPostText: string;
  inlineButtons: InlineButton[][];
  repeatInlineButtons: InlineButton[][];
  telegramFolderLink: string;
}

export const FolderPreviewTab: React.FC<FolderPreviewTabProps> = ({
  previewPostTab,
  setPreviewPostTab,
  repeatPostEnabled,
  messageFormat,
  repeatMessageFormat,
  imageUrl,
  repeatImageUrl,
  postText,
  repeatPostText,
  inlineButtons,
  repeatInlineButtons,
  telegramFolderLink
}) => {
  const activeImg = previewPostTab === 'main' ? imageUrl : repeatImageUrl;
  const rawBody = previewPostTab === 'main' ? postText : repeatPostText;
  const rawBtns = previewPostTab === 'main' ? inlineButtons : repeatInlineButtons;
  const activeFormat = previewPostTab === 'main' ? messageFormat : repeatMessageFormat;

  const hasValidLink = isValidTelegramFolderLink(telegramFolderLink);
  const resolvedBody = hasValidLink
    ? substituteFolderLinkInText(rawBody, telegramFolderLink)
    : rawBody;
  const resolvedBtns: InlineButton[][] = hasValidLink
    ? (substituteFolderLinkInButtons(rawBtns, telegramFolderLink) as InlineButton[][])
    : rawBtns;

  const usesMacroPending =
    !hasValidLink &&
    (/\{\{?\s*folder_link\s*\}?\}/i.test(rawBody) ||
      JSON.stringify(rawBtns).toLowerCase().includes('folder_link'));

  const normalizedImg = normalizeProTalkMediaUrl(activeImg) || activeImg;
  const showCover =
    Boolean(normalizedImg) &&
    !(resolvedBody && (resolvedBody.includes(activeImg) || resolvedBody.includes(normalizedImg)));

  return (
    <div className="p-4 sm:p-6 rounded-3xl bg-white/85 border border-pink-200 space-y-4 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pink-100 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPreviewPostTab('main')}
            className={`px-3.5 py-1.5 rounded-xl font-bold text-[14px] transition-all cursor-pointer ${
              previewPostTab === 'main'
                ? 'bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white shadow-2xs'
                : 'bg-white border border-pink-200 text-slate-700 hover:bg-pink-50/50'
            }`}
          >
            Основной пост папки
          </button>
          {repeatPostEnabled && (
            <button
              type="button"
              onClick={() => setPreviewPostTab('repeat')}
              className={`px-3.5 py-1.5 rounded-xl font-bold text-[14px] transition-all cursor-pointer ${
                previewPostTab === 'repeat'
                  ? 'bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white shadow-2xs'
                  : 'bg-white border border-pink-200 text-slate-700 hover:bg-pink-50/50'
              }`}
            >
              Повторный пост
            </button>
          )}
        </div>

        <span className="text-[14px] font-bold text-slate-600">
          {activeFormat === 'v2' ? 'Формат: Markdown V2' : 'Формат: Rich'}
        </span>
      </div>

      {usesMacroPending && (
        <div className="p-3 rounded-2xl bg-amber-50/95 border border-amber-300 text-amber-900 text-[14px] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Макрос <strong className="font-bold">{'{{folder_link}}'}</strong> автоматически заменится на реальную ссылку сразу после её сохранения.
          </span>
        </div>
      )}

      <div className="max-w-lg mx-auto rounded-3xl bg-white border border-pink-200 shadow-md p-4 space-y-3">
        {showCover && (
          <div className="w-full flex justify-center bg-gradient-to-r from-sky-50 via-pink-50 to-orange-50 rounded-2xl overflow-hidden p-1 border border-pink-100">
            <CachedMediaImage
              src={normalizedImg}
              alt="Обложка поста"
              className="max-h-80 w-auto max-w-full rounded-xl object-contain mx-auto shadow-2xs"
            />
          </div>
        )}

        <div className="text-[14px] text-slate-900 leading-relaxed font-sans break-words">
          {activeFormat === 'v2' ? (
            <div className="whitespace-pre-wrap">
              {renderV2Mode(resolvedBody || 'Текст рекламного поста еще не заполнен...', false)}
            </div>
          ) : (
            <RichPreviewRenderer
              postText={resolvedBody || 'Текст рекламного поста еще не заполнен...'}
            />
          )}
        </div>

        {resolvedBtns.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-pink-100">
            {resolvedBtns.map((row, rIdx) => (
              <div
                key={rIdx}
                className="grid gap-1.5"
                style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}
              >
                {row.map((btn, bIdx) => {
                  const colorKey = (btn as any).color || (btn.style === 'danger' ? 'danger' : btn.style === 'primary' ? 'primary' : 'gradient');
                  const colorClasses = getInlineButtonStyleClasses(btn.style, colorKey);
                  const isWebApp = btn.type === 'webapp';
                  const isUrl = btn.type === 'url' || (!btn.type && Boolean(btn.url));

                  return (
                    <a
                      key={btn.id || bIdx}
                      href={btn.url || '#'}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => {
                        if (!btn.url || btn.url.includes('folder_link')) e.preventDefault();
                      }}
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

        <div className="flex justify-end text-[14px] text-slate-500 font-medium pt-1 tabular-nums">
          {new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
        </div>
      </div>
    </div>
  );
};
