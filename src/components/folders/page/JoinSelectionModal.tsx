import React from 'react';
import { X, PlusCircle, Check, Sparkles } from 'lucide-react';
import { ChannelAvatarUploader } from '../../selections/ChannelAvatarUploader';
import { CachedMediaImage } from '../../CachedMediaImage';
import { formatIirkyCount } from '../../../shared/pricingConfig';

interface JoinSelectionModalProps {
  isOpen: boolean;
  selection: any | null;
  channels: any[];
  currentUserId: string;
  selectedChannelId: string;
  setSelectedChannelId: (id: string) => void;
  avatarUrl: string;
  setAvatarUrl: (url: string) => void;
  promoText: string;
  setPromoText: (txt: string) => void;
  selectionJoinCost: number;
  selectionModerationCost: number;
  promoAiTextCost: number;
  totalJoinCost: number;
  isGeneratingImage: boolean;
  isGeneratingPromo: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onNavigateChannels: () => void;
  onGenerateImageAi: () => void;
  onGeneratePromoAi: () => void;
  onSubmit: () => void;
}

export const JoinSelectionModal: React.FC<JoinSelectionModalProps> = ({
  isOpen,
  selection,
  channels,
  currentUserId,
  selectedChannelId,
  setSelectedChannelId,
  avatarUrl,
  setAvatarUrl,
  promoText,
  setPromoText,
  selectionJoinCost,
  selectionModerationCost,
  promoAiTextCost,
  totalJoinCost,
  isGeneratingImage,
  isGeneratingPromo,
  isSubmitting,
  onClose,
  onNavigateChannels,
  onGenerateImageAi,
  onGeneratePromoAi,
  onSubmit
}) => {
  if (!isOpen || !selection) return null;

  const selectedChan = channels.find((c) => String(c.id) === String(selectedChannelId));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-100/95 via-pink-100/95 via-orange-100/95 via-pink-100/95 to-sky-100/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-pink-200">
          <h2 className="text-base font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
            Участие в подборке «{selection.header_title || selection.title}»
          </h2>
          <button onClick={onClose} className="p-1.5 text-slate-600 hover:text-slate-900 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4 text-[14px]">
          <div className="p-3 rounded-2xl bg-white/80 border border-sky-200/80 text-[14px] text-slate-800 leading-relaxed">
            Стоимость участия:{' '}
            <strong>
              {formatIirkyCount(selectionJoinCost)} за участие + {formatIirkyCount(selectionModerationCost)} за нейромодерацию (Функция 763)
            </strong>
            . Проверяется отсутствие ненормативной лексики, законы РФ и соответствие категории.
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <label className="block text-[14px] font-extrabold text-slate-800">
                Выберите канал для подборки:
              </label>
              <button
                type="button"
                onClick={onNavigateChannels}
                className="text-[14px] font-bold text-pink-600 hover:text-pink-800 flex items-center gap-1 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Подключить канал</span>
              </button>
            </div>

            {channels.length === 0 ? (
              <div className="p-5 rounded-2xl bg-white border border-pink-200 text-center space-y-3">
                <p className="text-[14px] text-slate-700">
                  У вас пока нет подключенных каналов в системе
                </p>
                <button
                  type="button"
                  onClick={onNavigateChannels}
                  className="px-5 py-2.5 rounded-2xl text-[14px] font-bold bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-xs cursor-pointer inline-flex items-center gap-2"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>Перейти к подключению каналов</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {channels.map((ch) => {
                  const isSelected = String(selectedChannelId) === String(ch.id);
                  const subs = ch.subscribers || ch.subscribersCount || 0;
                  const meetsThreshold = subs >= Number(selection.min_subscribers || 0);
                  const existingRec = (selection.channels || []).find((c: any) => String(c.channel_id) === String(ch.id));
                  const isAlreadyActive = existingRec?.status === 'active';
                  const isInvitedReanimate = existingRec?.status === 'invited';

                  return (
                    <div
                      key={ch.id}
                      onClick={() => {
                        setSelectedChannelId(String(ch.id));
                        setAvatarUrl(existingRec?.channel_avatar_url || ch.photoUrl || ch.avatarUrl || '');
                        setPromoText(String(existingRec?.promo_text || ch.description || ch.bio || '').trim().slice(0, 200));
                      }}
                      className={`p-3 rounded-2xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                        isSelected ? 'bg-white border-pink-500 shadow-sm ring-1 ring-pink-400' : 'bg-white/80 border-pink-100 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {ch.photoUrl || ch.avatarUrl ? (
                          <CachedMediaImage
                            src={ch.photoUrl || ch.avatarUrl}
                            alt={ch.name || 'Канал'}
                            className="w-10 h-10 rounded-xl object-cover shrink-0 border border-pink-200"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-xl bg-pink-100 text-pink-600 flex items-center justify-center font-bold text-[14px] shrink-0">
                            {ch.name?.slice(0, 2)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <span className="font-bold text-[14px] text-slate-900 block truncate">{ch.name || ch.title}</span>
                          <span className="text-[14px] text-slate-600 block truncate">
                            {ch.username || ch.telegramUsername || ''} • {subs} подписчиков
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0 flex items-center gap-1.5 flex-wrap justify-end">
                        {isAlreadyActive && (
                          <span className="text-[14px] text-sky-900 font-bold px-2 py-0.5 rounded-lg bg-sky-100 border border-sky-200">
                            В подборке
                          </span>
                        )}
                        {isInvitedReanimate && (
                          <span className="text-[14px] text-amber-900 font-bold px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-300">
                            Приглашён
                          </span>
                        )}
                        {!meetsThreshold && (
                          <span className="text-[14px] text-orange-800 font-bold px-2 py-0.5 rounded-lg bg-orange-100">
                            Ниже порога
                          </span>
                        )}
                        <div
                          className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                            isSelected ? 'border-pink-600 bg-pink-600 text-white' : 'border-slate-300'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                      </div>
                    </div>
                  );
                })}

                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={onNavigateChannels}
                    className="text-[14px] font-bold text-sky-700 hover:text-sky-900 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <PlusCircle className="w-4 h-4 text-sky-600" />
                    <span>Подключить еще один канал в систему</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <ChannelAvatarUploader
            value={avatarUrl}
            onChange={(url) => setAvatarUrl(url)}
            channelName={selectedChan?.name || 'Канал'}
            channelUsername={selectedChan?.username || ''}
            userId={currentUserId}
            onGenerateAi={onGenerateImageAi}
            isGeneratingAi={isGeneratingImage}
          />

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="text-[14px] font-extrabold text-slate-700">
                Описание канала в подборке (до 200 знаков) *
              </label>
              <button
                type="button"
                onClick={onGeneratePromoAi}
                disabled={isGeneratingPromo}
                className="text-[14px] font-bold text-orange-600 hover:text-orange-800 flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Сгенерировать ({formatIirkyCount(promoAiTextCost)})</span>
              </button>
            </div>
            <textarea
              rows={3}
              maxLength={200}
              value={promoText}
              onChange={(e) => setPromoText(e.target.value)}
              placeholder="Ёмкое описание преимуществ вашего канала для читателей подборки..."
              className="w-full p-3 bg-white border border-pink-200 rounded-2xl text-[14px] focus:outline-none focus:ring-2 focus:ring-pink-300"
            />
            <div className="flex justify-between items-center text-[14px] text-slate-600 mt-1">
              <span>Модерация через 763 функцию без проверки на спам и ссылки</span>
              <span className={promoText.length > 190 ? 'text-orange-600 font-bold' : ''}>
                {promoText.length} / 200
              </span>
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
              onClick={onSubmit}
              disabled={isSubmitting}
              className="px-6 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white font-bold shadow-md hover:opacity-95 transition-all cursor-pointer text-[14px]"
            >
              {isSubmitting ? 'Модерация...' : `Оплатить ${formatIirkyCount(totalJoinCost)} и вступить`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
