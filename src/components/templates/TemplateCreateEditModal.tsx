import React, { useEffect, useState } from 'react';
import { CopyPlus, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { GradientModalShell } from '../ui-kit/ResponsiveActionBtn';
import { AutoGrowVoiceTextarea } from '../ui-kit/AutoGrowVoiceTextarea';
import { GradientSelect } from '../ui-kit/GradientDropdown';
import type { GenerationTemplateItem, TemplateCategory } from './useTemplatesCatalog';

interface TemplateCreateEditModalProps {
  open: boolean;
  initialItem?: GenerationTemplateItem | null;
  defaultCategory: TemplateCategory;
  allowedCategories?: Array<{ value: TemplateCategory; label: string }>;
  allowEditSystem?: boolean;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    category: TemplateCategory;
    title: string;
    description: string;
    prompt: string;
    isPublic: boolean;
    exampleText?: string;
    configJson?: Record<string, any>;
  }) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  onDuplicateAsCustom?: (source: GenerationTemplateItem) => void;
}

export const TemplateCreateEditModal: React.FC<TemplateCreateEditModalProps> = ({
  open,
  initialItem,
  defaultCategory,
  allowedCategories,
  allowEditSystem = false,
  onClose,
  onSave,
  onDelete,
  onDuplicateAsCustom
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [prompt, setPrompt] = useState('');
  const [category, setCategory] = useState<TemplateCategory>(defaultCategory);
  const [exampleText, setExampleText] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const isSystemLocked = Boolean(initialItem?.id && initialItem?.isSystem && !allowEditSystem);
  const isEditingExisting = Boolean(initialItem?.id);

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    if (initialItem) {
      setTitle(initialItem.title || '');
      setDescription(initialItem.description || '');
      setPrompt(initialItem.prompt || '');
      setCategory(initialItem.category || defaultCategory);
      setExampleText(initialItem.exampleText || '');
      setIsPublic(initialItem.isSystem ? true : initialItem.isPublic !== false);
    } else {
      setTitle('');
      setDescription('');
      setPrompt('');
      setCategory(defaultCategory);
      setExampleText('');
      setIsPublic(false);
    }
  }, [open, initialItem, defaultCategory]);

  const handleSubmit = async () => {
    if (isSystemLocked) {
      setErrorMsg('Системный публичный шаблон доступен для копирования в «Свои» — нажмите «Создать свой на основе».');
      return;
    }
    const cleanTitle = title.trim();
    const cleanPrompt = prompt.trim();
    if (!cleanTitle) {
      setErrorMsg('Введите название шаблона');
      return;
    }
    if (!cleanPrompt) {
      setErrorMsg('Опишите инструкцию (промпт), как должен звучать или выглядеть результат');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await onSave({
        id: initialItem?.id || undefined,
        category,
        title: cleanTitle,
        description: description.trim() || 'Авторский живой шаблон от первого лица',
        prompt: cleanPrompt,
        isPublic: initialItem?.isSystem ? true : isPublic,
        exampleText: exampleText.trim() || undefined,
        configJson: initialItem?.configJson
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка при сохранении шаблона');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!initialItem?.id || !onDelete || initialItem.isSystem) return;
    setDeleting(true);
    setErrorMsg('');
    try {
      await onDelete(initialItem.id);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка при удалении шаблона');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <GradientModalShell
      open={open}
      onClose={onClose}
      title={isEditingExisting ? 'Редактирование шаблона' : 'Создать свой живой шаблон'}
      subtitle="Шаблон сохраняется в базе данных — выберите доступность (личный или публичный) и при необходимости обновите промпт"
      icon={isEditingExisting ? <Save size={18} /> : <Plus size={18} />}
      maxWidthClass="max-w-2xl"
      footer={
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {isEditingExisting && initialItem && !initialItem.isSystem && onDelete && (
              <button
                type="button"
                disabled={deleting || saving}
                onClick={handleDelete}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 via-pink-600 to-orange-500 text-white text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {deleting ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                <span>Удалить шаблон</span>
              </button>
            )}
            {isEditingExisting && initialItem && onDuplicateAsCustom && (
              <button
                type="button"
                disabled={deleting || saving}
                onClick={() => onDuplicateAsCustom(initialItem)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CopyPlus size={15} className="text-pink-600 shrink-0" />
                <span>Создать свой на основе</span>
              </button>
            )}
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving || deleting}
              className="px-4 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-slate-900 text-[14px] font-bold cursor-pointer hover:bg-white"
            >
              Отмена
            </button>
            {!isSystemLocked && (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={saving || deleting}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold shadow-md hover:brightness-105 cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                <span>{isEditingExisting ? 'Сохранить в базе' : 'Создать шаблон'}</span>
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-3.5 text-[14px]">
        {initialItem?.isSystem && (
          <div className="p-3 rounded-2xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 border border-pink-300 text-slate-900 leading-snug">
            {allowEditSystem
              ? 'Вы редактируете публичный базовый шаблон напрямую в базе данных — изменения применятся ко всем новым запускам и сценариям.'
              : 'Это базовый публичный шаблон. Нажмите «Создать свой на основе» внизу, чтобы сохранить личную версию со своими правками.'}
          </div>
        )}

        {allowedCategories && allowedCategories.length > 1 && (
          <GradientSelect
            label="Раздел каталога шаблона"
            value={category}
            onChange={(val) => setCategory(val as TemplateCategory)}
            options={allowedCategories.map((c) => ({ value: c.value, label: c.label }))}
          />
        )}

        <div>
          <label className="block text-[14px] font-bold text-slate-900 mb-1">
            Название шаблона или стиля:
          </label>
          <input
            type="text"
            value={title}
            disabled={isSystemLocked}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Например: Честная история про мой провал и вывод"
            className="w-full px-3.5 py-2.5 rounded-xl bg-white/95 border border-pink-300 text-[14px] font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400 disabled:opacity-75"
          />
        </div>

        <div>
          <label className="block text-[14px] font-bold text-slate-900 mb-1">
            Короткое описание для карточки (1–2 строки):
          </label>
          <input
            type="text"
            value={description}
            disabled={isSystemLocked}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="О чём этот стиль и для каких постов или картинок он лучше всего заходит"
            className="w-full px-3.5 py-2.5 rounded-xl bg-white/95 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400 disabled:opacity-75"
          />
        </div>

        <div>
          <label className="block text-[14px] font-bold text-slate-900 mb-1">
            Промпт и правила подачи для нейросети:
          </label>
          <AutoGrowVoiceTextarea
            value={prompt}
            onChange={setPrompt}
            minRows={3}
            maxRows={8}
            placeholder="Например: Пиши от первого лица живым разговорным языком, как автор канала о своём опыте. Без пафоса, канцелярита и штампов."
            className="w-full bg-white/95 border border-pink-300 rounded-xl px-3.5 py-2.5 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
          />
        </div>

        <div>
          <label className="block text-[14px] font-bold text-slate-900 mb-1">
            Пример результата (необязательно):
          </label>
          <AutoGrowVoiceTextarea
            value={exampleText}
            onChange={setExampleText}
            minRows={2}
            maxRows={6}
            placeholder="Можете вставить свой готовый пример. Если оставить пустым — пример сохранится автоматически после реальной отправки поста по этому шаблону."
            className="w-full bg-white/95 border border-pink-300 rounded-xl px-3.5 py-2.5 text-[14px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
          />
        </div>

        <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 border border-pink-300 cursor-pointer">
          <input
            type="checkbox"
            checked={initialItem?.isSystem ? true : isPublic}
            disabled={Boolean(initialItem?.isSystem)}
            onChange={(e) => setIsPublic(e.target.checked)}
            className="w-4 h-4 mt-0.5 rounded border-pink-400 text-pink-600 cursor-pointer shrink-0 disabled:opacity-60"
          />
          <span className="text-[14px] font-semibold text-slate-900 leading-snug">
            Публичный шаблон (доступен в фильтре «Публичные» для всех пользователей; иначе отображается в «Свои»)
          </span>
        </label>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-100/90 border border-rose-300 text-rose-800 font-semibold text-[14px]">
            {errorMsg}
          </div>
        )}
      </div>
    </GradientModalShell>
  );
};
