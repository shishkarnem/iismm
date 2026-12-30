import React, { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Loader2, Mail, Save, Send, Server } from 'lucide-react';

export interface SafeSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  fromName: string;
  fromEmail: string;
  defaultTelegramBatchSize: number;
  defaultTelegramDelayMs: number;
  defaultEmailBatchSize: number;
  defaultEmailDelayMs: number;
  hasPassword: boolean;
  passwordHint: string;
  updatedAt?: string;
}

interface MailingSmtpSettingsCardProps {
  config: SafeSmtpConfig;
  userId?: string;
  onConfigSaved: (next: SafeSmtpConfig) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const MailingSmtpSettingsCard: React.FC<MailingSmtpSettingsCardProps> = ({
  config,
  userId,
  onConfigSaved,
  onNotify
}) => {
  const [host, setHost] = useState(config.host);
  const [port, setPort] = useState(String(config.port || 465));
  const [secure, setSecure] = useState(config.secure);
  const [user, setUser] = useState(config.user);
  const [pass, setPass] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [fromName, setFromName] = useState(config.fromName || 'ИИSMM');
  const [fromEmail, setFromEmail] = useState(config.fromEmail || config.user || '');
  const [tgBatch, setTgBatch] = useState(String(config.defaultTelegramBatchSize || 5));
  const [tgDelay, setTgDelay] = useState(String(config.defaultTelegramDelayMs || 1000));
  const [emailBatch, setEmailBatch] = useState(String(config.defaultEmailBatchSize || 3));
  const [emailDelay, setEmailDelay] = useState(String(config.defaultEmailDelayMs || 2000));

  const [testEmail, setTestEmail] = useState(config.fromEmail || config.user || '');
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const res = await fetch('/api/admin/mailing/smtp', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': String(userId || '')
        },
        body: JSON.stringify({
          userId,
          host: host.trim(),
          port: Number(port) || 465,
          secure,
          user: user.trim(),
          pass: pass.trim() ? pass.trim() : undefined,
          fromName: fromName.trim(),
          fromEmail: fromEmail.trim(),
          defaultTelegramBatchSize: Number(tgBatch) || 5,
          defaultTelegramDelayMs: Number(tgDelay) || 1000,
          defaultEmailBatchSize: Number(emailBatch) || 3,
          defaultEmailDelayMs: Number(emailDelay) || 2000
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Не удалось сохранить настройки SMTP');
      }
      setPass('');
      onConfigSaved(data.config);
      onNotify('success', data.message || 'Настройки SMTP сохранены в базе данных PostgreSQL');
    } catch (err: any) {
      onNotify('error', err?.message || 'Ошибка сохранения SMTP');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestSmtp = async () => {
    if (!testEmail.trim()) {
      onNotify('error', 'Укажите Email для проверки отправки');
      return;
    }
    setIsTesting(true);
    try {
      const res = await fetch('/api/admin/mailing/smtp/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': String(userId || '')
        },
        body: JSON.stringify({ userId, to: testEmail.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Ошибка отправки тестового письма');
      }
      onNotify('success', data.message || `Тестовое письмо отправлено на ${testEmail}`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Не удалось выполнить тест SMTP');
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0"
    >
      <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 sm:p-6 space-y-5 min-w-0">
        <div className="flex items-start gap-3 border-b border-pink-300/70 pb-3.5">
          <span className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
            <Server size={20} />
          </span>
          <div className="min-w-0">
            <h3 className="text-[17px] sm:text-[18px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
              Настройки SMTP сервера и скоростей рассылки (PostgreSQL)
            </h3>
            <p className="text-[14px] text-slate-700 break-words">
              Эти параметры хранятся в базе данных и используются сразу для Email-рассылок, приветственных писем и кнопки «Забыли пароль».
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 min-w-0">
          <div className="space-y-1.5 min-w-0">
            <label className="block text-[14px] font-bold text-slate-800">SMTP сервер (Host)</label>
            <input
              type="text"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="mail.hosting.reg.ru"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 min-w-0">
            <div className="space-y-1.5 min-w-0">
              <label className="block text-[14px] font-bold text-slate-800">Порт</label>
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 font-mono focus:outline-none focus:border-pink-500"
              />
            </div>

            <div className="space-y-1.5 min-w-0">
              <label className="block text-[14px] font-bold text-slate-800">Шифрование</label>
              <label className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={secure}
                  onChange={(e) => setSecure(e.target.checked)}
                  className="w-4 h-4 accent-pink-600"
                />
                <span>SSL / TLS</span>
              </label>
            </div>
          </div>

          <div className="space-y-1.5 min-w-0">
            <label className="block text-[14px] font-bold text-slate-800">Логин (SMTP User)</label>
            <input
              type="text"
              value={user}
              onChange={(e) => setUser(e.target.value)}
              placeholder="info@arenda-ropa.com"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
            />
          </div>

          <div className="space-y-1.5 min-w-0">
            <label className="block text-[14px] font-bold text-slate-800">
              Пароль SMTP ({config.passwordHint})
            </label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                placeholder={config.hasPassword ? 'Оставьте пустым, чтобы сохранить текущий' : 'Введите пароль почтового ящика'}
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
              <button
                type="button"
                onClick={() => setShowPass((p) => !p)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-600 hover:text-pink-600 cursor-pointer"
              >
                {showPass ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5 min-w-0">
            <label className="block text-[14px] font-bold text-slate-800">Имя отправителя (From Name)</label>
            <input
              type="text"
              value={fromName}
              onChange={(e) => setFromName(e.target.value)}
              placeholder="ИИSMM"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
            />
          </div>

          <div className="space-y-1.5 min-w-0">
            <label className="block text-[14px] font-bold text-slate-800">Email отправителя (From Email)</label>
            <input
              type="email"
              value={fromEmail}
              onChange={(e) => setFromEmail(e.target.value)}
              placeholder="info@arenda-ropa.com"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
            />
          </div>
        </div>

        {/* Default Speeds */}
        <div className="p-4 rounded-2xl bg-white/70 border border-pink-300/80 space-y-3 min-w-0">
          <div className="text-[15px] font-bold text-slate-900">
            Скорость по умолчанию (можно менять до и во время рассылки)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="block text-[14px] font-semibold text-slate-800">Telegram: пакет (чел.)</label>
              <input
                type="number"
                min={1}
                max={100}
                value={tgBatch}
                onChange={(e) => setTgBatch(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] font-mono text-slate-900"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[14px] font-semibold text-slate-800">Telegram: пауза (мс)</label>
              <input
                type="number"
                min={200}
                max={90000}
                step={100}
                value={tgDelay}
                onChange={(e) => setTgDelay(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] font-mono text-slate-900"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[14px] font-semibold text-slate-800">Email: пакет (писем)</label>
              <input
                type="number"
                min={1}
                max={100}
                value={emailBatch}
                onChange={(e) => setEmailBatch(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] font-mono text-slate-900"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[14px] font-semibold text-slate-800">Email: пауза (мс)</label>
              <input
                type="number"
                min={200}
                max={90000}
                step={100}
                value={emailDelay}
                onChange={(e) => setEmailDelay(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] font-mono text-slate-900"
              />
            </div>
          </div>
        </div>

        {/* Save + Test SMTP Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
          <button
            type="submit"
            disabled={isSaving}
            className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-bold text-[14px] flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-60"
          >
            {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            <span>Сохранить SMTP в базу данных</span>
          </button>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1 sm:w-64">
              <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-pink-600" />
              <input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="Email для теста SMTP..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
            </div>
            <button
              type="button"
              onClick={handleTestSmtp}
              disabled={isTesting}
              className="px-4 py-2.5 rounded-2xl bg-white/90 border border-pink-400 text-pink-700 font-bold text-[14px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {isTesting ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
              <span>Отправить тест</span>
            </button>
          </div>
        </div>

        {config.hasPassword && (
          <div className="flex items-center gap-2 text-[14px] text-sky-900 font-medium">
            <CheckCircle2 size={16} className="text-sky-600 shrink-0" />
            <span>Пароль SMTP сохранён в базе данных PostgreSQL.</span>
          </div>
        )}
      </div>
    </form>
  );
};
