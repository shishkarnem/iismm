import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Square,
  Trash2,
  User as UserIcon,
  Users,
  X
} from 'lucide-react';
import { VkPublishResultRow, VkStoryConfig, VkStoryResizeMode, VkTargetItem } from './types';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import { VkInstructionModal } from './VkInstructionModal';

export interface VkTargetsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  connected: boolean;
  targets: VkTargetItem[];
  callbackUrl: string;
  onTargetsUpdated: (next: VkTargetItem[]) => void;
  onOpenAuth: () => void;
  onOpenInstruction: () => void;
}

export const VkTargetsModal: React.FC<VkTargetsModalProps> = ({
  isOpen,
  onClose,
  userId,
  connected,
  targets,
  callbackUrl,
  onTargetsUpdated,
  onOpenAuth,
  onOpenInstruction
}) => {
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [communityInput, setCommunityInput] = useState('');
  const [removingId, setRemovingId] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [showPublisher, setShowPublisher] = useState(false);
  const [pubText, setPubText] = useState('');
  const [pubMediaRaw, setPubMediaRaw] = useState('');
  const [pubVideoTitle, setPubVideoTitle] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [publishResults, setPublishResults] = useState<VkPublishResultRow[]>([]);
  const [instructionState, setInstructionState] = useState<{
    open: boolean;
    target: VkTargetItem | null;
  }>({ open: false, target: null });

  if (!isOpen || typeof document === 'undefined') return null;

  const selectedCount = targets.filter((t) => t.isSelected).length;

  const updateLocal = (id: string, patch: Partial<VkTargetItem>) => {
    onTargetsUpdated(targets.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const setAllSelected = (checked: boolean) => {
    onTargetsUpdated(targets.map((t) => ({ ...t, isSelected: checked })));
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore
    }
  };

  const handleSync = async () => {
    setErrorMsg('');
    setNoticeMsg('');
    setSyncing(true);
    try {
      const res = await fetch('/api/vk/targets/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId
        },
        body: JSON.stringify({ userId })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось обновить список сообществ');
      }
      if (Array.isArray(data.targets)) onTargetsUpdated(data.targets);
      setNoticeMsg(
        data.warning
          ? `Список обновлён (${data.syncedCount}). ${data.warning}`
          : `Список обновлён: доступно площадок — ${data.syncedCount}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка обновления списка');
    } finally {
      setSyncing(false);
    }
  };

  const handleAddCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = communityInput.trim();
    if (!raw) {
      setErrorMsg('Вставьте ссылку на сообщество ВКонтакте, короткое имя или числовой ID.');
      return;
    }
    setErrorMsg('');
    setNoticeMsg('');
    setAdding(true);
    try {
      const res = await fetch('/api/vk/targets/add-community', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId
        },
        body: JSON.stringify({ userId, community: raw })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось добавить сообщество');
      }
      if (Array.isArray(data.targets)) onTargetsUpdated(data.targets);
      setCommunityInput('');
      setNoticeMsg(`Сообщество «${data.added?.name || raw}» добавлено в список!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка добавления сообщества');
    } finally {
      setAdding(false);
    }
  };

  const handleDeleteTarget = async (targetId: string) => {
    setErrorMsg('');
    setNoticeMsg('');
    setRemovingId(targetId);
    try {
      const res = await fetch(
        `/api/vk/targets/${encodeURIComponent(targetId)}?userId=${encodeURIComponent(userId)}`,
        {
          method: 'DELETE',
          headers: { 'x-user-id': userId }
        }
      );
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось удалить сообщество');
      }
      if (Array.isArray(data.targets)) onTargetsUpdated(data.targets);
      setNoticeMsg('Сообщество удалено из списка.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка удаления сообщества');
    } finally {
      setRemovingId(null);
    }
  };

  const handleSave = async () => {
    setErrorMsg('');
    setNoticeMsg('');
    setSaving(true);
    try {
      const res = await fetch('/api/vk/targets/selection', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId
        },
        body: JSON.stringify({
          userId,
          targets: targets.map((t) => ({
            id: t.id,
            isSelected: t.isSelected,
            crosspostTgToVk: t.crosspostTgToVk,
            crosspostVkToTg: t.crosspostVkToTg,
            tgChannelId: t.tgChannelId,
            storyConfig: t.storyConfig || { enabled: false, resizeMode: 'fit_blur', durationSec: 15 },
            confirmationCode: t.targetType === 'group' ? t.confirmationCode || '' : undefined
          }))
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось сохранить настройки');
      }
      if (Array.isArray(data.targets)) onTargetsUpdated(data.targets);
      setNoticeMsg(`Настройки сохранены! Выбрано площадок для публикации: ${selectedCount}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка сохранения настроек');
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');
    setPublishResults([]);

    const selectedIds = targets.filter((t) => t.isSelected).map((t) => t.id);
    if (selectedIds.length === 0) {
      setErrorMsg('Отметьте хотя бы одну страницу или сообщество.');
      return;
    }

    const mediaUrls = pubMediaRaw
      .split(/\r?\n|,/)
      .map((s) => s.trim())
      .filter((s) => /^https?:\/\//i.test(s));

    if (!pubText.trim() && mediaUrls.length === 0) {
      setErrorMsg('Добавьте текст поста или ссылку на медиафайл.');
      return;
    }

    setPublishing(true);
    try {
      const res = await fetch('/api/vk/publish', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId
        },
        body: JSON.stringify({
          userId,
          targetIds: selectedIds,
          text: pubText,
          mediaUrls,
          videoTitle: pubVideoTitle.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Ошибка публикации во ВКонтакте');
      }
      setPublishResults(Array.isArray(data.results) ? data.results : []);
      if (data.succeeded > 0 && data.failed === 0) {
        setNoticeMsg(`Опубликовано на ${data.succeeded} площадок.`);
      } else if (data.succeeded > 0) {
        setNoticeMsg(`Опубликовано: ${data.succeeded}, с ошибкой: ${data.failed}.`);
      } else {
        setErrorMsg('Публикация не выполнена. Проверьте подробности ниже.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка отправки поста');
    } finally {
      setPublishing(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[265] flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/55 via-pink-200/55 via-orange-200/55 via-pink-200/55 to-sky-200/55 backdrop-blur-md overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="my-auto w-full max-w-2xl max-h-[88vh] flex flex-col p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/92 via-pink-100/92 via-orange-100/92 via-pink-100/92 to-sky-100/92 backdrop-blur-xl flex flex-col max-h-[calc(88vh-3px)] min-w-0 overflow-hidden">
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-pink-300/80 flex items-start justify-between gap-3 shrink-0 min-w-0">
            <div className="flex items-start gap-3 min-w-0">
              <div className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[18px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent break-words">
                  Сообщества и личная страница ВКонтакте
                </h3>
                <p className="text-[14px] text-slate-800 font-medium break-words">
                  Выбрано для публикации: {selectedCount} из {targets.length}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 cursor-pointer shrink-0"
              aria-label="Закрыть окно"
            >
              <X className="w-5 h-5 text-pink-600" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-left min-w-0">
            {errorMsg && (
              <div className="p-3.5 rounded-2xl bg-white/80 border border-rose-300 text-rose-900 text-[14px] font-bold flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="break-words">{errorMsg}</span>
              </div>
            )}
            {noticeMsg && (
              <div className="p-3.5 rounded-2xl bg-white/80 border border-pink-300 text-slate-900 text-[14px] font-bold flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-pink-600 shrink-0 mt-0.5" />
                <span className="break-words">{noticeMsg}</span>
              </div>
            )}

            {!connected ? (
              <div className="p-4 rounded-2xl bg-white/65 border border-pink-300 space-y-3">
                <p className="text-[14px] font-semibold text-slate-900 break-words">
                  Сначала привяжите свой личный профиль ВКонтакте, чтобы управлять личной страницей и сообществами.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuth();
                  }}
                  className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold cursor-pointer"
                >
                  Привязать ВКонтакте
                </button>
              </div>
            ) : (
              <>
                {/* Manual add community by link/ID */}
                <form
                  onSubmit={handleAddCommunity}
                  className="p-3.5 rounded-2xl bg-white/65 border border-pink-300/90 space-y-2.5 min-w-0"
                >
                  <div className="text-[14px] font-extrabold text-slate-900 flex items-center justify-between gap-2 flex-wrap">
                    <span>Добавить сообщество вручную (по ссылке или ID)</span>
                    <button
                      type="button"
                      onClick={() => setInstructionState({ open: true, target: null })}
                      className="px-3 py-1 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-[14px] font-bold text-slate-900 flex items-center gap-1 cursor-pointer"
                    >
                      <BookOpen className="w-4 h-4 text-orange-600" />
                      <span>Инструкция</span>
                    </button>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                    <input
                      type="text"
                      value={communityInput}
                      onChange={(e) => setCommunityInput(e.target.value)}
                      placeholder="https://vk.com/my_group или club123456"
                      className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                    />
                    <button
                      type="submit"
                      disabled={adding}
                      className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 disabled:opacity-55 text-white text-[14px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                      <span>Добавить</span>
                    </button>
                  </div>
                </form>

                {/* Toolbar controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAllSelected(true)}
                      className="px-3 py-1.5 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckSquare className="w-4 h-4 text-sky-600" />
                      <span>Выбрать все</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllSelected(false)}
                      className="px-3 py-1.5 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Square className="w-4 h-4 text-orange-500" />
                      <span>Снять все</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={handleSync}
                    className="px-3.5 py-1.5 rounded-xl bg-white/80 hover:bg-white border border-sky-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 text-sky-600 ${syncing ? 'animate-spin' : ''}`} />
                    <span>{syncing ? 'Обновляем...' : 'Обновить список'}</span>
                  </button>
                </div>

                {/* Targets list */}
                <div className="space-y-3 min-w-0">
                  {targets.map((target) => {
                    const isUser = target.targetType === 'user';
                    return (
                      <div
                        key={target.id}
                        className={`p-3.5 rounded-2xl border space-y-3 min-w-0 ${
                          target.isSelected
                            ? 'bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 border-pink-400'
                            : 'bg-white/60 border-pink-200'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={target.isSelected}
                            onChange={(e) => updateLocal(target.id, { isSelected: e.target.checked })}
                            className="mt-1 w-5 h-5 accent-pink-500 cursor-pointer shrink-0"
                            aria-label={`Выбрать ${target.name}`}
                          />
                          {target.avatarUrl ? (
                            <img
                              src={target.avatarUrl}
                              alt={target.name}
                              className="w-10 h-10 rounded-xl object-cover border border-pink-300 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shrink-0">
                              {isUser ? <UserIcon className="w-5 h-5" /> : <Users className="w-5 h-5" />}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-[15px] font-extrabold text-slate-900 break-words">
                              {target.name}
                            </div>
                            <div className="text-[14px] text-slate-700 break-words">
                              {target.role || (isUser ? 'Личная страница' : 'Сообщество')} · {target.screenName || target.ownerId}
                            </div>
                          </div>
                          {!isUser && (
                            <button
                              type="button"
                              disabled={removingId === target.id}
                              onClick={() => handleDeleteTarget(target.id)}
                              className="p-2 rounded-xl bg-white/80 hover:bg-white border border-orange-300 text-orange-600 cursor-pointer shrink-0"
                              title="Убрать сообщество из списка"
                              aria-label="Убрать сообщество"
                            >
                              {removingId === target.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Trash2 className="w-4 h-4" />
                              )}
                            </button>
                          )}
                        </div>

                        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2.5 pl-0 sm:pl-8">
                          <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={target.crosspostTgToVk}
                              onChange={(e) =>
                                updateLocal(target.id, { crosspostTgToVk: e.target.checked })
                              }
                              className="w-4 h-4 accent-sky-500 cursor-pointer shrink-0"
                            />
                            <span>Telegram → ВКонтакте</span>
                          </label>

                          {!isUser && (
                            <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={target.crosspostVkToTg}
                                onChange={(e) =>
                                  updateLocal(target.id, { crosspostVkToTg: e.target.checked })
                                }
                                className="w-4 h-4 accent-orange-500 cursor-pointer shrink-0"
                              />
                              <span>ВКонтакте → Telegram</span>
                            </label>
                          )}
                        </div>

                        {/* VK Stories auto-publish config (crossposting) */}
                        {(() => {
                          const sCfg: VkStoryConfig = target.storyConfig || {
                            enabled: false,
                            resizeMode: 'fit_blur',
                            durationSec: 15
                          };
                          return (
                            <div className="pl-0 sm:pl-8 pt-2 border-t border-pink-200/70 space-y-2 min-w-0">
                              <label className="flex items-start gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={sCfg.enabled}
                                  onChange={(e) =>
                                    updateLocal(target.id, {
                                      storyConfig: { ...sCfg, enabled: e.target.checked }
                                    })
                                  }
                                  className="mt-1 w-4 h-4 accent-pink-500 cursor-pointer shrink-0"
                                />
                                <span className="break-words">
                                  Публиковать видео/фото также в Истории ВК (9:16)
                                </span>
                              </label>
                              {sCfg.enabled && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  <div className="min-w-0">
                                    <label className="block text-[14px] font-bold text-slate-800 mb-1">
                                      Подгонка формата (9:16)
                                    </label>
                                    <GradientSelect
                                      value={sCfg.resizeMode}
                                      onChange={(val) =>
                                        updateLocal(target.id, {
                                          storyConfig: {
                                            ...sCfg,
                                            resizeMode: val as VkStoryResizeMode
                                          }
                                        })
                                      }
                                      options={[
                                        { value: 'fit_blur', label: 'По центру + размытый фон' },
                                        { value: 'fill_crop', label: 'Заполнить экран 9:16' },
                                        { value: 'fit_bars', label: 'Целиком на светлом фоне' }
                                      ]}
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <label className="block text-[14px] font-bold text-slate-800 mb-1">
                                      Длительность истории
                                    </label>
                                    <GradientSelect
                                      value={String(sCfg.durationSec || 15)}
                                      onChange={(val) =>
                                        updateLocal(target.id, {
                                          storyConfig: {
                                            ...sCfg,
                                            durationSec: Number(val) || 15
                                          }
                                        })
                                      }
                                      options={[
                                        { value: '15', label: 'До 15 сек.' },
                                        { value: '30', label: 'До 30 сек.' },
                                        { value: '45', label: 'До 45 сек.' },
                                        { value: '60', label: 'До 60 сек.' }
                                      ]}
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {isUser && target.crosspostTgToVk && (
                          <div className="pl-0 sm:pl-8 space-y-1 pt-1 border-t border-pink-200/70 min-w-0">
                            <label className="block text-[14px] font-bold text-slate-800">
                              Связанный Telegram-канал (для TG → ВК)
                            </label>
                            <input
                              type="text"
                              value={target.tgChannelId}
                              onChange={(e) =>
                                updateLocal(target.id, { tgChannelId: e.target.value })
                              }
                              placeholder="@my_channel или -1001234567890 (пусто = любой ваш канал)"
                              className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                            />
                          </div>
                        )}

                        {!isUser && (
                          <div className="pl-0 sm:pl-8 space-y-2.5 pt-1 border-t border-pink-200/70 min-w-0">
                            {(target.crosspostTgToVk || target.crosspostVkToTg) && (
                              <div className="space-y-1">
                                <label className="block text-[14px] font-bold text-slate-800">
                                  Связанный Telegram-канал (для TG → ВК и ВК → TG)
                                </label>
                                <input
                                  type="text"
                                  value={target.tgChannelId}
                                  onChange={(e) =>
                                    updateLocal(target.id, { tgChannelId: e.target.value })
                                  }
                                  placeholder="@my_channel или -1001234567890 (пусто = любой ваш канал для TG → ВК)"
                                  className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                                />
                              </div>
                            )}

                            <div className="space-y-1">
                              <label className="block text-[14px] font-bold text-slate-800">
                                Код подтверждения Callback API (строка из ВК)
                              </label>
                              <input
                                type="text"
                                value={target.confirmationCode || ''}
                                onChange={(e) =>
                                  updateLocal(target.id, { confirmationCode: e.target.value })
                                }
                                placeholder="Вставьте строку, которую должен вернуть сервер"
                                className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                              />
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-[14px] text-slate-800">
                              <span className="font-semibold break-all">
                                Адрес сервера: {callbackUrl}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy(`${target.id}_url`, callbackUrl)}
                                className="px-2.5 py-1 rounded-lg bg-white/85 hover:bg-white border border-pink-300 text-[14px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5 text-pink-600" />
                                <span>{copiedKey === `${target.id}_url` ? 'Скопировано' : 'Копировать'}</span>
                              </button>
                            </div>

                            {target.callbackSecret && (
                              <div className="flex flex-wrap items-center gap-2 text-[14px] text-slate-800">
                                <span className="font-semibold break-all">
                                  Секретный ключ: {target.callbackSecret}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(target.id, target.callbackSecret || '')}
                                  className="px-2.5 py-1 rounded-lg bg-white/85 hover:bg-white border border-pink-300 text-[14px] font-bold flex items-center gap-1 cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5 text-pink-600" />
                                  <span>{copiedKey === target.id ? 'Скопировано' : 'Копировать'}</span>
                                </button>
                              </div>
                            )}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => setInstructionState({ open: true, target })}
                                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                              >
                                <BookOpen className="w-4 h-4 shrink-0" />
                                <span>Инструкция по настройке</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Test Publisher Accordion */}
                <div className="border-t border-pink-200/80 pt-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setShowPublisher((v) => !v)}
                    className="w-full sm:w-auto px-4 py-2 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-4 h-4 text-pink-600" />
                    <span>Тестовая публикация ({selectedCount})</span>
                    {showPublisher ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>

                  {showPublisher && (
                    <form
                      onSubmit={handlePublish}
                      className="mt-3 p-3.5 rounded-2xl bg-white/65 border border-pink-300 space-y-2.5 min-w-0"
                    >
                      <textarea
                        rows={3}
                        value={pubText}
                        onChange={(e) => setPubText(e.target.value)}
                        placeholder="Текст поста (до 16 350 символов)"
                        className="w-full px-3.5 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                      />
                      <label className="flex items-center gap-1.5 text-[14px] font-bold text-slate-900">
                        <ImageIcon className="w-4 h-4 text-pink-600 shrink-0" />
                        <span>Ссылки на фото, видео или документы (до 10)</span>
                      </label>
                      <textarea
                        rows={2}
                        value={pubMediaRaw}
                        onChange={(e) => setPubMediaRaw(e.target.value)}
                        placeholder="https://example.com/photo.jpg"
                        className="w-full px-3.5 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                      />
                      <input
                        type="text"
                        value={pubVideoTitle}
                        onChange={(e) => setPubVideoTitle(e.target.value)}
                        placeholder="Название видео (необязательно)"
                        className="w-full px-3.5 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                      />
                      <button
                        type="submit"
                        disabled={publishing || selectedCount === 0}
                        className="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 disabled:opacity-55 text-white text-[14px] font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        <span>Опубликовать сейчас</span>
                      </button>

                      {publishResults.length > 0 && (
                        <div className="space-y-2 pt-1">
                          {publishResults.map((r) => (
                            <div
                              key={r.targetId}
                              className={`p-3 rounded-xl border text-[14px] font-semibold break-words ${
                                r.ok
                                  ? 'bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 border-sky-400 text-slate-900'
                                  : 'bg-white/85 border-rose-300 text-rose-900'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span>{r.name}: {r.ok ? 'опубликовано' : r.error || 'ошибка'}</span>
                                {r.postUrl && (
                                  <a
                                    href={r.postUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 underline text-sky-700 font-bold"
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
                    </form>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Footer */}
          <div className="p-4 border-t border-pink-300/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold cursor-pointer"
            >
              Закрыть
            </button>
            {connected && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 disabled:opacity-55 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>Сохранить выбор и настройки</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <VkInstructionModal
        isOpen={instructionState.open}
        onClose={() => setInstructionState({ open: false, target: null })}
        callbackUrl={callbackUrl}
        target={instructionState.target}
      />
    </div>,
    document.body
  );
};
