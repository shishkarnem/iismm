import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckSquare,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2
} from 'lucide-react';
import { OkTargetPublic } from '../../channels/ok/types';
import { OkWallPreviewCard } from './OkWallPreviewCard';
import { OkUnifiedPublishBar, OkEditorStepId } from './OkUnifiedPublishBar';

export interface OkPostEditorTabProps {
  userId: string;
  initialText?: string;
  initialMediaUrls?: string[];
}

export const OkPostEditorTab: React.FC<OkPostEditorTabProps> = ({
  userId,
  initialText = '',
  initialMediaUrls = []
}) => {
  const [loading, setLoading] = useState(true);
  const [targets, setTargets] = useState<OkTargetPublic[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeStep, setActiveStep] = useState<OkEditorStepId>('text');
  const [title, setTitle] = useState('');
  const [text, setText] = useState(initialText);
  const [linkUrl, setLinkUrl] = useState('');
  const [mediaUrls, setMediaUrls] = useState<string[]>(initialMediaUrls.slice(0, 10));
  const [mediaInput, setMediaInput] = useState('');
  const [videoDescription, setVideoDescription] = useState('');
  const [convertToVertical, setConvertToVertical] = useState(false);
  const [resizeMode, setResizeMode] = useState<'fit_blur' | 'fill_crop' | 'fit_bars'>('fit_blur');
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionsText, setPollOptionsText] = useState('');
  // Opt-in Stories/Moments checkbox — ALWAYS OFF by default!
  const [publishToStories, setPublishToStories] = useState(false);
  const [storyMode, setStoryMode] = useState<'single_teaser' | 'carousel_series' | 'media_only'>('single_teaser');
  const [fallbackVertical, setFallbackVertical] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [results, setResults] = useState<any[]>([]);

  const loadTargets = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/ok/status?userId=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) return;
      const list: OkTargetPublic[] = Array.isArray(data.targets) ? data.targets : [];
      setTargets(list);
      setSelectedIds(list.filter((t) => t.isSelected).map((t) => t.id));
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadTargets();
  }, [loadTargets]);

  const toggleTarget = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const addMedia = () => {
    const clean = mediaInput.trim();
    if (!/^https?:\/\//i.test(clean)) return;
    setMediaUrls((prev) => (prev.includes(clean) ? prev : [...prev, clean].slice(0, 10)));
    setMediaInput('');
  };

  const parsedPollOptions = pollOptionsText
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 10);

  const hasVideo = mediaUrls.some((u) => /\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(u));

  const handlePublish = async () => {
    if (selectedIds.length === 0) {
      setSummary('Выберите хотя бы одну цель OK.ru (личку или группу).');
      return;
    }
    if (!text.trim() && !title.trim() && mediaUrls.length === 0) {
      setSummary('Добавьте текст, заголовок или хотя бы одно медиа.');
      return;
    }
    setPublishing(true);
    setSummary(null);
    setResults([]);
    try {
      const pollPayload =
        pollQuestion.trim() && parsedPollOptions.length >= 2
          ? { question: pollQuestion.trim(), options: parsedPollOptions }
          : undefined;

      const res = await fetch('/api/ok/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          targetIds: selectedIds,
          title: title.trim(),
          text: text.trim(),
          linkUrl: linkUrl.trim(),
          mediaUrls,
          videoDescription: videoDescription.trim() || undefined,
          convertToVertical: convertToVertical || undefined,
          resizeMode,
          poll: pollPayload,
          publishToStories: publishToStories === true,
          storyMode,
          fallbackToVerticalVideo: fallbackVertical
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setSummary(data?.error || 'Ошибка публикации в Одноклассники.');
        return;
      }
      setSummary(data.message || 'Готово!');
      setResults(Array.isArray(data.results) ? data.results : []);
    } catch {
      setSummary('Ошибка соединения с сервером.');
    } finally {
      setPublishing(false);
    }
  };

  const firstTargetName = targets.find((t) => selectedIds.includes(t.id))?.name;

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
      <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/86 via-pink-100/86 via-orange-100/86 via-pink-100/86 to-sky-100/86 backdrop-blur-xl p-4 sm:p-5 space-y-4 min-w-0">
        <div>
          <h3 className="text-[18px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent break-words">
            Редактор публикации в Одноклассники
          </h3>
          <p className="text-[14px] text-slate-800 mt-0.5 break-words">
            Личный профиль и группы: альбомы до 10 фото, видео до 250 МБ, опросы, проверка текста и автоанонс в Истории / Моменты (по выбору).
          </p>
        </div>

        {/* Mobile-safe single-screen step bar */}
        <OkUnifiedPublishBar
          activeStep={activeStep}
          onChangeStep={setActiveStep}
          selectedTargetsCount={selectedIds.length}
          mediaCount={mediaUrls.length}
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
          {/* Left column: active form blocks (filtered on mobile, grouped cleanly on desktop) */}
          <div className="space-y-4 min-w-0">
            {/* Step: Targets */}
            <div className={`${activeStep === 'targets' ? 'block' : 'hidden'} lg:block space-y-2`}>
              <div className="text-[14px] font-extrabold text-slate-900">
                Куда опубликовать ({selectedIds.length} выбрано):
              </div>
              {loading ? (
                <div className="text-[14px] text-slate-700 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Загрузка ваших площадок OK.ru...</span>
                </div>
              ) : targets.length === 0 ? (
                <div className="p-3 rounded-2xl bg-white/75 border border-orange-300 text-[14px] text-slate-900 font-semibold break-words">
                  Нет подключенных площадок OK.ru. Привяжите профиль и группы в разделе «Каналы».
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {targets.map((t) => {
                    const checked = selectedIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggleTarget(t.id)}
                        className={`p-2.5 rounded-2xl border text-left flex items-center gap-2.5 cursor-pointer transition-all min-w-0 ${
                          checked
                            ? 'bg-white/95 border-pink-500 shadow-2xs'
                            : 'bg-white/65 hover:bg-white/85 border-pink-200'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="w-5 h-5 text-pink-600 shrink-0" />
                        ) : (
                          <Square className="w-5 h-5 text-slate-500 shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-[14px] font-extrabold text-slate-900 break-words">
                            {t.name}
                          </div>
                          <div className="text-[14px] text-slate-700">
                            {t.targetType === 'group' ? 'Группа' : 'Личка'} ·{' '}
                            {t.isOwn ? 'Вы' : `Команда: ${t.ownerName || ''}`}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Step: Text */}
            <div className={`${activeStep === 'text' ? 'block' : 'hidden'} lg:block space-y-3`}>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Заголовок (необязательно)"
                className="w-full h-11 px-3.5 rounded-2xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 placeholder:text-slate-500"
              />
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={7}
                placeholder="Текст публикации для Одноклассников (поддерживается очистка Telegram-тегов и RSS-разметки)..."
                className="w-full p-3.5 rounded-2xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 placeholder:text-slate-500 leading-relaxed"
              />
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-sky-600 shrink-0" />
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="Ссылка (необязательно)"
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white/90 border border-sky-300 text-[14px] text-slate-900 placeholder:text-slate-500"
                />
              </div>
            </div>

            {/* Step: Media, Video 9:16, Poll & Opt-in Stories */}
            <div className={`${activeStep === 'media' ? 'block' : 'hidden'} lg:block space-y-3`}>
              <div className="space-y-2">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={mediaInput}
                    onChange={(e) => setMediaInput(e.target.value)}
                    placeholder="Ссылка на фото или видео (до 10 файлов)"
                    className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white/90 border border-orange-300 text-[14px] text-slate-900 placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={addMedia}
                    className="h-10 px-3.5 rounded-xl bg-white/90 hover:bg-white border border-orange-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4 text-orange-600" />
                    <span>Добавить</span>
                  </button>
                </div>
                {mediaUrls.length > 0 && (
                  <div className="space-y-1.5">
                    {mediaUrls.map((url, idx) => (
                      <div
                        key={`${url}_${idx}`}
                        className="px-2.5 py-1.5 rounded-xl bg-white/75 border border-pink-200 flex items-center gap-2 text-[14px]"
                      >
                        <ImageIcon className="w-4 h-4 text-pink-600 shrink-0" />
                        <span className="flex-1 min-w-0 truncate text-slate-800">{url}</span>
                        <button
                          type="button"
                          onClick={() => setMediaUrls((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-orange-600 hover:text-orange-800 cursor-pointer shrink-0"
                          aria-label="Удалить медиа"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {hasVideo && (
                <div className="p-3 rounded-2xl bg-white/75 border border-sky-300 space-y-2.5 text-[14px]">
                  <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Film className="w-4 h-4 text-sky-600 shrink-0" />
                    <span>Параметры видео (до 250 МБ)</span>
                  </div>
                  <input
                    type="text"
                    value={videoDescription}
                    onChange={(e) => setVideoDescription(e.target.value)}
                    placeholder="Описание видео для OK.ru (необязательно)"
                    className="w-full h-10 px-3 rounded-xl bg-white/95 border border-sky-300 text-[14px] text-slate-900 placeholder:text-slate-500"
                  />
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={convertToVertical}
                      onChange={(e) => setConvertToVertical(e.target.checked)}
                      className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
                    />
                    <span className="text-slate-800 break-words">
                      Автоматически адаптировать видео под вертикальный формат 9:16
                    </span>
                  </label>
                </div>
              )}

              {/* Optional poll block */}
              <div className="p-3 rounded-2xl bg-white/75 border border-pink-300 space-y-2 text-[14px]">
                <div className="font-extrabold text-slate-900">Опрос (необязательно)</div>
                <input
                  type="text"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  placeholder="Вопрос опроса..."
                  className="w-full h-10 px-3 rounded-xl bg-white/95 border border-pink-300 text-[14px] text-slate-900 placeholder:text-slate-500"
                />
                <textarea
                  value={pollOptionsText}
                  onChange={(e) => setPollOptionsText(e.target.value)}
                  rows={3}
                  placeholder="Варианты ответа — по одному на строку (минимум 2)"
                  className="w-full p-2.5 rounded-xl bg-white/95 border border-pink-300 text-[14px] text-slate-900 placeholder:text-slate-500"
                />
              </div>

              {/* Opt-in Stories / Moments block (ALWAYS OFF by default) */}
              <div className="p-3.5 rounded-2xl bg-white/80 border border-orange-300 space-y-2.5 text-[14px]">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={publishToStories}
                    onChange={(e) => setPublishToStories(e.target.checked)}
                    className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="font-extrabold text-slate-900 flex items-center gap-1.5 flex-wrap">
                      <Sparkles className="w-4 h-4 text-orange-500 shrink-0" />
                      <span>Анонсировать в Истории / Моменты (9:16)</span>
                    </div>
                    <div className="text-slate-700 break-words">
                      По умолчанию выключено. Отметьте, если хотите дополнительно выпустить вертикальный тизер со ссылкой на пост.
                    </div>
                  </div>
                </label>

                {publishToStories && (
                  <div className="space-y-2 pt-1">
                    <select
                      value={storyMode}
                      onChange={(e) => setStoryMode(e.target.value as any)}
                      className="w-full h-10 px-3 rounded-xl bg-white/95 border border-pink-300 text-[14px] text-slate-900"
                    >
                      <option value="single_teaser">1 тизер-анонс со ссылкой на пост</option>
                      <option value="carousel_series">Серия слайдов из карусели</option>
                      <option value="media_only">Только если есть фото или видео</option>
                    </select>
                    <select
                      value={resizeMode}
                      onChange={(e) => setResizeMode(e.target.value as any)}
                      className="w-full h-10 px-3 rounded-xl bg-white/95 border border-sky-300 text-[14px] text-slate-900"
                    >
                      <option value="fit_blur">По центру + размытый фон</option>
                      <option value="fill_crop">Заполнить 9:16 с обрезкой краёв</option>
                      <option value="fit_bars">Целиком на светлом фоне</option>
                    </select>
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fallbackVertical}
                        onChange={(e) => setFallbackVertical(e.target.checked)}
                        className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
                      />
                      <span className="text-slate-800 break-words">
                        Если API «Моментов» ограничен — выпустить тизер со ссылкой в ленту
                      </span>
                    </label>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right column: Live server-sanitized preview */}
          <div className={`${activeStep === 'preview' ? 'block' : 'hidden'} lg:block min-w-0`}>
            <OkWallPreviewCard
              userId={userId}
              targetName={firstTargetName}
              title={title}
              text={text}
              linkUrl={linkUrl}
              mediaUrls={mediaUrls}
              pollQuestion={pollQuestion}
              pollOptions={parsedPollOptions}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={publishing || selectedIds.length === 0}
            onClick={() => void handlePublish()}
            className="w-full sm:w-auto min-h-[46px] px-5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 disabled:opacity-50 text-white text-[15px] font-extrabold flex items-center justify-center gap-2 cursor-pointer shadow-sm"
          >
            {publishing ? <Loader2 className="w-5 h-5 animate-spin shrink-0" /> : <Send className="w-5 h-5 shrink-0" />}
            <span>Опубликовать в Одноклассники ({selectedIds.length})</span>
          </button>
        </div>

        {summary && (
          <div className="p-3 rounded-2xl bg-white/85 border border-pink-300 space-y-2 text-[14px]">
            <div className="font-extrabold text-slate-900 break-words">{summary}</div>
            {results.length > 0 && (
              <div className="space-y-1.5">
                {results.map((r, i) => (
                  <div
                    key={`${r.targetId || i}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-sky-50/75 border border-pink-200"
                  >
                    <span className="font-bold text-slate-900 break-words">
                      {r.targetName || r.targetId}:{' '}
                      {r.deferred
                        ? `в очереди по лимиту (${r.reason || ''})`
                        : r.ok
                        ? 'опубликовано'
                        : r.error || 'ошибка'}
                    </span>
                    {r.postUrl && (
                      <a
                        href={r.postUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-700 font-bold hover:underline"
                      >
                        <span>Открыть</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
