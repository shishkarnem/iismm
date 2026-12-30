import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileEdit,
  Gauge,
  Image as ImageIcon,
  Loader2,
  Send,
  Sparkles,
  UserCheck
} from 'lucide-react';
import { InlineButtonRow, UserAccount } from '../../../../types';
import { getActiveUserTelegramPremium, isUserTelegramPremium } from '../../../../utils/telegram/telegramPremiumFlag';
import { BuiltinTemplateItem, extractFirstUrl } from '../../../post-editor/core/editorTypesAndTemplates';
import { useEditorFormattingActions } from '../../../post-editor/core/useEditorFormattingActions';
import { EditorPublicationTextSection } from '../../../post-editor/sections/EditorPublicationTextSection';
import { EditorInlineButtonsSection, GenerateAiButtonsPayload } from '../../../post-editor/sections/EditorInlineButtonsSection';
import { EditorAttachmentsSection, PostAttachmentType } from '../../../post-editor/sections/EditorAttachmentsSection';
import { EditorLinkModal, EditorQuoteModal } from '../../../post-editor/modals/EditorLinkAndQuoteModals';
import { EditorMediaModal, RichMediaInsertTab } from '../../../post-editor/modals/EditorMediaModal';
import { EditorRichButtonModal } from '../../../post-editor/modals/rich-constructors/EditorRichButtonModal';
import { EditorTableModal } from '../../../post-editor/modals/EditorTableModal';
import { EditorAnchorsModal, EditorEmojiTimeModal } from '../../../post-editor/modals/EditorEmojiFormulaAnchorModals';
import { RichPreviewRenderer } from '../../../post-editor/preview/RichPreviewRenderer';
import { TelegramLinkPreviewMockup } from '../../../post-editor/preview/InlineFormattedRenderer';
import { PostStructureFlags, UnifiedPostGeneratorPanel } from '../../../post-generator/UnifiedPostGeneratorPanel';
import { ImageBuilderModal } from '../../../image-builder/ImageBuilderModal';
import { GallerySelectModal } from '../../../GallerySelectModal';
import { toBrowserMediaProxyUrl } from '../../../../constants/proTalkStorage';
import { CollapsibleSection } from '../../../ui-kit/CollapsibleSection';
import { GradientSelect } from '../../../ui-kit/GradientDropdown';
import { ResponsiveActionBtn } from '../../../ui-kit/ResponsiveActionBtn';
import { normalizeToButtonRows, serializeButtonRowsTo2D } from '../../../post-editor/usePostEditorPersistence';
import { MailingRecipientItem, MailingRecipientsSelector } from '../MailingRecipientsSelector';

export interface TelegramMailingInitialDraft {
  title?: string;
  content?: string;
  inlineButtons?: any[];
  attachmentType?: PostAttachmentType;
  attachmentUrl?: string;
  attachmentUrls?: string[];
  linkPreviewEnabled?: boolean;
}

interface TelegramRichMailingConstructorProps {
  currentUser: UserAccount;
  recipients: MailingRecipientItem[];
  isLoadingRecipients: boolean;
  onRefreshRecipients: () => void;
  defaultBatchSize: number;
  defaultDelayMs: number;
  externalBotId?: string;
  externalBotLabel?: string;
  initialDraft?: TelegramMailingInitialDraft | null;
  onLaunchCampaign: (payload: {
    channel: 'telegram_rich';
    title: string;
    content: string;
    inlineButtons: any[];
    attachments: {
      attachmentType: PostAttachmentType;
      attachmentUrl: string;
      attachmentUrls: string[];
    };
    linkPreviewEnabled: boolean;
    recipientUserIds: string[];
    batchSize: number;
    delayMs: number;
  }) => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const TelegramRichMailingConstructor: React.FC<TelegramRichMailingConstructorProps> = ({
  currentUser,
  recipients,
  isLoadingRecipients,
  onRefreshRecipients,
  defaultBatchSize,
  defaultDelayMs,
  externalBotId,
  externalBotLabel,
  initialDraft,
  onLaunchCampaign,
  onNotify
}) => {
  const resolvedIsTelegramPremium = Boolean(
    isUserTelegramPremium(currentUser) || getActiveUserTelegramPremium()
  );
  const [mobilePane, setMobilePane] = useState<'editor' | 'preview'>('editor');
  const [title, setTitle] = useState(initialDraft?.title || 'Рассылка новостей ИИSMM');
  const [postText, setPostText] = useState(
    initialDraft?.content ||
      'Здравствуйте, {{name}}!\n\nДелимся свежим обновлением платформы ИИSMM — проверьте новые возможности в личном кабинете.'
  );
  const [linkPreviewEnabled, setLinkPreviewEnabled] = useState(initialDraft?.linkPreviewEnabled !== false);
  const [attachmentType, setAttachmentType] = useState<PostAttachmentType>(initialDraft?.attachmentType || 'none');
  const [attachmentUrl, setAttachmentUrl] = useState(initialDraft?.attachmentUrl || '');
  const [attachmentUrls, setAttachmentUrls] = useState<string[]>(initialDraft?.attachmentUrls || []);
  const [inlineButtons, setInlineButtons] = useState<InlineButtonRow[]>(
    normalizeToButtonRows(initialDraft?.inlineButtons || [])
  );

  // Recipients & speed state
  const [selectedRecipientIds, setSelectedRecipientIds] = useState<string[]>(() =>
    recipients.map((r) => r.userId)
  );
  const [batchSize, setBatchSize] = useState(String(defaultBatchSize || 5));
  const [delayMs, setDelayMs] = useState(String(defaultDelayMs || 1000));
  const [testTelegramId, setTestTelegramId] = useState(String(currentUser?.telegramId || 169262990));
  const [isTestingDm, setIsTestingDm] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);

  // Sync recipient defaults when loaded first time
  const hasAutoSelectedRef = useRef(false);
  React.useEffect(() => {
    if (!hasAutoSelectedRef.current && recipients.length > 0 && selectedRecipientIds.length === 0) {
      hasAutoSelectedRef.current = true;
      setSelectedRecipientIds(recipients.map((r) => r.userId));
    }
  }, [recipients, selectedRecipientIds.length]);

  React.useEffect(() => {
    if (!initialDraft) return;
    if (initialDraft.title !== undefined) setTitle(initialDraft.title);
    if (initialDraft.content !== undefined) setPostText(initialDraft.content);
    if (initialDraft.inlineButtons) setInlineButtons(normalizeToButtonRows(initialDraft.inlineButtons));
    if (initialDraft.attachmentType) setAttachmentType(initialDraft.attachmentType);
    if (initialDraft.attachmentUrl !== undefined) setAttachmentUrl(initialDraft.attachmentUrl);
    if (initialDraft.attachmentUrls) setAttachmentUrls(initialDraft.attachmentUrls);
    if (typeof initialDraft.linkPreviewEnabled === 'boolean') {
      setLinkPreviewEnabled(initialDraft.linkPreviewEnabled);
    }
  }, [initialDraft]);

  // AI Generator state
  const [selectedStyleId, setSelectedStyleId] = useState('journal');
  const [stylePromptOverride, setStylePromptOverride] = useState('');
  const [requestTemplate, setRequestTemplate] = useState('');
  const [maxCharsLimit, setMaxCharsLimit] = useState(2500);
  const [uniquenessMemoryCount, setUniquenessMemoryCount] = useState(0);
  const [isGeneratingPost, setIsGeneratingPost] = useState(false);
  const [isGeneratingButtons, setIsGeneratingButtons] = useState(false);
  const [structureFlags, setStructureFlags] = useState<PostStructureFlags>({
    includeHeading: true,
    includeLists: true,
    includeChecklist: false,
    includeQuotes: true,
    includeSpoilers: false,
    includeTable: false,
    includeCallout: true,
    includeRichButtons: false
  });

  // Rich formatting modals & refs
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [showQuoteModal, setShowQuoteModal] = useState(false);
  const [showTableModal, setShowTableModal] = useState(false);
  const [showMediaModal, setShowMediaModal] = useState(false);
  const [mediaModalTab, setMediaModalTab] = useState<RichMediaInsertTab>('photo');
  const [mediaSelectionSeed, setMediaSelectionSeed] = useState('');
  const [showButtonModal, setShowButtonModal] = useState(false);
  const [showEmojiTimeModal, setShowEmojiTimeModal] = useState(false);
  const [emojiTimeTab, setEmojiTimeTab] = useState<'emoji' | 'custom_emoji' | 'time' | 'latex'>('emoji');
  const [showAnchorsModal, setShowAnchorsModal] = useState(false);
  const [anchorsTab, setAnchorsTab] = useState<'create' | 'link' | 'tg_ref' | 'footnote'>('create');
  const [imageBuilderState, setImageBuilderState] = useState<{
    open: boolean;
    targetContext: 'cover' | 'album' | 'custom_cb';
    customCallback?: (url: string) => void;
  }>({ open: false, targetContext: 'cover' });
  const [galleryModalState, setGalleryModalState] = useState<{
    open: boolean;
    multiple: boolean;
    allowedMediaTypes: 'images' | 'videos' | 'images_and_videos' | 'all';
    onPicked?: (urls: string[]) => void;
  }>({ open: false, multiple: false, allowedMediaTypes: 'images' });

  const {
    toolbarPos,
    selectedText,
    activeStyles,
    canUndo,
    canRedo,
    pushToHistory,
    handleUndo,
    handleRedo,
    updateFloatingToolbarFromSelection,
    applySmartFormat,
    replaceSelectionWithSnippet,
    getSelectionTextSnapshot,
    handleTextareaKeyDown,
    setToolbarPos
  } = useEditorFormattingActions({
    postText,
    setPostText,
    messageFormat: 'rich',
    textareaRef,
    toolbarRef
  });

  // Load preview heuristic
  const loadPreviewHint = useMemo(() => {
    const mediaTagCount = (postText.match(/!\[[^\]]*\]\([^)]+\)|<tg-(collage|slideshow|video|audio|file)/gi) || []).length;
    const isHeavy = mediaTagCount >= 3 || /<(?:tg-slideshow|tg-collage)>/i.test(postText) || postText.length > 6000 || attachmentType === 'album';
    const isMedium = !isHeavy && (mediaTagCount >= 1 || attachmentType !== 'none' || postText.length > 1800);
    if (isHeavy) {
      return {
        label: 'Тяжёлое сообщение (кеш медиа + 2 потока)',
        recommendedBatchSize: 6,
        recommendedDelayMs: 900,
        advice: 'Медиа и HEAD-проверки кешируются на 15 мин. Рекомендуем старт: 6 получ. / 900 мс (2 потока).'
      };
    }
    if (isMedium) {
      return {
        label: 'Средняя нагрузка (3 потока)',
        recommendedBatchSize: 8,
        recommendedDelayMs: 700,
        advice: 'Оптимальный старт: 8 получателей в пакете, пауза 700 мс (3 потока).'
      };
    }
    return {
      label: 'Лёгкое сообщение (4 потока)',
      recommendedBatchSize: 12,
      recommendedDelayMs: 500,
      advice: 'Рекомендуемый старт: 12 получателей в пакете с паузой 500 мс (4 потока).'
    };
  }, [postText, attachmentType]);

  const previewRenderedText = useMemo(
    () => postText.replace(/\{\{\s*name\s*\}\}/gi, currentUser?.firstName || 'Пользователь'),
    [postText, currentUser?.firstName]
  );
  const firstUrl = useMemo(() => (linkPreviewEnabled ? extractFirstUrl(previewRenderedText) : null), [previewRenderedText, linkPreviewEnabled]);
  const serialized2DButtons = useMemo(() => serializeButtonRowsTo2D(inlineButtons), [inlineButtons]);

  const handleGenerateRichPost = async (resolvedStyleTitle: string, resolvedStylePrompt: string) => {
    if (!requestTemplate.trim() && !title.trim()) {
      onNotify('error', 'Укажите тему рассылки или идею для нейрогенератора');
      return;
    }
    setIsGeneratingPost(true);
    try {
      const res = await fetch('/api/protalk/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'Массовая рассылка',
          dayOfWeek: 'Сегодня',
          requestTemplate: `${requestTemplate || title}\n\nЭто личное сообщение пользователям платформы. Обращайся аккуратно, можно использовать переменную {{name}} для имени получателя.`,
          title,
          currentText: postText,
          maxChars: maxCharsLimit,
          messageFormat: 'rich',
          postStyle: resolvedStyleTitle,
          styleDesc: resolvedStylePrompt,
          structureFlags,
          uniquenessMemoryCount,
          userId: currentUser?.id,
          telegramId: currentUser?.telegramId
        })
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Не удалось сгенерировать текст рассылки');
      }
      if (data.content) {
        setPostText(data.content);
        pushToHistory(data.content);
        onNotify('success', 'Текст Rich-рассылки сгенерирован ИИ');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Ошибка при генерации текста');
    } finally {
      setIsGeneratingPost(false);
    }
  };

  const handleGenerateAiButtons = async (payload: GenerateAiButtonsPayload) => {
    if (!postText.trim()) {
      onNotify('error', 'Сначала напишите или сгенерируйте текст сообщения');
      return;
    }
    setIsGeneratingButtons(true);
    try {
      const perRow = payload.layoutRule === '3_per_row' ? 3 : payload.layoutRule === '2_per_row' ? 2 : 1;
      const res = await fetch('/api/scenarios/generate-inline-buttons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser?.id,
          postTitle: title,
          postText,
          buttonsCount: payload.count,
          buttonsPerRow: perRow,
          layoutRule: payload.layoutRule,
          customInstruction: payload.customInstruction,
          customPrompt: payload.customPrompt,
          defaultUrl: payload.defaultUrl || 'https://t.me/IIrkiBot',
          existingRows: serialized2DButtons
        })
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || 'Не удалось подобрать кнопки');
      if (Array.isArray(data.inlineButtons)) {
        setInlineButtons(normalizeToButtonRows(data.inlineButtons));
        onNotify('success', 'Инлайн-кнопки успешно сформированы');
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Ошибка генерации кнопок');
    } finally {
      setIsGeneratingButtons(false);
    }
  };

  const handleTestSendDm = async () => {
    if (!postText.trim() && attachmentType === 'none') {
      onNotify('error', 'Заполните текст или добавьте медиа перед тестовой отправкой');
      return;
    }
    const targetTg = Number(testTelegramId);
    if (!Number.isFinite(targetTg) || targetTg <= 0) {
      onNotify('error', 'Укажите корректный числовой Telegram ID для теста');
      return;
    }
    setIsTestingDm(true);
    try {
      const res = await fetch('/api/admin/mailing/test-telegram', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': String(currentUser?.id || '')
        },
        body: JSON.stringify({
          telegramId: targetTg,
          externalBotId: externalBotId || undefined,
          title,
          content: postText,
          linkPreviewEnabled,
          attachments: { attachmentType, attachmentUrl, attachmentUrls },
          inlineButtons: serialized2DButtons
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Ошибка тестовой отправки');
      onNotify('success', data.message || `Тест отправлен в личку (${targetTg})`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Не удалось отправить тест в Telegram');
    } finally {
      setIsTestingDm(false);
    }
  };

  const handleStartBroadcast = async () => {
    if (!postText.trim() && attachmentType === 'none') {
      onNotify('error', 'Заполните текст Rich-сообщения перед запуском рассылки');
      return;
    }
    if (selectedRecipientIds.length === 0) {
      onNotify('error', 'Выберите хотя бы одного активного получателя для рассылки');
      return;
    }
    setIsLaunching(true);
    try {
      await onLaunchCampaign({
        channel: 'telegram_rich',
        title: title.trim() || 'Telegram Rich рассылка',
        content: postText,
        inlineButtons: serialized2DButtons,
        attachments: { attachmentType, attachmentUrl, attachmentUrls },
        linkPreviewEnabled,
        recipientUserIds: selectedRecipientIds,
        batchSize: Math.max(1, Math.min(100, Number(batchSize) || 5)),
        delayMs: Math.max(200, Math.min(90000, Number(delayMs) || 1000))
      });
    } finally {
      setIsLaunching(false);
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Mobile switcher between constructor and live preview */}
      <div className="lg:hidden">
        <GradientSelect
          label="Режим просмотра"
          value={mobilePane}
          onChange={(val) => setMobilePane(val === 'preview' ? 'preview' : 'editor')}
          options={[
            { value: 'editor', label: 'Конструктор Rich-рассылки' },
            { value: 'preview', label: 'Предпросмотр и запуск' }
          ]}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start min-w-0">
        {/* Left column: Rich Constructor */}
        <div className={`lg:col-span-7 space-y-4 min-w-0 ${mobilePane === 'preview' ? 'hidden lg:block' : 'block'}`}>
          <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
            <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 space-y-3">
              <div>
                <label className="block text-[14px] font-bold mb-1.5 bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 via-pink-600 to-sky-700 bg-clip-text text-transparent">
                  Название рассылки (для истории отчётов и заголовка Rich)
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Например: Анонс новых функций ИИSMM"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                />
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                <span className="text-[14px] text-slate-800 font-medium break-words">
                  Поддерживается персонализация переменной{' '}
                  <code className="px-1.5 py-0.5 rounded-lg bg-white/90 border border-pink-300 text-pink-700 font-bold">
                    {'{{name}}'}
                  </code>
                </span>
                <button
                  type="button"
                  onClick={() => replaceSelectionWithSnippet('{{name}}')}
                  className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold shadow-xs cursor-pointer"
                >
                  Вставить {'{{name}}'}
                </button>
              </div>
            </div>
          </div>

          <CollapsibleSection
            title="Нейрогенератор текста и визуала (Rich)"
            summary="Генерация текста через ProTalk + нейроконструктор иллюстраций"
            icon={<Sparkles size={17} />}
            defaultOpen={false}
          >
            <div className="space-y-4">
              <UnifiedPostGeneratorPanel
                messageFormat="rich"
                hasMediaAttachment={attachmentType !== 'none'}
                selectedStyleId={selectedStyleId}
                onSelectStyleId={setSelectedStyleId}
                stylePromptOverride={stylePromptOverride}
                onStylePromptOverrideChange={setStylePromptOverride}
                promptValue={requestTemplate}
                onPromptValueChange={setRequestTemplate}
                maxChars={maxCharsLimit}
                onMaxCharsChange={setMaxCharsLimit}
                uniquenessMemoryCount={uniquenessMemoryCount}
                onUniquenessMemoryCountChange={setUniquenessMemoryCount}
                hasRazgonTariff={true}
                structureFlags={structureFlags}
                onStructureFlagsChange={setStructureFlags}
                onGenerateNow={handleGenerateRichPost}
                isGenerating={isGeneratingPost}
                userId={currentUser?.id}
                telegramId={currentUser?.telegramId}
              />

              <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 via-pink-50/85 to-sky-50/85 border border-pink-300/80 flex items-center justify-between gap-3 flex-wrap">
                <span className="text-[14px] font-bold text-slate-900">
                  Создать иллюстрацию или серию кадров для рассылки
                </span>
                <ResponsiveActionBtn
                  icon={<ImageIcon size={17} />}
                  label="Генератор картинок"
                  alwaysShowLabel
                  variant="vivid"
                  onClick={() => setImageBuilderState({ open: true, targetContext: 'cover' })}
                />
              </div>
            </div>
          </CollapsibleSection>

          <EditorAttachmentsSection
            messageFormat="rich"
            attachmentType={attachmentType}
            onChangeAttachmentType={setAttachmentType}
            attachmentUrl={attachmentUrl}
            onChangeAttachmentUrl={setAttachmentUrl}
            attachmentUrls={attachmentUrls}
            onChangeAttachmentUrls={setAttachmentUrls}
            audioFormat="audio"
            onChangeAudioFormat={() => undefined}
            onOpenGallerySingle={() =>
              setGalleryModalState({
                open: true,
                multiple: false,
                allowedMediaTypes: attachmentType === 'photo' ? 'images' : 'all',
                onPicked: (urls) => {
                  if (urls[0]) setAttachmentUrl(urls[0]);
                }
              })
            }
            onOpenGalleryAlbum={() =>
              setGalleryModalState({
                open: true,
                multiple: true,
                allowedMediaTypes: 'images_and_videos',
                onPicked: (urls) => setAttachmentUrls((prev) => [...prev, ...urls].slice(0, 10))
              })
            }
            onOpenImageBuilderForCover={() => setImageBuilderState({ open: true, targetContext: 'cover' })}
            onOpenImageBuilderForAlbum={() => setImageBuilderState({ open: true, targetContext: 'album' })}
          />

          <EditorPublicationTextSection
            postText={postText}
            onChangePostText={(next) => {
              setPostText(next);
              pushToHistory(next);
            }}
            messageFormat="rich"
            isTelegramPremium={resolvedIsTelegramPremium}
            hasAttachment={attachmentType !== 'none'}
            effectiveChars={postText.length}
            charLimit={32000}
            linkPreviewEnabled={linkPreviewEnabled}
            onChangeLinkPreviewEnabled={setLinkPreviewEnabled}
            onApplyTemplate={(tpl: BuiltinTemplateItem) => {
              setTitle(tpl.postTitle);
              setPostText(tpl.content);
              pushToHistory(tpl.content);
            }}
            textareaRef={textareaRef}
            toolbarRef={toolbarRef}
            toolbarPos={toolbarPos}
            selectedText={selectedText}
            activeStyles={activeStyles}
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onClearText={() => {
              setPostText('');
              pushToHistory('');
            }}
            onApplyFormat={applySmartFormat}
            onSelectionChange={updateFloatingToolbarFromSelection}
            onKeyDown={handleTextareaKeyDown}
            onCloseToolbar={() => setToolbarPos(null)}
            onOpenLinkModal={() => setShowLinkModal(true)}
            onOpenQuoteModal={() => setShowQuoteModal(true)}
            onOpenTableModal={() => setShowTableModal(true)}
            onOpenMediaModal={(tab) => {
              setMediaSelectionSeed(getSelectionTextSnapshot());
              setMediaModalTab(tab || 'photo');
              setShowMediaModal(true);
            }}
            onOpenButtonModal={() => setShowButtonModal(true)}
            onOpenEmojiTimeModal={(tab) => {
              setEmojiTimeTab(tab || 'emoji');
              setShowEmojiTimeModal(true);
            }}
            onOpenAnchorModal={(tab) => {
              setAnchorsTab(tab || 'create');
              setShowAnchorsModal(true);
            }}
          />

          <EditorInlineButtonsSection
            userId={currentUser?.id}
            inlineButtons={inlineButtons}
            onChangeInlineButtons={setInlineButtons}
            isGeneratingButtons={isGeneratingButtons}
            onGenerateAiButtons={handleGenerateAiButtons}
          />
        </div>

        {/* Right column: Rich Preview + Recipients + Batch Launch */}
        <div className={`lg:col-span-5 space-y-4 min-w-0 ${mobilePane === 'editor' ? 'hidden lg:block' : 'block'}`}>
          <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
            <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Eye size={18} className="text-pink-600" />
                  <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 to-orange-500 bg-clip-text text-transparent">
                    Предпросмотр в Telegram (Rich)
                  </h3>
                </div>
                <span className="text-[14px] font-bold text-slate-700">
                  {postText.length} симв.
                </span>
              </div>

              {attachmentType !== 'none' && attachmentUrl && (
                <div className="rounded-2xl overflow-hidden border border-pink-300/80 bg-white/75">
                  <img src={toBrowserMediaProxyUrl(attachmentUrl) || attachmentUrl} alt={title} className="w-full max-h-56 object-cover" />
                </div>
              )}

              <div className="rounded-2xl bg-white/85 border border-pink-200/90 p-3.5 space-y-2.5 max-h-[420px] overflow-y-auto">
                <RichPreviewRenderer postText={previewRenderedText} isRich />
                {firstUrl && (
                  <TelegramLinkPreviewMockup
                    info={firstUrl}
                    onDisable={() => setLinkPreviewEnabled(false)}
                  />
                )}
                {inlineButtons.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-pink-200/70">
                    {inlineButtons.map((row) => (
                      <div key={row.id} className="flex flex-wrap gap-1.5">
                        {row.buttons.map((btn) => (
                          <div
                            key={btn.id}
                            className="flex-1 min-w-[90px] text-center px-3 py-2 rounded-xl bg-gradient-to-r from-sky-500/90 via-pink-500/90 to-orange-500/90 text-white text-[14px] font-bold break-words"
                          >
                            {btn.text}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Test Send DM */}
              <div className="pt-2 border-t border-pink-200/80 space-y-2">
                <label className="block text-[14px] font-bold text-slate-800">
                  {externalBotLabel
                    ? `Тест в личку через ${externalBotLabel} (SendRichMessage)`
                    : 'Тест в личку администратору (SendRichMessage)'}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={testTelegramId}
                    onChange={(e) => setTestTelegramId(e.target.value)}
                    placeholder="Telegram ID (напр. 169262990)"
                    className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isTestingDm}
                    onClick={handleTestSendDm}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    {isTestingDm ? <Loader2 size={16} className="animate-spin" /> : <UserCheck size={16} />}
                    <span>Тест в личку</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Speed & Adaptive Load Hint */}
          <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
            <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Gauge size={18} className="text-pink-600" />
                <h3 className="text-[16px] font-extrabold text-slate-900">
                  Каскадная скорость отправки (Telegram)
                </h3>
              </div>

              <div className="p-3 rounded-2xl bg-white/80 border border-pink-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-1 min-w-0">
                  <div className="text-[14px] font-bold text-pink-700">{loadPreviewHint.label}</div>
                  <div className="text-[14px] text-slate-700 leading-snug break-words">{loadPreviewHint.advice}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBatchSize(String(loadPreviewHint.recommendedBatchSize));
                    setDelayMs(String(loadPreviewHint.recommendedDelayMs));
                  }}
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-bold cursor-pointer shrink-0 shadow-2xs"
                >
                  Применить ({loadPreviewHint.recommendedBatchSize} / {loadPreviewHint.recommendedDelayMs} мс)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[14px] font-bold text-slate-800 mb-1">
                    Получателей в пакете (1–100)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={batchSize}
                    onChange={(e) => setBatchSize(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-bold text-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-bold text-slate-800 mb-1">
                    Пауза между пакетами (мс, до 90 000)
                  </label>
                  <input
                    type="number"
                    min={200}
                    max={90000}
                    step={100}
                    value={delayMs}
                    onChange={(e) => setDelayMs(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-bold text-slate-900 focus:outline-none"
                  />
                </div>
              </div>
              <div className="text-[14px] text-slate-700">
                Скорость и паузу можно также менять прямо во время рассылки в окне прогресса.
              </div>
            </div>
          </div>

          <MailingRecipientsSelector
            channel="telegram_rich"
            recipients={recipients}
            selectedIds={selectedRecipientIds}
            onChangeSelectedIds={setSelectedRecipientIds}
            isLoading={isLoadingRecipients}
            onRefresh={onRefreshRecipients}
          />

          <button
            type="button"
            disabled={isLaunching || selectedRecipientIds.length === 0}
            onClick={handleStartBroadcast}
            className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-400 via-pink-500 to-sky-500 text-white font-extrabold text-[15px] shadow-md hover:brightness-105 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isLaunching ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
            <span>Запустить рассылку в Telegram ({selectedRecipientIds.length})</span>
          </button>
        </div>
      </div>

      {/* Rich Modals */}
      <ImageBuilderModal
        isOpen={imageBuilderState.open}
        onClose={() => setImageBuilderState((prev) => ({ ...prev, open: false }))}
        editorFormat="rich"
        defaultTargetMode={imageBuilderState.targetContext === 'album' ? 'album' : 'photo'}
        initialPrompt={title || requestTemplate}
        userId={currentUser?.id}
        userBalance={currentUser?.balance}
        onSelectImage={(url) => {
          if (imageBuilderState.targetContext === 'custom_cb' && imageBuilderState.customCallback) {
            imageBuilderState.customCallback(url);
            return;
          }
          replaceSelectionWithSnippet(`\n![${title || 'Иллюстрация'}](${url})\n`);
        }}
        onSelectImages={(urls, targetMode) => {
          if (!urls.length) return;
          if (imageBuilderState.targetContext === 'custom_cb' && imageBuilderState.customCallback) {
            imageBuilderState.customCallback(urls[0]);
            return;
          }
          if (urls.length === 1 || targetMode === 'photo') {
            replaceSelectionWithSnippet(`\n![${title || 'Иллюстрация'}](${urls[0]})\n`);
          } else {
            const tag = targetMode === 'collage' ? 'tg-collage' : 'tg-slideshow';
            const body = urls.map((u, idx) => `![Кадр ${idx + 1}](${u})`).join('\n');
            replaceSelectionWithSnippet(`\n<${tag}>\n${body}\n</${tag}>\n`);
          }
        }}
      />

      <GallerySelectModal
        isOpen={galleryModalState.open}
        onClose={() => setGalleryModalState((prev) => ({ ...prev, open: false }))}
        multiple={galleryModalState.multiple}
        allowedMediaTypes={galleryModalState.allowedMediaTypes}
        maxCount={10}
        userId={currentUser?.id}
        onSelect={(urls) => {
          galleryModalState.onPicked?.(urls);
          setGalleryModalState((prev) => ({ ...prev, open: false }));
        }}
      />

      <EditorLinkModal open={showLinkModal} onClose={() => setShowLinkModal(false)} initialText={selectedText} onInsertLink={(mdLink) => replaceSelectionWithSnippet(mdLink)} />
      <EditorQuoteModal open={showQuoteModal} onClose={() => setShowQuoteModal(false)} initialText={selectedText} isRich onInsertQuote={(q) => replaceSelectionWithSnippet(q)} />
      <EditorTableModal open={showTableModal} onClose={() => setShowTableModal(false)} onInsertTable={(tbl) => replaceSelectionWithSnippet(tbl)} />

      <EditorMediaModal
        open={showMediaModal}
        onClose={() => setShowMediaModal(false)}
        initialTab={mediaModalTab}
        selectedText={mediaSelectionSeed}
        userId={currentUser?.id}
        onInsertMediaMarkup={(markup) => replaceSelectionWithSnippet(markup)}
        onOpenGalleryForItem={(cb, filter) =>
          setGalleryModalState({
            open: true,
            multiple: false,
            allowedMediaTypes: filter || 'images',
            onPicked: (urls) => {
              if (urls[0]) cb(urls[0]);
            }
          })
        }
        onOpenGalleryMultiple={(cb, filter) =>
          setGalleryModalState({
            open: true,
            multiple: true,
            allowedMediaTypes: filter || 'images_and_videos',
            onPicked: (urls) => {
              if (urls.length > 0) cb(urls);
            }
          })
        }
        onOpenImageBuilderForItem={(cb) => setImageBuilderState({ open: true, targetContext: 'custom_cb', customCallback: cb })}
      />

      <EditorRichButtonModal open={showButtonModal} onClose={() => setShowButtonModal(false)} initialText={selectedText} onInsertButtonMarkup={(markup) => replaceSelectionWithSnippet(markup)} />
      <EditorEmojiTimeModal open={showEmojiTimeModal} onClose={() => setShowEmojiTimeModal(false)} initialTab={emojiTimeTab} isTelegramPremium={resolvedIsTelegramPremium} onInsertSnippet={(snip) => replaceSelectionWithSnippet(snip)} />
      <EditorAnchorsModal
        open={showAnchorsModal}
        onClose={() => setShowAnchorsModal(false)}
        initialTab={anchorsTab}
        postText={postText}
        onInsertAnchorMarkup={(snip, appendAtEnd) => {
          replaceSelectionWithSnippet(snip);
          if (appendAtEnd) setPostText((prev) => prev + appendAtEnd);
        }}
      />
    </div>
  );
};
