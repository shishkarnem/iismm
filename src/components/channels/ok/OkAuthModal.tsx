import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Users,
  X
} from 'lucide-react';
import { OkAccountPublic } from './types';

export interface OkAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  configured: boolean;
  connected: boolean;
  account: OkAccountPublic | null;
  redirectUri: string;
  onStatusChanged: () => void | Promise<void>;
  onOpenTargets: () => void;
}

export const OkAuthModal: React.FC<OkAuthModalProps> = ({
  isOpen,
  onClose,
  userId,
  configured,
  connected,
  account,
  redirectUri,
  onStatusChanged,
  onOpenTargets
}) => {
  const [busy, setBusy] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [accessToken, setAccessToken] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  if (!isOpen) return null;

  const handleOAuthConnect = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const returnTo = window.location.pathname || '/channels';
      const res = await fetch(
        `/api/ok/auth/url?userId=${encodeURIComponent(userId)}&returnTo=${encodeURIComponent(returnTo)}`,
        { headers: { 'x-user-id': userId } }
      );
      const data = await res.json();
      if (!res.ok || !data?.ok || !data.authUrl) {
        setNotice({ type: 'err', text: data?.error || 'Не удалось получить ссылку входа OK.ru' });
        return;
      }
      window.location.href = String(data.authUrl);
    } catch {
      setNotice({ type: 'err', text: 'Ошибка соединения с сервером.' });
    } finally {
      setBusy(false);
    }
  };

  const handleTokenConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken.trim()) {
      setNotice({ type: 'err', text: 'Вставьте Access Token Одноклассников.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/ok/connect-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ userId, accessToken: accessToken.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({ type: 'err', text: data?.error || 'Не удалось подключить токен.' });
        return;
      }
      setAccessToken('');
      setNotice({ type: 'ok', text: data.message || 'Профиль Одноклассников подключён!' });
      await onStatusChanged();
    } catch {
      setNotice({ type: 'err', text: 'Ошибка сети при подключении токена.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/ok/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ userId })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({ type: 'err', text: data?.error || 'Не удалось отключить профиль.' });
        return;
      }
      setNotice({ type: 'ok', text: 'Профиль Одноклассников отключён.' });
      await onStatusChanged();
    } catch {
      setNotice({ type: 'err', text: 'Ошибка сети.' });
    } finally {
      setBusy(false);
    }
  };

  const copyRedirectUri = () => {
    try {
      navigator.clipboard.writeText(redirectUri);
      setCopiedUri(true);
      setTimeout(() => setCopiedUri(false), 1800);
    } catch {}
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-200/35 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rounded-[22px] bg-gradient-to-r from-sky-100/92 via-pink-100/92 via-orange-100/92 via-pink-100/92 to-sky-100/92 backdrop-blur-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[18px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent">
                Подключение Одноклассников
              </h3>
              <p className="text-[14px] text-slate-800 mt-0.5 break-words">
                Вход в 1 клик для публикаций в личный профиль и несколько групп OK.ru
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="w-9 h-9 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!configured && (
            <div className="p-3 rounded-2xl bg-white/75 border border-orange-300 text-[14px] text-slate-900 font-semibold break-words">
              Администратору нужно заполнить Application Key и Secret Key в разделе «Админка → Настройки системы».
            </div>
          )}

          {connected && account && (
            <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-300 flex flex-wrap items-center gap-3">
              <div className="w-12 h-12 rounded-2xl overflow-hidden border border-orange-400 bg-white shrink-0 flex items-center justify-center">
                {account.avatarUrl ? (
                  <img
                    src={account.avatarUrl}
                    alt={account.fullName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-[14px] font-extrabold text-orange-600">OK</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[14px] font-extrabold text-slate-900 break-words">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                  <span>{account.fullName}</span>
                </div>
                <div className="text-[14px] text-slate-700 break-words">
                  ID: {account.okUserId || 'связан'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenTargets();
                }}
                className="h-10 px-3.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>Группы</span>
              </button>
            </div>
          )}

          {notice && (
            <div
              className={`p-3 rounded-2xl border text-[14px] font-bold break-words ${
                notice.type === 'ok'
                  ? 'bg-sky-50/90 border-sky-400 text-slate-900'
                  : 'bg-orange-50/90 border-orange-400 text-slate-900'
              }`}
            >
              {notice.text}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busy || !configured}
              onClick={handleOAuthConnect}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 disabled:opacity-50 text-white text-[15px] font-extrabold flex items-center justify-center gap-2 cursor-pointer shadow-sm"
            >
              {busy ? (
                <Loader2 className="w-5 h-5 animate-spin shrink-0" />
              ) : (
                <Link2 className="w-5 h-5 shrink-0" />
              )}
              <span>{connected ? 'Переподключить через OK.ru' : 'Подключить Одноклассники в 1 клик'}</span>
            </button>

            <div className="p-3 rounded-2xl bg-white/65 border border-sky-300 space-y-1.5">
              <div className="text-[14px] font-bold text-slate-900">
                Redirect URI для настроек приложения OK.ru:
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-white/90 border border-pink-200 text-[14px] text-slate-900 break-all">
                  {redirectUri}
                </code>
                <button
                  type="button"
                  onClick={copyRedirectUri}
                  className="h-9 px-3 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Copy className="w-4 h-4 text-pink-600 shrink-0" />
                  <span>{copiedUri ? 'Скопировано' : 'Копировать'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Collapsible manual permanent token fallback */}
          <div className="rounded-2xl bg-white/60 border border-pink-300 overflow-hidden">
            <button
              type="button"
              onClick={() => setManualOpen((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-[14px] font-extrabold text-slate-900 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-orange-600 shrink-0" />
                <span>Или подключить по вечному Access Token</span>
              </span>
              {manualOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
            </button>

            {manualOpen && (
              <form onSubmit={handleTokenConnect} className="px-3.5 pb-3.5 space-y-2.5 border-t border-pink-200 pt-2.5">
                <textarea
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  rows={3}
                  placeholder="Вставьте Access Token из настроек приложения OK.ru..."
                  className="w-full p-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-pink-400"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-10 px-4 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
                  <span>Сохранить и подтянуть группы</span>
                </button>
              </form>
            )}
          </div>

          {connected && (
            <div className="pt-1 flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={handleDisconnect}
                className="h-10 px-3.5 rounded-xl bg-white/85 hover:bg-white border border-orange-400 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-orange-600 shrink-0" />
                <span>Отключить мой профиль</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
