import fs from 'fs';
import os from 'os';
import path from 'path';
import util from 'util';
import { execFile } from 'child_process';
import FormData from 'form-data';
import { DB } from '../db';
import type { TelegramV2SendOptions } from '../telegramV2';
import {
  buildReplyMarkup,
  fetchMediaBuffer,
  getTelegramBotConfig,
  resolvePublicUrl,
  stripHTML
} from '../telegram';
import { isVideoMediaUrl } from '../../utils/urlUtils';
import { fetchTelegramBotApi } from './apiEndpointFallback';
import { truncateTelegramHtmlSafe } from './htmlCaptionHelper';

const execFileAsync = util.promisify(execFile);

export function calcMediaUploadTimeoutMs(totalBytes: number): number {
  const mb = Math.max(0, Number(totalBytes) || 0) / (1024 * 1024);
  return Math.min(180000, Math.max(60000, 45000 + Math.ceil(mb * 8000)));
}

export type FetchedBufferItem = {
  buffer: Buffer;
  filename: string;
  contentType: string;
  mediaType: 'photo' | 'video' | 'audio' | 'document';
};

export function isWebpBufferOrMeta(buffer?: Buffer | null, contentType?: string, filename?: string): boolean {
  const ct = String(contentType || '').toLowerCase();
  const fn = String(filename || '').toLowerCase();
  if (ct.includes('webp') || fn.endsWith('.webp')) return true;
  if (buffer && buffer.length >= 12) {
    return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  }
  return false;
}

/**
 * Converts WebP image buffers into standard PNG for Telegram Bot API `sendPhoto`, `sendMediaGroup`,
 * and `/sendRichMessage` multipart uploads (since Function 818 Muse returns `image/webp`).
 */
export async function convertWebpToPngIfNeeded(
  buffer: Buffer,
  filename: string,
  contentType: string
): Promise<{ buffer: Buffer; filename: string; contentType: string; converted: boolean }> {
  if (!isWebpBufferOrMeta(buffer, contentType, filename)) {
    return { buffer, filename, contentType, converted: false };
  }

  const tmpDir = os.tmpdir();
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const inputPath = path.join(tmpDir, `webp_in_${id}.webp`);
  const outputPath = path.join(tmpDir, `webp_out_${id}.png`);

  try {
    await fs.promises.writeFile(inputPath, buffer);
    await execFileAsync('ffmpeg', ['-y', '-i', inputPath, '-frames:v', '1', outputPath], {
      timeout: 20000
    });
    if (fs.existsSync(outputPath)) {
      const pngBuffer = await fs.promises.readFile(outputPath);
      if (pngBuffer.length > 0) {
        const baseName = path.basename(filename || 'image.webp', path.extname(filename || 'image.webp')) || 'image';
        return {
          buffer: pngBuffer,
          filename: `${baseName}.png`,
          contentType: 'image/png',
          converted: true
        };
      }
    }
  } catch (err: any) {
    console.warn('[convertWebpToPngIfNeeded] ffmpeg conversion warning:', err?.message || err);
  } finally {
    try { if (fs.existsSync(inputPath)) await fs.promises.unlink(inputPath); } catch {}
    try { if (fs.existsSync(outputPath)) await fs.promises.unlink(outputPath); } catch {}
  }

  return { buffer, filename, contentType, converted: false };
}

export function resolveTargetChannelIdentifier(
  rawCh: string,
  options: TelegramV2SendOptions | undefined,
  channelIdFromSettings: string,
  defaultFallbackChannel: string
): { channel?: string; error?: string } {
  if (rawCh === 'bot_dm' || rawCh === '@bot_dm' || rawCh === 'direct_message') {
    const numericTgId = options?.telegramId || channelIdFromSettings;
    if (!numericTgId) {
      return { error: 'Не указан идентификатор Telegram для отправки в личные сообщения' };
    }
    return { channel: String(numericTgId) };
  }

  let channel = rawCh;
  const dbChannels = DB.getChannels() || [];
  const cleanTarget = String(channel || '').replace(/^@/, '').toLowerCase().trim();
  const found = dbChannels.find(
    (c: any) =>
      String(c.id || '').toLowerCase() === cleanTarget ||
      String(c.channelId || '').toLowerCase() === cleanTarget ||
      String(c.username || '').replace(/^@/, '').toLowerCase() === cleanTarget ||
      String(c.name || '').toLowerCase() === cleanTarget ||
      String(c.title || '').toLowerCase() === cleanTarget
  );

  if (found) {
    if (found.telegramId && /^-?\d+$/.test(String(found.telegramId))) {
      channel = String(found.telegramId);
    } else if (
      found.username &&
      /^[a-zA-Z0-9_]{4,32}$/.test(found.username.replace(/^@/, '').trim())
    ) {
      channel = `@${found.username.replace(/^@/, '').trim()}`;
    }
  }

  const isNumeric = /^-?\d+$/.test(String(channel).trim());
  const cleanUname = String(channel).replace(/^@/, '').trim();
  const isInternalDbId = /^ch_[a-z0-9]+$/i.test(cleanUname);
  const isValidUname = !isInternalDbId && /^[a-zA-Z0-9_]{4,32}$/.test(cleanUname);

  if (isNumeric) {
    return { channel: String(channel).trim() };
  }
  if (isValidUname) {
    return { channel: `@${cleanUname}` };
  }

  const softMatch = dbChannels.find(
    (c: any) =>
      (c.name && cleanTarget.includes(String(c.name).toLowerCase())) ||
      (c.title && cleanTarget.includes(String(c.title).toLowerCase()))
  );
  if (softMatch?.telegramId && /^-?\d+$/.test(String(softMatch.telegramId))) {
    return { channel: String(softMatch.telegramId) };
  }
  if (
    softMatch?.username &&
    /^[a-zA-Z0-9_]{4,32}$/.test(softMatch.username.replace(/^@/, '').trim())
  ) {
    return { channel: `@${softMatch.username.replace(/^@/, '').trim()}` };
  }
  return { channel: channelIdFromSettings || defaultFallbackChannel };
}

export async function fetchTelegramV2Api(params: {
  apiBase: string;
  token: string;
  endpoint: string;
  buildInit: () => RequestInit;
  timeoutMs?: number;
  proxyType?: string;
}): Promise<any> {
  let effectiveProxyType = params.proxyType;
  if (!effectiveProxyType) {
    try {
      const cfg = await getTelegramBotConfig();
      effectiveProxyType = cfg.proxyType;
    } catch {}
  }

  return fetchTelegramBotApi({
    primaryBase: params.apiBase,
    proxyType: effectiveProxyType,
    token: params.token,
    endpoint: params.endpoint,
    buildInit: params.buildInit,
    timeoutMs: params.timeoutMs ?? 25000
  });
}

const CHUNK_ALLOWED_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  'ins',
  's',
  'strike',
  'del',
  'a',
  'code',
  'pre',
  'blockquote',
  'tg-spoiler',
  'tg-emoji'
]);

/**
 * Splits arbitrarily long Telegram HTML into balanced chunks strictly within Telegram's 4096 visible char limit.
 * Open HTML tags at chunk boundaries are closed at the end of a chunk and reopened at the start of the next.
 */
export function splitTelegramHtmlIntoChunks(htmlText: string, maxVisibleChars = 3750): string[] {
  const input = String(htmlText || '').trim();
  if (!input) return [];
  const safeMax = Math.max(400, Math.min(3950, maxVisibleChars));
  if (stripHTML(input).length <= safeMax && input.length <= 4050) {
    return [input];
  }

  const chunks: string[] = [];
  let cursor = 0;
  let carryOpenTags: Array<{ name: string; fullOpen: string }> = [];

  while (cursor < input.length) {
    const prefix = carryOpenTags.map((t) => t.fullOpen).join('');
    let stack: Array<{ name: string; fullOpen: string }> = [...carryOpenTags];
    let visibleCount = 0;
    let i = cursor;
    let bestParaCut = -1;
    let bestLineCut = -1;
    let bestSpaceCut = -1;
    let bestParaStack: Array<{ name: string; fullOpen: string }> = [];
    let bestLineStack: Array<{ name: string; fullOpen: string }> = [];
    let bestSpaceStack: Array<{ name: string; fullOpen: string }> = [];
    let hardCut = -1;
    let hardStack: Array<{ name: string; fullOpen: string }> = [];

    while (i < input.length) {
      if (input[i] === '<') {
        const closeIdx = input.indexOf('>', i);
        if (closeIdx !== -1) {
          const fullTag = input.slice(i, closeIdx + 1);
          const rawTag = input.slice(i + 1, closeIdx).trim();
          const isClosing = rawTag.startsWith('/');
          const tagNameMatch = rawTag.replace(/^\/+/, '').match(/^([a-zA-Z0-9-]+)/);
          const tagName = tagNameMatch ? tagNameMatch[1].toLowerCase() : '';
          if (tagName && CHUNK_ALLOWED_TAGS.has(tagName)) {
            if (isClosing) {
              for (let s = stack.length - 1; s >= 0; s--) {
                if (stack[s].name === tagName) {
                  stack.splice(s, 1);
                  break;
                }
              }
            } else if (!rawTag.endsWith('/')) {
              stack.push({ name: tagName, fullOpen: fullTag });
            }
          }
          i = closeIdx + 1;
          hardCut = i;
          hardStack = [...stack];
          continue;
        }
      }

      if (input[i] === '&') {
        const semiIdx = input.indexOf(';', i);
        if (semiIdx !== -1 && semiIdx - i <= 10) {
          if (visibleCount + 1 > safeMax) break;
          visibleCount += 1;
          i = semiIdx + 1;
          hardCut = i;
          hardStack = [...stack];
          continue;
        }
      }

      if (visibleCount + 1 > safeMax) break;
      const ch = input[i];
      visibleCount += 1;
      i += 1;
      hardCut = i;
      hardStack = [...stack];

      if (ch === '\n' && input[i - 2] === '\n') {
        bestParaCut = i;
        bestParaStack = [...stack];
      } else if (ch === '\n') {
        bestLineCut = i;
        bestLineStack = [...stack];
      } else if (ch === ' ' || ch === '\t') {
        bestSpaceCut = i;
        bestSpaceStack = [...stack];
      }
    }

    if (i >= input.length) {
      const tail = (prefix + input.slice(cursor)).trim();
      if (tail) chunks.push(tail);
      break;
    }

    const usePara = bestParaCut > cursor && visibleCount >= Math.floor(safeMax * 0.45);
    const useLine = !usePara && bestLineCut > cursor && visibleCount >= Math.floor(safeMax * 0.45);
    const useSpace = !usePara && !useLine && bestSpaceCut > cursor;
    const cutEnd = usePara
      ? bestParaCut
      : useLine
      ? bestLineCut
      : useSpace
      ? bestSpaceCut
      : Math.max(cursor + 1, hardCut);
    const cutStack = usePara
      ? bestParaStack
      : useLine
      ? bestLineStack
      : useSpace
      ? bestSpaceStack
      : hardStack;

    const rawSlice = input.slice(cursor, cutEnd).replace(/\s+$/, '');
    const closingTags = cutStack
      .slice()
      .reverse()
      .map((t) => `</${t.name}>`)
      .join('');
    let chunkHtml = `${prefix}${rawSlice}${closingTags}`.trim();
    if (stripHTML(chunkHtml).length > 4096) {
      chunkHtml = truncateTelegramHtmlSafe(chunkHtml, 4096);
    }
    if (chunkHtml) chunks.push(chunkHtml);

    carryOpenTags = cutStack;
    cursor = cutEnd;
    while (cursor < input.length && (input[cursor] === '\n' || input[cursor] === ' ')) {
      cursor += 1;
    }
  }

  return chunks;
}

export async function sendFollowUpMessageIfNeeded(params: {
  apiBase: string;
  token: string;
  channel: string;
  fullHtmlText: string;
  hasShortCaption: boolean;
  replyMarkup: any;
  protectContent: boolean;
  replyToMessageId?: number;
  forceButtonsFollowUp?: boolean;
}): Promise<{ ok: boolean; error?: string; sentCount: number }> {
  const {
    apiBase,
    token,
    channel,
    fullHtmlText,
    hasShortCaption,
    replyMarkup,
    protectContent,
    replyToMessageId,
    forceButtonsFollowUp
  } = params;
  const shouldSendButtonsOnly = hasShortCaption && Boolean(forceButtonsFollowUp) && Boolean(replyMarkup);
  if (hasShortCaption && !shouldSendButtonsOnly) {
    return { ok: true, sentCount: 0 };
  }

  const chunks = shouldSendButtonsOnly
    ? ['🔗 Подробнее:']
    : splitTelegramHtmlIntoChunks(fullHtmlText || 'Подробнее:', 3750);
  if (chunks.length === 0) {
    return { ok: true, sentCount: 0 };
  }

  let sentCount = 0;
  let lastError: string | undefined;

  for (let idx = 0; idx < chunks.length; idx++) {
    const chunkText = chunks[idx];
    const isFirst = idx === 0;
    const isLast = idx === chunks.length - 1;
    const payload: Record<string, any> = {
      chat_id: channel,
      text: chunkText,
      parse_mode: 'HTML',
      protect_content: protectContent || undefined
    };
    if (isLast && replyMarkup) {
      payload.reply_markup = replyMarkup;
    }
    if (shouldSendButtonsOnly || (isFirst && replyToMessageId && Number.isFinite(replyToMessageId))) {
      if (shouldSendButtonsOnly) payload.disable_notification = true;
      if (isFirst && replyToMessageId && Number.isFinite(replyToMessageId)) {
        payload.reply_to_message_id = replyToMessageId;
      }
    }

    try {
      let res = await fetchTelegramV2Api({
        apiBase,
        token,
        endpoint: 'sendMessage',
        buildInit: () => ({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        })
      });

      if (
        !res?.ok &&
        (String(res?.description || '').includes("can't parse entities") ||
          String(res?.description || '').includes('tag'))
      ) {
        const plainChunk = stripHTML(chunkText).slice(0, 4096) || chunkText.slice(0, 4096);
        const plainPayload = {
          chat_id: channel,
          text: plainChunk,
          ...(isLast && replyMarkup ? { reply_markup: replyMarkup } : {}),
          ...(protectContent ? { protect_content: true } : {}),
          ...(isFirst && replyToMessageId && Number.isFinite(replyToMessageId)
            ? { reply_to_message_id: replyToMessageId }
            : {})
        };
        res = await fetchTelegramV2Api({
          apiBase,
          token,
          endpoint: 'sendMessage',
          buildInit: () => ({
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(plainPayload)
          })
        });
      }

      if (res?.ok) {
        sentCount += 1;
      } else {
        lastError = String(res?.description || 'Telegram sendMessage rejected follow-up chunk');
        console.warn(`[sendFollowUpMessageIfNeeded] Chunk ${idx + 1}/${chunks.length} failed for ${channel}: ${lastError}`);
      }
    } catch (err: any) {
      lastError = err?.message || 'Network error while sending follow-up text';
      console.warn(`[sendFollowUpMessageIfNeeded] Exception on chunk ${idx + 1}/${chunks.length}:`, lastError);
    }
  }

  return {
    ok: sentCount > 0 && !lastError,
    error: lastError,
    sentCount
  };
}

export async function sendSingleMediaAttachment(params: {
  apiBase: string;
  token: string;
  channel: string;
  endpoint: 'sendPhoto' | 'sendVideo' | 'sendAudio' | 'sendDocument';
  fieldName: 'photo' | 'video' | 'audio' | 'document';
  targetUrl: string;
  captionToSend: string;
  hasShortCaption: boolean;
  replyMarkup: any;
  inlineButtons: any;
  protectContent: boolean;
  audioTitle?: string;
  audioPerformer?: string;
}): Promise<{ ok: boolean; resultData: any }> {
  const {
    apiBase,
    token,
    channel,
    endpoint,
    fieldName,
    targetUrl,
    captionToSend,
    hasShortCaption,
    replyMarkup,
    inlineButtons,
    protectContent,
    audioTitle,
    audioPerformer
  } = params;

  let resultData: any = null;
  let mediaFile = await fetchMediaBuffer(targetUrl);

  if (mediaFile && endpoint === 'sendPhoto') {
    const converted = await convertWebpToPngIfNeeded(
      mediaFile.buffer,
      mediaFile.filename,
      mediaFile.contentType
    );
    mediaFile = {
      ...mediaFile,
      buffer: converted.buffer,
      filename: converted.filename,
      contentType: converted.contentType
    };
  }

  const buildSingleForm = (captionVal: string, parseHtml: boolean, markupVal: any) => {
    const form = new FormData();
    form.append('chat_id', channel);
    if (mediaFile) {
      form.append(fieldName, mediaFile.buffer, {
        filename: mediaFile.filename,
        contentType: mediaFile.contentType
      });
    }
    if (captionVal) {
      form.append('caption', captionVal);
      if (parseHtml) form.append('parse_mode', 'HTML');
    }
    if (fieldName === 'audio') {
      if (audioTitle?.trim()) form.append('title', audioTitle.trim());
      if (audioPerformer?.trim()) form.append('performer', audioPerformer.trim());
    }
    if (protectContent) {
      form.append('protect_content', 'true');
    }
    if (markupVal && (hasShortCaption || fieldName === 'audio' || fieldName === 'document')) {
      form.append('reply_markup', JSON.stringify(markupVal));
    }
    return form;
  };

  if (mediaFile) {
    const uploadTimeoutMs = calcMediaUploadTimeoutMs(mediaFile.buffer.length);
    const buildBody = (capVal: string, parseHtml: boolean, markupVal: any) => () => {
      const form = buildSingleForm(capVal, parseHtml, markupVal);
      return {
        method: 'POST',
        headers: form.getHeaders(),
        body: new Uint8Array(form.getBuffer())
      };
    };

    resultData = await fetchTelegramV2Api({
      apiBase,
      token,
      endpoint,
      buildInit: buildBody(captionToSend, Boolean(captionToSend), replyMarkup),
      timeoutMs: uploadTimeoutMs
    });

    if (
      !resultData?.ok &&
      resultData?.description?.includes('MEDIA_CAPTION_TOO_LONG') &&
      captionToSend
    ) {
      const compactPlainCaption = stripHTML(captionToSend).slice(0, 1020).trim();
      resultData = await fetchTelegramV2Api({
        apiBase,
        token,
        endpoint,
        buildInit: buildBody(compactPlainCaption, false, replyMarkup),
        timeoutMs: uploadTimeoutMs
      });
    }

    if (
      !resultData?.ok &&
      (resultData?.description?.includes('BUTTON_TYPE_INVALID') ||
        resultData?.description?.includes('BUTTON_URL_INVALID'))
    ) {
      const fallbackMarkup = buildReplyMarkup(inlineButtons, true, true);
      resultData = await fetchTelegramV2Api({
        apiBase,
        token,
        endpoint,
        buildInit: buildBody(captionToSend, Boolean(captionToSend), fallbackMarkup),
        timeoutMs: uploadTimeoutMs
      });
    }

    if (
      !resultData?.ok &&
      resultData?.description &&
      (resultData.description.includes('entities') ||
        resultData.description.includes('tag') ||
        resultData.description.includes('HTML'))
    ) {
      resultData = await fetchTelegramV2Api({
        apiBase,
        token,
        endpoint,
        buildInit: buildBody(stripHTML(captionToSend), false, replyMarkup),
        timeoutMs: uploadTimeoutMs
      });
    }

    if (resultData?.ok) {
      return { ok: true, resultData };
    }
  }

  const publicUrl = await resolvePublicUrl(targetUrl);
  if (
    publicUrl &&
    (publicUrl.startsWith('http://') || publicUrl.startsWith('https://')) &&
    !(endpoint === 'sendPhoto' && /\.webp(\?|$)/i.test(publicUrl))
  ) {
    try {
      const payload: Record<string, any> = {
        chat_id: channel,
        [fieldName]: publicUrl,
        caption: captionToSend || undefined,
        parse_mode: captionToSend ? 'HTML' : undefined,
        protect_content: protectContent || undefined,
        reply_markup:
          hasShortCaption || fieldName === 'audio' || fieldName === 'document'
            ? replyMarkup
            : undefined
      };
      if (fieldName === 'audio') {
        if (audioTitle?.trim()) payload.title = audioTitle.trim();
        if (audioPerformer?.trim()) payload.performer = audioPerformer.trim();
      }
      const payloadStr = JSON.stringify(payload);
      resultData = await fetchTelegramV2Api({
        apiBase,
        token,
        endpoint,
        buildInit: () => ({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payloadStr
        }),
        timeoutMs: 60000
      });
      if (resultData?.ok) {
        return { ok: true, resultData };
      }
    } catch {}
  }

  return { ok: false, resultData };
}

export type MediaItemHint = {
  type?: string;
  url?: string;
  fileName?: string;
  mimeType?: string;
  caption?: string;
};

function normalizeMediaHintUrl(raw?: string | null): string {
  return String(raw || '').trim().replace(/^http:\/\//i, 'https://');
}

function resolveHintTypeForUrl(
  url: string,
  idx: number,
  mediaItems?: MediaItemHint[]
): 'photo' | 'video' | 'audio' | 'document' | undefined {
  if (!Array.isArray(mediaItems) || mediaItems.length === 0) return undefined;
  const norm = normalizeMediaHintUrl(url);
  const byUrl = mediaItems.find((m) => normalizeMediaHintUrl(m?.url) === norm);
  const hint = byUrl || mediaItems[idx];
  const rawType = String(hint?.type || '').toLowerCase().trim();
  if (rawType === 'video' || rawType === 'animation') return 'video';
  if (rawType === 'audio' || rawType === 'voice') return 'audio';
  if (rawType === 'document') return 'document';
  if (rawType === 'photo') return 'photo';
  return undefined;
}

export async function sendMediaGroupAttachment(params: {
  apiBase: string;
  token: string;
  channel: string;
  urlsToProcess: string[];
  groupKind: 'album' | 'audio' | 'document';
  captionToSend: string;
  hasShortCaption: boolean;
  protectContent: boolean;
  audioTitle?: string;
  audioPerformer?: string;
  mediaItems?: MediaItemHint[];
}): Promise<{
  ok: boolean;
  resultData: any;
  firstMessageId?: number;
  singleFallbackItem?: FetchedBufferItem;
  singleFallbackUrl?: string;
}> {
  const {
    apiBase,
    token,
    channel,
    urlsToProcess,
    groupKind,
    captionToSend,
    hasShortCaption,
    protectContent,
    audioTitle,
    audioPerformer,
    mediaItems
  } = params;

  const targetSlice = urlsToProcess.slice(0, 10);
  const fetchWithRetry = async (u: string): Promise<FetchedBufferItem | null> => {
    const first = await fetchMediaBuffer(u);
    if (first) return first;
    await new Promise((r) => setTimeout(r, 900));
    return fetchMediaBuffer(u);
  };

  const mediaBuffers = await Promise.all(
    targetSlice.map(async (u, idx) => {
      const bufItem = await fetchWithRetry(u);
      if (!bufItem) return null;
      return { bufItem, url: u, origIdx: idx };
    })
  );
  const rawValidBuffers = mediaBuffers.filter(
    (b): b is { bufItem: FetchedBufferItem; url: string; origIdx: number } => b !== null
  );
  const validBuffers: Array<FetchedBufferItem & { sourceUrl: string; origIdx: number }> = await Promise.all(
    rawValidBuffers.map(async ({ bufItem, url, origIdx }) => {
      const hintType = resolveHintTypeForUrl(url, origIdx, mediaItems);
      const effectiveMediaType =
        bufItem.mediaType === 'video' || bufItem.mediaType === 'audio'
          ? bufItem.mediaType
          : hintType || bufItem.mediaType;
      if (groupKind === 'album' && effectiveMediaType !== 'video') {
        const converted = await convertWebpToPngIfNeeded(
          bufItem.buffer,
          bufItem.filename,
          bufItem.contentType
        );
        return {
          ...bufItem,
          mediaType: effectiveMediaType,
          buffer: converted.buffer,
          filename: converted.filename,
          contentType: converted.contentType,
          sourceUrl: url,
          origIdx
        };
      }
      return {
        ...bufItem,
        mediaType: effectiveMediaType,
        sourceUrl: url,
        origIdx
      };
    })
  );

  if (validBuffers.length === 1) {
    return {
      ok: false,
      resultData: null,
      singleFallbackItem: validBuffers[0],
      singleFallbackUrl: validBuffers[0].sourceUrl
    };
  }

  let resultData: any = null;
  if (validBuffers.length >= 2) {
    const buildGroupForm = (plainOnly: boolean) => {
      const form = new FormData();
      form.append('chat_id', channel);
      if (protectContent) form.append('protect_content', 'true');

      const mediaArray = validBuffers.map((item, idx) => {
        const fieldName = `${groupKind}_${idx}`;
        const hintType = resolveHintTypeForUrl(item.sourceUrl, item.origIdx, mediaItems);
        const isVideo =
          groupKind === 'album' &&
          (item.mediaType === 'video' ||
            hintType === 'video' ||
            Boolean(item.filename.match(/\.(mp4|mov|avi|webm|m4v|mkv)$/i)) ||
            item.contentType.includes('video') ||
            isVideoMediaUrl(item.sourceUrl));
        const itemType =
          groupKind === 'audio'
            ? 'audio'
            : groupKind === 'document'
            ? 'document'
            : isVideo
            ? 'video'
            : 'photo';

        const safeName =
          item.filename ||
          (itemType === 'audio'
            ? `track_${idx + 1}.mp3`
            : itemType === 'document'
            ? `document_${idx + 1}.bin`
            : `media_${idx}.${isVideo ? 'mp4' : 'jpg'}`);

        const mimeType =
          itemType === 'audio'
            ? item.contentType?.includes('audio')
              ? item.contentType
              : 'audio/mpeg'
            : itemType === 'document'
            ? item.contentType || 'application/octet-stream'
            : isVideo
            ? item.contentType.includes('video')
              ? item.contentType
              : 'video/mp4'
            : item.contentType.startsWith('image/')
            ? item.contentType
            : 'image/jpeg';

        form.append(fieldName, item.buffer, { filename: safeName, contentType: mimeType });
        const entry: Record<string, any> = {
          type: itemType,
          media: `attach://${fieldName}`,
          caption:
            idx === 0 && hasShortCaption && captionToSend
              ? plainOnly
                ? stripHTML(captionToSend)
                : captionToSend
              : undefined,
          parse_mode: idx === 0 && hasShortCaption && captionToSend && !plainOnly ? 'HTML' : undefined
        };
        if (itemType === 'audio') {
          if (audioTitle?.trim()) {
            entry.title = validBuffers.length > 1 ? `${audioTitle.trim()} (${idx + 1})` : audioTitle.trim();
          }
          if (audioPerformer?.trim()) entry.performer = audioPerformer.trim();
        }
        return entry;
      });

      form.append('media', JSON.stringify(mediaArray));
      return form;
    };

    const totalGroupBytes = validBuffers.reduce((acc, item) => acc + item.buffer.length, 0);
    const groupUploadTimeoutMs = calcMediaUploadTimeoutMs(totalGroupBytes);

    resultData = await fetchTelegramV2Api({
      apiBase,
      token,
      endpoint: 'sendMediaGroup',
      buildInit: () => {
        const form = buildGroupForm(false);
        return {
          method: 'POST',
          headers: form.getHeaders(),
          body: new Uint8Array(form.getBuffer())
        };
      },
      timeoutMs: groupUploadTimeoutMs
    });

    if (
      !resultData?.ok &&
      resultData?.description &&
      (resultData.description.includes('entities') ||
        resultData.description.includes('tag') ||
        resultData.description.includes('HTML'))
    ) {
      resultData = await fetchTelegramV2Api({
        apiBase,
        token,
        endpoint: 'sendMediaGroup',
        buildInit: () => {
          const retryForm = buildGroupForm(true);
          return {
            method: 'POST',
            headers: retryForm.getHeaders(),
            body: new Uint8Array(retryForm.getBuffer())
          };
        },
        timeoutMs: groupUploadTimeoutMs
      });
    }

    if (resultData?.ok) {
      const firstMessageId = Array.isArray(resultData.result)
        ? Number(resultData.result[0]?.message_id) || undefined
        : undefined;
      return { ok: true, resultData, firstMessageId };
    }
  }

  const resolvedUrls = (await Promise.all(targetSlice.map((u) => resolvePublicUrl(u))))
    .map((resolved, idx) => ({ resolved, origUrl: targetSlice[idx], origIdx: idx }))
    .filter((entry) => entry.resolved && (entry.resolved.startsWith('http://') || entry.resolved.startsWith('https://')));
  if (resolvedUrls.length >= 2) {
    try {
      const mediaArray = resolvedUrls.slice(0, 10).map((entry, idx) => {
        const hintType = resolveHintTypeForUrl(entry.origUrl, entry.origIdx, mediaItems);
        const itemType =
          groupKind === 'audio'
            ? 'audio'
            : groupKind === 'document'
            ? 'document'
            : hintType === 'video' || isVideoMediaUrl(entry.resolved)
            ? 'video'
            : 'photo';
        return {
          type: itemType,
          media: entry.resolved,
          caption: idx === 0 && hasShortCaption ? captionToSend : undefined,
          parse_mode: idx === 0 && hasShortCaption && captionToSend ? 'HTML' : undefined,
          ...(itemType === 'audio' && audioTitle?.trim() ? { title: audioTitle.trim() } : {}),
          ...(itemType === 'audio' && audioPerformer?.trim()
            ? { performer: audioPerformer.trim() }
            : {})
        };
      });
      const grpBodyStr = JSON.stringify({
        chat_id: channel,
        media: mediaArray,
        protect_content: protectContent || undefined
      });
      resultData = await fetchTelegramV2Api({
        apiBase,
        token,
        endpoint: 'sendMediaGroup',
        buildInit: () => ({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: grpBodyStr
        }),
        timeoutMs: 60000
      });
      if (resultData?.ok) {
        const firstMessageId = Array.isArray(resultData.result)
          ? Number(resultData.result[0]?.message_id) || undefined
          : undefined;
        return { ok: true, resultData, firstMessageId };
      }
    } catch {}
  }

  return { ok: false, resultData };
}
