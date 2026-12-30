import React, { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, Newspaper, Send } from 'lucide-react';
import { DzenPublicChannel } from '../../channels/dzen/types';

export interface DzenPostEditorTabProps {
  userId: string;
  initialTitle?: string;
  initialText?: string;
  initialCoverUrl?: string;
}

const CATEGORIES = [
  'Новости', 'Технологии', 'Бизнес', 'Маркетинг', 'Психология',
  'Образование', 'Юмор', 'Здоровье', 'Еда', 'Путешествия'
];

export const DzenPostEditorTab: React.FC<DzenPostEditorTabProps> = ({
  userId,
  initialTitle = '',
  initialText = '',
  initialCoverUrl = ''
}) => {
  const [channels, setChannels] = useState<DzenPublicChannel[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState(initialTitle.slice(0, 140));
  const [bodyText, setBodyText] = useState(initialText);
  const [coverUrl, setCoverUrl] = useState(initialCoverUrl);
  const [videoUrl, setVideoUrl] = useState('');
  const [category, setCategory] = useState('Новости');
  const [adult, setAdult] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [publishedLinks, setPublishedLinks] = useState<Array<{ name: string; articleUrl: string; feedUrl: string }>>([]);

  useEffect(() => {
    if (!userId) return;
    setLoading(true);
    fetch(`/api/dzen/channels?userId=${encodeURIComponent(userId)}`, {
      cache: 'no-store',
      headers: { 'x-user-id': userId }
    })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.channels)) {
          setChannels(d.channels);
          setSelectedIds(d.channels.filter((c: DzenPublicChannel) => c.isSelected).map((c: DzenPublicChannel) => c.id));
        }
      })
      .catch(() => null)
      .finally(() => setLoading(false));
  }, [userId]);

  const toggleChannel = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handlePublish = async () => {
    setErrorMsg('');
    setResultMsg('');
    setPublishedLinks([]);
    if (selectedIds.length === 0) {
      setErrorMsg('Выберите хотя бы один канал Дзена.');
      return;
    }
    if (!title.trim() && !bodyText.trim()) {
      setErrorMsg('Введите заголовок или текст статьи.');
      return;
    }
    setPublishing(true);
    try {
      const res = await fetch('/api/dzen/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          channelIds: selectedIds,
          title: title.trim(),
          bodyText: bodyText.trim(),
          coverUrl: coverUrl.trim(),
          videoUrl: videoUrl.trim(),
          category,
          adult,
          sourceType: 'editor'
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось добавить статью в RSS-ленту.');
      }
      const okItems = (data.results || []).filter((r: any) => r.ok);
      setPublishedLinks(
        okItems.map((r: any) => ({
          name: r.channelName,
          articleUrl: r.articleUrl,
          feedUrl: r.feedUrl
        }))
      );
      setResultMsg(`Материал добавлен в RSS-ленту (${okItems.length} канал.). Дзен заберёт его автоматически при очередном обходе.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка публикации.');
    } finally {
      setPublishing(false);
    }
  };

  const plainPreview = bodyText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
      <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/88 via-pink-100/88 via-orange-100/88 to-sky-100/88 backdrop-blur-xl p-4 sm:p-5 space-y-4 min-w-0">
        <div className="flex items-center gap-2.5 border-b border-pink-300/70 pb-2.5">
          <Newspaper className="w-5 h-5 text-pink-600 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 to-sky-600 bg-clip-text text-transparent">
              Редактор статьи для Дзена (RSS 2.0 + предпросмотр)
            </h3>
            <p className="text-[14px] text-slate-700 font-medium break-words">
              Публикуйте статью сразу в один или несколько личных каналов Дзена — с обложкой и чистой вёрсткой
            </p>
          </div>
        </div>

        {/* Channel picker */}
        <div className="space-y-2">
          <div className="text-[14px] font-extrabold text-slate-900">Каналы Дзена для публикации:</div>
          {loading ? (
            <div className="text-[14px] font-bold text-slate-800 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
              <span>Загружаем каналы...</span>
            </div>
          ) : channels.length === 0 ? (
            <div className="p-3 rounded-2xl bg-white/85 border border-pink-300 text-[14px] font-semibold text-slate-800">
              Сначала добавьте канал Дзена во вкладке «Каналы» — это займёт пару секунд.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {channels.map((ch) => {
                const active = selectedIds.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => toggleChannel(ch.id)}
                    className={`p-3 rounded-2xl border text-left text-[14px] font-bold cursor-pointer transition-all min-w-0 ${
                      active
                        ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white border-pink-400'
                        : 'bg-white/85 text-slate-900 border-pink-300'
                    }`}
                  >
                    <div className="break-words">{ch.name}</div>
                    <div className={`text-[14px] font-medium ${active ? 'text-white/95' : 'text-slate-600'}`}>
                      {ch.mode === 'zen_sync_bot' ? '@zen_sync_bot' : 'RSS 2.0'} · {ch.category}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
          {/* Form */}
          <div className="space-y-3 min-w-0">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-[14px] font-bold text-slate-900">Заголовок статьи</label>
                <span className={`text-[14px] font-bold ${title.length > 140 ? 'text-rose-700' : 'text-slate-700'}`}>
                  {title.length}/140
                </span>
              </div>
              <input
                type="text"
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Понятный заголовок для ленты Дзена"
                className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>

            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">Текст статьи (поддерживаются абзацы и HTML/Markdown)</label>
              <textarea
                rows={8}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="Напишите или вставьте готовый текст статьи..."
                className="w-full p-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Обложка (URL, от 700 px)</label>
                <input
                  type="url"
                  value={coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Видео MP4 (необязательно)</label>
                <input
                  type="url"
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://.../video.mp4"
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-semibold text-slate-900"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={adult}
                  onChange={(e) => setAdult(e.target.checked)}
                  className="w-4 h-4 accent-pink-600"
                />
                <span>18+ (adult)</span>
              </label>
            </div>
          </div>

          {/* Live Dzen article card preview */}
          <div className="rounded-2xl bg-white/85 border border-pink-300 p-4 space-y-3 min-w-0">
            <div className="text-[14px] font-extrabold text-pink-700">Предпросмотр карточки в Дзене</div>
            {/^https?:\/\//i.test(coverUrl.trim()) && (
              <img
                src={coverUrl.trim()}
                alt="Обложка статьи"
                className="w-full max-h-56 object-cover rounded-xl border border-pink-200"
              />
            )}
            <h4 className="text-[17px] font-extrabold text-slate-900 leading-snug break-words">
              {title.trim() || 'Заголовок статьи появится здесь'}
            </h4>
            <p className="text-[14px] text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
              {plainPreview.slice(0, 420) || 'Начните вводить текст — здесь отобразится, как статья будет выглядеть в RSS-ленте Дзена.'}
              {plainPreview.length > 420 ? '…' : ''}
            </p>
            <div className="text-[14px] font-semibold text-slate-600 border-t border-pink-200 pt-2">
              Рубрика: {category} · Рейтинг: {adult ? '18+' : 'Для всех'}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-2xl bg-white/90 border border-rose-300 text-rose-700 text-[14px] font-bold break-words">
            {errorMsg}
          </div>
        )}
        {resultMsg && (
          <div className="p-3 rounded-2xl bg-white/90 border border-pink-300 text-slate-900 text-[14px] font-bold space-y-1.5">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-5 h-5 text-pink-600 shrink-0 mt-0.5" />
              <span className="break-words">{resultMsg}</span>
            </div>
            {publishedLinks.map((lnk, idx) => (
              <div key={idx} className="flex flex-wrap gap-3 pl-7">
                <a href={lnk.articleUrl} target="_blank" rel="noreferrer" className="text-pink-700 underline flex items-center gap-1">
                  <ExternalLink className="w-4 h-4" />
                  <span>Статья ({lnk.name})</span>
                </a>
                <a href={lnk.feedUrl} target="_blank" rel="noreferrer" className="text-sky-700 underline">
                  RSS-лента
                </a>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={handlePublish}
          disabled={publishing || channels.length === 0}
          className="w-full sm:w-auto h-11 px-6 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
        >
          {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>Добавить в RSS-ленту Дзена</span>
        </button>
      </div>
    </div>
  );
};
