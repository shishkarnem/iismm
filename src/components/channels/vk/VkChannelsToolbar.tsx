import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Link2,
  Loader2,
  UserCircle2,
  Users
} from 'lucide-react';
import { VkAccountPublic, VkTargetItem, VkTeamAccountPublic, VkTeamInfo } from './types';
import { VkAuthModal } from './VkAuthModal';
import { VkTargetsModal } from './VkTargetsModal';
import { VkInstructionModal } from './VkInstructionModal';
import { VkLimitsAndQueuePanel } from '../vk-limits/VkLimitsAndQueuePanel';

export interface VkChannelsToolbarProps {
  userId: string;
}

const DEFAULT_COLLAPSED_COUNT = 6;

export const VkChannelsToolbar: React.FC<VkChannelsToolbarProps> = ({ userId }) => {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [appId, setAppId] = useState('54980033');
  const [connected, setConnected] = useState(false);
  const [account, setAccount] = useState<VkAccountPublic | null>(null);
  const [targets, setTargets] = useState<VkTargetItem[]>([]);
  const [teamTargets, setTeamTargets] = useState<VkTargetItem[]>([]);
  const [teamAccounts, setTeamAccounts] = useState<VkTeamAccountPublic[]>([]);
  const [teamInfo, setTeamInfo] = useState<VkTeamInfo | null>(null);
  const [callbackUrl, setCallbackUrl] = useState('https://iismm.ru/api/vk/callback');

  const [openModal, setOpenModal] = useState<'none' | 'auth' | 'targets' | 'guide'>('none');
  const [guideTarget, setGuideTarget] = useState<VkTargetItem | null>(null);
  const [vkListExpanded, setVkListExpanded] = useState(false);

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
      const ownList: VkTargetItem[] = Array.isArray(data.targets) ? data.targets : [];
      setTargets(ownList);
      setTeamTargets(Array.isArray(data.teamTargets) ? data.teamTargets : ownList);
      setTeamAccounts(Array.isArray(data.teamAccounts) ? data.teamAccounts : []);
      setTeamInfo(data.teamInfo || null);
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

  const handleOwnTargetsUpdated = (updatedOwn: VkTargetItem[]) => {
    setTargets(updatedOwn);
    setTeamTargets((prev) => {
      const others = prev.filter((t) => t.isOwn === false);
      return [...updatedOwn.map((t) => ({ ...t, isOwn: true })), ...others];
    });
    void loadStatus();
  };

  const displayTargets = teamTargets.length > 0 ? teamTargets : targets;
  const ownSelectedCount = targets.filter((t) => t.isSelected).length;
  const teamOnlyTargetsCount = teamTargets.filter((t) => t.isOwn === false).length;
  const visibleTargets = vkListExpanded
    ? displayTargets
    : displayTargets.slice(0, DEFAULT_COLLAPSED_COUNT);
  const hasMoreTargets = displayTargets.length > DEFAULT_COLLAPSED_COUNT;

  const openGuideForTarget = (target?: VkTargetItem) => {
    setGuideTarget(target || null);
    setOpenModal('guide');
  };

  return (
    <>
      <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
        <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/82 via-pink-100/82 via-orange-100/82 via-pink-100/82 to-sky-100/82 backdrop-blur-xl px-3.5 py-3 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
            {/* Compact label */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-extrabold text-[14px] flex items-center justify-center shrink-0">
                ВК
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-extrabold text-slate-900 break-words">
                  ВКонтакте (личные страницы и сообщества)
                </div>
                <div className="text-[14px] text-slate-700 font-medium break-words">
                  {loading ? (
                    'Проверка базы данных...'
                  ) : connected && account ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                      <span>
                        {account.fullName} · моих: {targets.length}
                        {teamOnlyTargetsCount > 0 ? ` · команды: ${teamOnlyTargetsCount}` : ''}
                      </span>
                    </span>
                  ) : teamTargets.length > 0 ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <Users className="w-4 h-4 text-pink-600 shrink-0" />
                      <span>
                        Свой ВК не привязан · доступно от команды: {teamTargets.length}
                      </span>
                    </span>
                  ) : (
                    'Не привязан'
                  )}
                </div>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setOpenModal('auth')}
                title={connected ? 'Профиль ВКонтакте' : 'Подключить ВКонтакте'}
                aria-label="Привязка ВКонтакте"
                className="h-10 px-3 sm:px-3.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Link2 className="w-4 h-4 shrink-0" />
                )}
                <span>{connected ? 'Профиль ВК' : 'Привязать ВК'}</span>
              </button>

              <button
                type="button"
                onClick={() => setOpenModal('targets')}
                title={`Сообщества и личка ВК — выбрано ${ownSelectedCount}`}
                aria-label="Сообщества и личка ВК"
                className="relative h-10 px-3 sm:px-3.5 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Users className="w-4 h-4 text-pink-600 shrink-0" />
                <span>
                  Мои ({ownSelectedCount}/{targets.length})
                </span>
              </button>

              <button
                type="button"
                onClick={() => openGuideForTarget(undefined)}
                title="Подробная инструкция ВКонтакте"
                aria-label="Инструкция ВКонтакте"
                className="h-10 px-3 sm:px-3.5 rounded-xl bg-white/85 hover:bg-white border border-orange-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <BookOpen className="w-4 h-4 text-orange-600 shrink-0" />
                <span>Инструкция</span>
              </button>
            </div>
          </div>

          {/* Connected team VK accounts summary */}
          {teamAccounts.length > 0 && teamInfo?.teamId && (
            <div className="px-3 py-2 rounded-xl bg-white/55 border border-pink-300/80 text-[14px] text-slate-800 flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-extrabold text-slate-900">
                Команда «{teamInfo.teamName || 'Моя команда'}» — профили ВК:
              </span>
              {teamAccounts.map((ta) => (
                <span
                  key={`${ta.ownerUserId}_${ta.vkUserId}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-xl bg-gradient-to-r from-sky-100/90 via-pink-100/90 to-orange-100/90 border border-pink-300 text-[14px] font-bold text-slate-900 break-words"
                >
                  <UserCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                  <span>{ta.fullName}</span>
                  <span className="text-slate-600 font-semibold">
                    {ta.isOwn ? '(мой)' : `(${ta.ownerName})`}
                  </span>
                </span>
              ))}
            </div>
          )}

          {/* Live VK connected channels list directly on /channels */}
          {displayTargets.length > 0 && (
            <div className="space-y-2.5 pt-1 border-t border-pink-300/60 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[14px] font-extrabold text-slate-900">
                  Подключенные площадки ВКонтакте ({displayTargets.length})
                </span>
                {hasMoreTargets && (
                  <button
                    type="button"
                    onClick={() => setVkListExpanded((prev) => !prev)}
                    className="px-3 py-1 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    {vkListExpanded ? (
                      <>
                        <ChevronUp className="w-4 h-4 text-pink-600" />
                        <span>Свернуть</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-4 h-4 text-pink-600" />
                        <span>Показать все ({displayTargets.length})</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 min-w-0">
                {visibleTargets.map((t) => {
                  const isGroup = t.targetType === 'group';
                  const isOwn = t.isOwn !== false;
                  const vkUrl = isGroup
                    ? `https://vk.com/${t.screenName || `club${t.groupId || t.ownerId.replace('-', '')}`}`
                    : `https://vk.com/${t.screenName || `id${t.ownerId}`}`;

                  return (
                    <div
                      key={t.id}
                      className="p-3 rounded-2xl bg-gradient-to-r from-sky-50/75 via-pink-50/75 via-orange-50/75 via-pink-50/75 to-sky-50/75 border border-pink-300/90 flex items-start gap-3 min-w-0"
                    >
                      <div className="w-11 h-11 rounded-xl overflow-hidden border border-pink-400 bg-white/80 shrink-0 flex items-center justify-center">
                        {t.avatarUrl ? (
                          <img
                            src={t.avatarUrl}
                            alt={t.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-[14px] font-extrabold text-sky-700">ВК</span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-extrabold shrink-0">
                            ВКонтакте
                          </span>
                          <span className="px-2 py-0.5 rounded-lg bg-white/85 border border-sky-300 text-slate-900 text-[14px] font-bold shrink-0">
                            {isGroup ? 'Сообщество' : 'Личная страница'}
                          </span>
                          <span className="px-2 py-0.5 rounded-lg bg-white/85 border border-pink-300 text-slate-900 text-[14px] font-bold shrink-0">
                            {isOwn
                              ? 'Мой'
                              : `Команда${t.ownerName ? `: ${t.ownerName}` : ''}`}
                          </span>
                          {t.isSelected && (
                            <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-100 via-pink-100 to-orange-100 border border-orange-300 text-slate-900 text-[14px] font-bold shrink-0">
                              Для публикаций
                            </span>
                          )}
                        </div>

                        <div className="font-extrabold text-[15px] text-slate-900 break-words">
                          {t.name}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[14px]">
                          <a
                            href={vkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-sky-700 hover:underline font-bold break-all"
                          >
                            <span>{t.screenName ? `@${t.screenName}` : `id${t.ownerId}`}</span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                          {isGroup && (
                            <button
                              type="button"
                              onClick={() => openGuideForTarget(t)}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-white/85 hover:bg-white border border-orange-300 text-slate-900 font-bold cursor-pointer"
                            >
                              <BookOpen className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                              <span>Инструкция</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Live VK rate limits & deferred reschedule queue */}
          <VkLimitsAndQueuePanel userId={userId} />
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
        onOpenInstruction={() => openGuideForTarget(undefined)}
      />

      <VkTargetsModal
        isOpen={openModal === 'targets'}
        onClose={() => setOpenModal('none')}
        userId={userId}
        connected={connected}
        targets={targets}
        callbackUrl={callbackUrl}
        onTargetsUpdated={handleOwnTargetsUpdated}
        onOpenAuth={() => setOpenModal('auth')}
        onOpenInstruction={() => openGuideForTarget(undefined)}
      />

      <VkInstructionModal
        isOpen={openModal === 'guide'}
        onClose={() => setOpenModal('none')}
        callbackUrl={callbackUrl}
        target={guideTarget}
        onOpenAuth={() => setOpenModal('auth')}
        onOpenTargets={() => setOpenModal('targets')}
      />
    </>
  );
};
