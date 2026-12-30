import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Trash2
} from 'lucide-react';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import {
  getPlatformMeta,
  type PublishOutcome,
  type SafeCrosspostChannelView,
  type SavedPostOption
} from './types';

interface ExternalCrosspostPublisherProps {
  userId: string;
  channels: SafeCrosspostChannelView[];
  onPublished: () => void;
  onOpenAddChannel: () => void;
}

export const ExternalCrosspostPublisher: React.FC<ExternalCrosspostPublisherProps> = ({
  userId,
  channels,
  onPublished,
  onOpenAddChannel
}) => {
  const [posts, setPosts] = useState<SavedPostOption[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [selectedPostId, setSelectedPostId] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [mediaInput, setMediaInput] = useState('');
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [resultMessage, setResultMessage] = useState('');
  const [outcomes, setOutcomes] = useState<PublishOutcome[]>([]);

  const publishableChannels = useMemo(
    () => channels.filter((ch) => !(ch.platform === 'max' && !ch.hasSecret)),
    [channels]
  );

  const loadPosts = async () => {
    if (!userId) return;
    setLoadingPosts(true);
    try {
      const res = await fetch('/api/crosspost/platforms/posts', {
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (data?.success && Array.isArray(data.posts)) {
        setPosts(data.posts);
      }
    } catch {
      // Non-blocking error; user can still compose custom post
    } finally {
      setLoadingPosts(false);
    }
  };

  useEffect(() => {
    loadPosts();
  }, [userId]);

  const handleSelectPost = (postId: string) => {
    setSelectedPostId(postId);
    if (!postId) return;
    const found = posts.find((p) => p.id === postId);
    if (found) {
      setTitle(found.title || '');
      setText(found.text || '');
      setMediaUrls(Array.isArray(found.mediaUrls) ? found.mediaUrls : []);
    }
  };

  const toggleChannel = (id: string) => {
    setSelectedChannelIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleAddMediaUrl = () => {
    const cleaned = mediaInput.trim();
    if (!/^https?:\/\//i.test(cleaned)) {
      setErrorText('Ссылка на медиа должна начинаться с https:// или http://');
      return;
    }
    if (!mediaUrls.includes(cleaned)) {
      setMediaUrls((prev) => [...prev, cleaned]);
    }
    setMediaInput('');
    setErrorText('');
  };

  const handlePublish = async () => {
    setErrorText('');
    setResultMessage('');
    setOutcomes([]);

    if (selectedChannelIds.length === 0) {
      setErrorText('Выберите хотя бы один подключённый канал для публикации.');
      return;
    }
    if (!text.trim() && mediaUrls.length === 0) {
      setErrorText('Добавьте текст поста или ссылку на изображение.');
      return;
    }

    setPublishing(true);
    try {
      const res = await fetch('/api/crosspost/platforms/publish', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId
        },
        body: JSON.stringify({
          channelIds: selectedChannelIds,
          postId: selectedPostId || undefined,
          title: title.trim(),
          text: text.trim(),
          mediaUrls,
          linkUrl: linkUrl.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setErrorText(data?.error || 'Не удалось выполнить публикацию');
        return;
      }
      setResultMessage(data.message || 'Готово');
      setOutcomes(Array.isArray(data.outcomes) ? data.outcomes : []);
      onPublished();
    } catch {
      setErrorText('Ошибка сети при отправке публикации');
    } finally {
      setPublishing(false);
    }
  };

  const postOptions = [
    { value: '', label: '— Написать пост вручную —' },
    ...posts.map((p) => ({
      value: p.id,
      label: p.title || 'Без названия',
      sublabel: `${p.text.slice(0, 60)}${p.text.length > 60 ? '…' : ''}`
    }))
  ];

  const selectedChannels = publishableChannels.filter((c) => selectedChannelIds.includes(c.id));

  return (
    <div className="space-y-5 text-[14px]">
      {/* Step 1: Source Post */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white/75 border border-pink-200/80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-[16px] font-bold text-slate-900">1. Текст и медиа публикации</h4>
          <button
            type="button"
            onClick={loadPosts}
            disabled={loadingPosts}
            className="px-3 py-1.5 rounded-xl bg-white/90 border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer hover:bg-white disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loadingPosts ? 'animate-spin' : ''}`} />
            <span>Обновить список постов</span>
          </button>
        </div>

        <GradientSelect
          label="Подставить готовый пост из базы"
          value={selectedPostId}
          onChange={handleSelectPost}
          options={postOptions}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-[14px] font-bold text-slate-900">Заголовок (необяз.)</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Краткий заголовок публикации"
              className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border-2 border-pink-300/80 focus:border-pink-500 outline-none text-[14px] text-slate-900"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-[14px] font-bold text-slate-900">Ссылка (необяз.)</label>
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border-2 border-pink-300/80 focus:border-pink-500 outline-none text-[14px] text-slate-900"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-[14px] font-bold text-slate-900">Текст публикации</label>
            <span className="text-[14px] font-semibold text-slate-700">
              Символов: <b>{text.length}</b>
            </span>
          </div>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            placeholder="Введите или вставьте текст поста для отправки на выбранные площадки..."
            className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border-2 border-pink-300/80 focus:border-pink-500 outline-none text-[14px] text-slate-900 leading-relaxed resize-y"
          />
          {/* Platform-specific length hints */}
          {selectedChannels.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {selectedChannels.map((ch) => {
                const meta = getPlatformMeta(ch.platform);
                const over = text.length > meta.charLimit;
                return (
                  <span
                    key={ch.id}
                    className={`px-2.5 py-1 rounded-xl border text-[14px] font-semibold ${
                      over
                        ? 'bg-orange-100/90 border-orange-300 text-orange-900'
                        : 'bg-sky-100/90 border-sky-300 text-sky-900'
                    }`}
                  >
                    {ch.name}: {text.length}/{meta.charLimit}
                    {over && ch.platform === 'discord' ? ' (разобьём на части)' : ''}
                    {over && ch.platform === 'pinterest' ? ' (описание сократится до 800 симв.)' : ''}
                    {ch.platform === 'pinterest' && mediaUrls.length === 0 ? ' · нужна картинка!' : ''}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Media URLs */}
        <div className="space-y-2">
          <label className="block text-[14px] font-bold text-slate-900">
            Ссылки на изображения / медиа (необяз.)
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={mediaInput}
              onChange={(e) => setMediaInput(e.target.value)}
              placeholder="https://example.com/image.jpg"
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-2xl bg-white/90 border border-pink-300 outline-none text-[14px] text-slate-900"
            />
            <button
              type="button"
              onClick={handleAddMediaUrl}
              className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Добавить</span>
            </button>
          </div>
          {mediaUrls.length > 0 && (
            <div className="space-y-1.5">
              {mediaUrls.map((url, idx) => (
                <div
                  key={`${url}-${idx}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/85 border border-pink-200"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ImageIcon className="w-4 h-4 text-pink-600 shrink-0" />
                    <span className="text-[14px] text-slate-800 break-all">{url}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMediaUrls((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
                    aria-label="Удалить ссылку"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Step 2: Select Target Channels */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white/75 border border-pink-200/80 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-[16px] font-bold text-slate-900">2. Выберите каналы отправки</h4>
          {publishableChannels.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (selectedChannelIds.length === publishableChannels.length) {
                  setSelectedChannelIds([]);
                } else {
                  setSelectedChannelIds(publishableChannels.map((c) => c.id));
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-white/90 border border-pink-300 text-slate-800 text-[14px] font-bold cursor-pointer"
            >
              {selectedChannelIds.length === publishableChannels.length ? 'Снять выбор' : 'Выбрать все'}
            </button>
          )}
        </div>

        {publishableChannels.length === 0 ? (
          <div className="p-4 rounded-2xl bg-white/80 border border-pink-200 space-y-3">
            <p className="text-[14px] text-slate-800 leading-relaxed">
              Нет готовых к публикации каналов. Подключите Discord, Одноклассники (OK.ru), Pinterest или свой API-агрегатор. (Черновик MAX станет доступен после добавления токена.)
            </p>
            <button
              type="button"
              onClick={onOpenAddChannel}
              className="px-4 py-2 rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[14px] font-bold cursor-pointer"
            >
              Подключить площадку
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {publishableChannels.map((ch) => {
              const checked = selectedChannelIds.includes(ch.id);
              const meta = getPlatformMeta(ch.platform);
              return (
                <label
                  key={ch.id}
                  className={`flex items-start gap-3 p-3.5 rounded-2xl border-2 cursor-pointer transition-all ${
                    checked
                      ? 'bg-gradient-to-r from-sky-100/95 via-pink-100/95 to-orange-100/95 border-pink-500'
                      : 'bg-white/85 border-pink-200/80 hover:border-pink-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleChannel(ch.id)}
                    className="w-4 h-4 mt-1 accent-pink-500 shrink-0"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-bold text-slate-900 break-words">{ch.name}</p>
                    <p className="text-[14px] text-slate-700 break-words">
                      {meta.title} {ch.endpointHint ? `· ${ch.endpointHint}` : ''}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Action & Feedback */}
      {errorText && (
        <div className="p-3.5 rounded-2xl bg-rose-100/90 border-2 border-rose-300 text-rose-900 text-[14px] font-semibold flex items-start gap-2">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span className="break-words">{errorText}</span>
        </div>
      )}

      {resultMessage && (
        <div className="p-4 rounded-2xl bg-white/85 border-2 border-sky-300 space-y-2.5">
          <p className="text-[15px] font-bold text-slate-900">{resultMessage}</p>
          <div className="space-y-2">
            {outcomes.map((o) => (
              <div
                key={o.job.id}
                className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                  o.ok
                    ? 'bg-sky-50/90 border-sky-300 text-sky-950'
                    : 'bg-rose-50/90 border-rose-300 text-rose-950'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  {o.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="font-bold break-words">{o.channelName}</p>
                    <p className="text-[14px] break-words">
                      {o.ok ? 'Опубликовано успешно' : o.job.errorText || 'Ошибка отправки'}
                    </p>
                  </div>
                </div>
                {o.job.externalPostUrl && (
                  <a
                    href={o.job.externalPostUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-xl bg-white border border-sky-300 text-sky-900 text-[14px] font-bold flex items-center gap-1 shrink-0"
                  >
                    <span>Открыть пост</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        <button
          type="button"
          onClick={handlePublish}
          disabled={publishing || publishableChannels.length === 0}
          className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[15px] font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm hover:opacity-95 disabled:opacity-60 transition-all"
        >
          {publishing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
          <span>{publishing ? 'Публикуем...' : 'Опубликовать сейчас'}</span>
        </button>
      </div>
    </div>
  );
};
