import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Film,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Wand2
} from 'lucide-react';
import { VkTargetItem } from '../../channels/vk/types';
import { VkPreviewAttachment, VkWallPreviewCard } from './VkWallPreviewCard';
import { VkReferenceImagePickerModal } from './VkReferenceImagePickerModal';
import { EditorBottomStatusToast } from '../preview/EditorActionControlsCard';

export interface VkPostEditorTabProps {
  userId: string;
  initialText?: string;
  initialMediaUrls?: string[];
  initialMediaItems?: Array<{ url?: string; posterUrl?: string; type?: string }>;
  onOpenImageBuilderWithRef?: (params: {
    permanentUrl: string;
    modelId: string;
    styleHint: string;
  }) => void;
}

function guessKind(
  url: string,
  mediaItems?: Array<{ url?: string; posterUrl?: string; type?: string }>
): 'photo' | 'video' | 'doc' {
  const cleanUrl = String(url || '').trim();
  const metaMatch = (mediaItems || []).find(
    (m) => String(m?.url || '').trim() === cleanUrl || String(m?.posterUrl || '').trim() === cleanUrl
  );
  if (metaMatch?.type) {
    const t = String(metaMatch.type).toLowerCase();
    if (t === 'video' || t === 'animation') return 'video';
    if (t === 'photo' || t === 'image') return 'photo';
    if (t === 'document' || t === 'doc') return 'doc';
  }
  const clean = cleanUrl.split('?')[0].split('#')[0].toLowerCase();
  if (/\.(mp4|mov|webm|mkv|avi|m4v)$/.test(clean)) return 'video';
  if (/\.(jpg|jpeg|png|webp|gif|bmp)$/.test(clean)) return 'photo';
  return 'doc';
}

export const VkPostEditorTab: React.FC<VkPostEditorTabProps> = ({
  userId,
  initialText = '',
  initialMediaUrls = [],
  initialMediaItems = [],
  onOpenImageBuilderWithRef
}) => {
  const [vkText, setVkText] = useState('');
  const [layoutMode, setLayoutMode] = useState<'carousel' | 'grid'>('carousel');
  const [videoKindMode, setVideoKindMode] = useState<'auto' | 'video' | 'clip'>('auto');
  const [autoConvertSquare, setAutoConvertSquare] = useState(true);
  const [sharedVideoTitle, setSharedVideoTitle] = useState('');
  const [sharedVideoDescription, setSharedVideoDescription] = useState('');
  const [attachments, setAttachments] = useState<VkPreviewAttachment[]>([]);
  const [newUrlInput, setNewUrlInput] = useState('');

  const [targets, setTargets] = useState<VkTargetItem[]>([]);
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>([]);
  const [connected, setConnected] = useState(false);

  const [cleaning, setCleaning] = useState(false);
  const [probingId, setProbingId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [refModalUrl, setRefModalUrl] = useState<string | null>(null);

  const loadTargets = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/vk/status?userId=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) return;
      const ownList: VkTargetItem[] = Array.isArray(data.targets) ? data.targets : [];
      const teamList: VkTargetItem[] = Array.isArray(data.teamTargets) ? data.teamTargets : ownList;
      const effectiveList = teamList.length > 0 ? teamList : ownList;
      setConnected(Boolean(data.connected) || effectiveList.length > 0);
      setTargets(effectiveList);
      setSelectedTargetIds(effectiveList.filter((t) => t.isSelected && t.isOwn !== false).map((t) => t.id));
    } catch {
      // silent
    }
  }, [userId]);

  useEffect(() => {
    void loadTargets();
  }, [loadTargets]);

  useEffect(() => {
    if (initialText && !vkText) {
      setVkText(initialText.replace(/<[^>]+>/g, '').trim().slice(0, 16350));
    }
    if (initialMediaUrls.length > 0 && attachments.length === 0) {
      setAttachments(
        initialMediaUrls.slice(0, 10).map((url, idx) => ({
          id: `init_${idx}_${Date.now()}`,
          url,
          kind: guessKind(url, initialMediaItems)
        }))
      );
    }
  }, [initialText, initialMediaUrls, initialMediaItems]);

  const handleCleanFromTelegram = async () => {
    setCleaning(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/vk/media/sanitize-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: initialText || vkText,
          mediaUrls: attachments.map((a) => a.url)
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Не удалось очистить разметку');
      setVkText(data.text || '');

      const extracted: string[] = Array.isArray(data.mediaUrls) ? data.mediaUrls : [];
      let addedCount = 0;
      if (extracted.length > 0) {
        setAttachments((prev) => {
          const existing = new Set(prev.map((a) => a.url));
          const additions: VkPreviewAttachment[] = [];
          for (const url of extracted) {
            if (prev.length + additions.length >= 10) break;
            if (!existing.has(url)) {
              existing.add(url);
              additions.push({
                id: `ext_${Date.now()}_${additions.length}_${Math.random().toString(36).slice(2, 6)}`,
                url,
                kind: guessKind(url)
              });
            }
          }
          addedCount = additions.length;
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
      }

      setNoticeMsg(
        addedCount > 0
          ? `Разметка очищена под ВКонтакте. Из текста автоматически добавлено вложений: ${addedCount}.`
          : 'Разметка Telegram/HTML/Markdown успешно очищена под стену ВКонтакте.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка очистки разметки');
    } finally {
      setCleaning(false);
    }
  };

  const handleAddAttachment = async () => {
    const clean = newUrlInput.trim();
    if (!/^https?:\/\//i.test(clean)) {
      setErrorMsg('Введите корректную ссылку (http:// или https://).');
      return;
    }
    if (attachments.length >= 10) {
      setErrorMsg('Лимит стены ВКонтакте — 10 вложений на один пост. Используются первые 10.');
      return;
    }
    setErrorMsg('');
    const kind = guessKind(clean);
    const id = `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextItem: VkPreviewAttachment = { id, url: clean, kind };
    setAttachments((prev) => [...prev, nextItem]);
    setNewUrlInput('');

    if (kind === 'video') {
      setProbingId(id);
      try {
        const res = await fetch('/api/vk/media/probe-video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: clean,
            mode: videoKindMode,
            autoConvertSquare
          })
        });
        const data = await res.json();
        if (res.ok && data?.ok) {
          setAttachments((prev) =>
            prev.map((a) =>
              a.id === id
                ? {
                    ...a,
                    detectedKind: data.suggestedKind,
                    needsSquareConvert: Boolean(data.needsSquareToVerticalConvert),
                    width: data.width,
                    height: data.height,
                    durationSec: data.durationSec
                  }
                : a
            )
          );
        }
      } catch {
        // non-fatal
      } finally {
        setProbingId(null);
      }
    }
  };

  const toggleTarget = (id: string) => {
    setSelectedTargetIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePublish = async () => {
    setErrorMsg('');
    setNoticeMsg('');
    setResults([]);
    if (!connected || selectedTargetIds.length === 0) {
      setErrorMsg('Выберите хотя бы одну страницу или сообщество ВКонтакте.');
      return;
    }
    if (!vkText.trim() && attachments.length === 0) {
      setErrorMsg('Добавьте текст поста или хотя бы одно вложение.');
      return;
    }

    setPublishing(true);
    try {
      const res = await fetch('/api/vk/media/publish-structured', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId
        },
        body: JSON.stringify({
          userId,
          targetIds: selectedTargetIds,
          text: vkText,
          mediaUrls: attachments.slice(0, 10).map((a) => a.url),
          videoTitle: sharedVideoTitle.trim() || undefined,
          videoDescription: sharedVideoDescription.trim() || undefined,
          primaryAttachmentsMode: layoutMode,
          videoKindMode,
          autoConvertSquareToClip: autoConvertSquare
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Ошибка публикации во ВКонтакте');
      setResults(Array.isArray(data.results) ? data.results : []);
      const deferredCount = Number(data.deferred || 0);
      if (data.succeeded > 0 && deferredCount === 0 && data.failed === 0) {
        setNoticeMsg(`Опубликовано на ${data.succeeded} площадок ВКонтакте!`);
      } else if (deferredCount > 0 && data.failed === 0) {
        setNoticeMsg(
          `Опубликовано: ${data.succeeded}. Перенесено из-за лимитов ВК: ${deferredCount} (уведомление отправлено в личные сообщения Telegram).`
        );
      } else if (data.succeeded > 0 || deferredCount > 0) {
        setNoticeMsg(
          `Опубликовано: ${data.succeeded}, перенесено по лимитам: ${deferredCount}, с ошибкой: ${data.failed}.`
        );
      } else {
        setErrorMsg('Публикация не выполнена. Проверьте подробности ниже.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка отправки поста');
    } finally {
      setPublishing(false);
    }
  };

  const primaryTarget = targets.find((t) => selectedTargetIds.includes(t.id)) || targets[0];

  return (
    <div className="space-y-4 min-w-0">
      <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 border border-pink-300 text-slate-900 text-[14px] font-semibold flex items-start gap-2">
        <Sparkles className="w-5 h-5 text-pink-600 shrink-0 mt-0.5" />
        <span className="break-words">
          Лимиты ВКонтакте: до 16 350 символов, до 10 вложений (берутся первые 10), видео до 1 ГБ.
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start min-w-0">
        {/* Editor column */}
        <div className="lg:col-span-7 space-y-4 min-w-0">
          <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 min-w-0">
            <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/88 via-pink-100/88 via-orange-100/88 via-pink-100/88 to-sky-100/88 backdrop-blur-xl p-4 sm:p-5 space-y-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[15px] font-extrabold text-slate-900">
                  Текст поста ВКонтакте ({vkText.length} / 16 350)
                </span>
                <button
                  type="button"
                  disabled={cleaning}
                  onClick={handleCleanFromTelegram}
                  className="px-3.5 py-1.5 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {cleaning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4 text-pink-600" />}
                  <span>Очистить разметку TG</span>
                </button>
              </div>
              <textarea
                rows={7}
                value={vkText}
                onChange={(e) => setVkText(e.target.value)}
                placeholder="Чистый текст для стены ВКонтакте без HTML и Markdown..."
                className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />

              {/* Layout mode: Carousel vs Grid */}
              <div className="space-y-2">
                <div className="text-[14px] font-extrabold text-slate-900 flex items-center gap-1.5">
                  <LayoutGrid className="w-4 h-4 text-pink-600" />
                  <span>Отображение альбома и смешанных вложений:</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setLayoutMode('carousel')}
                    className={`px-4 py-2.5 rounded-xl border text-[14px] font-bold cursor-pointer ${
                      layoutMode === 'carousel'
                        ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400'
                        : 'bg-white/80 text-slate-900 border-pink-300'
                    }`}
                  >
                    Карусель (по умолчанию)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayoutMode('grid')}
                    className={`px-4 py-2.5 rounded-xl border text-[14px] font-bold cursor-pointer ${
                      layoutMode === 'grid'
                        ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400'
                        : 'bg-white/80 text-slate-900 border-pink-300'
                    }`}
                  >
                    Сетка / коллаж
                  </button>
                </div>
              </div>

              {/* Attachments manager */}
              <div className="space-y-2.5 border-t border-pink-200/80 pt-3">
                <div className="text-[14px] font-extrabold text-slate-900">
                  Вложения: фото, видео, документы ({attachments.length} / 10)
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newUrlInput}
                    onChange={(e) => setNewUrlInput(e.target.value)}
                    placeholder="Ссылка на фото, видео (до 1 ГБ) или документ"
                    className="flex-1 min-w-0 px-3.5 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddAttachment}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Добавить</span>
                  </button>
                </div>

                {attachments.length > 0 && (
                  <div className="space-y-2">
                    {attachments.map((att) => (
                      <div
                        key={att.id}
                        className="p-2.5 rounded-xl bg-white/75 border border-pink-300 flex flex-wrap items-center justify-between gap-2 text-[14px]"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {att.kind === 'photo' ? (
                            <ImageIcon className="w-4 h-4 text-sky-600 shrink-0" />
                          ) : (
                            <Film className="w-4 h-4 text-pink-600 shrink-0" />
                          )}
                          <span className="truncate text-slate-900 font-medium">{att.url}</span>
                          {probingId === att.id && <Loader2 className="w-4 h-4 animate-spin text-pink-600 shrink-0" />}
                          {att.detectedKind && (
                            <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-100 via-pink-100 to-orange-100 border border-pink-300 text-[14px] font-bold shrink-0">
                              {att.detectedKind === 'clip'
                                ? att.needsSquareConvert && autoConvertSquare
                                  ? 'Клип (1:1→9:16)'
                                  : 'VK Клип'
                                : 'VK Видео'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {att.kind === 'photo' && (
                            <button
                              type="button"
                              onClick={() => setRefModalUrl(att.url)}
                              className="px-2.5 py-1 rounded-lg bg-white border border-sky-300 text-slate-900 text-[14px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Sparkles className="w-3.5 h-3.5 text-sky-600" />
                              <span>Референс</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                            className="p-1.5 rounded-lg bg-white border border-orange-300 text-orange-600 cursor-pointer"
                            aria-label="Удалить вложение"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Video / Clip routing + ONE shared title & description for all videos in album */}
              <div className="space-y-3 border-t border-pink-200/80 pt-3">
                <div className="text-[14px] font-extrabold text-slate-900">
                  Настройки видео и VK Клипов (единые название и описание для альбома)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'auto', label: 'Авто (Видео/Клип)' },
                    { id: 'video', label: 'Все как Видео' },
                    { id: 'clip', label: 'Все как Клипы' }
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setVideoKindMode(opt.id as any)}
                      className={`px-3 py-2 rounded-xl border text-[14px] font-bold cursor-pointer ${
                        videoKindMode === opt.id
                          ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-pink-400'
                          : 'bg-white/80 text-slate-900 border-pink-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoConvertSquare}
                    onChange={(e) => setAutoConvertSquare(e.target.checked)}
                    className="w-4 h-4 accent-pink-500 shrink-0"
                  />
                  <span>Конвертировать квадратное видео (1:1) в вертикаль 9:16 с размытым фоном для VK Клипов</span>
                </label>

                <div>
                  <label className="block text-[14px] font-bold text-slate-800 mb-1">
                    Общее название для видео/альбома ({sharedVideoTitle.length} / 128)
                  </label>
                  <input
                    type="text"
                    maxLength={128}
                    value={sharedVideoTitle}
                    onChange={(e) => setSharedVideoTitle(e.target.value)}
                    placeholder="Например: Обзор функций ИИSMM"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-bold text-slate-800 mb-1">
                    Общее описание для видео/альбома ({sharedVideoDescription.length} / 5 000)
                  </label>
                  <textarea
                    rows={3}
                    maxLength={5000}
                    value={sharedVideoDescription}
                    onChange={(e) => setSharedVideoDescription(e.target.value)}
                    placeholder="Описание применится сразу ко всем видео в этом посте"
                    className="w-full px-3.5 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                  />
                </div>
              </div>

              {/* Target selection */}
              <div className="space-y-2 border-t border-pink-200/80 pt-3">
                <div className="text-[14px] font-extrabold text-slate-900">
                  Куда опубликовать во ВКонтакте ({selectedTargetIds.length}):
                </div>
                {!connected || targets.length === 0 ? (
                  <p className="text-[14px] text-slate-700">
                    Привяжите профиль и сообщества ВКонтакте на странице «Каналы» (/channels).
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {targets.map((t) => {
                      const active = selectedTargetIds.includes(t.id);
                      const typeLabel = t.targetType === 'group' ? 'сообщество' : 'личная';
                      const ownerTag =
                        t.isOwn === false
                          ? ` · команда${t.ownerName ? `: ${t.ownerName}` : ''}`
                          : '';
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => toggleTarget(t.id)}
                          className={`px-3 py-1.5 rounded-xl border text-[14px] font-bold cursor-pointer text-left break-words ${
                            active
                              ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-pink-400'
                              : 'bg-white/80 text-slate-900 border-pink-300'
                          }`}
                        >
                          {t.name} ({typeLabel}{ownerTag})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={publishing || !connected || selectedTargetIds.length === 0}
                onClick={handlePublish}
                className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 disabled:opacity-55 text-white text-[15px] font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                {publishing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                <span>Опубликовать во ВКонтакте</span>
              </button>

              {results.length > 0 && (
                <div className="space-y-2">
                  {results.map((r) => (
                    <div
                      key={r.targetId}
                      className={`p-3 rounded-xl border text-[14px] font-bold break-words ${
                        r.ok
                          ? 'bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 border-sky-400 text-slate-900'
                          : 'bg-white/85 border-rose-300 text-rose-900'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="break-words">
                          {r.name}:{' '}
                          {r.deferred
                            ? `перенесено на ${r.deferredUntilLabel || 'следующее окно'} — ${r.deferredReason || 'лимит ВКонтакте'} (оповещение отправлено в личку Telegram)`
                            : r.ok
                            ? 'опубликовано'
                            : r.error || 'ошибка'}
                        </span>
                        {r.postUrl && (
                          <a
                            href={r.postUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 underline text-sky-700"
                          >
                            <span>Открыть</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Live VK Wall Preview column */}
        <div className="lg:col-span-5 min-w-0 space-y-4">
          <VkWallPreviewCard
            authorName={primaryTarget?.name || 'Стена ВКонтакте'}
            authorAvatar={primaryTarget?.avatarUrl}
            isGroup={primaryTarget?.targetType === 'group'}
            text={vkText}
            layoutMode={layoutMode}
            attachments={attachments}
            sharedVideoTitle={sharedVideoTitle}
            sharedVideoDescription={sharedVideoDescription}
            videoKindMode={videoKindMode}
            autoConvertSquare={autoConvertSquare}
          />
          <button
            type="button"
            disabled={publishing || !connected || selectedTargetIds.length === 0}
            onClick={handlePublish}
            className="w-full px-6 py-3 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 disabled:opacity-55 text-white text-[15px] font-extrabold flex items-center justify-center gap-2 cursor-pointer"
          >
            {publishing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
            <span>Опубликовать во ВКонтакте</span>
          </button>
        </div>
      </div>

      <VkReferenceImagePickerModal
        isOpen={Boolean(refModalUrl)}
        onClose={() => setRefModalUrl(null)}
        sourceImageUrl={refModalUrl || ''}
        onPersistedAndSelected={(params) => {
          if (onOpenImageBuilderWithRef) {
            onOpenImageBuilderWithRef(params);
          } else {
            setNoticeMsg(`Картинка сохранена в постоянную галерею (модель ${params.modelId}).`);
          }
        }}
      />

      <EditorBottomStatusToast
        statusMessage={
          errorMsg
            ? { type: 'error', text: errorMsg }
            : noticeMsg
            ? { type: 'success', text: noticeMsg }
            : null
        }
        onClear={() => {
          setErrorMsg(null);
          setNoticeMsg(null);
        }}
      />
    </div>
  );
};
