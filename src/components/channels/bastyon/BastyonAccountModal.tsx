import React, { useState } from 'react';
import { Globe, Loader2, Search, ShieldCheck, X } from 'lucide-react';
import { BastyonPublicAccount, BastyonPublishMode } from './types';

interface BastyonAccountModalProps {
  userId: string;
  editingAccount?: BastyonPublicAccount | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export const BastyonAccountModal: React.FC<BastyonAccountModalProps> = ({
  userId,
  editingAccount,
  onClose,
  onSaved
}) => {
  const isEdit = Boolean(editingAccount);
  const [handleInput, setHandleInput] = useState(editingAccount?.handle || editingAccount?.address || '');
  const [displayName, setDisplayName] = useState(editingAccount?.displayName || '');
  const [publishMode, setPublishMode] = useState<BastyonPublishMode>(editingAccount?.publishMode || 'converter');
  const [rpcUrl, setRpcUrl] = useState(editingAccount?.rpcUrl || '');
  const [webhookUrl, setWebhookUrl] = useState(editingAccount?.webhookUrl || '');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [clearSecret, setClearSecret] = useState(false);
  const [defaultTags, setDefaultTags] = useState(editingAccount?.defaultTags || '');
  const [defaultLang, setDefaultLang] = useState<'ru' | 'en'>(editingAccount?.defaultLang || 'ru');
  const [defaultIncludeSource, setDefaultIncludeSource] = useState(Boolean(editingAccount?.defaultIncludeSource));
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupInfo, setLookupInfo] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleLookup = async () => {
    if (!handleInput.trim()) {
      setErrorMsg('Введите имя канала, ссылку bastyon.com/... или адрес P...');
      return;
    }
    setErrorMsg('');
    setLookupInfo('');
    setLookupLoading(true);
    try {
      const res = await fetch('/api/bastyon/accounts/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ handle: handleInput.trim(), rpcUrl: rpcUrl.trim() })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось проверить профиль Bastyon.');
      }
      const p = data.profile;
      if (p.displayName && !displayName) setDisplayName(p.displayName);
      if (p.verifiedLive) {
        setLookupInfo(
          `Найден: ${p.displayName}${p.address ? ` (${p.address.slice(0, 10)}…)` : ''} · подписчиков: ${p.subscribersCount} · репутация: ${p.reputation}`
        );
      } else {
        setLookupInfo(data.warning || 'Нода временно не ответила — можно подключить канал сразу и проверить позже.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка проверки профиля Bastyon.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!isEdit && !handleInput.trim()) {
      setErrorMsg('Укажите имя канала, ссылку bastyon.com/... или адрес P...');
      return;
    }
    if (publishMode === 'webhook' && !webhookUrl.trim()) {
      setErrorMsg('Для автопостинга через Webhook укажите внешний URL обработчика или Bastyon-прокси.');
      return;
    }

    setSaving(true);
    try {
      const url = isEdit
        ? `/api/bastyon/accounts/${encodeURIComponent(editingAccount!.id)}`
        : '/api/bastyon/accounts';
      const res = await fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          handle: handleInput.trim(),
          displayName: displayName.trim(),
          publishMode,
          rpcUrl: rpcUrl.trim(),
          webhookUrl: webhookUrl.trim(),
          webhookSecret: webhookSecret.trim() || undefined,
          clearWebhookSecret: clearSecret,
          defaultTags: defaultTags.trim(),
          defaultLang,
          defaultIncludeSource
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось сохранить канал Bastyon.');
      }
      await onSaved();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка сохранения канала Bastyon.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/50 via-pink-200/50 via-orange-200/50 to-sky-200/50 backdrop-blur-sm overflow-y-auto">
      <div className="my-auto w-full max-w-xl p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0">
        <form
          onSubmit={handleSubmit}
          className="rounded-[22px] bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-xl p-4 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto min-w-0"
        >
          <div className="flex items-start justify-between gap-3 border-b border-pink-300/80 pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shrink-0">
                <Globe className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[17px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                  {isEdit ? `Настройки Bastyon: ${editingAccount!.displayName}` : 'Быстрое подключение Bastyon'}
                </h3>
                <p className="text-[14px] text-slate-700 break-words">
                  Вставьте ссылку, имя канала или адрес P... — мы проверим профиль через ноду Pocketnet
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/85 border border-pink-300 text-pink-700 cursor-pointer shrink-0"
              aria-label="Закрыть"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Канал, ссылка bastyon.com/... или адрес P...
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  disabled={isEdit}
                  value={handleInput}
                  onChange={(e) => setHandleInput(e.target.value)}
                  placeholder="https://bastyon.com/mychannel или PR7sP..."
                  className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 disabled:opacity-70"
                />
                {!isEdit && (
                  <button
                    type="button"
                    disabled={lookupLoading}
                    onClick={handleLookup}
                    className="h-11 px-4 rounded-xl bg-white/90 border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60"
                  >
                    {lookupLoading ? <Loader2 className="w-4 h-4 animate-spin text-pink-600" /> : <Search className="w-4 h-4 text-pink-600" />}
                    <span>Проверить</span>
                  </button>
                )}
              </div>
              {lookupInfo && (
                <div className="mt-2 p-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] font-semibold text-slate-900 break-words">
                  {lookupInfo}
                </div>
              )}
            </div>

            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">Название канала (необязательно)</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Подтянется автоматически при проверке"
                className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-[14px] font-bold text-slate-900">Режим работы:</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPublishMode('converter')}
                  className={`p-3 rounded-2xl border text-left text-[14px] font-bold cursor-pointer ${
                    publishMode === 'converter'
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white border-pink-400'
                      : 'bg-white/85 text-slate-900 border-pink-300'
                  }`}
                >
                  <div>Быстрый (без ключей)</div>
                  <div className={`text-[14px] font-medium ${publishMode === 'converter' ? 'text-white/95' : 'text-slate-600'}`}>
                    Конвертер + 1 клик копирования
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setPublishMode('webhook')}
                  className={`p-3 rounded-2xl border text-left text-[14px] font-bold cursor-pointer ${
                    publishMode === 'webhook'
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white border-pink-400'
                      : 'bg-white/85 text-slate-900 border-pink-300'
                  }`}
                >
                  <div>Автопостинг Webhook</div>
                  <div className={`text-[14px] font-medium ${publishMode === 'webhook' ? 'text-white/95' : 'text-slate-600'}`}>
                    Своя нода / прокси-подписчик
                  </div>
                </button>
              </div>
            </div>

            {publishMode === 'webhook' && (
              <div className="p-3.5 rounded-2xl bg-white/80 border border-pink-300 space-y-2.5">
                <div>
                  <label className="block text-[14px] font-bold text-slate-900 mb-1">
                    URL Webhook / Bastyon-прокси для публикации
                  </label>
                  <input
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://your-bastyon-bridge.example.com/publish"
                    className="w-full h-10 px-3 rounded-xl bg-white border border-pink-300 text-[14px] text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-bold text-slate-900 mb-1">
                    Секретный токен / API-ключ (шифруется на сервере)
                  </label>
                  <input
                    type="password"
                    value={webhookSecret}
                    onChange={(e) => {
                      setWebhookSecret(e.target.value);
                      setClearSecret(false);
                    }}
                    placeholder={
                      editingAccount?.hasWebhookSecret
                        ? 'Сохранён (оставьте пустым, чтобы не менять)'
                        : 'Передаётся в Authorization: Bearer ...'
                    }
                    className="w-full h-10 px-3 rounded-xl bg-white border border-pink-300 text-[14px] text-slate-900"
                  />
                  {editingAccount?.hasWebhookSecret && (
                    <label className="flex items-center gap-2 mt-1.5 text-[14px] font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={clearSecret}
                        onChange={(e) => setClearSecret(e.target.checked)}
                        className="w-4 h-4 accent-pink-600"
                      />
                      <span>Удалить сохранённый токен</span>
                    </label>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Теги по умолчанию (до 5)</label>
                <input
                  type="text"
                  maxLength={200}
                  value={defaultTags}
                  onChange={(e) => setDefaultTags(e.target.value)}
                  placeholder="новости, технологии, ии"
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Язык постов</label>
                <select
                  value={defaultLang}
                  onChange={(e) => setDefaultLang(e.target.value === 'en' ? 'en' : 'ru')}
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-semibold text-slate-900"
                >
                  <option value="ru">Русский (ru)</option>
                  <option value="en">English (en)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Своя RPC-нода Pocketnet (необязательно)
              </label>
              <input
                type="url"
                value={rpcUrl}
                onChange={(e) => setRpcUrl(e.target.value)}
                placeholder="По умолчанию используются публичные зеркала Bastyon"
                className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>

            <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
              <input
                type="checkbox"
                checked={defaultIncludeSource}
                onChange={(e) => setDefaultIncludeSource(e.target.checked)}
                className="w-4 h-4 accent-pink-600"
              />
              <span>Добавлять ссылку на источник при кросспостинге</span>
            </label>

            <div className="p-3 rounded-2xl bg-white/75 border border-pink-200 flex items-start gap-2 text-[14px] text-slate-700">
              <ShieldCheck className="w-4 h-4 text-pink-600 shrink-0 mt-0.5" />
              <span className="break-words">
                Мы не просим приватный ключ вашего кошелька PKOIN: в быстром режиме пост конвертируется под правила Bastyon для публикации в 1 клик, а для автопостинга используется ваш безопасный Webhook-мост с шифрованием токена на сервере.
              </span>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-2xl bg-white/90 border border-rose-300 text-rose-700 text-[14px] font-bold break-words">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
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
              <span>{isEdit ? 'Сохранить настройки' : 'Подключить Bastyon'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
