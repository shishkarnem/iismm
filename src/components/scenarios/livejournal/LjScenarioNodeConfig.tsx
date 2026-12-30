import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, PenSquare } from 'lucide-react';
import { WorkflowNode } from '../../../types';
import { LjPublicAccount } from '../../channels/livejournal/types';

interface LjScenarioNodeConfigProps {
  node: WorkflowNode;
  activeUserId: string;
  onUpdateConfig: (patch: Record<string, any>, immediateSave?: boolean) => void;
}

export const LjScenarioNodeConfig: React.FC<LjScenarioNodeConfigProps> = ({
  node,
  activeUserId,
  onUpdateConfig
}) => {
  const [accounts, setAccounts] = useState<LjPublicAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const cfg = node.config || {};
  const selectedIds: string[] = Array.isArray(cfg.ljAccountIds)
    ? cfg.ljAccountIds.map(String)
    : [];

  useEffect(() => {
    if (!activeUserId) return;
    setLoading(true);
    fetch(`/api/livejournal/accounts?userId=${encodeURIComponent(activeUserId)}`, {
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
    onUpdateConfig({ ljAccountIds: next }, true);
  };

  const communityOptions = useMemo(() => {
    const active = selectedIds.length
      ? accounts.filter((a) => selectedIds.includes(a.id))
      : accounts;
    const set = new Set<string>();
    for (const a of active) {
      set.add(a.username);
      for (const j of a.usejournals || []) set.add(j);
    }
    return Array.from(set);
  }, [accounts, selectedIds]);

  return (
    <div className="space-y-3 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 p-3.5 text-[14px]">
      <div className="flex items-center gap-2 font-extrabold text-slate-900">
        <PenSquare className="w-4 h-4 text-pink-600 shrink-0" />
        <span>Публикация записи в LiveJournal (ЖЖ)</span>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-slate-800 font-semibold">
          <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
          <span>Загружаем аккаунты LiveJournal...</span>
        </div>
      ) : accounts.length === 0 ? (
        <p className="text-slate-800 font-medium break-words">
          Аккаунты LiveJournal ещё не подключены. Откройте «Каналы» → «LiveJournal (ЖЖ)» → «Подключить».
        </p>
      ) : (
        <div className="space-y-1.5">
          <div className="font-bold text-slate-900">Выберите аккаунты LiveJournal:</div>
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
                  <div className="break-words">{acc.username}</div>
                  <div className={`text-[14px] font-medium ${checked ? 'text-white/95' : 'text-slate-600'}`}>
                    Сообществ: {acc.usejournals.length} · {acc.postsCount} публ.
                  </div>
                </button>
              );
            })}
          </div>
          {selectedIds.length === 0 && (
            <p className="text-slate-700 font-medium">
              Если ничего не отмечено, публикация пойдёт во все активные аккаунты LiveJournal.
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block font-bold text-slate-900 mb-1">Журнал / сообщество</label>
          <select
            value={String(cfg.ljJournal || '')}
            onChange={(e) => onUpdateConfig({ ljJournal: e.target.value }, true)}
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900 font-semibold"
          >
            <option value="">По умолчанию из аккаунта</option>
            {communityOptions.map((j) => (
              <option key={j} value={j}>{j}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-bold text-slate-900 mb-1">Доступ (приватность)</label>
          <select
            value={String(cfg.ljSecurity || '')}
            onChange={(e) => onUpdateConfig({ ljSecurity: e.target.value }, true)}
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900 font-semibold"
          >
            <option value="">По умолчанию из аккаунта</option>
            <option value="public">Открыто всем</option>
            <option value="friends">Только друзьям</option>
            <option value="private">Личная запись</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block font-bold text-slate-900 mb-1">Заголовок (необязательно)</label>
          <input
            type="text"
            value={String(cfg.ljSubject || '')}
            onChange={(e) => onUpdateConfig({ ljSubject: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ ljSubject: cfg.ljSubject || '' }, true)}
            placeholder="Из предыдущего блока"
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-900 mb-1">Теги через запятую</label>
          <input
            type="text"
            value={String(cfg.ljTags || '')}
            onChange={(e) => onUpdateConfig({ ljTags: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ ljTags: cfg.ljTags || '' }, true)}
            placeholder="По умолчанию из аккаунта"
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block font-bold text-slate-900 mb-1">Текст &lt;lj-cut&gt; (необязательно)</label>
          <input
            type="text"
            maxLength={80}
            value={String(cfg.ljCutText || '')}
            onChange={(e) => onUpdateConfig({ ljCutText: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ ljCutText: cfg.ljCutText || '' }, true)}
            placeholder="Например: Читать далее..."
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-900 mb-1">Обложка URL (необязательно)</label>
          <input
            type="url"
            value={String(cfg.ljCoverUrl || '')}
            onChange={(e) => onUpdateConfig({ ljCoverUrl: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ ljCoverUrl: cfg.ljCoverUrl || '' }, true)}
            placeholder="Из картинки сценария"
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(cfg.ljNoComments)}
            onChange={(e) => onUpdateConfig({ ljNoComments: e.target.checked }, true)}
            className="w-4 h-4 accent-pink-600"
          />
          <span>Отключить комментарии к записи</span>
        </label>
        <label className="flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(cfg.ljIncludeSource)}
            onChange={(e) => onUpdateConfig({ ljIncludeSource: e.target.checked }, true)}
            className="w-4 h-4 accent-pink-600"
          />
          <span>Добавлять ссылку на источник в конце записи</span>
        </label>
      </div>
    </div>
  );
};
