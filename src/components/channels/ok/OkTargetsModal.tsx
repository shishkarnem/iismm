import React, { useEffect, useState } from 'react';
import {
  CheckSquare,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Square,
  Users,
  X
} from 'lucide-react';
import { OkTargetPublic } from './types';

export interface OkTargetsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  connected: boolean;
  targets: OkTargetPublic[];
  onTargetsUpdated: (targets: OkTargetPublic[]) => void;
  onOpenAuth: () => void;
}

export const OkTargetsModal: React.FC<OkTargetsModalProps> = ({
  isOpen,
  onClose,
  userId,
  connected,
  targets,
  onTargetsUpdated,
  onOpenAuth
}) => {
  const [draft, setDraft] = useState<OkTargetPublic[]>([]);
  const [groupInput, setGroupInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(targets.map((t) => ({ ...t })));
      setNotice(null);
    }
  }, [isOpen, targets]);

  if (!isOpen) return null;

  const updateItem = (id: string, patch: Partial<OkTargetPublic>) => {
    setDraft((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const handleRefresh = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/ok/targets/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ userId })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({ type: 'err', text: data?.error || 'Не удалось обновить список групп.' });
        return;
      }
      const next: OkTargetPublic[] = Array.isArray(data.targets) ? data.targets : [];
      setDraft(next);
      onTargetsUpdated(next);
      setNotice({ type: 'ok', text: data.message || 'Группы обновлены!' });
    } catch {
      setNotice({ type: 'err', text: 'Ошибка соединения.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupInput.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/ok/targets/add-group', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ userId, groupIdOrUrl: groupInput.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({ type: 'err', text: data?.error || 'Не удалось добавить группу.' });
        return;
      }
      setGroupInput('');
      const next: OkTargetPublic[] = Array.isArray(data.targets) ? data.targets : [];
      setDraft(next);
      onTargetsUpdated(next);
      setNotice({ type: 'ok', text: data.message || 'Группа добавлена!' });
    } catch {
      setNotice({ type: 'err', text: 'Ошибка сети.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const ownPayload = draft
        .filter((t) => t.isOwn)
        .map((t) => ({
          id: t.id,
          isSelected: t.isSelected,
          crosspostTgToOk: t.crosspostTgToOk,
          crosspostOkToTg: t.crosspostOkToTg,
          tgChannelId: t.tgChannelId || ''
        }));
      const res = await fetch('/api/ok/targets/select', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ userId, targets: ownPayload })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({ type: 'err', text: data?.error || 'Не удалось сохранить выбор.' });
        return;
      }
      const next: OkTargetPublic[] = Array.isArray(data.targets) ? data.targets : [];
      setDraft(next);
      onTargetsUpdated(next);
      setNotice({ type: 'ok', text: data.message || 'Настройки сохранены.' });
    } catch {
      setNotice({ type: 'err', text: 'Ошибка сети.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-200/35 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rounded-[22px] bg-gradient-to-r from-sky-100/92 via-pink-100/92 via-orange-100/92 via-pink-100/92 to-sky-100/92 backdrop-blur-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[18px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent">
                Личка и группы Одноклассников
              </h3>
              <p className="text-[14px] text-slate-800 mt-0.5 break-words">
                Отметьте площадки для публикаций, сценариев и двустороннего кросспостинга
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="w-9 h-9 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!connected && (
            <div className="p-3.5 rounded-2xl bg-white/75 border border-orange-300 flex flex-wrap items-center justify-between gap-2 text-[14px]">
              <span className="text-slate-900 font-semibold">Сначала привяжите свой профиль OK.ru.</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth();
                }}
                className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-bold cursor-pointer"
              >
                Подключить
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleRefresh}
              className="h-10 px-3.5 rounded-xl bg-white/85 hover:bg-white border border-sky-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin text-sky-600 shrink-0" />
              ) : (
                <RefreshCw className="w-4 h-4 text-sky-600 shrink-0" />
              )}
              <span>Обновить группы из OK.ru</span>
            </button>
          </div>

          <form onSubmit={handleAddGroup} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={groupInput}
              onChange={(e) => setGroupInput(e.target.value)}
              placeholder="ID или ссылка на группу (например, ok.ru/group/54...)"
              className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-pink-400"
            />
            <button
              type="submit"
              disabled={busy || !groupInput.trim()}
              className="h-10 px-4 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 disabled:opacity-50 text-white text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Добавить группу</span>
            </button>
          </form>

          {notice && (
            <div
              className={`p-3 rounded-2xl border text-[14px] font-bold break-words ${
                notice.type === 'ok'
                  ? 'bg-sky-50/90 border-sky-400 text-slate-900'
                  : 'bg-orange-50/90 border-orange-400 text-slate-900'
              }`}
            >
              {notice.text}
            </div>
          )}

          {draft.length === 0 ? (
            <div className="p-5 rounded-2xl bg-white/65 border border-pink-200 text-center text-[14px] text-slate-700 font-medium">
              Пока нет подключенных площадок OK.ru. Нажмите «Обновить группы» или добавьте группу по ID.
            </div>
          ) : (
            <div className="space-y-2.5">
              {draft.map((t) => {
                const isGroup = t.targetType === 'group';
                return (
                  <div
                    key={t.id}
                    className="p-3 rounded-2xl bg-white/72 border border-pink-300 space-y-2.5 min-w-0"
                  >
                    <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        disabled={!t.isOwn}
                        onClick={() => updateItem(t.id, { isSelected: !t.isSelected })}
                        className="shrink-0 text-pink-600 disabled:opacity-40 cursor-pointer"
                        aria-label="Выбрать площадку"
                      >
                        {t.isSelected ? (
                          <CheckSquare className="w-5 h-5" />
                        ) : (
                          <Square className="w-5 h-5 text-slate-500" />
                        )}
                      </button>

                      <div className="w-9 h-9 rounded-xl overflow-hidden border border-orange-300 bg-white shrink-0 flex items-center justify-center">
                        {t.avatarUrl ? (
                          <img
                            src={t.avatarUrl}
                            alt={t.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Users className="w-4 h-4 text-orange-600" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-extrabold text-slate-900 break-words">
                          {t.name}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[14px] text-slate-700 mt-0.5">
                          <span className="px-2 py-0.5 rounded-lg bg-white/90 border border-sky-300 font-bold text-slate-900">
                            {isGroup ? 'Группа' : 'Личка'}
                          </span>
                          <span className="px-2 py-0.5 rounded-lg bg-white/90 border border-pink-300 font-bold text-slate-900">
                            {t.isOwn ? 'Вы' : `Команда: ${t.ownerName || 'Участник'}`}
                          </span>
                          {t.groupId && (
                            <span className="text-slate-600 break-all">ID {t.groupId}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {t.isOwn && (
                      <div className="pl-0 sm:pl-7 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 text-[14px]">
                        <label className="inline-flex items-center gap-1.5 font-semibold text-slate-900 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={t.crosspostTgToOk}
                            onChange={(e) => updateItem(t.id, { crosspostTgToOk: e.target.checked })}
                            className="w-4 h-4 accent-pink-500"
                          />
                          <span>TG → OK</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 font-semibold text-slate-900 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={t.crosspostOkToTg}
                            onChange={(e) => updateItem(t.id, { crosspostOkToTg: e.target.checked })}
                            className="w-4 h-4 accent-orange-500"
                          />
                          <span>OK → TG</span>
                        </label>
                        <input
                          type="text"
                          value={t.tgChannelId || ''}
                          onChange={(e) => updateItem(t.id, { tgChannelId: e.target.value })}
                          placeholder="Связанный TG-канал (@name)"
                          className="flex-1 min-w-[180px] h-9 px-2.5 rounded-xl bg-white/90 border border-pink-200 text-[14px] text-slate-900 placeholder:text-slate-500"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold cursor-pointer"
            >
              Закрыть
            </button>
            <button
              type="button"
              disabled={busy || draft.filter((t) => t.isOwn).length === 0}
              onClick={handleSave}
              className="h-10 px-4 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 disabled:opacity-50 text-white text-[14px] font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Save className="w-4 h-4 shrink-0" />}
              <span>Сохранить выбор</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
