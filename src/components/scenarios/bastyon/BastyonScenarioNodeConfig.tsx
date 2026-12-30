import React, { useEffect, useState } from 'react';
import { Globe, Loader2 } from 'lucide-react';
import { WorkflowNode } from '../../../types';
import { BastyonPublicAccount } from '../../channels/bastyon/types';

interface BastyonScenarioNodeConfigProps {
  node: WorkflowNode;
  activeUserId: string;
  onUpdateConfig: (patch: Record<string, any>, immediateSave?: boolean) => void;
}

export const BastyonScenarioNodeConfig: React.FC<BastyonScenarioNodeConfigProps> = ({
  node,
  activeUserId,
  onUpdateConfig
}) => {
  const [accounts, setAccounts] = useState<BastyonPublicAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const cfg = node.config || {};
  const selectedIds: string[] = Array.isArray(cfg.bastyonAccountIds)
    ? cfg.bastyonAccountIds.map(String)
    : [];

  useEffect(() => {
    if (!activeUserId) return;
    setLoading(true);
    fetch(`/api/bastyon/accounts?userId=${encodeURIComponent(activeUserId)}`, {
      cache: 'no-store',
      headers: { 'x-user-id': activeUserId }
    })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.accounts)) setAccounts(d.accounts);
      })
      .catch(() => null)
      .finally(() => setLoading(false));
  }, [activeUserId]);

  const toggle = (id: string) => {
    const next = selectedIds.includes(id)
      ? selectedIds.filter((x) => x !== id)
      : [...selectedIds, id];
    onUpdateConfig({ bastyonAccountIds: next }, true);
  };

  return (
    <div className="space-y-3 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 p-3.5 text-[14px]">
      <div className="flex items-center gap-2 font-extrabold text-slate-900">
        <Globe className="w-4 h-4 text-pink-600 shrink-0" />
        <span>Публикация / подготовка поста для Bastyon (Pocketnet)</span>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-slate-800 font-semibold">
          <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
          <span>Загружаем каналы Bastyon...</span>
        </div>
      ) : accounts.length === 0 ? (
        <p className="text-slate-800 font-medium break-words">
          Каналы Bastyon ещё не подключены. Откройте «Каналы» → «Bastyon» → «Подключить».
        </p>
      ) : (
        <div className="space-y-1.5">
          <div className="font-bold text-slate-900">Выберите каналы Bastyon:</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {accounts.map((acc) => {
              const checked = selectedIds.includes(acc.id);
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => toggle(acc.id)}
                  className={`p-2.5 rounded-xl border text-left font-bold cursor-pointer transition-all min-w-0 ${
                    checked
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white border-pink-400'
                      : 'bg-white/90 text-slate-900 border-pink-300'
                  }`}
                >
                  <div className="break-words">{acc.displayName}</div>
                  <div className={`text-[14px] font-medium ${checked ? 'text-white/95' : 'text-slate-600'}`}>
                    {acc.publishMode === 'webhook' ? 'Webhook' : 'Конвертер'} · {acc.postsCount} публ.
                  </div>
                </button>
              );
            })}
          </div>
          {selectedIds.length === 0 && (
            <p className="text-slate-700 font-medium">
              Если ничего не отмечено, шаг сработает для всех активных каналов Bastyon.
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block font-bold text-slate-900 mb-1">Заголовок (до 140 симв.)</label>
          <input
            type="text"
            maxLength={140}
            value={String(cfg.bastyonCaption || '')}
            onChange={(e) => onUpdateConfig({ bastyonCaption: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ bastyonCaption: cfg.bastyonCaption || '' }, true)}
            placeholder="Из предыдущего блока"
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-900 mb-1">Теги (до 5 через запятую)</label>
          <input
            type="text"
            maxLength={200}
            value={String(cfg.bastyonTags || '')}
            onChange={(e) => onUpdateConfig({ bastyonTags: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ bastyonTags: cfg.bastyonTags || '' }, true)}
            placeholder="По умолчанию из канала"
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block font-bold text-slate-900 mb-1">Язык публикации</label>
          <select
            value={String(cfg.bastyonLang || 'ru')}
            onChange={(e) => onUpdateConfig({ bastyonLang: e.target.value === 'en' ? 'en' : 'ru' }, true)}
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900 font-semibold"
          >
            <option value="ru">Русский (ru)</option>
            <option value="en">English (en)</option>
          </select>
        </div>
        <div>
          <label className="block font-bold text-slate-900 mb-1">Обложка URL (необязательно)</label>
          <input
            type="url"
            value={String(cfg.bastyonCoverUrl || '')}
            onChange={(e) => onUpdateConfig({ bastyonCoverUrl: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ bastyonCoverUrl: cfg.bastyonCoverUrl || '' }, true)}
            placeholder="Из картинки сценария"
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
      </div>

      <label className="flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
        <input
          type="checkbox"
          checked={Boolean(cfg.bastyonIncludeSource)}
          onChange={(e) => onUpdateConfig({ bastyonIncludeSource: e.target.checked }, true)}
          className="w-4 h-4 accent-pink-600"
        />
        <span>Добавлять ссылку на источник в конце поста</span>
      </label>

      <p className="text-slate-700 font-medium break-words">
        Для каналов с Webhook пост уходит автоматически. В быстром режиме пост конвертируется под правила Bastyon и сохраняется в «Посты и заготовки» с защитой от дублей.
      </p>
    </div>
  );
};
