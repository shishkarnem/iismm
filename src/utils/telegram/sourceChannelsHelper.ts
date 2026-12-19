import { normalizeHandle } from './channelCanonicalizer';

const FORBIDDEN_SOURCE_VALUES = new Set(['*', 'any', 'all', 'любой канал']);

export function normalizeSingleSourceChannelInput(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s || FORBIDDEN_SOURCE_VALUES.has(s.toLowerCase())) return '';
  if (/^https?:\/\/t\.me\/\+/i.test(s) || /^https?:\/\/t\.me\/joinchat\//i.test(s)) {
    return s;
  }
  if (/^https?:\/\/(?:t\.me|telegram\.me)\//i.test(s)) {
    const slug = s
      .replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, '')
      .split(/[/?#]/)[0]
      .replace(/^@+/, '')
      .trim();
    return slug ? `@${slug}` : '';
  }
  if (/^-?\d+$/.test(s)) return s;
  return `@${s.replace(/^@+/, '')}`;
}

export function canonicalizeSourceChannelKey(raw: unknown): string {
  const norm = normalizeSingleSourceChannelInput(raw);
  return normalizeHandle(norm || String(raw || ''));
}

export function extractSourceChannelsFromConfig(cfg?: Record<string, any> | null): string[] {
  if (!cfg || typeof cfg !== 'object') return [];
  const candidates: string[] = [];

  const pushRaw = (val: unknown) => {
    if (Array.isArray(val)) {
      for (const item of val) pushRaw(item);
      return;
    }
    if (typeof val === 'string') {
      const parts = val.split(/[,\n;]+/g);
      for (const p of parts) {
        const cleaned = normalizeSingleSourceChannelInput(p);
        if (cleaned) candidates.push(cleaned);
      }
    }
  };

  pushRaw(cfg.sourceParserChannels);
  pushRaw(cfg.sourceChannels);
  pushRaw(cfg.sourceChannelLabels);
  pushRaw(cfg.sourceParserChannel);
  pushRaw(cfg.sourceChannel);

  const seen = new Set<string>();
  const result: string[] = [];
  for (const ch of candidates) {
    const key = canonicalizeSourceChannelKey(ch);
    if (!key || FORBIDDEN_SOURCE_VALUES.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(ch);
  }
  return result;
}

export function buildSourceParserChannelsPatch(rawList: Array<string | null | undefined>): {
  sourceParserChannels: string[];
  sourceParserChannel: string;
} {
  const cleaned = extractSourceChannelsFromConfig({ sourceParserChannels: rawList });
  return {
    sourceParserChannels: cleaned,
    sourceParserChannel: cleaned[0] || ''
  };
}

export function formatSourceChannelsDisplay(list: string[], emptyFallback = 'укажите канал-источник'): string {
  if (!Array.isArray(list) || list.length === 0) return emptyFallback;
  if (list.length <= 2) return list.join(', ');
  return `${list[0]}, ${list[1]} +${list.length - 2}`;
}

export function deduplicateMonitoredChannelItems<
  T extends {
    channelKey?: string;
    chatId?: string;
    chatUsername?: string;
    chatTitle?: string;
    isAdmin?: boolean;
  }
>(items: T[]): T[] {
  if (!Array.isArray(items) || items.length <= 1) return Array.isArray(items) ? items : [];
  const norm = (v?: string) => canonicalizeSourceChannelKey(v || '');
  const groups: Array<{ keys: Set<string>; item: T }> = [];
  for (const ch of items) {
    const keys = [norm(ch.chatId), norm(ch.chatUsername), norm(ch.channelKey)].filter(Boolean);
    const match = groups.find((g) => keys.some((k) => g.keys.has(k)));
    if (!match) {
      groups.push({ keys: new Set(keys), item: ch });
    } else {
      for (const k of keys) match.keys.add(k);
      if (!match.item.isAdmin && ch.isAdmin) {
        match.item = ch;
      }
    }
  }
  return groups.map((g) => g.item);
}

