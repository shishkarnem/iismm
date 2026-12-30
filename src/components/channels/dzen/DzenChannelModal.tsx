import React, { useState } from 'react';
import { Loader2, Newspaper, X } from 'lucide-react';
import { DzenChannelMode, DzenPublicChannel } from './types';

interface DzenChannelModalProps {
  userId: string;
  categories: string[];
  editingChannel?: DzenPublicChannel | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export const DzenChannelModal: React.FC<DzenChannelModalProps> = ({
  userId,
  categories,
  editingChannel,
  onClose,
  onSaved
}) => {
  const [name, setName] = useState(editingChannel?.name || '');
  const [slug, setSlug] = useState(editingChannel?.slug || '');
  const [authorName, setAuthorName] = useState(editingChannel?.authorName || '');
  const [description, setDescription] = useState(editingChannel?.description || '');
  const [category, setCategory] = useState(editingChannel?.category || categories[0] || 'Новости');
  const [mode, setMode] = useState<DzenChannelMode>(editingChannel?.mode || 'rss');
  const [tgChannelHandle, setTgChannelHandle] = useState(editingChannel?.tgChannelHandle || '');
  const [dzenChannelUrl, setDzenChannelUrl] = useState(editingChannel?.dzenChannelUrl || '');
  const [coverUrl, setCoverUrl] = useState(editingChannel?.coverUrl || '');
  const [adult, setAdult] = useState(Boolean(editingChannel?.adult));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Укажите название канала Дзена.');
      return;
    }
    setSaving(true);
    try {
      const url = editingChannel ? `/api/dzen/channels/${encodeURIComponent(editingChannel.id)}` : '/api/dzen/channels';
      const method = editingChannel ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          name: name.trim(),
          slug: editingChannel ? undefined : slug.trim() || undefined,
          authorName: authorName.trim() || name.trim(),
          description: description.trim(),
          category,
          mode,
          tgChannelHandle: tgChannelHandle.trim(),
          dzenChannelUrl: dzenChannelUrl.trim(),
          coverUrl: coverUrl.trim(),
          adult
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось сохранить канал Дзена.');
      }
      await onSaved();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Ошибка сохранения канала.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-gradient-to-br from-sky-200/50 via-pink-200/50 via-orange-200/50 to-sky-200/50 backdrop-blur-sm overflow-y-auto">
      <div className="my-auto w-full max-w-lg p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl">
        <form
          onSubmit={handleSubmit}
          className="rounded-[22px] bg-gradient-to-br from-sky-100/92 via-pink-100/92 via-orange-100/92 to-sky-100/92 backdrop-blur-xl p-4 sm:p-5 space-y-3.5 max-h-[90vh] overflow-y-auto"
        >
          <div className="flex items-start justify-between gap-3 border-b border-pink-300/80 pb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Newspaper className="w-5 h-5 text-pink-600 shrink-0" />
              <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 to-sky-600 bg-clip-text text-transparent break-words">
                {editingChannel ? 'Настройки канала Дзена' : 'Добавить канал Дзена'}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded-xl bg-white/85 border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4 text-pink-600" />
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">Способ подключения</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMode('rss')}
                  className={`py-2 px-3 rounded-xl border text-[14px] font-extrabold cursor-pointer ${
                    mode === 'rss'
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white border-pink-400'
                      : 'bg-white/85 text-slate-900 border-pink-300'
                  }`}
                >
                  RSS 2.0-лента (свои статьи)
                </button>
                <button
                  type="button"
                  onClick={() => setMode('zen_sync_bot')}
                  className={`py-2 px-3 rounded-xl border text-[14px] font-extrabold cursor-pointer ${
                    mode === 'zen_sync_bot'
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white border-pink-400'
                      : 'bg-white/85 text-slate-900 border-pink-300'
                  }`}
                >
                  Через @zen_sync_bot (TG)
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">Название канала</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Например: Полезные советы каждый день"
                className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
            </div>

            {!editingChannel && (
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">
                  Короткий адрес ленты (необязательно, латиницей)
                </label>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="moy-kanal-dzen"
                  className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Автор в RSS</label>
                <input
                  type="text"
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  placeholder="Имя автора или бренда"
                  className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Рубрика</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 font-semibold"
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>
            </div>

            {mode === 'zen_sync_bot' && (
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">
                  Telegram-канал, привязанный к @zen_sync_bot
                </label>
                <input
                  type="text"
                  value={tgChannelHandle}
                  onChange={(e) => setTgChannelHandle(e.target.value)}
                  placeholder="@my_telegram_channel"
                  className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
            )}

            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">Описание канала</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Коротко о чём ваш канал — выводится в описании RSS-ленты"
                className="w-full p-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Обложка по умолчанию (URL)</label>
                <input
                  type="url"
                  value={coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Ссылка на канал в Дзене</label>
                <input
                  type="url"
                  value={dzenChannelUrl}
                  onChange={(e) => setDzenChannelUrl(e.target.value)}
                  placeholder="https://dzen.ru/..."
                  className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-[14px] font-semibold text-slate-900 cursor-pointer">
              <input
                type="checkbox"
                checked={adult}
                onChange={(e) => setAdult(e.target.checked)}
                className="w-4 h-4 accent-pink-600"
              />
              <span>Пометка 18+ (media:rating = adult)</span>
            </label>
          </div>

          {error && (
            <div className="p-3 rounded-2xl bg-white/90 border border-rose-300 text-rose-700 text-[14px] font-bold break-words">
              {error}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-pink-300/70">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-11 px-4 rounded-2xl bg-white/85 border border-pink-300 text-slate-900 text-[14px] font-bold cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 h-11 px-4 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{editingChannel ? 'Сохранить изменения' : 'Создать канал Дзена'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
