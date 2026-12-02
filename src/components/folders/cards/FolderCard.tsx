import React, { useState, useEffect } from 'react';
import {
  Eye,
  Edit3,
  Trash2,
  Info,
  ChevronDown,
  Users,
  Check,
  Clock,
  PlusCircle,
  MessageCircle,
  Share2,
  Send,
  Calendar,
  AlertCircle,
  Lock,
  Unlock,
  CalendarPlus,
  Link2,
  Tag
} from 'lucide-react';
import { formatMskDateDisplay } from '../../../utils/timezones';
import { DeletePromoTarget } from '../DeletePromoModal';
import { FolderParticipantRow } from './FolderParticipantRow';
import {
  canJoinFolder,
  canParticipantLeaveFolder,
  getFolderStatusMeta,
  isValidTelegramFolderLink,
  normalizeFolderStatus
} from '../../../shared/promoLifecycle';

interface FolderCardProps {
  folder: any;
  isAuthor: boolean;
  hasAnyUserChannels: boolean;
  isRulesExpanded: boolean;
  isParticipantsExpanded: boolean;
  isUserChannel: (p: any) => boolean;
  currentUserId: string;
  onToggleRules: (folderId: string) => void;
  onToggleParticipants: (folderId: string) => void;
  onOpenPreview: (folder: any) => void;
  onOpenEdit: (folder: any) => void;
  onOpenDelete: (target: DeletePromoTarget) => void;
  onOpenInfo: (folder: any) => void;
  onOpenJoin: (folder: any) => void;
  onNavigateChannels: () => void;
  onOpenLeave: (folder: any, participant: any) => void;
  onOpenCustomTime: (folder: any, participant: any) => void;
  onOpenContactAuthor: (folder: any) => void;
  onCopyInvite: (folder: any) => void;
  onOpenSponsorModal: (folder: any, participant: any) => void;
  onOpenRejectModal: (folder: any, participant: any) => void;
  onApproveParticipant: (folderId: string, participantId: string) => void;
  onOrganizerRemoveParticipant: (folder: any, participant: any) => void;
  onSaveFolderLink: (folderId: string, link: string) => Promise<boolean>;
  onCloseRecruitment: (folder: any) => void;
  onReopenRecruitment: (folder: any) => void;
  onPostponeWeek: (folder: any) => void;
}

export const FolderCard: React.FC<FolderCardProps> = ({
  folder,
  isAuthor,
  hasAnyUserChannels,
  isRulesExpanded,
  isParticipantsExpanded,
  isUserChannel,
  currentUserId,
  onToggleRules,
  onToggleParticipants,
  onOpenPreview,
  onOpenEdit,
  onOpenDelete,
  onOpenInfo,
  onOpenJoin,
  onNavigateChannels,
  onOpenLeave,
  onOpenCustomTime,
  onOpenContactAuthor,
  onCopyInvite,
  onOpenSponsorModal,
  onOpenRejectModal,
  onApproveParticipant,
  onOrganizerRemoveParticipant,
  onSaveFolderLink,
  onCloseRecruitment,
  onReopenRecruitment,
  onPostponeWeek
}) => {
  const [localLink, setLocalLink] = useState(folder.telegram_folder_link || '');
  const [isSavingLink, setIsSavingLink] = useState(false);
  const [tagsExpanded, setTagsExpanded] = useState(false);

  useEffect(() => {
    setLocalLink(folder.telegram_folder_link || '');
  }, [folder.telegram_folder_link]);

  const participants: any[] = Array.isArray(folder.participants) ? folder.participants : [];
  const acceptedCount =
    typeof folder.participantsCount === 'number'
      ? folder.participantsCount
      : participants.filter((p) => p.status === 'accepted').length;
  const minParticipants = Math.max(1, Number(folder.min_participants || 10));
  const pendingCount = participants.filter((p) => p.status === 'pending').length;
  const userPart =
    folder.userParticipant ||
    participants.find((p) => String(p.user_id) === String(currentUserId));

  const statusMeta = getFolderStatusMeta(folder.status);
  const normalizedStatus = normalizeFolderStatus(folder.status);
  const joinAllowed = canJoinFolder(folder.status);
  const leaveAllowed = canParticipantLeaveFolder(folder.status);
  const isPublishingOrArchived =
    normalizedStatus === 'publishing' || normalizedStatus === 'archived';
  const hasSavedValidLink = isValidTelegramFolderLink(folder.telegram_folder_link);
  const categories: string[] = Array.isArray(folder.categories) ? folder.categories : [];

  const pubDate = new Date(folder.scheduled_at).toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });

  const handleSaveLinkClick = async () => {
    if (isSavingLink) return;
    setIsSavingLink(true);
    try {
      await onSaveFolderLink(folder.id, localLink.trim());
    } finally {
      setIsSavingLink(false);
    }
  };

  return (
    <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-sky-100/70 via-pink-100/70 via-orange-100/70 via-pink-100/70 to-sky-100/70 backdrop-blur-md border border-pink-300/70 shadow-xs flex flex-col justify-between gap-3.5 min-w-0 overflow-hidden">
      <div className="space-y-3 min-w-0">
        {/* Верхняя строка: статус и иконки действий */}
        <div className="flex items-center justify-between gap-2 text-[14px]">
          <span
            className={`px-2.5 py-0.5 rounded-xl text-[14px] font-bold shrink-0 ${statusMeta.badgeClass}`}
            title={statusMeta.description}
          >
            {statusMeta.label}
          </span>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenPreview(folder)}
              className="w-9 h-9 rounded-xl bg-white/90 border border-sky-300 text-sky-700 hover:bg-sky-50 shadow-2xs transition-all cursor-pointer flex items-center justify-center shrink-0"
              title="Предпросмотр поста папки"
              aria-label="Предпросмотр поста папки"
            >
              <Eye className="w-4 h-4 text-sky-600" />
            </button>

            {isAuthor && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenEdit(folder)}
                  className="w-9 h-9 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shadow-2xs hover:opacity-95 transition-all cursor-pointer flex items-center justify-center shrink-0"
                  title="Редактировать параметры папки"
                  aria-label="Редактировать папку"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onOpenDelete({
                      id: folder.id,
                      type: 'folder',
                      title: folder.title,
                      participantsCount: acceptedCount
                    })
                  }
                  className="w-9 h-9 rounded-xl bg-white/90 border border-rose-300 text-rose-600 hover:bg-rose-50 shadow-2xs transition-all cursor-pointer flex items-center justify-center shrink-0"
                  title="Удалить папку"
                  aria-label="Удалить папку"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => onOpenInfo(folder)}
              className="w-9 h-9 rounded-xl bg-white/90 border border-pink-200 text-slate-700 hover:bg-pink-50 shadow-2xs transition-all cursor-pointer flex items-center justify-center shrink-0"
              title="Подробная информация о папке"
              aria-label="Информация о папке"
            >
              <Info className="w-4 h-4 text-pink-600" />
            </button>
          </div>
        </div>

        {/* Название, автор и роль */}
        <div className="space-y-1.5 pb-2.5 border-b border-pink-200/80 min-w-0">
          <h3
            className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug break-words line-clamp-2"
            title={folder.title}
          >
            {folder.title}
          </h3>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[14px] text-slate-700 pt-0.5">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="break-words">{folder.author_name || 'Организатор'}</span>
              {isAuthor && (
                <span className="px-2 py-0.5 rounded-lg bg-amber-100/90 border border-amber-300 text-amber-900 text-[14px] font-bold">
                  Организатор
                </span>
              )}
              {!isAuthor && userPart && (
                <span className="px-2 py-0.5 rounded-lg bg-sky-100/90 border border-sky-300 text-sky-900 text-[14px] font-bold">
                  Участвуете
                </span>
              )}
            </div>
            <span className="inline-flex items-center gap-1 font-semibold text-slate-800 shrink-0 tabular-nums">
              <Calendar className="w-3.5 h-3.5 text-sky-600 shrink-0" />
              <span>{pubDate}</span>
            </span>
          </div>
        </div>

        {/* Уведомление об автопереносе */}
        {folder.last_reschedule_reason && (
          <div className="p-2.5 rounded-2xl bg-amber-50/90 border border-amber-300 text-[14px] text-amber-900 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span className="break-words">{folder.last_reschedule_reason}</span>
          </div>
        )}

        {/* Сворачиваемые тематики */}
        {categories.length > 0 && (
          <div className="rounded-2xl border border-pink-200/80 bg-white/75 overflow-hidden">
            <button
              type="button"
              onClick={() => setTagsExpanded((prev) => !prev)}
              className="w-full px-3 py-2 flex items-center justify-between gap-2 text-[14px] font-semibold text-slate-800 hover:bg-white/90 transition-colors cursor-pointer min-h-[40px]"
            >
              <span className="flex items-center gap-1.5 min-w-0 truncate">
                <Tag className="w-4 h-4 text-pink-600 shrink-0" />
                <span className="truncate">
                  {tagsExpanded
                    ? `Тематики (${categories.length})`
                    : categories.length > 1
                    ? `${categories[0]} +${categories.length - 1}`
                    : categories[0]}
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-600 shrink-0 transition-transform ${
                  tagsExpanded ? 'rotate-180' : ''
                }`}
              />
            </button>
            {tagsExpanded && (
              <div className="px-3 pb-2.5 pt-1.5 border-t border-pink-100 flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <span
                    key={cat}
                    className="px-2.5 py-0.5 rounded-xl bg-white/95 border border-pink-200 text-[14px] font-medium text-slate-800 break-words"
                  >
                    {cat}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Метрики и дедлайны */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[14px]">
          <div className="p-2.5 rounded-2xl bg-white/80 border border-pink-200/70">
            <span className="text-slate-600 block">Участники (со спонсорами)</span>
            <span className="font-extrabold text-slate-900 tabular-nums">
              {acceptedCount} из {folder.max_participants} · мин. {minParticipants}
            </span>
          </div>
          <div className="p-2.5 rounded-2xl bg-white/80 border border-pink-200/70">
            <span className="text-slate-600 block">Порог канала</span>
            <span className="font-extrabold text-slate-900 tabular-nums">
              от {folder.min_subscribers} подп.
            </span>
          </div>
          {folder.recruitment_deadline_at && (
            <div className="p-2.5 rounded-2xl bg-white/80 border border-pink-200/70 sm:col-span-2">
              <span className="text-slate-600 block">Набор каналов до:</span>
              <span className="font-bold text-slate-900 tabular-nums">
                {formatMskDateDisplay(folder.recruitment_deadline_at).fullStr}
              </span>
            </div>
          )}
          {Number(folder.repeat_post_enabled || 0) === 1 && folder.repeat_scheduled_at && (
            <div className="p-2.5 rounded-2xl bg-white/80 border border-pink-200/70 sm:col-span-2">
              <span className="text-slate-600 block">Повторный пост:</span>
              <span className="font-bold text-pink-800 tabular-nums">
                {formatMskDateDisplay(folder.repeat_scheduled_at).fullStr}
              </span>
            </div>
          )}
        </div>

        {/* Управление набором и ссылкой для организатора */}
        {isAuthor && !isPublishingOrArchived && (
          <div className="p-3 rounded-2xl bg-white/85 border border-pink-300/80 space-y-2.5 shadow-2xs">
            <div className="flex flex-col gap-2">
              <label className="text-[14px] font-bold text-slate-900 flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-sky-600 shrink-0" />
                <span>Ссылка на папку Telegram (подставляется в {'{{folder_link}}'}):</span>
              </label>
              <input
                type="text"
                value={localLink}
                onChange={(e) => setLocalLink(e.target.value)}
                placeholder="https://t.me/addlist/..."
                className="w-full px-3 py-2 bg-white border border-pink-200 rounded-xl text-[14px] text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-300"
              />
              <button
                type="button"
                onClick={handleSaveLinkClick}
                disabled={isSavingLink}
                className="w-full px-3.5 py-2 rounded-xl text-[14px] font-bold bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shadow-2xs hover:opacity-95 transition-all cursor-pointer disabled:opacity-50"
              >
                {isSavingLink
                  ? 'Сохранение ссылки...'
                  : hasSavedValidLink
                  ? 'Обновить ссылку и макросы'
                  : 'Сохранить ссылку → Папка готова'}
              </button>
            </div>

            <div className="pt-2 border-t border-pink-100 flex flex-wrap gap-2">
              {(normalizedStatus === 'recruiting' || normalizedStatus === 'bot_checking') && (
                <button
                  type="button"
                  onClick={() => onCloseRecruitment(folder)}
                  className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-white border border-orange-300 text-orange-900 hover:bg-orange-50 text-[14px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>Завершить набор</span>
                </button>
              )}

              {(normalizedStatus === 'recruitment_closed' || normalizedStatus === 'folder_ready') && (
                <button
                  type="button"
                  onClick={() => onReopenRecruitment(folder)}
                  className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-white border border-sky-300 text-sky-900 hover:bg-sky-50 text-[14px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Unlock className="w-4 h-4 shrink-0" />
                  <span>Возобновить набор</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onPostponeWeek(folder)}
                className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-white border border-pink-300 text-slate-800 hover:bg-pink-50 text-[14px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CalendarPlus className="w-4 h-4 text-pink-600 shrink-0" />
                <span>Перенести +1 нед.</span>
              </button>
            </div>
          </div>
        )}

        {/* Правила размещения */}
        <div className="rounded-2xl border border-pink-200/80 bg-white/75 overflow-hidden shadow-2xs">
          <button
            type="button"
            onClick={() => onToggleRules(folder.id)}
            className="w-full px-3 py-2 flex items-center justify-between text-[14px] font-bold text-slate-800 hover:bg-white/90 cursor-pointer min-h-[40px]"
          >
            <span>📋 Правила размещения</span>
            <ChevronDown
              className={`w-4 h-4 text-slate-600 transition-transform shrink-0 ${
                isRulesExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>
          {isRulesExpanded && (
            <div className="p-3 border-t border-pink-100 text-[14px] text-slate-700 bg-orange-50/40 leading-relaxed break-words">
              {folder.rules_instruction || '48 часов в ленте, 3 часа в топе'}
            </div>
          )}
        </div>

        {/* Список участников */}
        <div className="rounded-2xl border border-pink-200/80 bg-white/75 overflow-hidden shadow-2xs">
          <button
            type="button"
            onClick={() => onToggleParticipants(folder.id)}
            className="w-full px-3 py-2 flex items-center justify-between gap-2 text-[14px] font-bold text-slate-800 hover:bg-white/90 cursor-pointer min-h-[40px]"
          >
            <span className="flex items-center gap-2 min-w-0 truncate tabular-nums">
              <Users className="w-4 h-4 text-pink-600 shrink-0" />
              <span className="truncate">Участники ({participants.length})</span>
              {pendingCount > 0 && (
                <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold shrink-0">
                  +{pendingCount}
                </span>
              )}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-600 transition-transform shrink-0 ${
                isParticipantsExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>

          {isParticipantsExpanded && (
            <div className="p-2.5 border-t border-pink-100 space-y-2 bg-pink-50/20">
              {participants.length === 0 ? (
                <p className="text-[14px] text-slate-600 p-2 text-center">
                  Пока нет участников в папке.
                </p>
              ) : (
                participants.map((p) => (
                  <FolderParticipantRow
                    key={p.id}
                    participant={p}
                    folder={folder}
                    isAuthor={isAuthor}
                    isMyChannel={isUserChannel(p)}
                    onOpenCustomTime={onOpenCustomTime}
                    onOpenSponsorModal={onOpenSponsorModal}
                    onOpenRejectModal={onOpenRejectModal}
                    onApproveParticipant={onApproveParticipant}
                    onOrganizerRemoveParticipant={onOrganizerRemoveParticipant}
                  />
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Нижняя панель действий участника */}
      <div className="p-3 rounded-2xl bg-white/85 border border-pink-200 space-y-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {userPart ? (
            <>
              <span className="px-2.5 py-1.5 rounded-xl bg-sky-100 text-sky-900 text-[14px] font-bold inline-flex items-center gap-1">
                <Check className="w-4 h-4 text-sky-600 shrink-0" />
                <span>
                  Вы участвуете (
                  {userPart.status === 'accepted'
                    ? 'Одобрен'
                    : userPart.status === 'declined'
                    ? 'Отклонен'
                    : 'На проверке'}
                  )
                </span>
              </span>

              {Number(userPart.post_published || 0) !== 1 && (
                <button
                  type="button"
                  onClick={() => onOpenCustomTime(folder, userPart)}
                  className="px-2.5 py-1.5 rounded-xl bg-white border border-sky-300 text-sky-800 hover:bg-sky-50 text-[14px] font-bold cursor-pointer inline-flex items-center gap-1"
                >
                  <Clock className="w-4 h-4 text-sky-600 shrink-0" />
                  <span>{userPart.custom_publish_time ? 'Время смещено' : 'Время'}</span>
                </button>
              )}

              {joinAllowed && (
                <button
                  type="button"
                  onClick={() => onOpenJoin(folder)}
                  className="px-3 py-1.5 rounded-xl text-[14px] font-bold bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shadow-2xs hover:opacity-95 transition-all cursor-pointer inline-flex items-center gap-1"
                >
                  <PlusCircle className="w-4 h-4 shrink-0" />
                  <span>Вступить еще</span>
                </button>
              )}

              {leaveAllowed ? (
                <button
                  type="button"
                  onClick={() => onOpenLeave(folder, userPart)}
                  className="px-2.5 py-1.5 rounded-xl bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 text-[14px] font-bold cursor-pointer transition-all"
                >
                  Выйти
                </button>
              ) : (
                <span className="text-[14px] text-slate-600">
                  Набор закрыт — для снятия канала напишите организатору
                </span>
              )}
            </>
          ) : joinAllowed ? (
            <button
              type="button"
              onClick={() => (hasAnyUserChannels ? onOpenJoin(folder) : onNavigateChannels())}
              className="w-full sm:w-auto px-4 py-2 rounded-xl text-[14px] font-bold bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-2xs hover:opacity-95 transition-all cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <PlusCircle className="w-4 h-4 shrink-0" />
              <span>Вступить в папку</span>
            </button>
          ) : (
            <span className="text-[14px] font-semibold text-slate-700">
              {statusMeta.label}: добавление новых каналов закрыто
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-pink-100">
          <button
            type="button"
            onClick={() => onOpenContactAuthor(folder)}
            className="flex-1 min-w-[110px] px-2.5 py-1.5 rounded-xl bg-white border border-pink-300 text-slate-800 hover:bg-pink-50 text-[14px] font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1"
          >
            <MessageCircle className="w-4 h-4 text-pink-600 shrink-0" />
            <span>Организатор</span>
          </button>

          <button
            type="button"
            onClick={() => onCopyInvite(folder)}
            className="flex-1 min-w-[95px] px-2.5 py-1.5 rounded-xl bg-white border border-pink-200 text-slate-800 hover:bg-pink-50 text-[14px] font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1"
          >
            <Share2 className="w-4 h-4 text-sky-600 shrink-0" />
            <span>Инвайт</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenPreview(folder)}
            className="flex-1 min-w-[110px] px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold hover:opacity-95 transition-all cursor-pointer inline-flex items-center justify-center gap-1"
          >
            <Send className="w-4 h-4 shrink-0" />
            <span>Пост</span>
          </button>
        </div>
      </div>
    </div>
  );
};
