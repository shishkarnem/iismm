import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { PasswordInput } from '../../ui-kit/inputs/PasswordInput';

interface AdminAccessGateProps {
  currentUser?: {
    id?: string;
    email?: string;
    role?: string;
    name?: string;
  } | null;
  title?: string;
  subtitle?: string;
  onNavigate?: (path: string) => void;
  children: React.ReactNode;
}

// In-memory unlocked user ID so navigating between /admin/* subpages has zero flicker
let memUnlockedAdminUserId = '';

export function clearAdminGateMemorySession(): void {
  memUnlockedAdminUserId = '';
}

export function isStrictAdminRole(role?: string | null): boolean {
  const normalized = String(role || '').trim().toLowerCase();
  return normalized === 'admin' || normalized === 'superadmin';
}

export const AdminAccessGate: React.FC<AdminAccessGateProps> = ({
  currentUser,
  title = 'Подтверждение входа в админ-панель',
  onNavigate,
  children
}) => {
  const userId = String(currentUser?.id || '').trim();
  const hasAdminRole = isStrictAdminRole(currentUser?.role);

  const [unlockedForId, setUnlockedForId] = useState<string>(() =>
    hasAdminRole && userId && memUnlockedAdminUserId === userId ? userId : ''
  );
  const [checkingSession, setCheckingSession] = useState<boolean>(() =>
    Boolean(hasAdminRole && userId && memUnlockedAdminUserId !== userId)
  );
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isUnlocked = Boolean(hasAdminRole && userId && unlockedForId === userId);

  useEffect(() => {
    if (!hasAdminRole || !userId) {
      memUnlockedAdminUserId = '';
      setUnlockedForId('');
      setCheckingSession(false);
      return;
    }

    if (memUnlockedAdminUserId === userId) {
      setUnlockedForId(userId);
      setCheckingSession(false);
      return;
    }

    let cancelled = false;
    setCheckingSession(true);

    fetch(`/api/admin/session?userId=${encodeURIComponent(userId)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'x-user-id': userId }
    })
      .then((res) => (res.ok ? res.json() : { ok: false }))
      .then((data) => {
        if (cancelled) return;
        if (data?.ok) {
          memUnlockedAdminUserId = userId;
          setUnlockedForId(userId);
        } else {
          setUnlockedForId('');
        }
      })
      .catch(() => {
        if (!cancelled) setUnlockedForId('');
      })
      .finally(() => {
        if (!cancelled) setCheckingSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, [hasAdminRole, userId]);

  const goHome = () => {
    if (onNavigate) {
      onNavigate('/profile');
      return;
    }
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', '/profile');
      window.dispatchEvent(new Event('popstate'));
    }
  };

  if (!hasAdminRole) {
    return (
      <div className="min-h-[420px] flex items-center justify-center p-4">
        <div className="max-w-md w-full p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-lg">
          <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 backdrop-blur-xl p-6 sm:p-8 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center mx-auto shadow-md">
              <Lock className="w-8 h-8" />
            </div>
            <h2 className="text-[20px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent">
              Доступ ограничен
            </h2>
            <p className="text-[14px] text-slate-800 font-medium leading-relaxed">
              Раздел администрирования доступен только администраторам и супер-администраторам сервиса.
            </p>
            <button
              type="button"
              onClick={goHome}
              className="w-full py-3 px-5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-extrabold text-[14px] shadow-md hover:opacity-95 transition-all cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Вернуться в профиль</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isUnlocked) {
    return <>{children}</>;
  }

  if (checkingSession) {
    return (
      <div className="min-h-[320px] flex items-center justify-center p-4">
        <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-md">
          <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 backdrop-blur-xl px-6 py-4 flex items-center gap-3 text-[14px] font-bold text-slate-800">
            <Loader2 className="w-5 h-5 animate-spin text-pink-600 shrink-0" />
            <span>Проверка сессии администратора...</span>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Введите пароль администратора');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/admin/verify-password', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId
        },
        body: JSON.stringify({
          userId,
          email: currentUser?.email || '',
          password
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Неверный пароль администратора');
        return;
      }
      memUnlockedAdminUserId = userId;
      setPassword('');
      setUnlockedForId(userId);
    } catch {
      setError('Ошибка сети при проверке пароля');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[420px] flex items-center justify-center p-4">
      <div className="max-w-md w-full p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-lg">
        <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 backdrop-blur-xl p-6 sm:p-8 text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white flex items-center justify-center mx-auto shadow-md">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <h2 className="text-[20px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 via-pink-600 to-sky-700 bg-clip-text text-transparent">
            {title}
          </h2>

          <form onSubmit={handleSubmit} className="space-y-4 text-left">
            <div className="space-y-1.5">
              <label className="text-[14px] font-bold text-slate-900 block">
                Пароль администратора
              </label>
              <PasswordInput
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Введите ваш пароль"
                autoComplete="current-password"
                required
                inputClassName="w-full px-4 py-3 bg-white/85 border border-pink-300 rounded-xl text-[14px] text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-pink-400"
              />
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-white/80 border border-rose-300 text-[14px] text-rose-700 font-bold flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-6 bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold rounded-xl shadow-md hover:opacity-95 disabled:opacity-60 transition-all cursor-pointer inline-flex items-center justify-center gap-2"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Проверка...</span>
                </>
              ) : (
                <span>Подтвердить и войти</span>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default AdminAccessGate;
