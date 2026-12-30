import React, { useEffect, useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import { WorkflowNode } from '../../../types';
import { TelegraphPublicAccount } from '../../channels/telegraph/types';

interface TelegraphScenarioNodeConfigProps {
  node: WorkflowNode;
  activeUserId: string;
  onUpdateConfig: (patch: Record<string, any>, immediateSave?: boolean) => void;
}

export const TelegraphScenarioNodeConfig: React.FC<TelegraphScenarioNodeConfigProps> = ({
  node,
  activeUserId,
  onUpdateConfig
}) => {
  const [accounts, setAccounts] = useState<TelegraphPublicAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const cfg = node.config || {};
  const selectedIds: string[] = Array.isArray(cfg.telegraphAccountIds)
    ? cfg.telegraphAccountIds.map(String)
    : [];

  useEffect(() => {
    if (!activeUserId) return;
    setLoading(true);
    fetch(`/api/telegraph/accounts?userId=${encodeURIComponent(activeUserId)}`, {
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
    onUpdateConfig({ telegraphAccountIds: next }, true);
  };

  return (
    <div className="space-y-3 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 p-3.5 text-[14px]">
      <div className="flex items-center gap-2 font-extrabold text-slate-900">
        <FileText className="w-4 h-4 text-pink-600 shrink-0" />
        <span>Публикация статьи в Telegraph (telegra.ph)</span>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-slate-800 font-semibold">
          <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
          <span>Загружаем аккаунты Telegraph...</span>
        </div>
      ) : accounts.length === 0 ? (
        <p className="text-slate-800 font-medium break-words">
          Аккаунты Telegraph ещё не созданы. Откройте «Каналы» → «Telegraph» → «Подключить» (создание в 1 клик).
        </p>
      ) : (
        <div className="space-y-1.5">
          <div className="font-bold text-slate-900">Выберите аккаунты Telegraph:</div>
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
                  <div className="break-words">{acc.shortName}</div>
                  <div className={`text-[14px] font-medium ${checked ? 'text-white/95' : 'text-slate-600'}`}>
                    {acc.authorName || 'Без автора'} · {acc.pageCount} публ.
                  </div>
                </button>
              );
            })}
          </div>
          {selectedIds.length === 0 && (
            <p className="text-slate-700 font-medium">
              Если ничего не отмечено, публикация пойдёт во все активные аккаунты Telegraph.
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block font-bold text-slate-900 mb-1">Заголовок (необязательно)</label>
          <input
            type="text"
            value={String(cfg.telegraphTitle || '')}
            onChange={(e) => onUpdateConfig({ telegraphTitle: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ telegraphTitle: cfg.telegraphTitle || '' }, true)}
            placeholder="Из предыдущего блока"
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-900 mb-1">Автор (необязательно)</label>
          <input
            type="text"
            value={String(cfg.telegraphAuthorName || '')}
            onChange={(e) => onUpdateConfig({ telegraphAuthorName: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ telegraphAuthorName: cfg.telegraphAuthorName || '' }, true)}
            placeholder="По умолчанию из аккаунта"
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
      </div>

      <div>
        <label className="block font-bold text-slate-900 mb-1">Обложка URL (необязательно)</label>
        <input
          type="url"
          value={String(cfg.telegraphCoverUrl || '')}
          onChange={(e) => onUpdateConfig({ telegraphCoverUrl: e.target.value }, false)}
          onBlur={() => onUpdateConfig({ telegraphCoverUrl: cfg.telegraphCoverUrl || '' }, true)}
          placeholder="По умолчанию берётся из картинки сценария"
          className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
        />
      </div>

      <label className="flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
        <input
          type="checkbox"
          checked={Boolean(cfg.telegraphIncludeSource)}
          onChange={(e) => onUpdateConfig({ telegraphIncludeSource: e.target.checked }, true)}
          className="w-4 h-4 accent-pink-600"
        />
        <span>Добавлять ссылку на источник в конце статьи</span>
      </label>
    </div>
  );
};
