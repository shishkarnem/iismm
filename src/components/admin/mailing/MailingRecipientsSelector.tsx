import React, { useMemo, useState } from 'react';
import { CheckSquare, RefreshCw, Search, Square, Users } from 'lucide-react';

export interface MailingRecipientItem {
  userId: string;
  telegramId: number;
  email: string;
  firstName: string;
  lastName: string;
  username: string;
  photoUrl: string;
  status: string;
  tariff: string;
  displayName: string;
}

interface MailingRecipientsSelectorProps {
  channel: 'telegram_rich' | 'email_html';
  recipients: MailingRecipientItem[];
  selectedIds: string[];
  onChangeSelectedIds: (next: string[]) => void;
  isLoading: boolean;
  onRefresh: () => void;
}

export const MailingRecipientsSelector: React.FC<MailingRecipientsSelectorProps> = ({
  channel,
  recipients,
  selectedIds,
  onChangeSelectedIds,
  isLoading,
  onRefresh
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recipients;
    return recipients.filter((r) =>
      [r.displayName, r.username, r.email, String(r.telegramId || ''), r.userId, r.status, r.tariff]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [recipients, searchQuery]);

  const handleSelectAllFiltered = () => {
    const next = new Set(selectedIds);
    for (const r of filtered) next.add(r.userId);
    onChangeSelectedIds(Array.from(next));
  };

  const handleClearAll = () => {
    onChangeSelectedIds([]);
  };

  const toggleOne = (userId: string) => {
    if (selectedSet.has(userId)) {
      onChangeSelectedIds(selectedIds.filter((id) => id !== userId));
    } else {
      onChangeSelectedIds([...selectedIds, userId]);
    }
  };

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
      <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 sm:p-5 space-y-3 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="p-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
              <Users size={17} />
            </span>
            <div className="min-w-0">
              <h3 className="text-[16px] font-bold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                Получатели рассылки ({selectedIds.length} из {recipients.length})
              </h3>
              <p className="text-[14px] text-slate-700 break-words">
                {channel === 'telegram_rich'
                  ? 'Только пользователи со статусом бота «Активный» и активным Telegram ID'
                  : 'Все пользователи с заполненной почтой в профиле (независимо от статуса бота)'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="px-3.5 py-2 rounded-xl bg-white/85 border border-pink-300 text-slate-900 font-bold text-[14px] flex items-center gap-1.5 cursor-pointer self-start sm:self-auto shrink-0 disabled:opacity-50"
          >
            <RefreshCw size={15} className={isLoading ? 'animate-spin text-pink-600' : 'text-pink-600'} />
            <span>Обновить список</span>
          </button>
        </div>

        {/* Search & Bulk Actions */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-pink-600" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по имени, @username, почте или Telegram ID..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-pink-500"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={handleSelectAllFiltered}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-bold text-[14px] flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <CheckSquare size={15} />
              <span>Выбрать всех ({filtered.length})</span>
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="px-3.5 py-2 rounded-xl bg-white/85 border border-pink-300 text-slate-800 font-bold text-[14px] flex items-center gap-1.5 cursor-pointer"
            >
              <Square size={15} />
              <span>Очистить</span>
            </button>
          </div>
        </div>

        {/* Scrollable Recipients Checklist */}
        <div className="max-h-64 overflow-y-auto rounded-2xl bg-white/75 border border-pink-200/90 divide-y divide-pink-100">
          {isLoading ? (
            <div className="p-4 text-[14px] text-slate-700 font-medium text-center">
              Загружаем список получателей из базы данных...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-4 text-[14px] text-slate-600 text-center">
              Подходящие получатели по запросу не найдены.
            </div>
          ) : (
            filtered.map((item) => {
              const checked = selectedSet.has(item.userId);
              return (
                <label
                  key={item.userId}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-pink-50/60 transition-colors min-w-0"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleOne(item.userId)}
                      className="w-4 h-4 accent-pink-600 rounded cursor-pointer shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-[14px] font-bold text-slate-900 break-words">
                        {item.displayName}
                        {item.username ? (
                          <span className="ml-1.5 text-pink-700 font-semibold">{item.username}</span>
                        ) : null}
                      </div>
                      <div className="text-[14px] text-slate-600 break-words">
                        {channel === 'telegram_rich'
                          ? `Telegram ID: ${item.telegramId} · Тариф: ${item.tariff}`
                          : `${item.email} · Бот: ${item.status} · Тариф: ${item.tariff}`}
                      </div>
                    </div>
                  </div>
                  <span className="text-[14px] font-semibold text-sky-800 shrink-0">
                    {item.status}
                  </span>
                </label>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
