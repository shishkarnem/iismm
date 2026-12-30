import { discordAdapter } from './adapters/discordAdapter';
import { okruAdapter } from './adapters/okruAdapter';
import { pinterestAdapter } from './adapters/pinterestAdapter';
import { maxAdapter } from './adapters/maxAdapter';
import { aggregatorAdapter } from './adapters/aggregatorAdapter';
import {
  createCrosspostJob,
  getCrosspostChannelById,
  getCrosspostJobById,
  updateCrosspostChannelCheck,
  updateCrosspostJobResult
} from './platformChannelsRepo';
import {
  decryptChannelSecret,
  formatPostTextForPlatform,
  parseChannelConfig,
  type CrosspostAdapter,
  type CrosspostChannelRecord,
  type CrosspostJobRecord,
  type CrosspostPayload,
  type CrosspostPlatform,
  type CrosspostValidationResult
} from './platformTypes';

const ADAPTER_REGISTRY: Record<CrosspostPlatform, CrosspostAdapter> = {
  discord: discordAdapter,
  okru: okruAdapter,
  pinterest: pinterestAdapter,
  max: maxAdapter,
  aggregator: aggregatorAdapter
};

export function getCrosspostAdapter(platform: CrosspostPlatform): CrosspostAdapter | null {
  return ADAPTER_REGISTRY[platform] || null;
}

export async function validateAndPersistCrosspostChannel(
  channelId: string,
  userId: string
): Promise<{ channel: CrosspostChannelRecord | null; result: CrosspostValidationResult }> {
  const channel = await getCrosspostChannelById(channelId, userId);
  if (!channel) {
    return { channel: null, result: { ok: false, message: 'Подключение не найдено' } };
  }
  const adapter = getCrosspostAdapter(channel.platform);
  if (!adapter) {
    return { channel, result: { ok: false, message: `Неизвестная платформа: ${channel.platform}` } };
  }
  const secret = decryptChannelSecret(channel.secretTokenEncrypted);
  const config = parseChannelConfig(channel.configJson);

  const result = await adapter.validate(channel, secret, config);
  const nextStatus: CrosspostChannelRecord['status'] = result.ok
    ? 'active'
    : channel.platform === 'max' && !secret
    ? 'future'
    : 'error';

  const configPatch = result.resolvedMeta
    ? {
        ...(result.resolvedMeta.discordMode ? { discordMode: result.resolvedMeta.discordMode } : {}),
        ...(result.resolvedMeta.discordChannelId ? { discordChannelId: result.resolvedMeta.discordChannelId } : {}),
        ...(result.resolvedMeta.okGroupId ? { okGroupId: result.resolvedMeta.okGroupId } : {}),
        ...(result.resolvedMeta.okAppKey ? { okAppKey: result.resolvedMeta.okAppKey } : {}),
        ...(result.resolvedMeta.pinterestBoardId ? { pinterestBoardId: result.resolvedMeta.pinterestBoardId } : {})
      }
    : undefined;

  const updated = await updateCrosspostChannelCheck({
    id: channel.id,
    userId,
    status: nextStatus,
    message: result.message,
    configPatch
  });
  return { channel: updated || channel, result };
}

export interface PublishBatchOutcome {
  job: CrosspostJobRecord;
  ok: boolean;
  warning?: string;
}

export async function publishToMultipleChannels(params: {
  userId: string;
  channelIds: string[];
  payload: CrosspostPayload;
}): Promise<PublishBatchOutcome[]> {
  const uniqueIds = Array.from(new Set((params.channelIds || []).map(String).filter(Boolean)));
  const outcomes: PublishBatchOutcome[] = [];

  for (const chId of uniqueIds) {
    const channel = await getCrosspostChannelById(chId, params.userId);
    if (!channel) continue;

    const adapter = getCrosspostAdapter(channel.platform);
    const formattedText = formatPostTextForPlatform(
      channel.platform,
      params.payload.text,
      params.payload.title,
      params.payload.linkUrl
    );
    const mediaUrls = (params.payload.mediaUrls || [])
      .map((u) => String(u || '').trim())
      .filter((u) => /^https?:\/\//i.test(u));

    const job = await createCrosspostJob({
      userId: params.userId,
      postId: params.payload.postId,
      channelId: channel.id,
      channelName: channel.name,
      platform: channel.platform,
      title: params.payload.title,
      formattedText,
      mediaUrls
    });

    if (!adapter) {
      const updated = await updateCrosspostJobResult({
        id: job.id,
        userId: params.userId,
        status: 'failed',
        errorText: `Платформа ${channel.platform} не поддерживается`
      });
      outcomes.push({ job: updated || job, ok: false });
      continue;
    }

    const secret = decryptChannelSecret(channel.secretTokenEncrypted);
    const config = parseChannelConfig(channel.configJson);

    const res = await adapter.publish(channel, secret, config, {
      ...params.payload,
      mediaUrls
    });

    const updated = await updateCrosspostJobResult({
      id: job.id,
      userId: params.userId,
      status: res.ok ? 'published' : 'failed',
      externalPostId: res.externalPostId,
      externalPostUrl: res.externalPostUrl,
      errorText: res.ok ? '' : res.error || 'Ошибка публикации'
    });

    outcomes.push({
      job: updated || job,
      ok: res.ok,
      warning: res.warning
    });
  }

  return outcomes;
}

export async function retryCrosspostJobById(
  jobId: string,
  userId: string
): Promise<PublishBatchOutcome | { error: string; statusCode?: number }> {
  const job = await getCrosspostJobById(jobId, userId);
  if (!job) return { error: 'Запись публикации не найдена', statusCode: 404 };

  const channel = await getCrosspostChannelById(job.channelId, userId);
  if (!channel) return { error: 'Канал больше не существует или удалён', statusCode: 404 };

  const adapter = getCrosspostAdapter(channel.platform);
  if (!adapter) return { error: `Платформа ${channel.platform} не поддерживается`, statusCode: 400 };

  let mediaUrls: string[] = [];
  try {
    const parsed = JSON.parse(job.mediaUrlsJson || '[]');
    if (Array.isArray(parsed)) mediaUrls = parsed.map(String).filter((u) => /^https?:\/\//i.test(u));
  } catch {}

  const secret = decryptChannelSecret(channel.secretTokenEncrypted);
  const config = parseChannelConfig(channel.configJson);
  const res = await adapter.publish(channel, secret, config, {
    postId: job.postId,
    title: job.title,
    text: job.formattedText,
    mediaUrls
  });

  const updated = await updateCrosspostJobResult({
    id: job.id,
    userId,
    status: res.ok ? 'published' : 'failed',
    externalPostId: res.externalPostId,
    externalPostUrl: res.externalPostUrl,
    errorText: res.ok ? '' : res.error || 'Ошибка повторной публикации',
    attempts: (job.attempts || 1) + 1
  });

  return {
    job: updated || job,
    ok: res.ok,
    warning: res.warning
  };
}
