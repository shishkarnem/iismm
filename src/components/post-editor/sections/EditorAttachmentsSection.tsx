import React from 'react';
import {
  ArrowDownToLine,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Music,
  Paperclip,
  Plus,
  Sparkles,
  Trash2,
  Video
} from 'lucide-react';
import { CollapsibleSection } from '../../ui-kit/CollapsibleSection';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import { ResponsiveActionBtn } from '../../ui-kit/ResponsiveActionBtn';
import { FileUpload } from '../../FileUpload';
import { CachedMediaImage } from '../../CachedMediaImage';
import { formatAbsoluteUrl, isVideoMediaUrl } from '../../../utils/urlUtils';
import { toBrowserMediaProxyUrl } from '../../../constants/proTalkStorage';
import { resolveRichExternalAttachmentDisplay } from '../../../utils/formatting/richAttachmentPreviewSync';
import type { RichMediaInsertTab } from '../modals/EditorMediaModal';
import { VideoCompressControl } from '../video/VideoCompressControl';

export type PostAttachmentType =
  | 'none'
  | 'photo'
  | 'album'
  | 'video'
  | 'video_note'
  | 'audio'
  | 'voice'
  | 'document';

interface EditorAttachmentsSectionProps {
  messageFormat: 'rich' | 'markdown_v2' | 'html';
  postText?: string;
  attachmentType: PostAttachmentType;
  onChangeAttachmentType: (next: PostAttachmentType) => void;
  attachmentUrl: string;
  onChangeAttachmentUrl: (url: string) => void;
  attachmentUrls: string[];
  onChangeAttachmentUrls: (urls: string[]) => void;
  audioFormat: 'audio' | 'voice';
  onChangeAudioFormat: (fmt: 'audio' | 'voice') => void;
  onOpenGallerySingle: () => void;
  onOpenGalleryAlbum: () => void;
  onOpenImageBuilderForCover: () => void;
  onOpenImageBuilderForAlbum: () => void;
  onOpenMediaModal?: (tab?: RichMediaInsertTab) => void;
  onMoveAttachmentToText?: () => void;
  userId?: string;
}

function getAttachmentOptions(isRich: boolean): { value: PostAttachmentType; label: string; sublabel: string }[] {
  return [
    {
      value: 'none',
      label: 'Без внешнего медиавложения',
      sublabel: isRich
        ? 'Медиа можно вставлять прямо внутрь статьи (до 50 вложений и 32 000 симв.)'
        : 'До 4096 символов текста'
    },
    {
      value: 'photo',
      label: 'Одна картинка / обложка',
      sublabel: isRich
        ? 'Обложка автоматически показывается в начале Rich-поста в Telegram и ленте'
        : 'Фотография или инфографика (подпись до 1024 симв.)'
    },
    {
      value: 'album',
      label: isRich ? 'Карусель / альбом фото и видео (2–10 файлов)' : 'Альбом фото и видео (2–10 файлов)',
      sublabel: isRich
        ? 'В Rich-формате отправляется нативной каруселью в начале публикации'
        : 'Смешанная серия фото и видеороликов в одном сообщении'
    },
    {
      value: 'video',
      label: 'Видеоролик (MP4)',
      sublabel: isRich
        ? 'Встраивается в Rich-пост видеоплеером (Bot API 10.3)'
        : 'Прямая ссылка на видеофайл'
    },
    {
      value: 'video_note',
      label: 'Видеокружок (круглое видео)',
      sublabel: 'Квадратное видео до 60 секунд'
    },
    {
      value: 'audio',
      label: 'Аудиофайл / подкаст (MP3)',
      sublabel: isRich
        ? 'Встраивается в Rich-пост аудиоплеером (MP3 / M4A)'
        : 'Музыкальная дорожка или выпуск'
    },
    {
      value: 'voice',
      label: 'Голосовое сообщение (OGG)',
      sublabel: isRich
        ? 'Встраивается в Rich-пост голосовым сообщением'
        : 'Голосовая заметка с волной звука'
    },
    {
      value: 'document',
      label: 'Документ / файл (PDF, ZIP, DOCX)',
      sublabel: isRich
        ? 'Встраивается в Rich-пост файлом для скачивания'
        : 'Файл для скачивания подписчиками'
    }
  ];
}

function getSingleUploadAccept(type: PostAttachmentType): string {
  if (type === 'photo') return 'image/*';
  if (type === 'video' || type === 'video_note') return 'video/*';
  if (type === 'audio' || type === 'voice') return 'audio/*,.ogg,.mp3,.m4a';
  return 'image/*,video/*,audio/*,.pdf,.doc,.docx,.zip,.txt';
}

export const EditorAttachmentsSection: React.FC<EditorAttachmentsSectionProps> = ({
  messageFormat,
  postText = '',
  attachmentType,
  onChangeAttachmentType,
  attachmentUrl,
  onChangeAttachmentUrl,
  attachmentUrls,
  onChangeAttachmentUrls,
  audioFormat,
  onChangeAudioFormat,
  onOpenGallerySingle,
  onOpenGalleryAlbum,
  onOpenImageBuilderForCover,
  onOpenImageBuilderForAlbum,
  onOpenMediaModal,
  onMoveAttachmentToText,
  userId
}) => {
  const isRich = messageFormat === 'rich';
  const options = getAttachmentOptions(isRich);
  const currentOpt = options.find((o) => o.value === attachmentType);
  const richDisplay = isRich
    ? resolveRichExternalAttachmentDisplay({
        postText,
        attachmentType,
        attachmentUrl,
        attachmentUrls
      })
    : null;

  const hasSingleMedia = attachmentType !== 'none' && attachmentType !== 'album' && Boolean(attachmentUrl.trim());
  const hasAlbumMedia = attachmentType === 'album' && attachmentUrls.some((u) => Boolean(u.trim()));

  const summary =
    attachmentType === 'none'
      ? isRich
        ? 'Обложка не выбрана · можно добавить фото, карусель или видео в текст'
        : 'Без вложений'
      : attachmentType === 'album'
      ? `Альбом · ${attachmentUrls.filter(Boolean).length} кадр.`
      : currentOpt?.label || 'Медиафайл';

  return (
    <CollapsibleSection
      title={isRich ? 'Медиа и вложения к посту' : 'Вложения к посту'}
      summary={summary}
      icon={<Paperclip size={17} />}
      defaultOpen={attachmentType !== 'none' || isRich}
    >
      <div className="space-y-3.5">
        <GradientSelect
          label={isRich ? 'Внешнее вложение / обложка Rich-поста' : 'Формат вложения'}
          value={attachmentType}
          onChange={(val) => {
            const next = val as PostAttachmentType;
            onChangeAttachmentType(next);
            if (next === 'audio' || next === 'voice') {
              onChangeAudioFormat(next);
            }
          }}
          options={options}
        />

        {(attachmentType === 'audio' || attachmentType === 'voice') && (
          <GradientSelect
            label="Режим отправки звука в Telegram"
            value={audioFormat}
            onChange={(val) => {
              const fmt = val as 'audio' | 'voice';
              onChangeAudioFormat(fmt);
              onChangeAttachmentType(fmt);
            }}
            options={[
              { value: 'audio', label: 'Аудиоплеер с названием файла (MP3 / M4A)' },
              { value: 'voice', label: 'Голосовое сообщение с звуковой волной (OGG)' }
            ]}
          />
        )}

        {isRich && richDisplay?.suppressedByInlineVisual && (
          <div className="p-3 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 border border-pink-400/80 space-y-2">
            <p className="text-[14px] font-medium text-slate-900 leading-snug break-words">
              В тексте Rich-поста уже есть встроенные изображения или карусель, поэтому внешняя обложка не дублируется при отправке в Telegram.
            </p>
            <ResponsiveActionBtn
              icon={<Trash2 size={15} />}
              label="Убрать внешнее вложение"
              variant="outline"
              onClick={() => {
                onChangeAttachmentType('none');
                onChangeAttachmentUrl('');
                onChangeAttachmentUrls([]);
              }}
            />
          </div>
        )}

        {attachmentType !== 'none' && attachmentType !== 'album' && (
          <div className="space-y-3 p-3.5 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 via-pink-50/85 to-sky-50/85 border border-pink-300/80">
            <div>
              <label className="block text-[14px] font-bold mb-1 text-slate-900">
                Ссылка на файл вложения
              </label>
              <input
                type="text"
                value={attachmentUrl}
                onChange={(e) => onChangeAttachmentUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <FileUpload
                variant="compact"
                accept={getSingleUploadAccept(attachmentType)}
                convertVoiceOgg={attachmentType === 'voice'}
                buttonLabel="Загрузить файл"
                onUploaded={(_k, url) => {
                  const clean = formatAbsoluteUrl(url);
                  if (clean) onChangeAttachmentUrl(clean);
                }}
              />

              <ResponsiveActionBtn
                icon={<FolderOpen size={16} />}
                label="Выбрать из галереи"
                title="Открыть мою галерею файлов"
                variant="outline"
                onClick={onOpenGallerySingle}
              />

              {attachmentType === 'photo' && (
                <ResponsiveActionBtn
                  icon={<Sparkles size={16} />}
                  label="Нейроконструктор картинки"
                  title="Сгенерировать обложку (829 🍌🍌🍌, 787 Free, 621 Grok, 826 Flux, 818 Muse, 791 GPT)"
                  variant="vivid"
                  onClick={onOpenImageBuilderForCover}
                />
              )}

              {isRich && hasSingleMedia && onMoveAttachmentToText && (
                <ResponsiveActionBtn
                  icon={<ArrowDownToLine size={16} />}
                  label="Перенести в текст поста"
                  title="Вставить это вложение в нужное место текста статьи и очистить внешнее поле"
                  variant="outline"
                  alwaysShowLabel
                  onClick={onMoveAttachmentToText}
                />
              )}

              {(attachmentUrl || attachmentType !== 'none') && (
                <ResponsiveActionBtn
                  icon={<Trash2 size={16} />}
                  label="Убрать"
                  title="Убрать вложение из поста"
                  variant="danger"
                  showLabelFrom="sm"
                  onClick={() => {
                    onChangeAttachmentUrl('');
                    onChangeAttachmentType('none');
                  }}
                />
              )}
            </div>

            {attachmentType === 'photo' && attachmentUrl && (
              <div className="rounded-xl overflow-hidden border border-pink-300/80 max-w-sm bg-white/75 p-1">
                <CachedMediaImage
                  src={attachmentUrl}
                  alt="Обложка поста"
                  className="w-full max-h-56 object-contain rounded-lg"
                />
              </div>
            )}

            {attachmentType === 'video' && attachmentUrl && (
              <div className="space-y-3">
                <div className="rounded-xl overflow-hidden border border-pink-300/80 max-w-sm bg-white/75">
                  <video src={toBrowserMediaProxyUrl(attachmentUrl)} controls className="w-full max-h-56 object-contain" />
                </div>
                <VideoCompressControl
                  videoUrl={attachmentUrl}
                  userId={userId}
                  onCompressedReady={(url) => onChangeAttachmentUrl(url)}
                />
              </div>
            )}

            {attachmentType === 'video_note' && attachmentUrl && (
              <div className="flex justify-start">
                <video
                  src={toBrowserMediaProxyUrl(attachmentUrl)}
                  controls
                  className="w-36 h-36 rounded-full object-cover border-2 border-pink-400 shadow-sm"
                />
              </div>
            )}

            {(attachmentType === 'audio' || attachmentType === 'voice') && attachmentUrl && (
              <audio src={toBrowserMediaProxyUrl(attachmentUrl)} controls className="w-full max-w-md" />
            )}

            {attachmentType === 'document' && attachmentUrl && (
              <div className="flex items-center gap-2 text-[14px] font-medium text-slate-800 break-all">
                <FileText size={16} className="text-pink-600 shrink-0" />
                <span>{attachmentUrl}</span>
              </div>
            )}
          </div>
        )}

        {attachmentType === 'album' && (
          <div className="space-y-3 p-3.5 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 via-pink-50/85 to-sky-50/85 border border-pink-300/80">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[14px] font-bold text-slate-900 flex items-center gap-1.5">
                <ImageIcon size={16} className="text-pink-600" />
                <span>Кадры альбома ({attachmentUrls.length} / 10)</span>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {attachmentUrls.length < 10 && (
                  <FileUpload
                    variant="compact"
                    multiple
                    accept="image/*,video/*"
                    buttonLabel="Загрузить фото/видео"
                    onUploaded={(_k, url) => {
                      const clean = formatAbsoluteUrl(url);
                      if (clean) {
                        onChangeAttachmentUrls([...attachmentUrls.filter(Boolean), clean].slice(0, 10));
                      }
                    }}
                    onBatchUploaded={(items) => {
                      const urls = items.map((it) => formatAbsoluteUrl(it.url)).filter(Boolean);
                      if (urls.length > 0) {
                        onChangeAttachmentUrls([...attachmentUrls.filter(Boolean), ...urls].slice(0, 10));
                      }
                    }}
                  />
                )}
                <ResponsiveActionBtn
                  icon={<FolderOpen size={15} />}
                  label="Из галереи"
                  variant="outline"
                  onClick={onOpenGalleryAlbum}
                  disabled={attachmentUrls.length >= 10}
                />
                <ResponsiveActionBtn
                  icon={<Sparkles size={15} />}
                  label="Сгенерировать кадр"
                  variant="vivid"
                  onClick={onOpenImageBuilderForAlbum}
                  disabled={attachmentUrls.length >= 10}
                />
                {isRich && hasAlbumMedia && onMoveAttachmentToText && (
                  <ResponsiveActionBtn
                    icon={<ArrowDownToLine size={15} />}
                    label="Вставить каруселью в текст"
                    variant="outline"
                    alwaysShowLabel
                    onClick={onMoveAttachmentToText}
                  />
                )}
              </div>
            </div>

            <div className="space-y-2">
              {attachmentUrls.map((url, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  {url.trim() &&
                    (isVideoMediaUrl(url) ? (
                      <video
                        src={toBrowserMediaProxyUrl(url)}
                        muted
                        playsInline
                        preload="metadata"
                        className="w-10 h-10 rounded-xl object-cover border border-pink-300 shrink-0"
                      />
                    ) : (
                      <CachedMediaImage
                        src={url}
                        alt={`Кадр ${idx + 1}`}
                        className="w-10 h-10 rounded-xl object-cover border border-pink-300 shrink-0"
                      />
                    ))}
                  <input
                    type="text"
                    value={url}
                    onChange={(e) =>
                      onChangeAttachmentUrls(
                        attachmentUrls.map((u, i) => (i === idx ? e.target.value : u))
                      )
                    }
                    placeholder={`Ссылка на фото или видео ${idx + 1} (https://...)`}
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                  />
                  <ResponsiveActionBtn
                    icon={<Trash2 size={15} />}
                    label="Удалить"
                    showLabelFrom="never"
                    variant="danger"
                    onClick={() =>
                      onChangeAttachmentUrls(attachmentUrls.filter((_, i) => i !== idx))
                    }
                  />
                </div>
              ))}
            </div>

            {attachmentUrls.length < 10 && (
              <ResponsiveActionBtn
                icon={<Plus size={15} />}
                label="Добавить поле ссылки"
                variant="outline"
                onClick={() => onChangeAttachmentUrls([...attachmentUrls, ''])}
              />
            )}
            {!isRich && (
              <div className="p-2.5 rounded-xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300/80 text-[14px] text-slate-800 leading-snug">
                Для альбома в формате v2 Telegram не поддерживает инлайн-кнопки — блок кнопок автоматически скрыт.
              </div>
            )}
          </div>
        )}

        {isRich && onOpenMediaModal && (
          <div className="space-y-2.5 p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300/80">
            <div className="space-y-0.5">
              <div className="text-[14px] font-bold text-slate-900">
                Добавить медиа прямо в нужное место текста Rich-поста
              </div>
              <p className="text-[14px] text-slate-700 leading-snug">
                Вставьте картинку, карусель, коллаж, видео, аудио или документ в позицию курсора внутри статьи (до 50 вложений в одном посте).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ResponsiveActionBtn
                icon={<ImageIcon size={15} />}
                label="Картинка"
                variant="vivid"
                alwaysShowLabel
                onClick={() => onOpenMediaModal('photo')}
              />
              <ResponsiveActionBtn
                icon={<Layers size={15} />}
                label="Карусель"
                variant="outline"
                alwaysShowLabel
                onClick={() => onOpenMediaModal('slideshow')}
              />
              <ResponsiveActionBtn
                icon={<LayoutGrid size={15} />}
                label="Коллаж"
                variant="outline"
                alwaysShowLabel
                onClick={() => onOpenMediaModal('collage')}
              />
              <ResponsiveActionBtn
                icon={<Video size={15} />}
                label="Видео"
                variant="outline"
                alwaysShowLabel
                onClick={() => onOpenMediaModal('video')}
              />
              <ResponsiveActionBtn
                icon={<Music size={15} />}
                label="Аудио"
                variant="outline"
                alwaysShowLabel
                onClick={() => onOpenMediaModal('audio')}
              />
              <ResponsiveActionBtn
                icon={<Film size={15} />}
                label="Документ"
                variant="outline"
                alwaysShowLabel
                onClick={() => onOpenMediaModal('document')}
              />
            </div>
          </div>
        )}
      </div>
    </CollapsibleSection>
  );
};
