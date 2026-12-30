import { DayRequest, Publication } from '../../types';

export type PostStatusBucket = 'scheduled' | 'error' | 'published' | 'other';

export interface PostDashboardStats {
  totalDrafts: number;
  drafting: number;
  scheduled: number;
  errors: number;
  publishedPosts: number;
  totalDeliveries: number;
}

/**
 * Single source of truth for classifying post status buckets.
 * Shared between Drafts (/posts) and Profile dashboard (/profile) so counts always match.
 */
export function getPostStatusBucket(
  post: Partial<DayRequest> | null | undefined
): PostStatusBucket {
  if (!post) return 'other';
  const raw = String(post.status || '').toLowerCase().trim();
  if (raw === 'ошибка' || raw === 'failed' || raw === 'error') return 'error';
  if (
    raw === 'опубликован' ||
    raw === 'опубликовано' ||
    raw === 'отправлен' ||
    raw === 'отправлено' ||
    raw === 'published' ||
    raw === 'sent' ||
    raw === 'успешно' ||
    Boolean(post.isPublished) ||
    Boolean(post.published)
  ) {
    return 'published';
  }
  if (
    raw === 'запланирован' ||
    raw === 'запланировано' ||
    raw === 'отложено' ||
    raw === 'scheduled' ||
    raw === 'pending' ||
    (raw !== 'отменено' && raw !== 'cancelled' && Boolean(post.triggerSchedule?.enabled))
  ) {
    return 'scheduled';
  }
  return 'other';
}

export function computePostDashboardStats(
  dayRequests: DayRequest[] = [],
  publications: Publication[] = []
): PostDashboardStats {
  let drafting = 0;
  let scheduled = 0;
  let errors = 0;
  let publishedPosts = 0;

  for (const post of dayRequests) {
    const bucket = getPostStatusBucket(post);
    if (bucket === 'error') errors += 1;
    else if (bucket === 'published') publishedPosts += 1;
    else if (bucket === 'scheduled') scheduled += 1;
    else drafting += 1;
  }

  return {
    totalDrafts: dayRequests.length,
    drafting,
    scheduled,
    errors,
    publishedPosts,
    totalDeliveries: publications.length
  };
}
