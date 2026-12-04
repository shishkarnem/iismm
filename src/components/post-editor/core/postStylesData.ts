import {
  HUMAN_POST_STYLES,
  HUMAN_RICH_POST_STYLES
} from '../../../shared/humanPrompts/postAndStructureTemplates';

export interface PostStyleItem {
  id: string;
  category?: 'post_style' | 'post_style_rich';
  title: string;
  desc: string;
  prompt: string;
  isCustom?: boolean;
  isPublic?: boolean;
  exampleText?: string;
  exampleMediaUrls?: string[];
  exampleNeedsRefresh?: boolean;
  userId?: string;
  channelId?: string;
}

export const POST_STYLES: PostStyleItem[] = HUMAN_POST_STYLES.map((s) => ({
  id: s.id,
  category: 'post_style',
  title: s.title,
  desc: s.description,
  prompt: s.prompt,
  isCustom: !s.isSystem,
  isPublic: s.isPublic,
  exampleText: s.exampleText,
  exampleMediaUrls: s.exampleMediaUrls,
  exampleNeedsRefresh: s.exampleNeedsRefresh
}));

export const RICH_POST_STYLES: PostStyleItem[] = HUMAN_RICH_POST_STYLES.map((s) => ({
  id: s.id,
  category: 'post_style_rich',
  title: s.title,
  desc: s.description,
  prompt: s.prompt,
  isCustom: !s.isSystem,
  isPublic: s.isPublic,
  exampleText: s.exampleText,
  exampleMediaUrls: s.exampleMediaUrls,
  exampleNeedsRefresh: s.exampleNeedsRefresh
}));

export const ALL_SYSTEM_POST_STYLES: PostStyleItem[] = [...POST_STYLES, ...RICH_POST_STYLES];

export function getPostStylesForFormat(format?: string): PostStyleItem[] {
  return format === 'rich' ? RICH_POST_STYLES : POST_STYLES;
}

export const V2_TO_RICH_STYLE_MAP: Record<string, string> = {
  life_incident: 'rich_diary_investigation',
  unknown_fact: 'rich_fact_check',
  standup_attempt: 'rich_standup_chapters',
  predict_future: 'rich_forecast_map',
  look_what_i_found: 'rich_style_finds_catalog',
  confessions_friends: 'rich_kitchen_confession',
  girls_catch_advice: 'rich_girls_handbook',
  men_wont_understand: 'rich_men_field_notes',
  how_i_did_it_tips: 'rich_manual_with_checklist',
  my_epic_fail: 'rich_style_fail_chronicle',
  overheard_dialogue: 'rich_dialogue_scenes',
  unpopular_opinion: 'rich_unpopular_essay',
  expectation_reality: 'rich_experiment_log',
  letter_to_past_self: 'rich_letter_across_years',
  micro_observation: 'rich_weekend_essay',
  myth_busting: 'rich_myth_dissection',
  before_after_real: 'rich_before_after_dossier',
  honest_no_ads: 'rich_honest_testdrive',
  one_purchase_story: 'rich_honest_testdrive',
  answer_to_subscriber: 'rich_subscribers_qna',
  morning_thoughts: 'rich_weekend_essay',
  step_by_step_friend: 'rich_friend_playbook'
};

export const RICH_TO_V2_STYLE_MAP: Record<string, string> = {
  rich_diary_investigation: 'life_incident',
  rich_fact_check: 'unknown_fact',
  rich_standup_chapters: 'standup_attempt',
  rich_forecast_map: 'predict_future',
  rich_style_finds_catalog: 'look_what_i_found',
  rich_kitchen_confession: 'confessions_friends',
  rich_girls_handbook: 'girls_catch_advice',
  rich_men_field_notes: 'men_wont_understand',
  rich_manual_with_checklist: 'how_i_did_it_tips',
  rich_style_fail_chronicle: 'my_epic_fail',
  rich_dialogue_scenes: 'overheard_dialogue',
  rich_unpopular_essay: 'unpopular_opinion',
  rich_experiment_log: 'expectation_reality',
  rich_letter_across_years: 'letter_to_past_self',
  rich_comics_storyboard: 'life_incident',
  rich_myth_dissection: 'myth_busting',
  rich_before_after_dossier: 'before_after_real',
  rich_honest_testdrive: 'honest_no_ads',
  rich_subscribers_qna: 'answer_to_subscriber',
  rich_weekend_essay: 'morning_thoughts',
  rich_friend_playbook: 'step_by_step_friend'
};

export const V2_TO_RICH_STRUCTURE_MAP: Record<string, string> = {
  magazine_v2: 'editorial_longread',
  expert_cards_v2: 'step_by_step_guide',
  concise_digest_v2: 'investigation_fact_rich',
  story_emotion_v2: 'visual_story_rich',
  standup_monologue_v2: 'visual_story_rich',
  find_review_v2: 'finds_guide_rich',
  confession_v2: 'editorial_longread',
  fact_shock_v2: 'investigation_fact_rich',
  expectation_reality_v2: 'analytical_review',
  dialogue_v2: 'visual_story_rich',
  forecast_v2: 'analytical_review'
};

export const RICH_TO_V2_STRUCTURE_MAP: Record<string, string> = {
  editorial_longread: 'magazine_v2',
  step_by_step_guide: 'expert_cards_v2',
  analytical_review: 'expectation_reality_v2',
  visual_story_rich: 'story_emotion_v2',
  investigation_fact_rich: 'fact_shock_v2',
  finds_guide_rich: 'find_review_v2',
  fail_case_rich: 'magazine_v2'
};

export const LEGACY_STYLE_ALIASES: Record<string, string> = {
  expert: 'how_i_did_it_tips',
  storytelling: 'life_incident',
  provocative: 'standup_attempt',
  aida: 'look_what_i_found',
  infostyle: 'micro_observation',
  popular_science: 'unknown_fact',
  concise: 'micro_observation',
  concise_human: 'micro_observation',
  lifestyle: 'confessions_friends',
  motivational: 'letter_to_past_self',
  personal_challenge: 'before_after_real',
  corporate: 'honest_no_ads',
  business_backstage: 'life_incident',
  humorous: 'standup_attempt',
  clickbait: 'unknown_fact',
  mystery_story: 'unknown_fact',
  qna: 'answer_to_subscriber',
  qa_honest: 'answer_to_subscriber',
  battle: 'expectation_reality',
  expectation_vs_reality: 'expectation_reality',
  checklist: 'step_by_step_friend',
  futuristic: 'predict_future',
  discussion: 'unpopular_opinion',
  emotional: 'confessions_friends',
  confession_mistake: 'my_epic_fail',
  philosophical: 'morning_thoughts',
  dialogue_overheard: 'overheard_dialogue',
  case_study: 'before_after_real',
  case_by_hand: 'how_i_did_it_tips',
  cognitive_story: 'unknown_fact'
};

export function resolveLegacyOrHumanStyleId(styleId?: string, format?: string): string {
  const clean = String(styleId || '').trim();
  if (!clean || clean === 'none') return clean;
  if (format === 'rich') {
    if (RICH_POST_STYLES.some((s) => s.id === clean)) return clean;
    const viaLegacy = LEGACY_STYLE_ALIASES[clean] || clean;
    if (V2_TO_RICH_STYLE_MAP[viaLegacy]) return V2_TO_RICH_STYLE_MAP[viaLegacy];
    return clean;
  }
  if (POST_STYLES.some((s) => s.id === clean)) return clean;
  if (RICH_TO_V2_STYLE_MAP[clean]) return RICH_TO_V2_STYLE_MAP[clean];
  if (LEGACY_STYLE_ALIASES[clean]) return LEGACY_STYLE_ALIASES[clean];
  return clean;
}

export function resolveStyleSwitchForFormat(params: {
  styleId?: string;
  styleTitle?: string;
  stylePrompt?: string;
  structureId?: string;
  targetFormat: string;
}): {
  styleId: string;
  styleTitle?: string;
  stylePrompt: string;
  structureId?: string;
} {
  const isRich = params.targetFormat === 'rich';
  const targetPool = isRich ? RICH_POST_STYLES : POST_STYLES;
  const sourcePool = ALL_SYSTEM_POST_STYLES;
  const cleanId = String(params.styleId || '').trim();

  let nextStructureId = params.structureId;
  if (nextStructureId && nextStructureId !== 'none') {
    nextStructureId = isRich
      ? V2_TO_RICH_STRUCTURE_MAP[nextStructureId] || nextStructureId
      : RICH_TO_V2_STRUCTURE_MAP[nextStructureId] || nextStructureId;
  }

  if (cleanId === 'none') {
    return {
      styleId: 'none',
      styleTitle: 'Не выбрано',
      stylePrompt: '',
      structureId: nextStructureId
    };
  }

  const alreadyInTarget = targetPool.find((s) => s.id === cleanId);
  if (alreadyInTarget) {
    return {
      styleId: alreadyInTarget.id,
      styleTitle: alreadyInTarget.title,
      stylePrompt: alreadyInTarget.prompt,
      structureId: nextStructureId
    };
  }

  const mappedId = isRich
    ? V2_TO_RICH_STYLE_MAP[cleanId] || V2_TO_RICH_STYLE_MAP[LEGACY_STYLE_ALIASES[cleanId] || '']
    : RICH_TO_V2_STYLE_MAP[cleanId] || LEGACY_STYLE_ALIASES[cleanId];

  const mappedStyle = mappedId ? targetPool.find((s) => s.id === mappedId) : undefined;
  if (mappedStyle) {
    return {
      styleId: mappedStyle.id,
      styleTitle: mappedStyle.title,
      stylePrompt: mappedStyle.prompt,
      structureId: nextStructureId
    };
  }

  // If custom style (not in system pools), keep custom selection as-is
  const isKnownSystem = sourcePool.some((s) => s.id === cleanId);
  if (cleanId && !isKnownSystem && !LEGACY_STYLE_ALIASES[cleanId]) {
    return {
      styleId: cleanId,
      styleTitle: params.styleTitle,
      stylePrompt: params.stylePrompt || '',
      structureId: nextStructureId
    };
  }

  const fallback = targetPool[0];
  return {
    styleId: fallback.id,
    styleTitle: fallback.title,
    stylePrompt: fallback.prompt,
    structureId: nextStructureId
  };
}

export const CHAR_LIMIT_OPTIONS_V2 = [
  { value: '700', label: 'Короткий пост · до 700 символов' },
  { value: '1024', label: 'Подпись к фото · до 1 024 символов' },
  { value: '2000', label: 'Средний пост · до 2 000 символов' },
  { value: '2500', label: 'Стандартный пост · до 2 500 символов' },
  { value: '3500', label: 'Развернутый пост · до 3 500 символов' },
  { value: '4096', label: 'Полный формат поста · до 4 096 символов' }
];

export const CHAR_LIMIT_OPTIONS_V2_MEDIA = [
  { value: '500', label: 'Лаконичная подпись · до 500 символов' },
  { value: '800', label: 'Средняя подпись · до 800 символов' },
  { value: '1024', label: 'Лимит подписи с медиа · до 1 024 символов' }
];

export const CHAR_LIMIT_OPTIONS_RICH = [
  { value: '2500', label: 'Короткая заметка · до 2 500 символов' },
  { value: '5000', label: 'Статья · до 5 000 символов' },
  { value: '10000', label: 'Подробный разбор · до 10 000 символов' },
  { value: '20000', label: 'Большой лонгрид · до 20 000 символов' },
  { value: '32000', label: 'Полная статья · до 32 000 символов' }
];

export const UNIQUENESS_MEMORY_OPTIONS = [
  { value: '0', label: 'Выключено · не сверять с прошлыми постами' },
  { value: '5', label: 'Последние 5 постов · легкая защита от повторов' },
  { value: '10', label: 'Последние 10 постов · оптимальная уникальность' },
  { value: '15', label: 'Последние 15 постов · глубокий контроль тем' },
  { value: '30', label: 'Последние 30 постов · строгая неповторимость' }
];
