export type ImageBuilderMode =
  | 'func_829'
  | '829'
  | 'banana'
  | 'nano-banana-3'
  | 'func_787'
  | 'func_621'
  | 'func_826'
  | 'func_784'
  | 'func_818'
  | 'func_791'
  | 'no_text'
  | 'with_text'
  | 'free';

export type NormalizedImageFunctionMode =
  | 'func_829'
  | 'func_787'
  | 'func_621'
  | 'func_826'
  | 'func_818'
  | 'func_791';

export type ImageAspectRatio =
  | 'auto'
  | '1:1'
  | '3:2'
  | '2:3'
  | '4:3'
  | '3:4'
  | '5:4'
  | '4:5'
  | '1:4'
  | '4:1'
  | '1:8'
  | '8:1'
  | '16:9'
  | '9:16'
  | '2:1'
  | '1:2'
  | '3:1'
  | '1:3'
  | '21:9'
  | '9:21'
  | '7:5'
  | '5:7';

export type ImageTargetMode = 'photo' | 'album' | 'slideshow' | 'collage';
export type ReferenceMode = 'upload' | 'url' | 'gallery';

export const ASPECT_RATIO_OPTIONS_829: { value: ImageAspectRatio; label: string }[] = [
  { value: 'auto', label: 'auto · Автовыбор пропорций' },
  { value: '1:1', label: '1:1 · Квадрат' },
  { value: '16:9', label: '16:9 · Горизонтальная обложка' },
  { value: '9:16', label: '9:16 · Вертикальная история' },
  { value: '4:5', label: '4:5 · Вертикальный пост' },
  { value: '5:4', label: '5:4 · Лента соцсетей' },
  { value: '3:2', label: '3:2 · Фотоальбом' },
  { value: '2:3', label: '2:3 · Постер' },
  { value: '4:3', label: '4:3 · Классический альбомный' },
  { value: '3:4', label: '3:4 · Классический портретный' },
  { value: '21:9', label: '21:9 · Широкий киноформат' },
  { value: '4:1', label: '4:1 · Широкий баннер' },
  { value: '1:4', label: '1:4 · Высокая лента' },
  { value: '8:1', label: '8:1 · Панорамная полоса' },
  { value: '1:8', label: '1:8 · Ультра-высокий скролл' }
];

export const ASPECT_RATIO_OPTIONS_791: { value: ImageAspectRatio; label: string }[] = [
  { value: 'auto', label: 'auto · Авто (по умолчанию квадрат)' },
  { value: '1:1', label: '1:1 · Квадрат' },
  { value: '16:9', label: '16:9 · Горизонтальная обложка' },
  { value: '9:16', label: '9:16 · Вертикальная история' },
  { value: '4:3', label: '4:3 · Классический альбомный' },
  { value: '3:4', label: '3:4 · Классический портретный' },
  { value: '3:2', label: '3:2 · Фотоальбом' },
  { value: '2:3', label: '2:3 · Постер' },
  { value: '5:4', label: '5:4 · Лента соцсетей' },
  { value: '4:5', label: '4:5 · Вертикальный пост' },
  { value: '2:1', label: '2:1 · Широкий баннер' },
  { value: '1:2', label: '1:2 · Длинный скролл / инфографика' },
  { value: '3:1', label: '3:1 · Панорамная шапка' },
  { value: '1:3', label: '1:3 · Высокая инфографика / вебтун' },
  { value: '21:9', label: '21:9 · Киноформат' },
  { value: '9:21', label: '9:21 · Ультра-вертикальный экран' }
];

export const ASPECT_RATIO_OPTIONS_818: { value: ImageAspectRatio; label: string }[] = [
  { value: 'auto', label: 'auto · Автоматическое соотношение' },
  { value: '1:1', label: '1:1 · Квадрат' },
  { value: '16:9', label: '16:9 · Горизонтальная обложка' },
  { value: '9:16', label: '9:16 · Вертикальная история / комикс' },
  { value: '4:3', label: '4:3 · Классический альбомный' },
  { value: '3:4', label: '3:4 · Классический портретный' },
  { value: '2:3', label: '2:3 · Постер' },
  { value: '4:5', label: '4:5 · Вертикальный пост' },
  { value: '21:9', label: '21:9 · Широкий киноформат' }
];

export const ASPECT_RATIO_OPTIONS_826: { value: ImageAspectRatio; label: string }[] = [
  { value: 'auto', label: 'auto · Автоматическое соотношение' },
  { value: '21:9', label: '21:9 · Широкий киноформат' },
  { value: '2:1', label: '2:1 · Широкий баннер' },
  { value: '16:9', label: '16:9 · Горизонтальная обложка' },
  { value: '3:2', label: '3:2 · Фотоальбом' },
  { value: '7:5', label: '7:5 · Горизонтальная карточка' },
  { value: '4:3', label: '4:3 · Классический альбомный' },
  { value: '5:4', label: '5:4 · Лента соцсетей' },
  { value: '1:1', label: '1:1 · Квадрат' },
  { value: '4:5', label: '4:5 · Вертикальный пост' },
  { value: '3:4', label: '3:4 · Классический портретный' },
  { value: '5:7', label: '5:7 · Вертикальная карточка' },
  { value: '2:3', label: '2:3 · Постер' },
  { value: '9:16', label: '9:16 · Вертикальная история' },
  { value: '1:2', label: '1:2 · Длинный скролл' },
  { value: '9:21', label: '9:21 · Ультра-вертикальный экран' }
];

export const ASPECT_RATIO_OPTIONS_BASIC: { value: '16:9' | '9:16' | '1:1'; label: string }[] = [
  { value: '16:9', label: '16:9 · Горизонтальная обложка' },
  { value: '9:16', label: '9:16 · Вертикальный кадр' },
  { value: '1:1', label: '1:1 · Квадрат для поста' }
];

export interface ImageBuilderSettings {
  cost829?: number;
  cost621: number;
  cost826: number;
  cost787: number;
  cost818: number;
  cost791: number;
  costNoText: number;
  costWithText: number;
}

export interface Function829Config {
  aspect_ratio: string;
  background: 'opaque' | 'auto' | 'transparent';
  images_urls: string;
  resolution: '1K';
  debug: boolean;
}

export interface Function787Config {
  ai_model: string;
  size: string;
  quality: string;
  output_format: string;
  response_format: string;
  images: string;
  images_url: string;
  background: string;
  mode: 'sync' | 'async' | 'stream';
  debug: boolean;
}

export interface Function826Config {
  aspect_ratio: string;
  filesUrl: string;
  debug: boolean;
}

export interface Function791Config {
  aspect_ratio: string;
  images_urls: string;
  debug: boolean;
}

export interface Function818Config {
  aspect_ratio: string;
  images_urls: string;
  debug: boolean;
}

export interface ImageBuilderSyncedConfig {
  mode: NormalizedImageFunctionMode;
  prompt: string;
  promptMode?: 'auto' | 'custom';
  aspectRatio: string;
  imageCount: number;
  targetMode: ImageTargetMode;
  referenceUrl: string;
  func829?: Function829Config;
  func787: Function787Config;
  func826?: Function826Config;
  func791: Function791Config;
  func818?: Function818Config;
}

export interface ImageBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectImage: (imageUrl: string) => void;
  onSelectImages?: (imageUrls: string[], targetMode: ImageTargetMode) => void;
  onSyncConfig?: (config: ImageBuilderSyncedConfig) => void;
  saveConfigButtonLabel?: string;
  editorFormat?: 'v2' | 'rich';
  defaultTargetMode?: ImageTargetMode;
  allowMultiple?: boolean;
  initialCount?: number;
  initialPrompt?: string;
  initialMode?: ImageBuilderMode | string;
  initialAspectRatio?: ImageAspectRatio | string;
  initialReferenceUrl?: string;
  initialFunc829Config?: Partial<Function829Config>;
  initialFunc787Config?: Partial<Function787Config>;
  initialFunc826Config?: Partial<Function826Config>;
  initialFunc791Config?: Partial<Function791Config>;
  initialFunc818Config?: Partial<Function818Config>;
  title?: string;
  userId?: string;
  userBalance?: number;
  onRefreshUser?: () => void;
}

export interface GalleryFileItem {
  id: string;
  name: string;
  url: string;
  originalUrl?: string;
  mimeType?: string;
}

export const SIZE_787_OPTIONS = [
  { value: '1024x1024', label: '1024x1024 · Квадрат (1:1)' },
  { value: '1536x1024', label: '1536x1024 · Горизонтальный (3:2)' },
  { value: '1024x1536', label: '1024x1536 · Вертикальный (2:3)' },
  { value: 'auto', label: 'auto · Авторазмер' }
];

export const FORMAT_787_OPTIONS = [
  { value: 'png', label: 'png · Четкие детали' },
  { value: 'jpeg', label: 'jpeg · Компактный вес' },
  { value: 'webp', label: 'webp · Современный формат' }
];

export function normalizeImageFunctionMode(m?: ImageBuilderMode | string): NormalizedImageFunctionMode {
  if (m === 'func_829' || m === '829' || m === 'banana' || m === 'nano-banana-3') return 'func_829';
  if (m === 'func_818' || m === '818' || m === 'muse') return 'func_818';
  if (m === 'func_791' || m === '791' || m === 'gpt') return 'func_791';
  if (m === 'func_621' || m === 'no_text' || m === '621' || m === 'grok') return 'func_621';
  if (m === 'func_826' || m === '826' || m === 'flux' || m === 'func_784' || m === 'with_text' || m === '784') {
    return 'func_826';
  }
  if (m === 'func_787' || m === '787' || m === 'free') return 'func_787';
  return 'func_829';
}

export function buildRichMediaMarkdown(
  urls: string[],
  targetMode: 'photo' | 'slideshow' | 'collage',
  caption?: string
): string {
  const cleanUrls = urls.map(u => u.trim()).filter(Boolean);
  if (cleanUrls.length === 0) return '';
  if (targetMode === 'slideshow') {
    return `<tg-slideshow>\n${cleanUrls.map(u => `![](${u})`).join('\n')}\n</tg-slideshow>`;
  }
  if (targetMode === 'collage') {
    return `<tg-collage>\n${cleanUrls.map(u => `![](${u})`).join('\n')}\n</tg-collage>`;
  }
  const cleanCaption = caption ? caption.trim() : '';
  return cleanCaption ? `![${cleanCaption}](${cleanUrls[0]})` : `![](${cleanUrls[0]})`;
}
