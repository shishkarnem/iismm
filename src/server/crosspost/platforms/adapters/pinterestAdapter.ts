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

function getPinterestBaseUrl(config: CrosspostChannelConfig): string {
  return config.pinterestUseSandbox
    ? 'https://api-sandbox.pinterest.com/v5'
    : 'https://api.pinterest.com/v5';
}

function buildHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  };
}

export const pinterestAdapter: CrosspostAdapter = {
  platform: 'pinterest',
  async validate(
    _channel: CrosspostChannelRecord,
    secret: string,
    config: CrosspostChannelConfig
  ): Promise<CrosspostValidationResult> {
    const token = String(secret || '').trim();
    if (!token) {
      return { ok: false, message: 'Укажите Access Token Pinterest (права: pins:write и boards:read).' };
    }

    const baseUrl = getPinterestBaseUrl(config);
    try {
      const accRes = await fetch(`${baseUrl}/user_account`, {
        headers: buildHeaders(token)
      });
      const accData: any = await accRes.json().catch(() => null);
      if (!accRes.ok) {
        return {
          ok: false,
          message:
            accData?.message ||
            `Pinterest отклонил токен (HTTP ${accRes.status}). Проверьте режим Sandbox/Основной и права pins:write, boards:read.`
        };
      }

      const username = String(accData?.username || 'Pinterest');
      let boardNote = '';
      let resolvedBoardId = String(config.pinterestBoardId || '').trim();

      const boardsRes = await fetch(`${baseUrl}/boards?page_size=15`, {
        headers: buildHeaders(token)
      });
      const boardsData: any = await boardsRes.json().catch(() => null);
      const boards = Array.isArray(boardsData?.items) ? boardsData.items : [];

      if (resolvedBoardId) {
        const matched = boards.find((b: any) => String(b?.id || '') === resolvedBoardId);
        boardNote = matched
          ? `Доска: ${matched.name} (${matched.id})`
          : `Board ID: ${resolvedBoardId}`;
      } else if (boards.length > 0) {
        resolvedBoardId = String(boards[0].id || '');
        const sample = boards
          .slice(0, 4)
          .map((b: any) => `${b.name}: ${b.id}`)
          .join('; ');
        boardNote = `Автовыбор доски «${boards[0].name}» (${resolvedBoardId}). Доступные: ${sample}`;
      } else {
        boardNote = 'В аккаунте пока не найдено досок — создайте доску в Pinterest и укажите её ID.';
      }

      return {
        ok: true,
        message: `Pinterest подключён: @${username}. ${boardNote}`,
        resolvedMeta: {
          pinterestBoardId: resolvedBoardId,
          resolvedName: username
        }
      };
    } catch (err: any) {
      return { ok: false, message: `Ошибка соединения с Pinterest: ${err?.message || 'timeout'}` };
    }
  },

  async publish(
    _channel: CrosspostChannelRecord,
    secret: string,
    config: CrosspostChannelConfig,
    payload: CrosspostPayload
  ): Promise<CrosspostPublishResult> {
    const token = String(secret || '').trim();
    const boardId = String(config.pinterestBoardId || '').trim();

    if (!token) return { ok: false, error: 'Не указан Access Token Pinterest' };
    if (!boardId) {
      return { ok: false, error: 'Не указан ID доски Pinterest (Board ID). Нажмите «Проверить» или вставьте ID доски.' };
    }

    const imageUrl = (payload.mediaUrls || []).find((u) => /^https?:\/\//i.test(u));
    if (!imageUrl) {
      return {
        ok: false,
        error: 'Pinterest принимает только пины с изображением — добавьте публичную ссылку на картинку.'
      };
    }

    const imgCheck = validateExternalHttpUrl(imageUrl, { requireHttps: false });
    if (!imgCheck.ok || !imgCheck.normalized) {
      return { ok: false, error: imgCheck.error || 'Некорректный URL изображения для Pinterest' };
    }

    const rawText = formatPostTextForPlatform('pinterest', payload.text, '', '');
    const pinTitle = String(payload.title || rawText.split('\n')[0] || 'Публикация')
      .trim()
      .slice(0, 100);
    const description = rawText.slice(0, 800);

    const body: Record<string, any> = {
      board_id: boardId,
      title: pinTitle,
      description,
      media_source: {
        source_type: 'image_url',
        url: imgCheck.normalized
      }
    };

    const cleanLink = String(payload.linkUrl || '').trim();
    if (cleanLink && /^https?:\/\//i.test(cleanLink)) {
      body.link = cleanLink.slice(0, 2000);
    }

    const baseUrl = getPinterestBaseUrl(config);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      const res = await fetch(`${baseUrl}/pins`, {
        method: 'POST',
        headers: buildHeaders(token),
        body: JSON.stringify(body),
        signal: controller.signal
      });
      clearTimeout(timer);
      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.id) {
        return {
          ok: false,
          error: data?.message || `Pinterest API вернул HTTP ${res.status}`
        };
      }
      const pinId = String(data.id);
      return {
        ok: true,
        externalPostId: pinId,
        externalPostUrl: `https://www.pinterest.com/pin/${encodeURIComponent(pinId)}/`
      };
    } catch (err: any) {
      return { ok: false, error: `Ошибка публикации в Pinterest: ${err?.message || 'timeout'}` };
    }
  }
};
