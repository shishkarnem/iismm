import React, { useCallback, useEffect, useState } from 'react';
import { Check, ExternalLink, Loader2, Newspaper, RefreshCw, ShieldCheck } from 'lucide-react';
import { CollapsibleSection } from '../../ui-kit/CollapsibleSection';
import { ResponsiveActionBtn } from '../../ui-kit/ResponsiveActionBtn';

interface DzenAdminVerificationCardProps {
  adminUserId: string;
  triggerToast: (type: 'success' | 'error', message: string) => void;
}

export const DzenAdminVerificationCard: React.FC<DzenAdminVerificationCardProps> = ({
  adminUserId,
  triggerToast
}) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [metaTagName, setMetaTagName] = useState<'zen-verification' | 'yandex-verification'>('zen-verification');
  const [metaToken, setMetaToken] = useState('');
  const [verificationFilename, setVerificationFilename] = useState('');
  const [verificationContent, setVerificationContent] = useState('');
  const [verificationFileUrl, setVerificationFileUrl] = useState('');
  const [updatedAt, setUpdatedAt] = useState('');

  const loadConfig = useCallback(async () => {
    if (!adminUserId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/dzen/verification?userId=${encodeURIComponent(adminUserId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': adminUserId }
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setConfigured(Boolean(data.configured));
        setMetaTagName(data.metaTagName === 'yandex-verification' ? 'yandex-verification' : 'zen-verification');
        setMetaToken(String(data.metaToken || ''));
        setVerificationFilename(String(data.verificationFilename || ''));
        setVerificationContent(String(data.verificationContent || ''));
        setVerificationFileUrl(String(data.verificationFileUrl || ''));
        setUpdatedAt(String(data.updatedAt || ''));
      }
    } catch {
      triggerToast('error', 'Не удалось загрузить настройки подтверждения Дзена');
    } finally {
      setLoading(false);
    }
  }, [adminUserId, triggerToast]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/dzen/verification', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': adminUserId
        },
        body: JSON.stringify({
          userId: adminUserId,
          metaTagName,
          metaToken: metaToken.trim(),
          verificationFilename: verificationFilename.trim(),
          verificationContent: verificationContent.trim()
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось сохранить код подтверждения Дзена');
      }
      setConfigured(Boolean(data.config?.metaToken || data.config?.verificationFilename));
      setMetaTagName(data.config?.metaTagName === 'yandex-verification' ? 'yandex-verification' : 'zen-verification');
      setMetaToken(String(data.config?.metaToken || ''));
      setVerificationFilename(String(data.config?.verificationFilename || ''));
      setVerificationContent(String(data.config?.verificationContent || ''));
      setVerificationFileUrl(String(data.verificationFileUrl || ''));
      setUpdatedAt(String(data.config?.updatedAt || ''));
      triggerToast('success', 'Код подтверждения основного домена для Дзена сохранён (активны и метатег, и HTML-файл)');
    } catch (err: any) {
      triggerToast('error', err?.message || 'Ошибка сохранения настроек Дзена');
    } finally {
      setSaving(false);
    }
  };

  return (
    <CollapsibleSection
      title="Дзен · Подтверждение основного домена (только для администратора)"
      summary={
        configured
          ? verificationFilename
            ? `Активны метатег (${metaTagName}) и файл ${verificationFilename}`
            : `Настроен meta-тег: ${metaTagName}`
          : 'Код подтверждения не задан'
      }
      icon={<Newspaper size={18} />}
      defaultOpen={false}
    >
      {loading ? (
        <div className="flex items-center gap-2 py-3 text-[14px] font-semibold text-slate-700">
          <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
          <span>Загружаем настройки подтверждения...</span>
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-4">
          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 text-[14px] text-slate-800 space-y-1.5">
            <div className="flex items-center gap-2 font-extrabold text-slate-900">
              <ShieldCheck className="w-4 h-4 text-pink-600 shrink-0" />
              <span>Как подтвердить основной домен в Студии Дзена (1 раз, без повторного деплоя)</span>
            </div>
            <p className="leading-relaxed break-words">
              1. В Студии Дзена откройте <b>«Настройки» → «Свой сайт»</b> и введите <code>iismm.ru</code>.<br />
              2. Скопируйте из Дзена <b>всю строку метатега</b> (<code>&lt;meta name="zen-verification" content="..." /&gt;</code>) или только имя HTML-файла и вставьте в любое поле ниже.<br />
              3. Нажмите <b>«Сохранить код Дзена»</b> — сразу заработают <b>оба</b> способа проверки: и <b>«Метатег»</b> на главной странице, и <b>«HTML-файл»</b> в корне сайта. После этого нажмите «Проверить» в Студии Дзена.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Имя HTML-файла (необязательно, заполнится само)
              </label>
              <input
                type="text"
                value={verificationFilename}
                onChange={(e) => setVerificationFilename(e.target.value)}
                placeholder="zen_abc123.html"
                className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
            </div>
            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Строка метатега из Дзена (можно вставить целиком)
              </label>
              <input
                type="text"
                value={verificationContent}
                onChange={(e) => setVerificationContent(e.target.value)}
                placeholder='<meta name="zen-verification" content="..." />'
                className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Тип meta-тега
              </label>
              <select
                value={metaTagName}
                onChange={(e) =>
                  setMetaTagName(e.target.value as 'zen-verification' | 'yandex-verification')
                }
                className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-semibold text-slate-900"
              >
                <option value="zen-verification">zen-verification</option>
                <option value="yandex-verification">yandex-verification</option>
              </select>
            </div>
            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Код из content="..." (или вставьте весь тег выше)
              </label>
              <input
                type="text"
                value={metaToken}
                onChange={(e) => setMetaToken(e.target.value)}
                placeholder="Например NZFqbCPLX..."
                className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="text-[14px] text-slate-700 font-medium space-y-1 min-w-0">
              {verificationFileUrl && (
                <a
                  href={verificationFileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 font-bold text-pink-700 underline break-all"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>Проверить файл: {verificationFilename}</span>
                </a>
              )}
              {updatedAt && (
                <div>Обновлено: {new Date(updatedAt).toLocaleString('ru-RU')}</div>
              )}
            </div>

            <ResponsiveActionBtn
              icon={saving ? <RefreshCw size={16} className="animate-spin" /> : <Check size={16} />}
              label="Сохранить код Дзена"
              onClick={() => undefined}
              type="submit"
              disabled={saving}
              variant="vivid"
              alwaysShowLabel={true}
            />
          </div>
        </form>
      )}
    </CollapsibleSection>
  );
};
