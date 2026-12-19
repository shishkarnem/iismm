import { InlineButton } from '../../../types';
import { isSafePublicUrl, stripInvisibleWhitespace } from './parserUrlAndSafety';
import { richTextToPlain } from './parserRichBlocks';

export function hasRichBlocksTextContent(blocks: any[]): boolean {
  if (!Array.isArray(blocks) || blocks.length === 0) return false;
  for (const b of blocks) {
    if (!b || typeof b !== 'object') continue;
    const type = String(b.type || '');
    if (
      ['paragraph', 'heading', 'pre', 'footer', 'expandable_blockquote', 'pullquote', 'thinking'].includes(type)
    ) {
      if (stripInvisibleWhitespace(richTextToPlain(b.text)).length > 0) return true;
    }
    if (type === 'details' && stripInvisibleWhitespace(richTextToPlain(b.summary)).length > 0) return true;
    if (type === 'mathematical_expression' && stripInvisibleWhitespace(String(b.expression || '')).length > 0) {
      return true;
    }
    if (type === 'table' && Array.isArray(b.cells)) {
      for (const row of b.cells) {
        if (
          Array.isArray(row) &&
          row.some((cell) => stripInvisibleWhitespace(richTextToPlain(cell?.text)).length > 0)
        ) {
          return true;
        }
      }
    }
    if (b.caption && stripInvisibleWhitespace(richTextToPlain(b.caption?.text)).length > 0) return true;
    if (Array.isArray(b.blocks) && hasRichBlocksTextContent(b.blocks)) return true;
    if (
      Array.isArray(b.items) &&
      b.items.some((it: any) => Array.isArray(it?.blocks) && hasRichBlocksTextContent(it.blocks))
    ) {
      return true;
    }
  }
  return false;
}

export function hasChecklistTextContent(checklist: any): boolean {
  if (!checklist || !Array.isArray(checklist.tasks)) return false;
  if (stripInvisibleWhitespace(String(checklist.title || '')).length > 0) return true;
  return checklist.tasks.some((t: any) => stripInvisibleWhitespace(String(t?.text || '')).length > 0);
}

export interface MergedAlbumTextAndMeta {
  sortedMessages: any[];
  rawText: string;
  entities: any[];
  richMessage: { blocks: any[] } | null;
  checklist: any | null;
  replyMarkupKeyboard: InlineButton[][];
  hasRawText: boolean;
  hasRichText: boolean;
  hasChecklistText: boolean;
  hasMeaningfulText: boolean;
}

/**
 * Combines sorted messages of an album or single post:
 * - Picks the LONGEST text/caption & matching entities
 * - Picks the first rich_message with non-empty blocks
 * - Picks the first checklist with tasks
 * - Picks the first safe reply_markup.inline_keyboard
 * - Evaluates strict non-empty meaningful text across all three formats (ignoring invisible chars)
 */
export function selectAndFilterMergedMessages(messages: any[]): MergedAlbumTextAndMeta {
  const sortedMessages = [...(Array.isArray(messages) ? messages : [])].sort(
    (a, b) => Number(a?.message_id || 0) - Number(b?.message_id || 0)
  );

  let rawText = '';
  let entities: any[] = [];
  let richMessage: { blocks: any[] } | null = null;
  let checklist: any | null = null;
  let replyMarkupKeyboard: InlineButton[][] = [];

  for (const m of sortedMessages) {
    if (!m) continue;
    const candidateRaw = String(m.text ?? m.caption ?? '');
    if (candidateRaw.length > rawText.length) {
      rawText = candidateRaw;
      entities = Array.isArray(m.entities)
        ? m.entities
        : Array.isArray(m.caption_entities)
        ? m.caption_entities
        : [];
    }
    if (!richMessage && Array.isArray(m.rich_message?.blocks) && m.rich_message.blocks.length > 0) {
      richMessage = m.rich_message;
    }
    if (!checklist && Array.isArray(m.checklist?.tasks) && m.checklist.tasks.length > 0) {
      checklist = m.checklist;
    }
    if (replyMarkupKeyboard.length === 0 && Array.isArray(m.reply_markup?.inline_keyboard)) {
      const keyboard: InlineButton[][] = [];
      for (const row of m.reply_markup.inline_keyboard) {
        if (!Array.isArray(row)) continue;
        const cleanRow: InlineButton[] = [];
        for (const btn of row) {
          const text = String(btn?.text || '').trim();
          const url = isSafePublicUrl(btn?.url || btn?.web_app?.url || '');
          const cb = String(btn?.callback_data || '').trim();
          if (!text) continue;
          if (url) {
            cleanRow.push({
              id: `ext_btn_${keyboard.length}_${cleanRow.length}`,
              text,
              type: 'url',
              url,
              value: url
            });
          } else if (cb) {
            cleanRow.push({
              id: `ext_btn_${keyboard.length}_${cleanRow.length}`,
              text,
              type: 'callback',
              callbackData: cb,
              value: cb
            });
          }
        }
        if (cleanRow.length > 0) keyboard.push(cleanRow);
      }
      if (keyboard.length > 0) replyMarkupKeyboard = keyboard;
    }
  }

  const hasRawText = stripInvisibleWhitespace(rawText).length > 0;
  const hasRichText = Boolean(richMessage && hasRichBlocksTextContent(richMessage.blocks));
  const hasChecklistText = hasChecklistTextContent(checklist);

  return {
    sortedMessages,
    rawText,
    entities,
    richMessage,
    checklist,
    replyMarkupKeyboard,
    hasRawText,
    hasRichText,
    hasChecklistText,
    hasMeaningfulText: hasRawText || hasRichText || hasChecklistText
  };
}
