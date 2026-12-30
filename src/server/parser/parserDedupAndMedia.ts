import crypto from 'crypto';
import { DB, DayRequest } from '../db';
import { getPgDB, pgQuery, savePgDB } from '../db/postgres';
import {
  canonicalizeTelegramTarget,
  normalizeContentForHash
} from '../telegram/publishDedupGuard';
import { ensureParserSchema } from './parserSchema';
import { InlineButton } from '../../types';
import {
  extractFullTelegramMessageContent,
  extractTelegramEntitiesToHtml
} from './dm/parserEntityExtractor';
import {
  buildUniqueBlogSlug,
  cleanExcerptFromMarkdown,
  extractSmartTitleAndBody
} from './extractors/parserUrlAndSafety';
import { telegramEntitiesToMarkdown } from './extractors/parserV2Markdown';
import {
  renderChecklistToMarkdown,
  renderRichBlocksToMarkdown,
  RichMediaDownloadResult,
  TgMediaRenderItem
} from './extractors/parserRichBlocks';
import { selectAndFilterMergedMessages } from './extractors/parserContentFilter';
import {
  downloadAndPersistTelegramMediaWithDedup,
  MAX_BOT_API_DOWNLOAD_BYTES,
  runWithBoundedConcurrency
} from './media/parserMediaPipeline';
import { computeParsedRawHash } from './sync/parserPostDedupSync';

export interface NormalizedParsedPost {
  updateId: string;
  chatId: string;
  chatKey: string;
  chatUsername: string;
  chatTitle: string;
  messageId: string;
  mediaGroupId: string;
  isEdit?: boolean;
  isForwarded: boolean;
  forwardSourceTitle: string;
  forwardSourceUsername: string;
  /** Formatted Telegram HTML / scenario delivery body (or rich markdown when format=rich) */
  text: string;
  /** Standard CommonMark + tg-video/tg-gallery/tg-buttons/tg-collapse blocks for Site Blog & RSS 2.0 */
  markdownText: string;
  plainText: string;
  smartTitle: string;
  excerpt: string;
  coverImageUrl: string;
  hasMeaningfulText: boolean;
  detectedFormat: 'rich' | 'v2';
  hasExpandableQuote: boolean;
  inlineButtons: InlineButton[][];
  attachmentType: 'none' | 'photo' | 'album' | 'video' | 'video_note' | 'audio' | 'voice' | 'document';
  attachmentUrls: string[];
  mediaItems: TgMediaRenderItem[];
  postUrl: string;
  contentHash: string;
  rawHash: string;
  receivedAtIso: string;
}

export interface DedupCheckResult {
  allowed: boolean;
  reason?: 'duplicate_message' | 'own_bot_message' | 'own_published_match' | 'already_seen_hash';
  dedupKey: string;
}

interface BufferedAlbumEntry {
  key: string;
  chatKey: string;
  mediaGroupId: string;
  firstAddedAt: number;
  items: Array<{ message: any; updateId: string; order: number; isEdit?: boolean }>;
  timer: NodeJS.Timeout;
  onFlush: (merged: NormalizedParsedPost) => Promise<void>;
}

const albumBuffers = new Map<string, BufferedAlbumEntry>();
const seenUpdatesInMemory = new Set<string>();
const ALBUM_DEBOUNCE_MS = 5500;
const ALBUM_MAX_WAIT_MS = 28000;

function computeParsedContentHash(chatKey: string, text: string, mediaCount: number): string {
  const norm = normalizeContentForHash(text);
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ chatKey, text: norm, mediaCount }))
    .digest('hex');
}

export function extractTelegramMessageText(msg: any): {
  formatted: string;
  plain: string;
  hasExpandableQuote: boolean;
} {
  const raw = String(msg?.text ?? msg?.caption ?? '');
  const entities: any[] = Array.isArray(msg?.entities)
    ? msg.entities
    : Array.isArray(msg?.caption_entities)
    ? msg.caption_entities
    : [];
  return extractTelegramEntitiesToHtml(raw, entities);
}

export function resolveMessageChatIdentity(chat: any): {
  chatId: string;
  chatKey: string;
  chatUsername: string;
  chatTitle: string;
} {
  const chatId = String(chat?.id || '').trim();
  const chatUsername = chat?.username ? `@${String(chat.username).replace(/^@/, '')}` : '';
  const chatTitle = String(chat?.title || chatUsername || chatId || 'Канал').trim();
  const chatKey = canonicalizeTelegramTarget(chatUsername || chatId);
  return { chatId, chatKey, chatUsername, chatTitle };
}

export async function extractSingleMessageMedia(
  msg: any,
  ownerUserId?: string,
  postUrl?: string
): Promise<{
  attachmentType: NormalizedParsedPost['attachmentType'];
  url: string | null;
  mediaItem?: TgMediaRenderItem;
}> {
  if (Array.isArray(msg?.photo) && msg.photo.length > 0) {
    const largest = msg.photo[msg.photo.length - 1];
    if (largest?.file_id) {
      const dl = await downloadAndPersistTelegramMediaWithDedup(
        {
          fileId: largest.file_id,
          fileUniqueId: largest.file_unique_id,
          expectedSize: Number(largest.file_size || 0),
          fileType: 'photo',
          defaultExt: 'jpg',
          defaultMime: 'image/jpeg',
          width: largest.width,
          height: largest.height
        },
        ownerUserId
      );
      if (dl.ok && dl.url) {
        return {
          attachmentType: 'photo',
          url: dl.url,
          mediaItem: {
            type: 'photo',
            url: dl.url,
            width: largest.width,
            height: largest.height,
            postUrl
          }
        };
      }
      console.warn(`[ParserMedia] Failed downloading photo (${postUrl || msg?.message_id || 'unknown'})`);
      return { attachmentType: 'none', url: null };
    }
  }
  const videoOrAnim = msg?.video || msg?.animation;
  if (videoOrAnim?.file_id) {
    const isAnim = Boolean(!msg?.video && msg?.animation);
    const dl: RichMediaDownloadResult = await downloadAndPersistTelegramMediaWithDedup(
      {
        fileId: videoOrAnim.file_id, fileUniqueId: videoOrAnim.file_unique_id,
        expectedSize: Number(videoOrAnim.file_size || 0), fileType: isAnim ? 'animation' : 'video',
        defaultExt: 'mp4', defaultMime: videoOrAnim.mime_type || 'video/mp4',
        fileName: videoOrAnim.file_name, cover: videoOrAnim.cover,
        thumbnail: videoOrAnim.thumbnail, thumb: videoOrAnim.thumb,
        width: videoOrAnim.width, height: videoOrAnim.height, duration: videoOrAnim.duration
      },
      ownerUserId
    );
    const item: TgMediaRenderItem = {
      type: isAnim ? 'animation' : 'video', tooLarge: Boolean(dl.tooLarge),
      url: dl.tooLarge ? undefined : dl.url || undefined, posterUrl: dl.posterUrl,
      postUrl, sizeMb: dl.sizeMb, width: videoOrAnim.width, height: videoOrAnim.height,
      duration: videoOrAnim.duration, fileName: videoOrAnim.file_name, mimeType: videoOrAnim.mime_type
    };
    if (!dl.tooLarge && (!dl.ok || !dl.url)) {
      console.warn(`[ParserMedia] Failed downloading video (${postUrl || msg?.message_id || 'unknown'})`);
    }
    return {
      attachmentType: dl.tooLarge ? (dl.posterUrl ? 'photo' : 'video') : (dl.ok && dl.url ? 'video' : 'none'),
      url: dl.tooLarge ? dl.posterUrl || null : dl.url || null,
      mediaItem: item
    };
  }

  if (msg?.video_note?.file_id) {
    const dl = await downloadAndPersistTelegramMediaWithDedup(
      {
        fileId: msg.video_note.file_id,
        fileUniqueId: msg.video_note.file_unique_id,
        expectedSize: Number(msg.video_note.file_size || 0),
        fileType: 'video',
        defaultExt: 'mp4',
        defaultMime: 'video/mp4',
        thumbnail: msg.video_note.thumbnail,
        thumb: msg.video_note.thumb
      },
      ownerUserId
    );
    return { attachmentType: dl.ok && dl.url ? 'video_note' : 'none', url: dl.url || null };
  }

  if (msg?.voice?.file_id) {
    const dl = await downloadAndPersistTelegramMediaWithDedup(
      {
        fileId: msg.voice.file_id,
        fileUniqueId: msg.voice.file_unique_id,
        expectedSize: Number(msg.voice.file_size || 0),
        fileType: 'voice',
        defaultExt: 'ogg',
        defaultMime: msg.voice.mime_type || 'audio/ogg'
      },
      ownerUserId
    );
    return {
      attachmentType: dl.ok && dl.url ? 'voice' : 'none',
      url: dl.url || null,
      ...(dl.ok && dl.url
        ? {
            mediaItem: {
              type: 'voice' as const,
              url: dl.url,
              postUrl,
              duration: msg.voice.duration,
              mimeType: msg.voice.mime_type || 'audio/ogg'
            }
          }
        : {})
    };
  }

  if (msg?.audio?.file_id) {
    const dl = await downloadAndPersistTelegramMediaWithDedup(
      {
        fileId: msg.audio.file_id,
        fileUniqueId: msg.audio.file_unique_id,
        expectedSize: Number(msg.audio.file_size || 0),
        fileType: 'audio',
        defaultExt: 'mp3',
        defaultMime: msg.audio.mime_type || 'audio/mpeg',
        fileName: msg.audio.file_name
      },
      ownerUserId
    );
    return {
      attachmentType: dl.ok && dl.url ? 'audio' : 'none',
      url: dl.url || null,
      ...(dl.ok && dl.url
        ? {
            mediaItem: {
              type: 'audio' as const,
              url: dl.url,
              postUrl,
              duration: msg.audio.duration,
              fileName: msg.audio.file_name || msg.audio.title,
              mimeType: msg.audio.mime_type || 'audio/mpeg'
            }
          }
        : {})
    };
  }

  if (msg?.document?.file_id) {
    const mime = String(msg.document.mime_type || 'application/octet-stream');
    const isImgDoc = mime.startsWith('image/');
    const dl = await downloadAndPersistTelegramMediaWithDedup(
      {
        fileId: msg.document.file_id,
        fileUniqueId: msg.document.file_unique_id,
        expectedSize: Number(msg.document.file_size || 0),
        fileType: isImgDoc ? 'photo' : 'document',
        defaultExt: isImgDoc ? 'png' : 'bin',
        defaultMime: mime,
        fileName: msg.document.file_name
      },
      ownerUserId
    );
    return {
      attachmentType: dl.ok && dl.url ? (isImgDoc ? 'photo' : 'document') : 'none',
      url: dl.url || null,
      ...(dl.ok && dl.url
        ? {
            mediaItem: {
              type: isImgDoc ? ('photo' as const) : ('document' as const),
              url: dl.url,
              postUrl,
              fileName: msg.document.file_name,
              mimeType: mime,
              tooLarge: Boolean(dl.tooLarge),
              sizeMb: dl.sizeMb
            }
          }
        : {})
    };
  }

  return { attachmentType: 'none', url: null };
}

/**
 * Startup anti-duplicate & anti-loop guard:
 * Rejects duplicate webhooks, messages sent by our own bots,
 * and posts whose messageId or normalized content matches a post already published by our service.
 */
export async function checkAndClaimParsedPost(params: {
  post: NormalizedParsedPost;
  isChannelPost: boolean;
  reservationToken?: string;
}): Promise<DedupCheckResult> {
  await ensureParserSchema();
  const { post, isChannelPost, reservationToken } = params;
  const dedupKey = post.mediaGroupId
    ? `mg:${post.chatKey}:${post.mediaGroupId}`
    : `tg:${post.chatKey}:${post.messageId}`;

  if (!post.isEdit && seenUpdatesInMemory.has(dedupKey)) {
    return { allowed: false, reason: 'duplicate_message', dedupKey };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // 1) Check persistent parser_seen_posts first (allow edits when rawHash differs, and ignore our own active reservation)
  try {
    const seenRes = await pgQuery<{
      dedup_key: string;
      raw_hash: string;
      status: string;
      saved_post_id: string;
    }>(
      `SELECT dedup_key, raw_hash, status, saved_post_id FROM parser_seen_posts WHERE dedup_key = $1 LIMIT 1`,
      [dedupKey],
      { safeMode: true, retries: 1 }
    );
    const seenRow = seenRes.rows?.[0];
    const isOwnActiveReservation = Boolean(
      reservationToken && seenRow?.saved_post_id && seenRow.saved_post_id === reservationToken
    );
    if (seenRow && !isOwnActiveReservation) {
      const sameRawHash = Boolean(seenRow.raw_hash && post.rawHash && seenRow.raw_hash === post.rawHash);
      if (!post.isEdit || sameRawHash) {
        seenUpdatesInMemory.add(dedupKey);
        return { allowed: false, reason: 'duplicate_message', dedupKey };
      }
    }
  } catch {}

  if (isChannelPost) {
    // 2) Check telegram_publish_dedup to see if our service sent this message_id to this channel!
    try {
      const ownMsgRes = await pgQuery<{ dedup_key: string }>(
        `SELECT dedup_key FROM telegram_publish_dedup
         WHERE channel_key = $1 AND message_id = $2 AND status = 'sent'
         LIMIT 1`,
        [post.chatKey, post.messageId],
        { safeMode: true, retries: 1 }
      );
      if ((ownMsgRes.rows || []).length > 0) {
        await recordSeenPost(dedupKey, post, 'skipped_own');
        return { allowed: false, reason: 'own_published_match', dedupKey };
      }
    } catch {}

    // 3) Check recent publications & posts in our DB matching normalized text in this channel within 24h
    const normIncoming = normalizeContentForHash(post.plainText || post.text);
    if (normIncoming.length >= 15 && !post.isEdit) {
      const dayAgoMs = nowMs - 24 * 60 * 60 * 1000;
      try {
        const pubs = DB.getPublications?.() || [];
        const matchedPub = pubs.find((p: any) => {
          if (p.statusType !== 'published' || !p.status) return false;
          if (String(p.messageId || '') === String(post.messageId)) {
            const pChan = canonicalizeTelegramTarget(p.channel || '');
            if (pChan === post.chatKey) return true;
          }
          const tMs = Date.parse(String(p.publishedAt || ''));
          if (Number.isNaN(tMs) || tMs < dayAgoMs) return false;
          const pChan = canonicalizeTelegramTarget(p.channel || '');
          if (pChan !== post.chatKey) return false;
          const pTextNorm = normalizeContentForHash(p.text || '');
          return Boolean(pTextNorm && (pTextNorm === normIncoming || pTextNorm.includes(normIncoming.slice(0, 80))));
        });
        if (matchedPub) {
          await recordSeenPost(dedupKey, post, 'skipped_own');
          return { allowed: false, reason: 'own_published_match', dedupKey };
        }
      } catch {}

      try {
        const hashRes = await pgQuery<{ dedup_key: string }>(
          `SELECT dedup_key FROM parser_seen_posts
           WHERE chat_key = $1 AND content_hash = $2 AND created_at_ms >= $3
           LIMIT 1`,
          [post.chatKey, post.contentHash, dayAgoMs],
          { safeMode: true, retries: 1 }
        );
        if ((hashRes.rows || []).length > 0) {
          await recordSeenPost(dedupKey, post, 'skipped_dup');
          return { allowed: false, reason: 'already_seen_hash', dedupKey };
        }
      } catch {}
    }
  }

  seenUpdatesInMemory.add(dedupKey);
  if (seenUpdatesInMemory.size > 5000) {
    seenUpdatesInMemory.clear();
  }

  await recordSeenPost(dedupKey, post, 'processed', nowMs, nowIso);
  return { allowed: true, dedupKey };
}

async function recordSeenPost(
  dedupKey: string,
  post: NormalizedParsedPost,
  status: 'processed' | 'skipped_own' | 'skipped_dup',
  nowMs = Date.now(),
  nowIso = new Date(nowMs).toISOString()
): Promise<void> {
  try {
    await pgQuery(
      `INSERT INTO parser_seen_posts (
         dedup_key, chat_key, message_id, media_group_id, content_hash, raw_hash,
         saved_post_id, channel_username, channel_title, post_url, status, created_at_ms, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, '', $7, $8, $9, $10, $11, $12, $12)
       ON CONFLICT (dedup_key) DO UPDATE SET
         raw_hash = EXCLUDED.raw_hash,
         content_hash = EXCLUDED.content_hash,
         status = EXCLUDED.status,
         updated_at = EXCLUDED.updated_at`,
      [
        dedupKey,
        post.chatKey,
        post.messageId,
        post.mediaGroupId || '',
        post.contentHash,
        post.rawHash || post.contentHash,
        post.chatUsername || '',
        post.chatTitle || '',
        post.postUrl || '',
        status,
        nowMs,
        nowIso
      ],
      { safeMode: false, retries: 1 }
    );
  } catch {}
}

export async function linkSavedPostToSeenRecord(
  dedupKey: string,
  savedPostId: string,
  articleSlug?: string
): Promise<void> {
  if (!dedupKey || !savedPostId) return;
  try {
    await pgQuery(
      `UPDATE parser_seen_posts
       SET saved_post_id = $1,
           article_slug = CASE WHEN $2 <> '' THEN $2 ELSE article_slug END,
           updated_at = $3
       WHERE dedup_key = $4`,
      [savedPostId, articleSlug || '', new Date().toISOString(), dedupKey],
      { safeMode: false, retries: 1 }
    );
  } catch {}
}

export async function buildNormalizedPostFromMessages(
  messages: any[],
  updateId: string,
  ownerUserId?: string,
  options?: { isEdit?: boolean; skipMediaDownload?: boolean }
): Promise<NormalizedParsedPost> {
  const merged = selectAndFilterMergedMessages(messages);
  const sorted = merged.sortedMessages;
  const primary = sorted[0] || {};
  const identity = resolveMessageChatIdentity(primary.chat || {});

  const msgId = String(primary.message_id || '');
  const cleanUser = identity.chatUsername.replace(/^@/, '');
  const postUrl = cleanUser && msgId ? `https://t.me/${cleanUser}/${msgId}` : '';

  const rawHash = computeParsedRawHash(sorted);

  // Fast exit for media-only / empty posts BEFORE downloading heavy media unnecessarily
  if (!merged.hasMeaningfulText) {
    return {
      updateId,
      chatId: identity.chatId,
      chatKey: identity.chatKey,
      chatUsername: identity.chatUsername,
      chatTitle: identity.chatTitle,
      messageId: msgId,
      mediaGroupId: String(primary.media_group_id || ''),
      isEdit: Boolean(options?.isEdit),
      isForwarded: Boolean(
        primary.forward_origin || primary.forward_from_chat || primary.forward_from || primary.forward_sender_name
      ),
      forwardSourceTitle: '',
      forwardSourceUsername: '',
      text: '',
      markdownText: '',
      plainText: '',
      smartTitle: '',
      excerpt: '',
      coverImageUrl: '',
      hasMeaningfulText: false,
      detectedFormat: 'v2',
      hasExpandableQuote: false,
      inlineButtons: merged.replyMarkupKeyboard,
      attachmentType: 'none',
      attachmentUrls: [],
      mediaItems: [],
      postUrl,
      contentHash: rawHash,
      rawHash,
      receivedAtIso: new Date().toISOString()
    };
  }

  let markdownText = '';
  let formattedHtml = '';
  let plainText = '';
  let hasExpandableQuote = false;
  let detectedFormat: 'rich' | 'v2' = 'v2';
  const richCollectedMedia: TgMediaRenderItem[] = [];
  const richCollectedPlainLines: string[] = [];

  if (merged.richMessage && Array.isArray(merged.richMessage.blocks) && merged.richMessage.blocks.length > 0) {
    detectedFormat = 'rich';
    markdownText = await renderRichBlocksToMarkdown(merged.richMessage.blocks, {
      postUrl,
      maxBytes: MAX_BOT_API_DOWNLOAD_BYTES,
      skipMediaDownload: options?.skipMediaDownload,
      counter: { n: 0 },
      collectedPlainLines: richCollectedPlainLines,
      collectedMedia: richCollectedMedia,
      downloadMedia: (req) => downloadAndPersistTelegramMediaWithDedup(req, ownerUserId)
    });
    plainText = richCollectedPlainLines.join('\n').trim() || cleanExcerptFromMarkdown(markdownText, 4000);
    formattedHtml = markdownText;
    hasExpandableQuote = markdownText.includes('```tg-collapse');
  }

  if (merged.hasRawText && (!markdownText || merged.hasRawText)) {
    const v2Md = telegramEntitiesToMarkdown(merged.rawText, merged.entities);
    const v2Html = extractFullTelegramMessageContent(
      { text: merged.rawText, entities: merged.entities, reply_markup: { inline_keyboard: [] } },
      sorted.some((m) => Boolean(m?.photo || m?.video || m?.animation || m?.document))
    );
    if (!markdownText) {
      markdownText = v2Md;
      formattedHtml = v2Html.formatted;
      plainText = v2Html.plain;
      hasExpandableQuote = v2Html.hasExpandableQuote;
      detectedFormat = v2Html.detectedFormat;
    }
  }

  if (merged.checklist) {
    const checklistRendered = renderChecklistToMarkdown(merged.checklist);
    if (checklistRendered.markdown) {
      markdownText = markdownText
        ? `${markdownText}\n\n${checklistRendered.markdown}`
        : checklistRendered.markdown;
      formattedHtml = formattedHtml
        ? `${formattedHtml}\n\n${checklistRendered.markdown}`
        : checklistRendered.markdown;
      plainText = plainText
        ? `${plainText}\n\n${checklistRendered.markdown}`
        : checklistRendered.markdown;
    }
  }

  // Extract classic message/album media when not already placed inline by rich_message
  const mediaItems: TgMediaRenderItem[] = [...richCollectedMedia];
  const classicUrls: string[] = [];
  let classicSingleType: NormalizedParsedPost['attachmentType'] = 'none';

  if (richCollectedMedia.length === 0 && !options?.skipMediaDownload) {
    const extractedList = await runWithBoundedConcurrency(
      sorted.slice(0, 10),
      3,
      async (m) => extractSingleMessageMedia(m, ownerUserId, postUrl)
    );
    for (const res of extractedList) {
      if (res.mediaItem) mediaItems.push(res.mediaItem);
      if (res.url && res.attachmentType !== 'none') {
        classicUrls.push(res.url);
        if (classicSingleType === 'none') classicSingleType = res.attachmentType;
      }
    }

    const downloadableVisualCount = mediaItems.filter(
      (m) => (m.type === 'photo' || m.type === 'video' || m.type === 'animation') && Boolean(m.url || m.posterUrl)
    ).length;
    const onlyVisualItems = mediaItems.filter(
      (m) => m.type === 'photo' || m.type === 'video' || m.type === 'animation'
    );
    // Append structured tg-video / tg-gallery block to CommonMark blog representation
    if (onlyVisualItems.length > 1 || (mediaItems.length > 1 && downloadableVisualCount > 1)) {
      markdownText = `${markdownText ? `${markdownText}\n\n` : ''}\`\`\`tg-gallery\n${JSON.stringify(
        onlyVisualItems.length > 0 ? onlyVisualItems : mediaItems
      )}\n\`\`\``;
    } else if (onlyVisualItems.length === 1 && (onlyVisualItems[0].type === 'video' || onlyVisualItems[0].type === 'animation')) {
      markdownText = `${markdownText ? `${markdownText}\n\n` : ''}\`\`\`tg-video\n${JSON.stringify(
        onlyVisualItems[0]
      )}\n\`\`\``;
    }
  } else if (richCollectedMedia.length > 0) {
    for (const item of richCollectedMedia) {
      if (item.url) classicUrls.push(item.url);
      else if (item.posterUrl) classicUrls.push(item.posterUrl);
    }
  }

  if (merged.replyMarkupKeyboard.length > 0 && !markdownText.includes('```tg-buttons')) {
    const btnRows = merged.replyMarkupKeyboard.map((row) =>
      row
        .filter((b) => b.url)
        .map((b) => ({ text: b.text, url: b.url }))
    ).filter((r) => r.length > 0);
    if (btnRows.length > 0) {
      markdownText = `${markdownText}\n\n\`\`\`tg-buttons\n${JSON.stringify(btnRows)}\n\`\`\``;
    }
  }

  let attachmentType: NormalizedParsedPost['attachmentType'] = 'none';
  if (classicUrls.length > 1 || mediaItems.length > 1) {
    attachmentType = 'album';
  } else if (classicUrls.length === 1) {
    attachmentType = classicSingleType !== 'none'
      ? classicSingleType
      : mediaItems[0]?.type === 'document'
      ? 'document'
      : mediaItems[0]?.type === 'audio'
      ? 'audio'
      : mediaItems[0]?.type === 'voice'
      ? 'voice'
      : mediaItems[0]?.type === 'video' || mediaItems[0]?.type === 'animation'
      ? 'video'
      : 'photo';
  } else if (mediaItems.length === 1) {
    attachmentType =
      mediaItems[0].type === 'photo'
        ? 'photo'
        : mediaItems[0].type === 'document'
        ? 'document'
        : mediaItems[0].type === 'audio'
        ? 'audio'
        : mediaItems[0].type === 'voice'
        ? 'voice'
        : 'video';
  }

  const coverImageUrl =
    mediaItems.find((m) => m.type === 'photo' && m.url)?.url ||
    mediaItems.find((m) => m.posterUrl)?.posterUrl ||
    classicUrls.find((u) => /\.(?:jpe?g|png|webp|gif)/i.test(u)) ||
    classicUrls[0] ||
    '';

  const smart = extractSmartTitleAndBody(markdownText, identity.chatTitle || 'Пост из Telegram');
  const excerpt = cleanExcerptFromMarkdown(markdownText, 180);

  const fwdOrigin = primary.forward_origin || {};
  const fwdChat = fwdOrigin.chat || fwdOrigin.sender_chat || primary.forward_from_chat || {};
  const isForwarded = Boolean(
    primary.forward_origin || primary.forward_from_chat || primary.forward_from || primary.forward_sender_name
  );
  const forwardSourceUsername = fwdChat?.username ? `@${String(fwdChat.username).replace(/^@/, '')}` : '';
  const forwardSourceTitle = String(
    fwdChat?.title || primary.forward_sender_name || fwdOrigin.sender_user?.first_name || forwardSourceUsername || ''
  ).trim();

  return {
    updateId,
    chatId: identity.chatId,
    chatKey: identity.chatKey,
    chatUsername: identity.chatUsername,
    chatTitle: identity.chatTitle,
    messageId: msgId,
    mediaGroupId: String(primary.media_group_id || ''),
    isEdit: Boolean(options?.isEdit),
    isForwarded,
    forwardSourceTitle,
    forwardSourceUsername,
    text: formattedHtml || markdownText,
    markdownText,
    plainText,
    smartTitle: smart.title,
    excerpt,
    coverImageUrl,
    hasMeaningfulText: true,
    detectedFormat,
    hasExpandableQuote,
    inlineButtons: merged.replyMarkupKeyboard,
    attachmentType,
    attachmentUrls: classicUrls,
    mediaItems,
    postUrl,
    contentHash: computeParsedContentHash(identity.chatKey, plainText || markdownText, classicUrls.length),
    rawHash,
    receivedAtIso: new Date().toISOString()
  };
}

/**
 * Buffers Telegram media_group_id updates (2200ms debounce, capped at 8000ms)
 * so multi-photo/video albums arrive as ONE parsed post.
 */
export function enqueueParsedMessageWithAlbumBuffer(params: {
  message: any;
  updateId: string;
  ownerUserId?: string;
  isEdit?: boolean;
  onComplete: (merged: NormalizedParsedPost) => Promise<void>;
}): void {
  const { message, updateId, ownerUserId, isEdit, onComplete } = params;
  const mediaGroupId = String(message?.media_group_id || '').trim();
  const { chatKey } = resolveMessageChatIdentity(message?.chat || {});

  if (!mediaGroupId) {
    void (async () => {
      try {
        const post = await buildNormalizedPostFromMessages([message], updateId, ownerUserId, { isEdit });
        await onComplete(post);
      } catch (err) {
        console.error('[ParserAlbum] Single message processing error:', err);
      }
    })();
    return;
  }

  const bufKey = `${chatKey}:${mediaGroupId}${isEdit ? ':edit' : ''}`;
  const existing = albumBuffers.get(bufKey);
  if (existing) {
    const incomingMsgId = String(message?.message_id || '');
    if (incomingMsgId && !existing.items.some((i) => String(i.message?.message_id || '') === incomingMsgId)) {
      existing.items.push({ message, updateId, order: Number(message?.message_id || 0), isEdit });
    }
    const elapsed = Date.now() - existing.firstAddedAt;
    const waitMs = Math.max(250, Math.min(ALBUM_DEBOUNCE_MS, ALBUM_MAX_WAIT_MS - elapsed));
    clearTimeout(existing.timer);
    existing.timer = setTimeout(async () => {
      albumBuffers.delete(bufKey);
      try {
        const sortedItems = [...existing.items].sort((a, b) => a.order - b.order);
        const merged = await buildNormalizedPostFromMessages(
          sortedItems.map((i) => i.message),
          sortedItems[0]?.updateId || updateId,
          ownerUserId,
          { isEdit: sortedItems.some((i) => i.isEdit) }
        );
        await existing.onFlush(merged);
      } catch (err) {
        console.error('[ParserAlbum] Album flush error:', err);
      }
    }, waitMs);
    return;
  }

  const entry: BufferedAlbumEntry = {
    key: bufKey,
    chatKey,
    mediaGroupId,
    firstAddedAt: Date.now(),
    items: [{ message, updateId, order: Number(message?.message_id || 0), isEdit }],
    onFlush: onComplete,
    timer: setTimeout(async () => {
      albumBuffers.delete(bufKey);
      try {
        const merged = await buildNormalizedPostFromMessages(
          entry.items.map((i) => i.message),
          entry.items[0]?.updateId || updateId,
          ownerUserId,
          { isEdit: entry.items.some((i) => i.isEdit) }
        );
        await entry.onFlush(merged);
      } catch (err) {
        console.error('[ParserAlbum] Album flush error:', err);
      }
    }, ALBUM_DEBOUNCE_MS)
  };
  albumBuffers.set(bufKey, entry);
}

/**
 * Saves a parsed post into the user's posts & drafts repository (`posts` table)
 * so parsed channel content immediately appears in Shared Posts and Drafts.
 */
export async function saveParsedPostToUserPosts(params: {
  post: NormalizedParsedPost;
  userId: string;
  targetChannel?: string;
  rewrittenText?: string;
  messageFormat?: 'v2' | 'rich';
  inlineButtons?: InlineButton[][];
  status?: 'создается' | 'черновик' | 'запланирован' | 'опубликован';
  publishedAt?: string;
  publishToSocialFeed?: boolean;
  publishToRss?: boolean;
  suppressRawFromRss?: boolean;
  recordHistoryPublication?: boolean;
  historyOnly?: boolean;
  triggerSchedule?: Record<string, any>;
  dedupKey?: string;
}): Promise<DayRequest> {
  const { post, userId } = params;
  const cleanUserId = String(userId || '16926299042');
  const finalText = String(params.rewrittenText ?? (post.text || post.markdownText || '')).trim();
  const title = post.smartTitle || extractSmartTitleAndBody(finalText, post.chatTitle || 'Пост из Telegram').title;
  const sourceChannelVal = String(post.chatUsername || post.chatId || post.chatTitle || '').trim();
  const targetCh = params.historyOnly
    ? String(params.targetChannel || (sourceChannelVal ? `Источник: ${sourceChannelVal}` : '')).trim()
    : String(params.targetChannel || '').trim();
  const resolvedFormat: 'v2' | 'rich' = params.messageFormat || post.detectedFormat || 'v2';
  const rawButtons = params.inlineButtons ?? post.inlineButtons ?? [];
  const effectiveButtons =
    resolvedFormat === 'v2' && post.attachmentType === 'album' ? [] : rawButtons;

  const allowRss = params.suppressRawFromRss ? false : params.publishToRss !== false;
  const allowSocial = params.publishToSocialFeed !== undefined ? Boolean(params.publishToSocialFeed) : false;
  const resolvedStatus = params.recordHistoryPublication ? 'опубликован' : params.status || 'создается';
  const resolvedPublishedAt =
    resolvedStatus === 'опубликован'
      ? params.publishedAt || post.receivedAtIso || new Date().toISOString()
      : params.publishedAt;

  const scheduleObj = {
    ...(params.triggerSchedule || { enabled: false }),
    parsedFromWebhook: true,
    historyOnly: Boolean(params.historyOnly),
    sourceChannel: sourceChannelVal,
    publishToSocialFeed: allowSocial,
    publishToRss: allowRss,
    suppressRawFromRss: Boolean(params.suppressRawFromRss)
  };

  const slug = await buildUniqueBlogSlug(title);

  if (params.historyOnly) {
    const historyId = `pub_parsed_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const pub = DB.addPublication({
      id: historyId,
      userId: cleanUserId,
      promptId: historyId,
      promptTitle: title,
      category: 'История парсинга',
      text: finalText,
      channel: targetCh || `Источник: ${sourceChannelVal || 'Telegram'}`,
      status: true,
      statusType: 'published',
      publishedAt: resolvedPublishedAt || new Date().toISOString(),
      messageId: post.messageId || undefined,
      response: `Спарсено из ${sourceChannelVal || 'канала'} (исходник в истории)`,
      attachmentType: (post.attachmentType === 'voice' ? 'audio' : post.attachmentType) as any,
      audioFormat: post.attachmentType === 'voice' ? 'voice' : 'audio',
      attachmentUrl: post.attachmentUrls[0] || post.coverImageUrl || '',
      attachmentUrls: post.attachmentUrls,
      inlineButtons: effectiveButtons,
      messageFormat: resolvedFormat,
      triggerSchedule: scheduleObj,
      publishToSocialFeed: false,
      publishToRss: allowRss,
      styleMeta: {
        parsedFromWebhook: true,
        historyOnly: true,
        sourceChannel: sourceChannelVal,
        sourceChannelTitle: post.chatTitle,
        sourceMessageId: post.messageId,
        sourceUrl: post.postUrl,
        mediaGroupId: post.mediaGroupId || undefined,
        detectedFormat: post.detectedFormat,
        hasExpandableQuote: post.hasExpandableQuote,
        markdownContent: post.markdownText,
        coverImageUrl: post.coverImageUrl,
        mediaItems: post.mediaItems,
        slug,
        publishToRss: allowRss,
        suppressRawFromRss: Boolean(params.suppressRawFromRss)
      },
      skipPostsTable: false
    });
    if (params.dedupKey) {
      await linkSavedPostToSeenRecord(params.dedupKey, pub.id, slug);
    }
    savePgDB();
    return {
      id: pub.id,
      userId: cleanUserId,
      title,
      category: 'История парсинга',
      postText: finalText,
      channel: pub.channel,
      channels: pub.channel ? [pub.channel] : [],
      messageFormat: resolvedFormat,
      status: 'опубликован',
      createdAt: resolvedPublishedAt || new Date().toISOString()
    } as DayRequest;
  }

  const created = await DB.addDayRequestAsync({
    userId: cleanUserId,
    title,
    category: 'Парсинг Telegram',
    requestTemplate: post.postUrl
      ? `Парсинг из ${post.chatUsername || post.chatTitle} (${post.postUrl})`
      : `Парсинг из ${post.chatTitle || post.chatUsername}`,
    postText: finalText,
    channel: targetCh,
    channels: targetCh ? [targetCh] : [],
    messageFormat: resolvedFormat,
    attachmentType: (post.attachmentType === 'voice' ? 'audio' : post.attachmentType) as any,
    audioFormat: post.attachmentType === 'voice' ? 'voice' : 'audio',
    attachmentUrl: post.attachmentUrls[0] || post.coverImageUrl || '',
    attachmentUrls: post.attachmentUrls,
    inlineButtons: effectiveButtons,
    status: resolvedStatus,
    publishedAt: resolvedPublishedAt,
    publishToSocialFeed: allowSocial,
    publishToRss: allowRss,
    triggerSchedule: scheduleObj,
    styleMeta: {
      parsedFromWebhook: true,
      sourceChannel: sourceChannelVal,
      sourceChannelTitle: post.chatTitle,
      sourceMessageId: post.messageId,
      sourceUrl: post.postUrl,
      mediaGroupId: post.mediaGroupId || undefined,
      detectedFormat: post.detectedFormat,
      hasExpandableQuote: post.hasExpandableQuote,
      markdownContent: post.markdownText,
      coverImageUrl: post.coverImageUrl,
      mediaItems: post.mediaItems,
      slug,
      publishToRss: allowRss,
      suppressRawFromRss: Boolean(params.suppressRawFromRss)
    }
  });

  if (params.recordHistoryPublication && created?.id) {
    DB.addPublication({
      id: created.id,
      userId: cleanUserId,
      promptId: created.id,
      promptTitle: title,
      category: 'Парсинг Telegram',
      text: finalText,
      channel: targetCh || sourceChannelVal,
      status: true,
      statusType: 'published',
      publishedAt: resolvedPublishedAt || new Date().toISOString(),
      messageId: post.messageId || undefined,
      response: `Спарсено из ${sourceChannelVal || 'канала'} (оригинал)`,
      attachmentType: (post.attachmentType === 'voice' ? 'audio' : post.attachmentType) as any,
      audioFormat: post.attachmentType === 'voice' ? 'voice' : 'audio',
      attachmentUrl: post.attachmentUrls[0] || post.coverImageUrl || '',
      attachmentUrls: post.attachmentUrls,
      inlineButtons: effectiveButtons,
      messageFormat: resolvedFormat,
      triggerSchedule: scheduleObj,
      publishToSocialFeed: allowSocial,
      publishToRss: allowRss,
      skipPostsTable: true
    });
  }

  if (params.dedupKey && created?.id) {
    await linkSavedPostToSeenRecord(params.dedupKey, created.id, slug);
  }
  savePgDB();
  return created;
}
