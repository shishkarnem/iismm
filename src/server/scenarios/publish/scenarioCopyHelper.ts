type ExecDbLike = { exec: (sql: string, params?: any[]) => any[] };

const SENSITIVE_OR_DEST_KEY_EXACT = new Set([
  'channel',
  'channelId',
  'channel_id',
  'channelIds',
  'channel_ids',
  'channels',
  'targetChannel',
  'target_channel',
  'targetChannels',
  'target_channels',
  'targetChannelId',
  'target_channel_id',
  'targetChannelIds',
  'target_channel_ids',
  'selectedChannel',
  'selectedChannels',
  'tgChatId',
  'tg_chat_id',
  'tgChannelId',
  'tg_channel_id',
  'tgChannelIds',
  'telegramChatId',
  'telegramChannelId',
  'telegramChannelIds',
  'chatId',
  'chat_id',
  'chatIds',
  'vkTargetId',
  'vkTargetIds',
  'vkGroupId',
  'vkGroupIds',
  'vkOwnerId',
  'vkOwnerIds',
  'vkTargets',
  'okTargetId',
  'okTargetIds',
  'okGroupId',
  'okGroupIds',
  'okAccountId',
  'okTargets',
  'recipient',
  'recipients',
  'destination',
  'destinations',
  'targetUserId',
  'ownerId',
  'accountId',
  'accountIds',
  'publishChannels',
  'publishTargets',
  'crosspostTargets',
  'sourceChannelId',
  'sourceChatId',
  'sourceGroupId',
  'vkSourceGroupId',
  'okSourceGroupId'
]);

const SECRET_KEY_PATTERN = /(?:token|secret|apikey|api_key|password|credential|privatekey|private_key)/i;

function sanitizeNodeConfigValue(value: any, key?: string): any {
  if (key && SECRET_KEY_PATTERN.test(key)) {
    return undefined;
  }
  if (key && SENSITIVE_OR_DEST_KEY_EXACT.has(key)) {
    if (Array.isArray(value)) return [];
    if (typeof value === 'string') return '';
    return undefined;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeNodeConfigValue(item))
      .filter((item) => item !== undefined);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY_PATTERN.test(k)) continue;
      if (SENSITIVE_OR_DEST_KEY_EXACT.has(k)) {
        if (Array.isArray(v)) out[k] = [];
        else if (typeof v === 'string') out[k] = '';
        continue;
      }
      const next = sanitizeNodeConfigValue(v, k);
      if (next !== undefined) out[k] = next;
    }
    return out;
  }
  return value;
}

export function cloneAndSanitizeScenarioGraph(
  rawNodes: any[],
  rawEdges: any[]
): { nodes: any[]; edges: any[]; clearedDestinationsCount: number } {
  const idMap = new Map<string, string>();
  const tsSuffix = Date.now().toString(36);
  let clearedDestinationsCount = 0;

  const nodes = Array.isArray(rawNodes)
    ? rawNodes.map((node: any, idx: number) => {
        const oldId = String(node?.id || `node_${idx}`);
        const newId = `node_${tsSuffix}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
        idMap.set(oldId, newId);
        const cloned = JSON.parse(JSON.stringify(node || {}));
        delete cloned.lastOutput;
        delete cloned.lastError;
        delete cloned.lastRunAt;
        if (cloned.config && typeof cloned.config === 'object') {
          for (const [k, v] of Object.entries(cloned.config)) {
            if (
              (SENSITIVE_OR_DEST_KEY_EXACT.has(k) || SECRET_KEY_PATTERN.test(k)) &&
              ((Array.isArray(v) && v.length > 0) ||
                (typeof v === 'string' && v.trim().length > 0) ||
                (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0))
            ) {
              clearedDestinationsCount += 1;
            }
          }
          cloned.config = sanitizeNodeConfigValue(cloned.config);
        }
        return { ...cloned, id: newId };
      })
    : [];

  const edges = Array.isArray(rawEdges)
    ? rawEdges.map((edge: any, idx: number) => {
        const cloned = JSON.parse(JSON.stringify(edge || {}));
        return {
          ...cloned,
          id: `edge_${tsSuffix}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          sourceNodeId: idMap.get(String(edge?.sourceNodeId)) || edge?.sourceNodeId,
          targetNodeId: idMap.get(String(edge?.targetNodeId)) || edge?.targetNodeId
        };
      })
    : [];

  return { nodes, edges, clearedDestinationsCount };
}

export function isScenarioReferencedByPublicPost(
  sqlDb: ExecDbLike | null | undefined,
  scenarioId: string
): boolean {
  const cleanId = String(scenarioId || '').trim();
  if (!sqlDb || !cleanId) return false;
  try {
    const res = sqlDb.exec(
      `SELECT id FROM posts
       WHERE status IN ('published', 'опубликован')
         AND (scenario_id = ? OR style_meta_json LIKE ?)
       LIMIT 1`,
      [cleanId, `%"scenarioId":"${cleanId.replace(/["%_\\]/g, '')}"%`]
    );
    return Boolean(res?.[0]?.values?.length);
  } catch {
    return false;
  }
}

export function canUserCopyScenario(params: {
  source: { id?: string; userId?: string; visibility?: string };
  requesterUserId: string;
  sqlDb?: ExecDbLike | null;
}): boolean {
  const reqUid = String(params.requesterUserId || '').trim();
  if (!reqUid || reqUid === 'guest' || reqUid === 'anonymous') return false;
  const ownerId = String(params.source.userId || '').trim();
  if (ownerId && ownerId === reqUid) return true;
  const vis = String(params.source.visibility || '').trim().toLowerCase();
  if (vis === 'public' || vis === 'team') return true;
  if (params.source.id && isScenarioReferencedByPublicPost(params.sqlDb, String(params.source.id))) {
    return true;
  }
  return false;
}
