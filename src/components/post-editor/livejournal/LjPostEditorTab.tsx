import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, PenSquare, Send } from 'lucide-react';
import { LJ_SECURITY_LABELS, LjPublicAccount, LjSecurityMode } from '../../channels/livejournal/types';

export interface LjPostEditorTabProps {
  userId: string;
  initialTitle?: string;
  initialText?: string;
  initialCoverUrl?: string;
}

export const LjPostEditorTab: React.FC<LjPostEditorTabProps> = ({
  userId,
  initialTitle = '',
  initialText = '',
  initialCoverUrl = ''
}) => {
  const [accounts, setAccounts] = useState<LjPublicAccount[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState(initialTitle.slice(0, 250));
  const [bodyText, setBodyText] = useState(initialText);
  const [coverUrl, setCoverUrl] = useState(initialCoverUrl);
  const [videoUrl, setVideoUrl] = useState('');
  const [usejournal, setUsejournal] = useState('');
  const [security, setSecurity] = useState<LjSecurityMode>('public');
  const [tags, setTags] = useState('');
  const [ljCutText, setLjCutText] = useState('');
  const [noComments, setNoComments] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [publishedLinks, setPublishedLinks] = useState<Array<{ name: string; journal: string; url: string }>>([]);

  useEffect(() => {
    if (!userId) return;
    setLoading(true);
    fetch(`/api/livejournal/accounts?userId=${encodeURIComponent(userId)}`, {
      cache: 'no-store',
      headers: { 'x-user-id': userId }
    })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.accounts)) {
          setAccounts(d.accounts);
          setSelectedIds(
            d.accounts
              .filter((a: LjPublicAccount) => a.isSelected && a.status === 'active')
              .map((a: LjPublicAccount) => a.id)
          );
        }
      })
      .catch(() => null)
      .finally(() => setLoading(false));
  }, [userId]);

  const toggleAccount = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const communityOptions = useMemo(() => {
    const active = selectedIds.length
      ? accounts.filter((a) => selectedIds.includes(a.id))
      : accounts;
    const set = new Set<string>();
    for (const a of active) {
      set.add(a.username);
      for (const j of a.usejournals || []) set.add(j);
    }
    return Array.from(set);
  }, [accounts, selectedIds]);

  const handlePublish = async () => {
    setErrorMsg('');
    setResultMsg('');
    setPublishedLinks([]);
    if (!selectedIds.length) {
      setErrorMsg('Выберите хотя бы один аккаунт LiveJournal.');
      return;
    }
    if (!subject.trim() && !bodyText.trim()) {
      setErrorMsg('Введите заголовок или текст записи.');
      return;
    }
    setPublishing(true);
    try {
      const res = await fetch('/api/livejournal/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          accountIds: selectedIds,
          usejournal: usejournal || undefined,
          subject: subject.trim(),
          bodyText: bodyText.trim(),
          coverUrl: coverUrl.trim(),
          videoUrl: videoUrl.trim(),
          security,
          tags: tags.trim(),
          ljCutText: ljCutText.trim(),
          noComments,
          sourceType: 'editor'
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        const firstErr = Array.isArray(data?.results) ? data.results.find((r: any) => !r.ok)?.error : '';
        throw new Error(firstErr || data?.error || 'Не удалось опубликовать запись в LiveJournal.');
      }
      const okItems = (data.results || []).filter((r: any) => r.ok && r.url);
      setPublishedLinks(
        okItems.map((r: any) => ({
          name: r.accountName,
          journal: r.journal || r.accountName,
          url: r.url
        }))
      );
      setResultMsg(`Запись опубликована в LiveJournal (${okItems.length} акк.)!`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка публикации в LiveJournal.');
    } finally {
      setPublishing(false);
    }
  };

  const plainPreview = bodyText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
      <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/88 via-pink-100/88 via-orange-100/88 to-sky-100/88 backdrop-blur-xl p-4 sm:p-5 space-y-4 min-w-0">
        <div className="flex items-center gap-2.5 border-b border-pink-300/70 pb-2.5">
          <PenSquare className="w-5 h-5 text-pink-600 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 to-sky-600 bg-clip-text text-transparent">
              Редактор записи для LiveJournal (ЖЖ)
            </h3>
            <p className="text-[14px] text-slate-700 font-medium break-words">
              Публикация в личные блоги и сообщества с тегами, настройками доступа, &lt;lj-cut&gt; и автоконвертацией разметки
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[14px] font-extrabold text-slate-900">Аккаунты LiveJournal:</div>
          {loading ? (
            <div className="text-[14px] font-bold text-slate-800 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
              <span>Загружаем аккаунты...</span>
            </div>
          ) : accounts.length === 0 ? (
            <div className="p-3 rounded-2xl bg-white/85 border border-pink-300 text-[14px] font-semibold text-slate-800">
              Сначала подключите журнал во вкладке «Каналы» → «LiveJournal (ЖЖ)».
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
                    <div className="break-words">{acc.username}</div>
                    <div className={`text-[14px] font-medium ${active ? 'text-white/95' : 'text-slate-600'}`}>
                      Сообществ: {acc.usejournals.length} · {acc.postsCount} публ.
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
                <label className="text-[14px] font-bold text-slate-900">Заголовок записи</label>
                <span className="text-[14px] font-bold text-slate-700">{subject.length}/250</span>
              </div>
              <input
                type="text"
                maxLength={250}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Заголовок записи в LiveJournal"
                className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>

            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Текст записи (Markdown, HTML или Telegram-пост)
              </label>
              <textarea
                rows={8}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="Вставьте текст — заголовки, таблицы, цитаты, списки и картинки оформятся автоматически..."
                className="w-full p-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Куда публиковать</label>
                <select
                  value={usejournal}
                  onChange={(e) => setUsejournal(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 font-semibold"
                >
                  <option value="">По умолчанию из аккаунта</option>
                  {communityOptions.map((j) => (
                    <option key={j} value={j}>{j}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Доступ</label>
                <select
                  value={security}
                  onChange={(e) => setSecurity(e.target.value as LjSecurityMode)}
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 font-semibold"
                >
                  <option value="public">Открыто всем</option>
                  <option value="friends">Только друзьям</option>
                  <option value="private">Личная запись</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Теги через запятую</label>
                <input
                  type="text"
                  maxLength={250}
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="маркетинг, ии, разбор"
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Текст &lt;lj-cut&gt;</label>
                <input
                  type="text"
                  maxLength={80}
                  value={ljCutText}
                  onChange={(e) => setLjCutText(e.target.value)}
                  placeholder="Читать далее..."
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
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

            <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
              <input
                type="checkbox"
                checked={noComments}
                onChange={(e) => setNoComments(e.target.checked)}
                className="w-4 h-4 accent-pink-600"
              />
              <span>Отключить комментарии к записи</span>
            </label>
          </div>

          <div className="rounded-2xl bg-white/85 border border-pink-300 p-4 space-y-3 min-w-0">
            <div className="text-[14px] font-extrabold text-pink-700">Предпросмотр записи в ЖЖ</div>
            {/^https?:\/\//i.test(coverUrl.trim()) && (
              <img
                src={coverUrl.trim()}
                alt="Обложка записи"
                className="w-full max-h-56 object-cover rounded-xl border border-pink-200"
              />
            )}
            <h4 className="text-[18px] font-extrabold text-slate-900 leading-snug break-words">
              {subject.trim() || 'Заголовок записи'}
            </h4>
            <div className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-slate-600">
              <span>{usejournal || accounts.find((a) => selectedIds.includes(a.id))?.username || 'журнал'}</span>
              <span>·</span>
              <span>{LJ_SECURITY_LABELS[security]}</span>
              {noComments && (
                <>
                  <span>·</span>
                  <span>без комментариев</span>
                </>
              )}
            </div>
            <p className="text-[14px] text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
              {plainPreview.slice(0, 420) || 'Начните вводить текст — здесь появится превью записи.'}
              {plainPreview.length > 420 ? '…' : ''}
            </p>
            {ljCutText.trim() && (
              <div className="inline-block px-3 py-1 rounded-lg bg-gradient-to-r from-sky-100 via-pink-100 to-orange-100 border border-pink-300 text-[14px] font-bold text-pink-700">
                ✂️ {ljCutText.trim()}
              </div>
            )}
            {tags.trim() && (
              <div className="flex flex-wrap gap-1.5">
                {tags
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean)
                  .slice(0, 10)
                  .map((t, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded-lg bg-white border border-pink-200 text-[14px] font-semibold text-slate-700"
                    >
                      #{t}
                    </span>
                  ))}
              </div>
            )}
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
              <div key={idx} className="pl-7">
                <a
                  href={lnk.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-pink-700 underline flex items-center gap-1 break-all"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>{lnk.url} ({lnk.journal})</span>
                </a>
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
          <span>Опубликовать в LiveJournal</span>
        </button>
      </div>
    </div>
  );
};
