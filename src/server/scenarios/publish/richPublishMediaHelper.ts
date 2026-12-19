import { normalizeProTalkMediaUrl } from '../../../constants/proTalkStorage';
import { ScenarioRichPart } from '../../../types';
import { hasTitleOrHeadingInBody } from '../../../utils/formatting/postTitleAndTagHelpers';
import { repairHyperlinksAndLinks } from '../../../utils/formatting/hyperlinkIntegrity';
import { isVideoMediaUrl } from '../../../utils/urlUtils';
import { prepareRichMarkdown } from '../../telegramRich';
import { embedGeneratedImagesIntoRichMarkdown } from '../scenarioAiHelpers';

export function assembleRichPartsIntoMessage(params: {
  title?: string;
  parts: ScenarioRichPart[];
  fallbackText?: string;
  includeTitle?: boolean;
  includePartHeadings?: boolean;
  headingLevel?: 'h1' | 'h2' | 'h3';
  separator?: 'blank_line' | 'blank' | 'divider' | 'line' | 'space' | 'none';
  signature?: string;
  attachSignature?: boolean;
  coverUrl?: string;
}): string {
  const { parts } = params;
  const isCompactSep = params.separator === 'none' || params.separator === 'space';

  const cleanRichLinks = (raw: string) => {
    const normalizedSrc = String(raw || '').replace(
      /(^|\n)(?:Источник|Ссылка|Подробнее):\s*(https?:\/\/[^\s<>()"'\]]+)/gi,
      '$1[Источник]($2)'
    );
    return repairHyperlinksAndLinks(normalizedSrc, normalizedSrc, 'rich');
  };

  if (!Array.isArray(parts) || parts.length === 0) {
    let base = params.fallbackText || '';
    if (params.includeTitle && params.title && !hasTitleOrHeadingInBody(base, params.title)) {
      base = `# ${params.title.trim()}\n\n${base}`.trim();
    }
    if (params.attachSignature && params.signature?.trim()) {
      base = `${base}\n\n${params.signature.trim()}`.trim();
    }
    return prepareRichMarkdown(cleanRichLinks(base), {
      attachmentUrl: params.coverUrl,
      preserveCompactSpacing: isCompactSep
    }).slice(0, 32000);
  }

  const hPrefix =
    params.headingLevel === 'h1' ? '#' : params.headingLevel === 'h3' ? '###' : '##';
  const blocks: string[] = [];

  const firstPartProbe = [parts[0]?.heading ? `# ${parts[0].heading}` : '', parts[0]?.text || '']
    .filter(Boolean)
    .join('\n');
  if (params.includeTitle !== false && params.title?.trim() && !hasTitleOrHeadingInBody(firstPartProbe, params.title)) {
    blocks.push(`# ${params.title.trim().replace(/^#+\s*/, '')}`);
  }

  const buildVisualTag = (part: ScenarioRichPart): string => {
    const urls = (part.imageUrls || [])
      .map((u) => normalizeProTalkMediaUrl(String(u || '').trim()))
      .filter(Boolean);
    if (urls.length === 0 || part.visualType === 'none') return '';
    if (part.visualType === 'slideshow' && urls.length >= 2) {
      return `<tg-slideshow>\n${urls.map((u) => `![](${u})`).join('\n')}\n</tg-slideshow>`;
    }
    if (part.visualType === 'collage' && urls.length >= 2) {
      return `<tg-collage>\n${urls.map((u) => `![](${u})`).join('\n')}\n</tg-collage>`;
    }
    return `![](${urls[0]})`;
  };

  const allowHeadings = params.includePartHeadings !== false;

  parts.forEach((part) => {
    const cleanHeadingText = part.heading?.trim()
      ? part.heading.trim().replace(/^#+\s*/, '')
      : '';
    const headingLine = allowHeadings && cleanHeadingText ? `${hPrefix} ${cleanHeadingText}` : '';
    const visualBlock = buildVisualTag(part);
    let bodyText = String(part.text || '').trim();

    if (!allowHeadings) {
      bodyText = bodyText.replace(/^#{1,4}\s+[^\n]+\n*/gm, '').trim();
    } else if (cleanHeadingText) {
      const escaped = cleanHeadingText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      bodyText = bodyText
        .replace(new RegExp(`^(?:#{1,4}\\s+|\\*\\*)?${escaped}(?:\\*\\*)?\\s*\\n*`, 'i'), '')
        .trim();
    }

    const pos = part.visualPosition || 'after_heading';
    const sub: string[] = [];
    if (pos === 'before_heading' || pos === 'before_text') {
      if (visualBlock) sub.push(visualBlock);
      if (headingLine) sub.push(headingLine);
      if (bodyText) sub.push(bodyText);
    } else if (pos === 'after_text') {
      if (headingLine) sub.push(headingLine);
      if (bodyText) sub.push(bodyText);
      if (visualBlock) sub.push(visualBlock);
    } else {
      if (headingLine) sub.push(headingLine);
      if (visualBlock) sub.push(visualBlock);
      if (bodyText) sub.push(bodyText);
    }

    const joined = sub.filter(Boolean).join('\n\n');
    if (joined) blocks.push(joined);
  });

  const sep =
    params.separator === 'divider' || params.separator === 'line'
      ? '\n\n---\n\n'
      : isCompactSep
      ? '\n'
      : '\n\n';
  let combined = blocks.join(sep);

  if (params.attachSignature && params.signature?.trim()) {
    combined = `${combined}\n\n${params.signature.trim()}`.trim();
  }

  return prepareRichMarkdown(cleanRichLinks(combined), {
    attachmentUrl: params.coverUrl && !combined.includes(params.coverUrl) ? params.coverUrl : undefined,
    preserveCompactSpacing: isCompactSep
  }).slice(0, 32000);
}

export function resolvePublishMediaAndRichText(params: {
  activeFormat: 'v2' | 'rich';
  effectiveConfig: Record<string, any>;
  runningContext: Record<string, any>;
  initialPostText: string;
  shouldIncludeAssemblyTitle: boolean;
}): {
  finalPostText: string;
  ctxMediaItems: any[];
  finalUrls: string[];
  finalAttachmentType: string;
  effectiveCoverUrlForRichOrV2: string;
} {
  const { activeFormat, effectiveConfig, runningContext, shouldIncludeAssemblyTitle } = params;
  let finalPostText = params.initialPostText;

  const allowOriginalMedia =
    runningContext.sourceMediaMode !== 'replace_with_generated' &&
    runningContext.sourceMediaMode !== 'remove_original';

  const ctxMediaItemsRaw: any[] = Array.isArray(runningContext.mediaItems)
    ? runningContext.mediaItems
    : Array.isArray(runningContext.styleMeta?.mediaItems)
    ? runningContext.styleMeta.mediaItems
    : [];

  const origRssUrls: string[] = Array.isArray(runningContext.originalRssMediaUrls)
    ? runningContext.originalRssMediaUrls.map((u: any) => String(u || '').trim()).filter(Boolean)
    : [];
  const origParserUrls: string[] = Array.isArray(runningContext.originalSourcePhotoUrls)
    ? runningContext.originalSourcePhotoUrls.map((u: any) => String(u || '').trim()).filter(Boolean)
    : [];
  const allOrigCandidates = Array.from(new Set([...origRssUrls, ...origParserUrls]));
  const allowedOrigUrls = allowOriginalMedia ? allOrigCandidates : [];

  const normUrl = (u: string) =>
    activeFormat === 'rich' ? normalizeProTalkMediaUrl(String(u || '').trim()) : String(u || '').trim();

  const generatedSet = new Set(
    (Array.isArray(runningContext.generatedImageUrls) ? runningContext.generatedImageUrls : [])
      .map((u: any) => normalizeProTalkMediaUrl(String(u || '').trim()))
      .filter(Boolean)
  );
  const blockedOrigSet = allowOriginalMedia
    ? new Set<string>()
    : new Set(
        allOrigCandidates
          .map((u) => normalizeProTalkMediaUrl(u))
          .filter((u) => u && !generatedSet.has(u))
      );

  const ctxMediaItems = allowOriginalMedia
    ? ctxMediaItemsRaw
    : ctxMediaItemsRaw.filter((m: any) => !blockedOrigSet.has(normalizeProTalkMediaUrl(String(m?.url || '').trim())));

  const resolveRichMediaKind = (u: string, idx: number): 'photo' | 'video' | 'document' | 'audio' | 'voice' => {
    const norm = normalizeProTalkMediaUrl(u);
    const hint =
      ctxMediaItems.find((m: any) => normalizeProTalkMediaUrl(String(m?.url || '')) === norm) ||
      ctxMediaItems[idx];
    const t = String(hint?.type || '').toLowerCase();
    if (t === 'document') return 'document';
    if (t === 'voice') return 'voice';
    if (t === 'audio') return 'audio';
    if (t === 'video' || t === 'animation' || isVideoMediaUrl(norm)) return 'video';
    const cleanPath = norm.split('?')[0].toLowerCase();
    if (/\.(?:pdf|docx?|xlsx?|pptx?|zip|rar|7z|csv|txt|json|xml|md)$/i.test(cleanPath)) return 'document';
    if (/\.(?:ogg|opus)$/i.test(cleanPath)) return 'voice';
    if (/\.(?:mp3|wav|m4a|flac|aac)$/i.test(cleanPath)) return 'audio';
    return 'photo';
  };

  if (
    activeFormat === 'rich' &&
    Array.isArray(runningContext.parts) &&
    runningContext.parts.length > 0 &&
    !runningContext.richAssembled
  ) {
    const hasPartImages = runningContext.parts.some(
      (p: any) => Array.isArray(p?.imageUrls) && p.imageUrls.length > 0
    );
    const coverCandidate =
      allowOriginalMedia && allowedOrigUrls[0]
        ? allowedOrigUrls[0]
        : !hasPartImages && runningContext.imageUrl
        ? String(runningContext.imageUrl).trim()
        : undefined;
    finalPostText = assembleRichPartsIntoMessage({
      title: runningContext.title || runningContext.topic,
      parts: runningContext.parts,
      fallbackText: finalPostText,
      includeTitle: shouldIncludeAssemblyTitle,
      includePartHeadings: runningContext.keepPartHeadings !== false,
      signature: effectiveConfig.signature || runningContext.signature || '',
      attachSignature: false,
      coverUrl: coverCandidate
    });
    runningContext.text = finalPostText;
  } else if (activeFormat === 'rich' && !runningContext.richAssembled) {
    if (Array.isArray(runningContext.generatedImageUrls) && runningContext.generatedImageUrls.length > 0) {
      const normGen = runningContext.generatedImageUrls
        .map((u: string) => normalizeProTalkMediaUrl(String(u || '').trim()))
        .filter(Boolean);
      const nextEmbedded = embedGeneratedImagesIntoRichMarkdown(finalPostText, normGen);
      if (nextEmbedded !== finalPostText) {
        finalPostText = nextEmbedded;
        runningContext.text = finalPostText;
      }
    }
    const richMediaPoolRaw: string[] = Array.from(
      new Set([
        ...allowedOrigUrls,
        ...(Array.isArray(runningContext.imageUrls) ? runningContext.imageUrls : []),
        ...(Array.isArray(runningContext.attachmentUrls) ? runningContext.attachmentUrls : []),
        ...(runningContext.imageUrl ? [runningContext.imageUrl] : [])
      ])
    )
      .filter(Boolean)
      .filter((u) => allowOriginalMedia || !blockedOrigSet.has(normalizeProTalkMediaUrl(String(u).trim())));

    if (richMediaPoolRaw.length >= 1) {
      const richTag = runningContext.mediaType === 'collage' ? 'tg-collage' : 'tg-slideshow';
      const hasAnyMultiRichTag = /<(?:tg-slideshow|tg-collage)>[\s\S]*?<\/(?:tg-slideshow|tg-collage)>/i.test(
        finalPostText
      );
      const normalizedAll = Array.from(
        new Set(richMediaPoolRaw.map((u: string) => normalizeProTalkMediaUrl(String(u || '').trim())).filter(Boolean))
      );
      const missingFromBody = normalizedAll.filter((u: string) => !finalPostText.includes(u));
      if (missingFromBody.length >= 1) {
        const visuals: string[] = [];
        const docTags: string[] = [];
        const audioTags: string[] = [];
        missingFromBody.forEach((u: string) => {
          const origIdx = normalizedAll.indexOf(u);
          const k = resolveRichMediaKind(u, origIdx);
          const hint =
            ctxMediaItems.find((m: any) => normalizeProTalkMediaUrl(String(m?.url || '')) === u) ||
            ctxMediaItems[origIdx];
          const cap = String(hint?.caption || hint?.fileName || '').replace(/"/g, '&quot;').trim();
          if (k === 'document') {
            docTags.push(`<tg-document src="${u}"${cap ? ` caption="${cap}"` : ''}></tg-document>`);
          } else if (k === 'audio' || k === 'voice') {
            audioTags.push(
              `<audio src="${u}"${k === 'voice' ? ' data-voice="true"' : ''}${cap ? ` title="${cap}"` : ''}></audio>`
            );
          } else if (k === 'video') {
            visuals.push(`<video src="${u}"${cap ? ` title="${cap}"` : ''}></video>`);
          } else {
            visuals.push(`![](${u})`);
          }
        });
        const prependedChunks: string[] = [];
        if (visuals.length >= 2 && !hasAnyMultiRichTag) {
          prependedChunks.push(`<${richTag}>\n${visuals.join('\n')}\n</${richTag}>`);
        } else if (visuals.length >= 1) {
          prependedChunks.push(visuals.join('\n\n'));
        }
        if (docTags.length > 0) prependedChunks.push(docTags.join('\n\n'));
        if (audioTags.length > 0) prependedChunks.push(audioTags.join('\n\n'));
        if (prependedChunks.length > 0) {
          const mediaBlock = prependedChunks.join('\n\n');
          const textLines = finalPostText.split('\n');
          const h1Idx = textLines.findIndex((l) => /^#\s+\S/.test(l.trim()));
          if (h1Idx >= 0 && h1Idx <= 2) {
            finalPostText = [
              ...textLines.slice(0, h1Idx + 1),
              '',
              mediaBlock,
              '',
              ...textLines.slice(h1Idx + 1)
            ]
              .join('\n')
              .replace(/\n{3,}/g, '\n\n')
              .trim();
          } else {
            finalPostText = `${mediaBlock}\n\n${finalPostText}`.trim();
          }
          runningContext.text = finalPostText;
        }
      }
    }
  }

  const v2FilesUrls: string[] = Array.isArray(runningContext.v2Files)
    ? runningContext.v2Files.map((f: any) => String(f?.url || '').trim()).filter(Boolean)
    : [];
  const rawUrls: string[] =
    Array.isArray(runningContext.imageUrls) && runningContext.imageUrls.filter(Boolean).length > 0
      ? Array.from(new Set([...allowedOrigUrls, ...runningContext.imageUrls.filter(Boolean)]))
      : Array.isArray(runningContext.attachmentUrls) &&
        runningContext.attachmentUrls.filter(Boolean).length > 0
      ? Array.from(new Set([...allowedOrigUrls, ...runningContext.attachmentUrls.filter(Boolean)]))
      : v2FilesUrls.length > 0
      ? v2FilesUrls
      : runningContext.imageUrl
      ? [runningContext.imageUrl]
      : allowedOrigUrls;

  const finalUrls = Array.from(
    new Set(
      rawUrls
        .map(normUrl)
        .filter((u) => Boolean(u) && (allowOriginalMedia || !blockedOrigSet.has(normalizeProTalkMediaUrl(u))))
    )
  );

  const inferSingleRichAttachmentKind = (u: string): string => {
    const k = resolveRichMediaKind(u, finalUrls.indexOf(u));
    if (k === 'document' || k === 'video' || k === 'audio' || k === 'voice') return k;
    const ctxAtt = String(runningContext.attachmentType || '');
    if (['document', 'video', 'audio', 'voice'].includes(ctxAtt)) return ctxAtt;
    return 'photo';
  };

  const unembeddedRichUrls =
    activeFormat === 'rich'
      ? finalUrls.filter((u) => !finalPostText.includes(u))
      : finalUrls;

  const explicitCoverCandidate =
    (allowOriginalMedia && allowedOrigUrls[0] ? normUrl(allowedOrigUrls[0]) : '') ||
    (runningContext.coverImageUrl ? normUrl(String(runningContext.coverImageUrl)) : '');

  const effectiveCoverUrlForRichOrV2 =
    activeFormat === 'rich'
      ? (explicitCoverCandidate && finalUrls.includes(explicitCoverCandidate) ? explicitCoverCandidate : '') ||
        unembeddedRichUrls[0] ||
        finalUrls[0] ||
        ''
      : finalUrls[0] || '';

  const finalAttachmentType =
    activeFormat === 'rich'
      ? finalUrls.length > 1
        ? 'album'
        : finalUrls.length === 1
        ? inferSingleRichAttachmentKind(finalUrls[0])
        : 'none'
      : runningContext.attachmentType && finalUrls.length > 0
      ? runningContext.attachmentType
      : finalUrls.length > 1
      ? 'album'
      : finalUrls[0]
      ? 'photo'
      : 'none';

  return {
    finalPostText,
    ctxMediaItems,
    finalUrls,
    finalAttachmentType,
    effectiveCoverUrlForRichOrV2
  };
}

export function executeRichAssemblePostNode(params: {
  config: Record<string, any>;
  runningContext: Record<string, any>;
  effectiveSignature: string;
}): { output: Record<string, any>; message: string; actualCost: number } {
  const { config, runningContext, effectiveSignature } = params;
  const shouldAttachSignature =
    config.appendSignatureInAssemble !== false &&
    config.assembleAttachSignature !== false &&
    Boolean(
      config.appendSignatureInAssemble === true ||
        config.assembleAttachSignature === true ||
        runningContext.signature
    );

  const allowOriginalMedia =
    runningContext.sourceMediaMode !== 'replace_with_generated' &&
    runningContext.sourceMediaMode !== 'remove_original';
  const originalRssUrls: string[] = allowOriginalMedia
    ? Array.from(
        new Set(
          [
            ...(Array.isArray(runningContext.originalRssMediaUrls)
              ? runningContext.originalRssMediaUrls
              : []),
            ...(Array.isArray(runningContext.originalSourcePhotoUrls)
              ? runningContext.originalSourcePhotoUrls
              : [])
          ]
            .map((u: any) => String(u || '').trim())
            .filter(Boolean)
        )
      )
    : [];
  const originalRssItems: any[] =
    allowOriginalMedia && Array.isArray(runningContext.originalRssMediaItems)
      ? runningContext.originalRssMediaItems
      : [];
  const assembledParts = Array.isArray(runningContext.parts) ? runningContext.parts : [];
  const partMediaUrls = Array.from(
    new Set(
      assembledParts
        .flatMap((p: any) => (Array.isArray(p?.imageUrls) ? p.imageUrls : []))
        .map((u: any) => String(u || '').trim())
        .filter(Boolean)
    )
  );
  const hasPartImages = partMediaUrls.length > 0;
  const includeMainTitleInAssemble =
    config.includeMainTitle !== false && config.assembleIncludeTitle !== false;
  const assembled = assembleRichPartsIntoMessage({
    title: runningContext.title || runningContext.topic,
    parts: assembledParts,
    fallbackText: runningContext.text || '',
    includeTitle: includeMainTitleInAssemble,
    includePartHeadings: runningContext.keepPartHeadings !== false,
    headingLevel: config.assembleHeadingLevel || 'h2',
    separator: config.partSeparator || config.assembleSeparator || 'blank_line',
    signature: effectiveSignature,
    attachSignature: shouldAttachSignature,
    coverUrl:
      allowOriginalMedia && originalRssUrls[0]
        ? originalRssUrls[0]
        : !hasPartImages && runningContext.imageUrl
        ? runningContext.imageUrl
        : undefined
  });

  const missingOriginalRss =
    allowOriginalMedia && config.includeOriginalRssMedia !== false
      ? originalRssUrls.filter((u) => !assembled.includes(u))
      : [];
  let finalAssembled = assembled;
  if (missingOriginalRss.length > 0) {
    const rssVisualTag =
      missingOriginalRss.length >= 2
        ? `<tg-slideshow>\n${missingOriginalRss.map((u) => `![](${u})`).join('\n')}\n</tg-slideshow>`
        : `![](${missingOriginalRss[0]})`;
    const lines = finalAssembled.split('\n');
    const h1Idx = lines.findIndex((l) => /^#\s+\S/.test(l.trim()));
    if (h1Idx >= 0) {
      finalAssembled = [
        ...lines.slice(0, h1Idx + 1),
        '',
        rssVisualTag,
        '',
        ...lines.slice(h1Idx + 1)
      ]
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    } else {
      finalAssembled = `${rssVisualTag}\n\n${finalAssembled}`.trim();
    }
  }

  const combinedUrls = Array.from(new Set([...originalRssUrls, ...partMediaUrls]));
  const combinedItemsMap = new Map<string, any>();
  originalRssItems.forEach((m: any) => {
    const u = String(m?.url || '').trim();
    if (u && !combinedItemsMap.has(u)) combinedItemsMap.set(u, m);
  });
  combinedUrls.forEach((u) => {
    if (!combinedItemsMap.has(u)) combinedItemsMap.set(u, { type: 'photo', url: u });
  });

  if (combinedUrls.length > 0) {
    runningContext.coverImageUrl =
      allowOriginalMedia && originalRssUrls[0] ? originalRssUrls[0] : combinedUrls[0];
    runningContext.imageUrl = runningContext.coverImageUrl;
    runningContext.imageUrls = combinedUrls;
    runningContext.attachmentUrls = combinedUrls;
    runningContext.generatedImageUrls = partMediaUrls;
    runningContext.mediaItems = Array.from(combinedItemsMap.values());
    runningContext.attachmentType = combinedUrls.length > 1 ? 'album' : 'photo';
  } else if (!allowOriginalMedia) {
    runningContext.coverImageUrl = '';
    runningContext.imageUrl = '';
    runningContext.imageUrls = [];
    runningContext.attachmentUrls = [];
    runningContext.mediaItems = [];
    runningContext.attachmentType = 'none';
  }

  runningContext.text = finalAssembled;
  runningContext.messageFormat = 'rich';
  runningContext.richAssembled = true;
  runningContext.includeTitleInPost = false;
  if (effectiveSignature) {
    runningContext.signature = effectiveSignature;
  }

  return {
    output: {
      title: runningContext.title || runningContext.topic,
      text: finalAssembled,
      messageFormat: 'rich',
      richAssembled: true,
      includeTitleInPost: false,
      partsMerged: Array.isArray(runningContext.parts) ? runningContext.parts.length : 1,
      imageUrls: runningContext.imageUrls || [],
      signature: effectiveSignature,
      inlineButtons: runningContext.inlineButtons || []
    },
    message: `Единое Rich-сообщение собрано (${finalAssembled.length} симв.)`,
    actualCost: 0
  };
}
