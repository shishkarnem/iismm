export interface PostStyleMetaMediaItem {
  type: 'photo' | 'video' | 'animation' | 'document' | 'audio' | 'voice';
  url?: string;
  posterUrl?: string;
  fileName?: string;
  mimeType?: string;
  caption?: string;
}

export interface PostStyleMetaPayload {
  styleId?: string;
  styleTitle?: string;
  styleCategory?: string;
  structureId?: string;
  scenarioId?: string;
  imageStyleId?: string;
  messageFormat?: 'v2' | 'rich';
  postPromptHint?: string;
  imagePromptHint?: string;
  parsedFromWebhook?: boolean;
  sourceChannel?: string;
  publishToRss?: boolean;
  suppressRawFromRss?: boolean;
  markdownContent?: string;
  coverImageUrl?: string;
  mediaItems?: PostStyleMetaMediaItem[];
  teamVisibility?: 'personal' | 'team';
}

function normalizeStyleMediaItems(raw: any): PostStyleMetaMediaItem[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const items: PostStyleMetaMediaItem[] = [];
  for (const it of raw.slice(0, 50)) {
    if (!it || typeof it !== 'object') continue;
    const t = String(it.type || '').toLowerCase();
    const type: PostStyleMetaMediaItem['type'] =
      t === 'video' || t === 'animation' || t === 'document' || t === 'audio' || t === 'voice'
        ? t
        : 'photo';
    const url = cleanStr(it.url);
    const posterUrl = cleanStr(it.posterUrl);
    if (!url && !posterUrl) continue;
    items.push({
      type,
      ...(url ? { url } : {}),
      ...(posterUrl ? { posterUrl } : {}),
      ...(cleanStr(it.fileName) ? { fileName: cleanStr(it.fileName) } : {}),
      ...(cleanStr(it.mimeType) ? { mimeType: cleanStr(it.mimeType) } : {}),
      ...(cleanStr(it.caption) ? { caption: cleanStr(it.caption) } : {})
    });
  }
  return items.length > 0 ? items : undefined;
}

export function extractStyleMetaFromPayload(src: any): PostStyleMetaPayload | undefined {
  if (!src || typeof src !== 'object') return undefined;
  let parsedJson: Record<string, any> = {};
  if (src.style_meta_json || src.styleMetaJson) {
    try {
      const raw = src.style_meta_json || src.styleMetaJson;
      parsedJson = typeof raw === 'string' ? JSON.parse(raw) : raw || {};
    } catch {
      parsedJson = {};
    }
  }
  const nested = src.styleMeta && typeof src.styleMeta === 'object' ? src.styleMeta : {};
  const rawPubRss = nested.publishToRss ?? src.publishToRss ?? parsedJson.publishToRss;
  const rawSuppressRss = nested.suppressRawFromRss ?? src.suppressRawFromRss ?? parsedJson.suppressRawFromRss;
  const rawParsedWh = nested.parsedFromWebhook ?? src.parsedFromWebhook ?? parsedJson.parsedFromWebhook;
  const mdContent = cleanStr(nested.markdownContent ?? src.markdownContent ?? parsedJson.markdownContent);
  const coverUrl = cleanStr(nested.coverImageUrl ?? src.coverImageUrl ?? parsedJson.coverImageUrl);
  const mediaItems = normalizeStyleMediaItems(nested.mediaItems ?? src.mediaItems ?? parsedJson.mediaItems);

  const merged: PostStyleMetaPayload = {
    styleId: cleanStr(nested.styleId ?? src.styleId ?? src.style_id ?? src.postStyle ?? parsedJson.styleId),
    styleTitle: cleanStr(nested.styleTitle ?? src.styleTitle ?? src.style_title ?? parsedJson.styleTitle),
    styleCategory: cleanStr(nested.styleCategory ?? src.styleCategory ?? src.style_category ?? parsedJson.styleCategory),
    structureId: cleanStr(nested.structureId ?? src.structureId ?? src.structure_id ?? parsedJson.structureId),
    scenarioId: cleanStr(nested.scenarioId ?? src.scenarioId ?? src.scenario_id ?? parsedJson.scenarioId),
    imageStyleId: cleanStr(nested.imageStyleId ?? src.imageStyleId ?? src.image_style_id ?? parsedJson.imageStyleId),
    messageFormat:
      (nested.messageFormat ?? src.messageFormat ?? src.message_format ?? parsedJson.messageFormat) === 'rich'
        ? 'rich'
        : (nested.messageFormat ?? src.messageFormat ?? src.message_format ?? parsedJson.messageFormat) === 'v2'
        ? 'v2'
        : undefined,
    postPromptHint: cleanStr(nested.postPromptHint ?? parsedJson.postPromptHint),
    imagePromptHint: cleanStr(nested.imagePromptHint ?? parsedJson.imagePromptHint),
    ...(rawParsedWh !== undefined ? { parsedFromWebhook: Boolean(rawParsedWh) } : {}),
    ...(cleanStr(nested.sourceChannel ?? src.sourceChannel ?? parsedJson.sourceChannel)
      ? { sourceChannel: cleanStr(nested.sourceChannel ?? src.sourceChannel ?? parsedJson.sourceChannel) }
      : {}),
    ...(rawPubRss !== undefined ? { publishToRss: Boolean(rawPubRss) } : {}),
    ...(rawSuppressRss !== undefined ? { suppressRawFromRss: Boolean(rawSuppressRss) } : {}),
    ...(mdContent ? { markdownContent: mdContent } : {}),
    ...(coverUrl ? { coverImageUrl: coverUrl } : {}),
    ...(mediaItems ? { mediaItems } : {}),
    ...(
      (nested.teamVisibility ?? src.teamVisibility ?? parsedJson.teamVisibility) === 'personal'
        ? { teamVisibility: 'personal' as const }
        : (nested.teamVisibility ?? src.teamVisibility ?? parsedJson.teamVisibility) === 'team'
        ? { teamVisibility: 'team' as const }
        : {}
    )
  };

  if (
    !merged.styleId &&
    !merged.styleTitle &&
    !merged.structureId &&
    !merged.scenarioId &&
    !merged.imageStyleId &&
    !merged.parsedFromWebhook &&
    !merged.sourceChannel &&
    !merged.markdownContent &&
    !merged.coverImageUrl &&
    !merged.mediaItems &&
    !merged.teamVisibility &&
    merged.publishToRss === undefined &&
    merged.suppressRawFromRss === undefined
  ) {
    return undefined;
  }
  return merged;
}

function cleanStr(v: any): string | undefined {
  const s = v !== undefined && v !== null ? String(v).trim() : '';
  return s && s !== 'none' ? s : undefined;
}

export function buildStyleMetaPgFields(src: any): Record<string, any> {
  const meta = extractStyleMetaFromPayload(src);
  if (!meta) return {};
  return {
    style_id: meta.styleId || null,
    style_title: meta.styleTitle || null,
    style_category: meta.styleCategory || null,
    structure_id: meta.structureId || null,
    scenario_id: meta.scenarioId || null,
    image_style_id: meta.imageStyleId || null,
    style_meta_json: JSON.stringify(meta)
  };
}
