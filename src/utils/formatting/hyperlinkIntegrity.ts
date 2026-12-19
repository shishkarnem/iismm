export interface ExtractedHyperlink {
  url: string;
  label: string;
  normLabel: string;
}

function normalizeUrlForCompare(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/&amp;/gi, '&')
    .replace(/\/+$/, '');
}

function normalizeLabelForCompare(raw: string): string {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isValidLinkScheme(url: string): boolean {
  return /^(?:https?:\/\/|tg:\/\/)/i.test(String(url || '').trim());
}

function levenshteinDistance(a: string, b: string): number {
  const s = String(a || '');
  const t = String(b || '');
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  const rows = s.length + 1;
  const cols = t.length + 1;
  const dp: number[] = new Array(rows * cols).fill(0);
  for (let i = 0; i < rows; i++) dp[i * cols] = i;
  for (let j = 0; j < cols; j++) dp[j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[i * cols + j] = Math.min(
        dp[(i - 1) * cols + j] + 1,
        dp[i * cols + (j - 1)] + 1,
        dp[(i - 1) * cols + (j - 1)] + cost
      );
    }
  }
  return dp[s.length * cols + t.length];
}

export function extractLinksFromSource(sourceText: string): ExtractedHyperlink[] {
  const src = String(sourceText || '');
  if (!src) return [];
  const found: ExtractedHyperlink[] = [];
  const seen = new Set<string>();

  const pushLink = (urlRaw: string, labelRaw: string) => {
    const url = normalizeUrlForCompare(urlRaw);
    if (!isValidLinkScheme(url) || url.startsWith('tg://emoji')) return;
    const label = String(labelRaw || '').trim();
    const normLabel = normalizeLabelForCompare(label);
    const key = `${url.toLowerCase()}||${normLabel}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ url, label, normLabel });
  };

  // HTML <a ...href="...">label</a>
  const htmlRe = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = htmlRe.exec(src)) !== null) {
    pushLink(m[1] || m[2] || '', m[3] || '');
  }

  // Markdown [label](url) (skipping ![alt](url) and tg://emoji)
  const mdRe = /(?<!!)\[([^\]]+)\]\(((?:https?:\/\/|tg:\/\/)[^)\s]+)\)/gi;
  while ((m = mdRe.exec(src)) !== null) {
    pushLink(m[2] || '', m[1] || '');
  }

  // Bare URLs as fallback source inventory
  const bareRe = /(?:https?:\/\/|tg:\/\/)[^\s<>()"'\]]+/gi;
  while ((m = bareRe.exec(src)) !== null) {
    const cleanUrl = m[0].replace(/[.,;:!?]+$/, '');
    if (cleanUrl) pushLink(cleanUrl, '');
  }

  return found;
}

function recoverExactSourceUrl(
  candidateUrl: string,
  candidateLabel: string,
  sourceLinks: ExtractedHyperlink[]
): string {
  const normCand = normalizeUrlForCompare(candidateUrl);
  if (!normCand || sourceLinks.length === 0) return normCand;

  // 1. Exact URL match in source (preserving exact casing/path)
  const exact = sourceLinks.find((s) => s.url.toLowerCase() === normCand.toLowerCase());
  if (exact) return exact.url;

  // 2. Match by exact non-empty anchor label if unique or closest URL
  const normLbl = normalizeLabelForCompare(candidateLabel);
  if (normLbl && normLbl.length >= 3) {
    const byLabel = sourceLinks.filter((s) => s.normLabel && s.normLabel === normLbl);
    if (byLabel.length === 1) {
      return byLabel[0].url;
    }
    if (byLabel.length > 1) {
      let best = byLabel[0];
      let bestDist = levenshteinDistance(normCand.toLowerCase(), best.url.toLowerCase());
      for (const item of byLabel.slice(1)) {
        const d = levenshteinDistance(normCand.toLowerCase(), item.url.toLowerCase());
        if (d < bestDist) {
          best = item;
          bestDist = d;
        }
      }
      return best.url;
    }
  }

  // 3. Fuzzy URL typo recovery (e.g. zanyat_ai -> zanyato_ai on same host)
  try {
    const candParsed = new URL(normCand);
    const candHost = candParsed.hostname.toLowerCase();
    const candPath = candParsed.pathname;
    let bestMatch: ExtractedHyperlink | null = null;
    let bestDist = Infinity;
    for (const s of sourceLinks) {
      try {
        const sParsed = new URL(s.url);
        if (sParsed.hostname.toLowerCase() !== candHost) continue;
        if (sParsed.pathname.length < 4 || candPath.length < 4) continue;
        const dist = levenshteinDistance(candPath.toLowerCase(), sParsed.pathname.toLowerCase());
        if (dist > 0 && dist <= 2 && dist < bestDist) {
          bestDist = dist;
          bestMatch = s;
        }
      } catch {}
    }
    if (bestMatch) return bestMatch.url;
  } catch {}

  return normCand;
}

/**
 * Repairs dangling href="...">text</a>, unclosed <a href="...">text, and
 * recovers slightly corrupted URLs using links present in sourceText.
 */
export function repairDanglingHtmlAnchors(text: string): string {
  let out = String(text || '');
  if (!out) return out;

  // 1. Reattach missing "<a " before href="https://...">label</a> (only when NOT already inside <a ...>)
  out = out.replace(
    /(^|[\s>(\n\u2022\-—\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}])href\s*=\s*(?:"((?:https?:\/\/|tg:\/\/)[^"]+)"|'((?:https?:\/\/|tg:\/\/)[^']+)')\s*>([\s\S]*?)<\/a>/giu,
    (full, prefix, u1, u2, label, offset, wholeStr) => {
      const beforeWithPrefix = String(wholeStr).slice(Math.max(0, offset - 80), offset + prefix.length);
      if (/<a\b[^>]*$/i.test(beforeWithPrefix)) return full;
      return `${prefix}<a href="${normalizeUrlForCompare(u1 || u2)}">${label}</a>`;
    }
  );

  // 2. Reattach missing "<a " before href="https://...">label on a single line even when </a> is missing
  out = out.replace(
    /(^|[\s>(\n\u2022\-—\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}])href\s*=\s*(?:"((?:https?:\/\/|tg:\/\/)[^"]+)"|'((?:https?:\/\/|tg:\/\/)[^']+)')\s*>([^<\n]{1,160}?)(?=$|\n|\s+[—\-–]\s+)/giu,
    (full, prefix, u1, u2, label, offset, wholeStr) => {
      const beforeWithPrefix = String(wholeStr).slice(Math.max(0, offset - 80), offset + prefix.length);
      if (/<a\b[^>]*$/i.test(beforeWithPrefix)) return full;
      return `${prefix}<a href="${normalizeUrlForCompare(u1 || u2)}">${String(label).trim()}</a>`;
    }
  );

  // 3. Reconstruct escaped &lt;a href="..."&gt;...&lt;/a&gt;
  out = out.replace(
    /&lt;a\b([^&]*?)&gt;([\s\S]*?)&lt;\/a&gt;/gi,
    (full, rawAttrs, label) => {
      const m = String(rawAttrs).match(/href\s*=\s*(?:"([^"]+)"|'([^']+)'|&quot;([^&]+)&quot;)/i);
      const url = normalizeUrlForCompare(m?.[1] || m?.[2] || m?.[3] || '');
      if (!isValidLinkScheme(url)) return full;
      return `<a href="${url}">${label}</a>`;
    }
  );

  // 4. Close unclosed <a href="...">text at end of line or end of text
  out = out.replace(
    /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>([^<\n]{1,200}?)(?=\r?\n|$)/gi,
    (full, u1, u2, inner) => {
      if (/<\/a>/i.test(full)) return full;
      const url = normalizeUrlForCompare(u1 || u2);
      if (!isValidLinkScheme(url)) return full;
      return `<a href="${url}">${inner.trimEnd()}</a>`;
    }
  );

  return out;
}

/**
 * Normalizes multi-word Cyrillic ALL CAPS lines/phrases (like "ВСЕ КАНАЛЫ В ОДНОЙ ПАПКЕ")
 * to readable sentence case while preserving short uppercase brand acronyms (IT, AI, HR, SMM, API, RSS).
 */
export function normalizeExcessiveCyrillicCaps(text: string): string {
  const input = String(text || '');
  if (!input) return input;

  const protectedSegs: string[] = [];
  let work = input
    .replace(/<[^>]+>/g, (m) => {
      const idx = protectedSegs.length;
      protectedSegs.push(m);
      return `\uE001SEG${idx}\uE001`;
    })
    .replace(/(?:https?:\/\/|tg:\/\/)[^\s<>()"'\]]+/gi, (m) => {
      const idx = protectedSegs.length;
      protectedSegs.push(m);
      return `\uE001SEG${idx}\uE001`;
    });

  // 2+ consecutive Cyrillic ALL CAPS words (>=3 letters each) -> Sentence case (Unicode boundaries)
  work = work.replace(
    /(^|[^\p{L}\p{N}_])([А-ЯЁ]{2,}(?:\s+[А-ЯЁ]{1,}){1,})(?=$|[^\p{L}\p{N}_])/gu,
    (full, lead, phrase) => {
      const words = phrase.split(/\s+/).filter(Boolean);
      const longCapsWords = words.filter((w) => w.length >= 3);
      if (longCapsWords.length < 2) return full;
      const lower = phrase.toLowerCase();
      return `${lead}${lower.charAt(0).toUpperCase()}${lower.slice(1)}`;
    }
  );

  // Single long Cyrillic ALL CAPS words (>= 6 letters, not short acronyms)
  work = work.replace(/(^|[^\p{L}\p{N}_])([А-ЯЁ]{6,})(?=$|[^\p{L}\p{N}_])/gu, (_, lead, word) => {
    return `${lead}${word.charAt(0)}${word.slice(1).toLowerCase()}`;
  });

  return work.replace(/\uE001SEG(\d+)\uE001/g, (_, idx) => protectedSegs[Number(idx)] || '');
}

export function repairHyperlinksAndLinks(
  outputText: string,
  sourceText: string,
  format: 'v2' | 'rich' = 'v2'
): string {
  let out = repairDanglingHtmlAnchors(String(outputText || ''));
  if (!out) return out;

  // Repair malformed Markdown links:
  // 1) [label] (https://...) -> [label](https://...)
  out = out.replace(
    /(?<!!)\[([^\]\n]{1,160})\]\s+\(((?:https?:\/\/|tg:\/\/)[^)\s]+)\)/gi,
    (full, label, url) => (String(url).toLowerCase().startsWith('tg://emoji') ? full : `[${label}](${url})`)
  );
  // 2) [label]https://... (missing parentheses, as seen in condensed AI outputs) -> [label](https://...)
  out = out.replace(
    /(?<!!)\[([^\]\n]{1,160})\]((?:https?:\/\/|tg:\/\/)[^\s<>)"'\]]+)/gi,
    (full, label, rawUrl) => {
      if (String(rawUrl).toLowerCase().startsWith('tg://emoji')) return full;
      const trailingMatch = rawUrl.match(/([.,;:!?]+)$/);
      const trailing = trailingMatch ? trailingMatch[1] : '';
      const core = trailing ? rawUrl.slice(0, -trailing.length) : rawUrl;
      return core ? `[${label}](${core})${trailing}` : full;
    }
  );
  // 3) [label](https://... missing closing paren at whitespace/EOL -> [label](https://...)
  out = out.replace(
    /(?<!!)\[([^\]\n]{1,160})\]\(((?:https?:\/\/|tg:\/\/)[^\s<>)"'\]]+)(?=\s|$)/gi,
    (full, label, rawUrl) => {
      if (String(rawUrl).toLowerCase().startsWith('tg://emoji')) return full;
      const trailingMatch = rawUrl.match(/([.,;:!?]+)$/);
      const trailing = trailingMatch ? trailingMatch[1] : '';
      const core = trailing ? rawUrl.slice(0, -trailing.length) : rawUrl;
      return core ? `[${label}](${core})${trailing}` : full;
    }
  );

  const sourceLinks = extractLinksFromSource(sourceText);

  if (format === 'v2') {
    // Convert Markdown [label](url) to HTML <a> for v2 while sparing ![img](url) & tg://emoji
    out = out.replace(/(?<!!)\[([^\]]+)\]\(((?:https?:\/\/|tg:\/\/)[^)\s]+)\)/gi, (full, label, url) => {
      if (String(url).toLowerCase().startsWith('tg://emoji')) return full;
      const fixedUrl = recoverExactSourceUrl(url, label, sourceLinks);
      return `<a href="${fixedUrl}">${label}</a>`;
    });

    // Validate & recover URLs inside HTML <a href="...">label</a>
    out = out.replace(
      /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]*?)<\/a>/gi,
      (full, u1, u2, label) => {
        const rawUrl = u1 || u2 || '';
        if (!isValidLinkScheme(rawUrl)) return full;
        const fixedUrl = recoverExactSourceUrl(rawUrl, label, sourceLinks);
        return `<a href="${fixedUrl}">${label}</a>`;
      }
    );
  } else {
    // In Rich Markdown format, normalize <a href="...">label</a> to [label](url)
    out = out.replace(
      /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]*?)<\/a>/gi,
      (full, u1, u2, label) => {
        const rawUrl = u1 || u2 || '';
        if (!isValidLinkScheme(rawUrl)) return full;
        const fixedUrl = recoverExactSourceUrl(rawUrl, label, sourceLinks);
        const cleanLabel = String(label || '').replace(/<\/?(?:b|strong|i|em)>/gi, '').trim() || fixedUrl;
        return `[${cleanLabel}](${fixedUrl})`;
      }
    );

    // Also recover URLs inside Markdown [label](url)
    out = out.replace(/(?<!!)\[([^\]]+)\]\(((?:https?:\/\/|tg:\/\/)[^)\s]+)\)/gi, (full, label, url) => {
      if (String(url).toLowerCase().startsWith('tg://emoji')) return full;
      const fixedUrl = recoverExactSourceUrl(url, label, sourceLinks);
      return `[${label}](${fixedUrl})`;
    });
  }

  // Recover bare URL typos if outside tags
  if (sourceLinks.length > 0) {
    const protectedTags: string[] = [];
    out = out.replace(/<a\b[^>]*>[\s\S]*?<\/a>|\[[^\]]+\]\([^)]+\)/gi, (m) => {
      const idx = protectedTags.length;
      protectedTags.push(m);
      return `\uE002LK${idx}\uE002`;
    });
    out = out.replace(/((?:https?:\/\/|tg:\/\/)[^\s<>()"'\]]+)/gi, (rawUrl) => {
      const trailingMatch = rawUrl.match(/([.,;:!?]+)$/);
      const trailing = trailingMatch ? trailingMatch[1] : '';
      const core = trailing ? rawUrl.slice(0, -trailing.length) : rawUrl;
      const recovered = recoverExactSourceUrl(core, '', sourceLinks);
      return `${recovered}${trailing}`;
    });
    out = out.replace(/\uE002LK(\d+)\uE002/g, (_, idx) => protectedTags[Number(idx)] || '');
  }

  out = normalizeExcessiveCyrillicCaps(out);
  return out;
}
