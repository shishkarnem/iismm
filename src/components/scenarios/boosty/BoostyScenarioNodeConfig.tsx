import React, { useEffect, useState } from 'react';
import { Flame, Loader2 } from 'lucide-react';
import { WorkflowNode } from '../../../types';
import {
  BOOSTY_ACCESS_LABELS,
  BoostyAccessLevel,
  BoostyPublicAccount
} from '../../channels/boosty/types';

interface BoostyScenarioNodeConfigProps {
  node: WorkflowNode;
  activeUserId: string;
  onUpdateConfig: (patch: Record<string, any>, immediateSave?: boolean) => void;
}

export const BoostyScenarioNodeConfig: React.FC<BoostyScenarioNodeConfigProps> = ({
  node,
  activeUserId,
  onUpdateConfig
}) => {
  const [accounts, setAccounts] = useState<BoostyPublicAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const cfg = node.config || {};
  const selectedIds: string[] = Array.isArray(cfg.boostyAccountIds)
    ? cfg.boostyAccountIds.map(String)
    : [];
  const accessLevel: BoostyAccessLevel =
    cfg.boostyAccessLevel === 'subscribers' || cfg.boostyAccessLevel === 'paid'
      ? cfg.boostyAccessLevel
      : 'public';

  useEffect(() => {
    if (!activeUserId) return;
    setLoading(true);
    fetch(`/api/boosty/accounts?userId=${encodeURIComponent(activeUserId)}`, {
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
    onUpdateConfig({ boostyAccountIds: next }, true);
  };

  return (
    <div className="space-y-3 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 p-3.5 text-[14px]">
      <div className="flex items-center gap-2 font-extrabold text-slate-900">
        <Flame className="w-4 h-4 text-pink-600 shrink-0" />
        <span>Публикация / подготовка поста для Boosty</span>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-slate-800 font-semibold">
          <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
          <span>Загружаем блоги Boosty...</span>
        </div>
      ) : accounts.length === 0 ? (
        <p className="text-slate-800 font-medium break-words">
          Блоги Boosty ещё не подключены. Откройте «Каналы» → «Boosty» → «Подключить».
        </p>
      ) : (
        <div className="space-y-1.5">
          <div className="font-bold text-slate-900">Выберите блоги Boosty:</div>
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
              Если ничего не отмечено, шаг сработает для всех активных блогов Boosty.
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block font-bold text-slate-900 mb-1">Заголовок (до 180 симв.)</label>
          <input
            type="text"
            maxLength={180}
            value={String(cfg.boostyTitle || '')}
            onChange={(e) => onUpdateConfig({ boostyTitle: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ boostyTitle: cfg.boostyTitle || '' }, true)}
            placeholder="Из предыдущего блока"
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
        <div>
          <label className="block font-bold text-slate-900 mb-1">Теги (до 10 через запятую)</label>
          <input
            type="text"
            maxLength={240}
            value={String(cfg.boostyTags || '')}
            onChange={(e) => onUpdateConfig({ boostyTags: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ boostyTags: cfg.boostyTags || '' }, true)}
            placeholder="По умолчанию из блога"
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block font-bold text-slate-900 mb-1">Уровень доступа</label>
          <select
            value={accessLevel}
            onChange={(e) => onUpdateConfig({ boostyAccessLevel: e.target.value as BoostyAccessLevel }, true)}
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900 font-semibold"
          >
            {(Object.keys(BOOSTY_ACCESS_LABELS) as BoostyAccessLevel[]).map((lvl) => (
              <option key={lvl} value={lvl}>
                {BOOSTY_ACCESS_LABELS[lvl]}
              </option>
            ))}
          </select>
        </div>
        {accessLevel === 'paid' ? (
          <div>
            <label className="block font-bold text-slate-900 mb-1">Цена (₽)</label>
            <input
              type="number"
              min={0}
              max={100000}
              value={String(cfg.boostyPriceRub || '')}
              onChange={(e) => onUpdateConfig({ boostyPriceRub: Number(e.target.value || 0) || 0 }, false)}
              onBlur={() => onUpdateConfig({ boostyPriceRub: Number(cfg.boostyPriceRub || 0) || 0 }, true)}
              placeholder="299"
              className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
            />
          </div>
        ) : (
          <div>
            <label className="block font-bold text-slate-900 mb-1">Обложка URL (необязательно)</label>
            <input
              type="url"
              value={String(cfg.boostyCoverUrl || '')}
              onChange={(e) => onUpdateConfig({ boostyCoverUrl: e.target.value }, false)}
              onBlur={() => onUpdateConfig({ boostyCoverUrl: cfg.boostyCoverUrl || '' }, true)}
              placeholder="Из картинки сценария"
              className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-slate-900"
            />
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <label className="flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(cfg.boostyIncludeSource)}
            onChange={(e) => onUpdateConfig({ boostyIncludeSource: e.target.checked }, true)}
            className="w-4 h-4 accent-pink-600"
          />
          <span>Добавлять ссылку на источник (Telegram / ВК / ОК / сайт)</span>
        </label>
        <label className="flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(cfg.boostyDisableComments)}
            onChange={(e) => onUpdateConfig({ boostyDisableComments: e.target.checked }, true)}
            className="w-4 h-4 accent-pink-600"
          />
          <span>Отключать комментарии (передаётся в Webhook)</span>
        </label>
      </div>

      <p className="text-slate-700 font-medium break-words">
        Работает после любых триггеров (Telegram, ВК, ОК, RSS, расписание). С Webhook-мостом пост уходит автоматически; в быстром режиме — сохраняется в «Посты и заготовки» с защитой от дублей.
      </p>
    </div>
  );
};
