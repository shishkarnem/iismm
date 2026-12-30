import {
  formatPostTextForPlatform,
  safeFetchExternalMediaBuffer,
  splitTextIntoChunks,
  validateExternalHttpUrl,
  type CrosspostAdapter,
  type CrosspostChannelConfig,
  type CrosspostChannelRecord,
  type CrosspostPayload,
  type CrosspostPublishResult,
  type CrosspostValidationResult
} from '../platformTypes';

const DISCORD_ALLOWED_HOSTS = ['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com'];

async function validateDiscordWebhook(url: string): Promise<CrosspostValidationResult> {
  const check = validateExternalHttpUrl(url, { allowedHosts: DISCORD_ALLOWED_HOSTS, requireHttps: true });
  if (!check.ok || !check.normalized) {
    return { ok: false, message: check.error || 'Некорректный Webhook URL Discord' };
  }
  if (!check.normalized.includes('/api/webhooks/')) {
    return { ok: false, message: 'URL должен быть ссылкой на Discord Webhook (/api/webhooks/...)' };
  }
  try {
    const res = await fetch(check.normalized, { method: 'GET' });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.id) {
      return { ok: false, message: data?.message || `Discord отклонил Webhook (HTTP ${res.status})` };
    }
    return {
      ok: true,
      message: `Webhook подключён: ${data.name || data.id} (канал ${data.channel_id || '—'})`,
      resolvedMeta: {
        discordMode: 'webhook',
        discordChannelId: String(data.channel_id || ''),
        resolvedName: String(data.name || '')
      }
    };
  } catch (err: any) {
    return { ok: false, message: `Ошибка связи с Discord: ${err?.message || 'timeout'}` };
  }
}

async function validateDiscordBot(token: string, channelId?: string): Promise<CrosspostValidationResult> {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) return { ok: false, message: 'Укажите токен Discord-бота' };
  try {
    const meRes = await fetch('https://discord.com/api/v10/users/@me', {
      headers: { Authorization: `Bot ${cleanToken}` }
    });
    const meData: any = await meRes.json().catch(() => null);
    if (!meRes.ok || !meData?.id) {
      return { ok: false, message: meData?.message || `Неверный токен бота Discord (HTTP ${meRes.status})` };
    }
    let chLabel = '';
    if (channelId) {
      const chRes = await fetch(`https://discord.com/api/v10/channels/${encodeURIComponent(channelId)}`, {
        headers: { Authorization: `Bot ${cleanToken}` }
      });
      const chData: any = await chRes.json().catch(() => null);
      if (!chRes.ok) {
        return { ok: false, message: chData?.message || `Бот не видит канал ${channelId} (HTTP ${chRes.status})` };
      }
      chLabel = ` → канал #${chData.name || channelId}`;
    }
    return {
      ok: true,
      message: `Бот @${meData.username || meData.id} подключён${chLabel}`,
      resolvedMeta: { discordMode: 'bot', resolvedName: String(meData.username || '') }
    };
  } catch (err: any) {
    return { ok: false, message: `Ошибка связи с Discord API: ${err?.message || 'timeout'}` };
  }
}

export const discordAdapter: CrosspostAdapter = {
  platform: 'discord',
  async validate(channel: CrosspostChannelRecord, secret: string, config: CrosspostChannelConfig): Promise<CrosspostValidationResult> {
    if (config.discordMode === 'bot') {
      return validateDiscordBot(secret, config.discordChannelId);
    }
    return validateDiscordWebhook(channel.endpointUrl);
  },

  async publish(
    channel: CrosspostChannelRecord,
    secret: string,
    config: CrosspostChannelConfig,
    payload: CrosspostPayload
  ): Promise<CrosspostPublishResult> {
    const formatted = formatPostTextForPlatform('discord', payload.text, payload.title, payload.linkUrl);
    const chunks = splitTextIntoChunks(formatted, 1950);
    const mediaUrls = (payload.mediaUrls || []).filter((u) => /^https?:\/\//i.test(u)).slice(0, 10);

    const isBot = config.discordMode === 'bot';
    let targetUrl = '';
    const baseHeaders: Record<string, string> = {};

    if (isBot) {
      if (!secret || !config.discordChannelId) {
        return { ok: false, error: 'Для режима бота Discord укажите токен и ID канала' };
      }
      targetUrl = `https://discord.com/api/v10/channels/${encodeURIComponent(config.discordChannelId)}/messages`;
      baseHeaders.Authorization = `Bot ${secret}`;
    } else {
      const check = validateExternalHttpUrl(channel.endpointUrl, { allowedHosts: DISCORD_ALLOWED_HOSTS, requireHttps: true });
      if (!check.ok || !check.normalized) {
        return { ok: false, error: check.error || 'Некорректный Discord Webhook URL' };
      }
      targetUrl = `${check.normalized}${check.normalized.includes('?') ? '&' : '?'}wait=true`;
    }

    let firstMsgId = '';
    let firstMsgUrl = '';
    let warning = '';

    for (let i = 0; i < chunks.length; i++) {
      const isLast = i === chunks.length - 1;
      const bodyPayload: Record<string, any> = {
        content: chunks[i],
        allowed_mentions: { parse: [] }
      };
      if (!isBot && config.discordUsername) bodyPayload.username = config.discordUsername.slice(0, 80);
      if (!isBot && config.discordAvatarUrl && /^https?:\/\//i.test(config.discordAvatarUrl)) {
        bodyPayload.avatar_url = config.discordAvatarUrl;
      }

      let res: Response;
      if (isLast && mediaUrls.length > 0) {
        const fetchedFiles: Array<{ buffer: Buffer; contentType: string; filename: string }> = [];
        for (const u of mediaUrls) {
          const downloaded = await safeFetchExternalMediaBuffer(u, 8 * 1024 * 1024);
          if (downloaded.ok && downloaded.buffer) {
            fetchedFiles.push({
              buffer: downloaded.buffer,
              contentType: downloaded.contentType || 'application/octet-stream',
              filename: downloaded.filename || 'file.jpg'
            });
          }
        }
        if (fetchedFiles.length > 0) {
          const form = new FormData();
          form.append('payload_json', JSON.stringify(bodyPayload));
          fetchedFiles.forEach((f, idx) => {
            form.append(
              `files[${idx}]`,
              new Blob([new Uint8Array(f.buffer)], { type: f.contentType }),
              f.filename
            );
          });
          res = await fetch(targetUrl, { method: 'POST', headers: baseHeaders, body: form });
        } else {
          warning = 'Медиафайлы не удалось скачать — отправлены как ссылки';
          bodyPayload.content = `${chunks[i]}\n\n${mediaUrls.join('\n')}`.slice(0, 1990);
          res = await fetch(targetUrl, {
            method: 'POST',
            headers: { ...baseHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify(bodyPayload)
          });
        }
      } else {
        res = await fetch(targetUrl, {
          method: 'POST',
          headers: { ...baseHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyPayload)
        });
      }

      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          ok: false,
          error: data?.message || `Discord вернул ошибку HTTP ${res.status}`
        };
      }

      if (i === 0 && data?.id) {
        firstMsgId = String(data.id);
        const guildPart = data.guild_id ? String(data.guild_id) : '';
        const chPart = String(data.channel_id || config.discordChannelId || '');
        if (guildPart && chPart) {
          firstMsgUrl = `https://discord.com/channels/${guildPart}/${chPart}/${firstMsgId}`;
        }
      }
    }

    return {
      ok: true,
      externalPostId: firstMsgId,
      externalPostUrl: firstMsgUrl,
      warning: warning || undefined
    };
  }
};
