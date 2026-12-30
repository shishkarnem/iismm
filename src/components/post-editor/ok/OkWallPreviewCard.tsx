import React, { useEffect, useState } from 'react';
import { AlertTriangle, BarChart3, Film, Link2, Loader2 } from 'lucide-react';

export interface OkWallPreviewCardProps {
  userId: string;
  targetName?: string;
  title: string;
  text: string;
  linkUrl?: string;
  mediaUrls: string[];
  pollQuestion?: string;
  pollOptions?: string[];
}

interface SanitizedPreviewState {
  text: string;
  warnings: string[];
  mediaCount: number;
  videoCount: number;
}

export const OkWallPreviewCard: React.FC<OkWallPreviewCardProps> = ({
  userId,
  targetName,
  title,
  text,
  linkUrl,
  mediaUrls,
  pollQuestion,
  pollOptions = []
}) => {
  const [checking, setChecking] = useState(false);
  const [preview, setPreview] = useState<SanitizedPreviewState | null>(null);

  useEffect(() => {
    const rawCombined = [title.trim(), text.trim()].filter(Boolean).join('\n\n');
    if (!userId || (!rawCombined && mediaUrls.length === 0)) {
      setPreview(null);
      return;
    }

    const timer = window.setTimeout(async () => {
      setChecking(true);
      try {
        const res = await fetch('/api/ok/preview-sanitize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
          body: JSON.stringify({
            userId,
            title: title.trim(),
            text: text.trim(),
            mediaUrls,
            linkUrl: (linkUrl || '').trim()
          })
        });
        const data = await res.json();
        const prev = data?.preview || data;
        if (res.ok && data?.ok && prev) {
          setPreview({
            text: String(prev.text || rawCombined),
            warnings: Array.isArray(prev.warnings) ? prev.warnings : [],
            mediaCount: Array.isArray(prev.photoUrls) ? prev.photoUrls.length : 0,
            videoCount: Array.isArray(prev.videoUrls) ? prev.videoUrls.length : 0
          });
        }
      } catch {
        setPreview(null);
      } finally {
        setChecking(false);
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [userId, title, text, linkUrl, mediaUrls]);

  const renderedText = preview?.text ?? text.trim();
  const warnings = preview?.warnings || [];
  const cleanPollOpts = pollOptions.map((o) => o.trim()).filter(Boolean);

  return (
    <div className="space-y-2.5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[14px] font-extrabold text-slate-900">
          Предпросмотр стены OK.ru
        </span>
        {checking && (
          <span className="inline-flex items-center gap-1 text-[14px] text-slate-700 font-semibold">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-pink-600" />
            <span>Проверка текста...</span>
          </span>
        )}
      </div>

      <div className="p-4 rounded-2xl bg-white/85 border border-orange-300 space-y-3 min-w-0">
        {/* Author header */}
        <div className="flex items-center gap-2.5 pb-2 border-b border-pink-200/80 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-extrabold text-[14px] flex items-center justify-center shrink-0">
            OK
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-extrabold text-slate-900 break-words">
              {targetName || 'Ваша группа или стена OK.ru'}
            </div>
            <div className="text-[14px] text-slate-600">Сейчас · лента Одноклассников</div>
          </div>
        </div>

        {/* Title */}
        {title.trim() && (
          <div className="text-[16px] font-extrabold text-slate-900 break-words">
            {title.trim()}
          </div>
        )}

        {/* Sanitized text */}
        <div className="text-[14px] text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
          {renderedText || 'Здесь появится очищенный текст вашей публикации в Одноклассниках...'}
        </div>

        {/* Link preview */}
        {linkUrl?.trim() && (
          <div className="p-2.5 rounded-xl bg-sky-50/85 border border-sky-300 flex items-center gap-2 text-[14px] text-sky-800 font-bold break-all">
            <Link2 className="w-4 h-4 shrink-0 text-sky-600" />
            <span>{linkUrl.trim()}</span>
          </div>
        )}

        {/* Media preview */}
        {mediaUrls.length > 0 && (
          <div className="grid grid-cols-2 gap-2 pt-0.5">
            {mediaUrls.slice(0, 4).map((url, idx) => {
              const isVideo = /\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(url);
              return (
                <div
                  key={`${url}_okprev_${idx}`}
                  className="rounded-xl overflow-hidden border border-pink-200 bg-sky-50 aspect-video flex items-center justify-center relative"
                >
                  {isVideo ? (
                    <div className="flex flex-col items-center gap-1 text-slate-800 text-[14px] font-bold">
                      <Film className="w-6 h-6 text-pink-600" />
                      <span>Видео #{idx + 1}</span>
                    </div>
                  ) : (
                    <img
                      src={url}
                      alt={`Медиа ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                  {idx === 3 && mediaUrls.length > 4 && (
                    <div className="absolute inset-0 bg-white/75 flex items-center justify-center text-[16px] font-extrabold text-slate-900">
                      +{mediaUrls.length - 4}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Poll preview */}
        {pollQuestion?.trim() && cleanPollOpts.length >= 2 && (
          <div className="p-3 rounded-xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-300 space-y-1.5 text-[14px]">
            <div className="font-extrabold text-slate-900 flex items-center gap-1.5 break-words">
              <BarChart3 className="w-4 h-4 text-pink-600 shrink-0" />
              <span>Опрос: {pollQuestion.trim()}</span>
            </div>
            <ul className="space-y-1 pl-1">
              {cleanPollOpts.map((opt, idx) => (
                <li key={idx} className="px-2.5 py-1 rounded-lg bg-white/90 border border-pink-200 text-slate-800 break-words">
                  {idx + 1}. {opt}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Text length indicator */}
        <div className="pt-1 border-t border-pink-200/70 flex flex-wrap items-center justify-between gap-2 text-[14px] text-slate-700 font-semibold">
          <span>Символов: {renderedText.length} / 4000</span>
          <span>Медиа: {mediaUrls.length} / 10</span>
        </div>
      </div>

      {/* Warnings from sanitizer */}
      {warnings.length > 0 && (
        <div className="p-3 rounded-2xl bg-orange-50/90 border border-orange-300 space-y-1 text-[14px] text-slate-900">
          <div className="font-extrabold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0" />
            <span>Подсказки по адаптации под OK.ru:</span>
          </div>
          <ul className="list-disc pl-5 space-y-0.5">
            {warnings.map((w, i) => (
              <li key={i} className="break-words">{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
