import React from 'react';
import {
  X,
  ExternalLink,
  MessageCircle,
  Eye,
  ThumbsUp,
  Share2,
  Edit3,
  Info,
  Folder,
  Copy,
  AlertTriangle,
  CalendarPlus,
  Trash2
} from 'lucide-react';
import { NeurosphereLoader } from '../../loaders/NeurosphereLoader';
import { CachedMediaImage } from '../../CachedMediaImage';
import { formatIirkyCount } from '../../../shared/pricingConfig';
import { getFolderStatusMeta } from '../../../shared/promoLifecycle';
import { formatMskDateDisplay } from '../../../utils/timezones';

export interface RecruitmentCutoffWarningTarget {
  folder: any;
  error: string;
  acceptedCount: number;
  minParticipants: number;
}

interface PromoSecondaryModalsProps {
  currentUser: any;
  selectionEditCost: number;
  isContactAuthorModalOpen: boolean;
  setIsContactAuthorModalOpen: (v: boolean) => void;
  selectedTargetItem: any | null;
  onNavigate: (path: string) => void;
  isRejectModalOpen: boolean;
  setIsRejectModalOpen: (v: boolean) => void;
  selectedParticipantTarget: any | null;
  rejectReason: string;
  setRejectReason: (v: string) => void;
  onConfirmReject: () => void;
  isSelectionResultsModalOpen: boolean;
  setIsSelectionResultsModalOpen: (v: boolean) => void;
  isLoadingResults: boolean;
  resultsData: any | null;
  onFinalizeResults: (id: string) => void;
  channelDetailModal: { channel: any; selection: any } | null;
  setChannelDetailModal: (v: { channel: any; selection: any } | null) => void;
  isUserChannel: (c: any) => boolean;
  isItemOrganizer: (item: any) => boolean;
  onOpenEditChannel: (channel: any, selection: any) => void;
  onOpenPreviewSelection: (selection: any) => void;
  isFolderInfoModalOpen: boolean;
  setIsFolderInfoModalOpen: (v: boolean) => void;
  infoModalFolder: any | null;
  getInviteUrl: (type: 'folder' | 'selection', item: any) => string;
  getTmaInviteUrl: (type: 'folder' | 'selection', item: any) => string;
  onCopyToClipboard: (text: string, msg?: string) => void;
  cutoffWarning: RecruitmentCutoffWarningTarget | null;
  onCloseCutoffWarning: () => void;
  onPostponeFolderWeek: (folder: any) => void;
  onRequestDeleteFolderFromWarning: (folder: any) => void;
}

export const PromoSecondaryModals: React.FC<PromoSecondaryModalsProps> = ({
  currentUser,
  selectionEditCost,
  isContactAuthorModalOpen,
  setIsContactAuthorModalOpen,
  selectedTargetItem,
  onNavigate,
  isRejectModalOpen,
  setIsRejectModalOpen,
  selectedParticipantTarget,
  rejectReason,
  setRejectReason,
  onConfirmReject,
  isSelectionResultsModalOpen,
  setIsSelectionResultsModalOpen,
  isLoadingResults,
  resultsData,
  onFinalizeResults,
  channelDetailModal,
  setChannelDetailModal,
  isUserChannel,
  isItemOrganizer,
  onOpenEditChannel,
  onOpenPreviewSelection,
  isFolderInfoModalOpen,
  setIsFolderInfoModalOpen,
  infoModalFolder,
  getInviteUrl,
  getTmaInviteUrl,
  onCopyToClipboard,
  cutoffWarning,
  onCloseCutoffWarning,
  onPostponeFolderWeek,
  onRequestDeleteFolderFromWarning
}) => {
  return (
    <>
      {/* CONTACT AUTHOR */}
      {isContactAuthorModalOpen && selectedTargetItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md">
          <div className="w-full max-w-md p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-pink-200">
              <h2 className="text-base font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
                Связь с организатором: {selectedTargetItem.author_name}
              </h2>
              <button onClick={() => setIsContactAuthorModalOpen(false)} className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-[14px]">
              <p className="text-[14px] text-slate-700 leading-relaxed">
                Если ваш канал не проходит по минимальному порогу подписчиков или вы хотите участвовать платно без публикации поста у себя — напишите организатору напрямую:
              </p>

              <div className="space-y-2">
                {selectedTargetItem.author_username && (
                  <a
                    href={`https://t.me/${selectedTargetItem.author_username.replace('@', '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white font-bold flex items-center justify-center gap-2 shadow-sm hover:opacity-95 transition-all text-[14px]"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Написать в Telegram (@{selectedTargetItem.author_username.replace('@', '')})</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsContactAuthorModalOpen(false);
                    onNavigate(`/social/messages?with=${selectedTargetItem.author_id}`);
                  }}
                  className="w-full py-3 px-4 rounded-2xl bg-white border border-pink-200 text-slate-800 font-bold flex items-center justify-center gap-2 hover:bg-pink-50 transition-all cursor-pointer text-[14px]"
                >
                  <MessageCircle className="w-4 h-4 text-pink-600" />
                  <span>Написать во внутренний чат соцсети ИИSMM</span>
                </button>
              </div>

              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => setIsContactAuthorModalOpen(false)}
                  className="text-[14px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Закрыть
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REJECT PARTICIPANT */}
      {isRejectModalOpen && selectedParticipantTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md">
          <div className="w-full max-w-md p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-pink-200">
              <h2 className="text-base font-black text-rose-700">
                Отклонить участие канала «{selectedParticipantTarget.channel_name}»
              </h2>
              <button onClick={() => setIsRejectModalOpen(false)} className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-[14px]">
              <p className="text-[14px] text-slate-700">
                Укажите причину отказа. Участнику сразу придет оповещение в личку Telegram и в уведомления веб-кабинета.
              </p>

              <textarea
                rows={3}
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Причина отказа (например: неподходящая тематика, низкая вовлеченность аудитории)..."
                className="w-full p-3 bg-white border border-rose-200 rounded-2xl text-[14px] focus:outline-none focus:ring-2 focus:ring-rose-300"
              />

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsRejectModalOpen(false)}
                  className="px-4 py-2.5 rounded-2xl bg-white border border-pink-200 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer text-[14px]"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={onConfirmReject}
                  className="px-5 py-2.5 rounded-2xl bg-rose-600 text-white font-bold hover:bg-rose-700 transition-all cursor-pointer text-[14px]"
                >
                  Подтвердить отказ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SELECTION RESULTS */}
      {isSelectionResultsModalOpen && selectedTargetItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto">
          <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-pink-200">
              <div>
                <h2 className="text-lg font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
                  Итоги взаимного пиара: {selectedTargetItem.header_title}
                </h2>
                <p className="text-[14px] text-slate-600">
                  Анализ результатов взаимного продвижения спустя 3 суток
                </p>
              </div>
              <button onClick={() => setIsSelectionResultsModalOpen(false)} className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {isLoadingResults ? (
              <NeurosphereLoader variant="inline" label="Загрузка аналитики..." />
            ) : resultsData ? (
              <div className="space-y-4 text-[14px]">
                <div className="p-4 rounded-2xl bg-white/80 border border-pink-200 space-y-2">
                  <span className="text-[14px] font-extrabold text-slate-800 block">
                    Средний результат по всем участникам подборки:
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-[14px]">
                    <div className="p-2.5 rounded-xl bg-orange-50 border border-orange-100">
                      <span className="text-slate-600 block text-[14px]">Прирост подп.</span>
                      <strong className="text-orange-700 text-[14px]">+{resultsData.averages?.avgDeltaSubscribers || 0}</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-100">
                      <span className="text-slate-600 block text-[14px]">Просмотры</span>
                      <strong className="text-sky-700 text-[14px]">{resultsData.averages?.avgViews?.toLocaleString() || 0}</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-pink-50 border border-pink-100">
                      <span className="text-slate-600 block text-[14px]">Лайки / реакции</span>
                      <strong className="text-pink-700 text-[14px]">{resultsData.averages?.avgLikes || 0}</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-100">
                      <span className="text-slate-600 block text-[14px]">Репосты</span>
                      <strong className="text-indigo-700 text-[14px]">{resultsData.averages?.avgReposts || 0}</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-purple-50 border border-purple-100 col-span-2 sm:col-span-1">
                      <span className="text-slate-600 block text-[14px]">Комментарии</span>
                      <strong className="text-purple-700 text-[14px]">{resultsData.averages?.avgComments || 0}</strong>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-[14px] font-extrabold text-slate-800 block">Результаты по каждому каналу:</span>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {resultsData.channels?.map((c: any) => (
                      <div key={c.id} className="p-3 rounded-2xl bg-white border border-pink-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[14px]">
                        <div className="flex items-center gap-2.5">
                          {c.channel_avatar_url ? (
                            <CachedMediaImage
                              src={c.channel_avatar_url}
                              alt={c.channel_name || 'Канал'}
                              className="w-10 h-10 rounded-xl object-cover shrink-0 border border-pink-200"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-pink-100 text-pink-600 flex items-center justify-center font-bold text-[14px]">
                              {c.channel_name?.slice(0, 2)}
                            </div>
                          )}
                          <div>
                            <span className="font-bold text-slate-900 text-[14px] block">{c.channel_name}</span>
                            <span className="text-slate-600 text-[14px]">
                              Было: {c.subscribers_initial} → Стало: {c.subscribers_final}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 font-semibold text-slate-700 text-[14px]">
                          <span className="text-orange-600 font-extrabold text-[14px]">+{c.subscribers_delta} подп.</span>
                          <span className="text-sky-700 flex items-center gap-1 text-[14px]">
                            <Eye className="w-4 h-4" />
                            <span>{c.views_count?.toLocaleString()}</span>
                          </span>
                          <span className="text-pink-600 flex items-center gap-1 text-[14px]">
                            <ThumbsUp className="w-4 h-4" />
                            <span>{c.likes_count}</span>
                          </span>
                          <span className="text-indigo-600 flex items-center gap-1 text-[14px]">
                            <Share2 className="w-4 h-4" />
                            <span>{c.reposts_count}</span>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {selectedTargetItem.author_id === currentUser?.id && selectedTargetItem.status !== 'results' && (
                  <div className="pt-3 border-t border-pink-200 flex justify-end">
                    <button
                      onClick={() => onFinalizeResults(selectedTargetItem.id)}
                      className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white font-bold shadow-md hover:opacity-95 transition-all cursor-pointer text-[14px]"
                    >
                      Зафиксировать итоги и разослать всем в личку Telegram
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* CHANNEL DETAIL MODAL */}
      {channelDetailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto">
          <div className="w-full max-w-lg p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-pink-200">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-pink-500"></span>
                <h2 className="text-base font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
                  Канал в подборке
                </h2>
              </div>
              <button onClick={() => setChannelDetailModal(null)} className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-white/90 border border-pink-200 space-y-3 shadow-2xs">
              <div className="flex items-center gap-3">
                {channelDetailModal.channel.channel_avatar_url ? (
                  <CachedMediaImage
                    src={channelDetailModal.channel.channel_avatar_url}
                    alt={channelDetailModal.channel.channel_name || 'Канал'}
                    className="w-14 h-14 rounded-2xl object-cover border border-pink-200 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-pink-100 text-pink-600 flex items-center justify-center font-bold text-base shrink-0">
                    {channelDetailModal.channel.channel_name?.slice(0, 2)}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-base text-slate-900">{channelDetailModal.channel.channel_name}</span>
                    {isUserChannel(channelDetailModal.channel) && (
                      <span className="px-2 py-0.5 rounded-lg bg-pink-100 text-pink-800 text-[14px] font-black flex items-center gap-1">
                        ⭐ Ваш канал в подборке
                      </span>
                    )}
                  </div>
                  <span className="text-[14px] text-pink-600 font-bold block">{channelDetailModal.channel.channel_username}</span>
                  <span className="text-[14px] text-slate-600">
                    {channelDetailModal.channel.subscribers_initial || 0} подписчиков
                  </span>
                </div>
              </div>

              <div>
                <strong className="text-slate-800 text-[14px] block mb-1">Рекламный текст в посте подборки (до 200 символов):</strong>
                <p className="text-[14px] text-slate-700 p-3 rounded-xl bg-slate-50 border border-pink-100 leading-relaxed whitespace-pre-line break-words">
                  {channelDetailModal.channel.promo_text}
                </p>
              </div>

              <div className="flex items-center justify-between text-[14px] text-slate-600 pt-1">
                <span>Модерация через функцию 763:</span>
                <span className="font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-md border border-sky-200">Одобрено</span>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              {(isUserChannel(channelDetailModal.channel) || isItemOrganizer(channelDetailModal.selection)) && (
                <button
                  type="button"
                  onClick={() => {
                    const { channel, selection } = channelDetailModal;
                    setChannelDetailModal(null);
                    onOpenEditChannel(channel, selection);
                  }}
                  className="w-full py-3 px-4 rounded-2xl text-[14px] font-bold bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-xs hover:opacity-95 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>Редактировать рекламу канала ({formatIirkyCount(selectionEditCost)})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const { selection } = channelDetailModal;
                  setChannelDetailModal(null);
                  onOpenPreviewSelection(selection);
                }}
                className="w-full py-3 px-4 rounded-2xl text-[14px] font-bold bg-white border border-sky-300 text-sky-800 hover:bg-sky-50 transition-all flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
              >
                <Eye className="w-4 h-4 text-sky-600" />
                <span>Предпросмотр поста с подборкой</span>
              </button>

              {channelDetailModal.channel.channel_username && (
                <a
                  href={`https://t.me/${channelDetailModal.channel.channel_username.replace('@', '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full py-2.5 px-4 rounded-2xl text-[14px] font-bold bg-white border border-pink-200 text-slate-700 hover:bg-pink-50 transition-all flex items-center justify-center gap-2 text-center"
                >
                  <ExternalLink className="w-4 h-4 text-slate-500" />
                  <span>Открыть канал в Telegram</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* FOLDER INFO MODAL */}
      {isFolderInfoModalOpen && infoModalFolder && (() => {
        const statusMeta = getFolderStatusMeta(infoModalFolder.status);
        const minParticipants = Math.max(1, Number(infoModalFolder.min_participants || 10));
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto">
            <div className="w-full max-w-xl p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-pink-200">
                <div className="flex items-center gap-2">
                  <span className="p-1.5 rounded-xl bg-sky-100 text-sky-700">
                    <Info className="w-5 h-5" />
                  </span>
                  <h2 className="text-lg font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
                    Информация и правила папки
                  </h2>
                </div>
                <button type="button" onClick={() => setIsFolderInfoModalOpen(false)} className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-[14px]">
                <div className="p-4 rounded-2xl bg-white/85 border border-pink-200 space-y-2.5 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-black text-slate-900 leading-snug">{infoModalFolder.title}</h3>
                    <span className={`px-2.5 py-0.5 rounded-xl font-bold text-[14px] ${statusMeta.badgeClass}`}>
                      {statusMeta.label}
                    </span>
                  </div>

                  <div className="text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
                    <span>
                      Организатор: <strong className="text-slate-800">{infoModalFolder.author_name}</strong>{' '}
                      {infoModalFolder.author_username && `(@${infoModalFolder.author_username.replace('@', '')})`}
                    </span>
                    <span>
                      Часовой пояс: <strong className="text-slate-800">{infoModalFolder.timezone || 'Europe/Moscow (МСК)'}</strong>
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {infoModalFolder.categories?.map((cat: string) => (
                      <span key={cat} className="px-2.5 py-0.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-800 font-bold text-[14px]">
                        {cat}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="p-3 rounded-2xl bg-white/85 border border-pink-200">
                    <span className="text-slate-600 text-[14px] block">Участники (со спонсорами)</span>
                    <span className="font-extrabold text-slate-900 text-[14px]">
                      {infoModalFolder.participantsCount || 0} из {infoModalFolder.max_participants} · мин. {minParticipants}
                    </span>
                  </div>
                  <div className="p-3 rounded-2xl bg-white/85 border border-pink-200">
                    <span className="text-slate-600 text-[14px] block">Минимум подписчиков</span>
                    <span className="font-extrabold text-slate-900 text-[14px]">от {infoModalFolder.min_subscribers}</span>
                  </div>
                  <div className="p-3 rounded-2xl bg-white/85 border border-pink-200">
                    <span className="text-slate-600 text-[14px] block">Дата публикации</span>
                    <span className="font-extrabold text-slate-900 text-[14px]">
                      {formatMskDateDisplay(infoModalFolder.scheduled_at).fullStr}
                    </span>
                  </div>
                </div>

                {infoModalFolder.recruitment_deadline_at && (
                  <div className="p-3 rounded-2xl bg-white/85 border border-pink-200 flex items-center justify-between gap-2">
                    <span className="text-slate-700 font-medium">Набор участников открыт до:</span>
                    <span className="font-bold text-slate-900">
                      {formatMskDateDisplay(infoModalFolder.recruitment_deadline_at).fullStr}
                    </span>
                  </div>
                )}

                {infoModalFolder.repeat_post_enabled === 1 && (
                  <div className="p-3 rounded-2xl bg-white/85 border border-pink-200 flex items-center justify-between gap-2">
                    <span className="text-slate-700 font-medium">Повторный пост папки:</span>
                    <span className="font-bold text-slate-900">
                      {infoModalFolder.repeat_scheduled_at
                        ? formatMskDateDisplay(infoModalFolder.repeat_scheduled_at).fullStr
                        : 'Включен'}
                    </span>
                  </div>
                )}

                <div className="p-4 rounded-2xl bg-white/85 border border-pink-200 space-y-1.5 shadow-2xs">
                  <span className="font-extrabold text-slate-900 block">Правила размещения и условия участия:</span>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-line">
                    {infoModalFolder.rules_instruction || '48 часов в ленте, 3 часа в топе'}
                  </p>
                  <div className="pt-2 border-t border-pink-100 text-[14px] text-slate-600 flex flex-col gap-1">
                    <span>• Спонсоры папки освобождаются от порогов подписчиков, но учитываются в общем минимальном пороге каналов</span>
                    <span>• Участник может индивидуально сместить время выхода поста на своем канале до 24 часов вперёд</span>
                  </div>
                </div>

                {infoModalFolder.telegram_folder_link && (
                  <div className="p-3.5 rounded-2xl bg-sky-50/80 border border-sky-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
                    <div className="min-w-0">
                      <span className="font-bold text-sky-950 block text-[14px]">Инвайт-ссылка на папку в Telegram:</span>
                      <span className="text-sky-800 text-[14px] truncate block">{infoModalFolder.telegram_folder_link}</span>
                    </div>
                    <a
                      href={infoModalFolder.telegram_folder_link}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white font-bold text-[14px] shrink-0 inline-flex items-center gap-1.5 shadow-2xs hover:opacity-95"
                    >
                      <Folder className="w-4 h-4" />
                      <span>Открыть папку</span>
                    </a>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-pink-200">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onCopyToClipboard(getInviteUrl('folder', infoModalFolder), 'Реферальная ссылка скопирована')}
                    className="px-3 py-2 rounded-xl bg-white border border-pink-200 text-slate-700 hover:bg-pink-50 text-[14px] font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>Скопировать ссылку</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopyToClipboard(getTmaInviteUrl('folder', infoModalFolder), 'Ссылка для TMA скопирована')}
                    className="px-3 py-2 rounded-xl bg-white border border-pink-200 text-slate-700 hover:bg-pink-50 text-[14px] font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    <Copy className="w-4 h-4" />
                    <span>TMA инвайт</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setIsFolderInfoModalOpen(false)}
                  className="px-5 py-2 rounded-xl bg-white border border-pink-200 text-slate-700 font-bold hover:bg-pink-50 cursor-pointer shadow-2xs text-[14px]"
                >
                  Закрыть
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* RECRUITMENT CUTOFF WARNING MODAL (WHEN < MIN PARTICIPANTS) */}
      {cutoffWarning && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto">
          <div className="w-full max-w-md p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-pink-200">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-5 h-5 text-orange-600 shrink-0" />
                <h2 className="text-base font-black text-slate-900">
                  Недостаточно каналов для закрытия набора
                </h2>
              </div>
              <button
                type="button"
                onClick={onCloseCutoffWarning}
                className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-[14px] text-slate-800 leading-relaxed">
              <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-300 text-amber-950 font-medium">
                {cutoffWarning.error}
              </div>
              <p className="text-slate-700">
                Сейчас в папке <strong className="text-slate-900">{cutoffWarning.acceptedCount}</strong> одобренных каналов (включая спонсоров) из минимум <strong className="text-slate-900">{cutoffWarning.minParticipants}</strong>. Вы можете перенести публикацию на 1 неделю (+7 дней) или удалить папку.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap justify-end gap-2 pt-2 border-t border-pink-200">
              <button
                type="button"
                onClick={onCloseCutoffWarning}
                className="px-4 py-2.5 rounded-xl bg-white border border-pink-200 text-slate-700 font-bold text-[14px] hover:bg-pink-50 cursor-pointer"
              >
                Оставить как есть
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = cutoffWarning.folder;
                  onCloseCutoffWarning();
                  onRequestDeleteFolderFromWarning(target);
                }}
                className="px-4 py-2.5 rounded-xl bg-white border border-rose-300 text-rose-700 font-bold text-[14px] hover:bg-rose-50 cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Удалить папку</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = cutoffWarning.folder;
                  onCloseCutoffWarning();
                  onPostponeFolderWeek(target);
                }}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-bold text-[14px] shadow-2xs hover:opacity-95 cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <CalendarPlus className="w-4 h-4 shrink-0" />
                <span>Перенести на 1 неделю</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
