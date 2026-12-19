import React from 'react';
import { ExternalLink, FileText, Film, Image as ImageIcon, Mic, Music, Play } from 'lucide-react';
import { CachedMediaImage } from '../../CachedMediaImage';
import { RichDocumentPreview } from '../../post-editor/preview/RichButtonsAndMediaPreview';
import { normalizeProTalkMediaUrl, toBrowserMediaProxyUrl } from '../../../constants/proTalkStorage';
import { isVideoMediaUrl } from '../../../utils/urlUtils';

export interface ScenarioNormalizedMediaItem {
  url: string;
  type: 'photo' | 'video' | 'animation' | 'document' | 'audio' | 'voice';
  fileName?: string;
  mimeType?: string;
  duration?: number;
}

function inferTypeFromUrlAndHints(
  url: string,
  explicitType?: string,
  mimeType?: string,
  fallbackKind?: string
): ScenarioNormalizedMediaItem['type'] {
  const t = String(explicitType || '').toLowerCase().trim();
  const mime = String(mimeType || '').toLowerCase().trim();
  if (t === 'video' || t === 'video_note' || mime.startsWith('video/')) return 'video';
  if (t === 'animation') return 'animation';
  if (t === 'voice') return 'voice';
  if (t === 'audio' || mime.startsWith('audio/')) return 'audio';
  if (t === 'document' || mime.startsWith('application/')) return 'document';
  if (t === 'photo' || t === 'image' || mime.startsWith('image/')) return 'photo';

  if (isVideoMediaUrl(url)) return 'video';

  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.gif')) return 'animation';
  if (/\.(mp3|wav|m4a|flac|aac|ogg|oga)$/i.test(clean)) {
    return fallbackKind === 'voice' ? 'voice' : 'audio';
  }
  if (/\.(pdf|doc|docx|xls|xlsx|ppt|pptx|zip|rar|7z|txt|csv|json|xml)$/i.test(clean)) {
    return 'document';
  }

  const fk = String(fallbackKind || '').toLowerCase().trim();
  if (fk === 'video' || fk === 'video_note') return 'video';
  if (fk === 'animation') return 'animation';
  if (fk === 'voice') return 'voice';
  if (fk === 'audio') return 'audio';
  if (fk === 'document') return 'document';
  return 'photo';
}

export function extractScenarioMediaItems(output: any): ScenarioNormalizedMediaItem[] {
  if (!output || typeof output !== 'object') return [];
  const fallbackKind = String(
    output.attachmentKind || output.attachmentType || output.mediaType || ''
  );

  const items: ScenarioNormalizedMediaItem[] = [];
  const seen = new Set<string>();

  const pushItem = (rawUrl: unknown, rawMeta?: any) => {
    const rawStr = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!rawStr) return;
    const normalized = normalizeProTalkMediaUrl(rawStr) || rawStr;
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    items.push({
      url: normalized,
      type: inferTypeFromUrlAndHints(
        normalized,
        rawMeta?.type,
        rawMeta?.mimeType,
        fallbackKind
      ),
      fileName: typeof rawMeta?.fileName === 'string' ? rawMeta.fileName : undefined,
      mimeType: typeof rawMeta?.mimeType === 'string' ? rawMeta.mimeType : undefined,
      duration: typeof rawMeta?.duration === 'number' ? rawMeta.duration : undefined
    });
  };

  if (Array.isArray(output.mediaItems)) {
    for (const mi of output.mediaItems) {
      if (mi && typeof mi === 'object') {
        pushItem(mi.url, mi);
      }
    }
  }
  if (Array.isArray(output.attachmentUrls)) {
    for (const u of output.attachmentUrls) pushItem(u);
  }
  if (Array.isArray(output.imageUrls)) {
    for (const u of output.imageUrls) pushItem(u);
  }
  if (typeof output.imageUrl === 'string' && output.imageUrl.trim()) {
    pushItem(output.imageUrl);
  }

  return items;
}

export function describeScenarioMediaSummary(
  items: ScenarioNormalizedMediaItem[]
): string {
  if (!items || items.length === 0) return '';
  let photos = 0;
  let videos = 0;
  let docs = 0;
  let audios = 0;

  for (const item of items) {
    if (item.type === 'video' || item.type === 'animation') videos += 1;
    else if (item.type === 'document') docs += 1;
    else if (item.type === 'audio' || item.type === 'voice') audios += 1;
    else photos += 1;
  }

  const parts: string[] = [];
  if (photos > 0) parts.push(`${photos} фото`);
  if (videos > 0) parts.push(`${videos} видео`);
  if (docs > 0) parts.push(`${docs} файл.`);
  if (audios > 0) parts.push(`${audios} аудио`);

  if (items.length > 1) {
    return `Альбом (${items.length} влож.: ${parts.join(', ')})`;
  }
  if (videos === 1) return 'Видеовложение';
  if (docs === 1) return 'Документ';
  if (audios === 1) return 'Аудиовложение';
  return 'Фотография';
}

interface ScenarioMediaPreviewProps {
  output: any;
  variant?: 'collapsed' | 'expanded' | 'full';
}

export const ScenarioMediaPreview: React.FC<ScenarioMediaPreviewProps> = ({
  output,
  variant = 'expanded'
}) => {
  const items = extractScenarioMediaItems(output);
  if (items.length === 0) return null;

  const summary = describeScenarioMediaSummary(items);

  if (variant === 'collapsed') {
    const visible = items.slice(0, 4);
    const extraCount = items.length - visible.length;

    return (
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[14px] font-semibold text-pink-700">
          {items.some((i) => i.type === 'video' || i.type === 'animation') ? (
            <Film size={15} className="text-sky-700 shrink-0" />
          ) : (
            <ImageIcon size={15} className="text-pink-600 shrink-0" />
          )}
          <span>{summary}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {visible.map((item, idx) => {
            const isVid = item.type === 'video' || item.type === 'animation';
            const isDoc = item.type === 'document';
            const isAud = item.type === 'audio' || item.type === 'voice';

            return (
              <div
                key={`${item.url}-${idx}`}
                className="relative w-16 h-14 rounded-xl overflow-hidden border border-pink-300 bg-white/85 shrink-0 flex items-center justify-center shadow-2xs"
              >
                {isVid ? (
                  <>
                    <video
                      src={toBrowserMediaProxyUrl(item.url)}
                      muted
                      playsInline
                      preload="metadata"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-1 right-1 w-5 h-5 rounded-md bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shadow-2xs">
                      <Play size={11} fill="white" />
                    </span>
                  </>
                ) : isDoc ? (
                  <div className="flex flex-col items-center justify-center text-pink-700 px-1">
                    <FileText size={18} />
                  </div>
                ) : isAud ? (
                  <div className="flex flex-col items-center justify-center text-sky-700 px-1">
                    {item.type === 'voice' ? <Mic size={18} /> : <Music size={18} />}
                  </div>
                ) : (
                  <CachedMediaImage
                    src={item.url}
                    alt={`Медиа ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
            );
          })}

          {extraCount > 0 && (
            <span className="px-2.5 py-1 rounded-xl bg-white/85 border border-pink-300 text-[14px] font-bold text-pink-700">
              +{extraCount} еще
            </span>
          )}
        </div>
      </div>
    );
  }

  const visualItems = items.filter(
    (i) => i.type === 'photo' || i.type === 'video' || i.type === 'animation'
  );
  const fileItems = items.filter(
    (i) => i.type === 'document' || i.type === 'audio' || i.type === 'voice'
  );

  return (
    <div className="bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 via-pink-50/85 to-sky-50/85 p-3.5 rounded-2xl border border-pink-200 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[14px] font-bold text-pink-700">
          Медиа-вложения: {summary}
        </span>
      </div>

      {visualItems.length === 1 && (() => {
        const single = visualItems[0];
        if (single.type === 'video' || single.type === 'animation') {
          return (
            <div className="rounded-2xl overflow-hidden border border-pink-200 bg-sky-50/75 space-y-1.5 p-2">
              <video
                src={toBrowserMediaProxyUrl(single.url)}
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-[340px] rounded-xl object-contain bg-white/75"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[14px]">
                <span className="font-semibold text-slate-700">
                  {single.fileName || 'Видеофайл'}
                  {single.duration ? ` · ${Math.round(single.duration)} сек.` : ''}
                </span>
                <a
                  href={toBrowserMediaProxyUrl(single.url, { silent: false })}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-pink-700 hover:underline"
                >
                  <span>Открыть файл</span>
                  <ExternalLink size={14} />
                </a>
              </div>
            </div>
          );
        }

        return (
          <a
            href={toBrowserMediaProxyUrl(single.url, { silent: false })}
            target="_blank"
            rel="noreferrer"
            className="block rounded-2xl overflow-hidden border border-pink-200 max-h-[360px] flex items-center justify-center bg-sky-50/60"
          >
            <CachedMediaImage
              src={single.url}
              alt="Медиа результата"
              className="w-full h-auto object-contain max-h-[340px]"
            />
          </a>
        );
      })()}

      {visualItems.length > 1 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
          {visualItems.map((item, idx) => {
            const isVid = item.type === 'video' || item.type === 'animation';
            return (
              <div
                key={`${item.url}-${idx}`}
                className="rounded-xl overflow-hidden border border-pink-200 bg-white/85 flex flex-col justify-between"
              >
                {isVid ? (
                  <video
                    src={toBrowserMediaProxyUrl(item.url)}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full aspect-video object-contain bg-sky-50/75"
                  />
                ) : (
                  <a
                    href={toBrowserMediaProxyUrl(item.url, { silent: false })}
                    target="_blank"
                    rel="noreferrer"
                    className="block w-full aspect-video overflow-hidden bg-sky-50/70"
                  >
                    <CachedMediaImage
                      src={item.url}
                      alt={`Вложение ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </a>
                )}

                <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 border-t border-pink-200/70 text-[14px]">
                  <span className="font-semibold text-slate-800 truncate">
                    #{idx + 1} · {isVid ? 'Видео' : 'Фото'}
                  </span>
                  <a
                    href={toBrowserMediaProxyUrl(item.url, { silent: false })}
                    target="_blank"
                    rel="noreferrer"
                    className="text-pink-700 font-bold hover:underline shrink-0"
                  >
                    Открыть
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {fileItems.length > 0 && (
        <div className="space-y-2">
          {fileItems.map((item, idx) =>
            item.type === 'document' ? (
              <RichDocumentPreview
                key={`${item.url}-doc-${idx}`}
                url={item.url}
                caption={item.fileName}
              />
            ) : (
              <div
                key={`${item.url}-aud-${idx}`}
                className="p-3 rounded-xl border border-pink-200 bg-white/85 space-y-1.5"
              >
                <div className="text-[14px] font-bold text-slate-900">
                  {item.fileName || (item.type === 'voice' ? 'Голосовое сообщение' : 'Аудиозапись')}
                </div>
                <audio src={toBrowserMediaProxyUrl(item.url)} controls className="w-full" />
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
};
