import { DB } from '../db';
import { createBlogPostInPg, savePgDB, updateBlogPostInPg } from '../db/postgres';
import { getSyncPgDB } from '../pg/cache/pgMemAdapter';
import { BRAND_ASSETS, normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { extractStyleMetaFromPayload, PostStyleMetaPayload } from '../templates/postStyleMetaHelper';
import { scheduleAutoAiPrCommentsForPost } from './aiPrCommentsService';

export interface SyncToPlatformBlogParams {
  sourcePostId?: string;
  userId?: string;
  userName?: string;
  userAvatar?: string;
  title: string;
  content: string;
  attachmentType?: string;
  attachmentUrl?: string;
  attachmentUrls?: string[];
  inlineButtons?: any[];
  messageFormat?: string;
  category?: string;
  channel?: string;
  prompt?: string;
  includeTitleInPost?: boolean;
  linkPreviewEnabled?: boolean;
  linkPreviewAboveText?: boolean;
  isPinned?: boolean;
  styleMeta?: PostStyleMetaPayload | any;
  styleId?: string;
  styleTitle?: string;
  styleCategory?: string;
  structureId?: string;
  scenarioId?: string;
  imageStyleId?: string;
}

/**
 * Дублирует опубликованный пост в открытую ленту блога платформы (/posts)
 * и сохраняет запись в PostgreSQL ProTalk на диск.
 */
export function syncPublishedPostToPlatformBlog(params: SyncToPlatformBlogParams) {
  try {
    const cleanUid = String(params.userId || '').trim();
    const user = cleanUid
      ? DB.getUsers().find(
          (u) =>
            String(u.id) === cleanUid ||
            (u.telegramId && String(u.telegramId) === cleanUid)
        )
      : null;

    const authorName =
      params.userName ||
      user?.name ||
      [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() ||
      user?.username ||
      'Команда ИИSMM (@IIrkiBot)';
    const authorAvatar =
      normalizeProTalkMediaUrl(
        params.userAvatar || user?.userAvatar || user?.avatarUrl || user?.photoUrl
      ) || BRAND_ASSETS.logo;
    const authorRole = user?.role || 'Пользователь';

    const cleanUrls = Array.isArray(params.attachmentUrls)
      ? params.attachmentUrls.map((u) => String(u || '').trim()).filter(Boolean)
      : [];
    const primaryImage = String(params.attachmentUrl || cleanUrls[0] || '').trim();
    const formatStr =
      params.attachmentType === 'video'
        ? 'video'
        : params.attachmentType === 'album' || cleanUrls.length > 1
        ? 'gallery'
        : params.attachmentType === 'photo' || Boolean(primaryImage)
        ? 'photo'
        : 'article';
    const albumData =
      cleanUrls.length > 1
        ? cleanUrls.map((url, idx) => ({ id: `img_${idx}`, url, caption: '' }))
        : undefined;

    const rawSource = params.sourcePostId ? String(params.sourcePostId).trim() : '';
    const candidateBlogId = rawSource
      ? rawSource.startsWith('blog_') || /^\d{12,}$/.test(rawSource)
        ? rawSource
        : `blog_${rawSource.replace(/^req_/, '')}`
      : '';

    const resolvedStyleMeta = extractStyleMetaFromPayload(params);

    if (candidateBlogId) {
      const dbInstance = getSyncPgDB();
      const existsRes = dbInstance
        ? dbInstance.exec('SELECT id FROM posts WHERE id = ? LIMIT 1', [candidateBlogId])
        : null;
      if (existsRes?.[0]?.values?.length) {
        const updated = updateBlogPostInPg(candidateBlogId, {
          title: (params.title || '').trim() || 'Новая публикация',
          desc:
            params.prompt ||
            (params.content ? String(params.content).replace(/\s+/g, ' ').slice(0, 160) : ''),
          content: params.content || '',
          postText: params.content || '',
          category: params.category || 'news',
          format: formatStr,
          attachmentType: params.attachmentType || (primaryImage ? 'photo' : 'none'),
          attachmentUrl: primaryImage || '',
          attachmentUrls: cleanUrls,
          inlineButtons: params.inlineButtons || [],
          messageFormat: params.messageFormat === 'rich' ? 'rich' : 'v2',
          includeTitleInPost: params.includeTitleInPost,
          linkPreviewEnabled: params.linkPreviewEnabled,
          linkPreviewAboveText: params.linkPreviewAboveText,
          ...(params.isPinned !== undefined ? { isPinned: params.isPinned } : {}),
          image: primaryImage || '',
          album: albumData,
          ...(resolvedStyleMeta ? { styleMeta: resolvedStyleMeta } : {})
        });
        savePgDB();
        return updated;
      }
    }

    const created = createBlogPostInPg({
      id: candidateBlogId || undefined,
      sourcePostId: params.sourcePostId,
      userId: cleanUid || undefined,
      title: (params.title || '').trim() || 'Новая публикация',
      desc:
        params.prompt ||
        (params.content ? String(params.content).replace(/\s+/g, ' ').slice(0, 160) : ''),
      content: params.content || '',
      category: params.category || 'news',
      format: formatStr,
      attachmentType: params.attachmentType || (primaryImage ? 'photo' : 'none'),
      attachmentUrl: primaryImage || undefined,
      attachmentUrls: cleanUrls.length > 0 ? cleanUrls : undefined,
      inlineButtons: params.inlineButtons,
      messageFormat: params.messageFormat === 'rich' ? 'rich' : 'v2',
      includeTitleInPost: params.includeTitleInPost,
      linkPreviewEnabled: params.linkPreviewEnabled,
      linkPreviewAboveText: params.linkPreviewAboveText,
      ...(params.isPinned !== undefined ? { isPinned: params.isPinned } : {}),
      tag: params.channel ? `Канал ${params.channel}` : 'Telegram',
      dateStr: new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }),
      author: {
        name: authorName,
        avatar: authorAvatar,
        role: authorRole
      },
      image: primaryImage || undefined,
      album: albumData,
      ...(resolvedStyleMeta ? { styleMeta: resolvedStyleMeta } : {})
    });

    savePgDB();
    if (created?.id) {
      scheduleAutoAiPrCommentsForPost({
        postIdOrSlug: created.id,
        requestedByUserId: cleanUid || undefined
      });
    }
    return created;
  } catch (err) {
    console.error('[Blog Feed Sync Helper] Error:', err);
    return null;
  }
}
