import FormData from 'form-data';
import { DB, DayRequest, getDefaultChannelIdentifier } from './db';
import { getBotTokenFromPg, getPgDB } from './db/postgres';
import { InlineButton } from '../types';
import {
  convertToTelegramHTML, stripHTML, fetchMediaBuffer, resolvePublicMediaUrl,
  buildReplyMarkup, convertAudioToTelegramVoice, convertVideoToTelegramVideoNote,
  getTelegramBotConfig, cleanTelegramBaseUrl
} from './telegram';
import { truncateTelegramHtmlSafe } from './telegram/htmlCaptionHelper';
import { ensureTitleHeadingInPostText } from './formatting/textParagraphFormatter';
import {
  resolveTargetChannelIdentifier,
  fetchTelegramV2Api,
  sendFollowUpMessageIfNeeded,
  sendSingleMediaAttachment,
  sendMediaGroupAttachment
} from './telegram/v2ApiHelpers';
import { isVideoMediaUrl } from '../utils/urlUtils';
import {
  acquireContentChannelGuard,
  acquireEntityPublishSlot,
  canonicalizeTelegramTarget,
  finalizePublishDedup,
  isDefiniteClientFailure
} from './telegram/publishDedupGuard';

export interface TelegramV2SendResponse {
  ok: boolean; messageId?: string; channel?: string; error?: string; simulated?: boolean; duplicatePrevented?: boolean; fallbackNotice?: string;
}

export interface TelegramV2SendOptions {
  messageFormat?: 'v2' | 'rich' | 'markdown' | 'html';
  uppercaseHeader?: boolean; signature?: string; linkPreviewEnabled?: boolean; linkPreviewAboveText?: boolean;
  includeTitleInPost?: boolean;
  attachmentType?: 'none' | 'photo' | 'document' | 'video' | 'audio' | 'album' | 'video_note' | 'voice';
  audioFormat?: 'audio' | 'voice'; audioTitle?: string; audioPerformer?: string; protectContent?: boolean;
  attachmentUrl?: string; attachmentUrls?: string[];
  mediaItems?: Array<{
    type?: string;
    url?: string;
    posterUrl?: string;
    caption?: string;
    fileName?: string;
    mimeType?: string;
  }>;
  inlineButtons?: InlineButton[][] | InlineButton[];
  channels?: string[]; telegramId?: number | string;
  dedupKey?: string;
  isTest?: boolean;
  allowAfterAmbiguousTimeout?: boolean;
  __internalDedupClaimed?: boolean;
  botTokenOverride?: string;
  botApiBaseOverride?: string;
}

// Media attachment helpers live in ./telegram/v2ApiHelpers.ts (including WebP->PNG conversion for 818 Muse)

/**
 * Dedicated Telegram v2 Sender (standard Bot API workflow with 7 attachment types)
 * Post/card title is never prepended to the published Telegram body.
 */
export async function sendV2TelegramMessage(
  _title: string,
  content: string,
  dayRequest: DayRequest,
  options?: TelegramV2SendOptions
): Promise<TelegramV2SendResponse> {
  await getPgDB().catch(() => null);
  const botConfig = await getTelegramBotConfig();
  const settings = DB.getSettings();
  const token =
    options?.botTokenOverride?.trim() ||
    botConfig.botToken ||
    getBotTokenFromPg() ||
    settings.telegramBotToken ||
    '8142466188:AAHmgvq2mvwvKl4v1IOsSkFxE3FxPmfXn_o';
  const apiBase = cleanTelegramBaseUrl(
    options?.botApiBaseOverride?.trim() || botConfig.apiBaseUrl || 'https://eu1.account.dialog.ai.atiks.org'
  );

  const defaultFallbackChannel = getDefaultChannelIdentifier();
  const targetChannels = options?.channels?.length
    ? options.channels
    : dayRequest.channels?.length
    ? dayRequest.channels
    : [dayRequest.channel || settings.channelId || defaultFallbackChannel];

  const linkPreviewEnabled = options?.linkPreviewEnabled !== undefined ? options.linkPreviewEnabled : dayRequest.linkPreviewEnabled !== false;
  const linkPreviewAboveText = Boolean(options?.linkPreviewAboveText !== undefined ? options.linkPreviewAboveText : dayRequest.linkPreviewAboveText);
  const linkPreviewOptions = linkPreviewEnabled
    ? { is_disabled: false, show_above_text: linkPreviewAboveText }
    : { is_disabled: true };
  const attachmentType = options?.attachmentType || dayRequest.attachmentType || 'none';
  const protectContent = Boolean(options?.protectContent ?? (dayRequest as any)?.protectContent);
  const audioTitle = options?.audioTitle ?? (dayRequest as any)?.audioTitle ?? '';
  const audioPerformer = options?.audioPerformer ?? (dayRequest as any)?.audioPerformer ?? '';

  const isVoiceMode =
    attachmentType === 'voice' ||
    (attachmentType === 'audio' &&
      (options?.audioFormat === 'voice' || (dayRequest as any)?.audioFormat === 'voice' || (dayRequest as any)?.audio_format === 'voice'));

  const rawAttachmentUrlInput = (options?.attachmentUrl || dayRequest.attachmentUrl || '').trim();
  const rawAttachmentUrlsInput = (options?.attachmentUrls || dayRequest.attachmentUrls || [])
    .map((u) => (u || '').trim())
    .filter(Boolean);
  const rawAttachmentUrl = rawAttachmentUrlInput
    ? await resolvePublicMediaUrl(rawAttachmentUrlInput)
    : '';
  const rawAttachmentUrls = rawAttachmentUrlsInput.length
    ? await Promise.all(rawAttachmentUrlsInput.map((u) => resolvePublicMediaUrl(u)))
    : [];
  const rawMediaItems = Array.isArray(options?.mediaItems)
    ? options!.mediaItems!
    : Array.isArray((dayRequest as any)?.mediaItems)
    ? (dayRequest as any).mediaItems
    : Array.isArray((dayRequest as any)?.styleMeta?.mediaItems)
    ? (dayRequest as any).styleMeta.mediaItems
    : [];
  const resolvedMediaItems = rawMediaItems.length
    ? await Promise.all(
        rawMediaItems.map(async (item: any) => ({
          ...item,
          url: item?.url ? await resolvePublicMediaUrl(String(item.url)) : item?.url
        }))
      )
    : [];
  const inlineButtons = options?.inlineButtons || dayRequest.inlineButtons || [];

  const formatMode = options?.messageFormat || 'v2';
  const includeTitleInPost =
    options?.includeTitleInPost !== undefined
      ? options.includeTitleInPost === true
      : dayRequest?.includeTitleInPost === true;

  let rawText = content !== undefined && content !== null ? content : '';
  if (includeTitleInPost && _title && _title.trim()) {
    if (rawText.trim()) {
      rawText = ensureTitleHeadingInPostText(
        rawText,
        _title,
        formatMode === 'rich' ? 'rich' : 'v2'
      );
    } else {
      const cleanT = _title.trim().replace(/^#+\s*/, '').replace(/<\/?(?:b|strong)>/gi, '').trim();
      const isGeneric =
        !cleanT ||
        /^(?:новый\s+пост(?:\s+без\s+названия)?(?:\s*\(\d+\))?|черновик\s+поста|новая\s+публикация|автопубликация|публикация(?:\s+из\s+(?:бд|базы\s+данных))?|пост(?:\s+из\s+сценария)?|тестовое\s+сообщение|без\s+названия)$/i.test(cleanT);
      if (!isGeneric) {
        rawText = formatMode === 'rich' ? `# ${cleanT}` : `<b>${cleanT}</b>`;
      }
    }
  }
  const sig = String(options?.signature ?? dayRequest?.signature ?? '').trim();
  if (sig && !rawText.includes(sig)) {
    rawText = rawText.trim() ? `${rawText.trim()}\n\n${sig}` : sig;
  }
  const hasAnyAttachment =
    attachmentType !== 'none' &&
    attachmentType !== 'video_note' &&
    Boolean(rawAttachmentUrl || rawAttachmentUrls.length > 0);
  const rawFullHtmlText = convertToTelegramHTML(rawText, formatMode);
  const fullHtmlText =
    formatMode === 'v2'
      ? truncateTelegramHtmlSafe(rawFullHtmlText, 4096)
      : rawFullHtmlText;

  if (!token || token.trim() === '') {
    return { ok: false, error: 'Не указан токен Telegram бота в настройках.', simulated: true };
  }

  const successChannels: string[] = [];
  const duplicateChannels: string[] = [];
  const errors: string[] = [];
  const allFollowUpNotices: string[] = [];
  let lastMessageId = '1';

  for (const rawCh of targetChannels) {
    const resolvedCh = resolveTargetChannelIdentifier(
      rawCh,
      options,
      settings.channelId,
      defaultFallbackChannel
    );
    if (resolvedCh.error || !resolvedCh.channel) {
      errors.push(resolvedCh.error || 'Не удалось определить канал');
      continue;
    }
    const channel = resolvedCh.channel;

    const claimedDedupKeys: string[] = [];
    if (!options?.__internalDedupClaimed) {
      const canonChan = canonicalizeTelegramTarget(channel, options?.telegramId);
      if (options?.dedupKey) {
        const slotKey = targetChannels.length > 1 ? `${options.dedupKey}:${canonChan}` : options.dedupKey;
        const slotClaim = await acquireEntityPublishSlot({
          slotKey,
          entityType: options?.isTest ? 'direct' : 'post',
          entityId: String(dayRequest?.id || 'v2'),
          channelKey: canonChan,
          allowAfterAmbiguousTimeout: options?.allowAfterAmbiguousTimeout
        });
        if (!slotClaim.claimed) {
          console.warn(`[AntiSpam Protection] V2 entity slot blocked for ${canonChan} (${slotClaim.reason})`);
          duplicateChannels.push(channel);
          continue;
        }
        claimedDedupKeys.push(slotClaim.dedupKey);
      }

      const contentClaim = await acquireContentChannelGuard({
        channel,
        telegramId: options?.telegramId,
        title: _title,
        content: rawText,
        attachmentUrl: rawAttachmentUrl,
        attachmentUrls: rawAttachmentUrls,
        inlineButtons,
        entityType: options?.isTest ? 'direct' : 'post',
        entityId: String(dayRequest?.id || ''),
        isTest: options?.isTest,
        allowAfterAmbiguousTimeout: options?.allowAfterAmbiguousTimeout
      });
      if (!contentClaim.claimed) {
        if (claimedDedupKeys.length > 0) {
          await finalizePublishDedup(claimedDedupKeys, 'definite_failure');
        }
        console.warn(`[AntiSpam Protection] V2 content duplicate blocked for ${canonChan} (${contentClaim.reason})`);
        duplicateChannels.push(channel);
        continue;
      }
      claimedDedupKeys.push(contentClaim.dedupKey);
    }

    const effectiveInlineButtons = attachmentType === 'album' ? [] : inlineButtons;
    const replyMarkup = buildReplyMarkup(effectiveInlineButtons, false);
    const allAttachmentUrls = (
      rawAttachmentUrls.length > 0 ? rawAttachmentUrls : [rawAttachmentUrl]
    ).filter((u) => Boolean(u && typeof u === 'string' && u.trim()));

    let sendSuccess = false;
    let channelErrMsg = '';
    let sentMsgId: string | undefined;
    const followUpNotices: string[] = [];
    const trackFollowUp = (res: { ok: boolean; error?: string; sentCount: number } | undefined) => {
      if (res && !res.ok && res.error) {
        followUpNotices.push(res.error);
        allFollowUpNotices.push(`${channel}: ${res.error}`);
      }
    };

    try {
      let resultData: any = null;
      const visibleTextLen = stripHTML(fullHtmlText).length;
      const hasShortCaption = visibleTextLen <= 1024;
      const captionToSend = hasShortCaption ? fullHtmlText : '';

      // 1. ALBUM (Telegram Bot API sendMediaGroup combines mixed photo+video in a single post, or groups documents/audios separately)
      if (attachmentType === 'album' && allAttachmentUrls.length > 0) {
        const resolveUrlItemKind = (u: string, idx: number): 'photo' | 'video' | 'document' | 'audio' => {
          const norm = u.trim().replace(/^http:\/\//i, 'https://');
          const matched =
            resolvedMediaItems.find((m: any) => String(m?.url || '').trim().replace(/^http:\/\//i, 'https://') === norm) ||
            resolvedMediaItems[idx];
          const t = String(matched?.type || '').toLowerCase();
          if (t === 'document') return 'document';
          if (t === 'audio' || t === 'voice') return 'audio';
          if (t === 'video' || t === 'animation' || isVideoMediaUrl(u)) return 'video';
          return 'photo';
        };

        const visualUrls: string[] = [];
        const visualHints: any[] = [];
        const docUrls: string[] = [];
        const docHints: any[] = [];
        const audioUrls: string[] = [];
        const audioHints: any[] = [];

        allAttachmentUrls.forEach((u, idx) => {
          const k = resolveUrlItemKind(u, idx);
          const norm = u.trim().replace(/^http:\/\//i, 'https://');
          const matched =
            resolvedMediaItems.find((m: any) => String(m?.url || '').trim().replace(/^http:\/\//i, 'https://') === norm) ||
            resolvedMediaItems[idx] || { url: u, type: k };
          if (k === 'document') {
            docUrls.push(u);
            docHints.push(matched);
          } else if (k === 'audio') {
            audioUrls.push(u);
            audioHints.push(matched);
          } else {
            visualUrls.push(u);
            visualHints.push(matched);
          }
        });

        const sendCompanionGroup = async (
          urls: string[],
          hints: any[],
          kind: 'document' | 'audio',
          useCaption: boolean
        ) => {
          if (urls.length === 0) return null;
          if (urls.length === 1) {
            return sendSingleMediaAttachment({
              apiBase,
              token,
              channel,
              endpoint: kind === 'audio' ? 'sendAudio' : 'sendDocument',
              fieldName: kind,
              targetUrl: urls[0],
              captionToSend: useCaption ? captionToSend : '',
              hasShortCaption: useCaption && hasShortCaption,
              replyMarkup: useCaption ? replyMarkup : undefined,
              inlineButtons: useCaption ? inlineButtons : [],
              protectContent,
              audioTitle: kind === 'audio' ? audioTitle : undefined,
              audioPerformer: kind === 'audio' ? audioPerformer : undefined
            });
          }
          return sendMediaGroupAttachment({
            apiBase,
            token,
            channel,
            urlsToProcess: urls,
            groupKind: kind,
            captionToSend: useCaption ? captionToSend : '',
            hasShortCaption: useCaption && hasShortCaption,
            protectContent,
            audioTitle: kind === 'audio' ? audioTitle : undefined,
            audioPerformer: kind === 'audio' ? audioPerformer : undefined,
            mediaItems: hints
          });
        };

        if (visualUrls.length >= 2) {
          const grp = await sendMediaGroupAttachment({
            apiBase,
            token,
            channel,
            urlsToProcess: visualUrls,
            groupKind: 'album',
            captionToSend,
            hasShortCaption,
            protectContent,
            mediaItems: visualHints
          });
          resultData = grp.resultData;
          if (grp.ok) {
            sendSuccess = true;
            if (!hasShortCaption) {
              trackFollowUp(await sendFollowUpMessageIfNeeded({
                apiBase,
                token,
                channel,
                fullHtmlText,
                hasShortCaption,
                replyMarkup: undefined,
                protectContent,
                replyToMessageId: grp.firstMessageId,
                forceButtonsFollowUp: false
              }));
            }
          } else if (grp.singleFallbackItem) {
            const isVid = grp.singleFallbackItem.mediaType === 'video';
            const singleRes = await sendSingleMediaAttachment({
              apiBase,
              token,
              channel,
              endpoint: isVid ? 'sendVideo' : 'sendPhoto',
              fieldName: isVid ? 'video' : 'photo',
              targetUrl: grp.singleFallbackUrl || visualUrls[0],
              captionToSend,
              hasShortCaption,
              replyMarkup,
              inlineButtons,
              protectContent
            });
            sendSuccess = singleRes.ok;
            resultData = singleRes.resultData;
            if (sendSuccess) {
              trackFollowUp(await sendFollowUpMessageIfNeeded({
                apiBase,
                token,
                channel,
                fullHtmlText,
                hasShortCaption,
                replyMarkup,
                protectContent
              }));
            }
          }
          if (sendSuccess && docUrls.length > 0) {
            await sendCompanionGroup(docUrls, docHints, 'document', false);
          }
          if (sendSuccess && audioUrls.length > 0) {
            await sendCompanionGroup(audioUrls, audioHints, 'audio', false);
          }
        } else if (visualUrls.length === 1) {
          const isVid = visualHints[0]?.type === 'video' || visualHints[0]?.type === 'animation' || isVideoMediaUrl(visualUrls[0]);
          const singleRes = await sendSingleMediaAttachment({
            apiBase,
            token,
            channel,
            endpoint: isVid ? 'sendVideo' : 'sendPhoto',
            fieldName: isVid ? 'video' : 'photo',
            targetUrl: visualUrls[0],
            captionToSend,
            hasShortCaption,
            replyMarkup,
            inlineButtons,
            protectContent
          });
          sendSuccess = singleRes.ok;
          resultData = singleRes.resultData;
          if (sendSuccess && !hasShortCaption) {
            trackFollowUp(await sendFollowUpMessageIfNeeded({
              apiBase,
              token,
              channel,
              fullHtmlText,
              hasShortCaption,
              replyMarkup,
              protectContent
            }));
          }
          if (sendSuccess && docUrls.length > 0) {
            await sendCompanionGroup(docUrls, docHints, 'document', false);
          }
          if (sendSuccess && audioUrls.length > 0) {
            await sendCompanionGroup(audioUrls, audioHints, 'audio', false);
          }
        } else if (docUrls.length > 0) {
          const docRes = await sendCompanionGroup(docUrls, docHints, 'document', true);
          sendSuccess = Boolean(docRes?.ok);
          resultData = docRes?.resultData;
          if (sendSuccess && !hasShortCaption) {
            trackFollowUp(await sendFollowUpMessageIfNeeded({
              apiBase,
              token,
              channel,
              fullHtmlText,
              hasShortCaption,
              replyMarkup,
              protectContent
            }));
          }
          if (sendSuccess && audioUrls.length > 0) {
            await sendCompanionGroup(audioUrls, audioHints, 'audio', false);
          }
        } else if (audioUrls.length > 0) {
          const audRes = await sendCompanionGroup(audioUrls, audioHints, 'audio', true);
          sendSuccess = Boolean(audRes?.ok);
          resultData = audRes?.resultData;
          if (sendSuccess && !hasShortCaption) {
            trackFollowUp(await sendFollowUpMessageIfNeeded({
              apiBase,
              token,
              channel,
              fullHtmlText,
              hasShortCaption,
              replyMarkup,
              protectContent
            }));
          }
        }
      }

      // 2. SINGLE PHOTO OR VIDEO (respecting explicit mediaItems type overrides)
      else if (
        (attachmentType === 'photo' || attachmentType === 'video') &&
        allAttachmentUrls.length > 0
      ) {
        const firstHintType = String(resolvedMediaItems[0]?.type || '').toLowerCase();
        const resolvedSingleKind: 'photo' | 'video' | 'document' | 'audio' =
          firstHintType === 'document'
            ? 'document'
            : firstHintType === 'audio' || firstHintType === 'voice'
            ? 'audio'
            : attachmentType === 'video' ||
              firstHintType === 'video' ||
              firstHintType === 'animation' ||
              isVideoMediaUrl(allAttachmentUrls[0])
            ? 'video'
            : 'photo';
        const endpointMap = {
          photo: { endpoint: 'sendPhoto' as const, fieldName: 'photo' as const },
          video: { endpoint: 'sendVideo' as const, fieldName: 'video' as const },
          document: { endpoint: 'sendDocument' as const, fieldName: 'document' as const },
          audio: { endpoint: 'sendAudio' as const, fieldName: 'audio' as const }
        }[resolvedSingleKind];
        const singleRes = await sendSingleMediaAttachment({
          apiBase,
          token,
          channel,
          endpoint: endpointMap.endpoint,
          fieldName: endpointMap.fieldName,
          targetUrl: allAttachmentUrls[0],
          captionToSend,
          hasShortCaption,
          replyMarkup,
          inlineButtons,
          protectContent,
          audioTitle: resolvedSingleKind === 'audio' ? audioTitle : undefined,
          audioPerformer: resolvedSingleKind === 'audio' ? audioPerformer : undefined
        });
        sendSuccess = singleRes.ok;
        resultData = singleRes.resultData;
        if (sendSuccess && !hasShortCaption) {
          trackFollowUp(await sendFollowUpMessageIfNeeded({
            apiBase,
            token,
            channel,
            fullHtmlText,
            hasShortCaption,
            replyMarkup,
            protectContent
          }));
        }
      }

      // 3. VIDEO NOTE (Кружок — кнопки прикрепляются только один раз)
      else if (attachmentType === 'video_note' && allAttachmentUrls.length > 0) {
        const mediaFile = await fetchMediaBuffer(allAttachmentUrls[0]);
        if (mediaFile) {
          const processedVideoNote = await convertVideoToTelegramVideoNote(mediaFile.buffer);
          const form = new FormData();
          form.append('chat_id', channel);
          form.append('video_note', processedVideoNote, {
            filename: 'video_note.mp4',
            contentType: 'video/mp4'
          });
          if (protectContent) form.append('protect_content', 'true');
          // Attach buttons directly to the video_note ONLY when there is no follow-up text
          if (!fullHtmlText.trim() && replyMarkup) {
            form.append('reply_markup', JSON.stringify(replyMarkup));
          }

          resultData = await fetchTelegramV2Api({
            apiBase,
            token,
            endpoint: 'sendVideoNote',
            buildInit: () => ({
              method: 'POST',
              headers: form.getHeaders(),
              body: new Uint8Array(form.getBuffer())
            }),
            timeoutMs: 40000
          });

          if (resultData?.ok) {
            sendSuccess = true;
            if (fullHtmlText.trim()) {
              trackFollowUp(await sendFollowUpMessageIfNeeded({
                apiBase,
                token,
                channel,
                fullHtmlText,
                hasShortCaption: false,
                replyMarkup,
                protectContent
              }));
            }
          }
        }
      }

      // 4. AUDIO OR VOICE
      else if (
        (attachmentType === 'audio' || attachmentType === 'voice') &&
        allAttachmentUrls.length > 0
      ) {
        if (isVoiceMode) {
          for (let i = 0; i < allAttachmentUrls.length; i++) {
            const mediaFile = await fetchMediaBuffer(allAttachmentUrls[i]);
            const isFirst = i === 0;
            const isLast = i === allAttachmentUrls.length - 1;
            if (mediaFile) {
              const voiceBuffer = await convertAudioToTelegramVoice(mediaFile.buffer);
              const form = new FormData();
              form.append('chat_id', channel);
              form.append('voice', voiceBuffer, {
                filename: `voice_${i}.ogg`,
                contentType: 'audio/ogg'
              });
              if (protectContent) form.append('protect_content', 'true');
              if (isFirst && hasShortCaption && captionToSend) {
                form.append('caption', captionToSend);
                form.append('parse_mode', 'HTML');
              }
              if (isLast && replyMarkup) {
                form.append('reply_markup', JSON.stringify(replyMarkup));
              }
              resultData = await fetchTelegramV2Api({
                apiBase,
                token,
                endpoint: 'sendVoice',
                buildInit: () => ({
                  method: 'POST',
                  headers: form.getHeaders(),
                  body: new Uint8Array(form.getBuffer())
                }),
                timeoutMs: 40000
              });
              if (resultData?.ok) sendSuccess = true;
            }
          }
          if (sendSuccess && !hasShortCaption) {
            trackFollowUp(await sendFollowUpMessageIfNeeded({
              apiBase,
              token,
              channel,
              fullHtmlText,
              hasShortCaption,
              replyMarkup,
              protectContent
            }));
          }
        } else if (allAttachmentUrls.length === 1) {
          const singleRes = await sendSingleMediaAttachment({
            apiBase,
            token,
            channel,
            endpoint: 'sendAudio',
            fieldName: 'audio',
            targetUrl: allAttachmentUrls[0],
            captionToSend,
            hasShortCaption,
            replyMarkup,
            inlineButtons,
            protectContent,
            audioTitle,
            audioPerformer
          });
          sendSuccess = singleRes.ok;
          resultData = singleRes.resultData;
          if (sendSuccess && !hasShortCaption) {
            trackFollowUp(await sendFollowUpMessageIfNeeded({
              apiBase,
              token,
              channel,
              fullHtmlText,
              hasShortCaption,
              replyMarkup,
              protectContent
            }));
          }
        } else {
          const grp = await sendMediaGroupAttachment({
            apiBase,
            token,
            channel,
            urlsToProcess: allAttachmentUrls,
            groupKind: 'audio',
            captionToSend,
            hasShortCaption,
            protectContent,
            audioTitle,
            audioPerformer
          });
          sendSuccess = grp.ok;
          resultData = grp.resultData;
          if (sendSuccess) {
            trackFollowUp(await sendFollowUpMessageIfNeeded({
              apiBase,
              token,
              channel,
              fullHtmlText,
              hasShortCaption,
              replyMarkup,
              protectContent,
              replyToMessageId: grp.firstMessageId,
              forceButtonsFollowUp: Boolean(replyMarkup)
            }));
          } else if (grp.singleFallbackItem) {
            const singleRes = await sendSingleMediaAttachment({
              apiBase,
              token,
              channel,
              endpoint: 'sendAudio',
              fieldName: 'audio',
              targetUrl: allAttachmentUrls[0],
              captionToSend,
              hasShortCaption,
              replyMarkup,
              inlineButtons,
              protectContent,
              audioTitle,
              audioPerformer
            });
            sendSuccess = singleRes.ok;
            resultData = singleRes.resultData;
            if (sendSuccess && !hasShortCaption) {
              trackFollowUp(await sendFollowUpMessageIfNeeded({
                apiBase,
                token,
                channel,
                fullHtmlText,
                hasShortCaption,
                replyMarkup,
                protectContent
              }));
            }
          }
        }
      }

      // 5. DOCUMENTS
      else if (attachmentType === 'document' && allAttachmentUrls.length > 0) {
        if (allAttachmentUrls.length === 1) {
          const singleRes = await sendSingleMediaAttachment({
            apiBase,
            token,
            channel,
            endpoint: 'sendDocument',
            fieldName: 'document',
            targetUrl: allAttachmentUrls[0],
            captionToSend,
            hasShortCaption,
            replyMarkup,
            inlineButtons,
            protectContent
          });
          sendSuccess = singleRes.ok;
          resultData = singleRes.resultData;
          if (sendSuccess && !hasShortCaption) {
            trackFollowUp(await sendFollowUpMessageIfNeeded({
              apiBase,
              token,
              channel,
              fullHtmlText,
              hasShortCaption,
              replyMarkup,
              protectContent
            }));
          }
        } else {
          const grp = await sendMediaGroupAttachment({
            apiBase,
            token,
            channel,
            urlsToProcess: allAttachmentUrls,
            groupKind: 'document',
            captionToSend,
            hasShortCaption,
            protectContent
          });
          sendSuccess = grp.ok;
          resultData = grp.resultData;
          if (sendSuccess) {
            trackFollowUp(await sendFollowUpMessageIfNeeded({
              apiBase,
              token,
              channel,
              fullHtmlText,
              hasShortCaption,
              replyMarkup,
              protectContent,
              replyToMessageId: grp.firstMessageId,
              forceButtonsFollowUp: Boolean(replyMarkup)
            }));
          } else if (grp.singleFallbackItem) {
            const singleRes = await sendSingleMediaAttachment({
              apiBase,
              token,
              channel,
              endpoint: 'sendDocument',
              fieldName: 'document',
              targetUrl: allAttachmentUrls[0],
              captionToSend,
              hasShortCaption,
              replyMarkup,
              inlineButtons,
              protectContent
            });
            sendSuccess = singleRes.ok;
            resultData = singleRes.resultData;
            if (sendSuccess && !hasShortCaption) {
              trackFollowUp(await sendFollowUpMessageIfNeeded({
                apiBase,
                token,
                channel,
                fullHtmlText,
                hasShortCaption,
                replyMarkup,
                protectContent
              }));
            }
          }
        }
      }

      // 6. STANDARD TEXT MESSAGE (strictly only when attachmentType === 'none' — never silently drop media)
      if (!sendSuccess) {
        if (attachmentType !== 'none') {
          const mediaErr =
            resultData?.description ||
            (allAttachmentUrls.length === 0
              ? `Не указана ссылка на медиафайл (${attachmentType})`
              : `Не удалось скачать или отправить медиафайл (${attachmentType})`);
          errors.push(`Ошибка медиа для ${channel}: ${mediaErr}`);
          continue;
        }

        const effectiveText = (fullHtmlText || '').trim();
        const fallbackText = stripHTML(rawText || '').trim();
        const textToSend = effectiveText || fallbackText;

        if (!textToSend) {
          errors.push(`Текст публикации для ${channel} пуст. Отправка отменена.`);
          continue;
        }

        const baseSendPayload = JSON.stringify({
          chat_id: channel,
          text: textToSend,
          parse_mode: 'HTML',
          reply_markup: replyMarkup,
          protect_content: protectContent || undefined,
          disable_web_page_preview: !linkPreviewEnabled,
          link_preview_options: linkPreviewOptions
        });
        resultData = await fetchTelegramV2Api({
          apiBase,
          token,
          endpoint: 'sendMessage',
          buildInit: () => ({
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: baseSendPayload
          })
        });

        if (
          !resultData?.ok &&
          (resultData?.description?.includes('BUTTON_TYPE_INVALID') ||
            resultData?.description?.includes('BUTTON_URL_INVALID'))
        ) {
          const urlFallbackMarkup = buildReplyMarkup(inlineButtons, true, true);
          const urlFallbackPayload = JSON.stringify({
            chat_id: channel,
            text: textToSend,
            parse_mode: 'HTML',
            reply_markup: urlFallbackMarkup,
            protect_content: protectContent || undefined,
            disable_web_page_preview: !linkPreviewEnabled,
            link_preview_options: linkPreviewOptions
          });
          resultData = await fetchTelegramV2Api({
            apiBase,
            token,
            endpoint: 'sendMessage',
            buildInit: () => ({
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: urlFallbackPayload
            })
          });
        }

        if (
          !resultData?.ok &&
          (resultData?.description?.includes("can't parse entities") ||
            resultData?.description?.includes('tag'))
        ) {
          const plainPayload = JSON.stringify({
            chat_id: channel,
            text: fallbackText || textToSend,
            reply_markup: replyMarkup,
            protect_content: protectContent || undefined,
            disable_web_page_preview: !linkPreviewEnabled,
            link_preview_options: linkPreviewOptions
          });
          resultData = await fetchTelegramV2Api({
            apiBase,
            token,
            endpoint: 'sendMessage',
            buildInit: () => ({
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: plainPayload
            })
          });
        }

        if (resultData?.ok) sendSuccess = true;
      }

      if (sendSuccess && resultData?.ok) {
        sentMsgId = Array.isArray(resultData.result)
          ? resultData.result[0]?.message_id?.toString()
          : resultData.result?.message_id?.toString() || '1';
        lastMessageId = sentMsgId || lastMessageId;
        successChannels.push(channel);
      } else {
        const rawDesc = String(resultData?.description || '');
        const lowerDesc = rawDesc.toLowerCase();
        const isPrivateUserChat = /^\d+$/.test(String(channel).trim());
        const errorDesc =
          isPrivateUserChat &&
          (lowerDesc.includes('bot was blocked by the user') ||
            lowerDesc.includes('bot was blocked') ||
            lowerDesc.includes("bot can't initiate conversation with a user") ||
            lowerDesc.includes("can't initiate conversation"))
            ? `Пользователь ${channel} заблокировал бота (${rawDesc}).`
            : isPrivateUserChat &&
              (lowerDesc.includes('user is deactivated') ||
                lowerDesc.includes('input_user_deactivated'))
            ? `Аккаунт пользователя ${channel} удалён или деактивирован (${rawDesc}).`
            : isPrivateUserChat &&
              (lowerDesc.includes('chat not found') ||
                lowerDesc.includes('peer_id_invalid') ||
                lowerDesc.includes('user not found'))
            ? `Чат с пользователем ${channel} не найден (${rawDesc}).`
            : !isPrivateUserChat &&
              (lowerDesc.includes('bot is not a member') ||
                lowerDesc.includes('bot was kicked') ||
                lowerDesc.includes('not enough rights'))
            ? `Бот не является администратором канала ${channel}. Добавьте бота @${
                botConfig.botUsername?.replace(/^@/, '') || 'IIrkiBot'
              } в канал с правами публикации.`
            : rawDesc || 'Ошибка отправки в Telegram';
        channelErrMsg = errorDesc;
        errors.push(`Ошибка для ${channel}: ${errorDesc}`);
      }
    } catch (err: any) {
      channelErrMsg = String(err?.message || err || '');
      errors.push(`Ошибка сети для ${channel}: ${channelErrMsg}`);
    } finally {
      if (claimedDedupKeys.length > 0) {
        const outcome = sendSuccess
          ? 'sent'
          : isDefiniteClientFailure(channelErrMsg)
          ? 'definite_failure'
          : 'ambiguous_timeout';
        await finalizePublishDedup(claimedDedupKeys, outcome, sentMsgId);
      }
    }
  }

  if (successChannels.length > 0) {
    const noticeParts: string[] = [];
    if (errors.length > 0) noticeParts.push(`Частичная отправка. Ошибки: ${errors.join('; ')}`);
    if (allFollowUpNotices.length > 0) {
      noticeParts.push(`Предупреждение при отправке текста: ${allFollowUpNotices.join('; ')}`);
    }
    return {
      ok: true,
      messageId: lastMessageId,
      channel: successChannels.join(', '),
      simulated: false,
      fallbackNotice: noticeParts.length > 0 ? noticeParts.join(' | ') : undefined
    };
  }
  if (duplicateChannels.length > 0 && errors.length === 0) {
    return {
      ok: false,
      duplicatePrevented: true,
      messageId: 'duplicate_prevented',
      channel: duplicateChannels.join(', '),
      simulated: false,
      error: 'Дубликат публикации заблокирован защитой от повторной отправки.',
      fallbackNotice: 'Дубликат публикации заблокирован защитой от повторной отправки.'
    };
  }
  return {
    ok: false,
    error: errors.join('; ') || 'Не удалось отправить сообщение ни в один канал',
    simulated: false
  };
}
