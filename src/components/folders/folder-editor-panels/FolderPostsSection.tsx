import React from 'react';
import {
  Sparkles,
  Send,
  Upload,
  Image as ImageIcon,
  Check,
  Loader2,
  Copy,
  Trash2,
  ChevronDown,
  Link2,
  X
} from 'lucide-react';
import { PROMO_CATEGORIES, InlineButton } from '../../../types';
import { TelegramPostTextEditor } from '../../TelegramPostTextEditor';
import { InlineButtonsBuilder } from '../../InlineButtonsBuilder';
import { FOLDER_LINK_MACRO, isValidTelegramFolderLink } from '../../../shared/promoLifecycle';
import { FolderMediaAttachments } from '../folder-editor/FolderMediaAttachments';
import { FolderTextTemplatesBar } from '../folder-editor/FolderTextTemplatesBar';
import { toBrowserMediaProxyUrl } from '../../../constants/proTalkStorage';

interface FolderPostsSectionProps {
  title: string;
  setTitle: (v: string) => void;
  titleChecking: boolean;
  titleAvailable: boolean | null;
  checkTitleUniqueness: (v: string) => void;
  dropdownRef: React.RefObject<HTMLDivElement | null>;
  categories: string[];
  toggleCategory: (cat: string) => void;
  isCategoryDropdownOpen: boolean;
  setIsCategoryDropdownOpen: (v: boolean) => void;
  telegramFolderLink: string;
  setTelegramFolderLink: (v: string) => void;
  postText: string;
  setPostText: React.Dispatch<React.SetStateAction<string>>;
  messageFormat: 'v2' | 'rich';
  handleMessageFormatChange: (mode: 'v2' | 'rich') => void;
  setMainSelectedText: (v: string) => void;
  inlineButtons: InlineButton[][];
  setInlineButtons: (btns: InlineButton[][]) => void;
  isSendingTest: boolean;
  handleSendTestToSelf: (target: 'main' | 'repeat') => void;
  isEnhancingText: boolean;
  handleEnhanceText: (target: 'main' | 'repeat') => void;
  isAttachmentsOpen: boolean;
  setIsAttachmentsOpen: (v: boolean) => void;
  attachmentType: 'none' | 'photo' | 'inline_media' | 'album' | 'video' | 'video_note' | 'audio' | 'document';
  setAttachmentType: (t: any) => void;
  imageUrl: string;
  photoUrl: string;
  setPhotoUrl: (v: string) => void;
  videoUrl: string;
  setVideoUrl: (v: string) => void;
  videoNoteUrl: string;
  setVideoNoteUrl: (v: string) => void;
  albumUrls: string[];
  setAlbumUrls: React.Dispatch<React.SetStateAction<string[]>>;
  audioUrls: string[];
  setAudioUrls: React.Dispatch<React.SetStateAction<string[]>>;
  audioFormat: 'audio' | 'voice';
  setAudioFormat: (v: 'audio' | 'voice') => void;
  voiceUrl: string;
  setVoiceUrl: (v: string) => void;
  documentUrls: string[];
  setDocumentUrls: React.Dispatch<React.SetStateAction<string[]>>;
  uploadingAttachmentType: string | null;
  setUploadingAttachmentType: (v: string | null) => void;
  handleSetImageUrl: (v: string) => void;
  handleImageFileChange: (e: React.ChangeEvent<HTMLInputElement>, target: 'main' | 'repeat') => void;
  onOpenGallery: (target: 'main' | 'repeat') => void;
  onOpenImageBuilder: (target: 'main' | 'main_album' | 'repeat') => void;
  onOpenMediaConstructor: (target: 'main' | 'repeat', type: 'photo' | 'slideshow' | 'collage') => void;
  onOpenVoiceRecorder: () => void;
  textTemplates: any[];
  dbPostTemplates: any[];
  isTextTemplatesOpen: boolean;
  setIsTextTemplatesOpen: (v: boolean) => void;
  handleApplyTextTemplate: (tmpl: any, target?: 'main' | 'repeat', mode?: 'replace' | 'append') => void;
  handleDeleteTemplate: (id: string, e: React.MouseEvent) => void;
  onOpenSaveTextTemplate: () => void;
  repeatPostEnabled: boolean;
  setRepeatPostEnabled: (v: boolean) => void;
  repeatScheduledAt: string;
  setRepeatScheduledAt: (v: string) => void;
  repeatImageUrl: string;
  handleSetRepeatImageUrl: (v: string) => void;
  repeatPostText: string;
  setRepeatPostText: React.Dispatch<React.SetStateAction<string>>;
  repeatMessageFormat: 'v2' | 'rich';
  handleRepeatMessageFormatChange: (mode: 'v2' | 'rich') => void;
  setRepeatSelectedText: (v: string) => void;
  repeatInlineButtons: InlineButton[][];
  setRepeatInlineButtons: (btns: InlineButton[][]) => void;
  isEnhancingRepeatText: boolean;
  handleDuplicateFromMainPost: () => void;
  currentUserId: string;
}

export const FolderPostsSection: React.FC<FolderPostsSectionProps> = ({
  title,
  setTitle,
  titleChecking,
  titleAvailable,
  checkTitleUniqueness,
  dropdownRef,
  categories,
  toggleCategory,
  isCategoryDropdownOpen,
  setIsCategoryDropdownOpen,
  telegramFolderLink,
  setTelegramFolderLink,
  postText,
  setPostText,
  messageFormat,
  handleMessageFormatChange,
  setMainSelectedText,
  inlineButtons,
  setInlineButtons,
  isSendingTest,
  handleSendTestToSelf,
  isEnhancingText,
  handleEnhanceText,
  isAttachmentsOpen,
  setIsAttachmentsOpen,
  attachmentType,
  setAttachmentType,
  imageUrl,
  photoUrl,
  setPhotoUrl,
  videoUrl,
  setVideoUrl,
  videoNoteUrl,
  setVideoNoteUrl,
  albumUrls,
  setAlbumUrls,
  audioUrls,
  setAudioUrls,
  audioFormat,
  setAudioFormat,
  voiceUrl,
  setVoiceUrl,
  documentUrls,
  setDocumentUrls,
  uploadingAttachmentType,
  setUploadingAttachmentType,
  handleSetImageUrl,
  handleImageFileChange,
  onOpenGallery,
  onOpenImageBuilder,
  onOpenMediaConstructor,
  onOpenVoiceRecorder,
  textTemplates,
  dbPostTemplates,
  isTextTemplatesOpen,
  setIsTextTemplatesOpen,
  handleApplyTextTemplate,
  handleDeleteTemplate,
  onOpenSaveTextTemplate,
  repeatPostEnabled,
  setRepeatPostEnabled,
  repeatScheduledAt,
  setRepeatScheduledAt,
  repeatImageUrl,
  handleSetRepeatImageUrl,
  repeatPostText,
  setRepeatPostText,
  repeatMessageFormat,
  handleRepeatMessageFormatChange,
  setRepeatSelectedText,
  repeatInlineButtons,
  setRepeatInlineButtons,
  isEnhancingRepeatText,
  handleDuplicateFromMainPost,
  currentUserId
}) => {
  return (
    <>
      {/* SECTION 1 */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white/85 border border-pink-200 space-y-4 shadow-2xs">
        <h3 className="text-[14px] font-black text-slate-900 border-b border-pink-100 pb-2">
          1. Основная информация папки
        </h3>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
            <label className="text-[14px] font-bold text-slate-800">Название папки *</label>
            {titleChecking ? (
              <span className="text-[14px] text-pink-600 flex items-center gap-1 font-bold">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Проверка...</span>
              </span>
            ) : titleAvailable === true ? (
              <span className="text-[14px] text-sky-600 flex items-center gap-1 font-bold">
                <Check className="w-3.5 h-3.5" />
                <span>Название свободно</span>
              </span>
            ) : titleAvailable === false ? (
              <span className="text-[14px] text-rose-600 font-bold">Папка с таким названием уже есть</span>
            ) : null}
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              checkTitleUniqueness(e.target.value);
            }}
            placeholder="Например: Топ IT и AI каналов 2026"
            className="w-full bg-white border border-pink-200 rounded-2xl px-4 py-2.5 text-[14px] text-slate-900 font-bold focus:outline-none focus:border-pink-400"
            required
          />
        </div>

        <div ref={dropdownRef} className="relative">
          <label className="text-[14px] font-bold text-slate-800 block mb-1">
            Категории папки (мультивыбор)
          </label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {categories.map((cat) => (
              <span
                key={cat}
                className="px-3 py-1 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white font-bold text-[14px] inline-flex items-center gap-1.5"
              >
                <span>{cat}</span>
                {categories.length > 1 && (
                  <button
                    type="button"
                    onClick={() => toggleCategory(cat)}
                    className="text-white/85 hover:text-white cursor-pointer"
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
            className="w-full bg-white border border-pink-200 rounded-2xl px-4 py-2.5 text-[14px] text-slate-800 font-medium flex items-center justify-between cursor-pointer"
          >
            <span>Выбрать категории ({categories.length} выбрано)</span>
            <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform ${isCategoryDropdownOpen ? 'rotate-180' : ''}`} />
          </button>
          {isCategoryDropdownOpen && (
            <div className="absolute top-full left-0 right-0 mt-1 p-2 rounded-2xl bg-white border border-pink-300 shadow-xl z-30 max-h-56 overflow-y-auto space-y-1">
              {PROMO_CATEGORIES.map((cat) => {
                const isSelected = categories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategory(cat)}
                    className={`w-full text-left px-3 py-2 rounded-xl text-[14px] font-bold flex items-center justify-between cursor-pointer ${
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

        <div>
          <label className="text-[14px] font-bold text-slate-800 block mb-1">
            Ссылка на папку в Telegram (необязательно при создании)
          </label>
          <div className="relative">
            <input
              type="url"
              value={telegramFolderLink}
              onChange={(e) => setTelegramFolderLink(e.target.value)}
              placeholder="Оставьте пустым до сбора участников, затем вставьте https://t.me/addlist/..."
              className="w-full bg-white border border-pink-200 rounded-2xl px-4 py-2.5 text-[14px] text-slate-900 font-medium focus:outline-none focus:border-pink-400 pr-10"
            />
            <Link2 className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
          </div>
          <p className="text-[14px] text-slate-600 mt-1">
            {isValidTelegramFolderLink(telegramFolderLink)
              ? 'При сохранении с этой ссылкой статус сразу станет «Папка готова» (набор закрывается), а все макросы {{folder_link}} автоматически заменятся.'
              : 'После завершения набора вставьте сюда готовую ссылку addlist — при замене ссылки все макросы обновятся автоматически.'}
          </p>
        </div>
      </div>

      {/* SECTION 2: PRIMARY POST EDITOR */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white/85 border border-pink-200 space-y-4 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-pink-100 pb-2">
          <h3 className="text-[14px] font-black text-slate-900">
            2. Основной пост папки
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPostText((prev) => (prev.trim() ? `${prev}\n\n${FOLDER_LINK_MACRO}` : FOLDER_LINK_MACRO))}
              className="px-3 py-1.5 rounded-xl bg-white border border-pink-300 text-pink-700 hover:bg-pink-50 font-bold text-[14px] cursor-pointer"
            >
              + Вставить {FOLDER_LINK_MACRO}
            </button>
            <button
              type="button"
              onClick={() => handleSendTestToSelf('main')}
              disabled={isSendingTest}
              className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white font-bold text-[14px] shadow-2xs hover:opacity-95 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSendingTest ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>Тест себе в Telegram</span>
            </button>
          </div>
        </div>

        <FolderMediaAttachments
          messageFormat={messageFormat}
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
          onOpenGallery={() => onOpenGallery('main')}
          onOpenImageBuilder={onOpenImageBuilder}
          onOpenMediaConstructor={(type) => onOpenMediaConstructor('main', type)}
          onOpenVoiceRecorder={onOpenVoiceRecorder}
        />

        <FolderTextTemplatesBar
          messageFormat={messageFormat}
          textTemplates={textTemplates}
          dbPostTemplates={dbPostTemplates}
          isTextTemplatesOpen={isTextTemplatesOpen}
          setIsTextTemplatesOpen={setIsTextTemplatesOpen}
          onApplyTextTemplate={handleApplyTextTemplate}
          onDeleteTemplate={handleDeleteTemplate}
          onOpenSaveTextTemplate={onOpenSaveTextTemplate}
        />

        <TelegramPostTextEditor
          text={postText}
          onChange={setPostText}
          formatMode={messageFormat}
          onFormatModeChange={handleMessageFormatChange}
          onSelectionChange={setMainSelectedText}
          label="Текст основного поста"
          placeholder="Введите текст поста... Используйте {{folder_link}} в месте, где должна появиться ссылка на папку"
          minRows={6}
          onAIEnhance={() => handleEnhanceText('main')}
          isEnhancing={isEnhancingText}
        />

        <InlineButtonsBuilder
          buttons={inlineButtons}
          onChange={setInlineButtons}
          folderLink={telegramFolderLink}
          postTitle={title}
          postText={postText}
          userId={currentUserId}
          label="Инлайн-кнопки основного поста"
        />
      </div>

      {/* SECTION 3: REPEAT POST */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white/85 border border-pink-200 space-y-4 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-pink-100 pb-2">
          <label className="flex items-center gap-2 text-[14px] font-black text-slate-900 cursor-pointer">
            <input
              type="checkbox"
              checked={repeatPostEnabled}
              onChange={(e) => setRepeatPostEnabled(e.target.checked)}
              className="w-4 h-4 rounded text-pink-600 focus:ring-pink-400"
            />
            <span>3. Повторный пост (дожим)</span>
          </label>

          {repeatPostEnabled && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRepeatPostText((prev) => (prev.trim() ? `${prev}\n\n${FOLDER_LINK_MACRO}` : FOLDER_LINK_MACRO))}
                className="px-3 py-1.5 rounded-xl bg-white border border-pink-300 text-pink-700 hover:bg-pink-50 font-bold text-[14px] cursor-pointer"
              >
                + {FOLDER_LINK_MACRO}
              </button>
              <button
                type="button"
                onClick={handleDuplicateFromMainPost}
                className="px-3 py-1.5 rounded-xl bg-white/90 border border-pink-200 text-slate-800 hover:bg-pink-50 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5"
              >
                <Copy className="w-4 h-4 text-pink-500" />
                <span>Скопировать из основного</span>
              </button>
              <button
                type="button"
                onClick={() => handleSendTestToSelf('repeat')}
                disabled={isSendingTest}
                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>Тест</span>
              </button>
            </div>
          )}
        </div>

        {repeatPostEnabled ? (
          <div className="space-y-4 pt-1">
            <div>
              <label className="text-[14px] font-bold text-slate-800 block mb-1">
                Дата и время повторного поста (МСК)
              </label>
              <input
                type="datetime-local"
                value={repeatScheduledAt}
                onChange={(e) => setRepeatScheduledAt(e.target.value)}
                className="w-full bg-white border border-pink-200 rounded-2xl px-4 py-2.5 text-[14px] text-slate-900 font-bold focus:outline-none focus:border-pink-400"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="px-3 py-1.5 rounded-xl bg-white border border-pink-200 hover:bg-pink-50 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-pink-500" />
                <span>Загрузить фото</span>
                <input type="file" accept="image/*" onChange={(e) => handleImageFileChange(e, 'repeat')} className="hidden" />
              </label>
              <button
                type="button"
                onClick={() => onOpenGallery('repeat')}
                className="px-3 py-1.5 rounded-xl bg-white border border-pink-200 hover:bg-pink-50 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5"
              >
                <ImageIcon className="w-4 h-4 text-pink-500" />
                <span>Из галереи</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenImageBuilder('repeat')}
                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-4 h-4" />
                <span>Генерация картинки</span>
              </button>
            </div>

            {repeatImageUrl && (
              <div className="mt-2 p-2 rounded-2xl bg-white/70 border border-pink-200 relative inline-block">
                <img src={toBrowserMediaProxyUrl(repeatImageUrl) || repeatImageUrl} alt="Обложка повтора" className="max-h-64 rounded-xl object-contain" />
                <button
                  type="button"
                  onClick={() => handleSetRepeatImageUrl('')}
                  className="absolute top-3 right-3 p-1 rounded-lg bg-white/90 text-rose-500 hover:text-rose-700 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}

            <TelegramPostTextEditor
              text={repeatPostText}
              onChange={setRepeatPostText}
              formatMode={repeatMessageFormat}
              onFormatModeChange={handleRepeatMessageFormatChange}
              onSelectionChange={setRepeatSelectedText}
              label="Текст повторного поста"
              placeholder="Введите текст повторного поста..."
              minRows={5}
              onAIEnhance={() => handleEnhanceText('repeat')}
              isEnhancing={isEnhancingRepeatText}
            />

            <InlineButtonsBuilder
              buttons={repeatInlineButtons}
              onChange={setRepeatInlineButtons}
              folderLink={telegramFolderLink}
              postTitle={title}
              postText={repeatPostText}
              userId={currentUserId}
              label="Инлайн-кнопки повторного поста"
            />
          </div>
        ) : (
          <p className="text-[14px] text-slate-600">
            Повторный пост отключён. Включите галочку, чтобы настроить второй выход.
          </p>
        )}
      </div>
    </>
  );
};
