import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CornerDownRight, MessageCircle, Send } from 'lucide-react';
import type { BlogPostComment, BlogPostData } from '../PostCardRenderer';
import AudioField from '../AudioField';
import GradientAudioPlayer from '../GradientAudioPlayer';
import { getOrCreateGuestUser, updateGuestUserName } from '../../utils/guestUser';
import { toBrowserMediaProxyUrl } from '../../constants/proTalkStorage';

interface PostCardCommentsSectionProps {
  post: BlogPostData;
  postSlugOrId: string;
  isSingleView: boolean;
  showComments: boolean;
  onShowCommentsChange: (show: boolean) => void;
  onCommentsLoaded?: (count: number) => void;
  currentUser?: any;
  onNavigate?: (path: string) => void;
  onRequireAuth?: (reason?: string) => void;
  onPostUpdated?: (updated: BlogPostData) => void;
  onModerationAlert: (alert: {
    isOpen: boolean;
    title: string;
    message: string;
    type: 'comment' | 'review' | 'general';
  }) => void;
}

export const PostCardCommentsSection: React.FC<PostCardCommentsSectionProps> = ({
  post,
  postSlugOrId,
  isSingleView,
  showComments,
  onShowCommentsChange,
  onCommentsLoaded,
  currentUser,
  onNavigate,
  onRequireAuth,
  onPostUpdated,
  onModerationAlert
}) => {
  const [comments, setComments] = useState<BlogPostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState<boolean>(false);
  const [newCommentText, setNewCommentText] = useState<string>('');
  const [guestName, setGuestName] = useState<string>(() => {
    try {
      const g = getOrCreateGuestUser();
      return g.name || '';
    } catch {
      return '';
    }
  });
  const [commentAudioUrl, setCommentAudioUrl] = useState<string>('');
  const [replyingToCommentId, setReplyingToCommentId] = useState<string | null>(null);
  const [isSubmittingComment, setIsSubmittingComment] = useState<boolean>(false);

  const loadComments = async () => {
    setLoadingComments(true);
    try {
      const res = await fetch(`/api/blog/posts/${postSlugOrId}/comments`);
      const data = await res.json();
      if (data.success && Array.isArray(data.comments)) {
        setComments(data.comments);
        onCommentsLoaded?.(data.comments.length);
      }
    } catch (e) {
      console.error('Ошибка загрузки комментариев:', e);
    } finally {
      setLoadingComments(false);
    }
  };

  useEffect(() => {
    if (isSingleView || (showComments && comments.length === 0)) {
      loadComments();
    }
  }, [isSingleView, showComments, postSlugOrId]);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      const hash = window.location.hash;
      if (hash.startsWith('#comment-')) {
        onShowCommentsChange(true);
        if (comments.length === 0) {
          loadComments();
        }
        const timer = setTimeout(() => {
          const targetId = hash.replace('#', '');
          const el = document.getElementById(targetId);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.classList.add('ring-2', 'ring-pink-400');
            setTimeout(() => {
              el.classList.remove('ring-2', 'ring-pink-400');
            }, 3000);
          }
        }, 500);
        return () => clearTimeout(timer);
      }
    }
  }, [comments.length]);

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const guestUser = getOrCreateGuestUser();
    const effectiveAuthorName =
      currentUser?.name ||
      currentUser?.telegramUsername ||
      guestName.trim() ||
      guestUser.name;
    if (!effectiveAuthorName) {
      onModerationAlert({
        isOpen: true,
        title: 'Укажите ваше имя',
        message: 'Пожалуйста, укажите ваше имя, чтобы опубликовать комментарий.',
        type: 'comment'
      });
      return;
    }

    if (!newCommentText.trim() && !commentAudioUrl) return;

    setIsSubmittingComment(true);
    const authorAvatar = currentUser?.avatarUrl || undefined;
    const authorUserId = currentUser?.id ? String(currentUser.id) : guestUser.id;
    const authorUsername = currentUser?.telegramUsername || undefined;

    try {
      const res = await fetch(`/api/blog/posts/${postSlugOrId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: newCommentText.trim() || 'Голосовой комментарий',
          authorName: effectiveAuthorName,
          authorAvatar,
          authorUserId,
          authorUsername,
          parentCommentId: replyingToCommentId,
          audioUrl: commentAudioUrl || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) {
        onModerationAlert({
          isOpen: true,
          title: 'Комментарий отклонён модерацией нейросети',
          message:
            data.error ||
            data.reason ||
            'Нейросеть отклонила публикацию комментария: обнаружены недопустимые выражения или нарушения правил сообщества.',
          type: 'comment'
        });
        return;
      }
      if (data.success && data.comment) {
        const nextList = [...comments, data.comment];
        setComments(nextList);
        onCommentsLoaded?.(nextList.length);
        setNewCommentText('');
        setCommentAudioUrl('');
        setReplyingToCommentId(null);
        try {
          if (!currentUser?.id && effectiveAuthorName) {
            updateGuestUserName(effectiveAuthorName);
          }
        } catch {}
        onPostUpdated?.({
          ...post,
          commentsCount: (post.commentsCount || 0) + 1
        });
      }
    } catch (err: any) {
      console.error('Ошибка добавления комментария:', err);
      onModerationAlert({
        isOpen: true,
        title: 'Ошибка отправки комментария',
        message:
          err?.message || 'Сетевая ошибка при отправке комментария. Попробуйте ещё раз.',
        type: 'comment'
      });
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const rootComments = comments.filter((c) => !c.parentCommentId);
  const getReplies = (parentId: string) =>
    comments.filter((c) => c.parentCommentId === parentId);

  const handleCommentAuthor = (c: BlogPostComment) => {
    if (!currentUser?.id) {
      onRequireAuth?.();
      return;
    }
    const targetProfile = c.authorUserId || c.authorUsername;
    if (targetProfile) {
      const p = `/social/${targetProfile}`;
      if (onNavigate) onNavigate(p);
      else {
        window.history.pushState(null, '', p);
        window.dispatchEvent(new Event('popstate'));
      }
    }
  };

  return (
    <AnimatePresence>
      {isSingleView && showComments && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className="p-4 md:p-6 bg-white/60 border-t border-pink-200/80 space-y-4"
        >
          <h3 className="text-[15px] font-bold text-slate-900 flex items-center space-x-2">
            <MessageCircle className="w-4 h-4 text-pink-600" />
            <span>Комментарии к публикации ({comments.length})</span>
          </h3>

          <form
            onSubmit={handleSubmitComment}
            className="space-y-3 p-3.5 rounded-2xl bg-gradient-to-r from-sky-50/70 via-pink-50/70 via-orange-50/70 via-pink-50/70 to-sky-50/70 border border-pink-300 shadow-2xs"
          >
            {!currentUser?.id && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 pb-1 border-b border-pink-200/80">
                <label
                  htmlFor={`guest-name-${post.id}`}
                  className="text-[14px] font-bold text-slate-800 shrink-0"
                >
                  Ваше имя: <span className="text-pink-600">*</span>
                </label>
                <input
                  id={`guest-name-${post.id}`}
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Представьтесь (например, Анна)"
                  required
                  className="w-full sm:max-w-xs text-[14px] px-3.5 py-1.5 rounded-xl bg-white/95 border border-pink-300 focus:border-pink-500 focus:outline-none focus:ring-2 focus:ring-pink-300/40 text-slate-900 font-medium"
                />
              </div>
            )}

            {replyingToCommentId && (
              <div className="flex items-center justify-between text-[14px] text-pink-700 bg-white/90 p-2.5 rounded-xl border border-pink-300">
                <div className="flex items-center space-x-1.5">
                  <CornerDownRight className="w-4 h-4 text-pink-500" />
                  <span className="font-semibold">Ответ на комментарий</span>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyingToCommentId(null)}
                  className="text-slate-600 hover:text-pink-700 font-bold cursor-pointer transition-colors"
                >
                  Отмена
                </button>
              </div>
            )}

            <div className="space-y-2">
              <AudioField
                id={`comment-textarea-${post.id}`}
                value={newCommentText}
                onChange={setNewCommentText}
                audioUrl={commentAudioUrl}
                onAudioChange={setCommentAudioUrl}
                placeholder={
                  replyingToCommentId
                    ? 'Напишите ответ или надиктуйте голосом...'
                    : 'Написать комментарий или надиктовать голосом...'
                }
                rows={2}
                voiceFriendName="Модератор комментариев"
                titleVoice="Голосовой ввод комментария (распознавание речи)"
              />
              <div className="flex items-center justify-between pt-1">
                <span className="text-[14px] text-slate-500 font-medium hidden sm:inline">
                  Проверка ИИ-модерацией
                </span>
                <button
                  type="submit"
                  id={`submit-comment-${post.id}`}
                  disabled={
                    isSubmittingComment || (!newCommentText.trim() && !commentAudioUrl)
                  }
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 text-white font-bold text-[14px] shadow-xs hover:opacity-90 disabled:opacity-50 transition-all flex items-center space-x-1.5 shrink-0 cursor-pointer border border-white/40"
                >
                  <Send className="w-4 h-4" />
                  <span>{isSubmittingComment ? 'Проверка...' : 'Отправить'}</span>
                </button>
              </div>
            </div>
          </form>

          {loadingComments ? (
            <div className="py-6 text-center text-[14px] text-slate-500">
              Загрузка комментариев...
            </div>
          ) : comments.length === 0 ? (
            <div className="py-4 text-center text-[14px] text-slate-500 italic">
              Пока нет комментариев. Будьте первыми!
            </div>
          ) : (
            <div className="space-y-3">
              {rootComments.map((comment) => {
                const replies = getReplies(comment.id);
                return (
                  <div key={comment.id} className="space-y-2">
                    <div
                      id={`comment-${comment.id}`}
                      className="p-3 rounded-2xl bg-white/90 border border-pink-100 space-y-1.5 shadow-2xs transition-all"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2">
                          {comment.authorAvatar ? (
                            <img
                              src={toBrowserMediaProxyUrl(comment.authorAvatar) || comment.authorAvatar}
                              alt={comment.authorName}
                              className="w-7 h-7 rounded-full object-cover border border-pink-300 cursor-pointer"
                              onClick={() => handleCommentAuthor(comment)}
                            />
                          ) : (
                            <div
                              onClick={() => handleCommentAuthor(comment)}
                              className="w-7 h-7 rounded-full bg-gradient-to-r from-sky-300 via-pink-300 to-orange-300 flex items-center justify-center text-white text-[14px] font-bold cursor-pointer"
                            >
                              {comment.authorName
                                ? comment.authorName.charAt(0).toUpperCase()
                                : 'П'}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCommentAuthor(comment)}
                            className="text-[14px] font-bold text-slate-800 hover:text-pink-600 transition-colors text-left cursor-pointer"
                          >
                            {comment.authorName}
                          </button>
                          {comment.authorUsername && (
                            <button
                              type="button"
                              onClick={() => handleCommentAuthor(comment)}
                              className="text-[14px] text-pink-600 font-medium hover:underline cursor-pointer"
                            >
                              @{comment.authorUsername}
                            </button>
                          )}
                        </div>
                        <span className="text-[14px] text-slate-500">
                          {new Date(comment.createdAt).toLocaleDateString('ru-RU', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </span>
                      </div>
                      <p className="text-[14px] text-slate-800 pl-9 whitespace-pre-wrap">
                        {comment.text}
                      </p>

                      {(comment.audioUrl || comment.audio_url) && (
                        <div className="pl-9 pt-1.5 max-w-md">
                          <GradientAudioPlayer
                            src={comment.audioUrl || comment.audio_url || ''}
                            title="Голосовой комментарий"
                            compact
                          />
                        </div>
                      )}

                      <div className="pl-9 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setReplyingToCommentId(comment.id);
                            const ta = document.getElementById(
                              `comment-textarea-${post.id}`
                            );
                            ta?.focus();
                          }}
                          className="text-[14px] font-medium text-pink-600 hover:text-pink-700 flex items-center space-x-1 cursor-pointer"
                        >
                          <CornerDownRight className="w-3.5 h-3.5" />
                          <span>Ответить</span>
                        </button>
                      </div>
                    </div>

                    {replies.length > 0 && (
                      <div className="pl-6 md:pl-9 space-y-2 border-l-2 border-pink-200">
                        {replies.map((reply) => (
                          <div
                            id={`comment-${reply.id}`}
                            key={reply.id}
                            className="p-2.5 rounded-xl bg-white/70 border border-pink-100 space-y-1 transition-all"
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center space-x-2">
                                {reply.authorAvatar ? (
                                  <img
                                    src={toBrowserMediaProxyUrl(reply.authorAvatar) || reply.authorAvatar}
                                    alt={reply.authorName}
                                    className="w-6 h-6 rounded-full object-cover border border-pink-300 cursor-pointer"
                                    onClick={() => handleCommentAuthor(reply)}
                                  />
                                ) : (
                                  <div
                                    onClick={() => handleCommentAuthor(reply)}
                                    className="w-6 h-6 rounded-full bg-gradient-to-r from-pink-300 via-orange-300 to-sky-300 flex items-center justify-center text-white text-[14px] font-bold cursor-pointer"
                                  >
                                    {reply.authorName
                                      ? reply.authorName.charAt(0).toUpperCase()
                                      : 'П'}
                                  </div>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleCommentAuthor(reply)}
                                  className="text-[14px] font-bold text-slate-800 hover:text-pink-600 transition-colors text-left cursor-pointer"
                                >
                                  {reply.authorName}
                                </button>
                                {reply.authorUsername && (
                                  <button
                                    type="button"
                                    onClick={() => handleCommentAuthor(reply)}
                                    className="text-[14px] text-pink-600 hover:underline cursor-pointer"
                                  >
                                    @{reply.authorUsername}
                                  </button>
                                )}
                              </div>
                              <span className="text-[14px] text-slate-500">
                                {new Date(reply.createdAt).toLocaleDateString('ru-RU', {
                                  day: 'numeric',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit'
                                })}
                              </span>
                            </div>
                            <p className="text-[14px] text-slate-800 pl-8 whitespace-pre-wrap">
                              {reply.text}
                            </p>

                            {(reply.audioUrl || reply.audio_url) && (
                              <div className="pl-8 pt-1.5 max-w-sm">
                                <GradientAudioPlayer
                                  src={reply.audioUrl || reply.audio_url || ''}
                                  title="Голосовой ответ"
                                  compact
                                />
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
