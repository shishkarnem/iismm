/**
 * Universal Post and Message Format Detector
 * Distinguishes between 'rich' (Rich HTML/Markdown with collages, checklists, spoilers, headers)
 * and 'v2' (Telegram Markdown V2)
 */

export function detectPostFormat(text?: string, explicitFormat?: string): 'rich' | 'v2' {
  if (explicitFormat === 'rich') return 'rich';
  if (explicitFormat === 'v2') {
    if (text && /<(?:tg-collage|tg-slideshow|tg-button|tg-document|details|summary|table|video|audio)\b/i.test(text)) {
      return 'rich';
    }
    return 'v2';
  }
  if (!text) return 'v2';

  // Check for true Rich-only component tags
  const hasRichTags = /<(?:tg-collage|tg-slideshow|tg-button|tg-document|details|summary|table|video|audio|aside|figure)\b/i.test(text);

  // Check for Rich markdown constructs (Headings, Checklists, Tables, Collages/Images)
  const hasRichMarkdown = /(?:^|\n)(?:#{1,6}\s+|-\s*\[[ xX]\]|\*\s*\[[ xX]\])|\|:?---|!\[[^\]]*\]\([^)]+\)/m.test(text);

  if (hasRichTags || hasRichMarkdown) {
    return 'rich';
  }

  return 'v2';
}
