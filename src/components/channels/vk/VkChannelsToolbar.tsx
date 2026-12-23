import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, Link2, Loader2, Users } from 'lucide-react';
import { VkAccountPublic, VkTargetItem } from './types';
import { VkAuthModal } from './VkAuthModal';
import { VkTargetsModal } from './VkTargetsModal';
import { VkInstructionModal } from './VkInstructionModal';

export interface VkChannelsToolbarProps {
  userId: string;
}

export const VkChannelsToolbar: React.FC<VkChannelsToolbarProps> = ({ userId }) => {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [appId, setAppId] = useState('54980033');
  const [connected, setConnected] = useState(false);
  const [account, setAccount] = useState<VkAccountPublic | null>(null);
  const [targets, setTargets] = useState<VkTargetItem[]>([]);
  const [callbackUrl, setCallbackUrl] = useState('https://iismm.ru/api/vk/callback');

  const [openModal, setOpenModal] = useState<'none' | 'auth' | 'targets' | 'guide'>('none');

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
      setTargets(Array.isArray(data.targets) ? data.targets : []);
      if (data.callbackUrl) setCallbackUrl(String(data.callbackUrl));
    } catch {
      // keep silent in toolbar
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const selectedCount = targets.filter((t) => t.isSelected).length;

  return (
    <>
      <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
        <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/82 via-pink-100/82 via-orange-100/82 via-pink-100/82 to-sky-100/82 backdrop-blur-xl px-3.5 py-3 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-3 min-w-0">
            {/* Compact label */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-extrabold text-[14px] flex items-center justify-center shrink-0">
                ВК
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-extrabold text-slate-900 break-words">
                  ВКонтакте (в разработке)
                </div>
                <div className="text-[14px] text-slate-700 font-medium truncate">
                  {loading ? (
                    'Проверка...'
                  ) : connected && account ? (
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      <span className="truncate">
                        <span className="hidden sm:inline">{account.fullName} · </span>
                        площадок: {targets.length}
                      </span>
                    </span>
                  ) : (
                    'Не привязан'
                  )}
                </div>
              </div>
            </div>

            {/* Mobile: icon-only compact buttons | Desktop: compact labeled buttons */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setOpenModal('auth')}
                title={
                  connected
                    ? 'Привязка ВКонтакте (в разработке)'
                    : 'Подключить ВКонтакте (в разработке)'
                }
                aria-label="Привязка ВКонтакте (в разработке)"
                className="h-10 px-2.5 sm:px-3.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Link2 className="w-4 h-4 shrink-0" />
                )}
                <span className="hidden sm:inline">
                  {connected ? 'Профиль ВК' : 'Привязать ВК'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setOpenModal('targets')}
                title={`Сообщества и личка ВК (в разработке) — выбрано ${selectedCount}`}
                aria-label="Сообщества и личка ВК (в разработке)"
                className="relative h-10 px-2.5 sm:px-3.5 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Users className="w-4 h-4 text-pink-600 shrink-0" />
                <span className="hidden sm:inline">
                  Сообщества ({selectedCount}/{targets.length})
                </span>
                {selectedCount > 0 && (
                  <span className="sm:hidden absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] leading-none font-extrabold flex items-center justify-center">
                    {selectedCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setOpenModal('guide')}
                title="Подробная инструкция ВКонтакте (в разработке)"
                aria-label="Инструкция ВКонтакте (в разработке)"
                className="h-10 px-2.5 sm:px-3.5 rounded-xl bg-white/85 hover:bg-white border border-orange-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <BookOpen className="w-4 h-4 text-orange-600 shrink-0" />
                <span className="hidden sm:inline">Инструкция</span>
              </button>
            </div>
          </div>

          <div className="px-3 py-2 rounded-xl bg-white/60 border border-orange-300/80 text-[14px] text-slate-800 font-medium break-words">
            Интеграция с ВКонтакте (в разработке): функции ещё настраиваются и могут временно работать нестабильно.
          </div>
        </div>
      </div>

      <VkAuthModal
        isOpen={openModal === 'auth'}
        onClose={() => setOpenModal('none')}
        userId={userId}
        configured={configured}
        appId={appId}
        connected={connected}
        account={account}
        onStatusChanged={loadStatus}
        onOpenTargets={() => setOpenModal('targets')}
        onOpenInstruction={() => setOpenModal('guide')}
      />

      <VkTargetsModal
        isOpen={openModal === 'targets'}
        onClose={() => setOpenModal('none')}
        userId={userId}
        connected={connected}
        targets={targets}
        callbackUrl={callbackUrl}
        onTargetsUpdated={setTargets}
        onOpenAuth={() => setOpenModal('auth')}
        onOpenInstruction={() => setOpenModal('guide')}
      />

      <VkInstructionModal
        isOpen={openModal === 'guide'}
        onClose={() => setOpenModal('none')}
        callbackUrl={callbackUrl}
        onOpenAuth={() => setOpenModal('auth')}
        onOpenTargets={() => setOpenModal('targets')}
      />
    </>
  );
};
