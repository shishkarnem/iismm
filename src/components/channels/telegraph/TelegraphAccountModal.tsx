import React, { useState } from 'react';
import { KeyRound, Loader2, Sparkles, X } from 'lucide-react';
import { TelegraphPublicAccount } from './types';

interface TelegraphAccountModalProps {
  userId: string;
  editingAccount: TelegraphPublicAccount | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export const TelegraphAccountModal: React.FC<TelegraphAccountModalProps> = ({
  userId,
  editingAccount,
  onClose,
  onSaved
}) => {
  const isEdit = Boolean(editingAccount);
  const [mode, setMode] = useState<'create' | 'token'>('create');
  const [shortName, setShortName] = useState(editingAccount?.shortName || '');
  const [authorName, setAuthorName] = useState(editingAccount?.authorName || '');
  const [authorUrl, setAuthorUrl] = useState(editingAccount?.authorUrl || '');
  const [accessToken, setAccessToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (mode === 'create' && !shortName.trim()) {
      setError('Укажите короткое имя канала (от 1 до 32 символов).');
      return;
    }
    if (!isEdit && mode === 'token' && !accessToken.trim()) {
      setError('Вставьте ваш access_token от Telegra.ph.');
      return;
    }

    setSaving(true);
    try {
      const url = isEdit
        ? `/api/telegraph/accounts/${encodeURIComponent(editingAccount!.id)}`
        : '/api/telegraph/accounts';
      const method = isEdit ? 'PUT' : 'POST';
      const payload = isEdit
        ? {
            userId,
            shortName: shortName.trim(),
            authorName: authorName.trim(),
            authorUrl: authorUrl.trim()
          }
        : {
            userId,
            mode,
            shortName: shortName.trim(),
            authorName: authorName.trim(),
            authorUrl: authorUrl.trim(),
            accessToken: accessToken.trim()
          };

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось сохранить аккаунт Telegraph.');
      }
      await onSaved();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Ошибка сохранения аккаунта Telegraph.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-gradient-to-br from-sky-200/45 via-pink-200/45 via-orange-200/45 via-pink-200/45 to-sky-200/45 backdrop-blur-sm">
      <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-xl">
        <form
          onSubmit={handleSubmit}
          className="rounded-[22.5px] bg-gradient-to-br from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-xl p-5 space-y-4 min-w-0"
        >
          <div className="flex items-start justify-between gap-2 border-b border-pink-300/70 pb-3">
            <div className="min-w-0">
              <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 to-sky-600 bg-clip-text text-transparent break-words">
                {isEdit ? 'Настройки аккаунта Telegraph' : 'Подключить Telegraph (Telegra.ph)'}
              </h3>
              <p className="text-[14px] text-slate-700 font-medium break-words">
                Без подтверждения домена и без ключей — статьи сразу публикуются на telegra.ph
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="p-1.5 rounded-xl bg-white/85 border border-pink-300 text-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!isEdit && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('create')}
                className={`p-3 rounded-2xl border text-[14px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  mode === 'create'
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white border-pink-400'
                    : 'bg-white/85 text-slate-900 border-pink-300'
                }`}
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>Создать в 1 клик</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('token')}
                className={`p-3 rounded-2xl border text-[14px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  mode === 'token'
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white border-pink-400'
                    : 'bg-white/85 text-slate-900 border-pink-300'
                }`}
              >
                <KeyRound className="w-4 h-4 shrink-0" />
                <span>Свой токен</span>
              </button>
            </div>
          )}

          {!isEdit && mode === 'token' && (
            <div className="space-y-1.5">
              <label className="block text-[14px] font-bold text-slate-900">
                Access Token Telegraph
              </label>
              <input
                type="password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder="Вставьте токен (например, d3b25feccb89...)"
                className="w-full h-11 px-3.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 font-mono"
              />
              <p className="text-[14px] text-slate-700 break-words">
                Токен хранится в базе в зашифрованном виде и никогда не показывается другим пользователям.
              </p>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Короткое имя канала {mode === 'token' && !isEdit ? '(необязательно)' : '*'} (до 32 симв.)
              </label>
              <input
                type="text"
                maxLength={32}
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
                placeholder="Например: SAV AI"
                className="w-full h-11 px-3.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>

            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Имя автора под заголовком (необязательно)
              </label>
              <input
                type="text"
                maxLength={128}
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="Например: Алексей · ИИSMM"
                className="w-full h-11 px-3.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>

            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Ссылка на ваш Telegram / сайт (необязательно)
              </label>
              <input
                type="url"
                maxLength={512}
                value={authorUrl}
                onChange={(e) => setAuthorUrl(e.target.value)}
                placeholder="https://t.me/your_channel"
                className="w-full h-11 px-3.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-2xl bg-white/90 border border-rose-300 text-rose-700 text-[14px] font-bold break-words">
              {error}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-pink-300/70">
            <button
              type="button"
              onClick={onClose}
              className="h-11 px-4 rounded-2xl bg-white/85 border border-pink-300 text-slate-900 text-[14px] font-bold cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-11 px-5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {isEdit
                  ? 'Сохранить'
                  : mode === 'create'
                  ? 'Создать аккаунт Telegraph'
                  : 'Подключить по токену'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
