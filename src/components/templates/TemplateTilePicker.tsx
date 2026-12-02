import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Eye,
  Plus,
  Search,
  Sparkles
} from 'lucide-react';
import { GradientSelect } from '../ui-kit/GradientDropdown';
import { TemplateExampleModal } from './TemplateExampleModal';
import { TemplateCreateEditModal } from './TemplateCreateEditModal';
import {
  GenerationTemplateItem,
  TemplateCategory,
  useTemplatesCatalog
} from './useTemplatesCatalog';

interface TemplateTilePickerProps {
  category: TemplateCategory | TemplateCategory[];
  userId?: string;
  selectedId?: string;
  onSelect: (item: GenerationTemplateItem | null) => void;
  title?: string;
  subtitle?: string;
  columns?: 1 | 2 | 3;
  allowCreate?: boolean;
  defaultNewCategory?: TemplateCategory;
  allowedCategories?: Array<{ value: TemplateCategory; label: string }>;
  noneOptionLabel?: string;
  collapsible?: boolean;
  defaultExpanded?: boolean;
  extraItems?: GenerationTemplateItem[];
}

export const TemplateTilePicker: React.FC<TemplateTilePickerProps> = ({
  category,
  userId,
  selectedId,
  onSelect,
  title = 'Живые шаблоны',
  subtitle,
  columns = 2,
  allowCreate = true,
  defaultNewCategory,
  allowedCategories,
  noneOptionLabel,
  collapsible = false,
  defaultExpanded = true,
  extraItems = []
}) => {
  const categories = Array.isArray(category) ? category : [category];
  const fallbackNewCat = defaultNewCategory || categories[0] || 'post_style';

  const {
    items,
    loading,
    createTemplate,
    updateTemplate,
    deleteTemplate
  } = useTemplatesCatalog(category, userId);

  const [expanded, setExpanded] = useState<boolean>(defaultExpanded);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [exampleModalItem, setExampleModalItem] = useState<GenerationTemplateItem | null>(null);
  const [editingItem, setEditingItem] = useState<GenerationTemplateItem | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const mergedItems = useMemo(() => {
    const out: GenerationTemplateItem[] = [];
    const seen = new Set<string>();
    for (const item of [...items, ...extraItems]) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out;
  }, [items, extraItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedItems.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.prompt.toLowerCase().includes(q)
      );
    });
  }, [mergedItems, searchQuery, categoryFilter]);

  const selectedItem = useMemo(
    () => mergedItems.find((i) => i.id === selectedId) || null,
    [mergedItems, selectedId]
  );

  const gridColsClass =
    columns === 3
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
      : columns === 1
      ? 'grid-cols-1'
      : 'grid-cols-1 sm:grid-cols-2';

  const handleSaveTemplate = async (payload: {
    id?: string;
    category: TemplateCategory;
    title: string;
    description: string;
    prompt: string;
    isPublic: boolean;
    exampleText?: string;
  }) => {
    if (payload.id) {
      const updated = await updateTemplate(payload.id, payload);
      onSelect(updated);
    } else {
      const created = await createTemplate(payload);
      onSelect(created);
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    await deleteTemplate(id);
    if (selectedId === id) {
      onSelect(null);
    }
  };

  return (
    <div className="rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300/90 p-3 sm:p-3.5 space-y-3 text-[14px] min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
        <div
          className={`min-w-0 flex-1 ${collapsible ? 'cursor-pointer' : ''}`}
          onClick={collapsible ? () => setExpanded((p) => !p) : undefined}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles size={16} className="text-pink-600 shrink-0" />
            <span className="font-bold text-[15px] bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 via-pink-600 to-sky-700 bg-clip-text text-transparent break-words">
              {title}
            </span>
            {selectedItem && (
              <span className="text-[14px] text-slate-700 font-semibold truncate">
                · {selectedItem.title}
              </span>
            )}
          </div>
          {subtitle && (
            <p className="text-[14px] text-slate-700 mt-0.5 break-words leading-snug">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {selectedItem && (
            <button
              type="button"
              onClick={() => setExampleModalItem(selectedItem)}
              className="px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Eye size={14} className="text-pink-600 shrink-0" />
              <span>Пример выбранного</span>
            </button>
          )}
          {allowCreate && (
            <button
              type="button"
              onClick={() => {
                setEditingItem(null);
                setCreateOpen(true);
              }}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold shadow-xs hover:brightness-105 flex items-center gap-1.5 cursor-pointer"
            >
              <Plus size={15} />
              <span>Создать свой</span>
            </button>
          )}
          {collapsible && (
            <button
              type="button"
              onClick={() => setExpanded((p) => !p)}
              className="px-3 py-1.5 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <span>{expanded ? 'Свернуть' : `Открыть (${mergedItems.length})`}</span>
              {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="space-y-2.5 min-w-0">
          {(mergedItems.length > 6 || (allowedCategories && allowedCategories.length > 1)) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
              {mergedItems.length > 6 && (
                <div className="relative flex items-center min-w-0">
                  <Search size={15} className="text-pink-500 absolute left-3 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Поиск по названию или смыслу..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/95 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
                  />
                </div>
              )}
              {allowedCategories && allowedCategories.length > 1 && (
                <GradientSelect
                  value={categoryFilter}
                  onChange={setCategoryFilter}
                  options={[
                    { value: 'all', label: 'Все разделы шаблонов' },
                    ...allowedCategories.map((c) => ({ value: c.value, label: c.label }))
                  ]}
                />
              )}
            </div>
          )}

          {loading && mergedItems.length === 0 ? (
            <div className="p-4 rounded-xl bg-white/75 border border-pink-200 text-slate-700 text-[14px] text-center">
              Загружаем живые шаблоны...
            </div>
          ) : (
            <div className={`grid ${gridColsClass} gap-2.5 max-h-[380px] overflow-y-auto pr-0.5 min-w-0`}>
              {noneOptionLabel && (
                <div
                  onClick={() => onSelect(null)}
                  className={`rounded-2xl p-3 cursor-pointer transition-all flex flex-col justify-between gap-2 min-w-0 ${
                    !selectedId || selectedId === 'none'
                      ? 'bg-gradient-to-r from-sky-200/85 via-pink-200/85 via-orange-200/85 via-pink-200/85 to-sky-200/85 border-2 border-pink-500 shadow-sm'
                      : 'bg-white/80 border border-pink-200 hover:bg-white'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="font-bold text-slate-900 text-[14px] break-words">
                      {noneOptionLabel}
                    </div>
                    <p className="text-[14px] text-slate-700 leading-snug break-words">
                      Свободный формат без жёсткой привязки к готовому шаблону
                    </p>
                  </div>
                  <div className="flex justify-end">
                    <span className="text-[14px] font-bold text-pink-700">
                      {!selectedId || selectedId === 'none' ? 'Выбрано' : 'Выбрать'}
                    </span>
                  </div>
                </div>
              )}

              {filteredItems.map((item) => {
                const isSelected = selectedId === item.id;
                const hasExample =
                  Boolean(item.exampleText && item.exampleText.trim()) ||
                  Boolean(item.exampleMediaUrls && item.exampleMediaUrls.length > 0);
                const firstImg = item.exampleMediaUrls?.[0];

                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl p-[1.5px] transition-all min-w-0 ${
                      isSelected
                        ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm'
                        : 'bg-gradient-to-r from-sky-300/70 via-pink-300/70 via-orange-300/70 via-pink-300/70 to-sky-300/70'
                    }`}
                  >
                    <div
                      onClick={() => onSelect(item)}
                      className={`h-full rounded-[14.5px] p-3 flex flex-col justify-between gap-2.5 cursor-pointer min-w-0 ${
                        isSelected
                          ? 'bg-gradient-to-r from-sky-100/95 via-pink-100/95 via-orange-100/95 via-pink-100/95 to-sky-100/95'
                          : 'bg-gradient-to-r from-sky-50/90 via-pink-50/90 via-orange-50/90 via-pink-50/90 to-sky-50/90 hover:brightness-102'
                      }`}
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <div className="font-bold text-[14px] text-slate-900 break-words leading-snug">
                            {item.title}
                          </div>
                          {isSelected && (
                            <span className="p-1 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
                              <Check size={13} />
                            </span>
                          )}
                        </div>

                        {firstImg && (
                          <div className="rounded-xl overflow-hidden border border-pink-200 max-h-24 bg-white/80">
                            <img
                              src={firstImg}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-24 object-cover block"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                            />
                          </div>
                        )}

                        <p className="text-[14px] text-slate-700 leading-snug line-clamp-2 break-words">
                          {item.description}
                        </p>

                        <div className="text-[14px] text-slate-700 font-medium leading-snug break-words">
                          <span>{hasExample ? 'Есть живой пример' : 'Пример после 1-го запуска'}</span>
                          {!item.isSystem && (
                            <>
                              <span className="mx-1.5 text-pink-500 font-bold">·</span>
                              <span>{item.isPublic ? 'Публичный' : 'Личный'}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div
                        className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-pink-200/70"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => setExampleModalItem(item)}
                          className="px-2.5 py-1.5 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Eye size={14} className="text-pink-600 shrink-0" />
                          <span>Посмотреть пример</span>
                        </button>

                        <div className="flex items-center gap-1.5">
                          {!item.isSystem && (
                            <button
                              type="button"
                              title="Редактировать шаблон"
                              onClick={() => {
                                setEditingItem(item);
                                setCreateOpen(true);
                              }}
                              className="p-2 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-pink-600 cursor-pointer"
                            >
                              <Edit3 size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelect(item)}
                            className={`px-3 py-1.5 rounded-xl text-[14px] font-bold cursor-pointer ${
                              isSelected
                                ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                                : 'bg-white/95 border border-pink-300 text-slate-900 hover:bg-white'
                            }`}
                          >
                            {isSelected ? 'Выбран' : 'Выбрать'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {filteredItems.length === 0 && (
                <div className="col-span-full p-4 rounded-xl bg-white/80 border border-pink-200 text-slate-700 text-[14px] text-center">
                  Ничего не найдено — измените запрос или создайте свой живой шаблон.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <TemplateExampleModal
        template={exampleModalItem}
        onClose={() => setExampleModalItem(null)}
        onApply={(tpl) => onSelect(tpl)}
        onEdit={(tpl) => {
          setEditingItem(tpl);
          setCreateOpen(true);
        }}
      />

      <TemplateCreateEditModal
        open={createOpen}
        initialItem={editingItem}
        defaultCategory={fallbackNewCat}
        allowedCategories={allowedCategories}
        onClose={() => {
          setCreateOpen(false);
          setEditingItem(null);
        }}
        onSave={handleSaveTemplate}
        onDelete={handleDeleteTemplate}
      />
    </div>
  );
};
