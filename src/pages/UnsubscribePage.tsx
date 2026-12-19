import React, { useEffect, useState } from 'react';
import { MailX, CheckCircle2, AlertTriangle, ArrowLeft, UserCheck } from 'lucide-react';
import { BRAND_ASSETS, toBrowserMediaProxyUrl } from '../constants/proTalkStorage';

interface UnsubscribePageProps {
  onNavigate?: (path: string) => void;
}

type UnsubState =
  | { status: 'loading' }
  | { status: 'success'; targetType: 'cold' | 'user' | null; email: string; message: string }
  | { status: 'error'; message: string };

export default function UnsubscribePage({ onNavigate }: UnsubscribePageProps) {
  const [state, setState] = useState<UnsubState>({ status: 'loading' });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = (params.get('token') || '').trim();
    if (!token) {
      setState({
        status: 'error',
        message: 'В ссылке отсутствует токен отписки. Проверьте полный адрес из письма.'
      });
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/mailing/unsubscribe?token=${encodeURIComponent(token)}&format=json`, {
          headers: { Accept: 'application/json' }
        });
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && data?.success) {
          setState({
            status: 'success',
            targetType: data.targetType === 'user' ? 'user' : 'cold',
            email: String(data.email || ''),
            message: String(data.message || 'Вы успешно отписались от рассылки.')
          });
        } else {
          setState({
            status: 'error',
            message: String(data?.message || 'Ссылка отписки недействительна или уже устарела.')
          });
        }
      } catch {
        if (!cancelled) {
          setState({
            status: 'error',
            message: 'Не удалось связаться с сервером. Попробуйте обновить страницу чуть позже.'
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const go = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
    } else {
      window.location.href = path;
    }
  };

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-sky-100/90 via-pink-100/90 via-orange-100/85 via-pink-100/90 to-sky-100/90 flex items-center justify-center p-4">
      <div className="w-full max-w-lg p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-xl">
        <div className="rounded-[22px] bg-gradient-to-br from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-xl p-6 sm:p-8 text-center space-y-5">
          <div className="flex justify-center">
            <img src={toBrowserMediaProxyUrl(BRAND_ASSETS.logo)} alt="ИИSMM" className="h-10 w-auto object-contain" />
          </div>

          <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 flex items-center justify-center text-white shadow-md">
            {state.status === 'loading' ? (
              <MailX className="w-7 h-7 animate-pulse" />
            ) : state.status === 'success' ? (
              <CheckCircle2 className="w-7 h-7" />
            ) : (
              <AlertTriangle className="w-7 h-7" />
            )}
          </div>

          <div className="space-y-2">
            <h1 className="text-[20px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent">
              {state.status === 'loading'
                ? 'Обработка запроса на отписку...'
                : state.status === 'success'
                ? state.targetType === 'user'
                  ? 'Отказ от рассылки сохранён'
                  : 'Вы отписались от рассылки'
                : 'Не удалось выполнить отписку'}
            </h1>

            {state.status === 'loading' && (
              <p className="text-[14px] text-slate-700 font-medium">
                Обновляем настройки получения писем в базе данных...
              </p>
            )}

            {state.status === 'success' && (
              <div className="space-y-2 text-[14px] text-slate-800 font-medium leading-relaxed">
                {state.email && (
                  <div className="inline-block px-3.5 py-1.5 rounded-xl bg-white/80 border border-pink-300 font-mono text-[14px] font-bold text-slate-900 break-all">
                    {state.email}
                  </div>
                )}
                <p>
                  {state.targetType === 'user'
                    ? 'В вашем профиле установлен отказ от получения информационных и рекламных писем на почту. При желании вы сможете снова включить уведомления в редакторе профиля.'
                    : 'Ваш электронный адрес переведён в статус «отписался» в базе рассылок и исключён из дальнейших отправок.'}
                </p>
              </div>
            )}

            {state.status === 'error' && (
              <p className="text-[14px] text-rose-700 font-semibold leading-relaxed">
                {state.message}
              </p>
            )}
          </div>

          <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => go('/')}
              className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold shadow-md hover:opacity-95 cursor-pointer flex items-center justify-center gap-2"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>На главную iismm.ru</span>
            </button>
            <button
              type="button"
              onClick={() => go('/profile')}
              className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 border border-pink-300 text-slate-800 text-[14px] font-bold hover:opacity-95 cursor-pointer flex items-center justify-center gap-2"
            >
              <UserCheck className="w-4 h-4 text-pink-600 shrink-0" />
              <span>Открыть профиль</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
