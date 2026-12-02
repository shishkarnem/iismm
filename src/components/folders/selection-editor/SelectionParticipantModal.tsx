import React from 'react';
import { X, Sparkles } from 'lucide-react';
import { MiniAudioField } from '../../MiniAudioField';
import { CachedMediaImage } from '../../CachedMediaImage';
import { SelectionParticipantItem } from './selectionEditorUtils';

interface SelectionParticipantModalProps {
  editingChannel: SelectionParticipantItem | null;
  setEditingChannel: React.Dispatch<React.SetStateAction<SelectionParticipantItem | null>>;
  isAddingNewChannel: boolean;
  isLoadingChannelAvatar: boolean;
  onClose: () => void;
  onFetchAvatar: (usernameOverride?: string) => void;
  onOpenChannelGallery: () => void;
  onOpenSlideshow: () => void;
  onOpenImageBuilder: () => void;
  onSave: () => void;
}

export const SelectionParticipantModal: React.FC<SelectionParticipantModalProps> = ({
  editingChannel,
  setEditingChannel,
  isAddingNewChannel,
  isLoadingChannelAvatar,
  onClose,
  onFetchAvatar,
  onOpenChannelGallery,
  onOpenSlideshow,
  onOpenImageBuilder,
  onSave
}) => {
  if (!editingChannel) return null;

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-3 bg-sky-100/55 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-lg p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4 text-slate-800">
        <div className="flex items-center justify-between pb-3 border-b border-pink-200">
          <h3 className="text-base font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
            {isAddingNewChannel ? 'Добавить канал в подборку' : `Редактирование канала «${editingChannel.channel_name}»`}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3.5 text-[14px]">
          <div>
            <label className="block text-[14px] font-bold text-slate-800 mb-1">
              Название канала *
            </label>
            <input
              type="text"
              value={editingChannel.channel_name}
              onChange={(e) => setEditingChannel({ ...editingChannel, channel_name: e.target.value })}
              placeholder="Например: Бизнес инсайты"
              className="w-full px-3.5 py-2 bg-white rounded-xl border border-pink-200 text-slate-900 font-medium text-[14px]"
            />
          </div>

          <div>
            <label className="block text-[14px] font-bold text-slate-800 mb-1">
              Юзернейм канала (без @)
            </label>
            <input
              type="text"
              value={editingChannel.channel_username}
              onChange={(e) => setEditingChannel({ ...editingChannel, channel_username: e.target.value.replace(/^@/, '') })}
              onBlur={() => {
                if (editingChannel.channel_username && !editingChannel.channel_avatar_url) {
                  onFetchAvatar(editingChannel.channel_username);
                }
              }}
              placeholder="channel_username"
              className="w-full px-3.5 py-2 bg-white rounded-xl border border-pink-200 text-slate-900 font-medium text-[14px]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1 flex-wrap gap-1">
              <label className="text-[14px] font-bold text-slate-800">
                Аватар / картинка канала
              </label>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  disabled={isLoadingChannelAvatar}
                  onClick={() => onFetchAvatar()}
                  className="text-[14px] font-bold text-sky-700 hover:text-sky-900 cursor-pointer disabled:opacity-50"
                >
                  {isLoadingChannelAvatar ? 'Синхронизация...' : 'Загрузить из Telegram'}
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={onOpenChannelGallery}
                  className="text-[14px] font-bold text-pink-700 hover:text-pink-900 cursor-pointer"
                >
                  Из галереи
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={onOpenSlideshow}
                  className="text-[14px] font-bold text-orange-600 hover:text-orange-800 cursor-pointer"
                >
                  + Слайдер
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={onOpenImageBuilder}
                  className="px-2.5 py-1 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold cursor-pointer inline-flex items-center gap-1 shadow-2xs hover:opacity-95"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Генерация картинки</span>
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={editingChannel.channel_avatar_url}
                onChange={(e) => setEditingChannel({ ...editingChannel, channel_avatar_url: e.target.value })}
                placeholder="URL картинки аватара"
                className="flex-1 px-3.5 py-2 bg-white rounded-xl border border-pink-200 text-slate-900 text-[14px]"
              />
              {editingChannel.channel_avatar_url && (
                <CachedMediaImage
                  src={editingChannel.channel_avatar_url}
                  alt={editingChannel.channel_name || 'Аватар канала'}
                  className="w-10 h-10 rounded-xl object-cover border border-pink-200 shrink-0"
                />
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[14px] font-bold text-slate-800">
                Описание канала (до 200 символов)
              </label>
              <MiniAudioField
                currentValue={editingChannel.promo_text}
                onTranscript={(text) => {
                  setEditingChannel({ ...editingChannel, promo_text: text.slice(0, 200) });
                }}
                size="sm"
                buttonText="Голос"
              />
            </div>
            <textarea
              rows={3}
              maxLength={200}
              value={editingChannel.promo_text}
              onChange={(e) => setEditingChannel({ ...editingChannel, promo_text: e.target.value })}
              placeholder="Краткое емкое описание преимуществ канала..."
              className="w-full p-3 bg-white rounded-2xl border border-pink-200 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-300"
            />
            <div className="flex justify-end text-[14px] text-slate-600 mt-0.5">
              <span className={editingChannel.promo_text.length > 190 ? 'text-orange-600 font-bold' : ''}>
                {editingChannel.promo_text.length} / 200
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-pink-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-2xl bg-white border border-pink-200 text-slate-700 font-bold text-[14px] cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={onSave}
              className="px-5 py-2 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white font-bold text-[14px] shadow-xs cursor-pointer hover:opacity-95"
            >
              Сохранить
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
