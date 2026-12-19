import React from 'react';
import { ExternalLink } from 'lucide-react';
import {
  EcosystemAlignment,
  EcosystemButtonSize,
  EcosystemProductsConfig,
  EcosystemSpacing,
  EcosystemTitleAlign,
  sanitizeHttpUrl
} from '../../shared/ecosystemProductsConfig';
import { useEcosystemProducts } from './useEcosystemProducts';

interface EcosystemProductsBarProps {
  previewConfig?: EcosystemProductsConfig;
}

const SPACING_CLASSES: Record<EcosystemSpacing, string> = {
  tight: 'gap-2',
  normal: 'gap-3',
  relaxed: 'gap-4'
};

const TITLE_ALIGN_CLASSES: Record<EcosystemTitleAlign, string> = {
  left: 'text-left justify-start',
  center: 'text-center justify-center',
  right: 'text-right justify-end'
};

const FLEX_ALIGNMENT_CLASSES: Record<EcosystemAlignment, string> = {
  left: 'justify-start',
  center: 'justify-center',
  right: 'justify-end',
  between: 'justify-between',
  around: 'justify-around',
  evenly: 'justify-evenly',
  stretch: 'justify-start'
};

const GRID_MOBILE_CLASSES: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2'
};

const GRID_TABLET_CLASSES: Record<number, string> = {
  1: 'sm:grid-cols-1',
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-3',
  4: 'sm:grid-cols-4',
  5: 'sm:grid-cols-5'
};

const GRID_DESKTOP_CLASSES: Record<number, string> = {
  1: 'lg:grid-cols-1',
  2: 'lg:grid-cols-2',
  3: 'lg:grid-cols-3',
  4: 'lg:grid-cols-4',
  5: 'lg:grid-cols-5',
  6: 'lg:grid-cols-6',
  7: 'lg:grid-cols-7',
  8: 'lg:grid-cols-8'
};

const BUTTON_SIZE_CLASSES: Record<EcosystemButtonSize, string> = {
  compact: 'min-h-[40px] px-3 py-2 text-[14px]',
  auto: 'min-h-[44px] px-4 py-2.5 text-[14px]',
  equal: 'min-h-[44px] px-3.5 py-2.5 text-[14px]',
  wide: 'min-h-[48px] px-5 py-3 text-[15px]'
};

const FLEX_BUTTON_MIN_WIDTH: Record<EcosystemButtonSize, string> = {
  compact: '',
  auto: '',
  equal: 'sm:min-w-[165px]',
  wide: 'sm:min-w-[195px]'
};

const GRID_ALIGNMENT_CLASSES: Record<EcosystemAlignment, string> = {
  left: 'justify-items-start',
  center: 'justify-items-center',
  right: 'justify-items-end',
  between: 'justify-items-stretch',
  around: 'justify-items-center',
  evenly: 'justify-items-stretch',
  stretch: 'justify-items-stretch'
};

export const EcosystemProductsBar: React.FC<EcosystemProductsBarProps> = ({ previewConfig }) => {
  const liveConfig = useEcosystemProducts();
  const activeConfig = previewConfig ?? liveConfig;
  const { layout } = activeConfig;
  const items = activeConfig.products.filter((item) => item.isActive);

  if (items.length === 0 && !previewConfig) {
    return null;
  }

  const gapClass = SPACING_CLASSES[layout.spacing] || SPACING_CLASSES.normal;
  const titleAlignClass = TITLE_ALIGN_CLASSES[layout.titleAlign] || TITLE_ALIGN_CLASSES.left;
  const sizeClass = BUTTON_SIZE_CLASSES[layout.buttonSize] || BUTTON_SIZE_CLASSES.equal;

  const isFlexMode = layout.mode === 'flex';
  const flexAlignClass = FLEX_ALIGNMENT_CLASSES[layout.alignment] || FLEX_ALIGNMENT_CLASSES.evenly;

  const gridColsClass = [
    'grid',
    GRID_MOBILE_CLASSES[layout.columnsMobile] || 'grid-cols-2',
    GRID_TABLET_CLASSES[layout.columnsTablet] || 'sm:grid-cols-4',
    GRID_DESKTOP_CLASSES[layout.columnsDesktop] || 'lg:grid-cols-7',
    GRID_ALIGNMENT_CLASSES[layout.alignment] || 'justify-items-stretch'
  ].join(' ');

  const isStretchAlignment = layout.alignment === 'stretch';
  const flexMinWidthClass =
    isFlexMode && !isStretchAlignment ? FLEX_BUTTON_MIN_WIDTH[layout.buttonSize] || '' : '';

  return (
    <div className="w-full min-w-0 p-[1.5px] rounded-2xl shadow-2xs bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400">
      <div className="w-full min-w-0 rounded-[14.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md px-3.5 sm:px-6 py-4 sm:py-5 space-y-3.5">
        {layout.showTitle && (
          <div className={`flex items-center gap-2 min-w-0 ${titleAlignClass}`}>
            <h4 className="text-[16px] sm:text-[18px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent leading-snug break-words">
              {layout.title || 'Продукты экосистемы'}
            </h4>
          </div>
        )}

        {items.length === 0 ? (
          <div className="py-4 text-center text-[14px] font-semibold text-slate-700">
            Активные кнопки продуктов пока не добавлены. Добавьте первую кнопку ниже.
          </div>
        ) : (
          <div
            className={
              isFlexMode
                ? `flex flex-wrap items-stretch w-full min-w-0 ${gapClass} ${flexAlignClass}`
                : `w-full min-w-0 ${gapClass} ${gridColsClass}`
            }
          >
            {items.map((item) => {
              const safeHref = sanitizeHttpUrl(item.href);
              if (!safeHref) return null;

              const widthBehaviorClass = isFlexMode
                ? isStretchAlignment
                  ? 'w-full sm:w-auto sm:flex-1 sm:min-w-[145px] max-w-full'
                  : 'w-full sm:w-auto max-w-full'
                : isStretchAlignment || layout.buttonSize === 'equal' || layout.alignment === 'evenly' || layout.alignment === 'between'
                  ? 'w-full max-w-full'
                  : 'w-full sm:w-auto max-w-full';

              return (
                <a
                  key={item.id || safeHref}
                  href={safeHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${sizeClass} ${flexMinWidthClass} ${widthBehaviorClass} rounded-xl font-bold text-white leading-snug text-center border border-pink-300/75 bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 active:scale-98 shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer min-w-0`}
                >
                  <span className="break-words whitespace-normal">{item.label}</span>
                  <ExternalLink className="w-4 h-4 shrink-0 text-white/95" />
                </a>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default EcosystemProductsBar;
