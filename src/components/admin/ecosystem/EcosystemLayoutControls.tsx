import React from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Columns3,
  LayoutGrid,
  Maximize2,
  Rows3,
  SlidersHorizontal
} from 'lucide-react';
import {
  EcosystemAlignment,
  EcosystemButtonSize,
  EcosystemLayoutMode,
  EcosystemLayoutSettings,
  EcosystemSpacing,
  EcosystemTitleAlign
} from '../../../shared/ecosystemProductsConfig';

interface EcosystemLayoutControlsProps {
  layout: EcosystemLayoutSettings;
  onChange: (next: EcosystemLayoutSettings) => void;
}

interface LayoutPreset {
  id: string;
  label: string;
  description: string;
  patch: Partial<EcosystemLayoutSettings>;
}

const LAYOUT_PRESETS: LayoutPreset[] = [
  {
    id: 'evenly-center',
    label: 'Равномерно по ширине',
    description: 'Свободный ряд с ровными промежутками',
    patch: { mode: 'flex', alignment: 'evenly', buttonSize: 'equal', spacing: 'normal' }
  },
  {
    id: 'center-wrap',
    label: 'По центру красиво',
    description: 'Центрирование в один или несколько рядов',
    patch: { mode: 'flex', alignment: 'center', buttonSize: 'equal', spacing: 'normal', titleAlign: 'center' }
  },
  {
    id: 'stretch-full',
    label: 'На всю ширину блока',
    description: 'Кнопки заполняют всю строку целиком',
    patch: { mode: 'flex', alignment: 'stretch', buttonSize: 'auto', spacing: 'normal' }
  },
  {
    id: 'between-edges',
    label: 'От края до края',
    description: 'Крайние кнопки прижаты к краям блока',
    patch: { mode: 'flex', alignment: 'between', buttonSize: 'auto', spacing: 'normal', titleAlign: 'left' }
  },
  {
    id: 'grid-7',
    label: 'Сетка до 7 в ряд',
    description: 'Чёткая таблица по колонкам на ПК и мобильном',
    patch: {
      mode: 'grid',
      alignment: 'stretch',
      columnsDesktop: 7,
      columnsTablet: 4,
      columnsMobile: 2,
      buttonSize: 'equal',
      spacing: 'tight'
    }
  }
];

const ALIGNMENT_OPTIONS: Array<{
  value: EcosystemAlignment;
  label: string;
  icon: React.ReactNode;
}> = [
  { value: 'left', label: 'Слева', icon: <AlignLeft className="w-4 h-4 shrink-0" /> },
  { value: 'center', label: 'По центру', icon: <AlignCenter className="w-4 h-4 shrink-0" /> },
  { value: 'right', label: 'Справа', icon: <AlignRight className="w-4 h-4 shrink-0" /> },
  { value: 'between', label: 'По краям', icon: <AlignJustify className="w-4 h-4 shrink-0" /> },
  { value: 'around', label: 'С полями', icon: <Rows3 className="w-4 h-4 shrink-0" /> },
  { value: 'evenly', label: 'Равномерно', icon: <Columns3 className="w-4 h-4 shrink-0" /> },
  { value: 'stretch', label: 'Растянуть', icon: <Maximize2 className="w-4 h-4 shrink-0" /> }
];

export const EcosystemLayoutControls: React.FC<EcosystemLayoutControlsProps> = ({
  layout,
  onChange
}) => {
  const updateField = <K extends keyof EcosystemLayoutSettings>(
    key: K,
    val: EcosystemLayoutSettings[K]
  ) => {
    onChange({ ...layout, [key]: val });
  };

  return (
    <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-xs w-full min-w-0">
      <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 sm:p-5 space-y-5 min-w-0">
        <div className="flex items-center gap-2.5 border-b border-pink-200/80 pb-3">
          <span className="p-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shrink-0">
            <SlidersHorizontal className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[16px] sm:text-[18px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent break-words">
              Система компоновки и выравнивания кнопок
            </h3>
            <p className="text-[14px] text-slate-700 font-medium break-words">
              Выберите готовую схему или настройте сетку, центрирование и ширину для всех посетителей
            </p>
          </div>
        </div>

        {/* Быстрые пресеты */}
        <div className="space-y-2">
          <div className="text-[14px] font-bold text-slate-800">Быстрые пресеты компоновки</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {LAYOUT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onChange({ ...layout, ...preset.patch })}
                className="p-3 rounded-xl border border-pink-300/90 bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 via-pink-50/85 to-sky-50/85 hover:brightness-98 text-left transition-all cursor-pointer space-y-1 min-w-0"
              >
                <div className="text-[14px] font-bold text-slate-900 break-words">{preset.label}</div>
                <div className="text-[14px] text-slate-600 leading-snug break-words">
                  {preset.description}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Заголовок блока и его выравнивание */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-6 space-y-1.5 min-w-0">
            <label className="block text-[14px] font-bold text-slate-800">
              Заголовок блока подвала
            </label>
            <div className="p-[1.5px] rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400">
              <input
                type="text"
                value={layout.title}
                onChange={(e) => updateField('title', e.target.value)}
                maxLength={120}
                placeholder="Продукты экосистемы"
                className="w-full px-3.5 py-2.5 rounded-[10.5px] bg-gradient-to-r from-sky-50/90 via-pink-50/90 via-orange-50/90 via-pink-50/90 to-sky-50/90 text-[14px] font-semibold text-slate-900 focus:outline-none"
              />
            </div>
          </div>

          <div className="lg:col-span-3 space-y-1.5">
            <span className="block text-[14px] font-bold text-slate-800">Отображать заголовок</span>
            <button
              type="button"
              onClick={() => updateField('showTitle', !layout.showTitle)}
              className={`w-full min-h-[44px] px-4 py-2 rounded-xl font-bold text-[14px] cursor-pointer transition-all ${
                layout.showTitle
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                  : 'bg-white/85 border border-pink-300 text-slate-800'
              }`}
            >
              {layout.showTitle ? 'Заголовок включён' : 'Заголовок скрыт'}
            </button>
          </div>

          <div className="lg:col-span-3 space-y-1.5">
            <span className="block text-[14px] font-bold text-slate-800">Позиция заголовка</span>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                { value: 'left', label: 'Слева' },
                { value: 'center', label: 'Центр' },
                { value: 'right', label: 'Справа' }
              ] as Array<{ value: EcosystemTitleAlign; label: string }>).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateField('titleAlign', opt.value)}
                  className={`min-h-[44px] px-2 py-2 rounded-xl text-[14px] font-bold cursor-pointer transition-all ${
                    layout.titleAlign === opt.value
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                      : 'bg-white/85 border border-pink-300 text-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Режим расположения и выравнивание */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <span className="block text-[14px] font-bold text-slate-800">Режим расположения кнопок</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {([
                {
                  value: 'flex',
                  label: 'Гибкий ряд с переносом',
                  icon: <Rows3 className="w-4 h-4 shrink-0" />
                },
                {
                  value: 'grid',
                  label: 'Ровная сетка по колонкам',
                  icon: <LayoutGrid className="w-4 h-4 shrink-0" />
                }
              ] as Array<{ value: EcosystemLayoutMode; label: string; icon: React.ReactNode }>).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateField('mode', opt.value)}
                  className={`min-h-[44px] px-3.5 py-2.5 rounded-xl font-bold text-[14px] flex items-center justify-center gap-2 cursor-pointer transition-all ${
                    layout.mode === opt.value
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                      : 'bg-white/85 border border-pink-300 text-slate-800'
                  }`}
                >
                  {opt.icon}
                  <span className="break-words">{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-[14px] font-bold text-slate-800">
              Выравнивание и распределение в строке
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ALIGNMENT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateField('alignment', opt.value)}
                  className={`min-h-[44px] px-3 py-2 rounded-xl font-bold text-[14px] flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                    layout.alignment === opt.value
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                      : 'bg-white/85 border border-pink-300 text-slate-800'
                  }`}
                >
                  {opt.icon}
                  <span className="truncate">{opt.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Колонки сетки (показываем для режима grid) */}
        {layout.mode === 'grid' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-white/65 border border-pink-200/90">
            <div className="space-y-1.5">
              <label className="block text-[14px] font-bold text-slate-800">
                Колонок на компьютере (1–8)
              </label>
              <select
                value={layout.columnsDesktop}
                onChange={(e) => updateField('columnsDesktop', Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white/95 border border-pink-300 text-[14px] font-bold text-slate-900 cursor-pointer"
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={n}>
                    {n} в ряд
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[14px] font-bold text-slate-800">
                Колонок на планшете (1–5)
              </label>
              <select
                value={layout.columnsTablet}
                onChange={(e) => updateField('columnsTablet', Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white/95 border border-pink-300 text-[14px] font-bold text-slate-900 cursor-pointer"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} в ряд
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[14px] font-bold text-slate-800">
                Колонок на телефоне (1–2)
              </label>
              <select
                value={layout.columnsMobile}
                onChange={(e) => updateField('columnsMobile', Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white/95 border border-pink-300 text-[14px] font-bold text-slate-900 cursor-pointer"
              >
                {[1, 2].map((n) => (
                  <option key={n} value={n}>
                    {n} в ряд
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Размер кнопок и отступы */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <span className="block text-[14px] font-bold text-slate-800">Размер кнопок</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {([
                { value: 'compact', label: 'Компакт' },
                { value: 'auto', label: 'По тексту' },
                { value: 'equal', label: 'Равные' },
                { value: 'wide', label: 'Крупные' }
              ] as Array<{ value: EcosystemButtonSize; label: string }>).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateField('buttonSize', opt.value)}
                  className={`min-h-[44px] px-3 py-2 rounded-xl font-bold text-[14px] cursor-pointer transition-all ${
                    layout.buttonSize === opt.value
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                      : 'bg-white/85 border border-pink-300 text-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-[14px] font-bold text-slate-800">Отступ между кнопками</span>
            <div className="grid grid-cols-3 gap-2">
              {([
                { value: 'tight', label: 'Плотно' },
                { value: 'normal', label: 'Стандарт' },
                { value: 'relaxed', label: 'Просторно' }
              ] as Array<{ value: EcosystemSpacing; label: string }>).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateField('spacing', opt.value)}
                  className={`min-h-[44px] px-3 py-2 rounded-xl font-bold text-[14px] cursor-pointer transition-all ${
                    layout.spacing === opt.value
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                      : 'bg-white/85 border border-pink-300 text-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
