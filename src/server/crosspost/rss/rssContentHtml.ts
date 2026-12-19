import { normalizeProTalkMediaUrl } from '../../../constants/proTalkStorage';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeRssHref(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^(?:https?:\/\/|mailto:|tel:|\/)/i.test(s)) return s;
  return '';
}

function resolvePublicAssetUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  return normalizeProTalkMediaUrl(s) || s;
}

function renderInlineMarkdownToHtml(text: string): string {
  if (!text) return '';
  let out = String(text);

  const codePlaceholders: string[] = [];
  out = out.replace(/`([^`\n]+)`/g, (_m, code) => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0001CODE_${idx}\u0001`;
  });

  const linkPlaceholders: string[] = [];
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt, url) => {
    const safe = isSafeRssHref(resolvePublicAssetUrl(url));
    if (!safe) return escapeHtml(alt);
    const idx = linkPlaceholders.length;
    linkPlaceholders.push(`<img src="${escapeHtml(safe)}" alt="${escapeHtml(alt)}" loading="lazy" />`);
    return `\u0001LINK_${idx}\u0001`;
  });

  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, url) => {
    const safe = isSafeRssHref(url);
    if (!safe) return escapeHtml(label);
    const idx = linkPlaceholders.length;
    linkPlaceholders.push(
      `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
    );
    return `\u0001LINK_${idx}\u0001`;
  });

  out = escapeHtml(out);
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  out = out.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>');
  out = out.replace(/  \n/g, '<br />\n');
  out = out.replace(/\n/g, '<br />\n');

  out = out.replace(/\u0001LINK_(\d+)\u0001/g, (_m, i) => linkPlaceholders[Number(i)] || '');
  out = out.replace(/\u0001CODE_(\d+)\u0001/g, (_m, i) => codePlaceholders[Number(i)] || '');
  return out;
}

function renderTgVideoHtml(item: any, postUrl?: string): string {
  if (!item || typeof item !== 'object') return '';
  const cap = item.caption ? `<figcaption>${escapeHtml(item.caption)}</figcaption>` : '';
  const playableUrl = !item.tooLarge ? isSafeRssHref(resolvePublicAssetUrl(item.url)) : '';
  if (playableUrl) {
    return `<figure><video controls autoplay muted loop playsinline preload="auto" src="${escapeHtml(playableUrl)}"></video>${cap}</figure>`;
  }
  const posterUrl = isSafeRssHref(resolvePublicAssetUrl(item.posterUrl));
  const tgLink = isSafeRssHref(item.postUrl || postUrl || '');
  const sizeTxt = typeof item.sizeMb === 'number' && item.sizeMb > 0 ? ` (${item.sizeMb} МБ)` : '';
  const posterTag = posterUrl
    ? `<img src="${escapeHtml(posterUrl)}" alt="${escapeHtml(item.caption || 'Видео')}" loading="lazy" />`
    : '';
  const linkHtml = tgLink
    ? `<a href="${escapeHtml(tgLink)}" target="_blank" rel="noopener noreferrer">Смотреть видео в Telegram</a>`
    : 'Видео доступно в Telegram';
  return `<figure>${posterTag}<figcaption>${item.caption ? `${escapeHtml(item.caption)} — ` : ''}Видео${escapeHtml(sizeTxt)}: ${linkHtml}</figcaption></figure>`;
}

function renderTgGalleryHtml(items: any[], postUrl?: string): string {
  if (!Array.isArray(items) || items.length === 0) return '';
  const inner = items
    .map((item) => {
      if (!item || typeof item !== 'object') return '';
      if (item.type === 'video' || item.type === 'animation') {
        return renderTgVideoHtml(item, postUrl);
      }
      const imgUrl = isSafeRssHref(resolvePublicAssetUrl(item.url));
      if (!imgUrl) return '';
      const cap = item.caption ? `<figcaption>${escapeHtml(item.caption)}</figcaption>` : '';
      return `<figure><img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(item.caption || 'Изображение')}" loading="lazy" />${cap}</figure>`;
    })
    .filter(Boolean)
    .join('\n');
  return inner ? `<div class="tg-gallery">\n${inner}\n</div>` : '';
}

function renderTgButtonsHtml(rows: any[]): string {
  if (!Array.isArray(rows) || rows.length === 0) return '';
  return rows
    .filter((row) => Array.isArray(row))
    .map((row) => {
      const links = row
        .filter((b: any) => b?.text && isSafeRssHref(b?.url))
        .map(
          (b: any) =>
            `<a href="${escapeHtml(b.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.text)}</a>`
        );
      return links.length > 0 ? `<p class="tg-buttons">${links.join(' · ')}</p>` : '';
    })
    .filter(Boolean)
    .join('\n');
}

function renderTgCollapseHtml(data: any, postUrl?: string): string {
  if (!data || !String(data.markdown || '').trim()) return '';
  const innerHtml = convertMarkdownToRssHtml(String(data.markdown), postUrl);
  if (data.summary) {
    const openAttr = data.isOpen ? ' open' : '';
    return `<details${openAttr}><summary>${escapeHtml(data.summary)}</summary>${innerHtml}</details>`;
  }
  const cite = data.credit ? `<cite>— ${escapeHtml(data.credit)}</cite>` : '';
  return `<blockquote class="tg-expandable-quote">${innerHtml}${cite}</blockquote>`;
}

export function convertMarkdownToRssHtml(markdown: string, postUrl?: string): string {
  const src = String(markdown || '').replace(/\r\n/g, '\n').trim();
  if (!src) return '';

  // If legacy HTML v2 post (contains HTML tags without markdown fences), preserve safe paragraphs/breaks cleanly
  const hasRichOrMarkdownSyntax =
    /```|^(?:#{1,6}\s|>|\s*[-*]\s|\s*\d+\.\s|\|.+\|)|\[[^\]]+\]\(https?:\/\//m.test(src);
  if (!hasRichOrMarkdownSyntax && /<(?:b|strong|i|em|u|s|code|blockquote|a)\b/i.test(src)) {
    return src
      .split(/\n{2,}/)
      .map((para) => `<p>${para.replace(/\n/g, '<br />\n')}</p>`)
      .join('\n');
  }

  const lines = src.split('\n');
  const htmlParts: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim().toLowerCase();
      const bodyLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        bodyLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) i++;
      const fenceBody = bodyLines.join('\n').trim();

      if (lang === 'tg-video' || lang === 'tg-gallery' || lang === 'tg-buttons' || lang === 'tg-collapse') {
        try {
          const parsed = JSON.parse(fenceBody);
          if (lang === 'tg-video') htmlParts.push(renderTgVideoHtml(parsed, postUrl));
          else if (lang === 'tg-gallery') htmlParts.push(renderTgGalleryHtml(parsed, postUrl));
          else if (lang === 'tg-buttons') htmlParts.push(renderTgButtonsHtml(parsed));
          else htmlParts.push(renderTgCollapseHtml(parsed, postUrl));
          continue;
        } catch {}
      }

      htmlParts.push(`<pre><code>${escapeHtml(fenceBody)}</code></pre>`);
      continue;
    }

    const hMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (hMatch) {
      const lvl = hMatch[1].length;
      htmlParts.push(`<h${lvl}>${renderInlineMarkdownToHtml(hMatch[2])}</h${lvl}>`);
      i++;
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      htmlParts.push('<hr />');
      i++;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      htmlParts.push(`<blockquote><p>${renderInlineMarkdownToHtml(qLines.join('\n'))}</p></blockquote>`);
      continue;
    }

    const nextTrimmed = i + 1 < lines.length ? lines[i + 1].trim() : '';
    if (trimmed.includes('|') && /^\|?(?:\s*:?-{1,}:?\s*\|)+\s*:?-{1,}:?\s*\|?$/.test(nextTrimmed)) {
      const splitCells = (line: string) =>
        line
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = splitCells(raw);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && !lines[i].trim().startsWith('#')) {
        bodyRows.push(splitCells(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInlineMarkdownToHtml(h)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${bodyRows
        .map((r) => `<tr>${headers.map((_h, cIdx) => `<td>${renderInlineMarkdownToHtml(r[cIdx] || '')}</td>`).join('')}</tr>`)
        .join('')}</tbody>`;
      htmlParts.push(`<table>${thead}${tbody}</table>`);
      continue;
    }

    if (/^[-*]\s+\[[ xX]\]\s+/.test(trimmed) || /^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      const isOrdered = /^\d+\.\s+/.test(trimmed);
      const itemsHtml: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        const taskM = cur.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
        const ulM = cur.match(/^[-*]\s+(.+)$/);
        const olM = cur.match(/^\d+\.\s+(.+)$/);
        if (taskM) {
          const checked = taskM[1].toLowerCase() === 'x';
          itemsHtml.push(`<li>${checked ? '☑' : '☐'} ${renderInlineMarkdownToHtml(taskM[2])}</li>`);
          i++;
        } else if (!isOrdered && ulM) {
          itemsHtml.push(`<li>${renderInlineMarkdownToHtml(ulM[1])}</li>`);
          i++;
        } else if (isOrdered && olM) {
          itemsHtml.push(`<li>${renderInlineMarkdownToHtml(olM[1])}</li>`);
          i++;
        } else {
          break;
        }
      }
      const tag = isOrdered ? 'ol' : 'ul';
      htmlParts.push(`<${tag}>${itemsHtml.join('')}</${tag}>`);
      continue;
    }

    const paraLines: string[] = [raw];
    i++;
    while (i < lines.length) {
      const nxt = lines[i].trim();
      if (
        !nxt ||
        nxt.startsWith('```') ||
        /^#{1,6}\s/.test(nxt) ||
        /^---+$/.test(nxt) ||
        nxt.startsWith('>') ||
        /^[-*]\s+/.test(nxt) ||
        /^\d+\.\s+/.test(nxt)
      ) {
        break;
      }
      paraLines.push(lines[i]);
      i++;
    }
    htmlParts.push(`<p>${renderInlineMarkdownToHtml(paraLines.join('\n'))}</p>`);
  }

  return htmlParts.filter(Boolean).join('\n');
}
