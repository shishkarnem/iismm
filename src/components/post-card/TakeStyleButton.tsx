import React from 'react';
import { Sparkles } from 'lucide-react';
import type { BlogPostData } from '../PostCardRenderer';
import { saveTakeStylePayload } from '../templates/useTemplatesCatalog';

interface TakeStyleButtonProps {
  post: BlogPostData;
  currentUserId?: string;
  onNavigate?: (path: string) => void;
  className?: string;
}

export function hasReusablePostStyle(post?: BlogPostData | null): boolean {
  if (!post) return false;
  const meta: any = (post as any).styleMeta;
  return Boolean(
    meta?.styleId ||
      meta?.styleTitle ||
      meta?.structureId ||
      meta?.scenarioId ||
      meta?.imageStyleId ||
      (post as any).styleId ||
      (post as any).styleTitle ||
      (post as any).structureId ||
      (post as any).scenarioId ||
      (post as any).imageStyleId
  );
}

export const TakeStyleButton: React.FC<TakeStyleButtonProps> = ({
  post,
  currentUserId,
  onNavigate,
  className = ''
}) => {
  if (!hasReusablePostStyle(post)) return null;

  const meta: any = (post as any).styleMeta || {};
  const styleTitle = String(meta.styleTitle || (post as any).styleTitle || '').trim();
  const styleId = String(meta.styleId || (post as any).styleId || '').trim();
  const structureId = String(meta.structureId || (post as any).structureId || '').trim();
  const scenarioId = String(meta.scenarioId || (post as any).scenarioId || '').trim();
  const imageStyleId = String(meta.imageStyleId || (post as any).imageStyleId || '').trim();

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    saveTakeStylePayload({
      styleId: styleId || undefined,
      styleTitle: styleTitle || undefined,
      styleCategory: meta.styleCategory || (post as any).styleCategory || undefined,
      stylePrompt: meta.stylePrompt || undefined,
      structureId: structureId || undefined,
      scenarioId: scenarioId || undefined,
      imageStyleId: imageStyleId || undefined,
      messageFormat:
        meta.messageFormat === 'rich' || post.messageFormat === 'rich' ? 'rich' : 'v2',
      category: post.category,
      sourcePostId: post.id,
      sourceTitle: post.title,
      attachmentUrls: post.attachmentUrls
    });

    const uid = String(currentUserId || '16926299042').trim() || '16926299042';
    const target = `/posts${uid}/redactor?takeStyle=1`;
    if (onNavigate) {
      onNavigate(target);
    } else if (typeof window !== 'undefined') {
      window.location.assign(target);
    }
  };

  return (
    <button
      type="button"
      id={`take-style-${post.id}`}
      onClick={handleClick}
      title={styleTitle ? `Создать пост в стиле «${styleTitle}»` : 'Открыть новый пост с этим стилем'}
      className={`px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold shadow-xs hover:brightness-105 transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer ${className}`}
    >
      <Sparkles className="w-4 h-4 shrink-0" />
      <span>Взять стиль</span>
    </button>
  );
};
