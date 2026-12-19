import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2
} from 'lucide-react';
import { UserAccount } from '../../../types';
import {
  DEFAULT_ECOSYSTEM_CONFIG,
  EcosystemProductItem,
  EcosystemProductsConfig,
  sanitizeHttpUrl
} from '../../../shared/ecosystemProductsConfig';
import {
  fetchAdminEcosystemProducts,
  updateEcosystemProductsOnServer
} from '../../footer/useEcosystemProducts';
import { EcosystemProductsBar } from '../../footer/EcosystemProductsBar';
import { EcosystemLayoutControls } from './EcosystemLayoutControls';
import { NeurosphereLoader } from '../../loaders/NeurosphereLoader';

interface AdminEcosystemProductsTabProps {
  currentUser?: UserAccount | null;
  triggerToast?: (type: 'success' | 'error', message: string) => void;
}

function validateEcosystemConfig(cfg: EcosystemProductsConfig): string | null {
  for (let i = 0; i < cfg.products.length; i++) {
    const item = cfg.products[i];
    if (!item.label.trim()) {
      return `Заполните название у кнопки №${i + 1}`;
    }
    if (!sanitizeHttpUrl(item.href)) {
      return `Проверьте ссылку у кнопки «${item.label}» — нужен формат https://...`;
    }
  }
  return null;
}

export const AdminEcosystemProductsTab: React.FC<AdminEcosystemProductsTabProps> = ({
  currentUser,
  triggerToast
}) => {
  const actorUserId = currentUser?.id || '16926299042';
  const actorUserEmail = currentUser?.email || '';

  const [config, setConfig] = useState<EcosystemProductsConfig>(DEFAULT_ECOSYSTEM_CONFIG);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState<boolean>(false);
  const [newLabel, setNewLabel] = useState<string>('');
  const [newHref, setNewHref] = useState<string>('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null);

  const triggerToastRef = useRef(triggerToast);
  triggerToastRef.current = triggerToast;

  const latestConfigRef = useRef<EcosystemProductsConfig>(config);
  const configVersionRef = useRef<number>(0);
  const savedVersionRef = useRef<number>(0);
  const isSavingRef = useRef<boolean>(false);
  const pendingSaveRef = useRef<{ version: number; showToast: boolean } | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const hasLoadedOnceRef = useRef<boolean>(false);

  const notify = useCallback((kind: 'ok' | 'error', message: string, emitToast = true) => {
    setFeedback({ kind, message });
    if (emitToast && triggerToastRef.current) {
      triggerToastRef.current(kind === 'ok' ? 'success' : 'error', message);
    }
  }, []);

  const loadConfig = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetchAdminEcosystemProducts(actorUserId, actorUserEmail);
      latestConfigRef.current = res.config;
      configVersionRef.current += 1;
      savedVersionRef.current = configVersionRef.current;
      setConfig(res.config);
      setUpdatedAt(res.updatedAt);
      setHasUnsavedDraft(false);
    } catch (err: any) {
      notify('error', err?.message || 'Ошибка загрузки продуктов экосистемы из базы данных');
    } finally {
      setIsLoading(false);
    }
  }, [actorUserId, actorUserEmail, notify]);

  useEffect(() => {
    if (hasLoadedOnceRef.current) return;
    hasLoadedOnceRef.current = true;
    void loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, []);

  const persistVersion = useCallback(
    async (targetVersion: number, options?: { showToast?: boolean; strictValidation?: boolean }) => {
      if (isSavingRef.current) {
        pendingSaveRef.current = {
          version: targetVersion,
          showToast: Boolean(options?.showToast) || Boolean(pendingSaveRef.current?.showToast)
        };
        return;
      }

      const snapshot = latestConfigRef.current;
      const validationError = validateEcosystemConfig(snapshot);
      if (validationError) {
        setHasUnsavedDraft(true);
        if (options?.strictValidation) {
          notify('error', validationError, true);
        } else {
          setFeedback({ kind: 'error', message: `${validationError} — автосохранение ждёт исправления` });
        }
        return;
      }

      isSavingRef.current = true;
      setIsSaving(true);

      try {
        const res = await updateEcosystemProductsOnServer(snapshot, actorUserId, actorUserEmail);
        savedVersionRef.current = Math.max(savedVersionRef.current, targetVersion);
        setUpdatedAt(res.updatedAt);

        // Apply sanitized server response only if no newer edits happened during the request
        if (configVersionRef.current === targetVersion) {
          latestConfigRef.current = res.config;
          setConfig(res.config);
          setHasUnsavedDraft(false);
          notify(
            'ok',
            res.message || 'Изменения сохранены в базе данных и применены на сайте',
            Boolean(options?.showToast)
          );
        }
      } catch (err: any) {
        setHasUnsavedDraft(true);
        notify('error', err?.message || 'Не удалось сохранить изменения в базу данных', true);
      } finally {
        isSavingRef.current = false;
        setIsSaving(false);

        const nextPending = pendingSaveRef.current;
        pendingSaveRef.current = null;
        if (nextPending || configVersionRef.current > savedVersionRef.current) {
          const nextVer = configVersionRef.current;
          void persistVersion(nextVer, {
            showToast: Boolean(nextPending?.showToast),
            strictValidation: false
          });
        }
      }
    },
    [actorUserId, actorUserEmail, notify]
  );

  const commitConfigChange = useCallback(
    (
      updater: (prev: EcosystemProductsConfig) => EcosystemProductsConfig,
      mode: 'immediate' | 'debounced',
      toastOnSuccess = false
    ) => {
      const next = updater(latestConfigRef.current);
      latestConfigRef.current = next;
      const nextVersion = configVersionRef.current + 1;
      configVersionRef.current = nextVersion;

      setConfig(next);
      setHasUnsavedDraft(true);

      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }

      const delayMs = mode === 'immediate' ? 80 : 550;
      autoSaveTimerRef.current = window.setTimeout(() => {
        autoSaveTimerRef.current = null;
        void persistVersion(nextVersion, {
          showToast: toastOnSuccess,
          strictValidation: false
        });
      }, delayMs);
    },
    [persistVersion]
  );

  const handleAddProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = newLabel.trim();
    const cleanHref = sanitizeHttpUrl(newHref);

    if (!cleanLabel) {
      notify('error', 'Введите название новой кнопки продукта');
      return;
    }
    if (!cleanHref) {
      notify('error', 'Укажите корректную ссылку (например https://example.ru/)');
      return;
    }

    const nextItem: EcosystemProductItem = {
      id: `eco-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      label: cleanLabel.slice(0, 80),
      href: cleanHref,
      order: latestConfigRef.current.products.length,
      isActive: true
    };

    setNewLabel('');
    setNewHref('');
    commitConfigChange(
      (prev) => ({
        ...prev,
        products: [...prev.products, nextItem]
      }),
      'immediate',
      true
    );
  };

  const handleUpdateItem = (
    id: string,
    patch: Partial<EcosystemProductItem>,
    mode: 'immediate' | 'debounced' = 'debounced'
  ) => {
    commitConfigChange(
      (prev) => ({
        ...prev,
        products: prev.products.map((item) => (item.id === id ? { ...item, ...patch } : item))
      }),
      mode
    );
  };

  const handleDeleteItem = (id: string) => {
    commitConfigChange(
      (prev) => ({
        ...prev,
        products: prev.products
          .filter((item) => item.id !== id)
          .map((item, idx) => ({ ...item, order: idx }))
      }),
      'immediate',
      true
    );
  };

  const handleMoveItem = (index: number, direction: -1 | 1) => {
    commitConfigChange((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.products.length) return prev;
      const nextList = [...prev.products];
      const [moved] = nextList.splice(index, 1);
      nextList.splice(targetIndex, 0, moved);
      return {
        ...prev,
        products: nextList.map((item, idx) => ({ ...item, order: idx }))
      };
    }, 'immediate');
  };

  const handleResetDefaults = () => {
    commitConfigChange(
      () => ({
        products: DEFAULT_ECOSYSTEM_CONFIG.products.map((p) => ({ ...p })),
        layout: { ...DEFAULT_ECOSYSTEM_CONFIG.layout }
      }),
      'immediate',
      true
    );
  };

  const handleSaveToDatabase = async () => {
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const currentVer = configVersionRef.current;
    await persistVersion(currentVer, { showToast: true, strictValidation: true });
  };

  if (isLoading) {
    return <NeurosphereLoader variant="inline" label="Загрузка продуктов экосистемы из базы данных..." />;
  }

  return (
    <div className="space-y-6 min-w-0">
      {/* Шапка и главные кнопки действий */}
      <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-xs w-full min-w-0">
        <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shrink-0 shadow-xs">
              <Globe className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[18px] sm:text-[20px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent break-words">
                Продукты экосистемы в подвале сайта
              </h2>
              <p className="text-[14px] text-slate-700 font-medium break-words">
                Изменения автоматически сохраняются в базе данных и сразу применяются на сайте в реальном времени.
              </p>
              <p className="text-[14px] text-slate-700 font-medium mt-0.5 break-words">
                {isSaving
                  ? 'Синхронизация с базой данных...'
                  : hasUnsavedDraft
                    ? 'Ожидание сохранения изменений...'
                    : updatedAt
                      ? `Последнее сохранение: ${new Date(updatedAt).toLocaleString('ru-RU')}`
                      : 'Синхронизировано с базой данных'}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={loadConfig}
              disabled={isSaving}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-slate-800 font-bold text-[14px] flex items-center justify-center gap-2 cursor-pointer hover:bg-white transition-all"
            >
              <RefreshCw className="w-4 h-4 shrink-0" />
              <span>Обновить из базы</span>
            </button>

            <button
              type="button"
              onClick={handleResetDefaults}
              disabled={isSaving}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-slate-800 font-bold text-[14px] flex items-center justify-center gap-2 cursor-pointer hover:bg-white transition-all"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>Стандартные 9</span>
            </button>

            <button
              type="button"
              onClick={handleSaveToDatabase}
              disabled={isSaving}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white font-bold text-[14px] shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-opacity"
            >
              {isSaving ? (
                <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Save className="w-4 h-4 shrink-0" />
              )}
              <span>{isSaving ? 'Сохранение...' : 'Сохранить в базу данных'}</span>
            </button>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400">
          <div className="rounded-[14.5px] bg-gradient-to-r from-sky-50/90 via-pink-50/90 via-orange-50/90 via-pink-50/90 to-sky-50/90 px-4 py-3 flex items-center gap-2.5 text-[14px] font-semibold text-slate-900 break-words">
            {feedback.kind === 'ok' ? (
              <CheckCircle2 className="w-5 h-5 text-sky-600 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        </div>
      )}

      {/* Живой предпросмотр подвала */}
      <div className="space-y-2 min-w-0">
        <div className="text-[14px] font-bold text-slate-800 px-1">
          Предпросмотр блока на лендинге (градиент кнопок и выбранная компоновка)
        </div>
        <EcosystemProductsBar previewConfig={config} />
      </div>

      {/* Добавление новой кнопки */}
      <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-xs w-full min-w-0">
        <form
          onSubmit={handleAddProduct}
          className="rounded-[14.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 sm:p-5 space-y-3 min-w-0"
        >
          <h3 className="text-[16px] font-extrabold text-slate-900">Добавить новый продукт в экосистему</h3>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4 space-y-1">
              <label className="block text-[14px] font-bold text-slate-800">Название на кнопке</label>
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                maxLength={80}
                placeholder="Например: ИИ-Маркетолог"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
              />
            </div>

            <div className="md:col-span-5 space-y-1">
              <label className="block text-[14px] font-bold text-slate-800">Ссылка перехода (https://...)</label>
              <input
                type="text"
                value={newHref}
                onChange={(e) => setNewHref(e.target.value)}
                maxLength={500}
                placeholder="https://example.ru/"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
              />
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white font-bold text-[14px] shadow-xs flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Добавить кнопку</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Список кнопок с редактированием и изменением порядка */}
      <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-xs w-full min-w-0">
        <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 sm:p-5 space-y-3 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-pink-200/80 pb-3">
            <h3 className="text-[16px] font-extrabold text-slate-900">
              Список кнопок ({config.products.length})
            </h3>
            <span className="text-[14px] text-slate-700 font-medium">
              Активных на лендинге: {config.products.filter((p) => p.isActive).length}
            </span>
          </div>

          {config.products.length === 0 ? (
            <div className="py-8 text-center text-[14px] font-semibold text-slate-700">
              Список пуст. Добавьте кнопки выше или восстановите стандартные 9.
            </div>
          ) : (
            <div className="space-y-3">
              {config.products.map((item, idx) => {
                const urlValid = Boolean(sanitizeHttpUrl(item.href));
                const labelValid = Boolean(item.label.trim());
                return (
                  <div
                    key={item.id}
                    className={`p-3.5 rounded-xl border transition-all space-y-3 ${
                      item.isActive
                        ? 'bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 via-pink-50/85 to-sky-50/85 border-pink-300/90'
                        : 'bg-white/60 border-slate-300/80 opacity-85'
                    }`}
                  >
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
                      <div className="lg:col-span-1 flex items-center gap-1.5">
                        <span className="w-8 h-8 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-extrabold text-[14px] flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleMoveItem(idx, -1)}
                            disabled={idx === 0}
                            title="Переместить выше"
                            className="p-2 rounded-lg bg-white/90 border border-pink-300 text-slate-800 disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveItem(idx, 1)}
                            disabled={idx === config.products.length - 1}
                            title="Переместить ниже"
                            className="p-2 rounded-lg bg-white/90 border border-pink-300 text-slate-800 disabled:opacity-40 cursor-pointer"
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="lg:col-span-4 space-y-1">
                        <label className="block text-[14px] font-bold text-slate-700 lg:hidden">
                          Название
                        </label>
                        <input
                          type="text"
                          value={item.label}
                          onChange={(e) => handleUpdateItem(item.id, { label: e.target.value }, 'debounced')}
                          maxLength={80}
                          placeholder="Название кнопки"
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl bg-white/95 border text-[14px] font-bold text-slate-900 focus:outline-none focus:ring-2 ${
                            labelValid
                              ? 'border-pink-300 focus:ring-pink-400'
                              : 'border-rose-500 focus:ring-rose-400'
                          }`}
                        />
                      </div>

                      <div className="lg:col-span-4 space-y-1">
                        <label className="block text-[14px] font-bold text-slate-700 lg:hidden">
                          Ссылка
                        </label>
                        <input
                          type="text"
                          value={item.href}
                          onChange={(e) => handleUpdateItem(item.id, { href: e.target.value }, 'debounced')}
                          maxLength={500}
                          placeholder="https://..."
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl bg-white/95 border text-[14px] font-medium text-slate-900 focus:outline-none focus:ring-2 ${
                            urlValid
                              ? 'border-pink-300 focus:ring-pink-400'
                              : 'border-rose-500 focus:ring-rose-400'
                          }`}
                        />
                      </div>

                      <div className="lg:col-span-3 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateItem(item.id, { isActive: !item.isActive }, 'immediate')
                          }
                          className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                            item.isActive
                              ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-2xs'
                              : 'bg-white/90 border border-pink-300 text-slate-700'
                          }`}
                        >
                          {item.isActive ? (
                            <>
                              <Eye className="w-4 h-4 shrink-0" />
                              <span>Показана</span>
                            </>
                          ) : (
                            <>
                              <EyeOff className="w-4 h-4 shrink-0" />
                              <span>Скрыта</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          title="Удалить кнопку"
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-white/90 border border-rose-300 text-rose-700 hover:bg-rose-50 font-bold text-[14px] flex items-center justify-center cursor-pointer transition-all shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {!labelValid && (
                      <div className="text-[14px] font-semibold text-rose-700">
                        Укажите название кнопки
                      </div>
                    )}

                    {!urlValid && (
                      <div className="text-[14px] font-semibold text-rose-700">
                        Укажите корректную внешнюю ссылку, начинающуюся с http:// или https://
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Настройки компоновки и выравнивания */}
      <EcosystemLayoutControls
        layout={config.layout}
        onChange={(nextLayout) => {
          const isTitleEdit = nextLayout.title !== latestConfigRef.current.layout.title;
          commitConfigChange(
            (prev) => ({ ...prev, layout: nextLayout }),
            isTitleEdit ? 'debounced' : 'immediate'
          );
        }}
      />
    </div>
  );
};

export default AdminEcosystemProductsTab;
