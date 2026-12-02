import React from 'react';
import { Clock, Trash2 } from 'lucide-react';
import { formatMskDateDisplay } from '../../../utils/timezones';

interface FolderParticipantRowProps {
  participant: any;
  folder: any;
  isAuthor: boolean;
  isMyChannel: boolean;
  onOpenCustomTime: (folder: any, participant: any) => void;
  onOpenSponsorModal: (folder: any, participant: any) => void;
  onOpenRejectModal: (folder: any, participant: any) => void;
  onApproveParticipant: (folderId: string, participantId: string) => void;
  onOrganizerRemoveParticipant: (folder: any, participant: any) => void;
}

export const FolderParticipantRow: React.FC<FolderParticipantRowProps> = ({
  participant: p,
  folder,
  isAuthor,
  isMyChannel,
  onOpenCustomTime,
  onOpenSponsorModal,
  onOpenRejectModal,
  onApproveParticipant,
  onOrganizerRemoveParticipant
}) => {
  const cleanUsername = p.channel_username ? String(p.channel_username).replace(/^@/, '') : '';
  const statusBadge =
    p.status === 'accepted'
      ? { label: 'Одобрен', cls: 'bg-sky-50 text-sky-900 border border-sky-200' }
      : p.status === 'declined'
      ? { label: 'Отклонен', cls: 'bg-rose-50 text-rose-800 border border-rose-200' }
      : p.status === 'invited'
      ? { label: 'Приглашён', cls: 'bg-amber-50 text-amber-900 border border-amber-200' }
      : { label: 'На проверке', cls: 'bg-orange-50 text-orange-900 border border-orange-200' };

  const skipPosting = Number(p.sponsor_skip_posting || 0) === 1;
  const repeatEnabled = Number(folder.repeat_post_enabled || 0) === 1;

  return (
    <div className="p-2.5 sm:p-3 rounded-2xl bg-white/95 border border-pink-200/80 flex flex-col gap-2 text-[14px] shadow-2xs min-w-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
        <span className="font-bold text-slate-900 break-words">{p.channel_name}</span>
        {cleanUsername && (
          <a
            href={`https://t.me/${cleanUsername}`}
            target="_blank"
            rel="noreferrer"
            className="text-pink-700 hover:underline font-medium break-all"
          >
            @{cleanUsername}
          </a>
        )}
        <span className="text-slate-600 tabular-nums shrink-0">
          ({Number(p.subscribers_count || 0)} подп.)
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {Number(p.is_sponsor || 0) === 1 && (
          <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-amber-400 to-orange-500 text-white text-[14px] font-bold shrink-0">
            ⭐ Спонсор{skipPosting ? ' (без поста)' : ''}
          </span>
        )}

        <span className={`px-2 py-0.5 rounded-lg text-[14px] font-bold shrink-0 ${statusBadge.cls}`}>
          {statusBadge.label}
        </span>

        {!skipPosting && p.status === 'accepted' && (
          <>
            {Number(p.post_published || 0) === 1 ? (
              p.reject_reason ? (
                <span
                  className="px-2 py-0.5 rounded-lg text-[14px] font-bold bg-rose-50 text-rose-800 border border-rose-200 break-words"
                  title={p.reject_reason}
                >
                  Ошибка: {p.reject_reason}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-lg text-[14px] font-bold bg-sky-50 text-sky-900 border border-sky-200 shrink-0">
                  Пост отправлен
                </span>
              )
            ) : (
              <span className="px-2 py-0.5 rounded-lg text-[14px] font-medium bg-orange-50 text-orange-900 border border-orange-200 break-words tabular-nums">
                Выход: {formatMskDateDisplay(p.custom_publish_time || folder.scheduled_at).fullStr}
              </span>
            )}

            {repeatEnabled && (
              Number(p.repeat_post_published || 0) === 1 ? (
                <span className="px-2 py-0.5 rounded-lg text-[14px] font-bold bg-sky-50 text-sky-900 border border-sky-200 shrink-0">
                  Повтор отправлен
                </span>
              ) : folder.repeat_scheduled_at ? (
                <span className="px-2 py-0.5 rounded-lg text-[14px] font-medium bg-pink-50 text-pink-900 border border-pink-200 break-words tabular-nums">
                  Повтор: {formatMskDateDisplay(p.custom_repeat_publish_time || folder.repeat_scheduled_at).fullStr}
                </span>
              ) : null
            )}
          </>
        )}

        {(isMyChannel || isAuthor) && Number(p.post_published || 0) !== 1 && !skipPosting && (
          <button
            type="button"
            onClick={() => onOpenCustomTime(folder, p)}
            className="px-2.5 py-1 rounded-lg text-[14px] font-bold bg-white hover:bg-sky-50 text-sky-800 border border-sky-300 shrink-0 inline-flex items-center gap-1 cursor-pointer"
            title="Изменить дату и время выхода (до 24ч вперед)"
          >
            <Clock className="w-3.5 h-3.5 text-sky-600 shrink-0" />
            <span>{p.custom_publish_time ? 'Время смещено' : 'Изменить время'}</span>
          </button>
        )}
      </div>

      {isAuthor && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-pink-100/80">
          <button
            type="button"
            onClick={() => onOpenSponsorModal(folder, p)}
            className={`px-2.5 py-1 rounded-xl text-[14px] font-bold transition-all cursor-pointer ${
              Number(p.is_sponsor || 0) === 1
                ? 'bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200'
                : 'bg-white border border-pink-200 text-slate-800 hover:bg-pink-50'
            }`}
          >
            {Number(p.is_sponsor || 0) === 1 ? '⭐ Спонсор' : 'Спонсор'}
          </button>

          {p.status !== 'declined' && (
            <button
              type="button"
              onClick={() => onOpenRejectModal(folder, p)}
              className="px-2.5 py-1 rounded-xl bg-white border border-rose-200 text-rose-700 font-bold hover:bg-rose-50 transition-all cursor-pointer text-[14px]"
            >
              Отказать
            </button>
          )}

          {p.status !== 'accepted' && (
            <button
              type="button"
              onClick={() => onApproveParticipant(folder.id, p.id)}
              className="px-2.5 py-1 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-bold hover:opacity-95 transition-all cursor-pointer text-[14px]"
            >
              Одобрить
            </button>
          )}

          <button
            type="button"
            onClick={() => onOrganizerRemoveParticipant(folder, p)}
            className="ml-auto px-2.5 py-1 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 transition-all cursor-pointer text-[14px] inline-flex items-center gap-1"
            title="Удалить канал из папки"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>Удалить</span>
          </button>
        </div>
      )}
    </div>
  );
};
