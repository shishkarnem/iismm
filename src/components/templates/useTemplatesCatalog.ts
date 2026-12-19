import { useCallback, useEffect, useState } from 'react';
import type {
  GenerationTemplateItem,
  TemplateCategory
} from '../../shared/humanPrompts/postAndStructureTemplates';

export type { GenerationTemplateItem, TemplateCategory };

export type TemplateScopeFilter = 'all' | 'public' | 'mine';

export interface TemplateLastExampleMeta {
  title?: string;
  messageFormat?: 'v2' | 'rich';
  signature?: string;
  inlineButtons?: any[][];
  attachmentType?: string;
  channel?: string;
  publishedAt?: string;
  includeTitleInPost?: boolean;
  scenarioId?: string;
  scenarioName?: string;
  isLastSentPost?: boolean;
}

export interface TemplateBatchRunStatus {
  running: boolean;
  startedAt?: string;
  finishedAt?: string;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  currentTemplateId?: string;
  results: Array<{
    templateId: string;
    scenarioId: string;
    status: 'ok' | 'skipped' | 'error';
    message?: string;
  }>;
}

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

function buildActorHeaders(userId?: string, userEmail?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (userId) headers['x-user-id'] = String(userId);
  if (userEmail) headers['x-user-email'] = String(userEmail);
  return headers;
}

export function useTemplatesCatalog(
  category: TemplateCategory | TemplateCategory[],
  userId?: string,
  options?: { scope?: TemplateScopeFilter; userEmail?: string }
) {
  const categories = Array.isArray(category) ? category : [category];
  const categoriesKey = categories.join(',');
  const scope = options?.scope || 'all';
  const userEmail = options?.userEmail;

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
          if (scope !== 'all') qs.set('scope', scope);
          const headers: Record<string, string> = {};
          if (userId) headers['x-user-id'] = String(userId);
          if (userEmail) headers['x-user-email'] = String(userEmail);
          const res = await fetch(`/api/templates?${qs.toString()}`, { headers });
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
  }, [categoriesKey, userId, scope, userEmail]);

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
        headers: buildActorHeaders(userId, userEmail),
        body: JSON.stringify({
          ...payload,
          userId: userId || 'global',
          userEmail: userEmail || undefined,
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
    [userId, userEmail, reload]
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
        headers: buildActorHeaders(userId, userEmail),
        body: JSON.stringify({
          ...payload,
          userId: userId || 'global',
          userEmail: userEmail || undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.template) {
        throw new Error(data?.error || 'Не удалось обновить шаблон');
      }
      await reload();
      return data.template as GenerationTemplateItem;
    },
    [userId, userEmail, reload]
  );

  const deleteTemplate = useCallback(
    async (id: string): Promise<void> => {
      const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
      const headers: Record<string, string> = {};
      if (userId) headers['x-user-id'] = String(userId);
      if (userEmail) headers['x-user-email'] = String(userEmail);
      const res = await fetch(`/api/templates/${encodeURIComponent(id)}${qs}`, {
        method: 'DELETE',
        headers
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Не удалось удалить шаблон');
      }
      await reload();
    },
    [userId, userEmail, reload]
  );

  const saveExample = useCallback(
    async (
      id: string,
      example: { exampleText?: string; exampleMediaUrls?: string[] }
    ): Promise<GenerationTemplateItem> => {
      const res = await fetch(`/api/templates/${encodeURIComponent(id)}/example`, {
        method: 'POST',
        headers: buildActorHeaders(userId, userEmail),
        body: JSON.stringify(example)
      });
      const data = await res.json();
      if (!res.ok || !data?.template) {
        throw new Error(data?.error || 'Не удалось сохранить пример шаблона');
      }
      await reload();
      return data.template as GenerationTemplateItem;
    },
    [userId, userEmail, reload]
  );

  const runExamplesOnRestreamsav = useCallback(
    async (opts?: { templateId?: string; forceRerunAll?: boolean }): Promise<TemplateBatchRunStatus> => {
      const res = await fetch('/api/templates/run-examples', {
        method: 'POST',
        headers: buildActorHeaders(userId, userEmail),
        body: JSON.stringify({
          userId: userId || undefined,
          userEmail: userEmail || undefined,
          templateId: opts?.templateId || undefined,
          forceRerunAll: Boolean(opts?.forceRerunAll)
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.status) {
        throw new Error(data?.error || 'Не удалось запустить тест шаблонов для @restreamsav');
      }
      if (opts?.templateId) {
        await reload();
      }
      return data.status as TemplateBatchRunStatus;
    },
    [userId, userEmail, reload]
  );

  const getRunExamplesStatus = useCallback(async (): Promise<TemplateBatchRunStatus | null> => {
    try {
      const res = await fetch('/api/templates/run-examples/status');
      if (!res.ok) return null;
      const data = await res.json();
      return (data?.status as TemplateBatchRunStatus) || null;
    } catch {
      return null;
    }
  }, []);

  return {
    items,
    loading,
    error,
    reload,
    createTemplate,
    updateTemplate,
    deleteTemplate,
    saveExample,
    runExamplesOnRestreamsav,
    getRunExamplesStatus
  };
}
