import React, { useState } from 'react';
import { Flame, Loader2, Search, ShieldCheck, X } from 'lucide-react';
import {
  BOOSTY_ACCESS_LABELS,
  BoostyAccessLevel,
  BoostyPublicAccount,
  BoostyPublishMode
} from './types';

interface BoostyAccountModalProps {
  userId: string;
  editingAccount?: BoostyPublicAccount | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export const BoostyAccountModal: React.FC<BoostyAccountModalProps> = ({
  userId,
  editingAccount,
  onClose,
  onSaved
}) => {
  const isEdit = Boolean(editingAccount);
  const [slugInput, setSlugInput] = useState(editingAccount?.slug || '');
  const [displayName, setDisplayName] = useState(editingAccount?.displayName || '');
  const [publishMode, setPublishMode] = useState<BoostyPublishMode>(editingAccount?.publishMode || 'converter');
  const [webhookUrl, setWebhookUrl] = useState(editingAccount?.webhookUrl || '');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [clearSecret, setClearSecret] = useState(false);
  const [defaultTags, setDefaultTags] = useState(editingAccount?.defaultTags || '');
  const [defaultAccessLevel, setDefaultAccessLevel] = useState<BoostyAccessLevel>(
    editingAccount?.defaultAccessLevel || 'public'
  );
  const [defaultPriceRub, setDefaultPriceRub] = useState(String(editingAccount?.defaultPriceRub || ''));
  const [defaultIncludeSource, setDefaultIncludeSource] = useState(Boolean(editingAccount?.defaultIncludeSource));
  const [defaultDisableComments, setDefaultDisableComments] = useState(Boolean(editingAccount?.defaultDisableComments));
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupInfo, setLookupInfo] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleLookup = async () => {
    if (!slugInput.trim()) {
      setErrorMsg('Введите ссылку boosty.to/ваш-блог или короткое имя блога.');
      return;
    }
    setErrorMsg('');
    setLookupInfo('');
    setLookupLoading(true);
    try {
      const res = await fetch('/api/boosty/accounts/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ slug: slugInput.trim() })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось проверить блог Boosty.');
      }
      const p = data.profile;
      if (p.displayName && !displayName) setDisplayName(p.displayName);
      if (p.verifiedLive) {
        setLookupInfo(
          `Найден: ${p.displayName} · подписчиков: ${p.followersCount} · постов: ${p.postCount}`
        );
      } else {
        setLookupInfo(data.warning || 'Boosty временно ограничил автопроверку — блог можно подключить сразу.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка проверки блога Boosty.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!isEdit && !slugInput.trim()) {
      setErrorMsg('Укажите ссылку boosty.to/ваш-блог или имя блога.');
      return;
    }
    if (publishMode === 'webhook' && !webhookUrl.trim()) {
      setErrorMsg('Для автопостинга через Webhook укажите внешний URL вашего Boosty-моста.');
      return;
    }

    setSaving(true);
    try {
      const url = isEdit
        ? `/api/boosty/accounts/${encodeURIComponent(editingAccount!.id)}`
        : '/api/boosty/accounts';
      const res = await fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          slug: slugInput.trim(),
          displayName: displayName.trim(),
          publishMode,
          webhookUrl: webhookUrl.trim(),
          webhookSecret: webhookSecret.trim() || undefined,
          clearWebhookSecret: clearSecret,
          defaultTags: defaultTags.trim(),
          defaultAccessLevel,
          defaultPriceRub: Number(defaultPriceRub || 0) || 0,
          defaultIncludeSource,
          defaultDisableComments
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось сохранить блог Boosty.');
      }
      await onSaved();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка сохранения блога Boosty.');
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
                <Flame className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[17px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                  {isEdit ? `Настройки Boosty: ${editingAccount!.displayName}` : 'Быстрое подключение Boosty'}
                </h3>
                <p className="text-[14px] text-slate-700 break-words">
                  Вставьте ссылку boosty.to/ваш-блог — кросспостинг из Telegram, ВК, ОК, Дзена и сценариев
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
                Ссылка boosty.to/... или короткое имя блога
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  disabled={isEdit}
                  value={slugInput}
                  onChange={(e) => setSlugInput(e.target.value)}
                  placeholder="https://boosty.to/myblog или myblog"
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
              <label className="block text-[14px] font-bold text-slate-900 mb-1">Название блога (необязательно)</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Подтянется автоматически при проверке"
                className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-[14px] font-bold text-slate-900">Режим публикации:</div>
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
                  <div>Быстрый (без паролей)</div>
                  <div className={`text-[14px] font-medium ${publishMode === 'converter' ? 'text-white/95' : 'text-slate-600'}`}>
                    Конвертер + вставка в 1 клик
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
                    Свой мост / обработчик
                  </div>
                </button>
              </div>
            </div>

            {publishMode === 'webhook' && (
              <div className="p-3.5 rounded-2xl bg-white/80 border border-pink-300 space-y-2.5">
                <div>
                  <label className="block text-[14px] font-bold text-slate-900 mb-1">
                    URL Webhook / Boosty-моста
                  </label>
                  <input
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://your-boosty-bridge.example.com/publish"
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
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Доступ по умолчанию</label>
                <select
                  value={defaultAccessLevel}
                  onChange={(e) => setDefaultAccessLevel(e.target.value as BoostyAccessLevel)}
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-semibold text-slate-900"
                >
                  {(Object.keys(BOOSTY_ACCESS_LABELS) as BoostyAccessLevel[]).map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {BOOSTY_ACCESS_LABELS[lvl]}
                    </option>
                  ))}
                </select>
              </div>
              {defaultAccessLevel === 'paid' ? (
                <div>
                  <label className="block text-[14px] font-bold text-slate-900 mb-1">Цена разовой покупки (₽)</label>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={defaultPriceRub}
                    onChange={(e) => setDefaultPriceRub(e.target.value)}
                    placeholder="299"
                    className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[14px] font-bold text-slate-900 mb-1">Теги по умолчанию (до 10)</label>
                  <input
                    type="text"
                    maxLength={240}
                    value={defaultTags}
                    onChange={(e) => setDefaultTags(e.target.value)}
                    placeholder="эксклюзив, разбор, гайд"
                    className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                  />
                </div>
              )}
            </div>

            {defaultAccessLevel === 'paid' && (
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Теги по умолчанию (до 10)</label>
                <input
                  type="text"
                  maxLength={240}
                  value={defaultTags}
                  onChange={(e) => setDefaultTags(e.target.value)}
                  placeholder="эксклюзив, разбор, гайд"
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
            )}

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={defaultIncludeSource}
                  onChange={(e) => setDefaultIncludeSource(e.target.checked)}
                  className="w-4 h-4 accent-pink-600"
                />
                <span>Добавлять ссылку на источник (Telegram / ВК / ОК) в конце</span>
              </label>
              <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={defaultDisableComments}
                  onChange={(e) => setDefaultDisableComments(e.target.checked)}
                  className="w-4 h-4 accent-pink-600"
                />
                <span>Отключать комментарии по умолчанию (передаётся в Webhook)</span>
              </label>
            </div>

            <div className="p-3 rounded-2xl bg-white/75 border border-pink-200 flex items-start gap-2 text-[14px] text-slate-700">
              <ShieldCheck className="w-4 h-4 text-pink-600 shrink-0 mt-0.5" />
              <span className="break-words">
                Мы не просим пароль или cookie от вашего аккаунта Boosty: в быстром режиме посты автоматически собираются с тизером, тегами и картинками под формат Boosty, а для автопостинга используется ваш Webhook-мост с шифрованием токена на сервере.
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
              <span>{isEdit ? 'Сохранить настройки' : 'Подключить Boosty'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
