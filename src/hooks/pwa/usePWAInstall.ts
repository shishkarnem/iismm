import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __iismmDeferredPrompt?: BeforeInstallPromptEvent | null;
  }
}

export function detectIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function detectIsIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isAppleTouch =
    ua.includes('macintosh') && typeof document !== 'undefined' && 'ontouchend' in document;
  return /iphone|ipad|ipod/.test(ua) || isAppleTouch;
}

export function detectIsAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  return /android/i.test(window.navigator.userAgent);
}

export const PWA_SESSION_FLAG_KEY = 'iismm_pwa_mode';
export const AUTH_SESSION_KEY = 'iismm_session_auth';
export const AUTH_USER_ID_KEY = 'iismm_saved_user_id';
export const AUTH_USER_CACHE_KEY = 'iismm_saved_user';

export function detectIsPwaLaunch(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (detectIsStandalone()) {
      sessionStorage.setItem(PWA_SESSION_FLAG_KEY, '1');
      return true;
    }
    const params = new URLSearchParams(window.location.search || '');
    if (params.get('pwa') === '1' || params.get('source') === 'pwa') {
      sessionStorage.setItem(PWA_SESSION_FLAG_KEY, '1');
      return true;
    }
    return sessionStorage.getItem(PWA_SESSION_FLAG_KEY) === '1';
  } catch {
    return detectIsStandalone();
  }
}

export function hasPersistentSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      localStorage.getItem(AUTH_SESSION_KEY) === 'true' &&
      Boolean(localStorage.getItem(AUTH_USER_ID_KEY) || localStorage.getItem(AUTH_USER_CACHE_KEY))
    );
  } catch {
    return false;
  }
}

export function savePersistentSession(userObj: Record<string, any> | null | undefined): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(AUTH_SESSION_KEY, 'true');
    localStorage.setItem(AUTH_SESSION_KEY, 'true');
    const uid = String(userObj?.id || userObj?.telegramId || '').trim();
    if (uid) {
      localStorage.setItem(AUTH_USER_ID_KEY, uid);
    }
    if (userObj && typeof userObj === 'object') {
      const { password, passwordHash, password_hash, ...safeUser } = userObj;
      localStorage.setItem(AUTH_USER_CACHE_KEY, JSON.stringify(safeUser));
    }
  } catch {}
}

export function readPersistentSessionUser(): Record<string, any> | null {
  if (typeof window === 'undefined') return null;
  try {
    if (localStorage.getItem(AUTH_SESSION_KEY) !== 'true') return null;
    const raw = localStorage.getItem(AUTH_USER_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && (parsed.id || parsed.telegramId)) {
        return parsed;
      }
    }
    const savedId = String(localStorage.getItem(AUTH_USER_ID_KEY) || '').trim();
    if (savedId) {
      return { id: savedId };
    }
    return null;
  } catch {
    try {
      const savedId = String(localStorage.getItem(AUTH_USER_ID_KEY) || '').trim();
      return savedId ? { id: savedId } : null;
    } catch {
      return null;
    }
  }
}

export function clearPersistentSession(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(AUTH_SESSION_KEY);
    localStorage.removeItem(AUTH_USER_ID_KEY);
    localStorage.removeItem(AUTH_USER_CACHE_KEY);
    sessionStorage.removeItem(AUTH_SESSION_KEY);
  } catch {}
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? window.__iismmDeferredPrompt || null : null
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectIsStandalone());
  const [isIOS] = useState<boolean>(() => detectIsIOS());
  const [isAndroid] = useState<boolean>(() => detectIsAndroid());

  useEffect(() => {
    setIsInstalled(detectIsStandalone());

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      window.__iismmDeferredPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      window.__iismmDeferredPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) setIsInstalled(true);
    };
    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handleDisplayChange);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      if (mediaQuery.removeEventListener) {
        mediaQuery.removeEventListener('change', handleDisplayChange);
      }
    };
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'manual_required'> => {
    const promptObj = deferredPrompt || window.__iismmDeferredPrompt;
    if (!promptObj) {
      return 'manual_required';
    }
    try {
      await promptObj.prompt();
      const { outcome } = await promptObj.userChoice;
      if (outcome === 'accepted') {
        window.__iismmDeferredPrompt = null;
        setDeferredPrompt(null);
        setIsInstalled(true);
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'manual_required';
    }
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isAndroid,
    install,
  };
}
