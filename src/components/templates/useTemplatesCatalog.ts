import { useCallback, useEffect, useState } from 'react';
import type {
  GenerationTemplateItem,
  TemplateCategory
} from '../../shared/humanPrompts/postAndStructureTemplates';

export type { GenerationTemplateItem, TemplateCategory };

export interface TakeStylePayload {
  styleId?: string;
  styleTitle?: string;
  styleCategory?: string;
  stylePrompt?: string;
  structureId?: string;
  scenarioId?: string;
  imageStyleId?: string;
  messageFormat?: 'v2' | 'rich';
  category?: string;
  sourcePostId?: string;
  sourceTitle?: string;
  attachmentUrls?: string[];
}

const TAKE_STYLE_STORAGE_KEY = 'iismm_take_style_draft';

export function saveTakeStylePayload(payload: TakeStylePayload): void {
  try {
    sessionStorage.setItem(TAKE_STYLE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export function peekTakeStylePayload(): TakeStylePayload | null {
  try {
    const raw = sessionStorage.getItem(TAKE_STYLE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as TakeStylePayload) : null;
  } catch {
    return null;
  }
}

export function consumeTakeStylePayload(): TakeStylePayload | null {
  try {
    const raw = sessionStorage.getItem(TAKE_STYLE_STORAGE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(TAKE_STYLE_STORAGE_KEY);
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as TakeStylePayload) : null;
  } catch {
    return null;
  }
}

export function useTemplatesCatalog(
  category: TemplateCategory | TemplateCategory[],
  userId?: string
) {
  const categories = Array.isArray(category) ? category : [category];
  const categoriesKey = categories.join(',');
  const [items, setItems] = useState<GenerationTemplateItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const catList = categoriesKey.split(',').filter(Boolean);
      const responses = await Promise.all(
        catList.map(async (cat) => {
          const qs = new URLSearchParams();
          qs.set('category', cat);
          if (userId) qs.set('userId', String(userId));
          const res = await fetch(`/api/templates?${qs.toString()}`);
          if (!res.ok) throw new Error(`Ошибка загрузки шаблонов (${res.status})`);
          const data = await res.json();
          return Array.isArray(data?.templates)
            ? (data.templates as GenerationTemplateItem[])
            : [];
        })
      );
      const merged: GenerationTemplateItem[] = [];
      const seen = new Set<string>();
      for (const batch of responses) {
        for (const tpl of batch) {
          if (!tpl?.id || seen.has(tpl.id)) continue;
          seen.add(tpl.id);
          merged.push(tpl);
        }
      }
      setItems(merged);
    } catch (err: any) {
      setError(err?.message || 'Не удалось загрузить каталог шаблонов');
    } finally {
      setLoading(false);
    }
  }, [categoriesKey, userId]);

  useEffect(() => {
    reload();
  }, [reload]);

  const createTemplate = useCallback(
    async (payload: {
      category: TemplateCategory;
      title: string;
      description?: string;
      prompt: string;
      isPublic?: boolean;
      exampleText?: string;
      exampleMediaUrls?: string[];
      configJson?: Record<string, any>;
    }): Promise<GenerationTemplateItem> => {
      const res = await fetch('/api/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          userId: userId || 'global',
          isPublic: payload.isPublic !== false
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.template) {
        throw new Error(data?.error || 'Не удалось сохранить шаблон');
      }
      await reload();
      return data.template as GenerationTemplateItem;
    },
    [userId, reload]
  );

  const updateTemplate = useCallback(
    async (
      id: string,
      payload: {
        category?: TemplateCategory;
        title?: string;
        description?: string;
        prompt?: string;
        isPublic?: boolean;
        exampleText?: string;
        exampleMediaUrls?: string[];
        configJson?: Record<string, any>;
      }
    ): Promise<GenerationTemplateItem> => {
      const res = await fetch(`/api/templates/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          userId: userId || 'global'
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.template) {
        throw new Error(data?.error || 'Не удалось обновить шаблон');
      }
      await reload();
      return data.template as GenerationTemplateItem;
    },
    [userId, reload]
  );

  const deleteTemplate = useCallback(
    async (id: string): Promise<void> => {
      const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
      const res = await fetch(`/api/templates/${encodeURIComponent(id)}${qs}`, {
        method: 'DELETE'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Не удалось удалить шаблон');
      }
      await reload();
    },
    [userId, reload]
  );

  const saveExample = useCallback(
    async (
      id: string,
      example: { exampleText?: string; exampleMediaUrls?: string[] }
    ): Promise<GenerationTemplateItem> => {
      const res = await fetch(`/api/templates/${encodeURIComponent(id)}/example`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(example)
      });
      const data = await res.json();
      if (!res.ok || !data?.template) {
        throw new Error(data?.error || 'Не удалось сохранить пример шаблона');
      }
      await reload();
      return data.template as GenerationTemplateItem;
    },
    [reload]
  );

  return {
    items,
    loading,
    error,
    reload,
    createTemplate,
    updateTemplate,
    deleteTemplate,
    saveExample
  };
}
