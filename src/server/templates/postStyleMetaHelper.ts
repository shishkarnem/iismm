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
    imagePromptHint: cleanStr(nested.imagePromptHint ?? parsedJson.imagePromptHint)
  };

  if (
    !merged.styleId &&
    !merged.styleTitle &&
    !merged.structureId &&
    !merged.scenarioId &&
    !merged.imageStyleId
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
