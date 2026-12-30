import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  HelpCircle,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import { CollapsibleSection } from '../../ui-kit/CollapsibleSection';

interface CrosspostAdminSettingsView {
  hasEncryptionKey: boolean;
  encryptionKeyHint: string;
  encryptionKeySource: 'db' | 'env' | 'none';
  okAppKey: string;
  okAppKeySource: 'db' | 'env' | 'none';
  hasOkAppSecret: boolean;
  okAppSecretHint: string;
  okAppSecretSource: 'db' | 'env' | 'none';
  updatedAt: string;
}

interface CrosspostAdminKeysCardProps {
  adminUserId: string;
  triggerToast: (type: 'success' | 'error', message: string) => void;
}

function getSourceLabel(source: 'db' | 'env' | 'none'): {
  label: string;
  className: string;
} {
  if (source === 'db') {
    return { label: 'База данных', className: 'bg-sky-100/90 border-sky-300 text-sky-900' };
  }
  if (source === 'env') {
    return { label: 'Окружение сервера', className: 'bg-pink-100/90 border-pink-300 text-pink-900' };
  }
  return { label: 'Не задан', className: 'bg-orange-100/90 border-orange-300 text-orange-900' };
}

export const CrosspostAdminKeysCard: React.FC<CrosspostAdminKeysCardProps> = ({
  adminUserId,
  triggerToast
}) => {
  const [data, setData] = useState<CrosspostAdminSettingsView | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);

  const [encryptionKeyInput, setEncryptionKeyInput] = useState('');
  const [okAppKeyInput, setOkAppKeyInput] = useState('');
  const [okAppSecretInput, setOkAppSecretInput] = useState('');

  const effectiveAdminId = adminUserId || '16926299042';

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/crosspost/platforms/admin/settings', {
        headers: { 'x-user-id': effectiveAdminId }
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        triggerToast('error', json?.error || 'Не удалось загрузить ключи кросспостинга');
        return;
      }
      const s: CrosspostAdminSettingsView = json.settings;
      setData(s);
      setOkAppKeyInput(s.okAppKey || '');
      setEncryptionKeyInput('');
      setOkAppSecretInput('');
    } catch {
      triggerToast('error', 'Ошибка сети при загрузке ключей кросспостинга');
    } finally {
      setLoading(false);
    }
  }, [effectiveAdminId, triggerToast]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSave = async () => {
    if (encryptionKeyInput.trim() && encryptionKeyInput.trim().length < 16) {
      triggerToast('error', 'Ключ шифрования должен быть не короче 16 символов');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/crosspost/platforms/admin/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': effectiveAdminId
        },
        body: JSON.stringify({
          encryptionKey: encryptionKeyInput.trim() || undefined,
          okAppKey: okAppKeyInput.trim(),
          okAppSecret: okAppSecretInput.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        triggerToast('error', json?.error || 'Ошибка сохранения ключей');
        return;
      }
      setData(json.settings);
      setEncryptionKeyInput('');
      setOkAppSecretInput('');
      setOkAppKeyInput(json.settings?.okAppKey || '');
      triggerToast('success', json.message || 'Ключи сохранены в базу и сразу применены');
    } catch {
      triggerToast('error', 'Ошибка сети при сохранении ключей');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateKey = async () => {
    setGenerating(true);
    try {
      const res = await fetch('/api/crosspost/platforms/admin/generate-key', {
        method: 'POST',
        headers: { 'x-user-id': effectiveAdminId }
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        triggerToast('error', json?.error || 'Не удалось сгенерировать ключ');
        return;
      }
      setData(json.settings);
      setConfirmRegen(false);
      setEncryptionKeyInput('');
      triggerToast('success', json.message || 'Новый ключ создан и сохранён в базу данных');
    } catch {
      triggerToast('error', 'Ошибка сети при генерации ключа');
    } finally {
      setGenerating(false);
    }
  };

  const okReady = Boolean(data?.okAppKey && data?.hasOkAppSecret);
  const summaryText = data
    ? `Шифрование: ${data.hasEncryptionKey ? 'готово' : 'не задано'} · Одноклассники (общие ключи): ${okReady ? 'заданы' : 'можно вводить в канале'}`
    : 'Загрузка состояния ключей из базы данных...';

  return (
    <CollapsibleSection
      title="Кросспостинг: ключи шифрования и Одноклассники (из базы данных)"
      summary={summaryText}
      icon={<KeyRound size={18} />}
      defaultOpen={true}
    >
      <div className="space-y-4 text-[14px]">
        <div className="p-3.5 rounded-2xl bg-white/80 border border-pink-200/80 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
              <span>Синхронная работа из базы данных</span>
            </span>
            <button
              type="button"
              onClick={loadSettings}
              disabled={loading}
              className="px-3 py-1.5 rounded-xl bg-white/95 border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Обновить</span>
            </button>
          </div>
          <p className="text-[14px] text-slate-700 leading-relaxed break-words">
            Все настройки сохраняются в таблицу <b>app_settings</b> и сразу подхватываются сервером без перезапуска и без Secrets. Секретные ключи обратно в браузер не возвращаются.
          </p>
        </div>

        {/* 1. CROSSPOST_ENCRYPTION_KEY */}
        <div className="p-4 rounded-2xl bg-white/75 border-2 border-pink-200/80 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-bold text-slate-900 break-words">
                1. CROSSPOST_ENCRYPTION_KEY — ключ шифрования токенов
              </p>
              <p className="text-[14px] text-slate-700 mt-0.5 break-words">
                Закрывает токены Discord, Одноклассников, Pinterest, MAX и API-шлюзов в базе данных (AES-256).
              </p>
            </div>
            {data && (
              <span className={`px-2.5 py-1 rounded-xl border text-[14px] font-bold shrink-0 ${getSourceLabel(data.encryptionKeySource).className}`}>
                {getSourceLabel(data.encryptionKeySource).label}
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="password"
              value={encryptionKeyInput}
              onChange={(e) => setEncryptionKeyInput(e.target.value)}
              placeholder={
                data?.hasEncryptionKey
                  ? `${data.encryptionKeyHint} — оставьте пустым, чтобы не менять`
                  : 'Минимум 16 символов или нажмите «Сгенерировать»'
              }
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-2xl bg-white/95 border border-pink-300 focus:border-pink-500 outline-none text-[14px] text-slate-900"
            />
            {confirmRegen ? (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleGenerateKey}
                  disabled={generating}
                  className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[14px] font-bold cursor-pointer disabled:opacity-60"
                >
                  {generating ? 'Генерируем...' : 'Да, заменить и перешифровать'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRegen(false)}
                  className="px-3.5 py-2.5 rounded-2xl bg-white border border-pink-300 text-slate-800 text-[14px] font-bold cursor-pointer"
                >
                  Отмена
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (data?.hasEncryptionKey) setConfirmRegen(true);
                  else handleGenerateKey();
                }}
                disabled={generating}
                className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60"
              >
                {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{data?.hasEncryptionKey ? 'Обновить ключ' : 'Сгенерировать и сохранить'}</span>
              </button>
            )}
          </div>
        </div>

        {/* 2. OK.ru Global App Keys (optional) */}
        <div className="p-4 rounded-2xl bg-white/75 border-2 border-orange-200/80 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-bold text-slate-900">
                2. Одноклассники (OK.ru) — общие ключи приложения (необязательно)
              </p>
              <p className="text-[14px] text-slate-700 mt-0.5 break-words">
                Если заполните здесь один раз, при подключении групп OK.ru достаточно вставить только вечный токен и ID группы.
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-xl border text-[14px] font-bold shrink-0 ${
                okReady
                  ? 'bg-sky-100/90 border-sky-300 text-sky-900'
                  : 'bg-orange-100/90 border-orange-300 text-orange-900'
              }`}
            >
              {okReady ? 'Готово для всех групп' : 'Не обязательно'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <label className="font-bold text-slate-900">OK_APP_KEY (публичный ключ)</label>
                {data && (
                  <span className={`px-2 py-0.5 rounded-lg border text-[14px] font-semibold ${getSourceLabel(data.okAppKeySource).className}`}>
                    {getSourceLabel(data.okAppKeySource).label}
                  </span>
                )}
              </div>
              <input
                type="text"
                value={okAppKeyInput}
                onChange={(e) => setOkAppKeyInput(e.target.value)}
                placeholder="Например: CBAKABCDEFABABABA"
                className="w-full px-3.5 py-2.5 rounded-2xl bg-white/95 border border-pink-300 focus:border-pink-500 outline-none text-[14px] text-slate-900 break-all"
              />
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <label className="font-bold text-slate-900">OK_APP_SECRET (секретный ключ)</label>
                {data && (
                  <span className={`px-2 py-0.5 rounded-lg border text-[14px] font-semibold ${getSourceLabel(data.okAppSecretSource).className}`}>
                    {getSourceLabel(data.okAppSecretSource).label}
                  </span>
                )}
              </div>
              <input
                type="password"
                value={okAppSecretInput}
                onChange={(e) => setOkAppSecretInput(e.target.value)}
                placeholder={
                  data?.hasOkAppSecret
                    ? `${data.okAppSecretHint} — оставьте пустым, чтобы не менять`
                    : 'Секретный ключ приложения с apiok.ru'
                }
                className="w-full px-3.5 py-2.5 rounded-2xl bg-white/95 border border-pink-300 focus:border-pink-500 outline-none text-[14px] text-slate-900"
              />
            </div>
          </div>
        </div>

        {/* Beginner instructions */}
        <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-200/80 space-y-2">
          <p className="font-bold text-slate-900 flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-orange-600 shrink-0" />
            <span>Короткая подсказка</span>
          </p>
          <ul className="list-disc list-inside space-y-1 text-[14px] text-slate-800 leading-relaxed pl-1">
            <li><b>Шаг 1:</b> нажмите <b>«Сгенерировать и сохранить»</b> у ключа шифрования (один раз и готово).</li>
            <li><b>Discord</b> и <b>Pinterest</b> работают сразу без общих ключей в админке — все их настройки вводятся прямо в разделе «Кросспостинг».</li>
            <li><b>Одноклассники (OK.ru):</b> создайте бесплатное приложение в <b>apiok.ru</b> (вход с обычного профиля OK, РФ поддерживается), запросите права <b>VALUABLE_ACCESS, GROUP_CONTENT, PHOTO_CONTENT</b> и вставьте сюда публичный и секретный ключи (либо прямо в форму подключения канала).</li>
          </ul>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-[14px] text-slate-700 font-medium break-words">
            {data?.updatedAt
              ? `Обновлено: ${new Date(data.updatedAt).toLocaleString('ru-RU')}`
              : 'Изменения ещё не сохранялись в базу'}
          </span>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[14px] font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm hover:opacity-95 disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>{saving ? 'Сохраняем...' : 'Сохранить ключи в базу'}</span>
          </button>
        </div>
      </div>
    </CollapsibleSection>
  );
};
