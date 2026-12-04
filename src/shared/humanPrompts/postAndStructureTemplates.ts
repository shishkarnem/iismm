import { HUMAN_POST_STYLES_PART_1 } from './postStyles/postStylesPart1';
import { HUMAN_POST_STYLES_PART_2 } from './postStyles/postStylesPart2';
import { HUMAN_POST_STYLES_PART_3 } from './postStyles/postStylesPart3';
import { HUMAN_RICH_POST_STYLES_PART_1 } from './richPostStyles/richStylesPart1';
import { HUMAN_RICH_POST_STYLES_PART_2 } from './richPostStyles/richStylesPart2';
import { HUMAN_RICH_POST_STYLES_PART_3 } from './richPostStyles/richStylesPart3';
import {
  RICH_LAYOUT_PRESETS_HUMAN,
  V2_LAYOUT_PRESETS_HUMAN
} from './postStyles/postLayoutsAndExamples';

export type TemplateCategory =
  | 'post_style'
  | 'post_style_rich'
  | 'v2_structure'
  | 'rich_structure'
  | 'image_style'
  | 'carousel_template'
  | 'album_template'
  | 'scenario_v2'
  | 'scenario_rich'
  | 'neuroplan_template'
  | 'onboarding_template';

export interface GenerationTemplateItem {
  id: string;
  category: TemplateCategory;
  userId?: string;
  title: string;
  description: string;
  prompt: string;
  configJson?: Record<string, any>;
  isPublic: boolean;
  isSystem: boolean;
  exampleText?: string;
  exampleMediaUrls?: string[];
  exampleNeedsRefresh?: boolean;
  promptUpdatedAt?: string;
  exampleUpdatedAt?: string;
  channelId?: string;
  sortOrder?: number;
}

export interface HumanBeautyLayoutPreset {
  id: string;
  format: 'v2' | 'rich';
  title: string;
  shortHint: string;
  rules: string[];
  fontsUsed: string[];
  defaultExampleText?: string;
}

export const HUMAN_POST_STYLES: GenerationTemplateItem[] = [
  ...HUMAN_POST_STYLES_PART_1,
  ...HUMAN_POST_STYLES_PART_2,
  ...HUMAN_POST_STYLES_PART_3
];

export const HUMAN_RICH_POST_STYLES: GenerationTemplateItem[] = [
  ...HUMAN_RICH_POST_STYLES_PART_1,
  ...HUMAN_RICH_POST_STYLES_PART_2,
  ...HUMAN_RICH_POST_STYLES_PART_3
];

export { V2_LAYOUT_PRESETS_HUMAN, RICH_LAYOUT_PRESETS_HUMAN };
