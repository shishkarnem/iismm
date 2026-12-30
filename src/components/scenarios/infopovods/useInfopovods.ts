import { useCallback, useEffect, useState } from 'react';
import type { InfopovodItem, InfopovodRecurrence } from '../../../shared/infopovods/russianHolidaysSeed';
import { getTodayDateIsoMsk } from '../../../shared/infopovods/infopovodPromptHelper';

export interface InfopovodFormInput {
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  recurrence: InfopovodRecurrence;
  recurrenceDays: string;
  enabled: boolean;
}

export function useInfopovods(userId: string) {
  const [items, setItems] = useState<InfopovodItem[]>([]);
  const [active, setActive] = useState<InfopovodItem[]>([]);
  const [todayIso, setTodayIso] = useState<string>(() => getTodayDateIsoMsk());
  const [nativeAdNoCtaEnabled, setNativeAdNoCtaEnabled] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const applyServerSnapshot = (data: any) => {
    if (Array.isArray(data?.items)) setItems(data.items);
    if (Array.isArray(data?.active)) setActive(data.active);
    if (typeof data?.todayIso === 'string' && data.todayIso) setTodayIso(data.todayIso);
    if (typeof data?.nativeAdNoCtaEnabled === 'boolean') {
      setNativeAdNoCtaEnabled(data.nativeAdNoCtaEnabled);
    }
  };

  const refresh = useCallback(async () => {
    const cleanUid = String(userId || '').trim();
    if (!cleanUid) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/infopovods?userId=${encodeURIComponent(cleanUid)}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (!res.ok || data?.success === false) {
        throw new Error(data?.error || 'Не удалось загрузить инфоповоды');
      }
      applyServerSnapshot(data);
    } catch (err: any) {
      setError(err?.message || 'Ошибка загрузки инфоповодов');
    } finally {
      setIsLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const updateNativeAdSetting = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      const cleanUid = String(userId || '').trim();
      if (!cleanUid) return false;
      setSavingId('__native_ad_setting__');
      setIsSaving(true);
      setError(null);
      try {
        const res = await fetch('/api/infopovods/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ userId: cleanUid, nativeAdNoCtaEnabled: enabled })
        });
        const data = await res.json();
        if (!res.ok || data?.success === false) {
          throw new Error(data?.error || 'Не удалось сохранить настройку нативной рекламы');
        }
        applyServerSnapshot(data);
        return true;
      } catch (err: any) {
        setError(err?.message || 'Ошибка сохранения настройки');
        return false;
      } finally {
        setSavingId(null);
        setIsSaving(false);
      }
    },
    [userId]
  );

  const createItem = useCallback(
    async (input: InfopovodFormInput): Promise<boolean> => {
      const cleanUid = String(userId || '').trim();
      if (!cleanUid) return false;
      setIsSaving(true);
      setError(null);
      try {
        const res = await fetch('/api/infopovods', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ userId: cleanUid, ...input })
        });
        const data = await res.json();
        if (!res.ok || data?.success === false) {
          throw new Error(data?.error || 'Не удалось добавить инфоповод');
        }
        applyServerSnapshot(data);
        return true;
      } catch (err: any) {
        setError(err?.message || 'Ошибка сохранения инфоповода');
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [userId]
  );

  const updateItem = useCallback(
    async (id: string, patch: Partial<InfopovodFormInput>): Promise<boolean> => {
      const cleanUid = String(userId || '').trim();
      if (!cleanUid || !id) return false;
      setSavingId(id);
      setIsSaving(true);
      setError(null);
      try {
        const res = await fetch(`/api/infopovods/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ userId: cleanUid, ...patch })
        });
        const data = await res.json();
        if (!res.ok || data?.success === false) {
          throw new Error(data?.error || 'Не удалось обновить инфоповод');
        }
        applyServerSnapshot(data);
        return true;
      } catch (err: any) {
        setError(err?.message || 'Ошибка обновления инфоповода');
        return false;
      } finally {
        setSavingId(null);
        setIsSaving(false);
      }
    },
    [userId]
  );

  const deleteItem = useCallback(
    async (id: string): Promise<boolean> => {
      const cleanUid = String(userId || '').trim();
      if (!cleanUid || !id) return false;
      setSavingId(id);
      setIsSaving(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/infopovods/${encodeURIComponent(id)}?userId=${encodeURIComponent(cleanUid)}`,
          { method: 'DELETE', cache: 'no-store' }
        );
        const data = await res.json();
        if (!res.ok || data?.success === false) {
          throw new Error(data?.error || 'Не удалось удалить инфоповод');
        }
        applyServerSnapshot(data);
        return true;
      } catch (err: any) {
        setError(err?.message || 'Ошибка удаления инфоповода');
        return false;
      } finally {
        setSavingId(null);
        setIsSaving(false);
      }
    },
    [userId]
  );

  const resetDefaults = useCallback(async (): Promise<boolean> => {
    const cleanUid = String(userId || '').trim();
    if (!cleanUid) return false;
    setIsSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/infopovods/reset-defaults', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ userId: cleanUid })
      });
      const data = await res.json();
      if (!res.ok || data?.success === false) {
        throw new Error(data?.error || 'Не удалось восстановить праздники РФ');
      }
      applyServerSnapshot(data);
      return true;
    } catch (err: any) {
      setError(err?.message || 'Ошибка восстановления праздников РФ');
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [userId]);

  return {
    items,
    active,
    todayIso,
    nativeAdNoCtaEnabled,
    isLoading,
    isSaving,
    savingId,
    error,
    setError,
    refresh,
    updateNativeAdSetting,
    createItem,
    updateItem,
    deleteItem,
    resetDefaults
  };
}
