import { isSafePublicUrl } from './parserUrlAndSafety';
import {
  preserveTelegramLineBreaks,
  telegramEntitiesToMarkdown,
  wrapWithWhitespacePreserved
} from './parserV2Markdown';

export interface TgMediaRenderItem {
  type: 'photo' | 'video' | 'animation' | 'document' | 'audio' | 'voice';
  url?: string;
  posterUrl?: string;
  postUrl?: string;
  tooLarge?: boolean;
  sizeMb?: number;
  width?: number;
  height?: number;
  duration?: number;
  caption?: string;
  fileName?: string;
  mimeType?: string;
}

export interface TgRichButtonItem {
  text: string;
  url: string;
}

export interface RichMediaDownloadRequest {
  fileId: string;
  fileUniqueId?: string;
  expectedSize?: number;
  fileType: 'photo' | 'video' | 'animation' | 'document' | 'audio' | 'voice';
  defaultExt: string;
  defaultMime: string;
  fileName?: string;
  cover?: any[];
  thumbnail?: any;
  thumb?: any;
  width?: number;
  height?: number;
  duration?: number;
}

export interface RichMediaDownloadResult {
  ok: boolean;
  url?: string;
  posterUrl?: string;
  tooLarge?: boolean;
  sizeMb?: number;
  sizeBytes?: number;
}

export interface RichRenderContext {
  postUrl: string;
  maxBytes: number;
  skipMediaDownload?: boolean;
  counter: { n: number };
  collectedPlainLines: string[];
  collectedMedia: TgMediaRenderItem[];
  downloadMedia: (req: RichMediaDownloadRequest) => Promise<RichMediaDownloadResult>;
}

export function richTextToPlain(rt: any): string {
  if (rt === null || rt === undefined) return '';
  if (typeof rt === 'string') return rt;
  if (Array.isArray(rt)) return rt.map((item) => richTextToPlain(item)).join('');
  if (typeof rt !== 'object') return String(rt);

  if (rt.type === 'custom_emoji') return String(rt.alternative_text || '');
  if (rt.type === 'mathematical_expression') return String(rt.expression || '');
  if (rt.type === 'button' && rt.button) return richTextToPlain(rt.button.text);
  if (rt.text !== undefined) return richTextToPlain(rt.text);
  if (rt.type === 'date_time' && typeof rt.unix_time === 'number') {
    return new Date(rt.unix_time * 1000).toLocaleString('ru-RU');
  }
  return '';
}

export function richTextToMarkdown(rt: any): string {
  if (rt === null || rt === undefined) return '';
  if (typeof rt === 'string') return rt;
  if (Array.isArray(rt)) return rt.map((item) => richTextToMarkdown(item)).join('');
  if (typeof rt !== 'object') return String(rt);

  const type = String(rt.type || '');
  const inner = rt.text !== undefined ? richTextToMarkdown(rt.text) : '';
  const plain = richTextToPlain(rt.text);

  switch (type) {
    case 'bold':
    case 'marked':
      return wrapWithWhitespacePreserved(inner, '**', '**');
    case 'italic':
      return wrapWithWhitespacePreserved(inner, '*', '*');
    case 'strikethrough':
      return wrapWithWhitespacePreserved(inner, '~~', '~~');
    case 'code': {
      const cleanPlain = plain.replace(/`/g, '');
      return cleanPlain.includes('\n')
        ? wrapWithWhitespacePreserved(cleanPlain, '`', '`')
        : `\`${cleanPlain}\``;
    }
    case 'mathematical_expression':
      return rt.expression ? `\`${String(rt.expression).replace(/`/g, '')}\`` : '';
    case 'custom_emoji':
      return String(rt.alternative_text || '');
    case 'url': {
      const rawUrl = String(rt.url || '').trim();
      const candidate = /^https?:\/\/|^tg:\/\//i.test(rawUrl) ? rawUrl : rawUrl ? `https://${rawUrl}` : '';
      const safe = isSafePublicUrl(candidate);
      const label = inner || rawUrl;
      return safe ? `[${label}](${safe})` : label;
    }
    case 'email_address': {
      const email = String(rt.email_address || plain || '').trim();
      return email ? `[${inner || email}](mailto:${email})` : inner;
    }
    case 'phone_number': {
      const tel = String(rt.phone_number || plain || '').trim().replace(/[^\d+]/g, '');
      return tel ? `[${inner || rt.phone_number}](tel:${tel})` : inner;
    }
    case 'mention': {
      const handle = String(rt.username || plain || '').trim().replace(/^@/, '');
      return handle ? `[${inner || `@${handle}`}](https://t.me/${encodeURIComponent(handle)})` : inner;
    }
    case 'text_mention': {
      const handle = rt.user?.username ? String(rt.user.username).replace(/^@/, '') : '';
      return handle ? `[${inner}](https://t.me/${encodeURIComponent(handle)})` : inner;
    }
    case 'button': {
      const btn = rt.button;
      if (!btn) return '';
      const btnLabel = richTextToPlain(btn.text).trim();
      if (!btnLabel) return '';
      if (btn.disabled) return btnLabel;
      const safe = isSafePublicUrl(btn.url || btn.web_app?.url || '');
      return safe ? `[${btnLabel}](${safe})` : btnLabel;
    }
    case 'date_time': {
      if (inner) return inner;
      if (typeof rt.unix_time === 'number') return new Date(rt.unix_time * 1000).toLocaleString('ru-RU');
      return '';
    }
    case 'anchor':
      return '';
    default:
      return inner || richTextToPlain(rt);
  }
}

export function extractRichButtons(buttons: any[], postUrl?: string): TgRichButtonItem[] {
  if (!Array.isArray(buttons)) return [];
  const row: TgRichButtonItem[] = [];
  for (const btn of buttons) {
    if (!btn) continue;
    const text = richTextToPlain(btn.text).trim() || String(btn.label || '').trim();
    if (!text) continue;
    const url = isSafePublicUrl(btn.url || btn.web_app?.url || '') || (postUrl ? isSafePublicUrl(postUrl) : '');
    if (url && !btn.disabled) {
      row.push({ text, url });
    }
  }
  return row;
}

function escapeMarkdownTableCell(val: string): string {
  return String(val || '').replace(/\r\n/g, '\n').replace(/\n+/g, ' ').replace(/\|/g, '\\|').trim();
}

function formatRomanNumeral(num: number, upper: boolean): string {
  const table: Array<[number, string]> = [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'],
    [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'],
    [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']
  ];
  let n = Math.max(1, Math.min(3999, Math.floor(num)));
  let res = '';
  for (const [v, s] of table) {
    while (n >= v) {
      res += s;
      n -= v;
    }
  }
  return upper ? res.toUpperCase() : res;
}

function formatCaptionSuffix(captionObj: any): string {
  if (!captionObj) return '';
  const txt = richTextToMarkdown(captionObj.text).trim();
  const credit = richTextToMarkdown(captionObj.credit).trim();
  if (txt && credit) return `${txt} — *${credit}*`;
  return txt || (credit ? `*${credit}*` : '');
}

async function resolveVideoOrAnimItem(
  mediaObj: any,
  isAnim: boolean,
  ctx: RichRenderContext,
  caption?: string
): Promise<TgMediaRenderItem> {
  const fileSize = Number(mediaObj?.file_size || 0);
  const sizeMb = fileSize > 0 ? Number((fileSize / (1024 * 1024)).toFixed(2)) : undefined;

  if (ctx.skipMediaDownload || !mediaObj?.file_id) {
    return {
      type: isAnim ? 'animation' : 'video',
      tooLarge: Boolean(fileSize > ctx.maxBytes),
      postUrl: ctx.postUrl,
      sizeMb,
      width: mediaObj?.width,
      height: mediaObj?.height,
      duration: mediaObj?.duration,
      ...(caption ? { caption } : {})
    };
  }

  ctx.counter.n++;
  const dl = await ctx.downloadMedia({
    fileId: mediaObj.file_id,
    fileUniqueId: mediaObj.file_unique_id,
    expectedSize: fileSize,
    fileType: isAnim ? 'animation' : 'video',
    defaultExt: 'mp4',
    defaultMime: mediaObj.mime_type || 'video/mp4',
    fileName: mediaObj.file_name,
    cover: mediaObj.cover,
    thumbnail: mediaObj.thumbnail,
    thumb: mediaObj.thumb,
    width: mediaObj.width,
    height: mediaObj.height,
    duration: mediaObj.duration
  });

  if (dl.tooLarge || !dl.ok || !dl.url) {
    return {
      type: isAnim ? 'animation' : 'video',
      tooLarge: Boolean(dl.tooLarge),
      postUrl: ctx.postUrl,
      posterUrl: dl.posterUrl,
      sizeMb: dl.sizeMb ?? sizeMb,
      width: mediaObj?.width,
      height: mediaObj?.height,
      duration: mediaObj?.duration,
      fileName: mediaObj?.file_name,
      mimeType: mediaObj?.mime_type,
      ...(caption ? { caption } : {})
    };
  }

  return {
    type: isAnim ? 'animation' : 'video',
    tooLarge: false,
    url: dl.url,
    posterUrl: dl.posterUrl,
    postUrl: ctx.postUrl,
    sizeMb: dl.sizeMb ?? sizeMb,
    width: mediaObj?.width,
    height: mediaObj?.height,
    duration: mediaObj?.duration,
    fileName: mediaObj?.file_name,
    mimeType: mediaObj?.mime_type,
    ...(caption ? { caption } : {})
  };
}

export async function renderRichBlocksToMarkdown(blocks: any[], ctx: RichRenderContext): Promise<string> {
  if (!Array.isArray(blocks) || blocks.length === 0) return '';
  const chunks: string[] = [];

  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;
    switch (String(block.type || '')) {
      case 'paragraph': {
        const md = preserveTelegramLineBreaks(richTextToMarkdown(block.text).trim());
        const plain = richTextToPlain(block.text).trim();
        if (plain) ctx.collectedPlainLines.push(...plain.split('\n').filter((l) => l.trim()));
        if (md) chunks.push(md);
        break;
      }
      case 'heading': {
        const md = richTextToMarkdown(block.text).trim();
        const plain = richTextToPlain(block.text).trim();
        if (plain) ctx.collectedPlainLines.push(plain);
        if (md) chunks.push(`${'#'.repeat(Math.min(6, Math.max(1, Number(block.size || 2))))} ${md}`);
        break;
      }
      case 'pre': {
        const code = richTextToPlain(block.text);
        const lang = String(block.language || '').replace(/[^a-zA-Z0-9_-]/g, '');
        if (code) chunks.push(`\`\`\`${lang}\n${code}\n\`\`\``);
        break;
      }
      case 'footer': {
        const md = richTextToMarkdown(block.text).trim();
        const plain = richTextToPlain(block.text).trim();
        if (plain) ctx.collectedPlainLines.push(plain);
        if (md) chunks.push(`*${md}*`);
        break;
      }
      case 'divider':
        chunks.push('---');
        break;
      case 'mathematical_expression': {
        const expr = String(block.expression || '').trim();
        if (expr) chunks.push(`\`\`\`latex\n${expr}\n\`\`\``);
        break;
      }
      case 'anchor':
        break;
      case 'list': {
        const items: any[] = Array.isArray(block.items) ? block.items : [];
        const lines: string[] = [];
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (!item) continue;
          const itemMd = (await renderRichBlocksToMarkdown(item.blocks || [], ctx)).trim();
          if (!itemMd) continue;

          let marker = '-';
          if (item.has_checkbox) {
            marker = item.is_checked ? '- [x]' : '- [ ]';
          } else if (item.type === 'a' || item.type === 'A') {
            const num = typeof item.value === 'number' ? item.value : i + 1;
            const ch = String.fromCharCode(((num - 1) % 26) + (item.type === 'A' ? 65 : 97));
            marker = `**${ch}.**`;
          } else if (item.type === 'i' || item.type === 'I') {
            const num = typeof item.value === 'number' ? item.value : i + 1;
            marker = `**${formatRomanNumeral(num, item.type === 'I')}.**`;
          } else if (item.type === '1' || typeof item.value === 'number') {
            marker = `${typeof item.value === 'number' ? item.value : i + 1}.`;
          }

          const itemLines = itemMd.split('\n');
          lines.push(`${marker} ${itemLines[0]}`);
          for (let j = 1; j < itemLines.length; j++) lines.push(`  ${itemLines[j]}`);
        }
        if (lines.length > 0) chunks.push(lines.join('\n'));
        break;
      }
      case 'blockquote': {
        const innerMd = preserveTelegramLineBreaks((await renderRichBlocksToMarkdown(block.blocks || [], ctx)).trim());
        const creditMd = block.credit ? richTextToMarkdown(block.credit).trim() : '';
        if (innerMd) {
          const quoted = innerMd.split('\n').map((l) => (l.trim() ? `> ${l}` : '>')).join('\n');
          chunks.push(creditMd ? `${quoted}\n>\n> — *${creditMd}*` : quoted);
        }
        break;
      }
      case 'expandable_blockquote': {
        const rawInnerMd = Array.isArray(block.blocks)
          ? (await renderRichBlocksToMarkdown(block.blocks, ctx)).trim()
          : richTextToMarkdown(block.text).trim();
        const innerMd = preserveTelegramLineBreaks(rawInnerMd);
        const creditMd = block.credit ? richTextToPlain(block.credit).trim() : '';
        if (innerMd) {
          if (block.text) {
            const plain = richTextToPlain(block.text).trim();
            if (plain) ctx.collectedPlainLines.push(...plain.split('\n').filter((l) => l.trim()));
          }
          chunks.push(
            `\`\`\`tg-collapse\n${JSON.stringify({ markdown: innerMd, ...(creditMd ? { credit: creditMd } : {}) })}\n\`\`\``
          );
        }
        break;
      }
      case 'details': {
        const summary = richTextToPlain(block.summary).trim();
        if (summary) ctx.collectedPlainLines.push(summary);
        const innerMd = (await renderRichBlocksToMarkdown(block.blocks || [], ctx)).trim();
        if (innerMd) {
          chunks.push(
            `\`\`\`tg-collapse\n${JSON.stringify({
              markdown: innerMd,
              summary: summary || 'Подробности',
              isOpen: Boolean(block.is_open)
            })}\n\`\`\``
          );
        }
        break;
      }
      case 'pullquote': {
        const quoteMd = richTextToMarkdown(block.text).trim();
        const plain = richTextToPlain(block.text).trim();
        if (plain) ctx.collectedPlainLines.push(plain);
        const creditMd = block.credit ? richTextToMarkdown(block.credit).trim() : '';
        if (quoteMd) {
          const quoted = quoteMd.split('\n').map((l) => `> ${l}`).join('\n');
          chunks.push(creditMd ? `${quoted}\n> — *${creditMd}*` : quoted);
        }
        break;
      }
      case 'thinking': {
        const thinkMd = richTextToMarkdown(block.text).trim();
        if (thinkMd) {
          chunks.push(
            `\`\`\`tg-collapse\n${JSON.stringify({ markdown: thinkMd, summary: 'Размышления', isOpen: false })}\n\`\`\``
          );
        }
        break;
      }
      case 'table': {
        const rows: any[][] = Array.isArray(block.cells) ? block.cells : [];
        if (rows.length > 0) {
          const expandedRows = rows.map((row) => {
            const cellsOut: Array<{ text: string; align: string }> = [];
            for (const cell of Array.isArray(row) ? row : []) {
              const cellMd = escapeMarkdownTableCell(richTextToMarkdown(cell?.text));
              const align = String(cell?.align || 'left');
              const span = Math.max(1, Number(cell?.colspan || 1));
              cellsOut.push({ text: cellMd, align });
              for (let s = 1; s < span; s++) cellsOut.push({ text: '', align });
            }
            return cellsOut;
          });
          const colCount = Math.max(1, ...expandedRows.map((r) => r.length));
          const padRow = (r: Array<{ text: string; align: string }>) => {
            const padded = [...r];
            while (padded.length < colCount) padded.push({ text: '', align: 'left' });
            return padded;
          };
          const headerRow = padRow(expandedRows[0]);
          const sepRow = headerRow.map((c) => (c.align === 'center' ? ':---:' : c.align === 'right' ? '---:' : '---'));
          const tableLines = [
            `| ${headerRow.map((c) => c.text || ' ').join(' | ')} |`,
            `| ${sepRow.join(' | ')} |`,
            ...expandedRows.slice(1).map((r) => `| ${padRow(r).map((c) => c.text || ' ').join(' | ')} |`)
          ];
          const tableCaption = block.caption ? richTextToMarkdown(block.caption).trim() : '';
          if (tableCaption) tableLines.push('', `*${tableCaption}*`);
          chunks.push(tableLines.join('\n'));
        }
        break;
      }
      case 'map': {
        const lat = Number(block.location?.latitude);
        const lon = Number(block.location?.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          const zoom = Number(block.zoom || 15);
          const mapUrl = `https://yandex.ru/maps/?pt=${lon},${lat}&z=${zoom}&l=map`;
          const caption = formatCaptionSuffix(block.caption);
          chunks.push(
            caption
              ? `[📍 Карта (${lat.toFixed(5)}, ${lon.toFixed(5)}) — ${caption}](${mapUrl})`
              : `[📍 Открыть локацию на карте (${lat.toFixed(5)}, ${lon.toFixed(5)})](${mapUrl})`
          );
        }
        break;
      }
      case 'buttons': {
        const row = extractRichButtons(block.buttons || [], ctx.postUrl);
        if (row.length > 0) chunks.push(`\`\`\`tg-buttons\n${JSON.stringify([row])}\n\`\`\``);
        break;
      }
      case 'photo': {
        const photos: any[] = Array.isArray(block.photo) ? block.photo : [];
        if (photos.length > 0 && !ctx.skipMediaDownload) {
          const largest = photos[photos.length - 1];
          ctx.counter.n++;
          const dl = await ctx.downloadMedia({
            fileId: largest.file_id,
            fileUniqueId: largest.file_unique_id,
            expectedSize: Number(largest.file_size || 0),
            fileType: 'photo',
            defaultExt: 'jpg',
            defaultMime: 'image/jpeg',
            width: largest.width,
            height: largest.height
          });
          if (dl.ok && dl.url) {
            const cap = formatCaptionSuffix(block.caption);
            ctx.collectedMedia.push({
              type: 'photo',
              url: dl.url,
              width: largest.width,
              height: largest.height,
              postUrl: ctx.postUrl,
              caption: cap || undefined
            });
            chunks.push(`![${cap.replace(/[\[\]]/g, '')}](${dl.url})`);
          }
        }
        break;
      }
      case 'video':
      case 'animation': {
        const isAnim = block.type === 'animation';
        const mediaObj = block.video || block.animation;
        if (mediaObj) {
          const cap = formatCaptionSuffix(block.caption);
          const vidItem = await resolveVideoOrAnimItem(mediaObj, isAnim, ctx, cap || undefined);
          ctx.collectedMedia.push(vidItem);
          chunks.push(`\`\`\`tg-video\n${JSON.stringify(vidItem)}\n\`\`\``);
          if (cap) chunks.push(`*${cap}*`);
        }
        break;
      }
      case 'collage':
      case 'slideshow': {
        const galleryItems: TgMediaRenderItem[] = [];
        for (const sub of Array.isArray(block.blocks) ? block.blocks : []) {
          if (!sub) continue;
          if (sub.type === 'photo' && Array.isArray(sub.photo) && sub.photo.length > 0 && !ctx.skipMediaDownload) {
            const largest = sub.photo[sub.photo.length - 1];
            ctx.counter.n++;
            const dl = await ctx.downloadMedia({
              fileId: largest.file_id,
              fileUniqueId: largest.file_unique_id,
              expectedSize: Number(largest.file_size || 0),
              fileType: 'photo',
              defaultExt: 'jpg',
              defaultMime: 'image/jpeg',
              width: largest.width,
              height: largest.height
            });
            if (dl.ok && dl.url) {
              const item: TgMediaRenderItem = {
                type: 'photo',
                url: dl.url,
                width: largest.width,
                height: largest.height,
                postUrl: ctx.postUrl
              };
              galleryItems.push(item);
              ctx.collectedMedia.push(item);
            }
          } else if ((sub.type === 'video' || sub.type === 'animation') && (sub.video || sub.animation)) {
            const vidItem = await resolveVideoOrAnimItem(
              sub.video || sub.animation,
              sub.type === 'animation',
              ctx
            );
            galleryItems.push(vidItem);
            ctx.collectedMedia.push(vidItem);
          }
        }
        if (galleryItems.length > 0) chunks.push(`\`\`\`tg-gallery\n${JSON.stringify(galleryItems)}\n\`\`\``);
        const cap = formatCaptionSuffix(block.caption);
        if (cap) chunks.push(`*${cap}*`);
        break;
      }
      case 'document':
      case 'audio':
      case 'voice_note': {
        const doc = block.document || block.audio || block.voice_note;
        if (doc) {
          const docSize = Number(doc.file_size || 0);
          const label =
            doc.file_name ||
            doc.title ||
            (block.type === 'audio' ? 'Аудиофайл' : block.type === 'voice_note' ? 'Голосовое сообщение' : 'Файл');
          const richCaption = formatCaptionSuffix(block.caption);
          const escapeAttrVal = (s: string) => String(s || '').replace(/"/g, '&quot;').replace(/\r?\n/g, ' ').trim();
          if (!ctx.skipMediaDownload && doc.file_id && (docSize === 0 || docSize <= ctx.maxBytes)) {
            ctx.counter.n++;
            const itemKind = block.type === 'voice_note' ? 'voice' : block.type === 'audio' ? 'audio' : 'document';
            const dl = await ctx.downloadMedia({
              fileId: doc.file_id,
              fileUniqueId: doc.file_unique_id,
              expectedSize: docSize,
              fileType: itemKind,
              defaultExt: block.type === 'audio' ? 'mp3' : block.type === 'voice_note' ? 'ogg' : 'bin',
              defaultMime: doc.mime_type || 'application/octet-stream',
              fileName: label
            });
            if (dl.ok && dl.url) {
              ctx.collectedMedia.push({
                type: itemKind,
                url: dl.url,
                postUrl: ctx.postUrl,
                tooLarge: false,
                sizeMb: dl.sizeMb ?? (docSize > 0 ? Number((docSize / (1024 * 1024)).toFixed(2)) : undefined),
                fileName: label,
                mimeType: doc.mime_type,
                caption: richCaption || label
              });
              if (block.type === 'document') {
                const capText = richCaption || label;
                chunks.push(
                  `<tg-document src="${dl.url}" caption="${escapeAttrVal(capText)}"></tg-document>`
                );
              } else {
                const isVoice = block.type === 'voice_note';
                chunks.push(
                  `<audio src="${dl.url}" title="${escapeAttrVal(richCaption || label)}"${
                    isVoice ? ' data-voice="true"' : ''
                  }></audio>`
                );
              }
            } else if (ctx.postUrl) {
              chunks.push(`[📎 Открыть «${label}» в Telegram](${ctx.postUrl})`);
            }
          } else if (ctx.postUrl) {
            chunks.push(`[📎 Открыть «${label}» в Telegram](${ctx.postUrl})`);
          }
        }
        break;
      }
    }
  }
  return chunks.filter(Boolean).join('\n\n').trim();
}

export function renderChecklistToMarkdown(checklist: any): { rawTitle: string; markdown: string } {
  if (!checklist || !Array.isArray(checklist.tasks)) return { rawTitle: '', markdown: '' };
  const titleText = checklist.title
    ? telegramEntitiesToMarkdown(String(checklist.title), checklist.title_entities)
    : '';
  const taskLines = checklist.tasks
    .map((task: any) => {
      if (!task?.text) return '';
      const checked = Number(task.completion_date || 0) > 0;
      const body = telegramEntitiesToMarkdown(String(task.text), task.text_entities).replace(/\n+/g, ' ');
      return `- [${checked ? 'x' : ' '}] ${body}`;
    })
    .filter(Boolean);
  return {
    rawTitle: String(checklist.title || '').trim(),
    markdown: [titleText, taskLines.join('\n')].filter(Boolean).join('\n\n')
  };
}
