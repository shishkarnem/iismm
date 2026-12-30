import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Link2, Loader2 } from 'lucide-react';
import { OkAccountPublic } from '../channels/ok/types';
import { OkAuthModal } from '../channels/ok/OkAuthModal';

export interface OkProfileButtonProps {
  userId: string;
}

/**
 * Compact OK.ru linking control for the Profile page.
 * Mirrors VkProfileButton so both networks are equally easy to bind in 1 click.
 */
export const OkProfileButton: React.FC<OkProfileButtonProps> = ({ userId }) => {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [connected, setConnected] = useState(false);
  const [account, setAccount] = useState<OkAccountPublic | null>(null);
  const [redirectUri, setRedirectUri] = useState('https://iismm.ru/api/ok/callback');
  const [authOpen, setAuthOpen] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/ok/status?userId=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) return;
      setConfigured(Boolean(data.configured));
      setConnected(Boolean(data.connected));
      setAccount(data.account || null);
      if (data.redirectUri) setRedirectUri(String(data.redirectUri));
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const goToChannels = () => {
    window.history.pushState(null, '', '/channels');
    window.dispatchEvent(new Event('popstate'));
  };

  return (
    <>
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => setAuthOpen(true)}
          title={
            connected && account
              ? `Одноклассники — привязан: ${account.fullName}`
              : 'Привязать аккаунт Одноклассников'
          }
          aria-label="Привязка Одноклассников"
          className="h-11 px-3 sm:px-4 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-sm"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          ) : connected ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <Link2 className="w-4 h-4 shrink-0" />
          )}
          <span className="sm:hidden">OK.ru</span>
          <span className="hidden sm:inline">
            {connected && account
              ? `Одноклассники: ${account.fullName}`
              : 'Привязать Одноклассники'}
          </span>
        </button>

        {connected && (
          <button
            type="button"
            onClick={goToChannels}
            title="Настроить группы OK.ru в разделе «Каналы»"
            className="h-11 px-3 sm:px-3.5 rounded-2xl bg-white/80 hover:bg-white border border-orange-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <span className="hidden sm:inline">Группы в Каналах</span>
            <ArrowRight className="w-4 h-4 text-orange-600 shrink-0" />
          </button>
        )}
      </div>

      <OkAuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        userId={userId}
        configured={configured}
        connected={connected}
        account={account}
        redirectUri={redirectUri}
        onStatusChanged={loadStatus}
        onOpenTargets={goToChannels}
      />
    </>
  );
};
