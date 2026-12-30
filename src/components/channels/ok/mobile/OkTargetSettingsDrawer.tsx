import React, { useEffect, useState } from 'react';
import { ExternalLink, Loader2, Save, Send, Sparkles, X } from 'lucide-react';
import type { OkTargetPublic } from '../types';

interface OkTargetSettingsDrawerProps {
  userId: string;
  target: OkTargetPublic | null;
  onClose: () => void;
  onSaved?: () => void;
}

export const OkTargetSettingsDrawer: React.FC<OkTargetSettingsDrawerProps> = ({
  userId,
  target,
  onClose,
  onSaved
}) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [crosspostTgToOk, setCrosspostTgToOk] = useState(false);
  const [tgChannelId, setTgChannelId] = useState('');
  const [storyEnabled, setStoryEnabled] = useState(false);
  const [storyMode, setStoryMode] = useState<'single_teaser' | 'carousel_series' | 'media_only'>('single_teaser');
  const [resizeMode, setResizeMode] = useState<'fit_blur' | 'fill_crop' | 'fit_bars'>('fit_blur');
  const [dailyCap, setDailyCap] = useState(5);
  const [fallbackVertical, setFallbackVertical] = useState(true);
  const [notice, setNotice] = useState<{ text: string; url?: string } | null>(null);

  useEffect(() => {
    if (!target || !userId) return;
    let cancelled = false;
    setLoading(true);
    setNotice(null);
    fetch(`/api/ok/targets/${encodeURIComponent(target.id)}/settings?userId=${encodeURIComponent(userId)}`, {
      cache: 'no-store',
      headers: { 'x-user-id': userId }
    })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || !d?.ok) return;
        setCrosspostTgToOk(Boolean(d.crosspostTgToOk));
        setTgChannelId(String(d.tgChannelId || ''));
        setStoryEnabled(Boolean(d.storyConfig?.enabled));
        setStoryMode(d.storyConfig?.mode || 'single_teaser');
        setResizeMode(d.storyConfig?.resizeMode || 'fit_blur');
        setDailyCap(Number(d.storyConfig?.dailyCap || 5));
        setFallbackVertical(d.storyConfig?.fallbackToVerticalVideo !== false);
      })
      .catch(() => null)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [target, userId]);

  if (!target) return null;

  const handleSave = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/ok/targets/${encodeURIComponent(target.id)}/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          crosspostTgToOk,
          tgChannelId: tgChannelId.trim(),
          storyConfig: {
            enabled: storyEnabled,
            mode: storyMode,
            resizeMode,
            dailyCap,
            fallbackToVerticalVideo: fallbackVertical
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({ text: data?.error || 'Не удалось сохранить настройки.' });
        return;
      }
      setNotice({ text: 'Настройки сохранены!' });
      onSaved?.();
    } catch {
      setNotice({ text: 'Ошибка соединения при сохранении.' });
    } finally {
      setSaving(false);
    }
  };

  const handleTestPost = async () => {
    setTesting(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/ok/targets/${encodeURIComponent(target.id)}/test-post`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ userId })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({ text: data?.error || 'Не удалось отправить тестовый пост.' });
        return;
      }
      setNotice({ text: 'Тестовый пост опубликован!', url: data.postUrl });
    } catch {
      setNotice({ text: 'Ошибка соединения при отправке теста.' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-white/35 backdrop-blur-md">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-xl">
        <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/92 via-pink-100/92 via-orange-100/92 via-pink-100/92 to-sky-100/92 backdrop-blur-xl p-4 sm:p-5 space-y-4 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[17px] font-extrabold text-slate-900 break-words">
                Настройки: {target.name}
              </h3>
              <p className="text-[14px] text-slate-700 font-medium">
                {target.targetType === 'group' ? 'Группа OK.ru' : 'Личная стена OK.ru'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/80 border border-pink-300 text-slate-800 cursor-pointer shrink-0"
              aria-label="Закрыть"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {loading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-[14px] font-bold text-slate-800">
              <Loader2 className="w-5 h-5 animate-spin text-pink-600" />
              <span>Загрузка настроек...</span>
            </div>
          ) : (
            <>
              <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-300 space-y-3">
                <label className="flex items-start gap-2.5 cursor-pointer text-[14px]">
                  <input
                    type="checkbox"
                    checked={crosspostTgToOk}
                    onChange={(e) => setCrosspostTgToOk(e.target.checked)}
                    className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="font-extrabold text-slate-900">
                      Мгновенный автокросспостинг TG → OK
                    </div>
                    <div className="text-slate-700 break-words">
                      Пост сразу уйдёт в эту площадку с полным альбомом фото или видео в момент публикации из Telegram.
                    </div>
                  </div>
                </label>

                {crosspostTgToOk && (
                  <label className="block space-y-1 text-[14px]">
                    <span className="font-bold text-slate-900">Канал-источник Telegram (необязательно):</span>
                    <input
                      type="text"
                      value={tgChannelId}
                      onChange={(e) => setTgChannelId(e.target.value)}
                      placeholder="@ваш_канал (пусто = все ваши каналы)"
                      className="w-full h-10 px-3 rounded-xl bg-white/95 border border-sky-300 text-[14px] text-slate-900 placeholder:text-slate-500"
                    />
                  </label>
                )}
              </div>

              <div className="p-3.5 rounded-2xl bg-white/75 border border-orange-300 space-y-3">
                <label className="flex items-start gap-2.5 cursor-pointer text-[14px]">
                  <input
                    type="checkbox"
                    checked={storyEnabled}
                    onChange={(e) => setStoryEnabled(e.target.checked)}
                    className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="font-extrabold text-slate-900 flex items-center gap-1.5 flex-wrap">
                      <Sparkles className="w-4 h-4 text-orange-500 shrink-0" />
                      <span>Автоанонс в Истории / Моменты OK.ru</span>
                    </div>
                    <div className="text-slate-700 break-words">
                      По умолчанию выключено. Включайте точечно, если хотите дублировать фото/видео в вертикальном формате 9:16.
                    </div>
                  </div>
                </label>

                {storyEnabled && (
                  <div className="space-y-2.5 text-[14px]">
                    <label className="block space-y-1">
                      <span className="font-bold text-slate-900">Режим анонса:</span>
                      <select
                        value={storyMode}
                        onChange={(e) => setStoryMode(e.target.value as any)}
                        className="w-full h-10 px-3 rounded-xl bg-white/95 border border-pink-300 text-[14px] text-slate-900"
                      >
                        <option value="single_teaser">1 тизер-анонс со ссылкой на пост</option>
                        <option value="carousel_series">Серия слайдов из карусели (до 5 шт.)</option>
                        <option value="media_only">Только для постов с фото или видео</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="font-bold text-slate-900">Кадрирование 9:16:</span>
                      <select
                        value={resizeMode}
                        onChange={(e) => setResizeMode(e.target.value as any)}
                        className="w-full h-10 px-3 rounded-xl bg-white/95 border border-sky-300 text-[14px] text-slate-900"
                      >
                        <option value="fit_blur">По центру + размытый фон</option>
                        <option value="fill_crop">Заполнить экран 9:16</option>
                        <option value="fit_bars">Целиком на светлом фоне</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="font-bold text-slate-900">Суточный лимит анонсов:</span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={dailyCap}
                        onChange={(e) => setDailyCap(Math.max(1, Math.min(30, Number(e.target.value) || 5)))}
                        className="w-full h-10 px-3 rounded-xl bg-white/95 border border-pink-300 text-[14px] text-slate-900"
                      />
                    </label>

                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fallbackVertical}
                        onChange={(e) => setFallbackVertical(e.target.checked)}
                        className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
                      />
                      <span className="text-slate-800 break-words">
                        Если API «Моментов» ограничен для приложения OK.ru — опубликовать тизер со ссылкой в ленту
                      </span>
                    </label>
                  </div>
                )}
              </div>

              {notice && (
                <div className="p-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-bold text-slate-900 flex flex-wrap items-center justify-between gap-2">
                  <span className="break-words">{notice.text}</span>
                  {notice.url && (
                    <a
                      href={notice.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sky-700 hover:underline shrink-0"
                    >
                      <span>Открыть пост</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="flex-1 h-11 px-4 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Сохранить</span>
                </button>
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTestPost()}
                  className="h-11 px-4 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {testing ? <Loader2 className="w-4 h-4 animate-spin text-pink-600" /> : <Send className="w-4 h-4 text-pink-600" />}
                  <span>Тестовый пост</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
