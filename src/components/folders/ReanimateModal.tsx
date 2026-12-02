import React, { useState, useEffect } from 'react';
import { X, Calendar, Clock, RefreshCw, Send, AlertCircle, FileText, Users } from 'lucide-react';
import { toMskInputString, fromMskInputString } from '../../utils/timezones';
import { computeRecruitmentDeadlinePreset } from '../../shared/promoLifecycle';

export interface ReanimateTarget {
  id: string;
  type: 'folder' | 'selection';
  title: string;
  headerTitle?: string;
  postText?: string;
  scheduledAt?: string;
  repeatPostEnabled?: boolean | number;
  repeatScheduledAt?: string;
  imageUrl?: string;
  participantsCount?: number;
  minParticipants?: number;
  recruitmentDeadlineAt?: string;
  telegramFolderLink?: string;
}

interface ReanimateModalProps {
  isOpen: boolean;
  target: ReanimateTarget | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
  userId?: string;
}

export default function ReanimateModal({
  isOpen,
  target,
  onClose,
  onSuccess,
  userId
}: ReanimateModalProps) {
  const getFutureMskDate = (hoursAhead: number = 24) => {
    const d = new Date(Date.now() + hoursAhead * 3600 * 1000);
    d.setMinutes(0);
    d.setSeconds(0);
    d.setMilliseconds(0);
    return toMskInputString(d);
  };

  const [title, setTitle] = useState(target?.title || '');
  const [scheduledAt, setScheduledAt] = useState(() => getFutureMskDate(24));
  const [recruitmentDeadlineAt, setRecruitmentDeadlineAt] = useState(() => getFutureMskDate(21));
  const [minParticipants, setMinParticipants] = useState<number>(target?.type === 'folder' ? 10 : 5);
  const [postText, setPostText] = useState(target?.postText || '');
  const [repeatEnabled, setRepeatEnabled] = useState(
    target?.type === 'folder' ? (target.repeatPostEnabled !== undefined ? Boolean(target.repeatPostEnabled) : true) : false
  );
  const [repeatScheduledAt, setRepeatScheduledAt] = useState(() => getFutureMskDate(48));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (target && isOpen) {
      setTitle(target.title || '');
      setPostText(target.postText || '');
      setErrorMessage('');

      const freshMainDate = getFutureMskDate(24);
      setScheduledAt(freshMainDate);
      const defaultMin = target.minParticipants ?? (target.type === 'folder' ? 10 : 5);
      setMinParticipants(defaultMin);

      if (target.type === 'folder') {
        const presetDeadlineIso = computeRecruitmentDeadlinePreset(fromMskInputString(freshMainDate), 3);
        setRecruitmentDeadlineAt(toMskInputString(presetDeadlineIso));
        const freshRepeatDate = getFutureMskDate(48);
        setRepeatScheduledAt(freshRepeatDate);
        setRepeatEnabled(target.repeatPostEnabled !== undefined ? Boolean(target.repeatPostEnabled) : true);
      } else {
        setRecruitmentDeadlineAt('');
        setRepeatEnabled(false);
        setRepeatScheduledAt('');
      }
    }
  }, [target, isOpen]);

  if (!isOpen || !target) return null;

  const isFolder = target.type === 'folder';

  const applyDeadlinePreset = (hoursBefore: 1 | 3 | 24) => {
    const iso = computeRecruitmentDeadlinePreset(fromMskInputString(scheduledAt), hoursBefore);
    setRecruitmentDeadlineAt(toMskInputString(iso));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage('');

    if (!title.trim()) {
      setErrorMessage('Укажите название');
      return;
    }

    if (!scheduledAt) {
      setErrorMessage('Укажите новую дату и время публикации');
      return;
    }

    setIsSubmitting(true);
    try {
      const endpoint = isFolder
        ? `/api/promo-folders/${target.id}/reanimate`
        : `/api/promo-selections/${target.id}/reanimate`;

      const payload: any = {
        userId,
        title: title.trim(),
        scheduledAt: fromMskInputString(scheduledAt),
        postText: postText.trim(),
        minParticipants: Math.max(1, Number(minParticipants) || (isFolder ? 10 : 5))
      };

      if (isFolder) {
        if (recruitmentDeadlineAt) {
          payload.recruitmentDeadlineAt = fromMskInputString(recruitmentDeadlineAt);
        }
        payload.repeatPostEnabled = repeatEnabled;
        if (repeatEnabled && repeatScheduledAt) {
          payload.repeatScheduledAt = fromMskInputString(repeatScheduledAt);
        }
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId || ''
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Ошибка при реанимации');
      }

      onSuccess(data.message || 'Успешно реанимировано. Приглашения разосланы участникам.');
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || 'Не удалось выполнить реанимацию');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl my-8 rounded-3xl bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md border border-pink-300/80 shadow-2xl p-4 sm:p-6 space-y-4 text-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-pink-200/80">
          <div className="space-y-1 min-w-0">
            <span className="inline-block px-2.5 py-0.5 rounded-lg text-[14px] font-bold bg-white/85 border border-pink-300 text-slate-800">
              {isFolder ? '📁 Реанимация папки' : '📚 Реанимация подборки'}
            </span>
            <h3 className="text-lg sm:text-xl font-black text-transparent bg-clip-text bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 to-sky-600 break-words">
              Реанимировать и выслать приглашения
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl bg-white/85 border border-pink-200 text-slate-700 hover:text-slate-900 hover:bg-white transition-all cursor-pointer shrink-0"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-white/75 border border-pink-200/80 text-[14px] text-slate-700 space-y-2">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <RefreshCw className="w-4 h-4 text-sky-600 shrink-0" />
            <span>Как работает реанимация:</span>
          </div>
          <ul className="text-[14px] text-slate-700 space-y-1 list-disc list-inside leading-relaxed">
            <li>{isFolder ? 'Папка' : 'Подборка'} возвращается в статус «Идет набор» с новой датой выхода.</li>
            <li>Прежние участники получают статус «приглашен» и персональное приглашение в личку Telegram.</li>
            <li>После подтверждения участником его канал автоматически возвращается в активный состав и отображается в календаре.</li>
          </ul>
        </div>

        {errorMessage && (
          <div className="p-3.5 rounded-2xl bg-rose-50/90 border border-rose-200 text-rose-800 text-[14px] flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span className="break-words">{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[14px] font-bold text-slate-800 block">
              Название:
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-2xl bg-white/85 border border-pink-200 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
              placeholder="Название папки или подборки"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-[14px] font-bold text-slate-800 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-sky-600 shrink-0" />
                <span>Дата публикации (МСК):</span>
              </label>
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-2xl bg-white/85 border border-pink-200 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[14px] font-bold text-slate-800 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-pink-600 shrink-0" />
                <span>Минимум каналов:</span>
              </label>
              <input
                type="number"
                min={1}
                max={200}
                value={minParticipants}
                onChange={(e) => setMinParticipants(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3.5 py-2.5 rounded-2xl bg-white/85 border border-pink-200 text-[14px] text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-pink-400"
                required
              />
            </div>
          </div>

          {isFolder && (
            <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-200/80 space-y-2.5">
              <label className="text-[14px] font-bold text-slate-800 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-orange-600 shrink-0" />
                <span>Окончание набора каналов (МСК):</span>
              </label>
              <input
                type="datetime-local"
                value={recruitmentDeadlineAt}
                onChange={(e) => setRecruitmentDeadlineAt(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-white/90 border border-pink-200 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
              />
              <div className="flex flex-wrap gap-2">
                {([1, 3, 24] as const).map((hrs) => (
                  <button
                    key={hrs}
                    type="button"
                    onClick={() => applyDeadlinePreset(hrs)}
                    className="px-3 py-1.5 rounded-xl text-[14px] font-bold bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white hover:opacity-95 transition-all cursor-pointer"
                  >
                    За {hrs === 1 ? '1 час' : hrs === 3 ? '3 часа' : '24 часа'}
                  </button>
                ))}
              </div>
              <p className="text-[14px] text-slate-600">
                Спонсорские каналы также учитываются в минимальном пороге. Если минимум не набран к дедлайну — папка автоматически перенесётся на 1 неделю.
              </p>
            </div>
          )}

          {isFolder && (
            <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-200/80 space-y-3">
              <label className="flex items-center gap-2.5 cursor-pointer text-[14px] font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={repeatEnabled}
                  onChange={(e) => setRepeatEnabled(e.target.checked)}
                  className="w-4 h-4 rounded-md text-pink-500 focus:ring-pink-400"
                />
                <span>Включить повторный пост (дожим)</span>
              </label>

              {repeatEnabled && (
                <div className="space-y-1.5 pt-1">
                  <label className="text-[14px] font-semibold text-slate-700 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-orange-600 shrink-0" />
                    <span>Дата и время повторного поста (МСК):</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={repeatScheduledAt}
                    onChange={(e) => setRepeatScheduledAt(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-white/90 border border-pink-200 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[14px] font-bold text-slate-800 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-orange-600 shrink-0" />
              <span>Текст поста:</span>
            </label>
            <textarea
              rows={4}
              value={postText}
              onChange={(e) => setPostText(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-2xl bg-white/85 border border-pink-200 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
              placeholder="Рекламный текст публикации"
            />
          </div>

          <div className="pt-3 border-t border-pink-200/80 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="w-full sm:w-auto px-5 py-2.5 rounded-2xl text-[14px] font-bold bg-white/85 border border-pink-200 text-slate-800 hover:bg-white transition-all cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto px-5 py-2.5 rounded-2xl text-[14px] font-bold bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-md hover:opacity-95 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4 shrink-0" />
              <span>{isSubmitting ? 'Реанимация...' : 'Реанимировать и разослать инвайты'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
