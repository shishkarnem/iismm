import React, { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, FileText, Loader2, Send } from 'lucide-react';
import { TelegraphPublicAccount } from '../../channels/telegraph/types';

export interface TelegraphPostEditorTabProps {
  userId: string;
  initialTitle?: string;
  initialText?: string;
  initialCoverUrl?: string;
}

export const TelegraphPostEditorTab: React.FC<TelegraphPostEditorTabProps> = ({
  userId,
  initialTitle = '',
  initialText = '',
  initialCoverUrl = ''
}) => {
  const [accounts, setAccounts] = useState<TelegraphPublicAccount[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState(initialTitle.slice(0, 256));
  const [bodyText, setBodyText] = useState(initialText);
  const [coverUrl, setCoverUrl] = useState(initialCoverUrl);
  const [videoUrl, setVideoUrl] = useState('');
  const [authorName, setAuthorName] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [publishedLinks, setPublishedLinks] = useState<Array<{ name: string; url: string; truncated?: boolean }>>([]);

  useEffect(() => {
    if (!userId) return;
    setLoading(true);
    fetch(`/api/telegraph/accounts?userId=${encodeURIComponent(userId)}`, {
      cache: 'no-store',
      headers: { 'x-user-id': userId }
    })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.accounts)) {
          setAccounts(d.accounts);
          setSelectedIds(
            d.accounts
              .filter((a: TelegraphPublicAccount) => a.isSelected && a.status === 'active')
              .map((a: TelegraphPublicAccount) => a.id)
          );
        }
      })
      .catch(() => null)
      .finally(() => setLoading(false));
  }, [userId]);

  const toggleAccount = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handlePublish = async () => {
    setErrorMsg('');
    setResultMsg('');
    setPublishedLinks([]);
    if (!selectedIds.length) {
      setErrorMsg('Выберите хотя бы один аккаунт Telegraph.');
      return;
    }
    if (!title.trim() && !bodyText.trim()) {
      setErrorMsg('Введите заголовок или текст статьи.');
      return;
    }
    setPublishing(true);
    try {
      const res = await fetch('/api/telegraph/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          accountIds: selectedIds,
          title: title.trim(),
          bodyText: bodyText.trim(),
          coverUrl: coverUrl.trim(),
          videoUrl: videoUrl.trim(),
          authorName: authorName.trim() || undefined,
          sourceType: 'editor'
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        const firstErr = Array.isArray(data?.results) ? data.results.find((r: any) => !r.ok)?.error : '';
        throw new Error(firstErr || data?.error || 'Не удалось опубликовать статью в Telegraph.');
      }
      const okItems = (data.results || []).filter((r: any) => r.ok && r.url);
      setPublishedLinks(
        okItems.map((r: any) => ({
          name: r.accountName,
          url: r.url,
          truncated: Boolean(r.truncated)
        }))
      );
      setResultMsg(`Статья опубликована на telegra.ph (${okItems.length} акк.)!`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка публикации в Telegraph.');
    } finally {
      setPublishing(false);
    }
  };

  const plainPreview = bodyText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
      <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/88 via-pink-100/88 via-orange-100/88 to-sky-100/88 backdrop-blur-xl p-4 sm:p-5 space-y-4 min-w-0">
        <div className="flex items-center gap-2.5 border-b border-pink-300/70 pb-2.5">
          <FileText className="w-5 h-5 text-pink-600 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 to-sky-600 bg-clip-text text-transparent">
              Редактор статьи для Telegraph (telegra.ph)
            </h3>
            <p className="text-[14px] text-slate-700 font-medium break-words">
              Мгновенная публикация лонгридов с поддержкой Instant View, фото, списков, цитат и автоконтролем лимита 64 КБ
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[14px] font-extrabold text-slate-900">Аккаунты Telegraph:</div>
          {loading ? (
            <div className="text-[14px] font-bold text-slate-800 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
              <span>Загружаем аккаунты...</span>
            </div>
          ) : accounts.length === 0 ? (
            <div className="p-3 rounded-2xl bg-white/85 border border-pink-300 text-[14px] font-semibold text-slate-800">
              Сначала создайте аккаунт Telegraph во вкладке «Каналы» — это занимает 1 клик.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {accounts.map((acc) => {
                const active = selectedIds.includes(acc.id);
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => toggleAccount(acc.id)}
                    className={`p-3 rounded-2xl border text-left text-[14px] font-bold cursor-pointer transition-all min-w-0 ${
                      active
                        ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white border-pink-400'
                        : 'bg-white/85 text-slate-900 border-pink-300'
                    }`}
                  >
                    <div className="break-words">{acc.shortName}</div>
                    <div className={`text-[14px] font-medium ${active ? 'text-white/95' : 'text-slate-600'}`}>
                      {acc.authorName || 'Без автора'} · {acc.pageCount} публ.
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
          <div className="space-y-3 min-w-0">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-[14px] font-bold text-slate-900">Заголовок статьи</label>
                <span className="text-[14px] font-bold text-slate-700">{title.length}/256</span>
              </div>
              <input
                type="text"
                maxLength={256}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Заголовок статьи на telegra.ph"
                className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>

            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Текст статьи (Markdown, HTML или Telegram-пост)
              </label>
              <textarea
                rows={8}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="Вставьте лонгрид — все картинки, заголовки, цитаты и списки оформятся автоматически..."
                className="w-full p-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Обложка (URL)</label>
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

            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Имя автора (необязательно)
              </label>
              <input
                type="text"
                maxLength={128}
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="По умолчанию из выбранного аккаунта"
                className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-white/85 border border-pink-300 p-4 space-y-3 min-w-0">
            <div className="text-[14px] font-extrabold text-pink-700">Предпросмотр статьи Telegraph</div>
            {/^https?:\/\//i.test(coverUrl.trim()) && (
              <img
                src={coverUrl.trim()}
                alt="Обложка статьи"
                className="w-full max-h-56 object-cover rounded-xl border border-pink-200"
              />
            )}
            <h4 className="text-[18px] font-extrabold text-slate-900 leading-snug break-words">
              {title.trim() || 'Заголовок статьи'}
            </h4>
            <div className="text-[14px] font-semibold text-slate-600">
              {authorName.trim() || accounts.find((a) => selectedIds.includes(a.id))?.authorName || 'Автор из настроек аккаунта'}
            </div>
            <p className="text-[14px] text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
              {plainPreview.slice(0, 500) || 'Начните вводить текст — здесь отобразится превью вашей статьи на telegra.ph.'}
              {plainPreview.length > 500 ? '…' : ''}
            </p>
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
              <div key={idx} className="pl-7 space-y-0.5">
                <a
                  href={lnk.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-pink-700 underline flex items-center gap-1 break-all"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>{lnk.url} ({lnk.name})</span>
                </a>
                {lnk.truncated && (
                  <div className="text-[14px] text-orange-700">
                    Материал был автоматически сокращён под лимит Telegraph (64 КБ).
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={handlePublish}
          disabled={publishing || accounts.length === 0}
          className="w-full sm:w-auto h-11 px-6 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
        >
          {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>Опубликовать в Telegraph</span>
        </button>
      </div>
    </div>
  );
};
