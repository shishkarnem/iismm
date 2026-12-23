import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Link2, Loader2, ArrowRight } from 'lucide-react';
import { VkAccountPublic } from '../channels/vk/types';
import { VkAuthModal } from '../channels/vk/VkAuthModal';
import { VkInstructionModal } from '../channels/vk/VkInstructionModal';

export interface VkProfileButtonProps {
  userId: string;
}

/**
 * Compact VK linking control for the Profile page.
 * Shows an icon button on mobile and a compact pill button on desktop,
 * opening the centered VK Auth Modal. Full community setup lives on `/channels`.
 */
export const VkProfileButton: React.FC<VkProfileButtonProps> = ({ userId }) => {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [appId, setAppId] = useState('54980033');
  const [connected, setConnected] = useState(false);
  const [account, setAccount] = useState<VkAccountPublic | null>(null);
  const [callbackUrl, setCallbackUrl] = useState('https://iismm.ru/api/vk/callback');

  const [authOpen, setAuthOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/vk/status?userId=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) return;
      setConfigured(Boolean(data.configured));
      if (data.appId) setAppId(String(data.appId));
      setConnected(Boolean(data.connected));
      setAccount(data.account || null);
      if (data.callbackUrl) setCallbackUrl(String(data.callbackUrl));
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
              ? `ВКонтакте (в разработке) — привязан: ${account.fullName}. Возможна временно нестабильная работа.`
              : 'Привязать аккаунт ВКонтакте (в разработке). Возможна временно нестабильная работа.'
          }
          aria-label="Привязка ВКонтакте (в разработке)"
          className="h-11 px-3 sm:px-4 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-sm"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          ) : connected ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <Link2 className="w-4 h-4 shrink-0" />
          )}
          <span className="sm:hidden">ВК (в разработке)</span>
          <span className="hidden sm:inline">
            {connected && account
              ? `ВКонтакте (в разработке): ${account.fullName}`
              : 'Привязать ВКонтакте (в разработке)'}
          </span>
        </button>

        {connected && (
          <button
            type="button"
            onClick={goToChannels}
            title="Настроить сообщества ВК в разделе «Каналы»"
            className="h-11 px-3 sm:px-3.5 rounded-2xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <span className="hidden sm:inline">Сообщества в Каналах</span>
            <ArrowRight className="w-4 h-4 text-pink-600 shrink-0" />
          </button>
        )}
      </div>

      <VkAuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        userId={userId}
        configured={configured}
        appId={appId}
        connected={connected}
        account={account}
        onStatusChanged={loadStatus}
        onOpenTargets={goToChannels}
        onOpenInstruction={() => setGuideOpen(true)}
      />

      <VkInstructionModal
        isOpen={guideOpen}
        onClose={() => setGuideOpen(false)}
        callbackUrl={callbackUrl}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenTargets={goToChannels}
      />
    </>
  );
};
