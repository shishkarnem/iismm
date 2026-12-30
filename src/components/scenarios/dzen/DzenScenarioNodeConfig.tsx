import React, { useEffect, useState } from 'react';
import { Loader2, Newspaper } from 'lucide-react';
import { WorkflowNode } from '../../../types';
import { DzenPublicChannel } from '../../channels/dzen/types';

interface DzenScenarioNodeConfigProps {
  node: WorkflowNode;
  activeUserId: string;
  onUpdateConfig: (patch: Record<string, any>, immediateSave?: boolean) => void;
}

export const DzenScenarioNodeConfig: React.FC<DzenScenarioNodeConfigProps> = ({
  node,
  activeUserId,
  onUpdateConfig
}) => {
  const [channels, setChannels] = useState<DzenPublicChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const cfg = node.config || {};
  const selectedIds: string[] = Array.isArray(cfg.dzenChannelIds) ? cfg.dzenChannelIds.map(String) : [];

  useEffect(() => {
    if (!activeUserId) return;
    setLoading(true);
    fetch(`/api/dzen/channels?userId=${encodeURIComponent(activeUserId)}`, {
      cache: 'no-store',
      headers: { 'x-user-id': activeUserId }
    })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.channels)) {
          setChannels(d.channels);
        }
      })
      .catch(() => null)
      .finally(() => setLoading(false));
  }, [activeUserId]);

  const toggle = (id: string) => {
    const next = selectedIds.includes(id)
      ? selectedIds.filter((x) => x !== id)
      : [...selectedIds, id];
    onUpdateConfig({ dzenChannelIds: next }, true);
  };

  return (
    <div className="space-y-3 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 p-3.5 text-[14px]">
      <div className="flex items-center gap-2 font-extrabold text-slate-900">
        <Newspaper className="w-4 h-4 text-pink-600 shrink-0" />
        <span>Публикация в личную RSS-ленту Дзена</span>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-slate-800 font-semibold">
          <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
          <span>Загружаем каналы Дзена...</span>
        </div>
      ) : channels.length === 0 ? (
        <p className="text-slate-800 font-medium break-words">
          Каналы Дзена ещё не созданы. Добавьте канал в разделе «Каналы» — и он сразу появится здесь для выбора.
        </p>
      ) : (
        <div className="space-y-1.5">
          <div className="font-bold text-slate-900">Выберите каналы Дзена:</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {channels.map((ch) => {
              const checked = selectedIds.includes(ch.id);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => toggle(ch.id)}
                  className={`p-2.5 rounded-xl border text-left font-bold cursor-pointer transition-all min-w-0 ${
                    checked
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white border-pink-400'
                      : 'bg-white/90 text-slate-900 border-pink-300'
                  }`}
                >
                  <div className="break-words">{ch.name}</div>
                  <div className={`text-[14px] font-medium ${checked ? 'text-white/95' : 'text-slate-600'}`}>
                    {ch.category} · {ch.postsCount} публ.
                  </div>
                </button>
              );
            })}
          </div>
          {selectedIds.length === 0 && (
            <p className="text-slate-700 font-medium">
              Если ничего не отмечено, публикация пойдёт во все активные каналы Дзена.
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block font-bold text-slate-900 mb-1">Заголовок (необязательно)</label>
          <input
            type="text"
            value={String(cfg.dzenTitle || '')}
            onChange={(e) => onUpdateConfig({ dzenTitle: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ dzenTitle: cfg.dzenTitle || '' }, true)}
            placeholder="Из предыдущего блока"
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-900 mb-1">Рубрика (необязательно)</label>
          <input
            type="text"
            value={String(cfg.dzenCategory || '')}
            onChange={(e) => onUpdateConfig({ dzenCategory: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ dzenCategory: cfg.dzenCategory || '' }, true)}
            placeholder="По умолчанию из канала"
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
      </div>

      <div>
        <label className="block font-bold text-slate-900 mb-1">Обложка URL (необязательно)</label>
        <input
          type="url"
          value={String(cfg.dzenCoverUrl || '')}
          onChange={(e) => onUpdateConfig({ dzenCoverUrl: e.target.value }, false)}
          onBlur={() => onUpdateConfig({ dzenCoverUrl: cfg.dzenCoverUrl || '' }, true)}
          placeholder="По умолчанию берётся из картинки сценария"
          className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
        />
      </div>

      <label className="flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
        <input
          type="checkbox"
          checked={Boolean(cfg.dzenAdult)}
          onChange={(e) => onUpdateConfig({ dzenAdult: e.target.checked }, true)}
          className="w-4 h-4 accent-pink-600"
        />
        <span>Пометка 18+ (media:rating = adult)</span>
      </label>
    </div>
  );
};
