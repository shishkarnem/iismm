import React from 'react';
import { X, Clock, AlertCircle, Star } from 'lucide-react';
import { CachedMediaImage } from '../../CachedMediaImage';
import { toMskInputString, formatMskDateDisplay } from '../../../utils/timezones';

interface LeaveFolderModalProps {
  isOpen: boolean;
  folder: any | null;
  participant: any | null;
  isLeaving: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export const LeaveFolderModal: React.FC<LeaveFolderModalProps> = ({
  isOpen,
  folder,
  participant,
  isLeaving,
  onClose,
  onConfirm
}) => {
  if (!isOpen || !folder) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-lg p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-pink-200">
          <h2 className="text-base sm:text-lg font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
            Подтверждение снятия канала из папки
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer rounded-xl transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3.5 text-[14px]">
          <p className="text-[14px] text-slate-800 leading-relaxed">
            Вы действительно хотите удалить канал из папки <strong className="text-slate-900 font-extrabold">«{folder.title}»</strong>?
          </p>

          {participant && (
            <div className="p-3.5 rounded-2xl bg-white/90 border border-pink-200 flex items-center gap-3 shadow-2xs">
              {participant.avatar_url ? (
                <CachedMediaImage
                  src={participant.avatar_url}
                  alt={participant.channel_name || 'Канал'}
                  className="w-11 h-11 rounded-xl object-cover shrink-0 border border-pink-200"
                />
              ) : (
                <div className="w-11 h-11 rounded-xl bg-pink-100 text-pink-700 flex items-center justify-center font-bold text-[14px] shrink-0">
                  {participant.channel_name?.slice(0, 2) || '📢'}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <span className="font-extrabold text-[14px] text-slate-900 block truncate">
                  {participant.channel_name}
                </span>
                <span className="text-[14px] text-slate-600 block truncate">
                  {participant.channel_username ? `@${participant.channel_username.replace(/^@/, '')} • ` : ''}
                  {participant.subscribers_count || 0} подписчиков
                </span>
              </div>
            </div>
          )}

          <div className="p-3 rounded-2xl bg-rose-50/80 border border-rose-200 text-[14px] text-rose-800 leading-relaxed">
            Запись будет удалена из базы данных в реальном времени. Канал перестанет участвовать в совместном размещении папки.
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isLeaving}
              className="px-4 py-2.5 rounded-2xl bg-white/90 border border-pink-200 text-slate-700 font-bold hover:bg-white text-[14px] cursor-pointer transition-all disabled:opacity-50"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={isLeaving}
              className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white font-bold text-[14px] shadow-md hover:opacity-95 transition-all cursor-pointer disabled:opacity-50"
            >
              {isLeaving ? 'Удаление...' : 'Да, удалить канал'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface CustomTimeModalProps {
  isOpen: boolean;
  targetItem: any | null;
  participantTarget: any | null;
  customTimeInput: string;
  setCustomTimeInput: (v: string) => void;
  customRepeatTimeInput: string;
  setCustomRepeatTimeInput: (v: string) => void;
  getValidationError: (input: string, baseIso: string | undefined | null, label: string) => string | null;
  isSaving: boolean;
  onClose: () => void;
  onSave: () => void;
}

export const CustomTimeModal: React.FC<CustomTimeModalProps> = ({
  isOpen,
  targetItem,
  participantTarget,
  customTimeInput,
  setCustomTimeInput,
  customRepeatTimeInput,
  setCustomRepeatTimeInput,
  getValidationError,
  isSaving,
  onClose,
  onSave
}) => {
  if (!isOpen || !targetItem || !participantTarget) return null;

  const isSelectionTarget = Boolean(targetItem.channels || targetItem.header_title);
  const mainTimeError = getValidationError(customTimeInput, targetItem.scheduled_at, 'Основной пост');
  const repeatTimeError =
    !isSelectionTarget && targetItem.repeat_post_enabled === 1 && targetItem.repeat_scheduled_at
      ? getValidationError(customRepeatTimeInput, targetItem.repeat_scheduled_at, 'Повторный пост')
      : null;
  const hasTimeValidationError = Boolean(mainTimeError || repeatTimeError);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-lg p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-100/95 via-pink-100/95 via-orange-100/95 via-pink-100/95 to-sky-100/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-pink-200">
          <div className="flex items-center gap-2 min-w-0">
            <span className="p-1.5 rounded-xl bg-sky-100 text-sky-700 shrink-0">
              <Clock className="w-5 h-5" />
            </span>
            <h2 className="text-lg font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
              Индивидуальное время публикации
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-600 hover:text-slate-900 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3.5 text-[14px]">
          <div className="p-3.5 rounded-2xl bg-white/85 border border-pink-200 space-y-1.5 shadow-2xs">
            <div className="text-slate-700 break-words">
              {isSelectionTarget ? 'Подборка:' : 'Папка:'}{' '}
              <strong className="text-slate-900">{targetItem.header_title || targetItem.title}</strong>
            </div>
            <div className="text-slate-700 break-words">
              Канал: <strong className="text-slate-900">{participantTarget.channel_name}</strong>
            </div>
            <div className="text-slate-700 text-[14px]">
              Общее время публикации:{' '}
              <strong className="text-slate-900">{formatMskDateDisplay(targetItem.scheduled_at).fullStr}</strong>
            </div>
            <p className="text-[14px] text-slate-600 pt-1 leading-relaxed">
              Вы можете сместить дату и время выхода поста на канале в течение суток, но не более чем на 24 часа вперёд от даты общего сбора.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-white/85 border border-pink-200 space-y-2.5 shadow-2xs">
            <label className="font-bold text-slate-800 block text-[14px]">
              Время выхода поста на канале (МСК):
            </label>
            <input
              type="datetime-local"
              value={customTimeInput}
              onChange={(e) => setCustomTimeInput(e.target.value)}
              className={`w-full bg-white border rounded-xl px-3.5 py-2.5 text-[14px] text-slate-900 font-medium focus:outline-none shadow-2xs ${
                mainTimeError ? 'border-rose-400 focus:border-rose-500' : 'border-pink-200 focus:border-pink-400'
              }`}
            />

            {mainTimeError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-[14px] font-semibold flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{mainTimeError}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5 pt-1">
              {[2, 6, 12, 24].map((hrs) => (
                <button
                  key={hrs}
                  type="button"
                  onClick={() => {
                    const base = new Date(targetItem.scheduled_at);
                    base.setHours(base.getHours() + hrs);
                    setCustomTimeInput(toMskInputString(base));
                  }}
                  className="px-2.5 py-1 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 text-[14px] font-bold border border-sky-200 cursor-pointer"
                >
                  +{hrs} {hrs === 2 ? 'часа' : hrs === 24 ? 'часа (макс)' : 'часов'}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCustomTimeInput('')}
                className="px-2.5 py-1 rounded-xl bg-white hover:bg-pink-50 text-slate-700 text-[14px] font-bold border border-pink-200 cursor-pointer"
              >
                Сбросить
              </button>
            </div>
          </div>

          {!isSelectionTarget && targetItem.repeat_post_enabled === 1 && (
            <div className="p-4 rounded-2xl bg-white/85 border border-pink-200 space-y-2.5 shadow-2xs">
              <label className="font-bold text-slate-800 block text-[14px]">
                Время выхода повторного поста (МСК):
              </label>
              <div className="text-[14px] text-slate-600">
                Общее время повторного поста:{' '}
                {targetItem.repeat_scheduled_at ? formatMskDateDisplay(targetItem.repeat_scheduled_at).fullStr : 'не задано'}
              </div>
              <input
                type="datetime-local"
                value={customRepeatTimeInput}
                onChange={(e) => setCustomRepeatTimeInput(e.target.value)}
                className={`w-full bg-white border rounded-xl px-3.5 py-2.5 text-[14px] text-slate-900 font-medium focus:outline-none shadow-2xs ${
                  repeatTimeError ? 'border-rose-400 focus:border-rose-500' : 'border-pink-200 focus:border-pink-400'
                }`}
              />
              {repeatTimeError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-[14px] font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{repeatTimeError}</span>
                </div>
              )}
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setCustomRepeatTimeInput('')}
                  className="px-2.5 py-1 rounded-xl bg-white hover:bg-pink-50 text-slate-700 text-[14px] font-bold border border-pink-200 cursor-pointer"
                >
                  Сбросить
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-pink-200">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-white border border-pink-200 text-slate-700 font-bold hover:bg-pink-50 cursor-pointer text-[14px]"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={isSaving || hasTimeValidationError}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white font-bold text-[14px] shadow-2xs hover:opacity-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSaving ? 'Сохранение...' : 'Сохранить персональное время'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface SponsorModalProps {
  isOpen: boolean;
  folder: any | null;
  participant: any | null;
  isSponsorActive: boolean;
  setIsSponsorActive: (v: boolean) => void;
  sponsorSkipPosting: boolean;
  setSponsorSkipPosting: (v: boolean) => void;
  isSaving: boolean;
  onClose: () => void;
  onSave: (isSponsor: boolean, skipPosting: boolean) => void;
}

export const SponsorModal: React.FC<SponsorModalProps> = ({
  isOpen,
  folder,
  participant,
  isSponsorActive,
  setIsSponsorActive,
  sponsorSkipPosting,
  setSponsorSkipPosting,
  isSaving,
  onClose,
  onSave
}) => {
  if (!isOpen || !folder || !participant) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-lg p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-pink-200">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-amber-100 text-amber-800">
              <Star className="w-5 h-5 fill-amber-500 text-amber-500" />
            </span>
            <h2 className="text-lg font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
              Управление статусом Спонсор
            </h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3.5 text-[14px]">
          <div className="p-3.5 rounded-2xl bg-white/85 border border-pink-200 space-y-1.5 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-slate-900 text-base">{participant.channel_name}</span>
              <span className="text-[14px] text-slate-600 font-bold">{participant.subscribers_count} подписчиков</span>
            </div>
            <div className="text-slate-700 text-[14px]">
              Папка: <strong className="text-slate-900">{folder.title}</strong>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 text-amber-950 space-y-1 leading-relaxed">
            <strong className="font-black block text-[14px]">Особенности статуса «Спонсор»:</strong>
            <p className="text-[14px] text-amber-900">
              • Для спонсора <strong>не применяются критерии</strong> по минимальному числу подписчиков и тематике канала.
            </p>
            <p className="text-[14px] text-amber-900">
              • Спонсор <strong>учитывается</strong> в минимальном количестве каналов для запуска папки.
            </p>
            <p className="text-[14px] text-amber-900">
              • Вы можете отключить публикацию поста на канале спонсора (ссылка на его канал останется внутри папки).
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-white/85 border border-pink-200 space-y-3 shadow-2xs">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={isSponsorActive}
                onChange={(e) => setIsSponsorActive(e.target.checked)}
                className="w-5 h-5 rounded text-pink-600 accent-pink-600 cursor-pointer"
              />
              <div>
                <span className="font-bold text-slate-900 block text-[14px]">Присвоить каналу статус «Спонсор»</span>
                <span className="text-[14px] text-slate-600">Канал будет выделен специальным бейджем спонсора</span>
              </div>
            </label>

            {isSponsorActive && (
              <label className="flex items-center gap-3 cursor-pointer pt-2 border-t border-pink-100">
                <input
                  type="checkbox"
                  checked={sponsorSkipPosting}
                  onChange={(e) => setSponsorSkipPosting(e.target.checked)}
                  className="w-5 h-5 rounded text-orange-600 accent-orange-600 cursor-pointer"
                />
                <div>
                  <span className="font-bold text-slate-900 block text-[14px]">Отключить отправку поста на канал спонсора</span>
                  <span className="text-[14px] text-slate-600">Пост папки не будет публиковаться на его канале, канал остаётся в папке</span>
                </div>
              </label>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-pink-200">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-white border border-pink-200 text-slate-700 font-bold hover:bg-pink-50 cursor-pointer text-[14px]"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={() => onSave(isSponsorActive, sponsorSkipPosting)}
            disabled={isSaving}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white font-bold text-[14px] shadow-2xs hover:opacity-95 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? 'Сохранение...' : 'Сохранить изменения'}
          </button>
        </div>
      </div>
    </div>
  );
};
