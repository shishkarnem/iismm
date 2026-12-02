import React, { useMemo, useState } from 'react';
import { FileText, RefreshCw, Filter } from 'lucide-react';

export interface BillingTransactionItem {
  id: string;
  user_id?: string;
  type?: string;
  balance_type?: string;
  amount: number | string;
  description?: string;
  desc?: string;
  comment?: string;
  status?: string;
  created_at?: string;
  createdAt?: string;
  date?: string;
}

interface BillingTransactionsSectionProps {
  transactions: BillingTransactionItem[];
  timezone?: string;
  onRefresh: () => void;
}

type BillingFilterType = 'all' | 'pay' | 'tarif' | 'start' | 'ref' | 'cost' | 'admin';

const FILTER_OPTIONS: Array<{ id: BillingFilterType; label: string }> = [
  { id: 'all', label: 'Все операции' },
  { id: 'tarif', label: 'Тарифные начисления' },
  { id: 'pay', label: 'Пополнения и оплаты' },
  { id: 'ref', label: 'Партнёрские' },
  { id: 'start', label: 'Стартовые' },
  { id: 'cost', label: 'Списания' },
  { id: 'admin', label: 'Начисления админа' }
];

function getTypeBadgeLabel(rawType?: string): string {
  const t = String(rawType || '').toLowerCase();
  if (t === 'tarif') return 'Тариф';
  if (t === 'pay') return 'Оплата';
  if (t === 'ref') return 'Партнёрка';
  if (t === 'start' || t === 'start_tma' || t === 'start_email') return 'Старт';
  if (t === 'cost') return 'Списание';
  if (t === 'admin') return 'Админ';
  return 'Операция';
}

function matchesBillingFilter(rawType: string | undefined, filter: BillingFilterType): boolean {
  if (filter === 'all') return true;
  const t = String(rawType || '').toLowerCase();
  if (filter === 'start') {
    return t === 'start' || t === 'start_tma' || t === 'start_email';
  }
  return t === filter;
}

export function formatBillingDateTime(rawValue?: string | null, timezone?: string): string {
  const raw = String(rawValue || '').trim();
  if (!raw) return 'Дата не указана';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;

  try {
    return parsed.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      ...(timezone ? { timeZone: timezone } : {})
    });
  } catch {
    return parsed.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }
}

export default function BillingTransactionsSection({
  transactions,
  timezone,
  onRefresh
}: BillingTransactionsSectionProps) {
  const [selectedType, setSelectedType] = useState<BillingFilterType>('all');

  const countsByType = useMemo(() => {
    const map: Record<BillingFilterType, number> = {
      all: transactions.length,
      tarif: 0,
      pay: 0,
      ref: 0,
      start: 0,
      cost: 0,
      admin: 0
    };
    for (const tx of transactions) {
      const t = String(tx.type || '').toLowerCase();
      if (t === 'tarif') map.tarif++;
      else if (t === 'pay') map.pay++;
      else if (t === 'ref') map.ref++;
      else if (t === 'start' || t === 'start_tma' || t === 'start_email') map.start++;
      else if (t === 'cost') map.cost++;
      else if (t === 'admin') map.admin++;
    }
    return map;
  }, [transactions]);

  const filteredTransactions = useMemo(
    () => transactions.filter((tx) => matchesBillingFilter(tx.type, selectedType)),
    [transactions, selectedType]
  );

  return (
    <div className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 rounded-3xl p-4 sm:p-6 border border-pink-300 shadow-xs space-y-4 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pink-200/80 pb-3">
        <h3 className="font-bold text-[15px] text-slate-800 flex items-center gap-2">
          <FileText className="w-4 h-4 text-pink-500 shrink-0" />
          <span className="bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent font-extrabold">
            Билинг платежей и транзакции
          </span>
        </h3>
        <button
          type="button"
          onClick={onRefresh}
          className="text-[14px] text-pink-600 hover:text-pink-800 font-bold flex items-center gap-1.5 cursor-pointer"
          title="Обновить историю транзакций из базы данных PostgreSQL"
        >
          <RefreshCw className="w-4 h-4 shrink-0" />
          <span>Обновить</span>
        </button>
      </div>

      {/* Filter by billing type: select on small mobile, wrapped buttons on sm+ (zero horizontal scroll) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <label className="text-[14px] font-bold text-slate-700 flex items-center gap-1.5">
            <Filter className="w-4 h-4 text-pink-600 shrink-0" />
            <span>Тип операции:</span>
          </label>
          <span className="text-[14px] text-slate-600 font-semibold">
            Показано: {filteredTransactions.length} из {transactions.length}
          </span>
        </div>

        {/* Mobile select dropdown */}
        <div className="block sm:hidden">
          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value as BillingFilterType)}
            className="w-full rounded-xl border border-pink-300 bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 px-3 py-2.5 text-[14px] font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400 cursor-pointer"
          >
            {FILTER_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label} ({countsByType[opt.id]})
              </option>
            ))}
          </select>
        </div>

        {/* Wrapped buttons on tablet/desktop (zero horizontal scroll) */}
        <div className="hidden sm:flex flex-wrap gap-2">
          {FILTER_OPTIONS.map((opt) => {
            const isSelected = selectedType === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedType(opt.id)}
                className={`px-3 py-1.5 rounded-xl text-[14px] font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                    : 'bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300 text-slate-800 hover:opacity-95'
                }`}
              >
                <span>{opt.label}</span>
                <span className={`text-[14px] font-mono ${isSelected ? 'text-white/95' : 'text-pink-700'}`}>
                  {countsByType[opt.id]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Billing items feed */}
      <div className="space-y-2.5 max-h-[340px] overflow-y-auto pt-1 font-medium pr-0.5">
        {filteredTransactions.length === 0 ? (
          <div className="p-4 bg-white/80 rounded-2xl border border-pink-200/80 text-center text-slate-700 text-[14px]">
            {transactions.length === 0
              ? 'История операций пуста'
              : 'По выбранному фильтру транзакций не найдено'}
          </div>
        ) : (
          filteredTransactions.map((bill) => {
            const rawDate = bill.created_at || bill.createdAt || bill.date;
            const formattedDateTime = formatBillingDateTime(rawDate, timezone);
            const numericAmount = Number(bill.amount);
            const isDeduction = bill.type === 'cost' || (!Number.isNaN(numericAmount) && numericAmount < 0);
            const displayAmount = !Number.isNaN(numericAmount)
              ? `${numericAmount > 0 && !isDeduction ? '+' : ''}${numericAmount.toLocaleString('ru-RU')} ИИрок`
              : String(bill.amount);
            const typeBadge = getTypeBadgeLabel(bill.type);

            return (
              <div
                key={bill.id}
                className="p-3 bg-white/85 rounded-2xl border border-pink-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[14px] shadow-2xs"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="text-[14px] text-slate-900 leading-snug font-bold break-words">
                    {bill.description || bill.desc || 'Транзакция'}
                  </div>
                  {bill.comment && (
                    <div className="text-[14px] text-slate-600 break-words">
                      {bill.comment}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-slate-600">
                    <span className="font-mono text-slate-700 font-semibold">{formattedDateTime}</span>
                    <span>•</span>
                    <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-100/90 via-pink-100/90 to-orange-100/90 border border-pink-200 text-slate-800 font-bold text-[14px]">
                      {typeBadge}
                    </span>
                    <span>•</span>
                    <span className="text-slate-800 font-bold">{bill.status || 'Завершено'}</span>
                  </div>
                </div>

                <div className="sm:text-right shrink-0">
                  <span
                    className={`font-mono text-[14px] font-extrabold block ${
                      isDeduction
                        ? 'text-rose-600'
                        : 'bg-gradient-to-r from-sky-600 via-pink-600 to-orange-500 bg-clip-text text-transparent'
                    }`}
                  >
                    {displayAmount}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
