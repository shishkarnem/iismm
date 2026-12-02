import React, { useCallback, useEffect, useState } from 'react';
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

export const AdminEcosystemProductsTab: React.FC<AdminEcosystemProductsTabProps> = ({
  currentUser,
  triggerToast
}) => {
  const actorUserId = currentUser?.id || '16926299042';

  const [config, setConfig] = useState<EcosystemProductsConfig>(DEFAULT_ECOSYSTEM_CONFIG);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [newLabel, setNewLabel] = useState<string>('');
  const [newHref, setNewHref] = useState<string>('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null);

  const notify = useCallback(
    (kind: 'ok' | 'error', message: string) => {
      setFeedback({ kind, message });
      if (triggerToast) {
        triggerToast(kind === 'ok' ? 'success' : 'error', message);
      }
    },
    [triggerToast]
  );

  const loadConfig = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetchAdminEcosystemProducts(actorUserId);
      setConfig(res.config);
      setUpdatedAt(res.updatedAt);
    } catch (err: any) {
      notify('error', err?.message || 'Ошибка загрузки продуктов экосистемы из базы данных');
    } finally {
      setIsLoading(false);
    }
  }, [actorUserId, notify]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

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
      order: config.products.length,
      isActive: true
    };

    setConfig((prev) => ({
      ...prev,
      products: [...prev.products, nextItem]
    }));
    setNewLabel('');
    setNewHref('');
    setFeedback({
      kind: 'ok',
      message: `Кнопка «${nextItem.label}» добавлена в список. Нажмите «Сохранить в базу данных», чтобы применить на сайте.`
    });
  };

  const handleUpdateItem = (id: string, patch: Partial<EcosystemProductItem>) => {
    setConfig((prev) => ({
      ...prev,
      products: prev.products.map((item) => (item.id === id ? { ...item, ...patch } : item))
    }));
  };

  const handleDeleteItem = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      products: prev.products
        .filter((item) => item.id !== id)
        .map((item, idx) => ({ ...item, order: idx }))
    }));
  };

  const handleMoveItem = (index: number, direction: -1 | 1) => {
    setConfig((prev) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= prev.products.length) return prev;
      const nextList = [...prev.products];
      const [moved] = nextList.splice(index, 1);
      nextList.splice(targetIndex, 0, moved);
      return {
        ...prev,
        products: nextList.map((item, idx) => ({ ...item, order: idx }))
      };
    });
  };

  const handleResetDefaults = () => {
    setConfig({
      products: DEFAULT_ECOSYSTEM_CONFIG.products.map((p) => ({ ...p })),
      layout: { ...DEFAULT_ECOSYSTEM_CONFIG.layout }
    });
    setFeedback({
      kind: 'ok',
      message: 'Загружены базовые 9 продуктов и стандартная компоновка. Нажмите «Сохранить в базу данных».'
    });
  };

  const handleSaveToDatabase = async () => {
    for (let i = 0; i < config.products.length; i++) {
      const item = config.products[i];
      if (!item.label.trim()) {
        notify('error', `Заполните название у кнопки №${i + 1}`);
        return;
      }
      if (!sanitizeHttpUrl(item.href)) {
        notify('error', `Проверьте ссылку у кнопки «${item.label}» — нужен формат https://...`);
        return;
      }
    }

    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await updateEcosystemProductsOnServer(config, actorUserId);
      setConfig(res.config);
      setUpdatedAt(res.updatedAt);
      notify(
        'ok',
        res.message || 'Продукты экосистемы и настройки компоновки сохранены в PostgreSQL для всех пользователей'
      );
    } catch (err: any) {
      notify('error', err?.message || 'Не удалось сохранить изменения в базу данных');
    } finally {
      setIsSaving(false);
    }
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
                Добавляйте любое количество кнопок-ссылок и управляйте их расположением. Истина хранится в базе данных.
              </p>
              {updatedAt && (
                <p className="text-[14px] text-slate-600 font-medium mt-0.5 break-words">
                  Последнее сохранение: {new Date(updatedAt).toLocaleString('ru-RU')}
                </p>
              )}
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
                          onChange={(e) => handleUpdateItem(item.id, { label: e.target.value })}
                          maxLength={80}
                          placeholder="Название кнопки"
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white/95 border border-pink-300 text-[14px] font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400"
                        />
                      </div>

                      <div className="lg:col-span-4 space-y-1">
                        <label className="block text-[14px] font-bold text-slate-700 lg:hidden">
                          Ссылка
                        </label>
                        <input
                          type="text"
                          value={item.href}
                          onChange={(e) => handleUpdateItem(item.id, { href: e.target.value })}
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
                          onClick={() => handleUpdateItem(item.id, { isActive: !item.isActive })}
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
        onChange={(nextLayout) => setConfig((prev) => ({ ...prev, layout: nextLayout }))}
      />

      {/* Нижняя кнопка сохранения для удобства */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleSaveToDatabase}
          disabled={isSaving}
          className="w-full sm:w-auto min-h-[48px] px-6 py-3 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white font-bold text-[15px] shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-opacity"
        >
          {isSaving ? (
            <RefreshCw className="w-5 h-5 animate-spin shrink-0" />
          ) : (
            <Save className="w-5 h-5 shrink-0" />
          )}
          <span>{isSaving ? 'Сохранение...' : 'Сохранить продукты и компоновку в базу данных'}</span>
        </button>
      </div>
    </div>
  );
};

export default AdminEcosystemProductsTab;
