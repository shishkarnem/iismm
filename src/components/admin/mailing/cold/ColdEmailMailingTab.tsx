import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  FolderPlus,
  Loader2,
  Mail,
  Save,
  ShieldAlert,
  Trash2,
  Upload
} from 'lucide-react';
import { UserAccount } from '../../../../types';
import { GradientSelect } from '../../../ui-kit/GradientDropdown';
import { CollapsibleSection } from '../../../ui-kit/CollapsibleSection';
import { MailingRecipientItem } from '../MailingRecipientsSelector';
import {
  EmailHtmlMailingConstructor,
  EmailMailingInitialDraft
} from '../email/EmailHtmlMailingConstructor';
import { ColdImportModal } from './ColdImportModal';

interface ColdEmailListRecord {
  id: string;
  name: string;
  totalCount: number;
  activeCount: number;
  unsubscribedCount: number;
  bouncedCount: number;
  createdAt: string;
}

interface ColdEmailContactRecord {
  id: string;
  listId: string;
  email: string;
  displayName: string;
  status: 'active' | 'sent' | 'unsubscribed' | 'bounced' | 'invalid';
  lastError: string;
  lastSentAt: string;
}

interface ColdSmtpConfigView {
  useSeparateColdSmtp: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  fromName: string;
  fromEmail: string;
  defaultEmailBatchSize: number;
  defaultEmailDelayMs: number;
  maxPerHour: number;
  jitterMaxMs: number;
  hasPassword: boolean;
  passwordHint: string;
}

interface ColdEmailMailingTabProps {
  currentUser: UserAccount;
  initialDraft?: EmailMailingInitialDraft | null;
  onLaunchCampaign: (payload: any) => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const ColdEmailMailingTab: React.FC<ColdEmailMailingTabProps> = ({
  currentUser,
  initialDraft,
  onLaunchCampaign,
  onNotify
}) => {
  const [lists, setLists] = useState<ColdEmailListRecord[]>([]);
  const [selectedListId, setSelectedListId] = useState('');
  const [newListName, setNewListName] = useState('');
  const [isCreatingList, setIsCreatingList] = useState(false);

  const [contacts, setContacts] = useState<ColdEmailContactRecord[]>([]);
  const [isLoadingContacts, setIsLoadingContacts] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);

  // Cold SMTP & Anti-spam settings
  const [coldCfg, setColdCfg] = useState<ColdSmtpConfigView | null>(null);
  const [useSeparateSmtp, setUseSeparateSmtp] = useState(false);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('465');
  const [secure, setSecure] = useState(true);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [fromName, setFromName] = useState('ИИSMM');
  const [fromEmail, setFromEmail] = useState('');
  const [coldBatchSize, setColdBatchSize] = useState('2');
  const [coldDelayMs, setColdDelayMs] = useState('3000');
  const [jitterMaxMs, setJitterMaxMs] = useState('1200');
  const [maxPerHour, setMaxPerHour] = useState('60');
  const [isSavingSmtp, setIsSavingSmtp] = useState(false);

  const authHeaders = { 'x-user-id': String(currentUser?.id || '') };

  const loadLists = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/mailing/cold/email-lists', { headers: authHeaders });
      const data = await res.json();
      if (data.success && Array.isArray(data.lists)) {
        setLists(data.lists);
        if (data.lists.length > 0 && !selectedListId) {
          setSelectedListId(data.lists[0].id);
        }
      }
    } catch (err) {
      console.error('Failed to load cold email lists:', err);
    }
  }, [currentUser?.id, selectedListId]);

  const loadContacts = useCallback(async () => {
    if (!selectedListId) {
      setContacts([]);
      return;
    }
    setIsLoadingContacts(true);
    try {
      const res = await fetch(
        `/api/admin/mailing/cold/email-contacts?listId=${encodeURIComponent(selectedListId)}`,
        { headers: authHeaders }
      );
      const data = await res.json();
      if (data.success && Array.isArray(data.contacts)) {
        setContacts(data.contacts);
      }
    } catch (err) {
      console.error('Failed to load cold email contacts:', err);
    } finally {
      setIsLoadingContacts(false);
    }
  }, [selectedListId, currentUser?.id]);

  const loadColdSmtp = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/mailing/cold/smtp', { headers: authHeaders });
      const data = await res.json();
      if (data.success && data.config) {
        const c: ColdSmtpConfigView = data.config;
        setColdCfg(c);
        setUseSeparateSmtp(Boolean(c.useSeparateColdSmtp));
        setHost(c.host || '');
        setPort(String(c.port || 465));
        setSecure(Boolean(c.secure));
        setSmtpUser(c.user || '');
        setFromName(c.fromName || 'ИИSMM');
        setFromEmail(c.fromEmail || c.user || '');
        setColdBatchSize(String(c.defaultEmailBatchSize || 2));
        setColdDelayMs(String(c.defaultEmailDelayMs || 3000));
        setJitterMaxMs(String(c.jitterMaxMs ?? 1200));
        setMaxPerHour(String(c.maxPerHour || 60));
      }
    } catch (err) {
      console.error('Failed to load cold SMTP settings:', err);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    void loadLists();
    void loadColdSmtp();
  }, [loadLists, loadColdSmtp]);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  const selectedList = useMemo(() => lists.find((l) => l.id === selectedListId) || null, [lists, selectedListId]);

  const handleCreateList = async () => {
    if (!newListName.trim()) {
      onNotify('error', 'Введите название нового списка Email');
      return;
    }
    setIsCreatingList(true);
    try {
      const res = await fetch('/api/admin/mailing/cold/email-lists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ name: newListName.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.list) throw new Error(data.error || 'Ошибка создания списка');
      setNewListName('');
      onNotify('success', data.message || 'Список создан');
      await loadLists();
      setSelectedListId(data.list.id);
    } catch (err: any) {
      onNotify('error', err?.message || 'Не удалось создать список');
    } finally {
      setIsCreatingList(false);
    }
  };

  const handleDeleteList = async () => {
    if (!selectedList) return;
    try {
      const res = await fetch(`/api/admin/mailing/cold/email-lists/${encodeURIComponent(selectedList.id)}`, {
        method: 'DELETE',
        headers: authHeaders
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Ошибка удаления');
      onNotify('success', 'Список и контакты удалены');
      setSelectedListId('');
      await loadLists();
    } catch (err: any) {
      onNotify('error', err?.message || 'Ошибка удаления списка');
    }
  };

  const handleImportEmails = async ({ rawText }: { rawText: string }) => {
    if (!selectedListId) throw new Error('Сначала выберите или создайте список Email');
    const res = await fetch('/api/admin/mailing/cold/email-contacts/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({ listId: selectedListId, rawText })
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Ошибка импорта Email');
    onNotify('success', data.message || `Загружено ${data.addedCount} адресов`);
    await Promise.all([loadLists(), loadContacts()]);
  };

  const handleSaveColdSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSmtp(true);
    try {
      const res = await fetch('/api/admin/mailing/cold/smtp', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          useSeparateColdSmtp: useSeparateSmtp,
          host: host.trim(),
          port: Number(port) || 465,
          secure,
          user: smtpUser.trim(),
          pass: smtpPass.trim() ? smtpPass.trim() : undefined,
          fromName: fromName.trim(),
          fromEmail: fromEmail.trim(),
          defaultEmailBatchSize: Number(coldBatchSize) || 2,
          defaultEmailDelayMs: Number(coldDelayMs) || 3000,
          jitterMaxMs: Number(jitterMaxMs) || 1200,
          maxPerHour: Number(maxPerHour) || 60
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Ошибка сохранения настроек');
      setSmtpPass('');
      setColdCfg(data.config);
      onNotify('success', data.message || 'Антиспам-настройки холодной почты сохранены');
    } catch (err: any) {
      onNotify('error', err?.message || 'Не удалось сохранить настройки');
    } finally {
      setIsSavingSmtp(false);
    }
  };

  const eligibleRecipients: MailingRecipientItem[] = useMemo(() => {
    return contacts
      .filter((c) => c.status === 'active' || c.status === 'sent')
      .map((c) => ({
        userId: c.id,
        telegramId: 0,
        email: c.email,
        firstName: c.displayName,
        lastName: '',
        username: '',
        photoUrl: '',
        status: c.status === 'sent' ? 'Отправлялось' : 'Активный',
        tariff: selectedList?.name || 'Холодный список',
        displayName: c.displayName || c.email.split('@')[0]
      }));
  }, [contacts, selectedList?.name]);

  const unsubCount = useMemo(
    () => contacts.filter((c) => c.status === 'unsubscribed').length,
    [contacts]
  );
  const bounceCount = useMemo(
    () => contacts.filter((c) => c.status === 'bounced').length,
    [contacts]
  );

  return (
    <div className="space-y-5 min-w-0">
      {/* Step 1: Lists & Import */}
      <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm">
        <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 sm:p-5 space-y-4">
          <div className="flex items-start gap-2.5">
            <span className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
              <Mail size={20} />
            </span>
            <div className="min-w-0">
              <h3 className="text-[17px] sm:text-[18px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                Холодная Email-рассылка по загружаемым спискам
              </h3>
              <p className="text-[14px] text-slate-700 break-words">
                Загружаемые адреса хранятся отдельно от пользователей платформы. Автоматически добавляются заголовки отписки и случайный интервал (jitter) против спам-фильтров.
              </p>
            </div>
          </div>

          {/* Create List Row */}
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              placeholder="Название нового списка Email (напр. Лиды ноября)..."
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
            />
            <button
              type="button"
              disabled={isCreatingList}
              onClick={handleCreateList}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
            >
              {isCreatingList ? <Loader2 size={16} className="animate-spin" /> : <FolderPlus size={16} />}
              <span>Создать список</span>
            </button>
          </div>

          {lists.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-col md:flex-row items-stretch md:items-end gap-2.5">
                <div className="flex-1 min-w-0">
                  <GradientSelect
                    label="Активный список Email"
                    value={selectedListId}
                    onChange={setSelectedListId}
                    options={lists.map((l) => ({
                      value: l.id,
                      label: `${l.name} (${l.activeCount} доступно / ${l.totalCount} всего)`
                    }))}
                  />
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowImportModal(true)}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Upload size={16} />
                    <span>Загрузить Email-адреса</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteList}
                    disabled={!selectedList}
                    className="px-3.5 py-2.5 rounded-xl bg-white/85 border border-rose-300 text-rose-700 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 size={15} />
                    <span>Удалить список</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[14px]">
                <div className="p-2.5 rounded-xl bg-white/80 border border-sky-200 font-bold text-slate-900">
                  Всего в списке: {contacts.length}
                </div>
                <div className="p-2.5 rounded-xl bg-white/80 border border-pink-200 font-bold text-pink-800">
                  К отправке: {eligibleRecipients.length}
                </div>
                <div className="p-2.5 rounded-xl bg-white/80 border border-orange-200 font-bold text-orange-800">
                  Отписались: {unsubCount}
                </div>
                <div className="p-2.5 rounded-xl bg-white/80 border border-rose-200 font-bold text-rose-700">
                  Ошибки доставки (Bounce): {bounceCount}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Anti-Spam & Separate Cold SMTP Settings */}
      <CollapsibleSection
        title="Настройки антиспам-отправки и отдельный SMTP (опционально)"
        summary={
          useSeparateSmtp
            ? `Отдельный холодный SMTP (${host || 'не задан'}) · пакет ${coldBatchSize}, пауза ${coldDelayMs} + jitter ${jitterMaxMs} мс`
            : `Основной SMTP платформы · мягкий лимит: пакет ${coldBatchSize}, пауза ${coldDelayMs} + jitter ${jitterMaxMs} мс`
        }
        icon={<ShieldAlert size={17} />}
        defaultOpen={false}
      >
        <form onSubmit={handleSaveColdSmtp} className="space-y-4">
          <div className="p-3 rounded-2xl bg-white/80 border border-pink-200 text-[14px] text-slate-800 leading-snug">
            В каждое холодное письмо автоматически добавляются заголовок <code>List-Unsubscribe</code> и ссылка отписки в 1 клик. При ответе почтовика 550 (несуществующий адрес) контакт автоматически переводится в Bounce и исключается из следующих рассылок.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[14px] font-bold text-slate-800 mb-1">Писем в пакете</label>
              <input
                type="number"
                min={1}
                max={10}
                value={coldBatchSize}
                onChange={(e) => setColdBatchSize(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] font-mono text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[14px] font-bold text-slate-800 mb-1">Пауза базовая (мс)</label>
              <input
                type="number"
                min={1000}
                max={30000}
                step={200}
                value={coldDelayMs}
                onChange={(e) => setColdDelayMs(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] font-mono text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[14px] font-bold text-slate-800 mb-1">Случайный разброс (jitter, мс)</label>
              <input
                type="number"
                min={0}
                max={5000}
                step={100}
                value={jitterMaxMs}
                onChange={(e) => setJitterMaxMs(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] font-mono text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[14px] font-bold text-slate-800 mb-1">Ориентир писем/час</label>
              <input
                type="number"
                min={5}
                max={500}
                value={maxPerHour}
                onChange={(e) => setMaxPerHour(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] font-mono text-slate-900"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-[14px] font-bold text-slate-900 cursor-pointer">
            <input
              type="checkbox"
              checked={useSeparateSmtp}
              onChange={(e) => setUseSeparateSmtp(e.target.checked)}
              className="w-4 h-4 accent-pink-600 cursor-pointer"
            />
            <span>Использовать отдельный SMTP-сервер для холодных рассылок (рекомендуется для защиты основного домена)</span>
          </label>

          {useSeparateSmtp && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-white/80 border border-pink-200">
              <div>
                <label className="block text-[14px] font-bold text-slate-800 mb-1">SMTP Host</label>
                <input
                  type="text"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="smtp.cold-domain.ru"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[14px] font-bold text-slate-800 mb-1">Порт</label>
                  <input
                    type="number"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] font-mono text-slate-900"
                  />
                </div>
                <div className="flex items-end">
                  <label className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] font-semibold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={secure}
                      onChange={(e) => setSecure(e.target.checked)}
                      className="w-4 h-4 accent-pink-600"
                    />
                    <span>SSL/TLS</span>
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-[14px] font-bold text-slate-800 mb-1">Логин SMTP</label>
                <input
                  type="text"
                  value={smtpUser}
                  onChange={(e) => setSmtpUser(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[14px] font-bold text-slate-800 mb-1">
                  Пароль ({coldCfg?.passwordHint || 'не задан'})
                </label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={smtpPass}
                    onChange={(e) => setSmtpPass(e.target.value)}
                    placeholder={coldCfg?.hasPassword ? 'Оставьте пустым для сохранения' : 'Введите пароль'}
                    className="w-full pl-3 pr-9 py-2 rounded-xl bg-white border border-pink-300 text-[14px] text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-600 cursor-pointer"
                  >
                    {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[14px] font-bold text-slate-800 mb-1">Имя отправителя</label>
                <input
                  type="text"
                  value={fromName}
                  onChange={(e) => setFromName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[14px] font-bold text-slate-800 mb-1">Email отправителя</label>
                <input
                  type="email"
                  value={fromEmail}
                  onChange={(e) => setFromEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isSavingSmtp}
            className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {isSavingSmtp ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            <span>Сохранить антиспам-настройки</span>
          </button>
        </form>
      </CollapsibleSection>

      {/* Step 2: Email HTML Constructor */}
      {selectedList ? (
        <EmailHtmlMailingConstructor
          key={`cold_email_${selectedList.id}`}
          currentUser={currentUser}
          recipients={eligibleRecipients}
          isLoadingRecipients={isLoadingContacts}
          onRefreshRecipients={loadContacts}
          defaultBatchSize={Number(coldBatchSize) || 2}
          defaultDelayMs={Number(coldDelayMs) || 3000}
          defaultTestEmail={currentUser?.email || fromEmail}
          initialDraft={initialDraft}
          onLaunchCampaign={async (payload) => {
            await onLaunchCampaign({
              ...payload,
              sourceType: 'cold_email',
              coldListId: selectedList.id
            });
          }}
          onNotify={onNotify}
        />
      ) : (
        <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400">
          <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 p-5 text-[14px] font-bold text-slate-800 text-center">
            Создайте первый список Email выше и загрузите почтовые ящики, чтобы открыть HTML-конструктор холодной рассылки.
          </div>
        </div>
      )}

      <ColdImportModal
        isOpen={showImportModal}
        mode="emails"
        targetLabel={selectedList?.name || 'Холодный список'}
        onClose={() => setShowImportModal(false)}
        onSubmitImport={handleImportEmails}
      />
    </div>
  );
};
