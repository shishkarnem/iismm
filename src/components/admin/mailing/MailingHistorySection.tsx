import React, { useEffect, useState } from 'react';
import {
  Copy,
  Eye,
  FileEdit,
  History,
  Loader2,
  Mail,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  UserPlus,
  X
} from 'lucide-react';
import { ActiveMailingCampaign } from './MailingProgressModal';
import { CampaignMessagePreviewModal } from './history/CampaignMessagePreviewModal';

export interface MailingCampaignRecord {
  id: string;
  channel: 'telegram_rich' | 'email_html';
  sourceType?: 'internal' | 'cold_tg' | 'cold_email';
  externalBotId?: string;
  coldListId?: string;
  title: string;
  subject: string;
  content: string;
  attachmentsJson?: string;
  inlineButtonsJson?: string;
  linkPreviewEnabled?: boolean;
  status: string;
  batchSize: number;
  delayMs: number;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  blockedCount: number;
  deletedCount: number;
  pendingCount?: number;
  createdAt: string;
  completedAt?: string | null;
}

interface RecipientDetailRow {
  id: string;
  userId: string;
  telegramId: number;
  email: string;
  displayName: string;
  status: string;
  errorMessage?: string;
  errorText?: string;
  attempts?: number;
  sentAt?: string | null;
}

interface MailingHistorySectionProps {
  campaigns: MailingCampaignRecord[];
  isLoading: boolean;
  userId?: string;
  activeRunningCampaignId?: string | null;
  onRefresh: () => void;
  onRepeatInConstructor: (campaign: MailingCampaignRecord) => void;
  onResumeCampaign: (campaign: ActiveMailingCampaign) => void;
  onOpenActiveCampaign?: (campaign: ActiveMailingCampaign) => void;
  onRetryFailedCampaign: (sourceCampaignId: string) => void;
  onAppendMissingCampaign: (campaign: MailingCampaignRecord) => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function formatStatusLabel(status: string): string {
  switch (status) {
    case 'completed':
      return 'Завершена';
    case 'completed_with_errors':
      return 'С ошибками';
    case 'running':
      return 'В процессе';
    case 'stopped':
      return 'Остановлена';
    case 'paused':
      return 'Пауза';
    case 'failed':
      return 'Ошибка';
    case 'sent':
      return 'Отправлено';
    case 'blocked':
      return 'Заблокировал бота';
    case 'deleted':
      return 'Аккаунт удалён';
    default:
      return 'В очереди';
  }
}

export const MailingHistorySection: React.FC<MailingHistorySectionProps> = ({
  campaigns,
  isLoading,
  userId,
  activeRunningCampaignId = null,
  onRefresh,
  onRepeatInConstructor,
  onResumeCampaign,
  onOpenActiveCampaign,
  onRetryFailedCampaign,
  onAppendMissingCampaign,
  onNotify
}) => {
  const [detailCampaign, setDetailCampaign] = useState<MailingCampaignRecord | null>(null);
  const [detailRecipients, setDetailRecipients] = useState<RecipientDetailRow[]>([]);
  const [detailStatusFilter, setDetailStatusFilter] = useState<'all' | 'failed' | 'sent' | 'pending' | 'blocked'>('all');
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [previewCampaign, setPreviewCampaign] = useState<MailingCampaignRecord | null>(null);
  const [missingCounts, setMissingCounts] = useState<Record<string, number>>({});
  const [appendingId, setAppendingId] = useState<string>('');

  // Auto-check missing eligible contacts for the most recent 8 campaigns so "Добавить оставшихся (+N)" appears right away
  useEffect(() => {
    if (!campaigns.length || !userId) return;
    let cancelled = false;
    const recent = campaigns.slice(0, 8);
    void (async () => {
      const next: Record<string, number> = {};
      await Promise.all(
        recent.map(async (camp) => {
          try {
            const res = await fetch(
              `/api/admin/mailing/campaigns/${encodeURIComponent(camp.id)}/missing-recipients`,
              { headers: { 'x-user-id': String(userId || '') } }
            );
            if (!res.ok) return;
            const data = await res.json();
            if (data.success && typeof data.missingCount === 'number') {
              next[camp.id] = data.missingCount;
            }
          } catch {}
        })
      );
      if (!cancelled && Object.keys(next).length > 0) {
        setMissingCounts((prev) => ({ ...prev, ...next }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [campaigns, userId]);

  const handleAppendMissing = async (camp: MailingCampaignRecord) => {
    if (appendingId) return;
    setAppendingId(camp.id);
    try {
      await onAppendMissingCampaign(camp);
      setMissingCounts((prev) => ({ ...prev, [camp.id]: 0 }));
      if (detailCampaign?.id === camp.id) {
        setDetailCampaign(null);
      }
    } finally {
      setAppendingId('');
    }
  };

  const openDetails = async (camp: MailingCampaignRecord) => {
    setDetailCampaign(camp);
    setDetailRecipients([]);
    setDetailStatusFilter('all');
    setIsLoadingDetails(true);
    try {
      const [detRes, missRes] = await Promise.all([
        fetch(`/api/admin/mailing/campaigns/${encodeURIComponent(camp.id)}`, {
          headers: { 'x-user-id': String(userId || '') }
        }),
        fetch(`/api/admin/mailing/campaigns/${encodeURIComponent(camp.id)}/missing-recipients`, {
          headers: { 'x-user-id': String(userId || '') }
        }).catch(() => null)
      ]);
      const data = await detRes.json();
      if (!detRes.ok || !data.success) {
        throw new Error(data.error || 'Не удалось загрузить детали рассылки');
      }
      if (data.campaign) {
        setDetailCampaign(data.campaign);
      }
      setDetailRecipients(Array.isArray(data.recipients) ? data.recipients : []);
      if (missRes && missRes.ok) {
        const missData = await missRes.json().catch(() => null);
        if (missData?.success && typeof missData.missingCount === 'number') {
          setMissingCounts((prev) => ({ ...prev, [camp.id]: missData.missingCount }));
        }
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Ошибка загрузки отчёта');
    } finally {
      setIsLoadingDetails(false);
    }
  };

  const detailFailedCount = detailRecipients.filter((r) => r.status === 'failed').length;
  const detailSentCount = detailRecipients.filter((r) => r.status === 'sent').length;
  const detailPendingCount = detailRecipients.filter((r) => r.status === 'pending').length;
  const detailBlockedCount = detailRecipients.filter((r) => r.status === 'blocked' || r.status === 'deleted').length;
  const filteredDetailRecipients =
    detailStatusFilter === 'all'
      ? detailRecipients
      : detailStatusFilter === 'blocked'
      ? detailRecipients.filter((r) => r.status === 'blocked' || r.status === 'deleted')
      : detailRecipients.filter((r) => r.status === detailStatusFilter);
  const retryableErrorsCount = isLoadingDetails
    ? detailCampaign?.failedCount || 0
    : detailFailedCount;

  return (
    <div className="space-y-4 min-w-0">
      <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
        <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 md:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white">
                <History size={18} />
              </span>
              <div>
                <h3 className="text-[18px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 to-orange-500 bg-clip-text text-transparent">
                  История рассылок и отчёты доставки
                </h3>
                <p className="text-[14px] text-slate-700">
                  Все кампании сохраняются в PostgreSQL — можно доотправить ошибки или повторить шаблон
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-bold text-[14px] flex items-center gap-2 self-start sm:self-auto cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={16} className={isLoading ? 'animate-spin' : ''} />
              <span>Обновить</span>
            </button>
          </div>

          {isLoading && campaigns.length === 0 ? (
            <div className="py-10 flex items-center justify-center gap-2 text-[14px] font-bold text-slate-700">
              <Loader2 size={18} className="animate-spin text-pink-600" />
              <span>Загрузка истории рассылок...</span>
            </div>
          ) : campaigns.length === 0 ? (
            <div className="py-10 text-center rounded-2xl bg-white/75 border border-pink-200 text-[14px] font-medium text-slate-700">
              Пока нет запущенных рассылок
            </div>
          ) : (
            <div className="space-y-3">
              {campaigns.map((camp) => {
                const processed =
                  camp.sentCount + camp.failedCount + camp.blockedCount + camp.deletedCount;
                const remainingPending =
                  typeof camp.pendingCount === 'number'
                    ? camp.pendingCount
                    : Math.max(0, camp.totalRecipients - processed);
                const hasPending = remainingPending > 0;
                const isThisRunning =
                  camp.status === 'running' || activeRunningCampaignId === camp.id;
                const isAnotherRunning = Boolean(
                  activeRunningCampaignId && activeRunningCampaignId !== camp.id
                );
                const campSummary: ActiveMailingCampaign = {
                  id: camp.id,
                  channel: camp.channel,
                  title: camp.title || camp.subject || 'Рассылка',
                  status: camp.status,
                  batchSize: camp.batchSize,
                  delayMs: camp.delayMs,
                  totalRecipients: camp.totalRecipients,
                  sentCount: camp.sentCount,
                  failedCount: camp.failedCount,
                  blockedCount: camp.blockedCount,
                  deletedCount: camp.deletedCount
                };
                return (
                  <div
                    key={camp.id}
                    className="rounded-2xl bg-white/85 border border-pink-200/90 p-4 space-y-3 shadow-2xs"
                  >
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-2.5">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold">
                            {camp.channel === 'telegram_rich' ? <Send size={14} /> : <Mail size={14} />}
                            <span>{camp.channel === 'telegram_rich' ? 'Telegram Rich' : 'Email HTML'}</span>
                          </span>
                          <span className="px-2.5 py-1 rounded-xl bg-sky-50 border border-sky-300 text-[14px] font-bold text-sky-900">
                            {camp.sourceType === 'cold_tg'
                              ? 'Холодная TG'
                              : camp.sourceType === 'cold_email'
                              ? 'Холодная Email'
                              : 'Наша база'}
                          </span>
                          <span className="px-2.5 py-1 rounded-xl bg-pink-50 border border-pink-300 text-[14px] font-bold text-slate-800">
                            {formatStatusLabel(camp.status)}
                          </span>
                          <span className="text-[14px] text-slate-600">
                            {new Date(camp.createdAt).toLocaleString('ru-RU')}
                          </span>
                        </div>
                        <div className="text-[16px] font-extrabold text-slate-900 break-words">
                          {camp.title || camp.subject || 'Без названия'}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openDetails(camp)}
                          className="px-3.5 py-2 rounded-xl bg-white border border-pink-300 text-[14px] font-bold text-slate-800 hover:bg-pink-50 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye size={15} className="text-pink-600" />
                          <span>Детали</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPreviewCampaign(camp)}
                          className="px-3.5 py-2 rounded-xl bg-white border border-orange-300 text-[14px] font-bold text-slate-800 hover:bg-orange-50 flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileEdit size={15} className="text-orange-600" />
                          <span>Сообщение</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onRepeatInConstructor(camp)}
                          className="px-3.5 py-2 rounded-xl bg-white border border-sky-300 text-[14px] font-bold text-slate-800 hover:bg-sky-50 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Copy size={15} className="text-sky-600" />
                          <span>Повторить</span>
                        </button>

                        {(missingCounts[camp.id] || 0) > 0 && (
                          <button
                            type="button"
                            disabled={appendingId === camp.id}
                            onClick={() => void handleAppendMissing(camp)}
                            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {appendingId === camp.id ? (
                              <Loader2 size={15} className="animate-spin" />
                            ) : (
                              <UserPlus size={15} />
                            )}
                            <span>Добавить оставшихся (+{missingCounts[camp.id]})</span>
                          </button>
                        )}

                        {isThisRunning && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenActiveCampaign
                                ? onOpenActiveCampaign(campSummary)
                                : onResumeCampaign(campSummary)
                            }
                            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Loader2 size={15} className="animate-spin" />
                            <span>Открыть прогресс</span>
                          </button>
                        )}

                        {!isThisRunning && hasPending && (
                          <button
                            type="button"
                            disabled={isAnotherRunning}
                            title={
                              isAnotherRunning
                                ? 'Дождитесь завершения или остановите текущую активную рассылку'
                                : undefined
                            }
                            onClick={() => onResumeCampaign(campSummary)}
                            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <Play size={15} />
                            <span>Продолжить ({remainingPending})</span>
                          </button>
                        )}

                        {!isThisRunning && camp.failedCount > 0 && (
                          <button
                            type="button"
                            disabled={isAnotherRunning}
                            title={
                              isAnotherRunning
                                ? 'Дождитесь завершения или остановите текущую активную рассылку'
                                : undefined
                            }
                            onClick={() => onRetryFailedCampaign(camp.id)}
                            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <RotateCcw size={15} />
                            <span>Повторить по ошибкам ({camp.failedCount})</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className={`grid grid-cols-2 ${hasPending ? 'sm:grid-cols-3 lg:grid-cols-5' : 'sm:grid-cols-4'} gap-2 text-[14px]`}>
                      <div className="px-3 py-2 rounded-xl bg-sky-50/85 border border-sky-200 font-bold text-sky-900">
                        Всего: {camp.totalRecipients}
                      </div>
                      <div className="px-3 py-2 rounded-xl bg-pink-50/85 border border-pink-200 font-bold text-pink-800">
                        Успешно: {camp.sentCount}
                      </div>
                      {hasPending && (
                        <div className="px-3 py-2 rounded-xl bg-orange-50/85 border border-orange-300 font-bold text-orange-900">
                          В очереди: {remainingPending}
                        </div>
                      )}
                      <div className="px-3 py-2 rounded-xl bg-rose-50/85 border border-rose-200 font-bold text-rose-700">
                        Ошибки: {camp.failedCount}
                      </div>
                      <div className="px-3 py-2 rounded-xl bg-orange-50/85 border border-orange-200 font-bold text-orange-800">
                        Блок/Удал.: {camp.blockedCount + camp.deletedCount}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Campaign Details Modal */}
      {detailCampaign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/50 via-pink-200/50 via-orange-200/50 via-pink-200/50 to-sky-200/50 backdrop-blur-md">
          <div className="w-full max-w-3xl max-h-[90vh] flex flex-col p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0">
            <div className="flex flex-col max-h-[calc(90vh-4px)] rounded-[22px] bg-gradient-to-br from-sky-100/95 via-pink-100/95 via-orange-100/95 via-pink-100/95 to-sky-100/95 backdrop-blur-xl p-4 sm:p-6 space-y-3.5 overflow-hidden min-w-0">
              <div className="flex items-start justify-between gap-3 min-w-0">
                <div className="min-w-0">
                  <h3 className="text-[18px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                    Отчёт: {detailCampaign.title || detailCampaign.subject}
                  </h3>
                  <p className="text-[14px] text-slate-700">
                    Создана: {new Date(detailCampaign.createdAt).toLocaleString('ru-RU')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailCampaign(null)}
                  className="p-2 rounded-xl bg-white/85 border border-pink-300 text-slate-800 cursor-pointer shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Filter buttons (flex-wrap, no horizontal scroll) */}
              {!isLoadingDetails && detailRecipients.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {[
                    { key: 'all' as const, label: `Все (${detailRecipients.length})` },
                    { key: 'sent' as const, label: `Отправлено (${detailSentCount})` },
                    ...(detailPendingCount > 0 ? [{ key: 'pending' as const, label: `В очереди (${detailPendingCount})` }] : []),
                    { key: 'failed' as const, label: `Ошибки (${detailFailedCount})` },
                    ...(detailBlockedCount > 0 ? [{ key: 'blocked' as const, label: `Блок/Удал. (${detailBlockedCount})` }] : [])
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setDetailStatusFilter(opt.key)}
                      className={`px-3.5 py-2 rounded-xl text-[14px] font-bold cursor-pointer transition-all ${
                        detailStatusFilter === opt.key
                          ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                          : 'bg-white/85 border border-pink-300 text-slate-800 hover:bg-pink-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex-1 overflow-y-auto rounded-2xl bg-white/85 border border-pink-200 p-3 space-y-2 min-w-0">
                {isLoadingDetails ? (
                  <div className="py-8 flex items-center justify-center gap-2 text-[14px] font-bold text-slate-700">
                    <Loader2 size={18} className="animate-spin text-pink-600" />
                    <span>Загрузка статусов получателей...</span>
                  </div>
                ) : filteredDetailRecipients.length === 0 ? (
                  <div className="py-8 text-center text-[14px] text-slate-600">
                    {detailRecipients.length === 0
                      ? 'Получателей не найдено'
                      : 'По выбранному фильтру записей нет'}
                  </div>
                ) : (
                  filteredDetailRecipients.map((r) => (
                    <div
                      key={r.id}
                      className="p-2.5 rounded-xl bg-gradient-to-r from-sky-50/70 via-pink-50/70 to-orange-50/70 border border-pink-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-[14px] min-w-0"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 break-words">{r.displayName || r.userId}</div>
                        <div className="text-slate-600 break-all">
                          {detailCampaign.channel === 'telegram_rich'
                            ? `TG ID: ${r.telegramId}`
                            : r.email || '—'}
                        </div>
                        {(r.errorMessage || r.errorText) && (
                          <div className="text-rose-700 font-medium break-words mt-0.5">
                            {r.errorMessage || r.errorText}
                          </div>
                        )}
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-xl font-bold shrink-0 self-start sm:self-center ${
                          r.status === 'sent'
                            ? 'bg-sky-100 text-sky-900 border border-sky-300'
                            : r.status === 'failed'
                            ? 'bg-rose-100 text-rose-800 border border-rose-300'
                            : 'bg-orange-100 text-orange-800 border border-orange-300'
                        }`}
                      >
                        {formatStatusLabel(r.status)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              {/* Footer with resume & retry-failed actions */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewCampaign(detailCampaign);
                    }}
                    className="px-4 py-2.5 rounded-2xl bg-white/85 border border-orange-300 text-slate-800 text-[14px] font-bold flex items-center gap-2 cursor-pointer"
                  >
                    <FileEdit size={16} className="text-orange-600" />
                    <span>Исходное сообщение</span>
                  </button>

                  {(missingCounts[detailCampaign.id] || 0) > 0 && (
                    <button
                      type="button"
                      disabled={appendingId === detailCampaign.id}
                      onClick={() => void handleAppendMissing(detailCampaign)}
                      className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-50"
                    >
                      {appendingId === detailCampaign.id ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <UserPlus size={16} />
                      )}
                      <span>Добавить оставшихся (+{missingCounts[detailCampaign.id]})</span>
                    </button>
                  )}

                  {!isLoadingDetails && detailPendingCount > 0 && detailCampaign.status !== 'running' && activeRunningCampaignId !== detailCampaign.id && (
                    <button
                      type="button"
                      disabled={Boolean(activeRunningCampaignId && activeRunningCampaignId !== detailCampaign.id)}
                      onClick={() => {
                        const targetSummary: ActiveMailingCampaign = {
                          id: detailCampaign.id,
                          channel: detailCampaign.channel,
                          title: detailCampaign.title || detailCampaign.subject || 'Рассылка',
                          status: detailCampaign.status,
                          batchSize: detailCampaign.batchSize,
                          delayMs: detailCampaign.delayMs,
                          totalRecipients: detailCampaign.totalRecipients,
                          sentCount: detailSentCount,
                          failedCount: detailFailedCount,
                          blockedCount: detailCampaign.blockedCount,
                          deletedCount: detailCampaign.deletedCount
                        };
                        setDetailCampaign(null);
                        onResumeCampaign(targetSummary);
                      }}
                      className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Play size={16} />
                      <span>Продолжить ({detailPendingCount})</span>
                    </button>
                  )}
                  {retryableErrorsCount > 0 && detailCampaign.status !== 'running' && activeRunningCampaignId !== detailCampaign.id ? (
                    <button
                      type="button"
                      disabled={Boolean(activeRunningCampaignId && activeRunningCampaignId !== detailCampaign.id)}
                      onClick={() => {
                        const targetId = detailCampaign.id;
                        setDetailCampaign(null);
                        onRetryFailedCampaign(targetId);
                      }}
                      className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <RotateCcw size={16} />
                      <span>Повторить по ошибкам ({retryableErrorsCount})</span>
                    </button>
                  ) : detailPendingCount === 0 && (missingCounts[detailCampaign.id] || 0) === 0 ? (
                    <span className="text-[14px] font-semibold text-slate-700">
                      {detailCampaign.status === 'running' || activeRunningCampaignId === detailCampaign.id
                        ? 'Рассылка выполняется — повтор ошибок доступен после остановки/завершения'
                        : 'Ошибок для повторной отправки нет'}
                    </span>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={() => setDetailCampaign(null)}
                  className="px-4 py-2.5 rounded-2xl bg-white/85 border border-pink-300 text-slate-800 text-[14px] font-bold cursor-pointer"
                >
                  Закрыть
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <CampaignMessagePreviewModal
        campaign={previewCampaign}
        onClose={() => setPreviewCampaign(null)}
        onRepeatWithDraft={(updatedCamp) => {
          onRepeatInConstructor(updatedCamp);
        }}
        onNotify={onNotify}
      />
    </div>
  );
};
