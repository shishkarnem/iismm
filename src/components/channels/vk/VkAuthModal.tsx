import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  Shield,
  Unlink,
  User as UserIcon,
  Users,
  X
} from 'lucide-react';
import { VK_SCOPE_LABELS, VkAccountPublic } from './types';
import { VkInstructionModal } from './VkInstructionModal';

export interface VkAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  configured: boolean;
  appId: string;
  connected: boolean;
  account: VkAccountPublic | null;
  onStatusChanged: () => Promise<void>;
  onOpenTargets?: () => void;
  onOpenInstruction?: () => void;
}

export const VkAuthModal: React.FC<VkAuthModalProps> = ({
  isOpen,
  onClose,
  userId,
  configured,
  appId,
  connected,
  account,
  onStatusChanged,
  onOpenTargets,
  onOpenInstruction
}) => {
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [showInstruction, setShowInstruction] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);
  const expectedStateRef = useRef<string>('');
  const exchangingRef = useRef<boolean>(false);

  const stopPopupPoll = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => {
    const isAllowedVkOrigin = (origin: string): boolean => {
      try {
        const parsed = new URL(origin);
        if (parsed.protocol !== 'https:') return false;
        const host = parsed.hostname.toLowerCase();
        return (
          host === 'vk.ru' ||
          host.endsWith('.vk.ru') ||
          host === 'vk.com' ||
          host.endsWith('.vk.com')
        );
      } catch {
        return false;
      }
    };

    const closePopupSafe = () => {
      const p = popupRef.current;
      popupRef.current = null;
      if (p && !p.closed) {
        try {
          p.close();
        } catch {
          // ignore
        }
      }
    };

    const exchangeVkCodeOnServer = async (params: {
      code: string;
      state: string;
      deviceId: string;
    }) => {
      if (exchangingRef.current) return;
      exchangingRef.current = true;
      setConnecting(true);
      setErrorMsg('');
      setNoticeMsg('Завершаем привязку аккаунта ВКонтакте...');

      try {
        const res = await fetch('/api/vk/oauth/exchange', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            'x-user-id': userId
          },
          body: JSON.stringify({
            userId,
            code: params.code,
            state: params.state,
            deviceId: params.deviceId
          })
        });
        const data = await res.json().catch(() => ({} as Record<string, any>));
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || 'Не удалось завершить привязку ВКонтакте.');
        }

        expectedStateRef.current = '';
        setErrorMsg('');
        setNoticeMsg(
          data.message || `Аккаунт ${data.fullName || 'ВКонтакте'} успешно привязан!`
        );
        await onStatusChanged();
        window.setTimeout(() => {
          void onStatusChanged();
        }, 2500);
      } catch (err) {
        expectedStateRef.current = '';
        setNoticeMsg('');
        setErrorMsg(
          err instanceof Error ? err.message : 'Ошибка при завершении авторизации ВКонтакте.'
        );
      } finally {
        exchangingRef.current = false;
        setConnecting(false);
      }
    };

    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      // Primary path: VK ID Web SDK postMessage callback directly from id.vk.ru / id.vk.com
      if (isAllowedVkOrigin(event.origin)) {
        if (!popupRef.current || event.source !== popupRef.current) return;
        const expectedState = expectedStateRef.current;
        if (!expectedState || data.action !== `oauth2_authorize_response${expectedState}`) {
          return;
        }

        stopPopupPoll();
        closePopupSafe();

        const payload = data.payload && typeof data.payload === 'object' ? data.payload : {};
        if (payload.error) {
          expectedStateRef.current = '';
          setConnecting(false);
          setNoticeMsg('');
          const errText =
            typeof payload.error === 'string'
              ? payload.error
              : String(payload.error?.error_description || payload.error?.error || 'Авторизация отменена.');
          setErrorMsg(errText);
          return;
        }

        if (String(payload.state || '') !== expectedState) {
          expectedStateRef.current = '';
          setConnecting(false);
          setNoticeMsg('');
          setErrorMsg('Не совпал параметр безопасности state. Нажмите «Подключить ВКонтакте» ещё раз.');
          return;
        }

        const code = String(payload.code || '').trim();
        const deviceId = String(payload.device_id || '').trim();
        if (!code) {
          expectedStateRef.current = '';
          setConnecting(false);
          setNoticeMsg('');
          setErrorMsg('ВКонтакте не передал код авторизации. Попробуйте ещё раз.');
          return;
        }

        void exchangeVkCodeOnServer({ code, state: expectedState, deviceId });
        return;
      }

      // Fallback path: same-origin message from /api/vk/oauth/callback redirect page
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      if (data.type !== 'VK_OAUTH_SUCCESS' && data.type !== 'VK_OAUTH_ERROR') return;

      stopPopupPoll();
      closePopupSafe();
      expectedStateRef.current = '';
      setConnecting(false);

      if (data.type === 'VK_OAUTH_SUCCESS') {
        setErrorMsg('');
        setNoticeMsg(
          data.message || `Аккаунт ${data.fullName || 'ВКонтакте'} успешно привязан!`
        );
        void onStatusChanged();
        window.setTimeout(() => {
          void onStatusChanged();
        }, 2500);
      } else {
        setNoticeMsg('');
        setErrorMsg(data.message || 'Авторизация ВКонтакте не была завершена.');
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      stopPopupPoll();
    };
  }, [onStatusChanged, userId]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleConnectPopup = async () => {
    if (connecting) return;
    setErrorMsg('');
    setNoticeMsg('');
    setConnecting(true);
    exchangingRef.current = false;

    const popup = window.open(
      'about:blank',
      'vk_oauth_popup',
      'width=600,height=720,menubar=no,toolbar=no,status=no,resizable=yes,scrollbars=yes'
    );
    if (!popup) {
      setConnecting(false);
      setErrorMsg('Браузер заблокировал всплывающее окно. Разрешите всплывающие окна для сайта и попробуйте снова.');
      return;
    }
    popupRef.current = popup;

    try {
      const res = await fetch(`/api/vk/oauth/url?userId=${encodeURIComponent(userId)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.url) {
        popup.close();
        popupRef.current = null;
        throw new Error(data?.error || 'Не удалось получить ссылку авторизации ВКонтакте');
      }

      expectedStateRef.current = String(data.state || '').trim();
      popup.location.href = data.url;
      stopPopupPoll();
      pollRef.current = window.setInterval(() => {
        if (!popupRef.current || popupRef.current.closed) {
          stopPopupPoll();
          popupRef.current = null;
          if (!exchangingRef.current) {
            setConnecting(false);
            void onStatusChanged();
          }
        }
      }, 650);
    } catch (err) {
      try {
        popup.close();
      } catch {
        // ignore
      }
      popupRef.current = null;
      expectedStateRef.current = '';
      setConnecting(false);
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка запуска авторизации ВКонтакте');
    }
  };

  const handleDisconnect = async () => {
    setErrorMsg('');
    setNoticeMsg('');
    setDisconnecting(true);
    try {
      const res = await fetch(`/api/vk/disconnect?userId=${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось отвязать аккаунт ВКонтакте');
      }
      setNoticeMsg('Аккаунт ВКонтакте отвязан.');
      await onStatusChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка отвязки ВКонтакте');
    } finally {
      setDisconnecting(false);
    }
  };

  const anyMissingExtendedScope =
    account &&
    (!account.hasExtendedScopes.groups ||
      !account.hasExtendedScopes.wall ||
      !account.hasExtendedScopes.photos ||
      !account.hasExtendedScopes.video ||
      !account.hasExtendedScopes.docs);

  return createPortal(
    <div
      className="fixed inset-0 z-[265] flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/55 via-pink-200/55 via-orange-200/55 via-pink-200/55 to-sky-200/55 backdrop-blur-md overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="my-auto w-full max-w-lg max-h-[88vh] flex flex-col p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/92 via-pink-100/92 via-orange-100/92 via-pink-100/92 to-sky-100/92 backdrop-blur-xl flex flex-col max-h-[calc(88vh-3px)] min-w-0 overflow-hidden">
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-pink-300/80 flex items-start justify-between gap-3 shrink-0">
            <div className="flex items-start gap-3 min-w-0">
              <div className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shrink-0">
                <Link2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[18px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent break-words">
                  Привязка аккаунта ВКонтакте
                </h3>
                <p className="text-[14px] text-slate-800 font-medium break-words">
                  Вход через отдельное окно VK ID (приложение {appId})
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 cursor-pointer shrink-0"
              aria-label="Закрыть окно"
            >
              <X className="w-5 h-5 text-pink-600" />
            </button>
          </div>

          {/* Body */}
          <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-left min-w-0">
            {errorMsg && (
              <div className="p-3.5 rounded-2xl bg-white/75 border border-rose-300 text-rose-900 text-[14px] font-bold flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="break-words">{errorMsg}</span>
              </div>
            )}

            {noticeMsg && (
              <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-300 text-slate-900 text-[14px] font-bold flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-pink-600 shrink-0 mt-0.5" />
                <span className="break-words">{noticeMsg}</span>
              </div>
            )}

            {!connected || !account ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-white/65 border border-pink-300/80 text-[14px] text-slate-800 space-y-2 break-words">
                  <p className="font-semibold text-slate-900">
                    После нажатия кнопки откроется официальное окно входа ВКонтакте. Нажмите «Разрешить», и ваш профиль сразу свяжется с кабинетом.
                  </p>
                  <p className="text-slate-700">
                    Токены хранятся только на сервере в базе данных и обновляются автоматически.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={connecting || !configured}
                  onClick={handleConnectPopup}
                  className="w-full px-5 py-3 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 disabled:opacity-55 text-white text-[15px] font-extrabold flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                >
                  {connecting ? (
                    <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                  ) : (
                    <ExternalLink className="w-5 h-5 shrink-0" />
                  )}
                  <span>{connecting ? 'Ожидаем подтверждение...' : 'Подключить ВКонтакте'}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Profile strip */}
                <div className="p-3.5 rounded-2xl bg-white/65 border border-pink-300 flex items-center gap-3 min-w-0">
                  {account.avatarUrl ? (
                    <img
                      src={account.avatarUrl}
                      alt={account.fullName}
                      className="w-12 h-12 rounded-2xl object-cover border border-pink-300 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shrink-0">
                      <UserIcon className="w-6 h-6" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-extrabold text-slate-900 break-words">
                      {account.fullName}
                    </div>
                    <div className="text-[14px] text-slate-700 break-words">
                      id{account.vkUserId}
                      {account.email ? ` · ${account.email}` : ''}
                    </div>
                  </div>
                </div>

                {/* Scopes */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[14px] font-extrabold text-slate-900">
                    <Shield className="w-4 h-4 text-pink-600 shrink-0" />
                    <span>Разрешения приложения</span>
                  </div>
                  <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2">
                    {VK_SCOPE_LABELS.map(({ key, label }) => {
                      const granted = account.hasExtendedScopes[key];
                      return (
                        <div
                          key={key}
                          className={`px-3 py-2 rounded-xl border text-[14px] font-bold flex items-center gap-1.5 min-w-0 ${
                            granted
                              ? 'bg-gradient-to-r from-sky-100/90 via-pink-100/90 to-orange-100/90 border-sky-400 text-slate-900'
                              : 'bg-white/60 border-orange-300 text-slate-700'
                          }`}
                        >
                          {granted ? (
                            <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-orange-500 shrink-0" />
                          )}
                          <span className="break-words min-w-0">{label}</span>
                        </div>
                      );
                    })}
                  </div>
                  {anyMissingExtendedScope && (
                    <p className="text-[14px] text-slate-800 bg-white/60 border border-orange-300/90 rounded-xl p-3 break-words">
                      Расширенные права ожидают одобрения техподдержки ВКонтакте. Вы уже можете добавить свои сообщества вручную по ссылке в разделе «Сообщества ВК».
                    </p>
                  )}
                </div>

                {/* Action buttons */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={handleConnectPopup}
                    className="flex-1 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 disabled:opacity-55 text-white text-[14px] font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${connecting ? 'animate-spin' : ''}`} />
                    <span>{connecting ? 'Ожидаем...' : 'Перепривязать'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={disconnecting}
                    onClick={handleDisconnect}
                    className="px-4 py-2.5 rounded-2xl bg-white/80 hover:bg-white border border-orange-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Unlink className="w-4 h-4 text-orange-600" />
                    <span>Отвязать</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Footer shortcuts */}
          <div className="p-4 border-t border-pink-300/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              {connected && onOpenTargets && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenTargets();
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Users className="w-4 h-4 text-pink-600" />
                  <span>Сообщества</span>
                </button>
              )}
              {onOpenInstruction && (
                <button
                  type="button"
                  onClick={() => setShowInstruction(true)}
                  className="px-3.5 py-2 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 text-orange-600" />
                  <span>Инструкция</span>
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold cursor-pointer"
            >
              Закрыть
            </button>
          </div>
        </div>
      </div>

      <VkInstructionModal
        isOpen={showInstruction}
        onClose={() => setShowInstruction(false)}
      />
    </div>,
    document.body
  );
};
