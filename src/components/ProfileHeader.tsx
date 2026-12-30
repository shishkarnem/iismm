import React, { useState, useEffect } from 'react';
import { Settings, LogOut, Smartphone, Mail, ShieldCheck, Sparkles, Users, MessageSquare, Bell, Wallet, UserPlus, UserMinus, Check, Compass } from 'lucide-react';
import { UserAccount } from '../types';
import ProfileAvatarBlock from './ProfileAvatarBlock';
import NotificationsModal from './NotificationsModal';
import { AcademyHelpButton } from './academy/AcademyHelpModal';
import type { AcademySectionSlug } from './academy/academyConstants';
import { TelegramIdLinkCard, TelegramLinkedResult } from './profile/TelegramIdLinkCard';
import { PWAInstallButton } from './pwa/PWAInstallCard';

interface ProfileHeaderProps {
  user: UserAccount;
  currentUser?: UserAccount;
  uploadingAvatar?: boolean;
  onAvatarFileUpload?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onAvatarGenerated?: (url: string) => void;
  onEditProfile?: () => void;
  onLogout?: () => void;
  onBindEmail?: () => void;
  onTelegramLinked?: (res: TelegramLinkedResult) => void;
  onNavigateToSocial?: () => void;
  onNavigate?: (path: string) => void;
  className?: string;
  isSocialPage?: boolean;
  isOwnProfile?: boolean;
  isProfileLoading?: boolean;
  academySectionSlug?: AcademySectionSlug;
  academyArticleId?: string;
  onOpenOnboardingTour?: () => void;
}

export default function ProfileHeader({
  user,
  currentUser,
  uploadingAvatar = false,
  onAvatarFileUpload,
  onAvatarGenerated,
  onEditProfile,
  onLogout,
  onBindEmail,
  onTelegramLinked,
  onNavigateToSocial,
  onNavigate,
  className = '',
  isSocialPage = false,
  isOwnProfile = true,
  isProfileLoading = false,
  academySectionSlug,
  academyArticleId,
  onOpenOnboardingTour
}: ProfileHeaderProps) {
  const resolvedAcademySlug: AcademySectionSlug =
    academySectionSlug || (isSocialPage ? 'social-chats' : 'profile-channels-teams');
  const dbId = user.id || '16926299042';

  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isTgIdModalOpen, setIsTgIdModalOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [liveUser, setLiveUser] = useState<Partial<UserAccount>>(user);
  const [isSubscribed, setIsSubscribed] = useState<boolean>(false);
  const [subscribing, setSubscribing] = useState<boolean>(false);

  const displayUser = { ...user, ...liveUser } as UserAccount;

  const effectiveTgIdNum = Number(displayUser.telegramId || 0);
  const tgId =
    effectiveTgIdNum > 0
      ? effectiveTgIdNum
      : dbId === '16926299042' || dbId === '169262990'
      ? '169262990'
      : 'Не привязан';

  const tgUsernameRaw =
    displayUser.telegramUsername ||
    (displayUser.username ? (String(displayUser.username).startsWith('@') ? String(displayUser.username) : `@${displayUser.username}`) : '') ||
    (isOwnProfile ? '@shishkarnem' : '');
  const cleanTgUsername = tgUsernameRaw.replace(/^@/, '').trim();
  const tgLink = cleanTgUsername
    ? `https://t.me/${cleanTgUsername}`
    : tgId && tgId !== 'Не привязан'
    ? `https://t.me/user?id=${tgId}`
    : 'https://t.me/IIrkiBot';

  const activeViewerId = currentUser?.id || '16926299042';

  // Clean name without duplicate surnames or words
  const cleanDisplayName = (() => {
    const raw = (displayUser.name || `${displayUser.firstName || ''} ${displayUser.lastName || ''}`).trim();
    if (!raw) return 'Пользователь';
    const words = raw.split(/\s+/).filter(Boolean);
    const seen = new Set<string>();
    const uniqueWords: string[] = [];
    for (const w of words) {
      const lower = w.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        uniqueWords.push(w);
      }
    }
    return uniqueWords.join(' ') || raw;
  })();

  // Check subscription status
  useEffect(() => {
    if (!activeViewerId || !dbId || isOwnProfile) return;
    fetch(`/api/subscriptions/check?followerId=${encodeURIComponent(activeViewerId)}&targetId=${encodeURIComponent(dbId)}`)
      .then(res => res.json())
      .then(data => {
        if (data && typeof data.isSubscribed === 'boolean') {
          setIsSubscribed(data.isSubscribed);
        }
      })
      .catch(() => null);
  }, [activeViewerId, dbId, isOwnProfile]);

  const handleToggleSubscription = async () => {
    if (subscribing) return;
    setSubscribing(true);
    try {
      const res = await fetch('/api/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          followerId: activeViewerId,
          targetId: dbId,
          targetTelegramId: displayUser.telegramId,
          targetName: cleanDisplayName,
          targetUsername: displayUser.telegramUsername || displayUser.username || '',
          targetAvatar: displayUser.userAvatar || displayUser.photoUrl || displayUser.avatarUrl || '',
          action: isSubscribed ? 'unsubscribe' : 'subscribe'
        })
      });
      const data = await res.json();
      if (data && typeof data.isSubscribed === 'boolean') {
        setIsSubscribed(data.isSubscribed);
      }
    } catch (e) {
      console.error('Error toggling subscription:', e);
    } finally {
      setSubscribing(false);
    }
  };

  // Full reset with prop changes (never retain fields from previously viewed user)
  useEffect(() => {
    setLiveUser(user);
  }, [user]);

  // Real-time direct PostgreSQL profile & balance fetch
  const fetchLiveProfile = (requestedId = dbId) => {
    if (!requestedId) return;
    const delays = [600, 1500, 2800, 4500, 6000];
    const run = async () => {
      for (let attempt = 0; attempt <= delays.length; attempt++) {
        try {
          const res = await fetch(`/api/user-profile?userId=${encodeURIComponent(requestedId)}`, {
            cache: 'no-store',
            headers: { 'x-user-id': requestedId }
          });
          if (!res.ok) {
            if ((res.status === 500 || res.status === 502 || res.status === 503 || res.status === 504) && attempt < delays.length) {
              await new Promise((r) => setTimeout(r, delays[attempt]));
              continue;
            }
            return;
          }
          const data = await res.json();
          if (!data?.success || !data?.user) return;
          const u = data.user;
          const matchesId =
            String(u.id || '') === String(requestedId) ||
            (u.telegramId && String(u.telegramId) === String(requestedId));
          if (!matchesId) return;
          setLiveUser(prev => ({ ...prev, ...u }));
          return;
        } catch {
          if (attempt < delays.length) {
            await new Promise((r) => setTimeout(r, delays[attempt]));
            continue;
          }
          return;
        }
      }
    };
    void run();
  };

  useEffect(() => {
    const requestedId = dbId;
    fetchLiveProfile(requestedId);

    if (isOwnProfile) {
      fetch(`/api/notifications?userId=${encodeURIComponent(requestedId)}`)
        .then(res => res.json())
        .then(data => {
          if (data.success && typeof data.unreadCount === 'number') {
            setUnreadCount(data.unreadCount);
          }
        })
        .catch(() => null);
    }

    const onFocus = () => {
      fetchLiveProfile(requestedId);
    };
    const onBgSynced = (ev: Event) => {
      if (!isOwnProfile) return;
      const synced = (ev as CustomEvent<Partial<UserAccount>>).detail;
      if (synced) {
        setLiveUser(prev => ({ ...prev, ...synced }));
      }
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('iismm-user-profile-synced', onBgSynced);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('iismm-user-profile-synced', onBgSynced);
    };
  }, [dbId, isOwnProfile]);

  // Calculate distinct balances per requirements: "ИИрки" = balance, "ИИрки Free" = balance_free
  const totalBalance = liveUser.balance !== undefined 
    ? Number(liveUser.balance) 
    : (Number(liveUser.balance_pay ?? user.balance_pay ?? 0) + Number(liveUser.balance_free ?? 0));

  const freeBalance = liveUser.balance_free !== undefined
    ? Number(liveUser.balance_free)
    : (Number(liveUser.balance_start ?? user.balance_start ?? 0) + 
       Number(liveUser.balance_ref ?? user.balance_ref ?? 0) + 
       Number(liveUser.balance_tarif ?? user.balance_tarif ?? 0) + 
       Number(liveUser.balance_admin ?? user.balance_admin ?? 0));

  const handleNavigateSocial = () => {
    if (onNavigateToSocial) {
      onNavigateToSocial();
    } else {
      const targetPath = `/social/${dbId}`;
      window.history.pushState(null, '', targetPath);
      window.dispatchEvent(new Event('popstate'));
    }
  };

  const handleNavigateTariff = () => {
    window.history.pushState(null, '', '/tarif');
    window.dispatchEvent(new Event('popstate'));
  };

  const handleNavigateFeed = () => {
    window.history.pushState(null, '', '/social/feed');
    window.dispatchEvent(new Event('popstate'));
  };

  const handleNavigateChat = () => {
    window.history.pushState(null, '', '/social/messages');
    window.dispatchEvent(new Event('popstate'));
  };

  const handleNavigateAuthors = () => {
    if (onNavigate) {
      onNavigate('/social/users');
    } else {
      window.history.pushState(null, '', '/social/users');
      window.dispatchEvent(new Event('popstate'));
    }
  };

  return (
    <>
      <div className={`bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md rounded-3xl p-5 sm:p-6 border border-pink-300 shadow-md flex flex-col sm:flex-row items-center sm:items-start justify-between gap-6 ${className}`}>
        {/* Left Column: Avatar & User Info */}
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 w-full sm:w-auto">
          <ProfileAvatarBlock
            user={displayUser}
            isLoading={isProfileLoading}
            isOwnProfile={isOwnProfile}
            uploadingAvatar={uploadingAvatar}
            onAvatarFileUpload={isOwnProfile ? onAvatarFileUpload : undefined}
            onAvatarGenerated={
              isOwnProfile && (onAvatarGenerated || onAvatarFileUpload)
                ? async (generatedUrl: string) => {
                    if (onAvatarGenerated) {
                      onAvatarGenerated(generatedUrl);
                      return;
                    }
                    try {
                      await fetch(`/api/users/${dbId}`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          userAvatar: generatedUrl,
                          user_avatar: generatedUrl,
                          photoUrl: generatedUrl
                        })
                      });
                      setLiveUser(prev => ({
                        ...prev,
                        userAvatar: generatedUrl,
                        photoUrl: generatedUrl,
                        avatarUrl: generatedUrl
                      }));
                      fetchLiveProfile();
                    } catch (err) {
                      console.error('Failed saving generated profile avatar:', err);
                    }
                  }
                : undefined
            }
            onNavigateToSocial={handleNavigateSocial}
            size="md"
          />

          <div className="space-y-2.5 text-center sm:text-left flex-1">
            <div className="flex items-center justify-center sm:justify-start gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 leading-none">
                {cleanDisplayName}
              </h1>
              {displayUser.role === 'admin' && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-sm font-bold bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white shadow-xs">
                  <ShieldCheck className="w-3.5 h-3.5 mr-1 text-white" />
                  Админ
                </span>
              )}

              {/* Notification Bell in Header - Only on own profile */}
              {isOwnProfile && (
                <button
                  onClick={() => setIsNotificationsOpen(true)}
                  className="p-2 rounded-2xl bg-white/80 hover:bg-white text-slate-700 hover:text-pink-600 border border-pink-200 transition-all relative cursor-pointer shadow-xs ml-1"
                  title="Уведомления и события"
                >
                  <Bell className="w-4 h-4 text-pink-500" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 bg-gradient-to-r from-pink-500 to-orange-500 text-white font-bold text-sm px-1.5 py-0.5 rounded-full shadow-xs ring-2 ring-white animate-pulse">
                      {unreadCount}
                    </span>
                  )}
                </button>
              )}

              {isOwnProfile && onOpenOnboardingTour && (
                <button
                  type="button"
                  onClick={onOpenOnboardingTour}
                  className="md:hidden p-2 rounded-2xl bg-white/80 hover:bg-white text-slate-700 hover:text-sky-600 border border-pink-200 transition-all cursor-pointer shadow-xs"
                  title="Вводный тур"
                  aria-label="Вводный тур"
                >
                  <Compass className="w-4 h-4 text-sky-500" />
                </button>
              )}

              <AcademyHelpButton
                sectionSlug={resolvedAcademySlug}
                articleId={academyArticleId}
                onNavigate={onNavigate}
              />
            </div>
            
            <div className="text-sm text-slate-700 font-medium flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1.5 pt-0.5">
              {tgUsernameRaw && (
                <>
                  <a 
                    href={tgLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-pink-600 font-bold hover:underline hover:text-pink-700 transition-colors cursor-pointer flex items-center gap-1"
                    title="Открыть Telegram профиль"
                  >
                    {tgUsernameRaw}
                  </a>
                  <span className="text-slate-400">•</span>
                </>
              )}
              <span className="bg-white/90 border border-pink-200 px-2.5 py-0.5 rounded-lg font-mono text-sm">
                ID: <code className="text-slate-900 font-bold">{dbId}</code>
              </span>
              <span className="text-slate-400">•</span>
              <a 
                href={tgLink}
                target="_blank"
                rel="noopener noreferrer"
                className="bg-white/90 hover:bg-pink-50 border border-sky-200 hover:border-sky-400 px-2.5 py-0.5 rounded-lg font-mono text-sm transition-all cursor-pointer"
                title="Открыть в Telegram"
              >
                telegram_id: <code className="text-slate-900 font-bold">{tgId}</code>
              </a>
            </div>

            <p className="text-sm text-slate-600 font-medium pt-0.5">
              Дата регистрации: <strong className="text-slate-800">{displayUser.createdAt ? new Date(displayUser.createdAt).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'}</strong>
            </p>

            {/* Balances Display */}
            {!isSocialPage && (
              <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                <button 
                  onClick={handleNavigateTariff}
                  className="px-4 py-2 rounded-2xl text-sm font-bold flex items-center gap-2 bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white shadow-md border border-white/30 cursor-pointer hover:opacity-95 active:scale-95 transition-all"
                  title="Перейти к тарифам и пополнению"
                >
                  <Sparkles className="w-4 h-4 text-white" />
                  <span>ИИрки: <strong className="font-mono text-sm font-bold">{totalBalance.toLocaleString('ru-RU')}</strong></span>
                </button>

                <button 
                  onClick={handleNavigateTariff}
                  className="px-4 py-2 rounded-2xl text-sm font-bold flex items-center gap-2 bg-white/90 hover:bg-white text-slate-800 border border-pink-300 shadow-xs cursor-pointer active:scale-95 transition-all"
                  title="Бесплатные бонусные и стартовые ИИрки"
                >
                  <Wallet className="w-4 h-4 text-pink-500" />
                  <span>ИИрки Free: <strong className="font-mono text-sm font-bold text-pink-600">{freeBalance.toLocaleString('ru-RU')}</strong></span>
                </button>
              </div>
            )}

            {/* Social Page Navigation Buttons */}
            {isSocialPage && (
              <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                {isOwnProfile && (
                  <button 
                    onClick={handleNavigateFeed}
                    className="px-4 py-2 rounded-2xl text-sm font-bold flex items-center gap-2 bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white shadow-md border border-white/20 cursor-pointer hover:opacity-95 active:scale-95 transition-all"
                    title="Перейти к ленте новостей"
                  >
                    <Users className="w-4 h-4 text-white" />
                    <span>Лента</span>
                  </button>
                )}

                {/* Chat Button: on own profile navigates to /social/messages; on other profiles only appears AFTER subscription */}
                {(isOwnProfile || isSubscribed) && (
                  <button 
                    onClick={() => {
                      if (isOwnProfile) {
                        handleNavigateChat();
                      } else {
                        window.history.pushState(null, '', `/social/messages/${dbId}`);
                        window.dispatchEvent(new Event('popstate'));
                      }
                    }}
                    className="px-4 py-2 rounded-2xl text-sm font-bold flex items-center gap-2 bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white shadow-md border border-white/20 cursor-pointer hover:opacity-95 active:scale-95 transition-all"
                    title="Перейти в чат"
                  >
                    <MessageSquare className="w-4 h-4 text-white" />
                    <span>Чат</span>
                  </button>
                )}

                {/* Authors Catalog Button */}
                <button 
                  id="profile-header-authors-btn"
                  onClick={handleNavigateAuthors}
                  className="px-4 py-2 rounded-2xl text-sm font-bold flex items-center gap-2 bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white shadow-md border border-white/20 cursor-pointer hover:opacity-95 active:scale-95 transition-all"
                  title="Список авторов платформы"
                >
                  <Users className="w-4 h-4 text-white" />
                  <span>Авторы</span>
                </button>

                {/* Subscribe / Subscribed toggle button - Only on other user profiles */}
                {!isOwnProfile && (
                  <button
                    id="profile-subscribe-toggle-btn"
                    type="button"
                    onClick={handleToggleSubscription}
                    disabled={subscribing}
                    className={`px-4 py-2 rounded-2xl text-sm font-bold flex items-center gap-2 cursor-pointer transition-all active:scale-95 shadow-md ${
                      isSubscribed
                        ? 'bg-white/95 text-pink-600 border border-pink-400 hover:bg-pink-50'
                        : 'bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white border border-white/20 hover:opacity-95'
                    }`}
                    title={isSubscribed ? 'Нажмите, чтобы отписаться' : 'Подписаться на соавтора'}
                  >
                    {isSubscribed ? (
                      <>
                        <UserMinus className="w-4 h-4 text-pink-600" />
                        <span>Отписаться</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-4 h-4 text-white" />
                        <span>Подписаться</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Control Buttons */}
        {!isSocialPage && (
          <div className="flex flex-col items-stretch gap-2 shrink-0 w-full sm:w-48">
            {onEditProfile && (
              <button 
                onClick={onEditProfile}
                className="w-full px-4 py-2 bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 hover:opacity-95 text-white font-bold text-sm rounded-xl shadow-md border border-white/20 transition-transform active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Settings className="w-4 h-4 text-white" />
                <span>Редактировать</span>
              </button>
            )}

            {onLogout && (
              <button 
                id="btn-profile-logout"
                onClick={onLogout}
                className="w-full px-4 py-2 bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white font-bold text-sm rounded-xl shadow-md border border-white/20 transition-transform active:scale-95 flex items-center justify-center gap-2 cursor-pointer hover:opacity-95"
                title="Выйти из аккаунта и очистить кэш"
              >
                <LogOut className="w-4 h-4 text-white" />
                <span>Выйти</span>
              </button>
            )}

            <PWAInstallButton className="w-full py-2 rounded-xl" />

            {!(effectiveTgIdNum > 0) && (
              <button
                id="btn-trigger-onboarding-tg"
                type="button"
                onClick={() => setIsTgIdModalOpen(true)}
                className="w-full px-4 py-2.5 bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-extrabold text-[14px] rounded-xl shadow-sm border border-pink-300/60 transition-transform active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-95"
              >
                <Smartphone className="w-4 h-4 shrink-0" />
                <span>+Телеграм +300 ИИрок</span>
              </button>
            )}

            {(!user.email || user.email.trim() === '') && onBindEmail && (
              <button 
                onClick={onBindEmail}
                className="w-full px-4 py-2 bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white font-bold text-sm rounded-xl shadow-xs border border-white/20 transition-transform active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-95"
              >
                <Mail className="w-4 h-4 text-white" />
                <span>Привязать E-mail</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Notifications Center Modal */}
      <NotificationsModal
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        userId={dbId}
        onUnreadCountChange={setUnreadCount}
        onNavigate={onNavigate}
      />

      {/* Link Telegram by Numeric ID + Password Modal */}
      <TelegramIdLinkCard
        userId={dbId}
        isModal={true}
        isOpen={isTgIdModalOpen}
        onClose={() => setIsTgIdModalOpen(false)}
        onLinked={(linked) => {
          setLiveUser((prev) => ({
            ...prev,
            telegramId: linked.telegramId,
            telegramUsername: linked.username || prev.telegramUsername,
            photoUrl: linked.photoUrl || prev.photoUrl,
            userAvatar: prev.userAvatar,
            balance: linked.balance ?? prev.balance
          }));
          fetchLiveProfile();
          onTelegramLinked?.(linked);
          setTimeout(() => setIsTgIdModalOpen(false), 1200);
        }}
      />
    </>
  );
}
