import React, { useState } from 'react';
import { Check, Copy, Loader2 } from 'lucide-react';
import type { BlogPostData } from '../PostCardRenderer';

interface CopyScenarioButtonProps {
  post: Partial<BlogPostData> & {
    id: string;
    scenarioId?: string;
    canCopyScenario?: boolean;
    styleMeta?: { scenarioId?: string } | null;
  };
  currentUserId?: string;
  onNavigate?: (path: string) => void;
  className?: string;
  compact?: boolean;
}

export function getCopyableScenarioId(
  post?: CopyScenarioButtonProps['post'] | null
): string {
  if (!post) return '';
  if (post.canCopyScenario === false) return '';
  const raw = String(post.styleMeta?.scenarioId || post.scenarioId || '').trim();
  if (!raw) return '';
  // Format template IDs (e.g. v2_muse_...) are handled by "Взять стиль", not scenario cloning
  if (!raw.startsWith('scen_') && post.canCopyScenario !== true) return '';
  return raw;
}

export const CopyScenarioButton: React.FC<CopyScenarioButtonProps> = ({
  post,
  currentUserId,
  onNavigate,
  className = '',
  compact = false
}) => {
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [feedback, setFeedback] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string>('');

  const scenarioId = getCopyableScenarioId(post);
  if (!scenarioId) return null;

  const navigateToScenario = (targetId?: string) => {
    const target = targetId
      ? `/scenarios?scenarioId=${encodeURIComponent(targetId)}`
      : '/scenarios';
    if (onNavigate) {
      onNavigate(target);
    } else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', target);
      window.dispatchEvent(new Event('popstate'));
    }
  };

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (status === 'loading') return;
    if (status === 'success' && copiedId) {
      navigateToScenario(copiedId);
      return;
    }

    const uid = String(currentUserId || '').trim();
    if (!uid || uid === 'guest' || uid === 'anonymous') {
      setStatus('error');
      setFeedback('Войдите в кабинет, чтобы скопировать сценарий себе');
      return;
    }

    setStatus('loading');
    setFeedback('');
    try {
      const res = await fetch(`/api/scenarios/${encodeURIComponent(scenarioId)}/copy-to-me`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': uid
        },
        body: JSON.stringify({ userId: uid })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setStatus('error');
        setFeedback(data?.error || 'Не удалось скопировать сценарий');
        return;
      }
      const newId = String(data.scenarioId || data.scenario?.id || '').trim();
      setCopiedId(newId);
      setStatus('success');
      setFeedback('Скопировано в ваши сценарии на паузе — выберите свой канал');
    } catch {
      setStatus('error');
      setFeedback('Ошибка соединения при копировании сценария');
    }
  };

  return (
    <div className={`inline-flex flex-col items-start gap-1 max-w-full ${className}`}>
      <button
        type="button"
        id={`copy-scenario-${post.id}`}
        onClick={handleCopy}
        disabled={status === 'loading'}
        title="Скопировать этот сценарий в свой кабинет (без чужих каналов)"
        className={`${
          compact ? 'px-3 py-1.5 rounded-xl' : 'px-4 py-2.5 rounded-2xl'
        } w-full sm:w-auto bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold shadow-xs hover:brightness-105 disabled:opacity-70 transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-normal text-center`}
      >
        {status === 'loading' ? (
          <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
        ) : status === 'success' ? (
          <Check className="w-4 h-4 shrink-0" />
        ) : (
          <Copy className="w-4 h-4 shrink-0" />
        )}
        <span>
          {status === 'success' ? 'Открыть копию' : 'Скопировать сценарий'}
        </span>
      </button>
      {feedback && (
        <span
          role="status"
          className="text-[14px] leading-snug font-medium text-slate-800 bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300/80 rounded-xl px-2.5 py-1 break-words max-w-full"
        >
          {feedback}
        </span>
      )}
    </div>
  );
};
