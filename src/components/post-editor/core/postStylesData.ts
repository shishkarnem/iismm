import { HUMAN_POST_STYLES } from '../../../shared/humanPrompts/postAndStructureTemplates';

export interface PostStyleItem {
  id: string;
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
  title: s.title,
  desc: s.description,
  prompt: s.prompt,
  isCustom: !s.isSystem,
  isPublic: s.isPublic,
  exampleText: s.exampleText,
  exampleMediaUrls: s.exampleMediaUrls,
  exampleNeedsRefresh: s.exampleNeedsRefresh
}));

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

export function resolveLegacyOrHumanStyleId(styleId?: string): string {
  const clean = String(styleId || '').trim();
  if (!clean || clean === 'none') return clean;
  if (POST_STYLES.some((s) => s.id === clean)) return clean;
  if (LEGACY_STYLE_ALIASES[clean]) return LEGACY_STYLE_ALIASES[clean];
  return clean;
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
