import React, { useState, useEffect, useRef } from 'react';
import { InlineButton } from '../types';
import { toMskInputString, fromMskInputString } from '../utils/timezones';
import { usePricingConfig } from '../hooks/usePricingConfig';
import { formatIirkyCount } from '../shared/pricingConfig';
import { computeRecruitmentDeadlinePreset } from '../shared/promoLifecycle';
import {
  embedImageInRichText,
  removeImageFromText,
  normalizeToRows
} from './folders/folder-editor/folderEditorTypes';
import { FolderTemplatesBar } from './folders/folder-editor/FolderTextTemplatesBar';
import { FolderScheduleSection } from './folders/folder-editor/FolderScheduleSection';
import { FolderPreviewTab } from './folders/folder-editor/FolderPreviewTab';
import { FolderPostsSection } from './folders/folder-editor-panels/FolderPostsSection';
import { FolderEditorModals } from './folders/folder-editor-panels/FolderEditorModals';
import {
  FolderEditorHeader,
  FolderEditorFooter
} from './folders/folder-editor-panels/FolderEditorChrome';
import {
  fetchAllFolderTemplates,
  saveFolderTemplateApi,
  enhanceFolderTextApi,
  sendFolderTestPmApi,
  triggerFolderLifecycleActionApi,
  saveFolderFormApi,
  extractInitialFolderState
} from './folders/folder-editor-panels/folderEditorActions';

export interface FolderEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  folder?: any | null;
  currentUser?: any | null;
  onSaved?: (folder: any) => void;
  onBalanceUpdated?: (newBalance: number) => void;
  onRequestDeleteFolder?: (folder: any) => void;
}

export const FolderEditorModal: React.FC<FolderEditorModalProps> = ({
  isOpen,
  onClose,
  folder,
  currentUser,
  onSaved,
  onBalanceUpdated,
  onRequestDeleteFolder
}) => {
  const { pricing } = usePricingConfig(currentUser?.id);
  const promoTextCost = pricing.promoAndFolders.promoAiText;
  const isEdit = Boolean(folder && folder.id);

  const defaultScheduledMsk = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(18, 0, 0, 0);
    return toMskInputString(d);
  };

  const [title, setTitle] = useState<string>('');
  const [categories, setCategories] = useState<string[]>(['Бизнес и стартапы']);
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);

  const [imageUrl, setImageUrl] = useState<string>('');
  const [messageFormat, setMessageFormat] = useState<'v2' | 'rich'>('rich');
  const [postText, setPostText] = useState<string>('');
  const [telegramFolderLink, setTelegramFolderLink] = useState<string>('');
  const [inlineButtons, setInlineButtons] = useState<InlineButton[][]>([]);

  const [minParticipants, setMinParticipants] = useState<number>(10);
  const [minSubscribers, setMinSubscribers] = useState<number>(0);
  const [maxParticipants, setMaxParticipants] = useState<number>(20);
  const [scheduledAt, setScheduledAt] = useState<string>(defaultScheduledMsk);
  const [recruitmentDeadlineAt, setRecruitmentDeadlineAt] = useState<string>(() =>
    toMskInputString(computeRecruitmentDeadlinePreset(fromMskInputString(defaultScheduledMsk()), 3))
  );
  const [timezone, setTimezone] = useState<string>('Europe/Moscow');
  const [rulesInstruction, setRulesInstruction] = useState<string>('48 часов в ленте, 3 часа в топе');
  const [reminderBeforeMinutes, setReminderBeforeMinutes] = useState<number>(60);
  const [botCheckBeforeMinutes, setBotCheckBeforeMinutes] = useState<number>(60);

  const [repeatPostEnabled, setRepeatPostEnabled] = useState<boolean>(false);
  const [repeatScheduledAt, setRepeatScheduledAt] = useState<string>('');
  const [repeatMessageFormat, setRepeatMessageFormat] = useState<'v2' | 'rich'>('rich');
  const [repeatImageUrl, setRepeatImageUrl] = useState<string>('');
  const [repeatPostText, setRepeatPostText] = useState<string>('');
  const [repeatInlineButtons, setRepeatInlineButtons] = useState<InlineButton[][]>([]);

  const [mediaModalState, setMediaModalState] = useState<{
    isOpen: boolean;
    target: 'main' | 'repeat';
    type: 'photo' | 'slideshow' | 'collage';
    caption?: string;
  }>({ isOpen: false, target: 'main', type: 'photo', caption: '' });

  const [mainSelectedText, setMainSelectedText] = useState<string>('');
  const [repeatSelectedText, setRepeatSelectedText] = useState<string>('');
  const [mainCaretRange, setMainCaretRange] = useState<{ start: number; end: number }>({ start: 0, end: 0 });
  const [repeatCaretRange, setRepeatCaretRange] = useState<{ start: number; end: number }>({ start: 0, end: 0 });

  const [dbPostTemplates, setDbPostTemplates] = useState<any[]>([]);
  const [imageBuilderTarget, setImageBuilderTarget] = useState<'main' | 'main_album' | 'repeat' | null>(null);

  const [isAttachmentsOpen, setIsAttachmentsOpen] = useState<boolean>(true);
  const [attachmentType, setAttachmentType] = useState<
    'none' | 'photo' | 'inline_media' | 'album' | 'video' | 'video_note' | 'audio' | 'document'
  >('none');
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [videoUrl, setVideoUrl] = useState<string>('');
  const [videoNoteUrl, setVideoNoteUrl] = useState<string>('');
  const [albumUrls, setAlbumUrls] = useState<string[]>(['', '']);
  const [audioUrls, setAudioUrls] = useState<string[]>(['']);
  const [audioFormat, setAudioFormat] = useState<'audio' | 'voice'>('audio');
  const [voiceUrl, setVoiceUrl] = useState<string>('');
  const [documentUrls, setDocumentUrls] = useState<string[]>(['']);
  const [uploadingAttachmentType, setUploadingAttachmentType] = useState<string | null>(null);
  const [isVoiceRecorderOpen, setIsVoiceRecorderOpen] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<'editor' | 'preview'>('editor');
  const [previewPostTab, setPreviewPostTab] = useState<'main' | 'repeat'>('main');
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [galleryTarget, setGalleryTarget] = useState<'main' | 'repeat'>('main');
  const [isEnhancingText, setIsEnhancingText] = useState(false);
  const [isEnhancingRepeatText, setIsEnhancingRepeatText] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [folderTemplates, setFolderTemplates] = useState<any[]>([]);
  const [textTemplates, setTextTemplates] = useState<any[]>([]);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState<boolean>(false);
  const [templateSaveType, setTemplateSaveType] = useState<'folder' | 'text'>('folder');
  const [templateSaveName, setTemplateSaveName] = useState<string>('');
  const [isSavingTemplate, setIsSavingTemplate] = useState<boolean>(false);
  const [isFolderTemplatesOpen, setIsFolderTemplatesOpen] = useState<boolean>(false);
  const [isTextTemplatesOpen, setIsTextTemplatesOpen] = useState<boolean>(false);

  const [titleAvailable, setTitleAvailable] = useState<boolean | null>(null);
  const [titleChecking, setTitleChecking] = useState<boolean>(false);
  const [recruitmentActionError, setRecruitmentActionError] = useState<string | null>(null);
  const [isRecruitmentBusy, setIsRecruitmentBusy] = useState(false);

  const titleTimerRef = useRef<any>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const insertMediaUrl = (url: string, target: 'main' | 'repeat' = 'main') => {
    if (!url || !url.trim()) return;
    const cleanUrl = url.trim();
    if (target === 'main') {
      if (messageFormat === 'v2') {
        setImageUrl(cleanUrl);
        setPhotoUrl(cleanUrl);
        setAttachmentType('photo');
        setPostText((prev) => removeImageFromText(prev, cleanUrl));
      } else {
        setImageUrl('');
        setPhotoUrl('');
        setPostText((prev) => {
          if (prev.includes(cleanUrl)) return prev;
          const snippet = `![](${cleanUrl})\n\n`;
          const { start, end } = mainCaretRange;
          if (start >= 0 && end <= prev.length && (start > 0 || end > 0)) {
            return prev.substring(0, start) + snippet + prev.substring(end);
          }
          return prev ? `${prev}\n\n${snippet.trim()}` : snippet.trim();
        });
      }
    } else {
      if (repeatMessageFormat === 'v2') {
        setRepeatImageUrl(cleanUrl);
        setRepeatPostText((prev) => removeImageFromText(prev, cleanUrl));
      } else {
        setRepeatImageUrl('');
        setRepeatPostText((prev) => {
          if (prev.includes(cleanUrl)) return prev;
          const snippet = `![](${cleanUrl})\n\n`;
          const { start, end } = repeatCaretRange;
          if (start >= 0 && end <= prev.length && (start > 0 || end > 0)) {
            return prev.substring(0, start) + snippet + prev.substring(end);
          }
          return prev ? `${prev}\n\n${snippet.trim()}` : snippet.trim();
        });
      }
    }
  };

  const openMediaConstructor = (target: 'main' | 'repeat', type: 'photo' | 'slideshow' | 'collage') => {
    let sel = (target === 'main' ? mainSelectedText : repeatSelectedText) || '';
    if (!sel) {
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLTextAreaElement || activeEl instanceof HTMLInputElement) {
        const s = activeEl.selectionStart ?? 0;
        const e = activeEl.selectionEnd ?? 0;
        if (s !== e) sel = activeEl.value.substring(Math.min(s, e), Math.max(s, e)).trim();
      }
    }
    const activeEl = document.activeElement;
    if (activeEl instanceof HTMLTextAreaElement || activeEl instanceof HTMLInputElement) {
      const s = activeEl.selectionStart ?? 0;
      const e = activeEl.selectionEnd ?? 0;
      if (target === 'main') setMainCaretRange({ start: s, end: e });
      else setRepeatCaretRange({ start: s, end: e });
    }
    setMediaModalState({ isOpen: true, target, type, caption: sel });
  };

  const handleApplyMediaBlock = (generatedCode: string) => {
    const trimmedCode = generatedCode.trim();
    if (mediaModalState.target === 'main') {
      if (mediaModalState.caption && postText.includes(mediaModalState.caption)) {
        setPostText((prev) => prev.replace(mediaModalState.caption!, trimmedCode));
      } else {
        const { start, end } = mainCaretRange;
        if (start >= 0 && end <= postText.length && (start > 0 || end > 0)) {
          setPostText((prev) => prev.substring(0, start) + trimmedCode + prev.substring(end));
        } else {
          setPostText((prev) => (prev ? `${prev}\n\n${trimmedCode}` : trimmedCode));
        }
      }
      setMessageFormat('rich');
      setImageUrl('');
      setPhotoUrl('');
    } else {
      if (mediaModalState.caption && repeatPostText.includes(mediaModalState.caption)) {
        setRepeatPostText((prev) => prev.replace(mediaModalState.caption!, trimmedCode));
      } else {
        const { start, end } = repeatCaretRange;
        if (start >= 0 && end <= repeatPostText.length && (start > 0 || end > 0)) {
          setRepeatPostText((prev) => prev.substring(0, start) + trimmedCode + prev.substring(end));
        } else {
          setRepeatPostText((prev) => (prev ? `${prev}\n\n${trimmedCode}` : trimmedCode));
        }
      }
      setRepeatMessageFormat('rich');
      setRepeatImageUrl('');
    }
    setMediaModalState((prev) => ({ ...prev, isOpen: false }));
  };

  const loadTemplates = async () => {
    try {
      const uId = currentUser?.id || '16926299042';
      const data = await fetchAllFolderTemplates(uId);
      setFolderTemplates(data.folderTemplates);
      setTextTemplates(data.textTemplates);
      setDbPostTemplates(data.dbPostTemplates);
    } catch (e) {
      console.warn('Failed to load templates:', e);
    }
  };

  const handleSaveTemplate = async () => {
    const cleanName = templateSaveName.trim();
    if (!cleanName) {
      setFeedbackMessage({ type: 'error', text: 'Пожалуйста, введите название шаблона' });
      return;
    }
    setIsSavingTemplate(true);
    try {
      const uId = currentUser?.id || '16926299042';
      await saveFolderTemplateApi({
        userId: uId,
        templateType: templateSaveType,
        name: cleanName,
        title: title || cleanName,
        categories,
        imageUrl,
        postText,
        messageFormat,
        inlineButtons,
        rulesInstruction,
        minParticipants,
        minSubscribers,
        maxParticipants,
        timezone
      });
      setFeedbackMessage({
        type: 'success',
        text: templateSaveType === 'folder'
          ? `Шаблон папки «${cleanName}» сохранён!`
          : `Шаблон текста «${cleanName}» сохранён!`
      });
      setIsTemplateModalOpen(false);
      setTemplateSaveName('');
      loadTemplates();
    } catch (e: any) {
      setFeedbackMessage({ type: 'error', text: e.message || 'Ошибка сохранения шаблона' });
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleDeleteTemplate = async (templateId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/promo-folders/templates/${templateId}`, { method: 'DELETE' });
      if (res.ok) {
        loadTemplates();
        setFeedbackMessage({ type: 'success', text: 'Шаблон удалён' });
      }
    } catch {
      setFeedbackMessage({ type: 'error', text: 'Не удалось удалить шаблон' });
    }
  };

  const handleApplyFolderTemplate = (tmpl: any) => {
    if (tmpl.title || tmpl.name) {
      setTitle(tmpl.title || tmpl.name);
      checkTitleUniqueness(tmpl.title || tmpl.name);
    }
    if (Array.isArray(tmpl.categories) && tmpl.categories.length > 0) setCategories(tmpl.categories);
    if (tmpl.image_url) setImageUrl(tmpl.image_url);
    if (tmpl.post_text) setPostText(tmpl.post_text);
    if (tmpl.message_format) setMessageFormat(tmpl.message_format);
    if (tmpl.inline_buttons) setInlineButtons(normalizeToRows(tmpl.inline_buttons));
    if (tmpl.rules_instruction) setRulesInstruction(tmpl.rules_instruction);
    if (tmpl.min_participants !== undefined) setMinParticipants(Math.max(1, Number(tmpl.min_participants) || 10));
    if (tmpl.min_subscribers !== undefined) setMinSubscribers(tmpl.min_subscribers);
    if (tmpl.max_participants !== undefined) setMaxParticipants(tmpl.max_participants);
    if (tmpl.timezone) setTimezone(tmpl.timezone);
    setIsFolderTemplatesOpen(false);
    setFeedbackMessage({ type: 'success', text: `Шаблон папки «${tmpl.name}» загружен!` });
  };

  const handleApplyTextTemplate = (tmpl: any, target: 'main' | 'repeat' = 'main', mode: 'replace' | 'append' = 'replace') => {
    const incomingText = tmpl.post_text ?? tmpl.content ?? '';
    const name = tmpl.name || tmpl.title || 'Текст';
    const fmt = tmpl.message_format || tmpl.format;
    if (target === 'main') {
      setPostText((prev) => (mode === 'append' && prev.trim() ? `${prev}\n\n${incomingText}` : incomingText));
      if (fmt) setMessageFormat(fmt as any);
    } else {
      setRepeatPostText((prev) => (mode === 'append' && prev.trim() ? `${prev}\n\n${incomingText}` : incomingText));
      if (fmt) setRepeatMessageFormat(fmt as any);
    }
    setIsTextTemplatesOpen(false);
    setFeedbackMessage({ type: 'success', text: `Шаблон «${name}» применён!` });
  };

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsCategoryDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const checkTitleUniqueness = (val: string) => {
    const clean = val.trim();
    if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
    if (!clean) {
      setTitleAvailable(null);
      return;
    }
    if (isEdit && clean.toLowerCase() === String(folder.title || '').trim().toLowerCase()) {
      setTitleAvailable(true);
      return;
    }
    setTitleChecking(true);
    titleTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/promo-folders/check-title?title=${encodeURIComponent(clean)}`);
        if (res.ok) {
          const data = await res.json();
          setTitleAvailable(Boolean(data.available));
        }
      } catch {
        setTitleAvailable(null);
      } finally {
        setTitleChecking(false);
      }
    }, 400);
  };

  useEffect(() => {
    if (!isOpen) return;
    const init = extractInitialFolderState(folder, defaultScheduledMsk());
    setTitle(init.title);
    setCategories(init.categories);
    setImageUrl(init.img);
    setPhotoUrl(init.img);
    setAttachmentType(init.loadedAttType);
    setAudioFormat(init.audioFormat);
    setAlbumUrls(init.albumUrls);
    setVideoUrl(init.videoUrl);
    setVideoNoteUrl(init.videoNoteUrl);
    setVoiceUrl(init.voiceUrl);
    setAudioUrls(init.audioUrls);
    setDocumentUrls(init.documentUrls);
    setMessageFormat(init.messageFormat);
    setPostText(init.postText);
    setTelegramFolderLink(init.telegramFolderLink);
    setMinParticipants(init.minParticipants);
    setMinSubscribers(init.minSubscribers);
    setMaxParticipants(init.maxParticipants);
    setScheduledAt(init.schedMsk);
    setRecruitmentDeadlineAt(init.recruitmentDeadlineAt);
    setTimezone(init.timezone);
    setRulesInstruction(init.rulesInstruction);
    setReminderBeforeMinutes(init.reminderBeforeMinutes);
    setBotCheckBeforeMinutes(init.botCheckBeforeMinutes);
    setRepeatPostEnabled(init.repeatPostEnabled);
    setRepeatScheduledAt(init.repeatScheduledAt);
    setRepeatImageUrl(init.repeatImageUrl);
    setRepeatPostText(init.repeatPostText);
    setRepeatMessageFormat(init.repeatMessageFormat);
    setInlineButtons(init.inlineButtons);
    setRepeatInlineButtons(init.repeatInlineButtons);
    setFeedbackMessage(null);
    setRecruitmentActionError(null);
    setActiveTab('editor');
    loadTemplates();
  }, [isOpen, folder]);

  if (!isOpen) return null;

  const handleMessageFormatChange = (newMode: 'v2' | 'rich') => {
    setMessageFormat(newMode);
    if (newMode === 'rich') {
      if (imageUrl || photoUrl) {
        const u = imageUrl || photoUrl;
        setPostText((prev) => embedImageInRichText(prev, u));
        setImageUrl('');
        setPhotoUrl('');
      }
    } else {
      const imgMatch = postText.match(/!\[.*?\]\((https?:\/\/[^\s\)]+)\)/);
      if (imgMatch) {
        setImageUrl(imgMatch[1]);
        setPhotoUrl(imgMatch[1]);
        setAttachmentType('photo');
      }
      setPostText((prev) => removeImageFromText(prev));
    }
  };

  const handleSetImageUrl = (newUrl: string) => {
    if (!newUrl) {
      setImageUrl('');
      setPhotoUrl('');
      setPostText((prev) => removeImageFromText(prev));
      return;
    }
    insertMediaUrl(newUrl, 'main');
  };

  const handleRepeatMessageFormatChange = (newMode: 'v2' | 'rich') => {
    setRepeatMessageFormat(newMode);
    if (newMode === 'rich') {
      if (repeatImageUrl) {
        setRepeatPostText((prev) => embedImageInRichText(prev, repeatImageUrl));
        setRepeatImageUrl('');
      }
    } else {
      const imgMatch = repeatPostText.match(/!\[.*?\]\((https?:\/\/[^\s\)]+)\)/);
      if (imgMatch) setRepeatImageUrl(imgMatch[1]);
      setRepeatPostText((prev) => removeImageFromText(prev));
    }
  };

  const handleSetRepeatImageUrl = (newUrl: string) => {
    if (!newUrl) {
      setRepeatImageUrl('');
      setRepeatPostText((prev) => removeImageFromText(prev));
      return;
    }
    insertMediaUrl(newUrl, 'repeat');
  };

  const handleDuplicateFromMainPost = () => {
    setRepeatPostText(postText);
    setRepeatImageUrl(imageUrl);
    setRepeatMessageFormat(messageFormat);
    setRepeatInlineButtons(JSON.parse(JSON.stringify(inlineButtons)));
    setFeedbackMessage({
      type: 'success',
      text: 'Контент скопирован из основного поста (текст, обложка, формат и инлайн-кнопки)!'
    });
  };

  const toggleCategory = (cat: string) => {
    if (categories.includes(cat)) {
      if (categories.length > 1) setCategories(categories.filter((c) => c !== cat));
    } else {
      setCategories([...categories, cat]);
    }
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>, target: 'main' | 'repeat') => {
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
        if (target === 'main') handleSetImageUrl(data.url);
        else handleSetRepeatImageUrl(data.url);
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message || 'Ошибка загрузки фото' });
    }
  };

  const handleEnhanceText = async (target: 'main' | 'repeat') => {
    const currentText = target === 'main' ? postText : repeatPostText;
    const currentFormat = target === 'main' ? messageFormat : repeatMessageFormat;
    const userBalance = Number(currentUser?.pointsBalance ?? currentUser?.balance ?? 0);
    if (userBalance < promoTextCost) {
      setFeedbackMessage({
        type: 'error',
        text: `Недостаточно ИИрок! Требуется ${formatIirkyCount(promoTextCost)}, ваш баланс: ${userBalance}.`
      });
      return;
    }
    if (target === 'main') setIsEnhancingText(true);
    else setIsEnhancingRepeatText(true);
    setFeedbackMessage(null);
    try {
      const data = await enhanceFolderTextApi({
        userId: currentUser?.id || '16926299042',
        type: 'folder_enhance',
        title: title || 'Папка каналов',
        category: categories.join(', '),
        text: currentText,
        format: currentFormat
      });
      if (data.text) {
        if (target === 'main') setPostText(data.text);
        else setRepeatPostText(data.text);
        const charged = data.costIirky !== undefined ? Number(data.costIirky) : promoTextCost;
        setFeedbackMessage({
          type: 'success',
          text: `Текст улучшен ИИ (${charged === 0 ? 'бесплатно' : `списано ${formatIirkyCount(charged)}`})!`
        });
        onBalanceUpdated?.(Math.max(0, userBalance - charged));
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message || 'Ошибка улучшения текста' });
    } finally {
      if (target === 'main') setIsEnhancingText(false);
      else setIsEnhancingRepeatText(false);
    }
  };

  const handleSendTestToSelf = async (target: 'main' | 'repeat') => {
    const tgId = currentUser?.telegram_id || currentUser?.telegramId;
    if (!tgId) {
      setFeedbackMessage({
        type: 'error',
        text: 'У вас в профиле не указан Telegram ID! Подключите Telegram в профиле для отправки тестов.'
      });
      return;
    }
    const currentText = target === 'main' ? postText : repeatPostText;
    const currentImg = target === 'main' ? imageUrl || photoUrl : repeatImageUrl;
    const currentBtns = target === 'main' ? inlineButtons : repeatInlineButtons;
    const currentFormat = target === 'main' ? messageFormat : repeatMessageFormat;
    const resolvedAttType =
      target === 'main'
        ? attachmentType === 'audio' && audioFormat === 'voice'
          ? 'voice'
          : attachmentType
        : currentImg
        ? 'photo'
        : 'none';
    const resolvedAttUrls =
      target === 'main'
        ? attachmentType === 'album'
          ? albumUrls.filter((u) => u && u.trim())
          : attachmentType === 'audio'
          ? (audioFormat === 'voice' ? [voiceUrl] : audioUrls.filter((u) => u && u.trim())).filter(Boolean)
          : attachmentType === 'document'
          ? documentUrls.filter((u) => u && u.trim())
          : attachmentType === 'video'
          ? [videoUrl].filter(Boolean)
          : attachmentType === 'video_note'
          ? [videoNoteUrl].filter(Boolean)
          : attachmentType === 'photo'
          ? [currentImg].filter(Boolean)
          : []
        : currentImg
        ? [currentImg]
        : [];

    setIsSendingTest(true);
    setFeedbackMessage(null);
    try {
      const data = await sendFolderTestPmApi({
        telegramId: tgId,
        text: currentText,
        content: currentText,
        imageUrl: currentImg,
        attachmentUrl: resolvedAttUrls[0] || currentImg || '',
        attachmentUrls: resolvedAttUrls,
        attachmentType: resolvedAttType,
        audioFormat: target === 'main' ? audioFormat : 'audio',
        inlineButtons: currentBtns,
        messageFormat: currentFormat,
        title: title || 'Папка',
        linkPreviewEnabled: true
      });
      setFeedbackMessage({
        type: 'success',
        text: data.message || 'Тестовый пост отправлен вам в личные сообщения Telegram!'
      });
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message || 'Не удалось отправить тест' });
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleLifecycleActionInModal = async (
    action: 'close-recruitment' | 'reopen-recruitment' | 'postpone-week',
    fallbackSuccess: string,
    fallbackError: string
  ) => {
    if (!folder?.id || isRecruitmentBusy) return;
    setIsRecruitmentBusy(true);
    setRecruitmentActionError(null);
    try {
      const { ok, data } = await triggerFolderLifecycleActionApi(folder.id, action, currentUser?.id);
      if (!ok) {
        setRecruitmentActionError(data.error || fallbackError);
        return;
      }
      if (action === 'postpone-week') {
        if (data.folder?.scheduled_at) setScheduledAt(toMskInputString(data.folder.scheduled_at));
        if (data.folder?.recruitment_deadline_at) setRecruitmentDeadlineAt(toMskInputString(data.folder.recruitment_deadline_at));
        if (data.folder?.repeat_scheduled_at) setRepeatScheduledAt(toMskInputString(data.folder.repeat_scheduled_at));
      }
      setFeedbackMessage({ type: 'success', text: data.message || fallbackSuccess });
      onSaved?.(data.folder || folder);
    } catch (e: any) {
      setRecruitmentActionError(e.message || fallbackError);
    } finally {
      setIsRecruitmentBusy(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFeedbackMessage({ type: 'error', text: 'Пожалуйста, введите название папки' });
      return;
    }
    if (!postText.trim()) {
      setFeedbackMessage({ type: 'error', text: 'Пожалуйста, заполните текст поста папки' });
      return;
    }
    if (isSubmitting) return;
    setIsSubmitting(true);
    setFeedbackMessage(null);

    const effectiveImageUrl = imageUrl || photoUrl || '';
    const savedAttType = attachmentType === 'audio' && audioFormat === 'voice' ? 'voice' : attachmentType;
    const savedAttUrls =
      attachmentType === 'album'
        ? albumUrls.filter((u) => u && u.trim())
        : attachmentType === 'audio'
        ? (audioFormat === 'voice' ? [voiceUrl] : audioUrls.filter((u) => u && u.trim())).filter(Boolean)
        : attachmentType === 'document'
        ? documentUrls.filter((u) => u && u.trim())
        : attachmentType === 'video'
        ? [videoUrl].filter(Boolean)
        : attachmentType === 'video_note'
        ? [videoNoteUrl].filter(Boolean)
        : attachmentType === 'photo'
        ? [effectiveImageUrl].filter(Boolean)
        : [];

    const payload = {
      userId: currentUser?.id || '16926299042',
      title: cleanTitle,
      categories,
      imageUrl: effectiveImageUrl,
      attachmentType: savedAttType,
      attachmentUrls: savedAttUrls,
      audioFormat,
      postText,
      messageFormat,
      inlineButtons,
      minParticipants: Math.max(1, Number(minParticipants) || 10),
      minSubscribers: Number(minSubscribers) || 0,
      maxParticipants: Math.max(2, Number(maxParticipants) || 20),
      scheduledAt: fromMskInputString(scheduledAt),
      recruitmentDeadlineAt: recruitmentDeadlineAt ? fromMskInputString(recruitmentDeadlineAt) : null,
      timezone: timezone || 'Europe/Moscow',
      rulesInstruction,
      telegramFolderLink: telegramFolderLink.trim(),
      reminderBeforeMinutes: Number(reminderBeforeMinutes) || 60,
      botCheckBeforeMinutes: Number(botCheckBeforeMinutes) || 60,
      repeatPostEnabled,
      repeatScheduledAt: repeatPostEnabled && repeatScheduledAt ? fromMskInputString(repeatScheduledAt) : null,
      repeatMessageFormat: repeatPostEnabled ? repeatMessageFormat : messageFormat,
      repeatImageUrl: repeatPostEnabled ? repeatImageUrl || '' : null,
      repeatAttachmentType: repeatPostEnabled && repeatImageUrl ? 'photo' : 'none',
      repeatAttachmentUrls: repeatPostEnabled && repeatImageUrl ? [repeatImageUrl] : [],
      repeatPostText: repeatPostEnabled ? repeatPostText : null,
      repeatInlineButtons: repeatPostEnabled ? repeatInlineButtons : []
    };

    try {
      const savedFolder = await saveFolderFormApi(isEdit ? folder.id : undefined, payload);
      onSaved?.(savedFolder);
      onClose();
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message || 'Ошибка сохранения папки' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const acceptedCount = Array.isArray(folder?.participants)
    ? folder.participants.filter((p: any) => p.status === 'accepted').length
    : Number(folder?.participantsCount || 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[94vh] overflow-y-auto p-4 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <FolderEditorHeader
          isEdit={isEdit}
          onClose={onClose}
          feedbackMessage={feedbackMessage}
          onClearFeedback={() => setFeedbackMessage(null)}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
        />

        <div className="space-y-6">
          {activeTab === 'editor' ? (
            <>
              <FolderTemplatesBar
                title={title}
                folderTemplates={folderTemplates}
                isFolderTemplatesOpen={isFolderTemplatesOpen}
                setIsFolderTemplatesOpen={setIsFolderTemplatesOpen}
                onApplyFolderTemplate={handleApplyFolderTemplate}
                onDeleteTemplate={handleDeleteTemplate}
                onOpenSaveFolderTemplate={() => {
                  setTemplateSaveType('folder');
                  setTemplateSaveName(title ? `Шаблон: ${title}` : 'Новый шаблон папки');
                  setIsTemplateModalOpen(true);
                }}
              />

              <FolderPostsSection
                title={title}
                setTitle={setTitle}
                titleChecking={titleChecking}
                titleAvailable={titleAvailable}
                checkTitleUniqueness={checkTitleUniqueness}
                dropdownRef={dropdownRef}
                categories={categories}
                toggleCategory={toggleCategory}
                isCategoryDropdownOpen={isCategoryDropdownOpen}
                setIsCategoryDropdownOpen={setIsCategoryDropdownOpen}
                telegramFolderLink={telegramFolderLink}
                setTelegramFolderLink={setTelegramFolderLink}
                postText={postText}
                setPostText={setPostText}
                messageFormat={messageFormat}
                handleMessageFormatChange={handleMessageFormatChange}
                setMainSelectedText={setMainSelectedText}
                inlineButtons={inlineButtons}
                setInlineButtons={setInlineButtons}
                isSendingTest={isSendingTest}
                handleSendTestToSelf={handleSendTestToSelf}
                isEnhancingText={isEnhancingText}
                handleEnhanceText={handleEnhanceText}
                isAttachmentsOpen={isAttachmentsOpen}
                setIsAttachmentsOpen={setIsAttachmentsOpen}
                attachmentType={attachmentType}
                setAttachmentType={setAttachmentType}
                imageUrl={imageUrl}
                photoUrl={photoUrl}
                setPhotoUrl={setPhotoUrl}
                videoUrl={videoUrl}
                setVideoUrl={setVideoUrl}
                videoNoteUrl={videoNoteUrl}
                setVideoNoteUrl={setVideoNoteUrl}
                albumUrls={albumUrls}
                setAlbumUrls={setAlbumUrls}
                audioUrls={audioUrls}
                setAudioUrls={setAudioUrls}
                audioFormat={audioFormat}
                setAudioFormat={setAudioFormat}
                voiceUrl={voiceUrl}
                setVoiceUrl={setVoiceUrl}
                documentUrls={documentUrls}
                setDocumentUrls={setDocumentUrls}
                uploadingAttachmentType={uploadingAttachmentType}
                setUploadingAttachmentType={setUploadingAttachmentType}
                handleSetImageUrl={handleSetImageUrl}
                handleImageFileChange={handleImageFileChange}
                onOpenGallery={(target) => {
                  setGalleryTarget(target);
                  setIsGalleryOpen(true);
                }}
                onOpenImageBuilder={(t) => setImageBuilderTarget(t)}
                onOpenMediaConstructor={openMediaConstructor}
                onOpenVoiceRecorder={() => setIsVoiceRecorderOpen(true)}
                textTemplates={textTemplates}
                dbPostTemplates={dbPostTemplates}
                isTextTemplatesOpen={isTextTemplatesOpen}
                setIsTextTemplatesOpen={setIsTextTemplatesOpen}
                handleApplyTextTemplate={handleApplyTextTemplate}
                handleDeleteTemplate={handleDeleteTemplate}
                onOpenSaveTextTemplate={() => {
                  if (!postText.trim()) {
                    setFeedbackMessage({ type: 'error', text: 'Сначала введите текст поста!' });
                    return;
                  }
                  setTemplateSaveType('text');
                  setTemplateSaveName('Шаблон: ' + (postText.trim().split('\n')[0]?.slice(0, 30) || 'Новый текст'));
                  setIsTemplateModalOpen(true);
                }}
                repeatPostEnabled={repeatPostEnabled}
                setRepeatPostEnabled={setRepeatPostEnabled}
                repeatScheduledAt={repeatScheduledAt}
                setRepeatScheduledAt={setRepeatScheduledAt}
                repeatImageUrl={repeatImageUrl}
                handleSetRepeatImageUrl={handleSetRepeatImageUrl}
                repeatPostText={repeatPostText}
                setRepeatPostText={setRepeatPostText}
                repeatMessageFormat={repeatMessageFormat}
                handleRepeatMessageFormatChange={handleRepeatMessageFormatChange}
                setRepeatSelectedText={setRepeatSelectedText}
                repeatInlineButtons={repeatInlineButtons}
                setRepeatInlineButtons={setRepeatInlineButtons}
                isEnhancingRepeatText={isEnhancingRepeatText}
                handleDuplicateFromMainPost={handleDuplicateFromMainPost}
                currentUserId={String(currentUser?.id || '16926299042')}
              />

              <FolderScheduleSection
                isEdit={isEdit}
                folderStatus={folder?.status}
                acceptedCount={acceptedCount}
                minParticipants={minParticipants}
                setMinParticipants={setMinParticipants}
                minSubscribers={minSubscribers}
                setMinSubscribers={setMinSubscribers}
                maxParticipants={maxParticipants}
                setMaxParticipants={setMaxParticipants}
                scheduledAt={scheduledAt}
                setScheduledAt={setScheduledAt}
                recruitmentDeadlineAt={recruitmentDeadlineAt}
                setRecruitmentDeadlineAt={setRecruitmentDeadlineAt}
                timezone={timezone}
                setTimezone={setTimezone}
                reminderBeforeMinutes={reminderBeforeMinutes}
                setReminderBeforeMinutes={setReminderBeforeMinutes}
                botCheckBeforeMinutes={botCheckBeforeMinutes}
                setBotCheckBeforeMinutes={setBotCheckBeforeMinutes}
                rulesInstruction={rulesInstruction}
                setRulesInstruction={setRulesInstruction}
                recruitmentActionError={recruitmentActionError}
                isRecruitmentBusy={isRecruitmentBusy}
                onCloseRecruitment={() =>
                  handleLifecycleActionInModal(
                    'close-recruitment',
                    'Набор закрыт! Список участников отправлен вам в Telegram.',
                    'Недостаточно участников для завершения набора.'
                  )
                }
                onReopenRecruitment={() =>
                  handleLifecycleActionInModal(
                    'reopen-recruitment',
                    'Набор возобновлён!',
                    'Не удалось возобновить набор'
                  )
                }
                onPostponeWeek={() =>
                  handleLifecycleActionInModal(
                    'postpone-week',
                    'Выход папки перенесён на 1 неделю вперёд!',
                    'Не удалось перенести дату'
                  )
                }
                onRequestDeleteFolder={() => {
                  if (folder && onRequestDeleteFolder) {
                    onClose();
                    onRequestDeleteFolder(folder);
                  }
                }}
              />
            </>
          ) : (
            <FolderPreviewTab
              previewPostTab={previewPostTab}
              setPreviewPostTab={setPreviewPostTab}
              repeatPostEnabled={repeatPostEnabled}
              messageFormat={messageFormat}
              repeatMessageFormat={repeatMessageFormat}
              imageUrl={imageUrl}
              repeatImageUrl={repeatImageUrl}
              postText={postText}
              repeatPostText={repeatPostText}
              inlineButtons={inlineButtons}
              repeatInlineButtons={repeatInlineButtons}
              telegramFolderLink={telegramFolderLink}
            />
          )}

          <FolderEditorFooter
            isEdit={isEdit}
            isSubmitting={isSubmitting}
            onClose={onClose}
            onSubmit={handleSubmit}
          />
        </div>
      </div>

      <FolderEditorModals
        currentUser={currentUser}
        title={title}
        categories={categories}
        messageFormat={messageFormat}
        repeatMessageFormat={repeatMessageFormat}
        photoUrl={photoUrl}
        setPhotoUrl={setPhotoUrl}
        albumUrls={albumUrls}
        setAlbumUrls={setAlbumUrls}
        setAttachmentType={setAttachmentType}
        setIsAttachmentsOpen={setIsAttachmentsOpen}
        setImageUrl={setImageUrl}
        setRepeatImageUrl={setRepeatImageUrl}
        setPostText={setPostText}
        setRepeatPostText={setRepeatPostText}
        setAudioFormat={setAudioFormat}
        setVoiceUrl={setVoiceUrl}
        isGalleryOpen={isGalleryOpen}
        setIsGalleryOpen={setIsGalleryOpen}
        galleryTarget={galleryTarget}
        handleSetImageUrl={handleSetImageUrl}
        handleSetRepeatImageUrl={handleSetRepeatImageUrl}
        isTemplateModalOpen={isTemplateModalOpen}
        setIsTemplateModalOpen={setIsTemplateModalOpen}
        templateSaveType={templateSaveType}
        templateSaveName={templateSaveName}
        setTemplateSaveName={setTemplateSaveName}
        isSavingTemplate={isSavingTemplate}
        handleSaveTemplate={handleSaveTemplate}
        mediaModalState={mediaModalState}
        setMediaModalState={setMediaModalState}
        handleApplyMediaBlock={handleApplyMediaBlock}
        isVoiceRecorderOpen={isVoiceRecorderOpen}
        setIsVoiceRecorderOpen={setIsVoiceRecorderOpen}
        imageBuilderTarget={imageBuilderTarget}
        setImageBuilderTarget={setImageBuilderTarget}
        onBalanceUpdated={onBalanceUpdated}
        setFeedbackMessage={setFeedbackMessage}
      />
    </div>
  );
};

export default FolderEditorModal;
