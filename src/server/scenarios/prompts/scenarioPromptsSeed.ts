import {
  PARAGRAPH_RULES_RICH_SEED,
  PARAGRAPH_RULES_V2_SEED,
  SCENARIO_PROMPTS_SEED_PART_1
} from './scenarioPromptsSeedPart1';
import { SCENARIO_PROMPTS_SEED_PART_2 } from './scenarioPromptsSeedPart2';
import { SCENARIO_PROMPTS_SEED_VK } from './scenarioPromptsSeedVk';

export interface ScenarioPromptSeedItem {
  id: string;
  node_type: string;
  prompt_type: string;
  title: string;
  description: string;
  system_prompt: string;
  user_prompt_template: string;
  variables_hint: string;
  output_contract: string;
  is_active: number;
}

export { PARAGRAPH_RULES_RICH_SEED, PARAGRAPH_RULES_V2_SEED };

export const SCENARIO_PROMPTS_SEED: ScenarioPromptSeedItem[] = [
  ...SCENARIO_PROMPTS_SEED_PART_1,
  ...SCENARIO_PROMPTS_SEED_PART_2,
  ...SCENARIO_PROMPTS_SEED_VK
];
