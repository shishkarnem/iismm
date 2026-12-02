const STORAGE_KEY = 'iismm_tg_premium';
let activeUserTelegramPremium = false;

export function getActiveUserTelegramPremium(): boolean {
  if (activeUserTelegramPremium) return true;
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === '1' || saved === 'true') {
        activeUserTelegramPremium = true;
        return true;
      }
      const tgUser = (window as any)?.Telegram?.WebApp?.initDataUnsafe?.user;
      if (tgUser && Boolean(tgUser.is_premium)) {
        activeUserTelegramPremium = true;
        return true;
      }
    } catch {}
  }
  return activeUserTelegramPremium;
}

export function setActiveUserTelegramPremium(isPremium: boolean): void {
  const nextVal = Boolean(isPremium);
  activeUserTelegramPremium = nextVal;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, nextVal ? '1' : '0');
    } catch {}
  }
}

export function isUserTelegramPremium(user?: { isPremium?: boolean; is_premium?: number | boolean } | null): boolean {
  if (!user) return false;
  return Boolean(user.isPremium || user.is_premium === true || Number(user.is_premium || 0) === 1);
}
