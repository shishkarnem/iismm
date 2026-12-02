import React from 'react';
import { GallerySelectModal } from '../../GallerySelectModal';
import { ChatMediaModal } from '../../ChatFormatModals';
import { VoiceRecorderModal } from '../../VoiceRecorderModal';
import { ImageBuilderModal } from '../../image-builder';
import { FolderTemplateSaveModal } from '../folder-editor/FolderTextTemplatesBar';

interface FolderEditorModalsProps {
  currentUser: any;
  title: string;
  categories: string[];
  messageFormat: 'v2' | 'rich';
  repeatMessageFormat: 'v2' | 'rich';
  photoUrl: string;
  setPhotoUrl: (v: string) => void;
  albumUrls: string[];
  setAlbumUrls: React.Dispatch<React.SetStateAction<string[]>>;
  setAttachmentType: (t: any) => void;
  setIsAttachmentsOpen: (v: boolean) => void;
  setImageUrl: (v: string) => void;
  setRepeatImageUrl: (v: string) => void;
  setPostText: React.Dispatch<React.SetStateAction<string>>;
  setRepeatPostText: React.Dispatch<React.SetStateAction<string>>;
  setAudioFormat: (v: 'audio' | 'voice') => void;
  setVoiceUrl: (v: string) => void;
  isGalleryOpen: boolean;
  setIsGalleryOpen: (v: boolean) => void;
  galleryTarget: 'main' | 'repeat';
  handleSetImageUrl: (v: string) => void;
  handleSetRepeatImageUrl: (v: string) => void;
  isTemplateModalOpen: boolean;
  setIsTemplateModalOpen: (v: boolean) => void;
  templateSaveType: 'folder' | 'text';
  templateSaveName: string;
  setTemplateSaveName: (v: string) => void;
  isSavingTemplate: boolean;
  handleSaveTemplate: () => void;
  mediaModalState: {
    isOpen: boolean;
    target: 'main' | 'repeat';
    type: 'photo' | 'slideshow' | 'collage';
    caption?: string;
  };
  setMediaModalState: React.Dispatch<
    React.SetStateAction<{
      isOpen: boolean;
      target: 'main' | 'repeat';
      type: 'photo' | 'slideshow' | 'collage';
      caption?: string;
    }>
  >;
  handleApplyMediaBlock: (code: string) => void;
  isVoiceRecorderOpen: boolean;
  setIsVoiceRecorderOpen: (v: boolean) => void;
  imageBuilderTarget: 'main' | 'main_album' | 'repeat' | null;
  setImageBuilderTarget: (v: 'main' | 'main_album' | 'repeat' | null) => void;
  onBalanceUpdated?: (newBalance: number) => void;
  setFeedbackMessage: (msg: { type: 'success' | 'error'; text: string } | null) => void;
}

export const FolderEditorModals: React.FC<FolderEditorModalsProps> = ({
  currentUser,
  title,
  categories,
  messageFormat,
  repeatMessageFormat,
  photoUrl,
  setPhotoUrl,
  albumUrls,
  setAlbumUrls,
  setAttachmentType,
  setIsAttachmentsOpen,
  setImageUrl,
  setRepeatImageUrl,
  setPostText,
  setRepeatPostText,
  setAudioFormat,
  setVoiceUrl,
  isGalleryOpen,
  setIsGalleryOpen,
  galleryTarget,
  handleSetImageUrl,
  handleSetRepeatImageUrl,
  isTemplateModalOpen,
  setIsTemplateModalOpen,
  templateSaveType,
  templateSaveName,
  setTemplateSaveName,
  isSavingTemplate,
  handleSaveTemplate,
  mediaModalState,
  setMediaModalState,
  handleApplyMediaBlock,
  isVoiceRecorderOpen,
  setIsVoiceRecorderOpen,
  imageBuilderTarget,
  setImageBuilderTarget,
  onBalanceUpdated,
  setFeedbackMessage
}) => {
  return (
    <>
      <GallerySelectModal
        isOpen={isGalleryOpen}
        onClose={() => setIsGalleryOpen(false)}
        userId={String(currentUser?.id || currentUser?.telegramId || '16926299042')}
        title="Выбор картинки для папки из галереи"
        onSelect={(urls) => {
          if (urls.length > 0) {
            if (galleryTarget === 'main') handleSetImageUrl(urls[0]);
            else handleSetRepeatImageUrl(urls[0]);
          }
        }}
      />

      <FolderTemplateSaveModal
        isOpen={isTemplateModalOpen}
        templateSaveType={templateSaveType}
        templateSaveName={templateSaveName}
        setTemplateSaveName={setTemplateSaveName}
        isSavingTemplate={isSavingTemplate}
        onSave={handleSaveTemplate}
        onClose={() => setIsTemplateModalOpen(false)}
      />

      {mediaModalState.isOpen && (
        <ChatMediaModal
          isOpen={mediaModalState.isOpen}
          onClose={() => setMediaModalState((prev) => ({ ...prev, isOpen: false }))}
          onApply={handleApplyMediaBlock}
          initialType={mediaModalState.type}
          initialCaption={mediaModalState.caption}
        />
      )}

      {isVoiceRecorderOpen && (
        <VoiceRecorderModal
          isOpen={isVoiceRecorderOpen}
          onClose={() => setIsVoiceRecorderOpen(false)}
          skipTranscription={true}
          onVoiceProcessed={({ url }) => {
            if (url) {
              setVoiceUrl(url);
              setAudioFormat('voice');
              setAttachmentType('audio');
            }
          }}
        />
      )}

      <ImageBuilderModal
        isOpen={imageBuilderTarget !== null}
        onClose={() => setImageBuilderTarget(null)}
        title="Генерация картинки"
        editorFormat={imageBuilderTarget === 'repeat' ? repeatMessageFormat : messageFormat}
        defaultTargetMode={imageBuilderTarget === 'main_album' ? 'album' : 'photo'}
        initialPrompt={`Стильная обложка для папки Telegram каналов: "${title || 'Бизнес папка'}". Категория: ${categories[0] || 'Бизнес'}.`}
        userId={String(currentUser?.id || currentUser?.telegramId || '16926299042')}
        userBalance={Number(currentUser?.pointsBalance ?? currentUser?.balance ?? 0)}
        onRefreshUser={() => onBalanceUpdated?.(Number(currentUser?.pointsBalance ?? currentUser?.balance ?? 0))}
        onSelectImage={(url) => {
          if (imageBuilderTarget === 'repeat') handleSetRepeatImageUrl(url);
          else if (imageBuilderTarget === 'main_album') {
            setAlbumUrls((prev) => {
              const next = Array.from(new Set([...prev.filter((u) => u && u.trim()), url])).slice(0, 10);
              while (next.length < 2) next.push('');
              return next;
            });
            setAttachmentType('album');
            setIsAttachmentsOpen(true);
            setImageUrl(url);
          } else {
            handleSetImageUrl(url);
          }
          setFeedbackMessage({ type: 'success', text: 'Картинка создана и добавлена!' });
          setImageBuilderTarget(null);
        }}
        onSelectImages={(urls, targetMode) => {
          if (!urls || urls.length === 0) return;
          if (imageBuilderTarget === 'repeat') {
            if (repeatMessageFormat === 'rich') {
              const snippet =
                targetMode === 'slideshow'
                  ? `<tg-slideshow>\n${urls.map((u) => `![](${u})`).join('\n')}\n</tg-slideshow>`
                  : targetMode === 'collage'
                  ? `<tg-collage>\n${urls.map((u) => `![](${u})`).join('\n')}\n</tg-collage>`
                  : `![](${urls[0]})`;
              setRepeatPostText((prev) => (prev.trim() ? `${prev.trim()}\n\n${snippet}` : snippet));
              if (targetMode === 'photo') setRepeatImageUrl(urls[0]);
            } else {
              handleSetRepeatImageUrl(urls[0]);
            }
          } else if (messageFormat === 'v2' || imageBuilderTarget === 'main_album') {
            if (targetMode === 'album' || urls.length > 1 || imageBuilderTarget === 'main_album') {
              const existing = albumUrls.filter((u) => u && u.trim());
              const base = existing.length > 0 ? existing : photoUrl.trim() ? [photoUrl.trim()] : [];
              const updatedAlbum = Array.from(new Set([...base, ...urls])).slice(0, 10);
              while (updatedAlbum.length < 2) updatedAlbum.push('');
              setAlbumUrls(updatedAlbum);
              setAttachmentType('album');
              setPhotoUrl('');
              setImageUrl(updatedAlbum[0] || urls[0]);
              setIsAttachmentsOpen(true);
            } else {
              setPhotoUrl(urls[0]);
              setAttachmentType('photo');
              handleSetImageUrl(urls[0]);
            }
          } else {
            const snippet =
              targetMode === 'slideshow'
                ? `<tg-slideshow>\n${urls.map((u) => `![](${u})`).join('\n')}\n</tg-slideshow>`
                : targetMode === 'collage'
                ? `<tg-collage>\n${urls.map((u) => `![](${u})`).join('\n')}\n</tg-collage>`
                : `![](${urls[0]})`;
            setPostText((prev) => (prev.trim() ? `${prev.trim()}\n\n${snippet}` : snippet));
          }
          setFeedbackMessage({ type: 'success', text: 'Медиа добавлено в пост!' });
          setImageBuilderTarget(null);
        }}
      />
    </>
  );
};
