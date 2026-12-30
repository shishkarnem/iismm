import { DB } from '../db';
import {
  combineSystemAndUserPrompt,
  getRequiredScenarioPrompt,
  renderPromptTemplate
} from '../scenarios/prompts/scenarioPromptsRepo';
import {
  executeProTalkBotCall,
  ProTalkBotError,
  throwIfAborted
} from './protalkBotTransport';
import { moderateImagePromptWith763 } from './protalkModeration';
import { getPromptInfopovodVars } from '../infopovods/infopovodService';

/**
 * Generate Image Prompt based on Post text via ProTalk API in Russian (Request 6)
 */
export async function generateImagePromptFromPost(
  postTitle: string,
  postText: string,
  styleGuide?: string,
  signal?: AbortSignal,
  userId?: string
): Promise<string> {
  throwIfAborted(signal);
  const settings = DB.getSettings();
  const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const protalkBotToken =
    settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

  const [promptRecord, infoVars] = await Promise.all([
    getRequiredScenarioPrompt('ai_generate_image_prompt', 'whole_post_621'),
    getPromptInfopovodVars(userId, 'image')
  ]);
  const renderedUserPrompt = renderPromptTemplate(promptRecord.user_prompt_template, {
    source_title: postTitle || 'Экспертная публикация',
    source_text: String(postText || '').slice(0, 900),
    visual_style: styleGuide || '',
    negative_hint: '',
    custom_instruction: '',
    aspect_ratio: '16:9',
    max_prompt_chars: 450,
    infopovod_block: infoVars.infopovod_block
  });
  const promptRequest = combineSystemAndUserPrompt(promptRecord.system_prompt, renderedUserPrompt);

  if (!protalkBotId || !protalkBotToken) {
    throw new ProTalkBotError('ProTalk API не настроен для генерации промпта изображения.');
  }

  const res = await executeProTalkBotCall({
    promptText: promptRequest,
    botId: protalkBotId,
    botToken: protalkBotToken,
    signal
  });
  if (!res || res.trim().length <= 10) {
    throw new ProTalkBotError('Нейросеть вернула пустой промпт изображения. Иирки не списаны.', res);
  }
  return res.replace(/^["']|["']$/g, '').trim();
}

/**
 * Generate image URL via ProTalk / Flux image engine using system prompt from DB (legacy fallback)
 */
export async function generatePollinationsImage(
  promptText: string,
  model: string = 'flux',
  signal?: AbortSignal
): Promise<string> {
  throwIfAborted(signal);
  const settings = DB.getSettings();
  const protalkBotId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const protalkBotToken =
    settings?.protalkBotToken?.trim() || process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';

  const cleanPrompt = promptText.trim() || 'Futuristic AI concept art, 8k resolution';

  const modLegacy = await moderateImagePromptWith763({
    prompt: cleanPrompt,
    context: `legacy_${model}`
  });
  if (!modLegacy.ok) {
    throw new ProTalkBotError(
      modLegacy.reason || 'Промпт изображения отклонен модератором (Функция 763). Иирки не списаны.',
      'MODERATION_763_VIOLATION'
    );
  }

  const sysPromptObj = DB.getSystemPromptByKey('image_prompt_generator');
  const baseSysPrompt =
    sysPromptObj?.promptText || 'Ты — профессиональный арт-директор. Составляй сочный англоязычный промпт для нейросети.';

  let enhancedPrompt = cleanPrompt;

  if (protalkBotId && protalkBotToken) {
    const fullReq = `${baseSysPrompt}\n\n[ИСХОДНЫЙ ПРОМПТ ПОЛЬЗОВАТЕЛЯ]: "${cleanPrompt}"\nВыдай ТОЛЬКО итоговый оптимизированный англоязычный промпт для картинки.`;
    const res = await executeProTalkBotCall({
      promptText: fullReq,
      botId: protalkBotId,
      botToken: protalkBotToken,
      signal
    });
    if (res && res.trim().length > 10) {
      enhancedPrompt = res.replace(/^["']|["']$/g, '').trim();
    }
  }

  const seed = Math.floor(Math.random() * 1000000);
  const encoded = encodeURIComponent(enhancedPrompt);

  let modelParam = 'flux';
  if (model === 'midjourney') modelParam = 'midjourney';
  else if (model === 'dalle3') modelParam = 'dalle';
  else if (model === 'sd35' || model === 'turbo') modelParam = 'turbo';

  return `https://image.pollinations.ai/prompt/${encoded}?width=1080&height=1080&nologo=true&seed=${seed}&model=${modelParam}`;
}

export async function generateFluxImage(
  promptText: string,
  userId: string = '16926299042',
  model: string = 'flux',
  signal?: AbortSignal
): Promise<string> {
  return generatePollinationsImage(promptText, model, signal);
}
