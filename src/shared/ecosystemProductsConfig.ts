export interface EcosystemProductItem {
  id: string;
  label: string;
  href: string;
  order: number;
  isActive: boolean;
}

export type EcosystemLayoutMode = 'flex' | 'grid';
export type EcosystemAlignment =
  | 'left'
  | 'center'
  | 'right'
  | 'between'
  | 'around'
  | 'evenly'
  | 'stretch';
export type EcosystemButtonSize = 'auto' | 'equal' | 'compact' | 'wide';
export type EcosystemSpacing = 'tight' | 'normal' | 'relaxed';
export type EcosystemTitleAlign = 'left' | 'center' | 'right';

export interface EcosystemLayoutSettings {
  title: string;
  showTitle: boolean;
  titleAlign: EcosystemTitleAlign;
  mode: EcosystemLayoutMode;
  alignment: EcosystemAlignment;
  columnsDesktop: number;
  columnsTablet: number;
  columnsMobile: number;
  buttonSize: EcosystemButtonSize;
  spacing: EcosystemSpacing;
}

export interface EcosystemProductsConfig {
  products: EcosystemProductItem[];
  layout: EcosystemLayoutSettings;
}

export const DEFAULT_ECOSYSTEM_PRODUCTS: EcosystemProductItem[] = [
  { id: 'eco-hr-rr', label: 'Робот Рекрутер', href: 'https://hr-rr.ru/', order: 0, isActive: true },
  { id: 'eco-ii-rr', label: 'ИИ-Ревизор', href: 'https://ii-rr.ru/', order: 1, isActive: true },
  { id: 'eco-qaiz', label: 'ИИ-Викторины', href: 'https://qaiz.ru/', order: 2, isActive: true },
  { id: 'eco-aihim', label: 'АлхимИИ', href: 'https://aihim.ru/', order: 3, isActive: true },
  { id: 'eco-sav-ai', label: 'ИИ-Разработка', href: 'https://sav-ai.ru/', order: 4, isActive: true },
  { id: 'eco-sav-tg', label: 'Канал про ИИ', href: 'https://t.me/SAV_AI', order: 5, isActive: true },
  {
    id: 'eco-ai-rop',
    label: 'AI РОП',
    href: 'https://rent-rop.com/ii-dlya-otdela-prodazh/',
    order: 6,
    isActive: true
  },
  {
    id: 'eco-rentrop',
    label: 'Продукт компании РентРоп',
    href: 'https://rent-rop.com/',
    order: 7,
    isActive: true
  },
  {
    id: 'eco-support-chat',
    label: 'Чат техподдержки',
    href: 'https://t.me/+Ebz9dE5gS1plNDRi',
    order: 8,
    isActive: true
  }
];

export const DEFAULT_ECOSYSTEM_LAYOUT: EcosystemLayoutSettings = {
  title: 'Продукты экосистемы',
  showTitle: true,
  titleAlign: 'left',
  mode: 'flex',
  alignment: 'evenly',
  columnsDesktop: 7,
  columnsTablet: 4,
  columnsMobile: 2,
  buttonSize: 'equal',
  spacing: 'normal'
};

export const DEFAULT_ECOSYSTEM_CONFIG: EcosystemProductsConfig = {
  products: DEFAULT_ECOSYSTEM_PRODUCTS,
  layout: DEFAULT_ECOSYSTEM_LAYOUT
};

const VALID_MODES = new Set<EcosystemLayoutMode>(['flex', 'grid']);
const VALID_ALIGNMENTS = new Set<EcosystemAlignment>([
  'left',
  'center',
  'right',
  'between',
  'around',
  'evenly',
  'stretch'
]);
const VALID_BUTTON_SIZES = new Set<EcosystemButtonSize>(['auto', 'equal', 'compact', 'wide']);
const VALID_SPACINGS = new Set<EcosystemSpacing>(['tight', 'normal', 'relaxed']);
const VALID_TITLE_ALIGNS = new Set<EcosystemTitleAlign>(['left', 'center', 'right']);

export function sanitizeHttpUrl(rawUrl: unknown): string | null {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed || trimmed.length > 500) return null;

  // Automatically normalize bare domain input only if no dangerous scheme prefix is present
  const candidate =
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && trimmed.includes('.')
      ? `https://${trimmed}`
      : trimmed;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function sanitizeEcosystemLayout(raw: unknown): EcosystemLayoutSettings {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const titleRaw = typeof obj.title === 'string' ? obj.title.trim().slice(0, 120) : '';
  const mode = VALID_MODES.has(obj.mode as EcosystemLayoutMode)
    ? (obj.mode as EcosystemLayoutMode)
    : DEFAULT_ECOSYSTEM_LAYOUT.mode;
  const alignment = VALID_ALIGNMENTS.has(obj.alignment as EcosystemAlignment)
    ? (obj.alignment as EcosystemAlignment)
    : DEFAULT_ECOSYSTEM_LAYOUT.alignment;
  const buttonSize = VALID_BUTTON_SIZES.has(obj.buttonSize as EcosystemButtonSize)
    ? (obj.buttonSize as EcosystemButtonSize)
    : DEFAULT_ECOSYSTEM_LAYOUT.buttonSize;
  const spacing = VALID_SPACINGS.has(obj.spacing as EcosystemSpacing)
    ? (obj.spacing as EcosystemSpacing)
    : DEFAULT_ECOSYSTEM_LAYOUT.spacing;
  const titleAlign = VALID_TITLE_ALIGNS.has(obj.titleAlign as EcosystemTitleAlign)
    ? (obj.titleAlign as EcosystemTitleAlign)
    : DEFAULT_ECOSYSTEM_LAYOUT.titleAlign;

  return {
    title: titleRaw || DEFAULT_ECOSYSTEM_LAYOUT.title,
    showTitle: obj.showTitle === undefined ? DEFAULT_ECOSYSTEM_LAYOUT.showTitle : Boolean(obj.showTitle),
    titleAlign,
    mode,
    alignment,
    columnsDesktop: clampInt(obj.columnsDesktop, 1, 8, DEFAULT_ECOSYSTEM_LAYOUT.columnsDesktop),
    columnsTablet: clampInt(obj.columnsTablet, 1, 5, DEFAULT_ECOSYSTEM_LAYOUT.columnsTablet),
    columnsMobile: clampInt(obj.columnsMobile, 1, 2, DEFAULT_ECOSYSTEM_LAYOUT.columnsMobile),
    buttonSize,
    spacing
  };
}

export function sanitizeEcosystemProductsConfig(
  raw: unknown,
  options?: { allowEmptyProducts?: boolean }
): EcosystemProductsConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const hasProductsArray = Array.isArray(obj.products);
  const rawProducts = hasProductsArray ? (obj.products as unknown[]) : DEFAULT_ECOSYSTEM_PRODUCTS;

  const products: EcosystemProductItem[] = [];
  rawProducts.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const item = entry as Record<string, unknown>;
    const label = String(item.label ?? '').trim().slice(0, 80);
    const safeHref = sanitizeHttpUrl(item.href);
    if (!label || !safeHref) return;

    const rawId = String(item.id ?? '').trim().slice(0, 64);
    const id = rawId || `eco-${idx}-${Date.now().toString(36)}`;
    products.push({
      id,
      label,
      href: safeHref,
      order: products.length,
      isActive: item.isActive === undefined ? true : Boolean(item.isActive)
    });
  });

  if (!hasProductsArray && products.length === 0 && !options?.allowEmptyProducts) {
    return {
      products: DEFAULT_ECOSYSTEM_PRODUCTS.map((p) => ({ ...p })),
      layout: sanitizeEcosystemLayout(obj.layout)
    };
  }

  return {
    products,
    layout: sanitizeEcosystemLayout(obj.layout)
  };
}
