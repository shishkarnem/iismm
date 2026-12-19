import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import {
  X,
  Sparkles,
  Upload,
  Image as ImageIcon,
  Trash2,
  ChevronDown,
  Check,
  Eye,
  CheckCircle2,
  Layers
} from 'lucide-react';
import { PROMO_CATEGORIES, InlineButton } from '../types';
import { TelegramPostTextEditor } from './TelegramPostTextEditor';
import { InlineButtonsBuilder } from './InlineButtonsBuilder';
import { toMskInputString, fromMskInputString } from '../utils/timezones';
import { usePricingConfig } from '../hooks/usePricingConfig';
import { formatIirkyCount } from '../shared/pricingConfig';
import { toBrowserMediaProxyUrl } from '../constants/proTalkStorage';
import {
  SelectionParticipantItem,
  normalizeToRows,
  formatSelectionChannelMarkdown,
  buildUnifiedSelectionRichText
} from './folders/selection-editor/selectionEditorUtils';
import { SelectionParticipantsSection } from './folders/selection-editor/SelectionParticipantsSection';
import { SelectionParticipantModal } from './folders/selection-editor/SelectionParticipantModal';
import { SelectionPreviewTab } from './folders/selection-editor/SelectionPreviewTab';
import {
  SelectionScheduleFooter,
  SelectionAuxModals
} from './folders/selection-editor/SelectionFormExtras';

export type { SelectionParticipantItem };
export { formatSelectionChannelMarkdown, buildUnifiedSelectionRichText };

export interface SelectionEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  selection?: any | null;
  currentUser?: any | null;
  onSaved: () => void;
  onBalanceUpdated?: (newBalance: number) => void;
}

export const SelectionEditorModal: React.FC<SelectionEditorModalProps> = ({
  isOpen,
  onClose,
  selection,
  currentUser,
  onSaved,
  onBalanceUpdated
}) => {
  const { pricing } = usePricingConfig(currentUser?.id);
  const promoTextCost = pricing.promoAndFolders.promoAiText;
  const isEdit = Boolean(selection && selection.id);

  const [title, setTitle] = useState<string>(selection?.title || '');
  const [headerTitle, setHeaderTitle] = useState<string>(
    selection?.header_title || selection?.headerTitle || 'Подборка авторских каналов'
  );
  const [headerSubtitle, setHeaderSubtitle] = useState<string>(
    selection?.header_subtitle || selection?.headerSubtitle || ''
  );
  const [categories, setCategories] = useState<string[]>(() => {
    let parsed: string[] = [];
    if (selection?.categories) {
      if (Array.isArray(selection.categories)) parsed = selection.categories;
      else {
        try {
          parsed = JSON.parse(selection.categories);
        } catch {}
      }
    }
    return parsed.length > 0 ? parsed : ['Бизнес и стартапы'];
  });
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);

  const [imageUrl, setImageUrl] = useState<string>(selection?.image_url || selection?.imageUrl || '');
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [isChannelGalleryOpen, setIsChannelGalleryOpen] = useState(false);
  const [isLoadingChannelAvatar, setIsLoadingChannelAvatar] = useState(false);

  const [mediaModalState, setMediaModalState] = useState<{
    isOpen: boolean;
    type: 'photo' | 'slideshow' | 'collage';
    target: 'cover' | 'channel' | 'text';
  }>({
    isOpen: false,
    type: 'photo',
    target: 'text'
  });

  const [postText, setPostText] = useState<string>(selection?.post_text || selection?.postText || '');
  const [isEnhancingText, setIsEnhancingText] = useState(false);

  const [inlineButtons, setInlineButtons] = useState<InlineButton[][]>(() =>
    normalizeToRows(selection?.inline_buttons || selection?.inlineButtons)
  );

  const [participants, setParticipants] = useState<SelectionParticipantItem[]>(() => {
    if (selection?.channels && Array.isArray(selection.channels)) {
      return selection.channels.map((c: any) => ({
        id: c.id || `chan_${Date.now()}_${Math.random()}`,
        channel_id: c.channel_id,
        channel_name: c.channel_name || c.name || 'Канал',
        channel_username: c.channel_username || c.username || '',
        channel_avatar_url: c.channel_avatar_url || c.avatar_url || c.photoUrl || '',
        promo_text: c.promo_text || c.bio || '',
        subscribers_count: c.subscribers_initial || c.subscribers_count || 0,
        status: c.status || 'active'
      }));
    }
    return [];
  });

  const [editingChannel, setEditingChannel] = useState<SelectionParticipantItem | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [isAddingNewChannel, setIsAddingNewChannel] = useState(false);

  const [minParticipants, setMinParticipants] = useState<number>(
    Math.min(50, Math.max(1, Number(selection?.min_participants ?? selection?.minParticipants ?? 5)))
  );
  const [minSubscribers, setMinSubscribers] = useState<number>(
    Number(selection?.min_subscribers ?? selection?.minSubscribers ?? 0)
  );
  const [maxParticipants, setMaxParticipants] = useState<number>(
    Math.min(50, Math.max(2, Number(selection?.max_participants ?? selection?.maxParticipants ?? 10)))
  );
  const [scheduledAt, setScheduledAt] = useState<string>(() => {
    if (selection?.scheduled_at || selection?.scheduledAt) {
      return toMskInputString(selection.scheduled_at || selection.scheduledAt);
    }
    const defaultDate = new Date();
    defaultDate.setDate(defaultDate.getDate() + 2);
    defaultDate.setHours(18, 0, 0, 0);
    return toMskInputString(defaultDate);
  });
  const [rules, setRules] = useState<string>(
    selection?.rules || '24 часа в ленте, 2 часа в топе без перекрытия'
  );

  const [activeTab, setActiveTab] = useState<'editor' | 'preview'>('editor');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [imageBuilderTarget, setImageBuilderTarget] = useState<'cover' | 'channel' | null>(null);

  useEffect(() => {
    if (isOpen && selection?.id) {
      fetch(`/api/promo-selections/${selection.id}`)
        .then((res) => res.json())
        .then(async (data) => {
          if (data.success && data.selection) {
            const sel = data.selection;
            if (sel.min_participants !== undefined) {
              setMinParticipants(Math.min(50, Math.max(1, Number(sel.min_participants) || 5)));
            }
            if (sel.channels && Array.isArray(sel.channels)) {
              const mapped: SelectionParticipantItem[] = sel.channels.map((c: any) => ({
                id: c.id || `chan_${Date.now()}_${Math.random()}`,
                channel_id: c.channel_id,
                channel_name: c.channel_name || c.name || 'Канал',
                channel_username: c.channel_username || c.username || '',
                channel_avatar_url: c.channel_avatar_url || c.avatar_url || c.photoUrl || '',
                promo_text: c.promo_text || c.bio || '',
                subscribers_count: c.subscribers_initial || c.subscribers_count || 0,
                status: c.status || 'active'
              }));

              const resolved = await Promise.all(
                mapped.map(async (c) => {
                  const curAvatar = (c.channel_avatar_url || '').trim();
                  const cleanU = (c.channel_username || c.channel_name || '').replace(/^@/, '');
                  if (cleanU && (!curAvatar.startsWith('https://file.pro-talk.ru/tgf/') || curAvatar.includes('/channel-avatar/'))) {
                    try {
                      const r = await fetch(`/api/channel-avatar-url/${encodeURIComponent(cleanU)}?fallback=${encodeURIComponent(curAvatar)}`);
                      const d = await r.json();
                      if (d.url && d.url.startsWith('https://file.pro-talk.ru/tgf/')) {
                        return { ...c, channel_avatar_url: d.url };
                      }
                    } catch {}
                  }
                  return c;
                })
              );

              setParticipants(resolved);

              setPostText((prev) => {
                let updated = prev;
                resolved.forEach((rc) => {
                  const cleanU = rc.channel_username?.replace(/^@/, '');
                  if (cleanU && rc.channel_avatar_url) {
                    updated = updated.replace(
                      new RegExp(`!\\[\\]\\([^\\)]*channel-avatar\\/${cleanU}[^\\)]*\\)`, 'g'),
                      `![](${rc.channel_avatar_url})`
                    );
                  }
                });

                if (!updated || !updated.trim()) {
                  return buildUnifiedSelectionRichText({
                    imageUrl: sel.image_url || imageUrl,
                    headerTitle: sel.header_title || headerTitle,
                    headerSubtitle: sel.header_subtitle || headerSubtitle,
                    channels: resolved
                  });
                }
                return updated;
              });
            }
          }
        })
        .catch((err) => console.error('[SelectionEditorModal] Error fetching channels from DB:', err));
    }
  }, [isOpen, selection?.id]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !mediaModalState.isOpen && !isGalleryOpen && !editingChannel) {
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'auto';
    };
  }, [isOpen, mediaModalState.isOpen, isGalleryOpen, editingChannel, onClose]);

  if (!isOpen) return null;

  const handleApplyMediaBlock = (generatedCode: string) => {
    if (mediaModalState.target === 'cover') {
      const match = generatedCode.match(/\((.*?)\)/);
      if (match && match[1]) setImageUrl(match[1]);
      setPostText((prev) => (prev ? `${generatedCode}\n\n${prev}` : generatedCode));
    } else if (mediaModalState.target === 'channel' && editingChannel) {
      const match = generatedCode.match(/\((.*?)\)/);
      const url = match && match[1] ? match[1] : generatedCode;
      setEditingChannel({ ...editingChannel, channel_avatar_url: url });
    } else {
      setPostText((prev) => (prev ? `${prev}\n\n${generatedCode}` : generatedCode));
    }
    setMediaModalState((prev) => ({ ...prev, isOpen: false }));
  };

  const toggleCategory = (cat: string) => {
    if (categories.includes(cat)) {
      if (categories.length > 1) setCategories(categories.filter((c) => c !== cat));
    } else {
      setCategories([...categories, cat]);
    }
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    formData.append('userId', String(currentUser?.id || currentUser?.telegramId || '16926299042'));

    try {
      const res = await fetch('/api/upload', { method: 'POST', body: formData });
      if (!res.ok) throw new Error('Ошибка загрузки файла');
      const data = await res.json();
      if (data.url) {
        setImageUrl(data.url);
        setPostText((prev) => {
          const md = `![](${data.url})`;
          if (prev.includes(data.url)) return prev;
          return prev ? `${md}\n\n${prev}` : md;
        });
        setFeedbackMessage({ type: 'success', text: 'Обложка подборки загружена и добавлена в текст Rich-поста!' });
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message || 'Ошибка загрузки фото' });
    }
  };

  const handleEnhanceText = async () => {
    const userBalance = Number(currentUser?.pointsBalance ?? currentUser?.balance ?? 0);
    if (userBalance < promoTextCost) {
      setFeedbackMessage({
        type: 'error',
        text: `Недостаточно ИИрок для улучшения текста! Требуется ${formatIirkyCount(promoTextCost)}, ваш баланс: ${userBalance}.`
      });
      return;
    }

    setIsEnhancingText(true);
    setFeedbackMessage(null);

    try {
      const res = await fetch('/api/promo/generate-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser?.id || '16926299042',
          type: 'selection_enhance',
          title: headerTitle || title || 'Подборка каналов',
          category: categories.join(', '),
          text: postText || headerSubtitle,
          format: 'rich'
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ошибка улучшения текста');
      if (data.text) {
        setPostText(data.text);
        const charged = data.costIirky !== undefined ? Number(data.costIirky) : promoTextCost;
        setFeedbackMessage({
          type: 'success',
          text: `Текст подборки улучшен ИИ (${charged === 0 ? 'бесплатно' : `списано ${formatIirkyCount(charged)}`})!`
        });
        onBalanceUpdated?.(Math.max(0, userBalance - charged));
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message || 'Ошибка улучшения текста' });
    } finally {
      setIsEnhancingText(false);
    }
  };

  const handleInsertChannelBlockToText = (channel: SelectionParticipantItem) => {
    const formatted = formatSelectionChannelMarkdown(channel);
    setPostText((prev) => (prev ? `${prev}\n\n${formatted}` : formatted));
    setFeedbackMessage({ type: 'success', text: `Блок канала «${channel.channel_name}» добавлен в текст подборки!` });
  };

  const handleAssembleFullPost = () => {
    const cappedCount = Math.min(50, participants.length);
    const assembled = buildUnifiedSelectionRichText({
      imageUrl,
      headerTitle,
      headerSubtitle,
      channels: participants
    });
    setPostText(assembled);
    setFeedbackMessage({
      type: participants.length > 50 ? 'info' : 'success',
      text:
        participants.length > 50
          ? `Текст собран для первых 50 из ${participants.length} каналов (лимит Telegram Rich — 50 вложений).`
          : `Текст подборки успешно собран: обложка, заголовок, подзаголовок и ${cappedCount} каналов!`
    });
  };

  const handleOpenEditParticipant = (channel: SelectionParticipantItem, index: number) => {
    setEditingChannel({ ...channel });
    setEditingIndex(index);
    setIsAddingNewChannel(false);
  };

  const handleOpenAddNewParticipant = () => {
    if (participants.length >= 50) {
      setFeedbackMessage({
        type: 'error',
        text: 'Достигнут максимум 50 каналов в подборке (ограничение Telegram Rich: до 50 вложений в посте).'
      });
      return;
    }
    setEditingChannel({
      id: `chan_${Date.now()}_${Math.random()}`,
      channel_name: '',
      channel_username: '',
      channel_avatar_url: '',
      promo_text: '',
      subscribers_count: 0,
      status: 'active'
    });
    setEditingIndex(null);
    setIsAddingNewChannel(true);
  };

  const handleFetchChannelAvatarFromTelegram = async (usernameOverride?: string) => {
    const rawU = usernameOverride || editingChannel?.channel_username || '';
    const cleanU = rawU.replace(/^@/, '').trim();
    if (!cleanU) {
      setFeedbackMessage({ type: 'error', text: 'Сначала укажите юзернейм канала' });
      return;
    }
    setIsLoadingChannelAvatar(true);
    try {
      const res = await fetch(`/api/channel-avatar-url/${encodeURIComponent(cleanU)}`);
      const data = await res.json();
      if (data.url && data.url.startsWith('https://file.pro-talk.ru/tgf/')) {
        if (editingChannel) {
          setEditingChannel((prev) => (prev ? { ...prev, channel_avatar_url: data.url } : null));
        }
        setFeedbackMessage({ type: 'success', text: 'Аватар канала успешно синхронизирован в галерею!' });
      } else {
        setFeedbackMessage({ type: 'info', text: 'У канала нет открытого фото в Telegram или канал приватный' });
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message || 'Ошибка загрузки аватара' });
    } finally {
      setIsLoadingChannelAvatar(false);
    }
  };

  const handleSaveParticipant = async () => {
    if (!editingChannel) return;
    if (!editingChannel.channel_name.trim()) {
      setFeedbackMessage({ type: 'error', text: 'Укажите название канала' });
      return;
    }
    if (editingChannel.promo_text.length > 200) {
      setFeedbackMessage({ type: 'error', text: 'Описание канала не должно превышать 200 символов' });
      return;
    }

    const channelToSave = { ...editingChannel };
    const curAvatar = (channelToSave.channel_avatar_url || '').trim();
    const cleanU = (channelToSave.channel_username || channelToSave.channel_name || '').replace(/^@/, '');
    if (cleanU && (!curAvatar.startsWith('https://file.pro-talk.ru/tgf/') || curAvatar.includes('/channel-avatar/'))) {
      try {
        const r = await fetch(`/api/channel-avatar-url/${encodeURIComponent(cleanU)}?fallback=${encodeURIComponent(curAvatar)}`);
        const d = await r.json();
        if (d.url && d.url.startsWith('https://file.pro-talk.ru/tgf/')) {
          channelToSave.channel_avatar_url = d.url;
        }
      } catch {}
    }

    let updatedList: SelectionParticipantItem[] = [];
    if (isAddingNewChannel) {
      updatedList = [...participants, channelToSave];
      setParticipants(updatedList);
      setFeedbackMessage({ type: 'success', text: `Канал «${channelToSave.channel_name}» добавлен в список участников!` });
    } else if (editingIndex !== null) {
      updatedList = [...participants];
      updatedList[editingIndex] = channelToSave;
      setParticipants(updatedList);
      setFeedbackMessage({ type: 'success', text: `Канал «${channelToSave.channel_name}» успешно обновлен!` });
    }

    setPostText((prev) => {
      const channelMd = formatSelectionChannelMarkdown(channelToSave);
      if (!prev || !prev.trim()) {
        return buildUnifiedSelectionRichText({
          imageUrl,
          headerTitle,
          headerSubtitle,
          channels: updatedList
        });
      }
      if (!prev.includes(channelToSave.channel_name)) {
        return `${prev}\n\n${channelMd}`;
      }
      const escapedName = channelToSave.channel_name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`##\\s*\\[${escapedName}\\]\\([^\\)]*\\)[\\s\\S]*?(?=(?:##\\s*\\[|$))`, 'i');
      if (regex.test(prev)) {
        return prev.replace(regex, channelMd + '\n\n').trim();
      }
      return prev;
    });

    setEditingChannel(null);
    setEditingIndex(null);
    setIsAddingNewChannel(false);
  };

  const handleRemoveParticipant = (index: number) => {
    setParticipants((prev) => prev.filter((_, i) => i !== index));
    setFeedbackMessage({ type: 'info', text: 'Канал удален из списка участников подборки' });
  };

  const handleSendTestToSelf = async () => {
    const tgId = currentUser?.telegram_id || currentUser?.telegramId || '169262990';
    setIsSendingTest(true);
    setFeedbackMessage(null);

    try {
      const res = await fetch('/api/promo-selections/test-send-pm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telegramId: tgId,
          selectionId: selection?.id,
          title: title || 'Подборка',
          headerTitle: headerTitle || title || 'Подборка каналов',
          headerSubtitle,
          postText,
          imageUrl,
          inlineButtons,
          rules,
          messageFormat: 'rich'
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ошибка отправки теста');
      setFeedbackMessage({
        type: 'success',
        text: 'Тестовый Rich-пост подборки успешно отправлен вам в Telegram!'
      });
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message || 'Ошибка отправки теста в Telegram' });
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFeedbackMessage({ type: 'error', text: 'Пожалуйста, укажите название подборки' });
      return;
    }
    if (!headerTitle.trim()) {
      setFeedbackMessage({ type: 'error', text: 'Пожалуйста, заполните главный заголовок Rich-поста' });
      return;
    }
    if (!scheduledAt) {
      setFeedbackMessage({ type: 'error', text: 'Пожалуйста, выберите дату и время публикации' });
      return;
    }

    setIsSubmitting(true);
    setFeedbackMessage(null);

    const effectivePostText =
      postText && postText.trim()
        ? postText
        : buildUnifiedSelectionRichText({
            imageUrl,
            headerTitle,
            headerSubtitle,
            channels: participants
          });

    const payload: Record<string, any> = {
      authorId: currentUser?.id || '16926299042',
      authorTelegramId: currentUser?.telegram_id || currentUser?.telegramId || '169262990',
      authorUsername: currentUser?.username || '',
      authorName: currentUser?.name || 'Организатор',
      title: cleanTitle,
      categories,
      minParticipants: Math.max(1, Number(minParticipants) || 5),
      minSubscribers: Number(minSubscribers) || 0,
      maxParticipants: Math.min(50, Math.max(2, Number(maxParticipants) || 10)),
      scheduledAt: fromMskInputString(scheduledAt),
      headerTitle: headerTitle.trim(),
      headerSubtitle: headerSubtitle.trim(),
      rules: rules.trim(),
      imageUrl,
      postText: effectivePostText,
      messageFormat: 'rich',
      inlineButtons,
      channels: participants
    };

    if (isEdit && selection?.status) {
      payload.status = selection.status;
    }

    try {
      const endpoint = isEdit ? `/api/promo-selections/${selection.id}` : '/api/promo-selections';
      const method = isEdit ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ошибка сохранения подборки');

      setFeedbackMessage({
        type: 'success',
        text: isEdit ? 'Подборка успешно обновлена!' : 'Подборка успешно создана и открыта для набора каналов!'
      });
      setTimeout(() => {
        onSaved();
        onClose();
      }, 600);
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message || 'Ошибка сохранения подборки' });
    } finally {
      setIsSubmitting(false);
    }
  };

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[94vh] flex flex-col rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300/80 shadow-2xl overflow-hidden text-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* HEADER */}
        <div className="p-4 sm:p-5 border-b border-pink-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white/70 backdrop-blur-sm">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white flex items-center justify-center font-bold shrink-0 shadow-2xs">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent break-words">
                {isEdit ? `Редактирование подборки: ${selection?.title || ''}` : 'Конструктор подборки Rich с аватарами каналов'}
              </h2>
              <p className="text-[14px] text-slate-600 break-words">
                Настройка Rich-поста, аватаров участников, инлайн-кнопок и графика
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
            <div className="flex rounded-2xl bg-white/80 p-1 border border-pink-200 shadow-2xs">
              <button
                type="button"
                onClick={() => setActiveTab('editor')}
                className={`px-3 py-1.5 rounded-xl text-[14px] font-bold transition-all cursor-pointer ${
                  activeTab === 'editor'
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                Конструктор
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`px-3 py-1.5 rounded-xl text-[14px] font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  activeTab === 'preview'
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Eye className="w-4 h-4" />
                <span>Предпросмотр</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-white/80 cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* FEEDBACK BANNER */}
        {feedbackMessage && (
          <div
            className={`px-4 py-2.5 text-[14px] font-semibold flex items-center justify-between gap-2 border-b transition-all ${
              feedbackMessage.type === 'success'
                ? 'bg-sky-50/90 text-sky-900 border-sky-200'
                : feedbackMessage.type === 'error'
                ? 'bg-rose-50/90 text-rose-900 border-rose-200'
                : 'bg-orange-50/90 text-orange-900 border-orange-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {feedbackMessage.type === 'success' && <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />}
              <span className="break-words">{feedbackMessage.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedbackMessage(null)}
              className="text-slate-500 hover:text-slate-800 p-1 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* MAIN BODY */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {activeTab === 'editor' ? (
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* SECTION 1 */}
              <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-sky-400/15 via-pink-400/15 via-orange-400/15 via-pink-400/15 to-sky-400/15 backdrop-blur-md border border-pink-200/80 space-y-4 shadow-2xs relative z-30">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[14px] font-bold text-slate-800 block mb-1.5">
                      Название подборки *
                    </label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Например: Эксперты бизнеса и маркетинга"
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border border-pink-200 text-slate-900 font-medium text-[14px] focus:outline-none focus:ring-2 focus:ring-pink-300"
                    />
                  </div>

                  <div>
                    <label className="text-[14px] font-bold text-slate-800 block mb-1.5">
                      Главный заголовок Rich-поста *
                    </label>
                    <input
                      type="text"
                      required
                      value={headerTitle}
                      onChange={(e) => setHeaderTitle(e.target.value)}
                      placeholder="Например: 🌟 Топ-каналы для предпринимателей"
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border border-pink-200 text-slate-900 font-medium text-[14px] focus:outline-none focus:ring-2 focus:ring-pink-300"
                    />
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="p-3.5 rounded-2xl bg-white/80 border border-pink-200/80 space-y-2">
                    <TelegramPostTextEditor
                      text={headerSubtitle}
                      onChange={setHeaderSubtitle}
                      formatMode="rich"
                      onFormatModeChange={() => {}}
                      showModeSwitch={false}
                      label="Подзаголовок / вводная часть (полноценный Rich-редактор)"
                      placeholder="Вводный абзац перед списком каналов: ключевые преимущества, призыв подписаться, ссылки..."
                      minRows={3}
                    />
                  </div>

                  <div className="relative z-40">
                    <label className="text-[14px] font-bold text-slate-800 block mb-1.5">
                      Тематические категории подборки (мультивыбор)
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {categories.map((cat) => (
                        <span
                          key={cat}
                          className="px-3 py-1 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white font-bold text-[14px] shadow-2xs inline-flex items-center gap-1.5"
                        >
                          <span>{cat}</span>
                          {categories.length > 1 && (
                            <button
                              type="button"
                              onClick={() => toggleCategory(cat)}
                              className="text-white/80 hover:text-white cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </span>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsCategoryDropdownOpen(!isCategoryDropdownOpen)}
                      className="w-full bg-white/90 border border-pink-200 rounded-2xl px-4 py-2.5 text-[14px] text-slate-800 font-medium flex items-center justify-between shadow-2xs cursor-pointer hover:border-pink-300"
                    >
                      <span>Выбрать категории из списка ({categories.length} выбрано)</span>
                      <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform ${isCategoryDropdownOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {isCategoryDropdownOpen && (
                      <div className="absolute top-full left-0 right-0 mt-1 p-2 rounded-2xl bg-white/95 backdrop-blur-md border border-pink-300 shadow-2xl z-50 max-h-56 overflow-y-auto space-y-1">
                        {PROMO_CATEGORIES.map((cat) => {
                          const isSelected = categories.includes(cat);
                          return (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => toggleCategory(cat)}
                              className={`w-full text-left px-3 py-2 rounded-xl text-[14px] font-bold flex items-center justify-between cursor-pointer transition-all ${
                                isSelected
                                  ? 'bg-gradient-to-r from-sky-400/20 via-pink-500/20 to-orange-400/20 text-slate-900 border border-pink-300'
                                  : 'text-slate-700 hover:bg-pink-50/60'
                              }`}
                            >
                              <span>{cat}</span>
                              {isSelected && <Check className="w-4 h-4 text-pink-600 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* SECTION 2: MEDIA CONSTRUCTOR */}
              <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-sky-400/15 via-pink-400/15 via-orange-400/15 via-pink-400/15 to-sky-400/15 backdrop-blur-md border border-pink-200/80 space-y-4 shadow-2xs relative z-10">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-pink-200/70 pb-2">
                  <div className="flex items-center gap-2">
                    <ImageIcon className="w-4 h-4 text-pink-600 shrink-0" />
                    <span className="text-[14px] font-bold text-slate-900">
                      Обложка и медиа-конструктор подборки
                    </span>
                  </div>
                  <span className="text-[14px] font-bold text-pink-800 bg-white/80 px-2.5 py-0.5 rounded-xl border border-pink-200 self-start sm:self-auto">
                    Формат: Rich Markdown
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3.5 py-2 rounded-2xl bg-white/90 border border-pink-200 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs hover:bg-white transition-all">
                    <Upload className="w-4 h-4 text-pink-600" />
                    <span>Загрузить фото</span>
                    <input type="file" accept="image/*" onChange={handleImageFileChange} className="hidden" />
                  </label>

                  <button
                    type="button"
                    onClick={() => setIsGalleryOpen(true)}
                    className="px-3.5 py-2 rounded-2xl bg-white/90 border border-pink-200 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs hover:bg-white transition-all"
                  >
                    <ImageIcon className="w-4 h-4 text-pink-600" />
                    <span>Из галереи</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setImageBuilderTarget('cover')}
                    className="px-3.5 py-2 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs hover:opacity-95 transition-all"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Генерация картинки</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMediaModalState({ isOpen: true, type: 'photo', target: 'text' })}
                    className="px-3.5 py-2 rounded-2xl bg-white/90 border border-pink-200 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs hover:bg-white transition-all"
                  >
                    <ImageIcon className="w-4 h-4 text-sky-600" />
                    <span>+ Картинка</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMediaModalState({ isOpen: true, type: 'slideshow', target: 'text' })}
                    className="px-3.5 py-2 rounded-2xl bg-white/90 border border-pink-200 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs hover:bg-white transition-all"
                  >
                    <ImageIcon className="w-4 h-4 text-orange-600" />
                    <span>+ Карусель</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMediaModalState({ isOpen: true, type: 'collage', target: 'text' })}
                    className="px-3.5 py-2 rounded-2xl bg-white/90 border border-pink-200 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs hover:bg-white transition-all"
                  >
                    <ImageIcon className="w-4 h-4 text-pink-600" />
                    <span>+ Коллаж</span>
                  </button>
                </div>

                {imageUrl && (
                  <div className="mt-2 p-2 rounded-2xl bg-white/80 border border-pink-200/80 relative inline-block">
                    <img
                      src={toBrowserMediaProxyUrl(imageUrl) || imageUrl}
                      alt="Обложка подборки"
                      className="max-h-56 w-auto max-w-full rounded-xl object-contain mx-auto shadow-2xs"
                    />
                    <button
                      type="button"
                      onClick={() => setImageUrl('')}
                      className="absolute top-3 right-3 p-1.5 rounded-xl bg-white/90 text-rose-500 hover:text-rose-700 shadow-2xs cursor-pointer"
                      title="Удалить обложку"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* SECTION 3: PARTICIPANTS */}
              <SelectionParticipantsSection
                participants={participants}
                onOpenAddNew={handleOpenAddNewParticipant}
                onAssembleFullPost={handleAssembleFullPost}
                onInsertBlock={handleInsertChannelBlockToText}
                onOpenEdit={handleOpenEditParticipant}
                onRemove={handleRemoveParticipant}
              />

              {/* SECTION 4: TEXT EDITOR */}
              <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-sky-400/15 via-pink-400/15 via-orange-400/15 via-pink-400/15 to-sky-400/15 backdrop-blur-md border border-pink-200/80 space-y-3 shadow-2xs">
                <TelegramPostTextEditor
                  text={postText}
                  onChange={setPostText}
                  formatMode="rich"
                  onFormatModeChange={() => {}}
                  showModeSwitch={false}
                  label="Основной текст подборки (Rich markdown)"
                  placeholder="Вставьте блоки участников подборки, введение и призыв к подписке..."
                  minRows={8}
                  onAIEnhance={handleEnhanceText}
                  isEnhancing={isEnhancingText}
                />
              </div>

              {/* SECTION 5: INLINE BUTTONS */}
              <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-sky-400/15 via-pink-400/15 via-orange-400/15 via-pink-400/15 to-sky-400/15 backdrop-blur-md border border-pink-200/80 space-y-3 shadow-2xs">
                <InlineButtonsBuilder
                  buttons={inlineButtons}
                  onChange={setInlineButtons}
                  label="Инлайн-кнопки подборки (ряды и строки)"
                />
              </div>

              {/* SECTION 6: CONDITIONS, SCHEDULING & ACTIONS */}
              <SelectionScheduleFooter
                isEdit={isEdit}
                minParticipants={minParticipants}
                setMinParticipants={setMinParticipants}
                maxParticipants={maxParticipants}
                setMaxParticipants={setMaxParticipants}
                minSubscribers={minSubscribers}
                setMinSubscribers={setMinSubscribers}
                scheduledAt={scheduledAt}
                setScheduledAt={setScheduledAt}
                rules={rules}
                setRules={setRules}
                isSendingTest={isSendingTest}
                isSubmitting={isSubmitting}
                onSendTest={handleSendTestToSelf}
                onClose={onClose}
              />
            </form>
          ) : (
            <SelectionPreviewTab
              imageUrl={imageUrl}
              headerTitle={headerTitle}
              title={title}
              headerSubtitle={headerSubtitle}
              postText={postText}
              inlineButtons={inlineButtons}
            />
          )}
        </div>
      </div>

      <SelectionParticipantModal
        editingChannel={editingChannel}
        setEditingChannel={setEditingChannel}
        isAddingNewChannel={isAddingNewChannel}
        isLoadingChannelAvatar={isLoadingChannelAvatar}
        onClose={() => {
          setEditingChannel(null);
          setEditingIndex(null);
          setIsAddingNewChannel(false);
        }}
        onFetchAvatar={handleFetchChannelAvatarFromTelegram}
        onOpenChannelGallery={() => setIsChannelGalleryOpen(true)}
        onOpenSlideshow={() => setMediaModalState({ isOpen: true, type: 'slideshow', target: 'channel' })}
        onOpenImageBuilder={() => setImageBuilderTarget('channel')}
        onSave={handleSaveParticipant}
      />

      <SelectionAuxModals
        currentUser={currentUser}
        categories={categories}
        headerTitle={headerTitle}
        imageUrl={imageUrl}
        setImageUrl={setImageUrl}
        setPostText={setPostText}
        editingChannel={editingChannel}
        setEditingChannel={setEditingChannel}
        isGalleryOpen={isGalleryOpen}
        setIsGalleryOpen={setIsGalleryOpen}
        isChannelGalleryOpen={isChannelGalleryOpen}
        setIsChannelGalleryOpen={setIsChannelGalleryOpen}
        mediaModalState={mediaModalState}
        setMediaModalState={setMediaModalState}
        onApplyMediaBlock={handleApplyMediaBlock}
        imageBuilderTarget={imageBuilderTarget}
        setImageBuilderTarget={setImageBuilderTarget}
        onBalanceUpdated={onBalanceUpdated}
        setFeedbackMessage={setFeedbackMessage}
      />
    </div>,
    document.body
  );
};

export default SelectionEditorModal;
