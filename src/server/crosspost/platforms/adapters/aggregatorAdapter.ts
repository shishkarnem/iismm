import {
  formatPostTextForPlatform,
  validateExternalHttpUrl,
  type CrosspostAdapter,
  type CrosspostChannelConfig,
  type CrosspostChannelRecord,
  type CrosspostPayload,
  type CrosspostPublishResult,
  type CrosspostValidationResult
} from '../platformTypes';

function buildAggregatorHeaders(secret: string, config: CrosspostChannelConfig): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  const cleanSecret = String(secret || '').trim();
  const authType = config.aggregatorAuthType || (cleanSecret ? 'bearer' : 'none');

  if (cleanSecret && authType === 'bearer') {
    headers.Authorization = `Bearer ${cleanSecret}`;
  } else if (cleanSecret && authType === 'x_api_key') {
    headers['X-API-Key'] = cleanSecret;
  } else if (cleanSecret && authType === 'custom_header') {
    const rawHeader = String(config.aggregatorAuthHeader || 'Authorization').trim();
    if (/^[A-Za-z0-9-]{2,64}$/.test(rawHeader)) {
      headers[rawHeader] = cleanSecret;
    }
  }
  return headers;
}

export const aggregatorAdapter: CrosspostAdapter = {
  platform: 'aggregator',
  async validate(channel: CrosspostChannelRecord, secret: string, config: CrosspostChannelConfig): Promise<CrosspostValidationResult> {
    const check = validateExternalHttpUrl(channel.endpointUrl, { requireHttps: false });
    if (!check.ok || !check.normalized) {
      return { ok: false, message: check.error || 'Укажите корректный URL шлюза/вебхука агрегатора' };
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const headers = buildAggregatorHeaders(secret, config);
      const method = config.aggregatorPingMode === 'head_check' ? 'HEAD' : (config.aggregatorMethod || 'POST');
      const res = await fetch(check.normalized, {
        method,
        headers,
        signal: controller.signal,
        body:
          method === 'HEAD'
            ? undefined
            : JSON.stringify({
                action: 'ping',
                source: 'iismm',
                targetPlatforms: config.aggregatorTargetPlatforms || [],
                timestamp: new Date().toISOString()
              })
      });
      clearTimeout(timer);
      if (res.ok || res.status === 204) {
        return {
          ok: true,
          message: `Шлюз агрегатора ответил успешно (HTTP ${res.status})`
        };
      }
      return {
        ok: false,
        message: `Шлюз агрегатора вернул HTTP ${res.status}. Проверьте URL и заголовок авторизации.`
      };
    } catch (err: any) {
      return { ok: false, message: `Ошибка связи с агрегатором: ${err?.message || 'timeout'}` };
    }
  },

  async publish(
    channel: CrosspostChannelRecord,
    secret: string,
    config: CrosspostChannelConfig,
    payload: CrosspostPayload
  ): Promise<CrosspostPublishResult> {
    const check = validateExternalHttpUrl(channel.endpointUrl, { requireHttps: false });
    if (!check.ok || !check.normalized) {
      return { ok: false, error: check.error || 'Некорректный URL шлюза агрегатора' };
    }

    const formattedText = formatPostTextForPlatform('aggregator', payload.text, payload.title, payload.linkUrl);
    const body = {
      action: 'publish',
      source: 'iismm',
      channelId: channel.id,
      channelName: channel.name,
      targetPlatforms: config.aggregatorTargetPlatforms || [],
      postId: payload.postId || '',
      title: payload.title || '',
      text: formattedText,
      rawText: payload.text,
      mediaUrls: payload.mediaUrls || [],
      linkUrl: payload.linkUrl || '',
      timestamp: new Date().toISOString()
    };

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);
      const res = await fetch(check.normalized, {
        method: config.aggregatorMethod || 'POST',
        headers: buildAggregatorHeaders(secret, config),
        body: JSON.stringify(body),
        signal: controller.signal
      });
      clearTimeout(timer);
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          ok: false,
          error: String(data?.error || data?.message || `Шлюз агрегатора вернул HTTP ${res.status}`)
        };
      }
      return {
        ok: true,
        externalPostId: String(data?.externalPostId || data?.postId || data?.id || ''),
        externalPostUrl: String(data?.externalPostUrl || data?.postUrl || data?.url || data?.link || '')
      };
    } catch (err: any) {
      return { ok: false, error: `Ошибка отправки в агрегатор: ${err?.message || 'timeout'}` };
    }
  }
};
