import React from 'react';
import {
  FileText,
  Image as ImageIcon,
  Music,
  Video,
  Film,
  ChevronLeft,
  ChevronRight,
  CheckSquare,
  Square,
  ZoomIn
} from 'lucide-react';
import {
  RichAudioPreview,
  RichButtonRowPreview,
  RichDocumentPreview,
  RichVideoPreview
} from '../post-editor/preview/RichButtonsAndMediaPreview';
import { isVideoMediaUrl } from '../../utils/urlUtils';
import { CachedMediaImage } from '../CachedMediaImage';
import { normalizeProTalkMediaUrl, toBrowserMediaProxyUrl } from '../../constants/proTalkStorage';
import {
  LightTelegramCodeBlock,
  ZoomableMarkdownImage,
  formatTelegramInline
} from './markdownTypesAndUtils';
import { parseRichBlocks, parseV2Blocks } from './markdownParsers';
import { TgButtonsBlock, TgCollapseBlock, TgGalleryBlock, TgVideoBlock } from './TgCustomBlocks';

export function renderV2Mode(
  text: string,
  isCompact: boolean = false,
  maxLines?: number,
  onImageClick?: (url: string, alt?: string) => void
) {
  const blocks = parseV2Blocks(text);

  let displayBlocks = blocks;
  let hiddenNonEmptyCount = 0;

  if (isCompact && typeof maxLines === 'number' && maxLines > 0) {
    const maxNonEmpty = Math.max(maxLines + 1, 3);
    const collected: typeof blocks = [];
    let nonEmptyShown = 0;
    for (const blk of blocks) {
      if (blk.type === 'empty') {
        if (collected.length > 0 && nonEmptyShown < maxNonEmpty) {
          collected.push(blk);
        }
        continue;
      }
      if (nonEmptyShown < maxNonEmpty) {
        collected.push(blk);
        nonEmptyShown++;
      } else {
        hiddenNonEmptyCount++;
      }
    }
    while (collected.length > 0 && collected[collected.length - 1].type === 'empty') {
      collected.pop();
    }
    displayBlocks = collected;
  }

  return (
    <div className={isCompact ? 'space-y-1' : 'space-y-1.5'}>
      {displayBlocks.map((block, bIdx) => {
        if (block.type === 'empty') {
          return <div key={bIdx} className={isCompact ? 'h-1' : 'h-1.5'} />;
        }

        if (block.type === 'codeblock') {
          return <LightTelegramCodeBlock key={bIdx} code={block.code || ''} lang={block.lang} isCompact={isCompact} />;
        }

        if (block.type === 'expandable_quote') {
          const summaryPreview = (block.content || '')
            .split('\n')[0]
            .replace(/<[^>]+>/g, '')
            .trim() || 'свернутая цитата';
          return (
            <details
              key={bIdx}
              className="group border-l-3 border-orange-400 pl-3 py-1 my-1 bg-gradient-to-r from-sky-50/70 via-pink-50/70 to-orange-50/70 text-slate-800 italic rounded-r-xl font-medium shadow-2xs text-[14px]"
            >
              <summary className="cursor-pointer select-none font-bold text-pink-700 flex items-center justify-between text-[14px] py-0.5">
                <span className="flex items-center gap-1.5 truncate">
                  <span className="text-orange-500 font-bold text-[14px] shrink-0">▼</span>
                  <span className="truncate">{summaryPreview}</span>
                </span>
                <span className="text-[14px] text-pink-500 font-semibold px-2 py-0.5 rounded-lg bg-pink-100/70 shrink-0 ml-2">свернуто</span>
              </summary>
              <div className="mt-1 pt-1 border-t border-pink-100 text-slate-800 not-italic">
                {formatTelegramInline(block.content || '', 'v2', onImageClick)}
              </div>
            </details>
          );
        }

        if (block.type === 'quote') {
          return (
            <blockquote
              key={bIdx}
              className="border-l-3 border-pink-500 pl-3 py-1 my-1 bg-white/70 text-slate-800 italic rounded-r-xl font-medium shadow-2xs text-[14px]"
            >
              {formatTelegramInline(block.content || '', 'v2', onImageClick)}
            </blockquote>
          );
        }

        if (block.type === 'image' && block.url) {
          return (
            <ZoomableMarkdownImage
              key={bIdx}
              url={block.url}
              alt={block.alt}
              isCompact={isCompact}
              onImageClick={onImageClick}
            />
          );
        }

        return (
          <div key={bIdx} className="leading-relaxed text-slate-900 break-words font-sans text-[14px]">
            {formatTelegramInline(block.content || '', 'v2', onImageClick)}
          </div>
        );
      })}
      {hiddenNonEmptyCount > 0 && (
        <div className="text-[14px] text-pink-600 font-medium italic pt-0.5">...ещё {hiddenNonEmptyCount} строк</div>
      )}
    </div>
  );
}

export function renderRichMode(
  text: string,
  slideshowIdxs: Record<number, number>,
  setSlideIdx: (bIdx: number, nIdx: number) => void,
  isCompact: boolean,
  onImageClick?: (url: string, alt?: string) => void
) {
  const blocks = parseRichBlocks(text);

  return (
    <div className="space-y-2.5">
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'empty':
            return <div key={idx} className="h-1.5" />;

          case 'h1':
            return (
              <h1 key={idx} className="text-base sm:text-lg font-black bg-gradient-to-r from-sky-600 via-pink-600 to-orange-600 bg-clip-text text-transparent pt-2 pb-0.5">
                {formatTelegramInline(block.content, 'rich', onImageClick)}
              </h1>
            );

          case 'h2':
            return (
              <h2 key={idx} className="text-sm sm:text-base font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 to-orange-600 bg-clip-text text-transparent pt-1.5 pb-0.5">
                {formatTelegramInline(block.content, 'rich', onImageClick)}
              </h2>
            );

          case 'h3':
            return (
              <h3 key={idx} className="text-[15px] sm:text-[16px] font-bold text-pink-700 pt-1 pb-0.5">
                {formatTelegramInline(block.content, 'rich', onImageClick)}
              </h3>
            );

          case 'h4':
            return (
              <h4 key={idx} className="text-[14px] sm:text-[15px] font-bold text-sky-700 pt-0.5 pb-0.5">
                {formatTelegramInline(block.content, 'rich', onImageClick)}
              </h4>
            );

          case 'details':
            return (
              <details key={idx} open className="bg-white/90 border border-pink-300 rounded-2xl p-3 my-2 group cursor-pointer shadow-2xs">
                <summary className="font-bold text-pink-700 select-none flex items-center justify-between text-[14px] sm:text-[15px]">
                  <span>{block.summary}</span>
                </summary>
                <div className="mt-2.5 pt-2 border-t border-pink-100 text-slate-800 space-y-1.5 leading-relaxed text-[14px]">
                  {formatTelegramInline(block.content, 'rich', onImageClick)}
                </div>
              </details>
            );

          case 'blockquote':
            if (block.expandable) {
              return (
                <details key={idx} className="group border-l-3 border-orange-400 pl-3 py-2 my-2 bg-gradient-to-r from-sky-50/80 via-pink-50/80 to-orange-50/80 rounded-r-2xl shadow-2xs text-[14px]">
                  <summary className="cursor-pointer font-bold text-pink-700 select-none flex items-center justify-between text-[14px] py-0.5">
                    <span className="flex items-center gap-1.5">
                      <span className="text-orange-500 font-bold text-[14px]">▼</span>
                      <span>{block.content.split('\n')[0] || 'Цитата (свернуто)'}</span>
                    </span>
                    <span className="text-[14px] text-pink-500 font-semibold px-2 py-0.5 rounded-lg bg-pink-100/80">развернуть</span>
                  </summary>
                  <div className="mt-2 pt-2 border-t border-pink-100 text-slate-800 italic space-y-1">
                    <div>{formatTelegramInline(block.content, 'rich', onImageClick)}</div>
                    {block.cite && (
                      <div className="not-italic text-[14px] font-bold text-pink-700 pt-1 border-t border-pink-100 flex items-center space-x-1">
                        <span>—</span>
                        <span>{block.cite}</span>
                      </div>
                    )}
                  </div>
                </details>
              );
            }
            return (
              <div key={idx} className="border-l-3 border-pink-500 pl-3 py-2 my-2 bg-white/80 rounded-r-2xl text-slate-800 italic space-y-1 shadow-2xs text-[14px]">
                <div>{formatTelegramInline(block.content, 'rich', onImageClick)}</div>
                {block.cite && (
                  <div className="not-italic text-[14px] font-bold text-pink-700 pt-1 border-t border-pink-100 flex items-center space-x-1">
                    <span>—</span>
                    <span>{block.cite}</span>
                  </div>
                )}
              </div>
            );

          case 'collage':
            if (!block.urls || block.urls.length === 0) return null;
            return (
              <div
                key={idx}
                className="my-3 w-full max-w-full space-y-2 rounded-2xl p-2.5 sm:p-3 border border-pink-300/80 bg-gradient-to-br from-sky-100/65 via-pink-100/65 via-orange-100/65 via-pink-100/65 to-sky-100/65 backdrop-blur-xs"
              >
                <div className="flex items-center justify-between gap-2 text-[14px] font-bold text-slate-800 px-0.5">
                  <span className="flex items-center gap-1.5">
                    <ImageIcon size={15} className="text-pink-600 shrink-0" />
                    <span>Коллаж ({block.urls.length})</span>
                  </span>
                  {onImageClick && (
                    <span className="text-[14px] font-medium text-pink-700 hidden sm:inline">Нажмите для увеличения</span>
                  )}
                </div>
                <div
                  className={`grid items-start gap-2 ${
                    block.urls.length === 1
                      ? 'grid-cols-1'
                      : block.urls.length === 2 || block.urls.length === 4
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                  }`}
                >
                  {block.urls.map((url: string, i: number) => {
                    const cleanUrl = normalizeProTalkMediaUrl(url) || url;
                    const caption = String(block.alts?.[i] || '').trim() || `Коллаж ${i + 1}`;
                    return (
                      <div
                        key={i}
                        onClick={
                          !isVideoMediaUrl(cleanUrl) && onImageClick
                            ? () => onImageClick(cleanUrl, caption)
                            : undefined
                        }
                        className={`group rounded-xl overflow-hidden border border-pink-200/90 bg-white/80 flex flex-col justify-between ${
                          !isVideoMediaUrl(cleanUrl) && onImageClick ? 'cursor-zoom-in hover:border-pink-400 transition-colors' : ''
                        }`}
                      >
                        <div className="relative flex items-center justify-center p-1.5">
                          {isVideoMediaUrl(cleanUrl) ? (
                            <video src={toBrowserMediaProxyUrl(cleanUrl)} controls muted playsInline preload="metadata" className="w-full h-auto max-h-[65vh] object-contain rounded-lg mx-auto block" />
                          ) : (
                            <>
                              <CachedMediaImage
                                src={cleanUrl}
                                alt={caption}
                                className="w-auto h-auto max-w-full max-h-[65vh] object-contain rounded-lg mx-auto block"
                              />
                              {onImageClick && (
                                <span className="absolute bottom-2 right-2 p-1.5 rounded-lg text-white bg-gradient-to-r from-sky-400/90 via-pink-500/90 to-orange-400/90 shadow-sm opacity-90 group-hover:opacity-100 pointer-events-none">
                                  <ZoomIn className="w-4 h-4" />
                                </span>
                              )}
                            </>
                          )}
                        </div>
                        {block.alts?.[i] && (
                          <div className="px-2.5 py-1.5 text-[14px] text-slate-800 border-t border-pink-100/80 break-words text-center">
                            {block.alts[i]}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );

          case 'button_row':
            return <RichButtonRowPreview key={idx} align={block.align} buttons={block.buttons} />;

          case 'document':
            return <RichDocumentPreview key={idx} url={block.url} caption={block.caption} />;

          case 'video':
            return <RichVideoPreview key={idx} url={block.url} caption={block.caption} />;

          case 'audio':
            return <RichAudioPreview key={idx} url={block.url} caption={block.caption} isVoice={Boolean(block.isVoice)} />;

          case 'tg_video':
            return <TgVideoBlock key={idx} item={block.item} isCompact={isCompact} onImageClick={onImageClick} />;

          case 'tg_gallery':
            return <TgGalleryBlock key={idx} items={block.items} isCompact={isCompact} onImageClick={onImageClick} />;

          case 'tg_buttons':
            return <TgButtonsBlock key={idx} rows={block.rows} />;

          case 'tg_collapse':
            return (
              <TgCollapseBlock
                key={idx}
                data={block.data}
                renderInner={(md) => renderRichMode(md, slideshowIdxs, setSlideIdx, isCompact, onImageClick)}
              />
            );

          case 'hr':
            return <hr key={idx} className="my-3 border-t border-pink-200/80" />;

          case 'image':
            return (
              <ZoomableMarkdownImage
                key={idx}
                url={block.url}
                alt={block.alt}
                isCompact={isCompact}
                onImageClick={onImageClick}
              />
            );

          case 'slideshow': {
            if (!block.urls || block.urls.length === 0) return null;
            const currentIdx = Math.min(slideshowIdxs[idx] || 0, block.urls.length - 1);
            const currentSlideUrl = normalizeProTalkMediaUrl(block.urls[currentIdx]) || block.urls[currentIdx];
            const currentCaption = String(block.alts?.[currentIdx] || '').trim();
            return (
              <div
                key={idx}
                className="my-3 w-full max-w-full space-y-2 p-2.5 sm:p-3 rounded-2xl border border-pink-300/80 bg-gradient-to-br from-sky-100/65 via-pink-100/65 via-orange-100/65 via-pink-100/65 to-sky-100/65 backdrop-blur-xs"
              >
                <div className="flex items-center justify-between gap-2 text-[14px] text-slate-800 px-0.5">
                  <span className="flex items-center gap-1.5 font-bold">
                    <ImageIcon size={15} className="text-pink-600 shrink-0" />
                    <span>Слайд-шоу</span>
                  </span>
                  <span className="px-2.5 py-0.5 rounded-xl text-white font-bold text-[14px] bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400">
                    {currentIdx + 1} / {block.urls.length}
                  </span>
                </div>
                <div className="relative rounded-xl overflow-hidden bg-white/80 flex items-center justify-center border border-pink-200/90 p-1.5 min-h-[180px]">
                  {isVideoMediaUrl(currentSlideUrl) ? (
                    <video src={toBrowserMediaProxyUrl(currentSlideUrl)} controls muted playsInline className="w-auto h-auto max-w-full max-h-[72vh] object-contain rounded-lg mx-auto block" />
                  ) : (
                    <button
                      type="button"
                      onClick={onImageClick ? () => onImageClick(currentSlideUrl, currentCaption || `Слайд ${currentIdx + 1}`) : undefined}
                      className={`group relative w-full flex items-center justify-center ${onImageClick ? 'cursor-zoom-in' : 'cursor-default'}`}
                      title={onImageClick ? 'Нажмите, чтобы открыть изображение в полном размере' : undefined}
                    >
                      <CachedMediaImage
                        src={currentSlideUrl}
                        alt={currentCaption || `Слайд ${currentIdx + 1}`}
                        className="w-auto h-auto max-w-full max-h-[72vh] object-contain rounded-lg mx-auto block"
                      />
                      {onImageClick && (
                        <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded-xl text-white text-[14px] font-bold shadow-md bg-gradient-to-r from-sky-400/95 via-pink-500/95 to-orange-400/95 flex items-center gap-1 pointer-events-none opacity-95 group-hover:opacity-100 transition-opacity">
                          <ZoomIn className="w-4 h-4 shrink-0" />
                          <span className="hidden sm:inline">Увеличить</span>
                        </span>
                      )}
                    </button>
                  )}
                  {block.urls.length > 1 && (
                    <>
                      <button
                        type="button"
                        aria-label="Предыдущий слайд"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSlideIdx(idx, (currentIdx - 1 + block.urls.length) % block.urls.length);
                        }}
                        className="absolute left-2 top-1/2 -translate-y-1/2 bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 hover:opacity-95 text-white p-2 rounded-full cursor-pointer shadow-md"
                      >
                        <ChevronLeft size={18} />
                      </button>
                      <button
                        type="button"
                        aria-label="Следующий слайд"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSlideIdx(idx, (currentIdx + 1) % block.urls.length);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 hover:opacity-95 text-white p-2 rounded-full cursor-pointer shadow-md"
                      >
                        <ChevronRight size={18} />
                      </button>
                    </>
                  )}
                </div>
                {currentCaption && (
                  <div className="text-center text-[14px] text-slate-800 font-medium px-2 break-words">
                    {currentCaption}
                  </div>
                )}
                {block.urls.length > 1 && (
                  <div className="flex items-center justify-center flex-wrap gap-1.5 pt-0.5">
                    {block.urls.map((_: string, sIdx: number) => (
                      <button
                        key={sIdx}
                        type="button"
                        aria-label={`Перейти к слайду ${sIdx + 1}`}
                        onClick={() => setSlideIdx(idx, sIdx)}
                        className={`h-2.5 rounded-full transition-all cursor-pointer ${
                          sIdx === currentIdx
                            ? 'w-7 bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400'
                            : 'w-2.5 bg-pink-300/80 hover:bg-pink-400'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          }

          case 'codeblock':
            return <LightTelegramCodeBlock key={idx} code={block.code} lang={block.lang} />;

          case 'formula_block':
            return (
              <div key={idx} className="my-2.5 p-3 rounded-2xl border border-pink-300 bg-white/95 text-pink-700 font-mono text-[14px] text-center shadow-2xs font-bold overflow-x-auto">
                $${block.formula}$$
              </div>
            );

          case 'table':
            return (
              <div key={idx} className="w-full max-w-full overflow-x-auto my-3 rounded-2xl border border-pink-300/90 bg-gradient-to-br from-sky-50/75 via-pink-50/75 via-orange-50/75 via-pink-50/75 to-sky-50/75 backdrop-blur-xs">
                <table className="w-full text-[14px] border-collapse">
                  <thead>
                    <tr className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 font-bold text-slate-900 border-b border-pink-300">
                      {block.headers.map((h: string, hIdx: number) => {
                        const align = block.alignments?.[hIdx] || 'left';
                        const alignClass = align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';
                        return (
                          <th key={hIdx} className={`p-2.5 sm:p-3 border-r border-pink-200/80 last:border-r-0 font-bold text-slate-900 break-words ${alignClass}`}>
                            {formatTelegramInline(h, 'rich', onImageClick)}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row: string[], rIdx: number) => (
                      <tr key={rIdx} className="border-t border-pink-200/60 hover:bg-white/60 transition-colors even:bg-white/35">
                        {row.map((cell: string, cIdx: number) => {
                          const align = block.alignments?.[cIdx] || 'left';
                          const alignClass = align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';
                          return (
                            <td key={cIdx} className={`p-2.5 sm:p-3 border-r border-pink-200/60 last:border-r-0 text-slate-800 break-words ${alignClass}`}>
                              {formatTelegramInline(cell, 'rich', onImageClick)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'list':
            return (
              <div key={idx} className="space-y-1.5 my-1.5 pl-1">
                {block.items.map((it: any, iIdx: number) => {
                  if (it.kind === 'task-done') {
                    return (
                      <div key={iIdx} className="flex items-start space-x-2 text-slate-900 font-medium">
                        <CheckSquare size={16} className="text-pink-600 shrink-0 mt-0.5" />
                        <span className="line-through text-slate-500">{formatTelegramInline(it.text, 'rich', onImageClick)}</span>
                      </div>
                    );
                  }
                  if (it.kind === 'task') {
                    return (
                      <div key={iIdx} className="flex items-start space-x-2 text-slate-900 font-medium">
                        <Square size={16} className="text-pink-400 shrink-0 mt-0.5" />
                        <span>{formatTelegramInline(it.text, 'rich', onImageClick)}</span>
                      </div>
                    );
                  }
                  if (it.kind === 'ordered') {
                    return (
                      <div key={iIdx} className="flex items-start space-x-2 text-slate-900 font-medium pl-1">
                        <span className="font-mono font-bold text-pink-600 shrink-0">{it.num}.</span>
                        <span>{formatTelegramInline(it.text, 'rich', onImageClick)}</span>
                      </div>
                    );
                  }
                  return (
                    <div key={iIdx} className="flex items-start space-x-2 text-slate-900 font-medium pl-1">
                      <span className="text-pink-500 font-bold shrink-0">•</span>
                      <span>{formatTelegramInline(it.text, 'rich', onImageClick)}</span>
                    </div>
                  );
                })}
              </div>
            );

          case 'paragraph':
          default:
            return (
              <div key={idx} className="space-y-1">
                {block.lines.map((line: string, lIdx: number) => (
                  <div key={lIdx} className="leading-relaxed text-slate-900 break-words font-sans">
                    {formatTelegramInline(line, 'rich', onImageClick)}
                  </div>
                ))}
              </div>
            );
        }
      })}
    </div>
  );
}

export function renderMediaAttachment(
  type: string,
  mediaList: string[],
  isCompact: boolean,
  onImageClick?: (url: string, alt?: string) => void
) {
  if (type === 'none' || !mediaList || mediaList.length === 0) return null;

  if (type === 'photo') {
    if (isVideoMediaUrl(mediaList[0])) {
      return isCompact ? (
        <div className="rounded-xl overflow-hidden border border-pink-200/80 bg-gradient-to-br from-sky-50/80 via-pink-50/80 to-orange-50/80">
          <video
            src={toBrowserMediaProxyUrl(mediaList[0])}
            muted
            playsInline
            preload="metadata"
            className="w-full h-auto max-h-[200px] object-contain mx-auto block"
          />
        </div>
      ) : (
        <div className="rounded-2xl overflow-hidden border border-pink-200/80 bg-gradient-to-br from-sky-50/80 via-pink-50/80 to-orange-50/80 shadow-2xs">
          <video
            controls
            playsInline
            preload="metadata"
            src={toBrowserMediaProxyUrl(mediaList[0])}
            className="w-full h-auto max-h-[72vh] object-contain mx-auto block"
          />
        </div>
      );
    }
    return (
      <ZoomableMarkdownImage
        url={mediaList[0]}
        alt="Вложение"
        isCompact={isCompact}
        onImageClick={onImageClick}
      />
    );
  }

  if (type === 'album') {
    const albumMaxH = isCompact ? 'max-h-[260px]' : 'max-h-[460px]';
    return (
      <div className={`grid items-start gap-1.5 rounded-2xl overflow-hidden border border-pink-200/80 p-1.5 bg-white/90 shadow-2xs ${
        mediaList.length === 2 ? 'grid-cols-1 sm:grid-cols-2' : mediaList.length >= 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1'
      }`}>
        {mediaList.slice(0, isCompact ? 3 : 10).map((mediaUrl, i) => {
          const cleanMediaUrl = normalizeProTalkMediaUrl(mediaUrl) || mediaUrl;
          return (
            <div key={i} className="relative overflow-hidden rounded-xl bg-sky-50/70 flex items-center justify-center">
              {isVideoMediaUrl(cleanMediaUrl) ? (
                <video
                  src={toBrowserMediaProxyUrl(cleanMediaUrl)}
                  muted
                  playsInline
                  preload="metadata"
                  className={`w-full h-auto ${albumMaxH} object-contain mx-auto block`}
                />
              ) : (
                <CachedMediaImage
                  src={cleanMediaUrl}
                  alt={`Медиа ${i + 1}`}
                  onClick={onImageClick ? () => onImageClick(cleanMediaUrl, `Медиа ${i + 1}`) : undefined}
                  className={`w-full h-auto ${albumMaxH} object-contain mx-auto block ${onImageClick ? 'cursor-zoom-in' : ''}`}
                />
              )}
              {isCompact && i === 2 && mediaList.length > 3 && (
                <div className="absolute inset-0 bg-gradient-to-br from-sky-500/80 via-pink-500/80 to-orange-500/80 flex items-center justify-center text-white font-bold text-[14px]">
                  +{mediaList.length - 3}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  if (type === 'video') {
    return isCompact ? (
      <div className="flex items-center space-x-2 p-2 bg-pink-50/90 border border-pink-200/80 rounded-xl text-[14px] text-pink-700 font-bold">
        <Video size={14} className="text-pink-600 shrink-0" />
        <span className="truncate">Видеозапись</span>
      </div>
    ) : (
      <div className="rounded-2xl overflow-hidden border border-pink-200/80 bg-gradient-to-br from-sky-50/80 via-pink-50/80 to-orange-50/80 shadow-2xs">
        <video controls src={toBrowserMediaProxyUrl(mediaList[0])} className="w-full h-auto max-h-[72vh] object-contain mx-auto block" />
      </div>
    );
  }

  if (type === 'video_note' || type === 'round') {
    return (
      <div className="flex items-center space-x-2.5 p-2 bg-sky-50/90 border border-sky-200/80 rounded-2xl">
        <div className="w-10 h-10 rounded-full border-2 border-pink-400 overflow-hidden shrink-0 bg-gradient-to-br from-sky-100 via-pink-100 to-orange-100 flex items-center justify-center">
          {mediaList[0] ? (
            <video src={toBrowserMediaProxyUrl(mediaList[0])} className="w-full h-full object-cover" />
          ) : (
            <Film size={16} className="text-pink-500" />
          )}
        </div>
        <div className="min-w-0">
          <span className="text-[14px] font-bold text-slate-800 block">Кружок (Video Note)</span>
          <span className="text-[14px] text-pink-600 truncate block">Круглое видеосообщение</span>
        </div>
      </div>
    );
  }

  if (type === 'audio' || type === 'voice') {
    return isCompact ? (
      <div className="flex items-center space-x-2 p-2 bg-orange-50/90 border border-orange-200/80 rounded-xl text-[14px] text-orange-800 font-bold">
        <Music size={14} className="text-orange-500 shrink-0" />
        <span className="truncate">Аудиозапись / Голос ({mediaList.length} шт.)</span>
      </div>
    ) : (
      <div className="p-3 bg-white/90 border border-pink-200/80 rounded-2xl shadow-2xs space-y-2">
        <span className="text-[14px] font-bold text-pink-700 flex items-center space-x-1.5">
          <Music size={14} className="text-pink-500" />
          <span>Аудиовложения ({mediaList.length}):</span>
        </span>
        <div className="space-y-1.5">
          {mediaList.map((aud, idx) => (
            <audio key={idx} controls src={toBrowserMediaProxyUrl(aud)} className="w-full h-8" />
          ))}
        </div>
      </div>
    );
  }

  if (type === 'document' || type === 'file') {
    return (
      <div className="p-2.5 bg-white/90 border border-pink-200/80 rounded-xl flex items-center space-x-2.5 text-[14px] text-slate-800 shadow-2xs">
        <FileText size={16} className="text-pink-500 shrink-0" />
        <div className="min-w-0 flex-1">
          <span className="font-bold truncate block">Документ ({mediaList.length} шт.)</span>
          <span className="text-[14px] text-slate-500 truncate block font-mono">{mediaList[0]}</span>
        </div>
      </div>
    );
  }

  return null;
}
