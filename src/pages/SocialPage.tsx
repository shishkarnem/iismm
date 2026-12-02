import React, { useState, useEffect } from 'react';
import IirkySocialNetwork from '../components/IirkySocialNetwork';
import ProfileHeader from '../components/ProfileHeader';
import { UserAccount } from '../types';
import { BRAND_ASSETS, normalizeProTalkMediaUrl } from '../constants/proTalkStorage';

interface SocialPageProps {
  user: UserAccount;
  onUpdateUser: (updated: UserAccount) => void;
  currentPath?: string;
  onLogout?: () => void;
  onAvatarFileUpload?: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

export default function SocialPage({ 
  user, 
  onUpdateUser, 
  currentPath = '/social',
  onLogout,
  onAvatarFileUpload
}: SocialPageProps) {
  // Extract userId from path if present (e.g. /social/16926299042 vs /social/feed)
  const pathParts = currentPath.split('/').filter(Boolean);
  const secondPart = pathParts[1] || '';
  const isKnownSubTab = ['feed', 'feeds', 'messages', 'users', 'deals', 'coauthors', 'saved', 'ratings'].includes(secondPart);
  const targetId = (!isKnownSubTab && secondPart) ? secondPart : null;
  const isOwnProfile = !targetId || targetId === user.id || targetId === String(user.telegramId);

  const [targetUser, setTargetUser] = useState<UserAccount>(user);
  const [isProfileLoading, setIsProfileLoading] = useState<boolean>(false);

  // If user visits /social/feeds, gracefully redirect to /social/feed
  useEffect(() => {
    if (currentPath === '/social/feeds' || currentPath.startsWith('/social/feeds/')) {
      window.history.replaceState(null, '', '/social/feed?tab=subscriptions');
      window.dispatchEvent(new Event('popstate'));
    }
    if (currentPath === '/social/saved' || currentPath.startsWith('/social/saved/')) {
      window.history.replaceState(null, '', '/folders');
      window.dispatchEvent(new Event('popstate'));
    }
  }, [currentPath]);

  useEffect(() => {
    if (isOwnProfile || !targetId) {
      setTargetUser(user);
      setIsProfileLoading(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const numericId = !isNaN(Number(targetId)) ? Number(targetId) : undefined;

    setIsProfileLoading(true);
    setTargetUser({
      id: targetId,
      telegramId: numericId,
      name: 'Загрузка профиля...',
      firstName: '',
      lastName: '',
      username: '',
      telegramUsername: '',
      userAvatar: '',
      photoUrl: '',
      avatarUrl: '',
      hasRainbowHeart: false,
      role: 'user',
      tariff: 'Старт',
      tokens: 0,
      iirky: 0,
      balanceRub: 0,
      earningsRub: 0
    });

    fetch(`/api/users/${encodeURIComponent(targetId)}`, {
      signal: controller.signal,
      cache: 'no-store'
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data && (data.id || data.telegramId || data.success)) {
          const u = data.user || data;
          const rawUA = u.userAvatar || u.user_avatar || '';
          const cleanUA = rawUA ? normalizeProTalkMediaUrl(rawUA) : '';
          const safeUA = cleanUA && cleanUA !== BRAND_ASSETS.heartAvatar ? cleanUA : '';
          const rawPhoto = u.photoUrl || u.photo_url || u.avatarUrl || '';
          const cleanPhoto = rawPhoto ? normalizeProTalkMediaUrl(rawPhoto) : '';
          const safePhoto = cleanPhoto && cleanPhoto !== BRAND_ASSETS.heartAvatar ? cleanPhoto : '';

          setTargetUser({
            id: String(u.id || targetId),
            telegramId: u.telegramId || numericId,
            name: u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim() || `Пользователь ${targetId}`,
            firstName: u.firstName || u.name || '',
            lastName: u.lastName || '',
            username: u.username || u.telegramUsername || '',
            telegramUsername: u.telegramUsername || (u.username ? (String(u.username).startsWith('@') ? String(u.username) : `@${u.username}`) : ''),
            userAvatar: safeUA,
            photoUrl: safePhoto,
            avatarUrl: safeUA || safePhoto || '',
            hasRainbowHeart: Boolean(u.hasRainbowHeart),
            isPremium: Boolean(u.isPremium || Number(u.is_premium || 0) === 1),
            is_premium: Boolean(u.isPremium || Number(u.is_premium || 0) === 1) ? 1 : 0,
            role: u.role || 'user',
            tariff: u.tariff || 'Старт',
            tokens: u.balance || u.iirky || 0,
            iirky: u.balance || u.iirky || 0,
            balanceRub: 0,
            earningsRub: 0,
            createdAt: u.createdAt || u.created_at
          });
        } else {
          setTargetUser({
            id: targetId,
            telegramId: numericId,
            name: `Пользователь ${targetId}`,
            userAvatar: '',
            photoUrl: '',
            avatarUrl: '',
            hasRainbowHeart: false,
            role: 'user',
            tariff: 'Старт',
            tokens: 0,
            iirky: 0,
            balanceRub: 0,
            earningsRub: 0
          });
        }
      })
      .catch((err) => {
        if (cancelled || err?.name === 'AbortError') return;
        setTargetUser({
          id: targetId,
          telegramId: numericId,
          name: `Пользователь ${targetId}`,
          userAvatar: '',
          photoUrl: '',
          avatarUrl: '',
          hasRainbowHeart: false,
          role: 'user',
          tariff: 'Старт',
          tokens: 0,
          iirky: 0,
          balanceRub: 0,
          earningsRub: 0
        });
      })
      .finally(() => {
        if (!cancelled) setIsProfileLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [targetId, isOwnProfile, user]);

  return (
    <div className="space-y-6">
      <ProfileHeader 
        user={targetUser}
        currentUser={user}
        isSocialPage={true}
        isOwnProfile={isOwnProfile}
        isProfileLoading={!isOwnProfile && isProfileLoading}
        onLogout={onLogout}
        onAvatarFileUpload={isOwnProfile ? onAvatarFileUpload : undefined}
        academySectionSlug="social-chats"
      />
      <IirkySocialNetwork 
        user={targetUser} 
        currentUser={user} 
        onUpdateUser={onUpdateUser} 
        currentPath={currentPath} 
      />
    </div>
  );
}
