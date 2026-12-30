import React, { useState, useEffect, useRef } from 'react';
import { BRAND_ASSETS, markProTalkMediaUrlFailed, normalizeProTalkMediaUrl, toBrowserMediaProxyUrl } from '../constants/proTalkStorage';
import { stripDuplicateTitleFromPostContent } from '../utils/formatting/postTitleAndTagHelpers';
import { 
  MessageCircle, 
  Share2, 
  Eye, 
  Paperclip, 
  Volume2, 
  Film, 
  Video, 
  Copy, 
  Check, 
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Edit3,
  Trash2,
  TrendingUp,
  Lock,
  Heart
} from 'lucide-react';
import { TelegramAlbumCollage } from './TelegramAlbumCollage';
import MarkdownRenderer, { ImageLightboxModal, LightboxImageItem, renderV2Mode, getInlineButtonStyleClasses } from './MarkdownRenderer';
import EditPostModal from './EditPostModal';
import RepostModal from './RepostModal';
import ModerationAlertModal from './ModerationAlertModal';
import { getOrCreateGuestUser } from '../utils/guestUser';
import { canUseOtryv, hasRainbowHeart } from '../utils/tariff/tariffUtils';
import { TariffGateModal } from './tariffs/TariffGateBanner';
import {
  FeedPostMediaAndExcerpt,
  SinglePostAttachmentViewer
} from './post-card/FeedPostMediaAndExcerpt';
import { TakeStyleButton } from './post-card/TakeStyleButton';
import { CopyScenarioButton } from './post-card/CopyScenarioButton';
import { PostCardCommentsSection } from './post-card/PostCardCommentsSection';

export interface BlogPostComment {
  id: string;
  postId: string;
  parentCommentId: string | null;
  authorName: string;
  authorAvatar?: string;
  authorUserId?: string;
  authorUsername?: string;
  text: string;
  audioUrl?: string;
  audio_url?: string;
  likesCount?: number;
  createdAt: string;
  replies?: BlogPostComment[];
}

export interface BlogPostData {
  id: string;
  sourcePostId?: string;
  slug?: string;
  userId?: string;
  title: string;
  desc?: string;
  content: string;
  category?: string;
  tag?: string;
  format?: 'article' | 'video' | 'gallery' | 'photo';
  attachmentType?: string;
  attachmentUrl?: string;
  attachmentUrls?: string[];
  inlineButtons?: Array<Array<{ text: string; url?: string; style?: string; callback_data?: string }>>;
  messageFormat?: 'v2' | 'rich';
  image?: string;
  album?: Array<{ id: string; url: string; caption?: string }>;
  date?: string;
  dateStr?: string;
  readTime?: string;
  views?: number;
  likes?: number;
  shares?: number;
  sharesCount?: number;
  reactions?: { [key: string]: number };
  myReaction?: string;
  commentsCount?: number;
  topComment?: BlogPostComment;
  isPromoted?: boolean;
  isPinned?: boolean;
  promotedAt?: string | null;
  signature?: string;
  styleId?: string;
  styleTitle?: string;
  styleCategory?: string;
  structureId?: string;
  scenarioId?: string;
  canCopyScenario?: boolean;
  imageStyleId?: string;
  styleMeta?: {
    styleId?: string;
    styleTitle?: string;
    styleCategory?: string;
    stylePrompt?: string;
    structureId?: string;
    scenarioId?: string;
    imageStyleId?: string;
    messageFormat?: 'v2' | 'rich';
  };
  author?: {
    name: string;
    role?: string;
    tariff?: string;
    hasRainbowHeart?: boolean;
    avatar?: string;
    telegramId?: number;
    id?: string;
  };
}

interface PostCardRendererProps {
  post: BlogPostData;
  currentUser?: any;
  isSingleView?: boolean;
  onNavigate?: (path: string) => void;
  onPostUpdated?: (updated: BlogPostData) => void;
  onPostDeleted?: (postId: string) => void;
  onEditInRedactor?: (postId: string) => void;
  onRequireAuth?: (reason?: string) => void;
}

const REACTION_CONFIG: Array<{ key: string; emoji: string; label: string }> = [
  { key: 'like', emoji: '👍', label: 'Нравится' },
  { key: 'love', emoji: '❤️', label: 'Супер' },
  { key: 'fire', emoji: '🔥', label: 'Огонь' },
  { key: 'haha', emoji: '😂', label: 'Ха-ха' },
  { key: 'wow', emoji: '😮', label: 'Вау' },
];

export const PostCardRenderer: React.FC<PostCardRendererProps> = ({
  post,
  currentUser,
  isSingleView = false,
  onNavigate,
  onPostUpdated,
  onPostDeleted,
  onEditInRedactor,
  onRequireAuth
}) => {
  const [reactions, setReactions] = useState<{ [key: string]: number }>(post.reactions || { like: post.likes || 0 });
  const [myReaction, setMyReaction] = useState<string | undefined>(post.myReaction);
  const [isReacting, setIsReacting] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [viewsCount, setViewsCount] = useState<number>(post.views || 0);
  const [sharesCount, setSharesCount] = useState<number>((post as any).shares || post.sharesCount || 0);

  // Modals state
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRepostModalOpen, setIsRepostModalOpen] = useState(false);
  const [isPromoted, setIsPromoted] = useState<boolean>(Boolean(post.isPromoted || (post as any).is_promoted));
  const [isPromoting, setIsPromoting] = useState<boolean>(false);
  const [isPromoteGateOpen, setIsPromoteGateOpen] = useState<boolean>(false);
  const [promoteFeedback, setPromoteFeedback] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<LightboxImageItem | null>(null);

  const hasOtryvAccess = canUseOtryv(currentUser?.tariff, currentUser?.role);
  const showAuthorRainbowHeart = Boolean(
    post.author?.hasRainbowHeart || hasRainbowHeart(post.author?.tariff, post.author?.role)
  );

  const postRef = useRef<HTMLElement>(null);
  const hasViewedRef = useRef<boolean>(false);

  // Real View Counting via IntersectionObserver (persists to PostgreSQL database)
  useEffect(() => {
    if (isSingleView) {
      // In single view, increment view once per session
      const singleKey = `viewed_single_${post.id}`;
      if (!sessionStorage.getItem(singleKey)) {
        sessionStorage.setItem(singleKey, '1');
        fetch(`/api/blog/posts/${post.id}/view`, { method: 'POST' })
          .then(res => res.json())
          .then(data => {
            if (data.success && typeof data.views === 'number') {
              setViewsCount(data.views);
            }
          })
          .catch(() => null);
      }
      return;
    }

    const sessionKey = `viewed_feed_${post.id}`;
    if (sessionStorage.getItem(sessionKey)) {
      hasViewedRef.current = true;
      return;
    }

    const el = postRef.current;
    if (!el) return;

    let viewTimeout: any = null;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && !hasViewedRef.current) {
            // Must dwell on post in feed for at least 500ms to count as real view
            viewTimeout = setTimeout(async () => {
              if (hasViewedRef.current) return;
              hasViewedRef.current = true;
              try {
                sessionStorage.setItem(sessionKey, '1');
                const res = await fetch(`/api/blog/posts/${post.id}/view`, { method: 'POST' });
                const data = await res.json();
                if (data.success && typeof data.views === 'number') {
                  setViewsCount(data.views);
                } else {
                  setViewsCount(prev => prev + 1);
                }
              } catch (e) {
                setViewsCount(prev => prev + 1);
              }
            }, 500);
          } else {
            if (viewTimeout) clearTimeout(viewTimeout);
          }
        });
      },
      { threshold: 0.35 }
    );

    observer.observe(el);

    return () => {
      if (viewTimeout) clearTimeout(viewTimeout);
      observer.disconnect();
    };
  }, [post.id, isSingleView]);

  // Update views/shares if post prop changes
  useEffect(() => {
    if (typeof post.views === 'number' && post.views > viewsCount) {
      setViewsCount(post.views);
    }
    const propShares = (post as any).shares || post.sharesCount;
    if (typeof propShares === 'number') {
      setSharesCount(propShares);
    }
    setIsPromoted(Boolean(post.isPromoted || (post as any).is_promoted));
  }, [post.views, (post as any).shares, post.sharesCount, post.isPromoted, (post as any).is_promoted]);

  const handleTogglePromote = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentUser?.id) {
      onRequireAuth?.('Для продвижения поста в топ ленты войдите в аккаунт');
      return;
    }
    if (!hasOtryvAccess) {
      setIsPromoteGateOpen(true);
      return;
    }
    setIsPromoting(true);
    setPromoteFeedback(null);
    try {
      const res = await fetch(`/api/blog/posts/${encodeURIComponent(post.id)}/promote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: String(currentUser.id),
          promoted: !isPromoted
        })
      });
      const data = await res.json();
      if (res.status === 403 && data?.requiredTariff) {
        setIsPromoteGateOpen(true);
        return;
      }
      if (!res.ok || !data?.success) {
        setPromoteFeedback(data?.error || 'Не удалось обновить статус продвижения');
        return;
      }
      const nextVal = Boolean(data.isPromoted);
      setIsPromoted(nextVal);
      setPromoteFeedback(data.message || (nextVal ? 'Пост выведен в топ ленты!' : 'Продвижение отключено.'));
      onPostUpdated?.({ ...post, isPromoted: nextVal });
      setTimeout(() => setPromoteFeedback(null), 4000);
    } catch {
      setPromoteFeedback('Сетевая ошибка при изменении продвижения поста');
    } finally {
      setIsPromoting(false);
    }
  };

  // Comments state
  const [showComments, setShowComments] = useState<boolean>(isSingleView);
  const [loadedCommentsCount, setLoadedCommentsCount] = useState<number>(post.commentsCount || 0);
  const [imageError, setImageError] = useState<boolean>(false);
  const [isSubscribed, setIsSubscribed] = useState<boolean>(false);
  const [isSubscribing, setIsSubscribing] = useState<boolean>(false);

  // Moderation Alert Modal state
  const [moderationAlert, setModerationAlert] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: 'comment' | 'review' | 'general';
  }>({
    isOpen: false,
    title: '',
    message: '',
    type: 'comment'
  });

  // Check subscription status
  useEffect(() => {
    if (currentUser?.id && post?.userId && String(currentUser.id) !== String(post.userId)) {
      fetch(`/api/subscriptions/check?followerId=${encodeURIComponent(String(currentUser.id))}&targetId=${encodeURIComponent(String(post.userId))}`)
        .then(res => res.json())
        .then(data => {
          if (data && typeof data.isSubscribed === 'boolean') {
            setIsSubscribed(data.isSubscribed);
          }
        })
        .catch(() => null);
    }
  }, [currentUser?.id, post?.userId]);

  const handleToggleSubscribe = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentUser?.id) {
      if (onRequireAuth) onRequireAuth();
      return;
    }
    setIsSubscribing(true);
    try {
      if (isSubscribed) {
        await fetch(`/api/subscriptions?followerId=${encodeURIComponent(String(currentUser.id))}&targetId=${encodeURIComponent(String(post.userId))}`, {
          method: 'DELETE'
        });
        setIsSubscribed(false);
      } else {
        await fetch('/api/subscriptions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            followerId: String(currentUser.id),
            targetId: String(post.userId),
            targetName: post.author?.name,
            targetUsername: (post as any).authorUsername,
            targetAvatar: post.author?.avatar
          })
        });
        setIsSubscribed(true);
      }
    } catch (err) {
      console.error('Subscription error:', err);
    } finally {
      setIsSubscribing(false);
    }
  };

  const cleanAuthorName = (name?: string): string => {
    if (!name) return 'Команда ИИSMM';
    let cleaned = name.trim();
    cleaned = cleaned.replace(/Dr\.White\s+SAV\s+AI\s+SAV\s+AI/gi, 'Dr.White SAV AI');
    cleaned = cleaned.replace(/SAV\s+AI\s+SAV\s+AI/gi, 'SAV AI');
    const tokens = cleaned.split(/\s+/).filter(Boolean);
    if (tokens.length >= 2) {
      const deduped: string[] = [];
      tokens.forEach(tok => {
        if (deduped.length === 0 || deduped[deduped.length - 1].toLowerCase() !== tok.toLowerCase()) {
          deduped.push(tok);
        }
      });
      cleaned = deduped.join(' ');
    }
    return cleaned || 'Команда ИИSMM';
  };

  const postSlugOrId = post.slug || post.id;
  const postUrl = post.slug
    ? `/posts/${post.slug}`
    : post.id.startsWith('req_') || post.id.startsWith('blog_')
    ? `/blog/${post.id}`
    : `/posts/${post.id}`;

  const handleToggleComments = () => {
    setShowComments(prev => !prev);
  };

  // Reactions toggle (supports registered and guest users without registration)
  const handleReaction = async (reactionType: string) => {
    if (isReacting) return;
    setIsReacting(true);

    const guestUser = getOrCreateGuestUser();
    const effectiveUserId = currentUser?.id ? String(currentUser.id) : guestUser.id;

    // Optimistic update
    const previousReaction = myReaction;
    const isRemoving = previousReaction === reactionType;
    const newReaction = isRemoving ? undefined : reactionType;
    
    setReactions(prev => {
      const copy = { ...prev };
      if (previousReaction && copy[previousReaction]) {
        copy[previousReaction] = Math.max(0, copy[previousReaction] - 1);
      }
      if (!isRemoving) {
        copy[reactionType] = (copy[reactionType] || 0) + 1;
      }
      return copy;
    });
    setMyReaction(newReaction);

    try {
      const res = await fetch(`/api/blog/posts/${postSlugOrId}/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reactionType,
          userId: effectiveUserId
        })
      });
      const data = await res.json();
      if (data.success) {
        setReactions(data.counts || {});
        setMyReaction(data.myReaction || undefined);
        if (onPostUpdated) {
          onPostUpdated({
            ...post,
            reactions: data.counts,
            myReaction: data.myReaction,
            likes: data.totalLikes
          });
        }
      }
    } catch (e) {
      console.error('Ошибка реакции:', e);
      // Revert optimistic update
      setMyReaction(previousReaction);
    } finally {
      setIsReacting(false);
    }
  };

  // Copy post link
  const handleCopyLink = () => {
    const fullUrl = `${window.location.origin}/posts/${postSlugOrId}`;
    navigator.clipboard.writeText(fullUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  // Extract attachment details
  const effectiveAttachmentType = post.attachmentType || (post.format === 'video' ? 'video' : (post.format === 'gallery' ? 'album' : (post.image ? 'photo' : 'none')));
  const effectiveAttachmentUrl = post.attachmentUrl || post.image;
  const effectiveAttachmentUrls = post.attachmentUrls || (post.album ? post.album.map(a => a.url) : (effectiveAttachmentUrl ? [effectiveAttachmentUrl] : []));

  // Total reactions count
  const totalReactionsCount = Object.values(reactions).reduce<number>((a, b) => a + Number(b || 0), 0);

  // Determine if current user is the author or admin
  const isAuthor = Boolean(
    currentUser && (
      (post.userId && (String(post.userId) === String(currentUser.id) || String(post.userId) === String(currentUser.telegramId))) ||
      (currentUser.role === 'admin') ||
      (post.author?.name && (
        post.author.name === currentUser.name || 
        post.author.name === currentUser.firstName || 
        (currentUser.telegramUsername && post.author.name === currentUser.telegramUsername) ||
        (currentUser.username && post.author.name === currentUser.username)
      )) ||
      (post.author?.id && (String(post.author.id) === String(currentUser.id) || String(post.author.id) === String(currentUser.telegramId))) ||
      (post.author?.telegramId && (String(post.author.telegramId) === String(currentUser.telegramId) || String(post.author.telegramId) === String(currentUser.id)))
    )
  );

  // Author identifier for profile navigation
  const authorIdentifier = post.author?.telegramId || post.author?.id || post.userId || (post.author?.name ? encodeURIComponent(post.author.name) : '');
  const handleAuthorClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentUser?.id) {
      if (onRequireAuth) {
        onRequireAuth();
      }
      return;
    }
    if (authorIdentifier) {
      const p = `/social/${authorIdentifier}`;
      if (onNavigate) {
        onNavigate(p);
      } else {
        window.history.pushState(null, '', p);
        window.dispatchEvent(new Event('popstate'));
      }
    }
  };

  // Delete post handler
  const handleDeletePost = async () => {
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/blog/posts/${post.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setIsDeleteModalOpen(false);
        if (onPostDeleted) {
          onPostDeleted(post.id);
        }
      } else {
        setModerationAlert({
          isOpen: true,
          title: 'Ошибка удаления публикации',
          message: data.error || 'Не удалось удалить публикацию',
          type: 'general'
        });
      }
    } catch (e) {
      console.error('Ошибка удаления публикации:', e);
      setModerationAlert({
        isOpen: true,
        title: 'Сетевая ошибка',
        message: 'Произошла сетевая ошибка при удалении публикации',
        type: 'general'
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <article 
      ref={postRef as any}
      id={`post-${post.id}`}
      className={`w-full h-full flex flex-col rounded-2xl md:rounded-3xl bg-gradient-to-r from-sky-50/75 via-pink-50/75 via-orange-50/75 via-pink-50/75 to-sky-50/75 border ${Boolean((post as any).isPinned || (post as any).is_pinned || isPromoted) ? 'border-2 border-pink-400 shadow-md' : 'border-pink-300 shadow-sm'} transition-all duration-200 overflow-hidden`}
    >
      {/* Header bar: Author, date, channel/tag & share */}
      <div className="p-4 md:p-5 flex flex-wrap items-center justify-between gap-3 border-b border-pink-200/70">
        <div className="flex items-center space-x-3 min-w-0">
          <div 
            onClick={handleAuthorClick}
            className="flex items-center space-x-3 min-w-0 cursor-pointer group"
            title="Открыть профиль соавтора"
          >
            <div className="relative shrink-0">
              <img 
                src={toBrowserMediaProxyUrl(normalizeProTalkMediaUrl(post.author?.avatar) || BRAND_ASSETS.logo, { fallbackUrl: BRAND_ASSETS.logo })} 
                alt={cleanAuthorName(post.author?.name)}
                onError={(e) => {
                  const target = e.target as HTMLImageElement;
                  if (post.author?.avatar) {
                    markProTalkMediaUrlFailed(post.author.avatar);
                  }
                  const proxiedFallback = toBrowserMediaProxyUrl(BRAND_ASSETS.logo);
                  if (target.dataset.fallbackApplied !== '1' && proxiedFallback) {
                    target.dataset.fallbackApplied = '1';
                    target.src = proxiedFallback;
                  }
                }}
                className="w-10 h-10 rounded-full object-cover border-2 border-pink-300 p-0.5 bg-white group-hover:scale-105 transition-transform"
              />
              {showAuthorRainbowHeart && (
                <img
                  src={toBrowserMediaProxyUrl(BRAND_ASSETS.heartAvatar)}
                  alt="Значок радужного сердца"
                  title="Значок радужного сердца (тариф Разгон+)"
                  className="w-4 h-4 object-contain absolute -top-1 -right-1 drop-shadow-xs pointer-events-none"
                />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center flex-wrap gap-2">
                <span className="text-[14px] font-bold text-slate-800 truncate group-hover:text-pink-600 transition-colors">
                  {cleanAuthorName(post.author?.name)}
                </span>
                {post.author?.role && (
                  <span className="hidden sm:inline text-[14px] font-semibold text-pink-700">
                    · {post.author.role}
                  </span>
                )}
                {Boolean((post as any).isPinned || (post as any).is_pinned) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold">
                    <span>Закреплено</span>
                  </span>
                )}
                {isPromoted && !Boolean((post as any).isPinned || (post as any).is_pinned) && (
                  <span className="inline-flex items-center gap-1 text-[14px] font-bold bg-gradient-to-r from-sky-600 via-pink-600 to-orange-600 bg-clip-text text-transparent">
                    <TrendingUp className="w-4 h-4 text-pink-600 shrink-0" />
                    <span>В топе ленты</span>
                  </span>
                )}
              </div>
              <div className="flex items-center space-x-2 text-[14px] text-slate-500">
                <span>{post.dateStr || post.date || 'Сегодня'}</span>
                {post.tag && (
                  <>
                    <span>·</span>
                    <span className="text-pink-600 font-medium truncate max-w-[150px]">{post.tag}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Subscribe Button */}
          {!isAuthor && post.userId && currentUser && String(currentUser.id) !== String(post.userId) && (
            <button
              type="button"
              id={`sub-post-${post.id}`}
              onClick={handleToggleSubscribe}
              disabled={isSubscribing}
              className={`ml-2 px-3 py-1.5 rounded-xl text-[14px] font-semibold transition-all flex items-center space-x-1 cursor-pointer ${
                isSubscribed
                  ? 'bg-pink-100 text-pink-700 border border-pink-300 hover:bg-pink-200'
                  : 'bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 text-white shadow-2xs hover:opacity-90'
              }`}
            >
              <span>{isSubscribed ? 'Вы подписаны' : 'Подписаться'}</span>
            </button>
          )}
        </div>

        {/* Action icons: Link, Copy, Author controls (Promote/Edit/Delete), Views */}
        <div className="flex items-center flex-wrap gap-2 shrink-0">
          {/* Author controls: Promote, Edit & Delete */}
          {isAuthor && (
            <div className="flex items-center flex-wrap gap-1.5">
              <button
                type="button"
                id={`promote-post-${post.id}`}
                onClick={handleTogglePromote}
                disabled={isPromoting}
                title="Продвижение публикации в топ Ленты соцсети ИИрки (тариф Отрыв+)"
                className={`px-3 py-2 rounded-xl text-[14px] font-bold transition-all cursor-pointer flex items-center gap-1.5 border ${
                  isPromoted
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400 shadow-xs'
                    : 'bg-white/85 hover:bg-white text-slate-800 border-pink-300'
                }`}
              >
                {!hasOtryvAccess ? (
                  <Lock className="w-4 h-4 text-pink-600 shrink-0" />
                ) : (
                  <TrendingUp className={`w-4 h-4 shrink-0 ${isPromoted ? 'text-white' : 'text-pink-600'}`} />
                )}
                <span>{isPromoted ? 'В топе' : 'В топ ленты'}</span>
              </button>

              <button
                type="button"
                id={`edit-post-${post.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  const resolvedEditId =
                    post.sourcePostId ||
                    (post.id.startsWith('blog_') ? `req_${post.id.slice(5)}` : post.id);
                  const targetUrl = resolvedEditId.startsWith('req_')
                    ? `/posts/${resolvedEditId}`
                    : `/posts/${resolvedEditId}/edit`;
                  if (onNavigate) {
                    onNavigate(targetUrl);
                  } else {
                    window.history.pushState(null, '', targetUrl);
                    window.dispatchEvent(new Event('popstate'));
                  }
                }}
                title="Редактировать публикацию в редакторе"
                className="p-2 rounded-xl bg-white/80 hover:bg-white text-slate-700 hover:text-pink-600 border border-pink-200 transition-all cursor-pointer flex items-center space-x-1"
              >
                <Edit3 className="w-4 h-4 text-pink-500" />
                <span className="text-[14px] font-medium hidden md:inline">Редактировать</span>
              </button>

              <button
                type="button"
                id={`delete-post-${post.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsDeleteModalOpen(true);
                }}
                title="Удалить публикацию"
                className="p-2 rounded-xl bg-white/80 hover:bg-white text-slate-700 hover:text-rose-600 border border-pink-200 transition-all cursor-pointer flex items-center space-x-1"
              >
                <Trash2 className="w-4 h-4 text-rose-500" />
                <span className="text-[14px] font-medium hidden md:inline">Удалить</span>
              </button>
            </div>
          )}

          <button
            type="button"
            id={`copy-link-${post.id}`}
            onClick={handleCopyLink}
            title="Скопировать ссылку на публикацию"
            className="p-2 rounded-xl bg-white/70 hover:bg-white text-slate-600 border border-pink-200 transition-all cursor-pointer flex items-center space-x-1"
          >
            {copiedLink ? (
              <Check className="w-4 h-4 text-pink-600" />
            ) : (
              <Copy className="w-4 h-4 text-slate-600" />
            )}
            <span className="text-[14px] font-medium hidden sm:inline">
              {copiedLink ? 'Скопировано' : 'Ссылка'}
            </span>
          </button>
        </div>
      </div>

      {promoteFeedback && (
        <div className="mx-4 md:mx-6 mt-3 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 border border-pink-300 text-[14px] font-bold text-slate-800">
          {promoteFeedback}
        </div>
      )}

      {/* Main post body */}
      <div className="p-4 md:p-6 flex-1 flex flex-col gap-4 min-w-0">
        {/* Post Title */}
        {post.title && (
          <h2 
            onClick={() => !isSingleView && onNavigate && onNavigate(postUrl)}
            className={`text-lg md:text-xl font-bold text-slate-900 leading-snug tracking-tight break-words ${!isSingleView ? 'cursor-pointer hover:text-pink-600 transition-colors' : ''}`}
          >
            {post.title}
          </h2>
        )}

        {!isSingleView ? (
          <FeedPostMediaAndExcerpt
            post={post}
            postUrl={postUrl}
            effectiveAttachmentType={effectiveAttachmentType}
            effectiveAttachmentUrl={effectiveAttachmentUrl}
            effectiveAttachmentUrls={effectiveAttachmentUrls}
            currentUserId={currentUser?.id ? String(currentUser.id) : currentUser?.telegramId ? String(currentUser.telegramId) : undefined}
            onNavigate={onNavigate}
          />
        ) : (() => {
          const rawSingleContent = stripDuplicateTitleFromPostContent(
            post.content || (post as any).post_text || (post as any).postText || post.desc || '',
            post.title
          );
          const normCoverUrl = effectiveAttachmentUrl
            ? (normalizeProTalkMediaUrl(effectiveAttachmentUrl) || effectiveAttachmentUrl).trim()
            : '';
          const coverToken = normCoverUrl.match(/\/tgf\/([A-Za-z0-9_\-=.]+)/)?.[1] || '';
          const isUrlEmbeddedInSingleBody = (rawUrl?: string) => {
            if (!rawUrl) return false;
            const nu = (normalizeProTalkMediaUrl(rawUrl) || rawUrl).trim();
            if (!nu) return false;
            const tk = nu.match(/\/tgf\/([A-Za-z0-9_\-=.]+)/)?.[1] || '';
            return rawSingleContent.includes(nu) || (Boolean(tk) && rawSingleContent.includes(tk));
          };
          const isPhotoOrAlbumDuplicatedInBody =
            (effectiveAttachmentType === 'photo' &&
              Boolean(normCoverUrl) &&
              (rawSingleContent.includes(normCoverUrl) ||
                (Boolean(coverToken) && rawSingleContent.includes(coverToken)))) ||
            (effectiveAttachmentType === 'album' &&
              effectiveAttachmentUrls.length > 0 &&
              effectiveAttachmentUrls.every((u) => isUrlEmbeddedInSingleBody(u)));
          const openLightbox = (url: string, alt?: string) => setLightboxImage({ url, alt });

          return (
            <>
              {/* Media Attachments Section (skipped if cover media is already embedded in Rich body) */}
              {!isPhotoOrAlbumDuplicatedInBody && (
                <SinglePostAttachmentViewer
                  effectiveAttachmentType={effectiveAttachmentType}
                  effectiveAttachmentUrl={effectiveAttachmentUrl}
                  effectiveAttachmentUrls={effectiveAttachmentUrls}
                  title={post.title}
                  imageError={imageError}
                  onImageError={() => setImageError(true)}
                  onImageClick={openLightbox}
                />
              )}

              {/* Text Content Rendering (Supports V2, Rich Markdown, Spoilers, Quotes, Links, Slideshows, Collages, Tables) */}
              <div className="text-[14px] md:text-[15px] leading-relaxed font-sans text-slate-800 min-w-0">
                <MarkdownRenderer
                  content={rawSingleContent}
                  format={(post.messageFormat === 'v2' || post.messageFormat === 'rich') ? post.messageFormat : 'auto'}
                  isCompact={false}
                  attachmentType="none"
                  signature={post.signature}
                  enableImageZoom={true}
                  onImageClick={openLightbox}
                />
              </div>

            {/* Inline Keyboard Buttons if present */}
            {Array.isArray(post.inlineButtons) && post.inlineButtons.length > 0 && (
              <div className="pt-2.5 space-y-2 border-t border-pink-200/60">
                {post.inlineButtons.map((rawRow, rIdx) => {
                  const row = Array.isArray(rawRow)
                    ? rawRow.filter(Boolean)
                    : rawRow && typeof rawRow === 'object'
                    ? [rawRow]
                    : [];
                  if (row.length === 0) return null;
                  return (
                    <div 
                      key={rIdx} 
                      className="grid gap-2" 
                      style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}
                    >
                      {row.map((btn, bIdx) => {
                      const colorClass = getInlineButtonStyleClasses((btn as any).style, (btn as any).color);
                      const hasUrl = Boolean(btn.url);
                      return (
                        <a
                          key={btn.url ? `${btn.url}_${bIdx}` : bIdx}
                          href={btn.url || '#'}
                          target={hasUrl ? '_blank' : '_self'}
                          rel={hasUrl ? 'noreferrer' : undefined}
                          onClick={(e) => {
                            if (!hasUrl) {
                              e.preventDefault();
                            }
                          }}
                          className={`min-h-[38px] p-2.5 rounded-xl text-[14px] font-bold text-center transition-all flex items-center justify-center space-x-1.5 cursor-pointer no-underline ${colorClass}`}
                          title={btn.url || (btn as any).callbackData || btn.text}
                        >
                          <span className="truncate">{btn.text}</span>
                          {hasUrl && <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" />}
                        </a>
                      );
                    })}
                    </div>
                  );
                })}
              </div>
            )}
            </>
          );
        })()}

        {/* Footer info: views counter, comments counter, shares, Telegram double check */}
        <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[14px] text-slate-600 border-t border-pink-200/60">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center space-x-1.5">
              <Eye className="w-4 h-4 text-pink-500 shrink-0" />
              <span>{viewsCount} просмотров</span>
            </div>
            {!isSingleView && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const targetPath = `/posts/${postSlugOrId}#comment-${post.topComment?.id || ''}`;
                  if (onNavigate) onNavigate(post.topComment?.id ? targetPath : `/posts/${postSlugOrId}`);
                  else {
                    window.history.pushState(null, '', post.topComment?.id ? targetPath : `/posts/${postSlugOrId}`);
                    window.dispatchEvent(new Event('popstate'));
                  }
                }}
                className="flex items-center space-x-1.5 text-slate-700 hover:text-pink-600 font-semibold cursor-pointer transition-colors"
                title="Открыть комментарии к публикации"
              >
                <MessageCircle className="w-4 h-4 text-pink-500 shrink-0" />
                <span>{post.commentsCount || loadedCommentsCount || 0} комм.</span>
              </button>
            )}
          </div>

          <div className="flex items-center space-x-3">
            {sharesCount > 0 && (
              <div className="flex items-center space-x-1 text-slate-600">
                <Share2 className="w-4 h-4 text-pink-500 shrink-0" />
                <span>{sharesCount} репостов</span>
              </div>
            )}
            <div className="flex items-center space-x-1">
              <span>{post.dateStr || 'Сегодня'}</span>
              <span className="text-pink-600 font-bold text-[14px]">✓✓</span>
            </div>
          </div>
        </div>

        {/* Most popular comment preview in list view */}
        {!isSingleView && post.topComment && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              const targetPath = `/posts/${postSlugOrId}#comment-${post.topComment!.id}`;
              if (onNavigate) onNavigate(targetPath);
              else {
                window.history.pushState(null, '', targetPath);
                window.dispatchEvent(new Event('popstate'));
              }
            }}
            className="mt-2 p-3 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 to-sky-50/85 border border-pink-200/90 hover:border-pink-400 cursor-pointer transition-all space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                {post.topComment.authorAvatar ? (
                  <img
                    src={toBrowserMediaProxyUrl(post.topComment.authorAvatar) || post.topComment.authorAvatar}
                    alt={post.topComment.authorName}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover border border-pink-300 shrink-0"
                  />
                ) : (
                  <img
                    src={toBrowserMediaProxyUrl(BRAND_ASSETS.defaultMascotAvatar) || BRAND_ASSETS.defaultMascotAvatar}
                    alt={post.topComment.authorName || 'Пользователь'}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover border border-pink-300 shrink-0"
                  />
                )}
                <span className="text-[14px] font-bold text-slate-900 truncate">
                  {post.topComment.authorName}
                </span>
                <span className="text-[14px] text-pink-700 font-semibold shrink-0">
                  Популярный комментарий
                </span>
              </div>
              <span className="flex items-center gap-1 text-[14px] font-bold text-pink-600 shrink-0">
                <Heart className="w-4 h-4 fill-pink-500 text-pink-600" />
                <span>{Number(post.topComment.likesCount || 0)}</span>
              </span>
            </div>
            <p className="text-[14px] text-slate-800 line-clamp-2 leading-snug">
              {post.topComment.text}
            </p>
          </div>
        )}
      </div>

      {/* Interactive Reactions & Social Actions Bar (Single post view) */}
      {isSingleView && (
        <div className="px-4 py-3 bg-white/40 border-t border-pink-200/70 flex flex-wrap items-center justify-between gap-2">
          {/* Reactions Picker */}
          <div className="flex items-center flex-wrap gap-1.5">
            {REACTION_CONFIG.map(({ key, emoji, label }) => {
              const count = reactions[key] || 0;
              const isSelected = myReaction === key;
              return (
                <button
                  key={key}
                  type="button"
                  id={`reaction-${key}-${post.id}`}
                  onClick={() => handleReaction(key)}
                  className={`px-3 py-1.5 rounded-xl text-[14px] font-medium flex items-center space-x-1.5 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 text-white shadow-xs scale-105'
                      : 'bg-white/70 hover:bg-white text-slate-700 border border-pink-200/80 hover:border-pink-300'
                  }`}
                  title={label}
                >
                  <span className="text-[16px]">{emoji}</span>
                  {count > 0 && <span className="font-bold">{count}</span>}
                </button>
              );
            })}
          </div>

          {/* Comments toggle, Take Style & Repost button */}
          <div className="flex flex-wrap items-center gap-2">
            <TakeStyleButton
              post={post}
              currentUserId={currentUser?.id ? String(currentUser.id) : currentUser?.telegramId ? String(currentUser.telegramId) : undefined}
              onNavigate={onNavigate}
              className="py-1.5 px-3 rounded-xl"
            />
            <CopyScenarioButton
              post={post}
              currentUserId={currentUser?.id ? String(currentUser.id) : currentUser?.telegramId ? String(currentUser.telegramId) : undefined}
              onNavigate={onNavigate}
              compact
            />
            <button
              type="button"
              id={`repost-btn-${post.id}`}
              onClick={() => {
                setIsRepostModalOpen(true);
              }}
              className="px-3 py-1.5 rounded-xl text-[14px] font-medium flex items-center space-x-1.5 bg-white/70 hover:bg-white text-slate-700 border border-pink-200 transition-all cursor-pointer"
              title="Сделать репост публикации"
            >
              <Share2 className="w-4 h-4 text-pink-600" />
              <span>Репост</span>
              {sharesCount > 0 && (
                <span className="px-1.5 py-0.5 text-[14px] rounded-full bg-pink-200 text-pink-800 font-bold">
                  {sharesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              id={`toggle-comments-${post.id}`}
              onClick={handleToggleComments}
              className={`px-3 py-1.5 rounded-xl text-[14px] font-medium flex items-center space-x-1.5 border transition-all cursor-pointer ${
                showComments 
                  ? 'bg-pink-100/70 border-pink-300 text-pink-700 font-bold' 
                  : 'bg-white/70 hover:bg-white text-slate-700 border-pink-200'
              }`}
            >
              <MessageCircle className="w-4 h-4 text-pink-600" />
              <span>Комментарии</span>
              {(post.commentsCount || loadedCommentsCount) > 0 && (
                <span className="px-1.5 py-0.5 text-[14px] rounded-full bg-pink-200 text-pink-800 font-bold">
                  {post.commentsCount || loadedCommentsCount}
                </span>
              )}
              {showComments ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>
      )}

      {/* Expandable Comments Section (Single post view) */}
      <PostCardCommentsSection
        post={post}
        postSlugOrId={postSlugOrId}
        isSingleView={isSingleView}
        showComments={showComments}
        onShowCommentsChange={setShowComments}
        onCommentsLoaded={setLoadedCommentsCount}
        currentUser={currentUser}
        onNavigate={onNavigate}
        onRequireAuth={onRequireAuth}
        onPostUpdated={onPostUpdated}
        onModerationAlert={setModerationAlert}
      />

      {/* Edit Post Modal */}
      {isEditModalOpen && (
        <EditPostModal
          post={post}
          isOpen={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
          onSave={(updated) => {
            if (onPostUpdated) {
              onPostUpdated(updated);
            }
          }}
        />
      )}

      {/* Repost Modal */}
      {isRepostModalOpen && (
        <RepostModal
          isOpen={isRepostModalOpen}
          onClose={() => setIsRepostModalOpen(false)}
          currentUser={currentUser}
          post={{
            id: post.id,
            slug: post.slug,
            title: post.title || '',
            content: post.content || post.desc || '',
            image: post.attachmentUrl || post.image,
            author: post.author
          } as any}
          onRepostSuccess={() => {
            setSharesCount(prev => prev + 1);
            if (onPostUpdated) {
              onPostUpdated({
                ...post,
                sharesCount: (sharesCount || 0) + 1,
                shares: (sharesCount || 0) + 1
              });
            }
          }}
        />
      )}

      {/* Delete Confirmation Modal (light gradient, transparent, minimum 14px text) */}
      {isDeleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gradient-to-br from-sky-100/60 via-pink-100/60 to-orange-100/60 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-gradient-to-r from-sky-100/95 via-pink-100/95 via-orange-100/95 via-pink-100/95 to-sky-100/95 border border-pink-300 shadow-xl p-6 space-y-4">
            <div className="flex items-start space-x-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-[16px] font-bold text-slate-900">Удалить публикацию?</h3>
                <p className="text-[14px] text-slate-700 leading-relaxed">
                  Публикация «{post.title || 'Без названия'}» будет полностью удалена из базы данных. Это действие необратимо.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end space-x-3 pt-3 border-t border-pink-200/70">
              <button
                type="button"
                onClick={() => setIsDeleteModalOpen(false)}
                disabled={isDeleting}
                className="px-4 py-2.5 rounded-xl bg-white/80 hover:bg-white text-slate-700 font-medium text-[14px] border border-pink-200 cursor-pointer transition-all"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDeletePost}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 via-pink-600 to-orange-500 hover:opacity-95 text-white font-bold text-[14px] shadow-xs cursor-pointer flex items-center space-x-1.5 transition-all disabled:opacity-50"
              >
                {isDeleting ? (
                  <span>Удаление...</span>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>Да, удалить</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Moderation Alert Modal */}
      <ModerationAlertModal
        isOpen={moderationAlert.isOpen}
        onClose={() => setModerationAlert(prev => ({ ...prev, isOpen: false }))}
        title={moderationAlert.title}
        message={moderationAlert.message}
        type={moderationAlert.type}
      />

      <TariffGateModal
        isOpen={isPromoteGateOpen}
        onClose={() => setIsPromoteGateOpen(false)}
        requiredTariff="Отрыв"
        featureTitle="Продвижение постов в соцсети ИИрки"
        description="Приоритетное размещение и вывод ваших публикаций в топ Ленты социальной сети платформы доступны с тарифа Отрыв."
      />

      <ImageLightboxModal
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
      />
    </article>
  );
};
