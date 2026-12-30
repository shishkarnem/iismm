import React, { useState } from 'react';
import { Loader2, Lock, X } from 'lucide-react';
import { LjPublicAccount, LjSecurityMode } from './types';

interface LjAccountModalProps {
  userId: string;
  editingAccount: LjPublicAccount | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export const LjAccountModal: React.FC<LjAccountModalProps> = ({
  userId,
  editingAccount,
  onClose,
  onSaved
}) => {
  const isEdit = Boolean(editingAccount);
  const [username, setUsername] = useState(editingAccount?.username || '');
  const [password, setPassword] = useState('');
  const [defaultJournal, setDefaultJournal] = useState(editingAccount?.defaultJournal || '');
  const [defaultSecurity, setDefaultSecurity] = useState<LjSecurityMode>(
    editingAccount?.defaultSecurity || 'public'
  );
  const [defaultTags, setDefaultTags] = useState(editingAccount?.defaultTags || '');
  const [defaultNoComments, setDefaultNoComments] = useState(
    Boolean(editingAccount?.defaultNoComments)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const availableJournals = editingAccount
    ? Array.from(new Set([editingAccount.username, ...(editingAccount.usejournals || [])]))
    : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!isEdit && !username.trim()) {
      setError('Укажите логин (имя журнала) LiveJournal.');
      return;
    }
    if (!isEdit && !password) {
      setError('Введите пароль LiveJournal (при 2FA используйте пароль приложения).');
      return;
    }

    setSaving(true);
    try {
      const url = isEdit
        ? `/api/livejournal/accounts/${encodeURIComponent(editingAccount!.id)}`
        : '/api/livejournal/accounts';
      const method = isEdit ? 'PUT' : 'POST';
      const payload = isEdit
        ? {
            userId,
            defaultJournal: defaultJournal.trim(),
            defaultSecurity,
            defaultTags: defaultTags.trim(),
            defaultNoComments,
            ...(password.trim() ? { password: password.trim() } : {})
          }
        : {
            userId,
            username: username.trim(),
            password,
            defaultSecurity,
            defaultTags: defaultTags.trim(),
            defaultNoComments
          };

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось сохранить аккаунт LiveJournal.');
      }
      await onSaved();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Ошибка сохранения аккаунта LiveJournal.');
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
                {isEdit ? `Настройки ЖЖ: ${editingAccount?.username}` : 'Подключить LiveJournal (ЖЖ)'}
              </h3>
              <p className="text-[14px] text-slate-700 font-medium break-words">
                Вход проверяется напрямую через XML-RPC c0. Пароль не хранится в открытом виде — только зашифрованный MD5-хеш.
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
            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Логин (имя журнала) *
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Например: my_journal (без .livejournal.com)"
                className="w-full h-11 px-3.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-[14px] font-bold text-slate-900 flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-pink-600 shrink-0" />
              <span>{isEdit ? 'Новый пароль (оставьте пустым, чтобы не менять)' : 'Пароль LiveJournal *'}</span>
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isEdit ? 'Оставьте пустым для сохранения текущего' : 'Пароль аккаунта или приложения'}
              className="w-full h-11 px-3.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
            />
            <p className="text-[14px] text-slate-700 break-words">
              Если в ЖЖ включена двухфакторная аутентификация (2FA), создайте отдельный пароль приложения в настройках безопасности livejournal.com.
            </p>
          </div>

          {isEdit && availableJournals.length > 0 && (
            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Журнал / сообщество по умолчанию
              </label>
              <select
                value={defaultJournal || editingAccount?.username || ''}
                onChange={(e) => setDefaultJournal(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 font-semibold"
              >
                {availableJournals.map((j) => (
                  <option key={j} value={j}>
                    {j === editingAccount?.username ? `${j} (личный журнал)` : `${j} (сообщество)`}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Доступ по умолчанию
              </label>
              <select
                value={defaultSecurity}
                onChange={(e) => setDefaultSecurity(e.target.value as LjSecurityMode)}
                className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 font-semibold"
              >
                <option value="public">Открыто всем</option>
                <option value="friends">Только друзьям</option>
                <option value="private">Личная запись</option>
              </select>
            </div>
            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Теги по умолчанию
              </label>
              <input
                type="text"
                maxLength={250}
                value={defaultTags}
                onChange={(e) => setDefaultTags(e.target.value)}
                placeholder="ии, маркетинг, блог"
                className="w-full h-11 px-3.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
            <input
              type="checkbox"
              checked={defaultNoComments}
              onChange={(e) => setDefaultNoComments(e.target.checked)}
              className="w-4 h-4 accent-pink-600"
            />
            <span>Отключать комментарии по умолчанию</span>
          </label>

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
              <span>{isEdit ? 'Сохранить настройки' : 'Проверить и подключить'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
