import React, { useCallback, useEffect, useState } from 'react';
import { Bot, History, Mail, Send, Settings, Upload } from 'lucide-react';
import { UserAccount } from '../../../types';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import { MailingRecipientItem } from './MailingRecipientsSelector';
import { MailingSmtpSettingsCard, SafeSmtpConfig } from './MailingSmtpSettingsCard';
import { ActiveMailingCampaign, MailingProgressModal } from './MailingProgressModal';
import { MailingCampaignRecord, MailingHistorySection } from './MailingHistorySection';
import { TelegramMailingInitialDraft, TelegramRichMailingConstructor } from './telegram/TelegramRichMailingConstructor';
import { EmailHtmlMailingConstructor, EmailMailingInitialDraft } from './email/EmailHtmlMailingConstructor';
import { ColdTelegramMailingTab } from './cold/ColdTelegramMailingTab';
import { ColdEmailMailingTab } from './cold/ColdEmailMailingTab';

interface AdminMailingPageProps {
  currentUser: UserAccount;
}

type MailingSectionTab = 'telegram' | 'email' | 'cold_tg' | 'cold_email' | 'smtp' | 'history';

const DEFAULT_SMTP_VIEW: SafeSmtpConfig = {
  host: '',
  port: 465,
  secure: true,
  user: '',
  fromName: 'ИИSMM',
  fromEmail: '',
  defaultTelegramBatchSize: 5,
  defaultTelegramDelayMs: 1000,
  defaultEmailBatchSize: 3,
  defaultEmailDelayMs: 2000,
  hasPassword: false,
  passwordHint: ''
};

export const AdminMailingPage: React.FC<AdminMailingPageProps> = ({ currentUser }) => {
  const [activeTab, setActiveTab] = useState<MailingSectionTab>('telegram');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [smtpConfig, setSmtpConfig] = useState<SafeSmtpConfig>(DEFAULT_SMTP_VIEW);
  const [tgRecipients, setTgRecipients] = useState<MailingRecipientItem[]>([]);
  const [emailRecipients, setEmailRecipients] = useState<MailingRecipientItem[]>([]);
  const [isLoadingRecipients, setIsLoadingRecipients] = useState(false);

  const [campaigns, setCampaigns] = useState<MailingCampaignRecord[]>([]);
  const [isLoadingCampaigns, setIsLoadingCampaigns] = useState(false);

  const [tgDraftSeed, setTgDraftSeed] = useState<TelegramMailingInitialDraft | null>(null);
  const [emailDraftSeed, setEmailDraftSeed] = useState<EmailMailingInitialDraft | null>(null);

  const [progressModalState, setProgressModalState] = useState<{
    open: boolean;
    campaign: ActiveMailingCampaign | null;
    batchSize: number;
    delayMs: number;
    estimateSummary?: string;
  }>({ open: false, campaign: null, batchSize: 5, delayMs: 1000 });

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const authHeaders = {
    'x-user-id': String(currentUser?.id || '')
  };

  const loadSmtpConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/mailing/smtp', { headers: authHeaders });
      const data = await res.json();
      if (data.success && data.config) {
        setSmtpConfig(data.config);
      }
    } catch (err) {
      console.error('Failed to load SMTP config:', err);
    }
  }, [currentUser?.id]);

  const loadRecipients = useCallback(
    async (channel: 'telegram_rich' | 'email_html') => {
      setIsLoadingRecipients(true);
      try {
        const res = await fetch(`/api/admin/mailing/recipients?channel=${channel}`, {
          headers: authHeaders
        });
        const data = await res.json();
        if (data.success && Array.isArray(data.recipients)) {
          if (channel === 'telegram_rich') setTgRecipients(data.recipients);
          else setEmailRecipients(data.recipients);
        }
      } catch (err) {
        console.error('Failed to load recipients:', err);
      } finally {
        setIsLoadingRecipients(false);
      }
    },
    [currentUser?.id]
  );

  const loadCampaigns = useCallback(async () => {
    setIsLoadingCampaigns(true);
    try {
      const res = await fetch('/api/admin/mailing/campaigns', { headers: authHeaders });
      const data = await res.json();
      if (data.success && Array.isArray(data.campaigns)) {
        setCampaigns(data.campaigns);
      }
    } catch (err) {
      console.error('Failed to load campaigns:', err);
    } finally {
      setIsLoadingCampaigns(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    loadSmtpConfig();
    loadRecipients('telegram_rich');
    loadRecipients('email_html');
    loadCampaigns();
  }, [loadSmtpConfig, loadRecipients, loadCampaigns]);

  const handleLaunchCampaign = async (payload: {
    channel: 'telegram_rich' | 'email_html';
    sourceType?: 'internal' | 'cold_tg' | 'cold_email';
    externalBotId?: string;
    coldListId?: string;
    title: string;
    subject?: string;
    content: string;
    inlineButtons?: any[];
    attachments?: any;
    linkPreviewEnabled?: boolean;
    recipientUserIds: string[];
    batchSize: number;
    delayMs: number;
    retryFromCampaignId?: string;
  }) => {
    try {
      const res = await fetch('/api/admin/mailing/campaigns', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.campaign) {
        throw new Error(data.error || 'Не удалось создать рассылку');
      }
      const c = data.campaign;
      const estimate = data.loadEstimate;
      setProgressModalState({
        open: true,
        campaign: {
          id: c.id,
          channel: c.channel,
          title: c.title || c.subject || 'Рассылка',
          status: c.status,
          batchSize: c.batchSize,
          delayMs: c.delayMs,
          totalRecipients: c.totalRecipients,
          sentCount: c.sentCount,
          failedCount: c.failedCount,
          blockedCount: c.blockedCount,
          deletedCount: c.deletedCount
        },
        batchSize: c.batchSize,
        delayMs: c.delayMs,
        estimateSummary: estimate
          ? `${estimate.summary} · Рекомендация ИИ-монитора: пакет ${estimate.recommendedBatchSize}, пауза ${estimate.recommendedDelayMs} мс.`
          : undefined
      });
      loadCampaigns();
    } catch (err: any) {
      notify('error', err?.message || 'Ошибка запуска рассылки');
    }
  };

  const handleRetryFailed = async (sourceCampaignId: string) => {
    const source = campaigns.find((c) => c.id === sourceCampaignId);
    if (!source) return;
    await handleLaunchCampaign({
      channel: source.channel,
      sourceType: source.sourceType || 'internal',
      externalBotId: source.externalBotId || undefined,
      coldListId: source.coldListId || undefined,
      title: `${source.title || source.subject || 'Рассылка'} (повтор ошибок)`,
      subject: source.subject,
      content: source.content,
      recipientUserIds: [],
      batchSize: source.batchSize,
      delayMs: source.delayMs,
      retryFromCampaignId: source.id
    });
  };

  const handleRepeatInConstructor = (camp: MailingCampaignRecord) => {
    if (camp.channel === 'telegram_rich') {
      let parsedAttachments: any = {};
      let parsedButtons: any[] = [];
      try {
        parsedAttachments = JSON.parse(camp.attachmentsJson || '{}');
      } catch {
        parsedAttachments = {};
      }
      try {
        parsedButtons = JSON.parse(camp.inlineButtonsJson || '[]');
      } catch {
        parsedButtons = [];
      }
      setTgDraftSeed({
        title: camp.title,
        content: camp.content,
        inlineButtons: parsedButtons,
        attachmentType: parsedAttachments.attachmentType || 'none',
        attachmentUrl: parsedAttachments.attachmentUrl || '',
        attachmentUrls: parsedAttachments.attachmentUrls || [],
        linkPreviewEnabled: camp.linkPreviewEnabled !== false
      });
      setActiveTab(camp.sourceType === 'cold_tg' ? 'cold_tg' : 'telegram');
      notify('success', 'Шаблон рассылки перенесён в конструктор Telegram Rich');
    } else {
      setEmailDraftSeed({
        subject: camp.subject || camp.title,
        content: camp.content
      });
      setActiveTab(camp.sourceType === 'cold_email' ? 'cold_email' : 'email');
      notify('success', 'Письмо перенесено в конструктор Email HTML');
    }
  };

  const tabOptions: { value: MailingSectionTab; label: string; icon: React.ReactNode }[] = [
    {
      value: 'telegram',
      label: `Рассылка Telegram (${tgRecipients.length})`,
      icon: <Send size={16} />
    },
    {
      value: 'email',
      label: `Email-рассылка (${emailRecipients.length})`,
      icon: <Mail size={16} />
    },
    {
      value: 'cold_tg',
      label: 'Холодная TG (сторонний бот)',
      icon: <Bot size={16} />
    },
    {
      value: 'cold_email',
      label: 'Холодная Email (списки)',
      icon: <Upload size={16} />
    },
    {
      value: 'smtp',
      label: 'Настройки SMTP и лимитов',
      icon: <Settings size={16} />
    },
    {
      value: 'history',
      label: `История и отчёты (${campaigns.length})`,
      icon: <History size={16} />
    }
  ];

  return (
    <div className="space-y-5 min-w-0 text-left">
      {/* Header + Sub-tabs */}
      <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
        <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 md:p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-[20px] md:text-[22px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 to-pink-600 bg-clip-text text-transparent">
              Массовые рассылки (Telegram Rich и Email)
            </h2>
            <p className="text-[14px] text-slate-800 leading-snug">
              Каскадная отправка с мониторингом нагрузки в реальном времени и общими настройками SMTP в PostgreSQL
            </p>
          </div>

          {/* Mobile dropdown (no horizontal tab scrolling) */}
          <div className="md:hidden">
            <GradientSelect
              label="Подраздел рассылки"
              value={activeTab}
              onChange={(val) => setActiveTab(val as MailingSectionTab)}
              options={tabOptions.map((t) => ({ value: t.value, label: t.label }))}
            />
          </div>

          {/* Desktop flex-wrap buttons */}
          <div className="hidden md:flex flex-wrap gap-2">
            {tabOptions.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setActiveTab(tab.value)}
                className={`px-4 py-2.5 rounded-xl font-bold text-[14px] flex items-center gap-2 transition-all cursor-pointer ${
                  activeTab === tab.value
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-400 via-pink-500 to-sky-500 text-white shadow-sm'
                    : 'bg-white/80 border border-pink-300 text-slate-800 hover:bg-pink-100/70'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {notice && (
        <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-xs">
          <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 px-4 py-3 flex items-center justify-between gap-3">
            <span
              className={`text-[14px] font-bold break-words ${
                notice.type === 'error' ? 'text-rose-700' : 'text-slate-900'
              }`}
            >
              {notice.text}
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="px-3 py-1 rounded-xl bg-white/85 border border-pink-300 text-[14px] font-bold text-slate-800 cursor-pointer shrink-0"
            >
              Скрыть
            </button>
          </div>
        </div>
      )}

      {activeTab === 'telegram' && (
        <TelegramRichMailingConstructor
          currentUser={currentUser}
          recipients={tgRecipients}
          isLoadingRecipients={isLoadingRecipients}
          onRefreshRecipients={() => loadRecipients('telegram_rich')}
          defaultBatchSize={smtpConfig.defaultTelegramBatchSize || 5}
          defaultDelayMs={smtpConfig.defaultTelegramDelayMs || 1000}
          initialDraft={tgDraftSeed}
          onLaunchCampaign={handleLaunchCampaign}
          onNotify={notify}
        />
      )}

      {activeTab === 'email' && (
        <EmailHtmlMailingConstructor
          currentUser={currentUser}
          recipients={emailRecipients}
          isLoadingRecipients={isLoadingRecipients}
          onRefreshRecipients={() => loadRecipients('email_html')}
          defaultBatchSize={smtpConfig.defaultEmailBatchSize || 3}
          defaultDelayMs={smtpConfig.defaultEmailDelayMs || 2000}
          defaultTestEmail={smtpConfig.fromEmail || smtpConfig.user || currentUser?.email}
          initialDraft={emailDraftSeed}
          onLaunchCampaign={handleLaunchCampaign}
          onNotify={notify}
        />
      )}

      {activeTab === 'cold_tg' && (
        <ColdTelegramMailingTab
          currentUser={currentUser}
          defaultBatchSize={smtpConfig.defaultTelegramBatchSize || 5}
          defaultDelayMs={smtpConfig.defaultTelegramDelayMs || 1200}
          initialDraft={tgDraftSeed}
          onLaunchCampaign={handleLaunchCampaign}
          onNotify={notify}
        />
      )}

      {activeTab === 'cold_email' && (
        <ColdEmailMailingTab
          currentUser={currentUser}
          initialDraft={emailDraftSeed}
          onLaunchCampaign={handleLaunchCampaign}
          onNotify={notify}
        />
      )}

      {activeTab === 'smtp' && (
        <MailingSmtpSettingsCard
          config={smtpConfig}
          userId={currentUser?.id}
          onConfigSaved={(saved) => setSmtpConfig(saved)}
          onNotify={notify}
        />
      )}

      {activeTab === 'history' && (
        <MailingHistorySection
          campaigns={campaigns}
          isLoading={isLoadingCampaigns}
          userId={currentUser?.id}
          onRefresh={loadCampaigns}
          onRepeatInConstructor={handleRepeatInConstructor}
          onResumeCampaign={(camp) =>
            setProgressModalState({
              open: true,
              campaign: camp,
              batchSize: camp.batchSize,
              delayMs: camp.delayMs
            })
          }
          onRetryFailedCampaign={handleRetryFailed}
          onNotify={notify}
        />
      )}

      <MailingProgressModal
        isOpen={progressModalState.open}
        campaign={progressModalState.campaign}
        userId={currentUser?.id}
        initialBatchSize={progressModalState.batchSize}
        initialDelayMs={progressModalState.delayMs}
        initialEstimateSummary={progressModalState.estimateSummary}
        onClose={() => {
          setProgressModalState((prev) => ({ ...prev, open: false }));
          loadCampaigns();
          loadRecipients('telegram_rich');
        }}
        onCampaignUpdated={loadCampaigns}
      />
    </div>
  );
};
