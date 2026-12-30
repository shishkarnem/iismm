import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Paperclip,
  Volume2,
  ZoomIn
} from 'lucide-react';
import type { BlogPostData } from '../PostCardRenderer';
import { TelegramAlbumCollage } from '../TelegramAlbumCollage';
import { CachedMediaImage } from '../CachedMediaImage';
import { markProTalkMediaUrlFailed, normalizeProTalkMediaUrl, toBrowserMediaProxyUrl } from '../../constants/proTalkStorage';
import { isVideoMediaUrl } from '../../utils/urlUtils';
import { stripDuplicateTitleFromPostContent } from '../../utils/formatting/postTitleAndTagHelpers';
import { parseRichBlocks, parseV2Blocks } from '../markdown/markdownParsers';
import { formatTelegramInline } from '../markdown/markdownTypesAndUtils';
import {
  RichAudioPreview,
  RichDocumentPreview,
  RichVideoPreview
} from '../post-editor/preview/RichButtonsAndMediaPreview';
import { TakeStyleButton } from './TakeStyleButton';
import { CopyScenarioButton } from './CopyScenarioButton';

interface FeedPostMediaAndExcerptProps {
  post: BlogPostData;
  postUrl: string;
  effectiveAttachmentType: string;
  effectiveAttachmentUrl?: string;
  effectiveAttachmentUrls: string[];
  currentUserId?: string;
  onNavigate?: (path: string) => void;
}

type ExtractedMedia =
  | { kind: 'collage'; urls: string[] }
  | { kind: 'slideshow'; urls: string[] }
  | { kind: 'image'; url: string; alt?: string }
  | { kind: 'video'; url: string; caption?: string }
  | { kind: 'audio'; url: string; caption?: string; isVoice?: boolean }
  | { kind: 'document'; url: string; caption?: string };

function extractInlineRichMediaAndLines(
  rawContent: string,
  formatHint?: string
): {
  resolvedFormat: 'v2' | 'rich';
  inlineMedia: ExtractedMedia | null;
  excerptLines: string[];
} {
  const hasStrictRichFeatures =
    /<details|<tg-collage|<tg-slideshow|<tg-button|<tg-document|<video|<audio|!\[.*?\]\s*\([^\)]+\)|\[[\u200B\s]*\]\s*\(https?:|<table\b|<\/tg-(?:collage|slideshow|button|document)/i.test(
      rawContent
    );
  const hasAutoRichFeatures =
    hasStrictRichFeatures ||
    /(?:^|\n)\s*#{1,6}\s+[^\s#]|\|:?---|(?:^|\n)\s*[-*]\s*\[[ xX]\]/i.test(rawContent);

  const resolvedFormat: 'v2' | 'rich' =
    formatHint === 'rich'
      ? 'rich'
      : formatHint === 'v2'
      ? hasStrictRichFeatures
        ? 'rich'
        : 'v2'
      : hasAutoRichFeatures
      ? 'rich'
      : 'v2';

  const excerptLines: string[] = [];
  let inlineMedia: ExtractedMedia | null = null;

  if (resolvedFormat === 'rich') {
    const blocks = parseRichBlocks(rawContent);
    for (const block of blocks) {
      if (block.type === 'empty' || block.type === 'button_row') continue;

      if (block.type === 'collage' && Array.isArray(block.urls) && block.urls.length > 0) {
        if (!inlineMedia) inlineMedia = { kind: 'collage', urls: block.urls };
        continue;
      }
      if (block.type === 'slideshow' && Array.isArray(block.urls) && block.urls.length > 0) {
        if (!inlineMedia) inlineMedia = { kind: 'slideshow', urls: block.urls };
        continue;
      }
      if (block.type === 'image' && block.url) {
        if (!inlineMedia) inlineMedia = { kind: 'image', url: block.url, alt: block.alt };
        continue;
      }
      if (block.type === 'video' && block.url) {
        if (!inlineMedia) inlineMedia = { kind: 'video', url: block.url, caption: block.caption };
        continue;
      }
      if (block.type === 'audio' && block.url) {
        if (!inlineMedia) {
          inlineMedia = {
            kind: 'audio',
            url: block.url,
            caption: block.caption,
            isVoice: Boolean(block.isVoice)
          };
        }
        continue;
      }
      if (block.type === 'document' && block.url) {
        if (!inlineMedia) inlineMedia = { kind: 'document', url: block.url, caption: block.caption };
        continue;
      }

      if (block.type === 'h1' || block.type === 'h2' || block.type === 'h3' || block.type === 'h4') {
        const text = String(block.content || '').trim();
        if (text) excerptLines.push(/^<b>[\s\S]*<\/b>$/i.test(text) ? text : `<b>${text}</b>`);
      } else if (block.type === 'paragraph' && Array.isArray(block.lines)) {
        for (const l of block.lines) {
          const clean = String(l || '').trim();
          if (clean) excerptLines.push(clean);
        }
      } else if (block.type === 'list' && Array.isArray(block.items)) {
        for (const it of block.items) {
          const t = String(it.text || '').trim();
          if (!t) continue;
          if (it.kind === 'ordered') excerptLines.push(`${it.num}. ${t}`);
          else if (it.kind === 'task-done') excerptLines.push(`☑ ${t}`);
          else if (it.kind === 'task') excerptLines.push(`☐ ${t}`);
          else excerptLines.push(`• ${t}`);
        }
      } else if (block.type === 'blockquote') {
        const q = String(block.content || '').replace(/\s+/g, ' ').trim();
        if (q) excerptLines.push(`«${q}»`);
      } else if (block.type === 'details') {
        const s = String(block.summary || '').trim();
        const c = String(block.content || '').replace(/\s+/g, ' ').trim();
        if (s || c) excerptLines.push(s && c ? `${s}: ${c}` : s || c);
      } else if (block.type === 'codeblock' && block.code) {
        const codeLines = String(block.code)
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 5);
        excerptLines.push(...codeLines);
      } else if (block.type === 'table' && Array.isArray(block.headers)) {
        const hdr = block.headers.map((h: string) => String(h || '').trim()).filter(Boolean).join(' · ');
        if (hdr) excerptLines.push(hdr);
      }
    }
  } else {
    const blocks = parseV2Blocks(rawContent);
    for (const block of blocks) {
      if (block.type === 'empty') continue;
      if (block.type === 'image' && block.url) {
        if (!inlineMedia) inlineMedia = { kind: 'image', url: block.url, alt: block.alt };
        continue;
      }
      if (block.type === 'codeblock' && block.code) {
        const codeLines = String(block.code)
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 5);
        excerptLines.push(...codeLines);
        continue;
      }
      if (block.content) {
        const subLines = String(block.content)
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        excerptLines.push(...subLines);
      }
    }
  }

  return {
    resolvedFormat,
    inlineMedia,
    excerptLines: excerptLines.slice(0, 12)
  };
}

export const FeedPostMediaAndExcerpt: React.FC<FeedPostMediaAndExcerptProps> = ({
  post,
  postUrl,
  effectiveAttachmentType,
  effectiveAttachmentUrl,
  effectiveAttachmentUrls,
  currentUserId,
  onNavigate
}) => {
  const [imageError, setImageError] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);

  const rawContent =
    post.content || (post as any).post_text || (post as any).postText || post.desc || '';
  const cleanedContent = useMemo(
    () => stripDuplicateTitleFromPostContent(rawContent, post.title),
    [rawContent, post.title]
  );

  const { resolvedFormat, inlineMedia, excerptLines } = useMemo(
    () => extractInlineRichMediaAndLines(cleanedContent, post.messageFormat),
    [cleanedContent, post.messageFormat]
  );

  const openSinglePost = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onNavigate) {
      onNavigate(postUrl);
    } else {
      window.history.pushState(null, '', postUrl);
      window.dispatchEvent(new Event('popstate'));
    }
  };

  const hasExplicitMedia =
    effectiveAttachmentType !== 'none' &&
    Boolean(effectiveAttachmentUrl || effectiveAttachmentUrls.length > 0);

  return (
    <div className="flex-1 flex flex-col gap-3 min-w-0">
      {/* Explicit attachment media */}
      {hasExplicitMedia && (
        <div className="rounded-xl overflow-hidden border border-pink-200/80 bg-gradient-to-br from-sky-50/75 via-pink-50/75 to-orange-50/75">
          {effectiveAttachmentType === 'photo' && effectiveAttachmentUrl && !imageError && (
            <div
              onClick={openSinglePost}
              className="w-full flex justify-center cursor-pointer p-1 bg-gradient-to-br from-sky-50/70 via-pink-50/70 to-orange-50/70"
            >
              <img
                src={toBrowserMediaProxyUrl(effectiveAttachmentUrl)}
                alt={post.title || 'Вложение'}
                className="w-auto h-auto max-w-full max-h-[70vh] object-contain rounded-lg mx-auto block"
                loading="lazy"
                onError={() => {
                  markProTalkMediaUrlFailed(effectiveAttachmentUrl);
                  setImageError(true);
                }}
              />
            </div>
          )}

          {effectiveAttachmentType === 'video' && effectiveAttachmentUrl && (
            <video
              src={toBrowserMediaProxyUrl(effectiveAttachmentUrl)}
              controls
              className="w-full h-auto max-h-[70vh] object-contain rounded-lg bg-gradient-to-br from-sky-50/80 via-pink-50/80 to-orange-50/80 mx-auto block"
              preload="metadata"
            />
          )}

          {effectiveAttachmentType === 'video_note' && effectiveAttachmentUrl && (
            <div className="w-36 h-36 rounded-full overflow-hidden border-2 border-pink-400 shadow-md bg-gradient-to-br from-sky-100 via-pink-100 to-orange-100 mx-auto my-3 shrink-0">
              <video
                src={toBrowserMediaProxyUrl(effectiveAttachmentUrl)}
                autoPlay
                loop
                muted
                playsInline
                className="w-full h-full object-cover rounded-full"
              />
            </div>
          )}

          {effectiveAttachmentType === 'album' && effectiveAttachmentUrls.length > 0 && (
            <div className="p-1.5">
              <TelegramAlbumCollage urls={effectiveAttachmentUrls} />
            </div>
          )}

          {effectiveAttachmentType === 'audio' && effectiveAttachmentUrl && (
            <div className="p-3 flex items-center space-x-3">
              <Volume2 className="w-6 h-6 text-pink-600 shrink-0" />
              <audio src={toBrowserMediaProxyUrl(effectiveAttachmentUrl)} controls className="w-full h-9" />
            </div>
          )}

          {effectiveAttachmentType === 'document' && effectiveAttachmentUrl && (
            <div className="p-3 flex items-center justify-between gap-2">
              <div className="flex items-center space-x-2 min-w-0">
                <Paperclip className="w-5 h-5 text-pink-600 shrink-0" />
                <span className="text-[14px] text-slate-800 font-medium truncate">
                  {effectiveAttachmentUrl.split('/').pop() || 'Документ к публикации'}
                </span>
              </div>
              <a
                href={toBrowserMediaProxyUrl(effectiveAttachmentUrl, { silent: false })}
                download
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 text-[14px] font-bold text-pink-600 bg-white border border-pink-300 rounded-lg hover:bg-pink-50 shrink-0"
              >
                Скачать
              </a>
            </div>
          )}
        </div>
      )}

      {/* Inline Rich media (when no explicit V2 attachment exists) */}
      {!hasExplicitMedia && inlineMedia && (
        <div className="rounded-xl overflow-hidden border border-pink-200/80 bg-gradient-to-br from-sky-50/75 via-pink-50/75 to-orange-50/75">
          {inlineMedia.kind === 'image' && (
            <div onClick={openSinglePost} className="w-full flex justify-center cursor-pointer p-1">
              <CachedMediaImage
                src={normalizeProTalkMediaUrl(inlineMedia.url) || inlineMedia.url}
                alt={inlineMedia.alt || post.title || 'Изображение'}
                className="w-auto h-auto max-w-full max-h-[70vh] object-contain rounded-lg mx-auto block"
              />
            </div>
          )}

          {inlineMedia.kind === 'collage' && (
            <div className="p-2 space-y-1.5">
              <div className="text-[14px] text-pink-700 font-bold flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 shrink-0" />
                <span>Коллаж ({inlineMedia.urls.length})</span>
              </div>
              <div
                className={`grid gap-1.5 items-start rounded-xl overflow-hidden ${
                  inlineMedia.urls.length === 1
                    ? 'grid-cols-1'
                    : inlineMedia.urls.length === 2
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : 'grid-cols-1 sm:grid-cols-3'
                }`}
              >
                {inlineMedia.urls.slice(0, 3).map((u, idx) => {
                  const cleanU = normalizeProTalkMediaUrl(u) || u;
                  return (
                    <div
                      key={idx}
                      className="relative bg-white/80 rounded-lg overflow-hidden border border-pink-200 flex items-center justify-center"
                    >
                      {isVideoMediaUrl(cleanU) ? (
                        <video
                          src={toBrowserMediaProxyUrl(cleanU)}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-auto max-h-[420px] object-contain mx-auto block"
                        />
                      ) : (
                        <CachedMediaImage
                          src={cleanU}
                          alt={`Медиа ${idx + 1}`}
                          className="w-full h-auto max-h-[420px] object-contain mx-auto block"
                        />
                      )}
                      {idx === 2 && inlineMedia.urls.length > 3 && (
                        <div className="absolute inset-0 bg-gradient-to-br from-sky-500/80 via-pink-500/80 to-orange-500/80 flex items-center justify-center text-white font-bold text-[14px]">
                          +{inlineMedia.urls.length - 3}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {inlineMedia.kind === 'slideshow' && inlineMedia.urls.length > 0 && (() => {
            const safeIdx = slideIdx % inlineMedia.urls.length;
            const currentUrl =
              normalizeProTalkMediaUrl(inlineMedia.urls[safeIdx]) || inlineMedia.urls[safeIdx];
            return (
              <div className="p-2 space-y-1.5">
                <div className="flex items-center justify-between text-[14px] text-pink-700 font-bold">
                  <span className="flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 shrink-0" />
                    <span>Слайд-шоу</span>
                  </span>
                  <span>
                    {safeIdx + 1} / {inlineMedia.urls.length}
                  </span>
                </div>
                <div className="relative min-h-[180px] p-1.5 rounded-xl overflow-hidden bg-white/70 border border-pink-200 flex items-center justify-center">
                  {isVideoMediaUrl(currentUrl) ? (
                    <video
                      src={toBrowserMediaProxyUrl(currentUrl)}
                      controls
                      muted
                      playsInline
                      className="w-auto h-auto max-w-full max-h-[70vh] object-contain rounded-lg mx-auto block"
                    />
                  ) : (
                    <CachedMediaImage
                      src={currentUrl}
                      alt={`Слайд ${safeIdx + 1}`}
                      className="w-auto h-auto max-w-full max-h-[70vh] object-contain rounded-lg mx-auto block"
                    />
                  )}
                  {inlineMedia.urls.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSlideIdx(
                            (safeIdx - 1 + inlineMedia.urls.length) % inlineMedia.urls.length
                          );
                        }}
                        className="absolute left-2 top-1/2 -translate-y-1/2 bg-white/90 hover:bg-white text-slate-800 p-1.5 rounded-full cursor-pointer shadow-md border border-pink-200"
                        aria-label="Предыдущий слайд"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSlideIdx((safeIdx + 1) % inlineMedia.urls.length);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 bg-white/90 hover:bg-white text-slate-800 p-1.5 rounded-full cursor-pointer shadow-md border border-pink-200"
                        aria-label="Следующий слайд"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })()}

          {inlineMedia.kind === 'video' && (
            <div className="p-2">
              <RichVideoPreview url={inlineMedia.url} caption={inlineMedia.caption} />
            </div>
          )}

          {inlineMedia.kind === 'audio' && (
            <div className="p-2">
              <RichAudioPreview
                url={inlineMedia.url}
                caption={inlineMedia.caption}
                isVoice={inlineMedia.isVoice}
              />
            </div>
          )}

          {inlineMedia.kind === 'document' && (
            <div className="p-2">
              <RichDocumentPreview url={inlineMedia.url} caption={inlineMedia.caption} />
            </div>
          )}
        </div>
      )}

      {/* First 5 lines of post text */}
      {excerptLines.length > 0 && (
        <div className="text-[14px] md:text-[15px] leading-relaxed font-sans text-slate-800 break-words line-clamp-5">
          {excerptLines.map((line, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 && <br />}
              {formatTelegramInline(line, resolvedFormat)}
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Read more CTA + Take Style buttons */}
      <div className="mt-auto pt-1 flex flex-wrap items-center gap-2">
        <button
          type="button"
          id={`read-more-${post.id}`}
          onClick={openSinglePost}
          className="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold shadow-xs hover:opacity-95 transition-all inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <span>Подробнее</span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </button>

        <TakeStyleButton
          post={post}
          currentUserId={currentUserId}
          onNavigate={onNavigate}
          className="w-full sm:w-auto"
        />

        <CopyScenarioButton
          post={post}
          currentUserId={currentUserId}
          onNavigate={onNavigate}
          className="w-full sm:w-auto"
        />
      </div>
    </div>
  );
};

export const SinglePostAttachmentViewer: React.FC<{
  effectiveAttachmentType: string;
  effectiveAttachmentUrl?: string;
  effectiveAttachmentUrls: string[];
  title?: string;
  imageError: boolean;
  onImageError: () => void;
  onImageClick?: (url: string, alt?: string) => void;
}> = ({
  effectiveAttachmentType,
  effectiveAttachmentUrl,
  effectiveAttachmentUrls,
  title,
  imageError,
  onImageError,
  onImageClick
}) => {
  if (effectiveAttachmentType === 'none') return null;
  const cleanCoverUrl = effectiveAttachmentUrl ? (normalizeProTalkMediaUrl(effectiveAttachmentUrl) || effectiveAttachmentUrl) : '';
  return (
    <div className="rounded-xl overflow-hidden border border-pink-200/80 bg-white/40">
      {effectiveAttachmentType === 'photo' && cleanCoverUrl && !imageError && (
        <div
          onClick={onImageClick ? () => onImageClick(cleanCoverUrl, title || 'Изображение') : undefined}
          className={`group relative w-full flex justify-center p-1 bg-gradient-to-br from-sky-50/70 via-pink-50/70 to-orange-50/70 ${onImageClick ? 'cursor-zoom-in' : ''}`}
        >
          <img
            src={cleanCoverUrl}
            alt={title || 'Вложение'}
            className="w-auto h-auto max-w-full max-h-[82vh] object-contain rounded-lg mx-auto block"
            loading="lazy"
            onError={() => {
              markProTalkMediaUrlFailed(cleanCoverUrl);
              onImageError();
            }}
          />
          {onImageClick && (
            <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-xl text-white text-[14px] font-bold shadow-md bg-gradient-to-r from-sky-400/95 via-pink-500/95 to-orange-400/95 flex items-center gap-1 pointer-events-none opacity-95 group-hover:opacity-100 transition-opacity">
              <ZoomIn className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Увеличить</span>
            </span>
          )}
        </div>
      )}

      {effectiveAttachmentType === 'video' && effectiveAttachmentUrl && (
        <video
          src={toBrowserMediaProxyUrl(effectiveAttachmentUrl)}
          controls
          className="w-full h-auto max-h-[78vh] object-contain rounded-lg bg-gradient-to-br from-sky-50/70 via-pink-50/70 to-orange-50/70 mx-auto block"
          preload="metadata"
        />
      )}

      {effectiveAttachmentType === 'video_note' && effectiveAttachmentUrl && (
        <div className="w-40 h-40 rounded-full overflow-hidden border-2 border-pink-400 shadow-lg bg-gradient-to-br from-sky-100 via-pink-100 to-orange-100 mx-auto my-3 shrink-0">
          <video
            src={toBrowserMediaProxyUrl(effectiveAttachmentUrl)}
            autoPlay
            loop
            muted
            playsInline
            className="w-full h-full object-cover rounded-full"
          />
        </div>
      )}

      {effectiveAttachmentType === 'album' && effectiveAttachmentUrls.length > 0 && (
        <TelegramAlbumCollage urls={effectiveAttachmentUrls} />
      )}

      {effectiveAttachmentType === 'audio' && effectiveAttachmentUrl && (
        <div className="p-3 flex items-center space-x-3">
          <Volume2 className="w-6 h-6 text-pink-600 shrink-0" />
          <audio src={toBrowserMediaProxyUrl(effectiveAttachmentUrl)} controls className="w-full h-9" />
        </div>
      )}

      {effectiveAttachmentType === 'document' && effectiveAttachmentUrl && (
        <div className="p-3 flex items-center justify-between">
          <div className="flex items-center space-x-2 truncate">
            <Paperclip className="w-5 h-5 text-pink-600 shrink-0" />
            <span className="text-[14px] text-slate-800 font-medium truncate">
              {effectiveAttachmentUrl.split('/').pop() || 'Документ к публикации'}
            </span>
          </div>
          <a
            href={toBrowserMediaProxyUrl(effectiveAttachmentUrl, { silent: false })}
            download
            target="_blank"
            rel="noreferrer"
            className="px-3 py-1.5 text-[14px] font-bold text-pink-600 bg-white border border-pink-300 rounded-lg hover:bg-pink-50"
          >
            Скачать
          </a>
        </div>
      )}
    </div>
  );
};

