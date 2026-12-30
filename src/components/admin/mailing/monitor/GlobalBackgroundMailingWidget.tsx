import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Mail, Maximize2, Send } from 'lucide-react';
import type { UserAccount } from '../../../../types';
import { ActiveMailingCampaign, MailingProgressModal } from '../MailingProgressModal';

interface ActiveMailingSnapshot {
  campaign: ActiveMailingCampaign;
  isWorkerActive: boolean;
  batchSize: number;
  delayMs: number;
  percent: number;
}

interface GlobalBackgroundMailingWidgetProps {
  currentUser: UserAccount | null;
  isLoggedIn: boolean;
}

const PRIMARY_ADMIN_IDS = new Set(['16926299042', '169262990']);

export const GlobalBackgroundMailingWidget: React.FC<GlobalBackgroundMailingWidgetProps> = ({
  currentUser,
  isLoggedIn
}) => {
  const [activeList, setActiveList] = useState<ActiveMailingSnapshot[]>([]);
  const [expandedCampaign, setExpandedCampaign] = useState<ActiveMailingSnapshot | null>(null);
  const [otherModalOpen, setOtherModalOpen] = useState(false);

  const rawId = String(currentUser?.id || '').trim();
  const role = String(currentUser?.role || '').toLowerCase();
  const isAdmin =
    isLoggedIn &&
    Boolean(rawId) &&
    (PRIMARY_ADMIN_IDS.has(rawId) || role === 'admin' || role === 'superadmin');

  const fetchActiveMailings = useCallback(async () => {
    if (!isAdmin) {
      setActiveList([]);
      return;
    }
    try {
      const res = await fetch('/api/admin/mailing/active', {
        headers: { 'x-user-id': rawId }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.activeCampaigns)) {
        setActiveList(data.activeCampaigns);
      }
    } catch {
      // Transient fetch error — keep showing last known state
    }
  }, [isAdmin, rawId]);

  useEffect(() => {
    if (!isAdmin) {
      setActiveList([]);
      setExpandedCampaign(null);
      return;
    }

    void fetchActiveMailings();
    const timerId = window.setInterval(() => {
      void fetchActiveMailings();
    }, 3000);

    const onUpdated = () => {
      void fetchActiveMailings();
    };
    const onModalVis = (e: Event) => {
      const detail = (e as CustomEvent<{ open?: boolean; source?: string }>).detail;
      if (detail?.source === 'global') return;
      const adminOpen = Boolean(detail?.open);
      setOtherModalOpen(adminOpen);
      if (adminOpen) {
        setExpandedCampaign(null);
      }
    };

    window.addEventListener('iismm:mailing-updated', onUpdated);
    window.addEventListener('iismm:mailing-modal-visibility', onModalVis);

    return () => {
      window.clearInterval(timerId);
      window.removeEventListener('iismm:mailing-updated', onUpdated);
      window.removeEventListener('iismm:mailing-modal-visibility', onModalVis);
    };
  }, [isAdmin, fetchActiveMailings]);

  if (!isAdmin) return null;

  const primarySnapshot = activeList[0] || null;
  const shouldShowPill = Boolean(primarySnapshot && !expandedCampaign && !otherModalOpen);

  return (
    <>
      {shouldShowPill && primarySnapshot && (
        <div className="fixed bottom-24 md:bottom-6 left-3 sm:left-5 z-40 max-w-[calc(100vw-24px)] w-[300px] sm:w-[330px]">
          <button
            type="button"
            onClick={() => setExpandedCampaign(primarySnapshot)}
            className="w-full text-left p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-lg cursor-pointer transition-transform hover:scale-[1.01]"
          >
            <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/95 via-pink-100/95 via-orange-100/95 via-pink-100/95 to-sky-100/95 backdrop-blur-xl px-3.5 py-3 space-y-2">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="p-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
                    {primarySnapshot.campaign.channel === 'telegram_rich' ? (
                      <Send className="w-4 h-4" />
                    ) : (
                      <Mail className="w-4 h-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[14px] font-extrabold text-slate-900 truncate">
                      Рассылка в фоне {activeList.length > 1 ? `(+${activeList.length - 1})` : ''}
                    </div>
                    <div className="text-[14px] font-medium text-slate-700 truncate">
                      {primarySnapshot.campaign.title || 'Активная рассылка'}
                    </div>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-extrabold shrink-0">
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>{primarySnapshot.percent}%</span>
                </span>
              </div>

              <div className="w-full h-2.5 rounded-full bg-white/90 border border-pink-300 overflow-hidden p-0.5">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 transition-all duration-300"
                  style={{ width: `${Math.max(4, primarySnapshot.percent)}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-[14px] font-semibold text-slate-800">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Loader2 className="w-3.5 h-3.5 text-pink-600 animate-spin shrink-0" />
                  <span className="truncate">
                    {primarySnapshot.campaign.sentCount +
                      primarySnapshot.campaign.failedCount +
                      primarySnapshot.campaign.blockedCount +
                      primarySnapshot.campaign.deletedCount}{' '}
                    из {primarySnapshot.campaign.totalRecipients}
                  </span>
                </span>
                <span className="text-pink-700 font-bold shrink-0">Развернуть</span>
              </div>
            </div>
          </button>
        </div>
      )}

      <MailingProgressModal
        isOpen={Boolean(expandedCampaign && !otherModalOpen)}
        campaign={expandedCampaign?.campaign || null}
        userId={rawId}
        modalSource="global"
        initialBatchSize={expandedCampaign?.batchSize || 5}
        initialDelayMs={expandedCampaign?.delayMs || 1000}
        onClose={() => {
          setExpandedCampaign(null);
          void fetchActiveMailings();
        }}
        onCampaignUpdated={() => {
          void fetchActiveMailings();
        }}
      />
    </>
  );
};
