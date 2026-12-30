import { Router, Request, Response } from 'express';
import {
  classifyVideoDimensions,
  downloadMediaToTempFile,
  probeVideoFile,
  safeUnlink
} from './vkVideoProbe';
import { persistVkImageToGallery } from './vkClipsAndStreaming';
import {
  VK_MAX_VIDEO_BYTES,
  VkAttachmentLayoutMode,
  VkVideoKindMode,
  convertVkToTelegramFormat,
  extractAndSanitizeForVk,
  stripVkMarkupToText
} from './vkTextSanitizer';
import { GoogleGenAI } from '@google/genai';
import {
  combineSystemAndUserPrompt,
  getRequiredScenarioPrompt,
  renderPromptTemplate,
  seedMissingScenarioPromptsInDb
} from '../../scenarios/prompts/scenarioPromptsRepo';
import { chargeDirectAtomicIirky } from '../../billing/atomicIirkyLedger';
import { getPromptInfopovodVars } from '../../infopovods/infopovodService';

export const vkMediaRouter = Router();

let vkPromptsSeedPromise: Promise<void> | null = null;
function ensureVkPromptsSeeded(): Promise<void> {
  if (!vkPromptsSeedPromise) {
    vkPromptsSeedPromise = seedMissingScenarioPromptsInDb()
      .then(() => undefined)
      .catch((err) => {
        console.warn('[VK Media] Prompt seed warning:', err instanceof Error ? err.message : String(err));
        vkPromptsSeedPromise = null;
      });
  }
  return vkPromptsSeedPromise;
}
// Kick off idempotent seed in background on server start (never overwrites user edits)
void ensureVkPromptsSeeded();

function resolveUserId(req: Request): string {
  return String(req.body?.userId || req.query?.userId || req.headers['x-user-id'] || '').trim();
}

// Clean Telegram/RSS/HTML markup & extract inline media URLs for VK wall preview
vkMediaRouter.post('/sanitize-text', (req: Request, res: Response) => {
  const raw = String(req.body?.text || '');
  const extraMedia = Array.isArray(req.body?.mediaUrls)
    ? req.body.mediaUrls.map((u: unknown) => String(u || '').trim()).filter(Boolean)
    : [];
  const result = extractAndSanitizeForVk(raw, extraMedia);
  res.json({
    ok: true,
    text: result.text,
    mediaUrls: result.mediaUrls,
    removedBlocks: result.removedBlocks
  });
});

// Probe video URL (or explicit dimensions/duration) for VK Video vs VK Clips classification
vkMediaRouter.post('/probe-video', async (req: Request, res: Response) => {
  const mode = (['auto', 'video', 'clip'].includes(String(req.body?.mode))
    ? String(req.body.mode)
    : 'auto') as VkVideoKindMode;
  const autoConvertSquare = req.body?.autoConvertSquare !== false;

  // Fast client-supplied metadata path (no download needed)
  if (req.body?.width && req.body?.height && req.body?.durationSec !== undefined) {
    const info = classifyVideoDimensions(
      Number(req.body.width),
      Number(req.body.height),
      Number(req.body.durationSec),
      Number(req.body.sizeBytes || 0),
      mode,
      autoConvertSquare
    );
    res.json({ ok: true, ...info });
    return;
  }

  const videoUrl = String(req.body?.url || '').trim();
  if (!videoUrl) {
    res.status(400).json({ ok: false, error: 'Укажите ссылку на видео.' });
    return;
  }

  let tempPath = '';
  try {
    const downloaded = await downloadMediaToTempFile(videoUrl, VK_MAX_VIDEO_BYTES);
    tempPath = downloaded.filePath;
    const probe = await probeVideoFile(tempPath, mode, autoConvertSquare);
    res.json({ ok: true, ...probe });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Не удалось определить параметры видео'
    });
  } finally {
    await safeUnlink(tempPath);
  }
});

// Persist a temporary VK photo URL into ProTalk permanent TGF storage
vkMediaRouter.post('/persist-vk-image', async (req: Request, res: Response) => {
  try {
    const url = String(req.body?.url || '').trim();
    if (!url) {
      res.status(400).json({ ok: false, error: 'Укажите ссылку на картинку из ВКонтакте.' });
      return;
    }
    const permanentUrl = await persistVkImageToGallery(url);
    res.json({ ok: true, url: permanentUrl });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Не удалось сохранить картинку в галерею'
    });
  }
});

// Convert / optionally rewrite a parsed VK post into Telegram V2 or Rich (0 Iirki without rewrite, 2 Iirki with rewrite)
vkMediaRouter.post('/vk-to-tg', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    const rawText = String(req.body?.text || '').trim();
    const format: 'v2' | 'rich' = req.body?.format === 'rich' ? 'rich' : 'v2';
    const enableRewrite = Boolean(req.body?.enableRewrite);
    const postUrl = req.body?.postUrl ? String(req.body.postUrl).trim() : undefined;

    if (!rawText) {
      res.status(400).json({ ok: false, error: 'Текст поста из ВКонтакте пуст.' });
      return;
    }

    // Default pure crossposting (0 Iirki)
    if (!enableRewrite) {
      const converted = convertVkToTelegramFormat(rawText, format, postUrl);
      res.json({
        ok: true,
        text: converted,
        format,
        cost: 0,
        rewritten: false
      });
      return;
    }

    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь для рерайта.' });
      return;
    }

    await ensureVkPromptsSeeded();
    const promptKey = format === 'rich' ? 'vk_to_tg_rewrite_rich' : 'vk_to_tg_rewrite_v2';
    const promptRow = await getRequiredScenarioPrompt('vk_crosspost', promptKey);
    const apiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      throw new Error('Серверный ключ ИИ не настроен для рерайта.');
    }

    const cost = 2;
    const charge = await chargeDirectAtomicIirky({
      idempotencyKey: `vk_rewrite_${userId}_${Date.now()}_${rawText.slice(0, 24)}`,
      userId,
      cost,
      description: `Рерайт поста ВКонтакте → Telegram (${format === 'rich' ? 'Rich' : 'V2'})`
    });
    if (!charge.ok) {
      res.status(402).json({
        ok: false,
        error: charge.error || `Недостаточно ИИрок для рерайта (нужно ${cost}).`
      });
      return;
    }

    const cleanVk = stripVkMarkupToText(rawText);
    const vkInfoVars = await getPromptInfopovodVars(userId, 'text');
    const renderedUser = renderPromptTemplate(promptRow.user_prompt_template, {
      source_text: cleanVk,
      vk_post_url: postUrl || '',
      infopovod_block: vkInfoVars.infopovod_block,
      native_ad_rule: vkInfoVars.native_ad_rule
    });
    const combinedPrompt = combineSystemAndUserPrompt(promptRow.system_prompt, renderedUser);

    const ai = new GoogleGenAI({ apiKey });
    const aiRes = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: combinedPrompt
    });
    const outText = String(aiRes.text || '').trim();
    if (!outText) {
      throw new Error('ИИ вернул пустой ответ при рерайте.');
    }

    res.json({
      ok: true,
      text: outText,
      format,
      cost,
      rewritten: true
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка обработки поста ВКонтакте'
    });
  }
});

// Structured VK wall publish endpoint supporting carousel/grid, 1 GB video/clips, square->9:16 convert, shared album video meta
vkMediaRouter.post('/publish-structured', async (req: Request, res: Response) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(400).json({ ok: false, error: 'Не указан пользователь кабинета.' });
      return;
    }

    const { publishToVkTargets } = await import('../vkMediaAndPublisher');
    const primaryAttachmentsMode: VkAttachmentLayoutMode =
      req.body?.primaryAttachmentsMode === 'grid' ? 'grid' : 'carousel';
    const videoKindMode: VkVideoKindMode =
      ['auto', 'video', 'clip'].includes(String(req.body?.videoKindMode))
        ? String(req.body.videoKindMode) as VkVideoKindMode
        : 'auto';

    const result = await publishToVkTargets({
      userId,
      targetIds: Array.isArray(req.body?.targetIds) ? req.body.targetIds.map(String) : undefined,
      text: String(req.body?.text || ''),
      mediaUrls: Array.isArray(req.body?.mediaUrls)
        ? req.body.mediaUrls.map((u: unknown) => String(u || '').trim()).filter(Boolean)
        : [],
      videoTitle: req.body?.videoTitle ? String(req.body.videoTitle) : undefined,
      videoDescription: req.body?.videoDescription ? String(req.body.videoDescription) : undefined,
      primaryAttachmentsMode,
      videoKindMode,
      autoConvertSquareToClip: req.body?.autoConvertSquareToClip !== false,
      publishDate: req.body?.publishDate ? Number(req.body.publishDate) : undefined,
      source: req.body?.source || 'manual'
    });

    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка публикации во ВКонтакте'
    });
  }
});
