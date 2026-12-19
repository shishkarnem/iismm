import React from 'react';
import {
  Upload,
  Image as ImageIcon,
  Sparkles,
  Trash2,
  Paperclip,
  Video,
  Film,
  Volume2,
  Layers,
  Mic,
  ChevronDown,
  Loader2,
  Plus,
  Copy,
  File as FileIcon
} from 'lucide-react';
import { FileUpload } from '../../FileUpload';
import { toBrowserMediaProxyUrl } from '../../../constants/proTalkStorage';

interface FolderMediaAttachmentsProps {
  messageFormat: 'v2' | 'rich';
  isAttachmentsOpen: boolean;
  setIsAttachmentsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  attachmentType: 'none' | 'photo' | 'inline_media' | 'album' | 'video' | 'video_note' | 'audio' | 'document';
  setAttachmentType: React.Dispatch<React.SetStateAction<any>>;
  imageUrl: string;
  photoUrl: string;
  setPhotoUrl: React.Dispatch<React.SetStateAction<string>>;
  videoUrl: string;
  setVideoUrl: React.Dispatch<React.SetStateAction<string>>;
  videoNoteUrl: string;
  setVideoNoteUrl: React.Dispatch<React.SetStateAction<string>>;
  albumUrls: string[];
  setAlbumUrls: React.Dispatch<React.SetStateAction<string[]>>;
  audioUrls: string[];
  setAudioUrls: React.Dispatch<React.SetStateAction<string[]>>;
  audioFormat: 'audio' | 'voice';
  setAudioFormat: React.Dispatch<React.SetStateAction<'audio' | 'voice'>>;
  voiceUrl: string;
  setVoiceUrl: React.Dispatch<React.SetStateAction<string>>;
  documentUrls: string[];
  setDocumentUrls: React.Dispatch<React.SetStateAction<string[]>>;
  uploadingAttachmentType: string | null;
  setUploadingAttachmentType: React.Dispatch<React.SetStateAction<string | null>>;
  handleSetImageUrl: (url: string) => void;
  handleImageFileChange: (e: React.ChangeEvent<HTMLInputElement>, target: 'main' | 'repeat') => void;
  onOpenGallery: () => void;
  onOpenImageBuilder: (target: 'main' | 'main_album') => void;
  onOpenMediaConstructor: (type: 'photo' | 'slideshow' | 'collage') => void;
  onOpenVoiceRecorder: () => void;
}

export const FolderMediaAttachments: React.FC<FolderMediaAttachmentsProps> = ({
  messageFormat,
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
  onOpenVoiceRecorder
}) => {
  const renderMultiFileManager = (
    typeTitle: string,
    typeLabel: string,
    acceptFilter: string,
    urls: string[],
    setUrls: React.Dispatch<React.SetStateAction<string[]>>
  ) => {
    const updateSlot = (idx: number, val: string) => {
      setUrls((prev) => {
        const copy = [...prev];
        copy[idx] = val;
        return copy;
      });
    };

    const removeSlot = (idx: number) => {
      setUrls((prev) => {
        const copy = prev.filter((_, i) => i !== idx);
        return copy.length > 0 ? copy : [''];
      });
    };

    const handleBatchUpload = (_key: string, url: string) => {
      setUrls((prev) => {
        const copy = [...prev];
        const emptyIdx = copy.findIndex((u) => !u || !u.trim());
        if (emptyIdx !== -1) {
          copy[emptyIdx] = url;
        } else if (copy.length < 10) {
          copy.push(url);
        }
        return copy;
      });
    };

    const activeCount = urls.filter((u) => u && u.trim()).length;

    return (
      <div className="space-y-3 pt-2 border-t border-pink-200/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <span className="text-[14px] font-bold text-slate-800">{typeTitle}</span>
            <span className="text-[14px] font-mono font-extrabold bg-gradient-to-r from-sky-100 via-pink-100 via-orange-100 to-sky-100 text-pink-700 border border-pink-300 px-2 py-0.5 rounded-lg shadow-2xs tabular-nums">
              {activeCount} / 10
            </span>
            {uploadingAttachmentType === typeTitle && (
              <span className="text-[14px] text-pink-600 font-semibold flex items-center gap-1">
                <Loader2 size={14} className="animate-spin" />
                <span>Загрузка...</span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <FileUpload
              variant="button"
              buttonLabel="Массовая загрузка (до 10)"
              multiple={true}
              accept={acceptFilter}
              onUploadStateChange={(up) => setUploadingAttachmentType(up ? typeTitle : null)}
              onUploaded={handleBatchUpload}
              onBatchUploaded={(items) => {
                if (items && items.length > 0) {
                  setUrls((prev) => {
                    const copy = [...prev].filter((u) => u && u.trim());
                    for (const item of items) {
                      if (item.url && !copy.includes(item.url) && copy.length < 10) {
                        copy.push(item.url);
                      }
                    }
                    while (copy.length < 2 && typeTitle.includes('Альбом')) {
                      copy.push('');
                    }
                    return copy;
                  });
                }
              }}
            />
            {typeTitle.includes('Альбом') && (
              <button
                type="button"
                onClick={() => onOpenImageBuilder('main_album')}
                className="px-3.5 py-2 bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white rounded-xl text-[14px] font-bold shadow-2xs flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
              >
                <Sparkles size={16} />
                <span>Генерация картинки</span>
              </button>
            )}
          </div>
        </div>

        <div className="space-y-2">
          {urls.map((u, idx) => (
            <div key={idx} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <span className="text-[14px] font-mono text-slate-500 w-6 shrink-0 tabular-nums">#{idx + 1}</span>
              <input
                type="url"
                value={u}
                onChange={(e) => updateSlot(idx, e.target.value)}
                placeholder={`URL ${typeLabel} #${idx + 1}`}
                className="flex-1 min-w-[160px] bg-white/90 border border-pink-300 rounded-xl px-3.5 py-2 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500 font-mono shadow-2xs"
              />
              <button
                type="button"
                onClick={() => u && navigator.clipboard?.writeText(u)}
                disabled={!u}
                className="p-2 text-slate-600 hover:text-slate-900 bg-white/80 border border-pink-200 rounded-xl cursor-pointer disabled:opacity-40 shrink-0"
                title="Копировать"
              >
                <Copy size={16} />
              </button>
              <FileUpload
                variant="compact"
                buttonLabel="Файл"
                accept={acceptFilter}
                onUploadStateChange={(up) => setUploadingAttachmentType(up ? `${typeTitle}_${idx}` : null)}
                onUploaded={(_key, uploadedUrl) => updateSlot(idx, uploadedUrl)}
              />
              {urls.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeSlot(idx)}
                  className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer shrink-0"
                  title="Удалить слот"
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          ))}
        </div>

        {urls.length < 10 && (
          <button
            type="button"
            onClick={() => setUrls((prev) => [...prev, ''])}
            className="w-full py-2 border-2 border-dashed border-pink-300 rounded-xl text-pink-700 hover:bg-pink-50/50 text-[14px] font-bold flex items-center justify-center space-x-1 transition-all cursor-pointer"
          >
            <Plus size={16} />
            <span>Добавить слот для {typeLabel} (макс. 10)</span>
          </button>
        )}
      </div>
    );
  };

  if (messageFormat !== 'v2') {
    return (
      <div className="p-4 rounded-3xl bg-gradient-to-r from-sky-50/70 via-pink-50/70 via-orange-50/70 via-pink-50/70 to-sky-50/70 border border-pink-200/90 space-y-3 shadow-2xs backdrop-blur-md">
        <label className="text-[14px] font-bold text-slate-800 block">
          Медиа статьи и иллюстрации лонгрида:
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <label className="px-3 py-1.5 rounded-xl bg-white border border-pink-200 hover:bg-pink-50/50 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs">
            <Upload className="w-4 h-4 text-pink-500" />
            <span>Обложка (фото)</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => handleImageFileChange(e, 'main')}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={onOpenGallery}
            className="px-3 py-1.5 rounded-xl bg-white border border-pink-200 hover:bg-pink-50/50 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
          >
            <ImageIcon className="w-4 h-4 text-pink-500" />
            <span>Из галереи</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenImageBuilder('main')}
            className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs hover:opacity-95"
          >
            <Sparkles className="w-4 h-4" />
            <span>Генерация картинки</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onOpenMediaConstructor('photo')}
            className="px-3 py-1.5 rounded-xl bg-white border border-pink-200 hover:bg-pink-50 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
          >
            <ImageIcon className="w-4 h-4 text-pink-500" />
            <span>+ Картинка в статью</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onOpenMediaConstructor('slideshow')}
            className="px-3 py-1.5 rounded-xl bg-white border border-pink-200 hover:bg-pink-50 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
          >
            <ImageIcon className="w-4 h-4 text-orange-500" />
            <span>+ Карусель (слайды)</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onOpenMediaConstructor('collage')}
            className="px-3 py-1.5 rounded-xl bg-white border border-pink-200 hover:bg-pink-50 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
          >
            <ImageIcon className="w-4 h-4 text-sky-500" />
            <span>+ Коллаж</span>
          </button>
        </div>

        {imageUrl && (
          <div className="mt-2 p-2 rounded-2xl bg-white/80 border border-pink-200 relative inline-block">
            <img
              src={toBrowserMediaProxyUrl(imageUrl) || imageUrl}
              alt="Обложка поста"
              className="max-h-72 w-auto max-w-full rounded-xl object-contain mx-auto shadow-2xs"
            />
            <button
              type="button"
              onClick={() => handleSetImageUrl('')}
              className="absolute top-3 right-3 p-1 rounded-lg bg-white/90 text-rose-500 hover:text-rose-700 shadow-2xs cursor-pointer"
              title="Удалить картинку"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="p-4 rounded-3xl bg-gradient-to-r from-sky-50/70 via-pink-50/70 via-orange-50/70 via-pink-50/70 to-sky-50/70 border border-pink-200/90 space-y-4 shadow-2xs backdrop-blur-md">
      <button
        type="button"
        onClick={() => setIsAttachmentsOpen(!isAttachmentsOpen)}
        className="w-full flex items-center justify-between text-left cursor-pointer"
      >
        <div className="flex items-center space-x-2">
          <Paperclip className="text-pink-500 shrink-0" size={20} />
          <h4 className="text-[14px] font-black bg-gradient-to-r from-sky-500 via-pink-600 via-orange-500 via-pink-600 to-sky-500 bg-clip-text text-transparent">
            Вложения к посту
          </h4>
        </div>
        <div className="flex items-center space-x-2">
          <span className="text-[14px] font-mono text-pink-700 font-extrabold bg-gradient-to-r from-sky-100 via-pink-100 via-orange-100 to-sky-100 px-2.5 py-0.5 rounded-xl border border-pink-300 shadow-2xs">
            {attachmentType === 'none' ? 'Выкл' : 'Включено'}
          </span>
          <ChevronDown size={18} className={`text-pink-600 transition-transform duration-200 ${isAttachmentsOpen ? 'rotate-180' : ''}`} />
        </div>
      </button>

      {isAttachmentsOpen && (
        <div className="space-y-4 pt-3 border-t border-pink-200/80">
          <label className="block text-[14px] font-bold text-slate-800">
            Тип вложения Telegram:
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
            {[
              { id: 'none', label: 'Без медиа', icon: FileIcon },
              { id: 'photo', label: 'Фото', icon: ImageIcon },
              { id: 'album', label: 'Альбом', icon: Layers },
              { id: 'video', label: 'Видео', icon: Video },
              { id: 'video_note', label: 'Кружок', icon: Film },
              { id: 'audio', label: 'Аудио', icon: Volume2 },
              { id: 'document', label: 'Файл', icon: Paperclip }
            ].map((type) => {
              const Icon = type.icon;
              const isSelected = attachmentType === type.id;
              return (
                <button
                  key={type.id}
                  type="button"
                  onClick={() => {
                    setAttachmentType(type.id as any);
                    if (type.id === 'photo') handleSetImageUrl(photoUrl || '');
                    else if (type.id === 'none') handleSetImageUrl('');
                  }}
                  className={`flex flex-col items-center justify-center p-2.5 rounded-2xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 text-white border-transparent shadow-xs'
                      : 'bg-white/80 border-pink-200 text-slate-800 hover:bg-white'
                  }`}
                >
                  <Icon size={18} className={isSelected ? 'text-white' : 'text-pink-500'} />
                  <span className="text-[14px] font-semibold mt-1 text-center">{type.label}</span>
                </button>
              );
            })}
          </div>

          {attachmentType === 'none' && (
            <div className="p-3 rounded-2xl bg-white/80 border border-pink-200 text-[14px] text-slate-600">
              Текст рекламного поста папки будет опубликован в Telegram без прикрепленных медиафайлов.
            </div>
          )}

          {attachmentType === 'photo' && (
            <div className="space-y-2.5 pt-2 border-t border-pink-200/60">
              <span className="text-[14px] text-slate-800 font-bold block">Ссылка на фотографию:</span>
              <input
                type="url"
                value={photoUrl}
                onChange={(e) => {
                  setPhotoUrl(e.target.value);
                  handleSetImageUrl(e.target.value);
                }}
                placeholder="https://... ссылка на фото"
                className="w-full bg-white border border-pink-200 rounded-2xl px-3.5 py-2 text-[14px] text-slate-900 focus:outline-none focus:border-pink-400 font-mono shadow-2xs"
              />
              <div className="flex flex-wrap items-center gap-2">
                <FileUpload
                  variant="compact"
                  buttonLabel="Загрузить фото"
                  accept="image/*"
                  onUploadStateChange={(up) => setUploadingAttachmentType(up ? 'photo' : null)}
                  onUploaded={(_key, url) => {
                    setPhotoUrl(url);
                    handleSetImageUrl(url);
                  }}
                />
                <button
                  type="button"
                  onClick={onOpenGallery}
                  className="px-3 py-2 bg-white hover:bg-pink-50/50 text-slate-800 border border-pink-300 rounded-xl text-[14px] font-bold shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  <ImageIcon size={16} className="text-pink-600" />
                  <span>Из галереи</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenImageBuilder('main')}
                  className="px-3.5 py-2 bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white rounded-xl text-[14px] font-bold shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles size={16} />
                  <span>Генерация картинки</span>
                </button>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoUrl('');
                      handleSetImageUrl('');
                    }}
                    className="p-2.5 text-rose-600 bg-white/85 hover:bg-rose-50 border border-pink-200 rounded-xl cursor-pointer"
                    title="Очистить"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
              {imageUrl && (
                <div className="mt-2 p-2 rounded-2xl bg-white/80 border border-pink-200 relative inline-block">
                  <img
                    src={toBrowserMediaProxyUrl(imageUrl) || imageUrl}
                    alt="Обложка поста"
                    className="max-h-72 w-auto max-w-full rounded-xl object-contain mx-auto shadow-2xs"
                  />
                </div>
              )}
            </div>
          )}

          {attachmentType === 'video' && (
            <div className="space-y-3 pt-2 border-t border-pink-200/60">
              <span className="text-[14px] text-slate-800 font-bold block">URL видеофайла (.mp4):</span>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="url"
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://... ссылка на видео"
                  className="flex-1 min-w-[200px] bg-white border border-pink-200 rounded-2xl px-3.5 py-2 text-[14px] text-slate-900 focus:outline-none focus:border-pink-400 font-mono shadow-2xs"
                />
                <FileUpload
                  variant="compact"
                  buttonLabel="Загрузить видео"
                  accept="video/*"
                  onUploadStateChange={(up) => setUploadingAttachmentType(up ? 'video' : null)}
                  onUploaded={(_k, url) => setVideoUrl(url)}
                />
              </div>
            </div>
          )}

          {attachmentType === 'video_note' && (
            <div className="space-y-3 pt-2 border-t border-pink-200/60">
              <span className="text-[14px] text-slate-800 font-bold block">URL круглого видеосообщения Telegram (.mp4 1:1):</span>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="url"
                  value={videoNoteUrl}
                  onChange={(e) => setVideoNoteUrl(e.target.value)}
                  placeholder="https://... (квадратное короткое видео 1:1)"
                  className="flex-1 min-w-[200px] bg-white border border-pink-200 rounded-2xl px-3.5 py-2 text-[14px] text-slate-900 focus:outline-none focus:border-pink-400 font-mono shadow-2xs"
                />
                <FileUpload
                  variant="compact"
                  buttonLabel="Загрузить кружок"
                  accept="video/*"
                  onUploadStateChange={(up) => setUploadingAttachmentType(up ? 'video_note' : null)}
                  onUploaded={(_k, url) => setVideoNoteUrl(url)}
                />
              </div>
            </div>
          )}

          {attachmentType === 'album' &&
            renderMultiFileManager('Альбом файлов (Фото / Видео):', 'элемента альбома', 'image/*,video/*', albumUrls, setAlbumUrls)}

          {attachmentType === 'audio' && (
            <div className="space-y-4 pt-2 border-t border-pink-200/80">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[14px] font-bold text-slate-800">Формат отправки аудио:</label>
                <button
                  type="button"
                  onClick={onOpenVoiceRecorder}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[14px] font-bold shadow-2xs cursor-pointer"
                >
                  <Mic size={16} />
                  <span>Записать голос</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAudioFormat('audio')}
                  className={`flex items-center justify-center space-x-2 p-2.5 rounded-2xl border text-[14px] font-bold cursor-pointer ${
                    audioFormat === 'audio'
                      ? 'bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white border-transparent'
                      : 'bg-white/80 border-pink-200 text-slate-700'
                  }`}
                >
                  <Volume2 size={16} />
                  <span>Аудиофайл (до 10 файлов)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAudioFormat('voice')}
                  className={`flex items-center justify-center space-x-2 p-2.5 rounded-2xl border text-[14px] font-bold cursor-pointer ${
                    audioFormat === 'voice'
                      ? 'bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white border-transparent'
                      : 'bg-white/80 border-pink-200 text-slate-700'
                  }`}
                >
                  <Mic size={16} />
                  <span>Голосовое сообщение (OGG Opus)</span>
                </button>
              </div>
              {audioFormat === 'voice' ? (
                <div className="space-y-3 p-3.5 bg-white/90 border border-pink-200/90 rounded-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="url"
                      value={voiceUrl}
                      onChange={(e) => setVoiceUrl(e.target.value)}
                      placeholder="https://... ссылка на аудио или запишите голос"
                      className="flex-1 min-w-[200px] bg-white border border-pink-200 rounded-2xl px-3.5 py-2 text-[14px] text-slate-900 font-mono"
                    />
                    <FileUpload
                      variant="compact"
                      buttonLabel="Загрузить"
                      accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac"
                      convertVoiceOgg={true}
                      onUploaded={(_k, url) => {
                        setVoiceUrl(url);
                        setAudioFormat('voice');
                      }}
                    />
                  </div>
                </div>
              ) : (
                renderMultiFileManager('Аудиозаписи (до 10 файлов):', 'аудиофайла', 'audio/*,.mp3,.wav,.ogg,.m4a', audioUrls, setAudioUrls)
              )}
            </div>
          )}

          {attachmentType === 'document' &&
            renderMultiFileManager('Документы / Файлы (до 10):', 'файла', '*/*', documentUrls, setDocumentUrls)}
        </div>
      )}
    </div>
  );
};
