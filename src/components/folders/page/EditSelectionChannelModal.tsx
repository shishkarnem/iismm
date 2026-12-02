import React from 'react';
import { X, Sparkles, Eye } from 'lucide-react';
import { ChannelAvatarUploader } from '../../selections/ChannelAvatarUploader';
import { CachedMediaImage } from '../../CachedMediaImage';
import { formatIirkyCount } from '../../../shared/pricingConfig';

interface EditSelectionChannelModalProps {
  isOpen: boolean;
  channelTarget: any | null;
  selection: any | null;
  currentUserId: string;
  avatarUrl: string;
  setAvatarUrl: (v: string) => void;
  promoText: string;
  setPromoText: (v: string) => void;
  selectionEditCost: number;
  promoAiTextCost: number;
  fallbackImageCost: number;
  isSaving: boolean;
  onClose: () => void;
  onOpenPreviewWholeSelection: (sel: any) => void;
  onSave: () => void;
  onStatus: (msg: string, type?: 'success' | 'error') => void;
  onRefreshUser?: () => void;
}

export const EditSelectionChannelModal: React.FC<EditSelectionChannelModalProps> = ({
  isOpen,
  channelTarget,
  selection,
  currentUserId,
  avatarUrl,
  setAvatarUrl,
  promoText,
  setPromoText,
  selectionEditCost,
  promoAiTextCost,
  fallbackImageCost,
  isSaving,
  onClose,
  onOpenPreviewWholeSelection,
  onSave,
  onStatus,
  onRefreshUser
}) => {
  if (!isOpen || !channelTarget) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-pink-200">
          <div>
            <h2 className="text-base font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
              Редактирование описания: {channelTarget.channel_name}
            </h2>
            <p className="text-[14px] text-slate-600">
              Редактирование стоит {formatIirkyCount(selectionEditCost)} и проверяется модерацией через функцию 763
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4 text-[14px]">
          <ChannelAvatarUploader
            value={avatarUrl}
            onChange={setAvatarUrl}
            channelName={channelTarget.channel_name || 'Канал'}
            channelUsername={channelTarget.channel_username || ''}
            userId={currentUserId}
            onGenerateAi={async () => {
              try {
                const res = await fetch('/api/protalk/generate-image', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    imagePrompt: `Яркий логотип/аватар Telegram канала ${channelTarget.channel_name}. Профессиональный дизайн.`,
                    userId: currentUserId,
                    prefix: 'sel_chan_img'
                  })
                });
                const data = await res.json();
                if (data.imageUrl || data.url) {
                  setAvatarUrl(data.imageUrl || data.url);
                  const charged = data.costIirky !== undefined ? Number(data.costIirky) : fallbackImageCost;
                  onStatus(`Картинка сгенерирована (списано: ${formatIirkyCount(charged)})`);
                  onRefreshUser?.();
                }
              } catch (e: any) {
                onStatus(e.message, 'error');
              }
            }}
          />

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="text-[14px] font-extrabold text-slate-700">
                Описание канала в подборке (до 200 символов) *
              </label>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await fetch('/api/promo/generate-text', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        userId: currentUserId,
                        type: 'selection_promo',
                        channelName: channelTarget.channel_name,
                        category: selection?.categories?.[0] || 'Бизнес'
                      })
                    });
                    const data = await res.json();
                    if (data.success && data.text) {
                      setPromoText(data.text);
                      onStatus(`Описание сгенерировано (списано: ${formatIirkyCount(promoAiTextCost)})`);
                      onRefreshUser?.();
                    }
                  } catch (e: any) {
                    onStatus(e.message, 'error');
                  }
                }}
                className="text-[14px] font-bold text-orange-600 hover:text-orange-800 flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Сгенерировать ({formatIirkyCount(promoAiTextCost)})</span>
              </button>
            </div>
            <textarea
              rows={4}
              maxLength={200}
              value={promoText}
              onChange={(e) => setPromoText(e.target.value)}
              placeholder="Описание преимуществ канала для подборки..."
              className="w-full p-3 bg-white border border-pink-200 rounded-2xl text-[14px] focus:outline-none focus:ring-2 focus:ring-pink-300"
            />
            <div className="flex justify-between items-center text-[14px] text-slate-600 mt-1">
              <span>Модерация 763 без спам-фильтра и ссылок</span>
              <span className={promoText.length > 190 ? 'text-orange-600 font-bold' : ''}>
                {promoText.length} / 200
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-pink-200/80 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[14px] font-extrabold text-slate-800">
                Предпросмотр карточки в подборке:
              </span>
              <button
                type="button"
                onClick={() => onOpenPreviewWholeSelection(selection)}
                className="text-[14px] font-bold text-sky-700 hover:text-sky-900 flex items-center gap-1 cursor-pointer"
              >
                <Eye className="w-4 h-4 text-sky-600" />
                <span>Пост целиком</span>
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-pink-200 flex items-start gap-3 shadow-2xs">
              {avatarUrl ? (
                <CachedMediaImage
                  src={avatarUrl}
                  alt={channelTarget.channel_name || 'Канал'}
                  className="w-12 h-12 rounded-xl object-cover shrink-0 border border-pink-200"
                />
              ) : (
                <div className="w-12 h-12 rounded-xl bg-pink-100 text-pink-600 flex items-center justify-center font-bold text-[14px] shrink-0">
                  {channelTarget.channel_name?.slice(0, 2)}
                </div>
              )}

              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold text-[14px] text-slate-900">{channelTarget.channel_name}</span>
                  {channelTarget.channel_username && (
                    <span className="text-[14px] text-pink-600 font-bold">{channelTarget.channel_username}</span>
                  )}
                </div>
                <p className="text-[14px] text-slate-700 mt-1 leading-snug break-words">
                  {promoText || 'Здесь будет отображаться ваше рекламное описание канала...'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-2xl bg-white border border-pink-200 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer text-[14px]"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={onSave}
              disabled={isSaving}
              className="px-6 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white font-bold shadow-md hover:opacity-95 transition-all cursor-pointer text-[14px]"
            >
              {isSaving ? 'Модерация...' : `Сохранить (${formatIirkyCount(selectionEditCost)})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
