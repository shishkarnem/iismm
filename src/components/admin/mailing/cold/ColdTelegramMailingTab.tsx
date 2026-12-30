import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload
} from 'lucide-react';
import { UserAccount } from '../../../../types';
import { GradientSelect } from '../../../ui-kit/GradientDropdown';
import { MailingRecipientItem } from '../MailingRecipientsSelector';
import {
  TelegramMailingInitialDraft,
  TelegramRichMailingConstructor
} from '../telegram/TelegramRichMailingConstructor';
import { ColdImportModal } from './ColdImportModal';
import { ColdBotCheckProgressModal, ColdBotCheckStats } from './ColdBotCheckProgressModal';

export interface SafeExternalBotView {
  id: string;
  name: string;
  botUsername: string;
  botId: string;
  apiBaseUrl: string;
  proxyType: string;
  isVerified: boolean;
  hasToken: boolean;
  tokenHint: string;
  createdAt: string;
}

interface ExternalTgUserRow {
  id: string;
  botId: string;
  batchLabel: string;
  telegramId: number;
  firstName: string;
  lastName: string;
  username: string;
  subscriptionStatus: 'unchecked' | 'Активный' | 'Блок' | 'Удален' | 'Не подписан' | 'Ошибка';
  lastError: string;
  lastCheckedAt: string;
  displayName: string;
}

interface ColdTelegramMailingTabProps {
  currentUser: UserAccount;
  defaultBatchSize: number;
  defaultDelayMs: number;
  initialDraft?: TelegramMailingInitialDraft | null;
  onLaunchCampaign: (payload: any) => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const EMPTY_STATS: ColdBotCheckStats = {
  total: 0,
  unchecked: 0,
  active: 0,
  notSubscribed: 0,
  blocked: 0,
  deleted: 0,
  error: 0
};

export const ColdTelegramMailingTab: React.FC<ColdTelegramMailingTabProps> = ({
  currentUser,
  defaultBatchSize,
  defaultDelayMs,
  initialDraft,
  onLaunchCampaign,
  onNotify
}) => {
  const [bots, setBots] = useState<SafeExternalBotView[]>([]);
  const [selectedBotId, setSelectedBotId] = useState('');
  const [isLoadingBots, setIsLoadingBots] = useState(false);

  // Add/Edit Bot Form
  const [showBotForm, setShowBotForm] = useState(false);
  const [editingBotId, setEditingBotId] = useState('');
  const [botName, setBotName] = useState('');
  const [botTokenInput, setBotTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [proxyType, setProxyType] = useState('dialog_ai');
  const [customApiUrl, setCustomApiUrl] = useState('https://eu1.account.dialog.ai.atiks.org');
  const [isSavingBot, setIsSavingBot] = useState(false);

  // Imported Users & Stats for Selected Bot
  const [users, setUsers] = useState<ExternalTgUserRow[]>([]);
  const [activeUsers, setActiveUsers] = useState<ExternalTgUserRow[]>([]);
  const [stats, setStats] = useState<ColdBotCheckStats>(EMPTY_STATS);
  const [statusFilter, setStatusFilter] = useState('all');
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);

  const [showImportModal, setShowImportModal] = useState(false);
  const [checkModalState, setCheckModalState] = useState<{
    open: boolean;
    onlyUnchecked: boolean;
    onlyErrors?: boolean;
  }>({
    open: false,
    onlyUnchecked: true,
    onlyErrors: false
  });

  const authHeaders = { 'x-user-id': String(currentUser?.id || '') };

  const loadBots = useCallback(async () => {
    setIsLoadingBots(true);
    try {
      const res = await fetch('/api/admin/mailing/cold/bots', { headers: authHeaders });
      const data = await res.json();
      if (data.success && Array.isArray(data.bots)) {
        setBots(data.bots);
        if (data.bots.length > 0 && !selectedBotId) {
          setSelectedBotId(data.bots[0].id);
        }
      }
    } catch (err) {
      console.error('Failed to load external bots:', err);
    } finally {
      setIsLoadingBots(false);
    }
  }, [currentUser?.id, selectedBotId]);

  const loadBotUsers = useCallback(async () => {
    if (!selectedBotId) {
      setUsers([]);
      setActiveUsers([]);
      setStats(EMPTY_STATS);
      return;
    }
    setIsLoadingUsers(true);
    try {
      const res = await fetch(
        `/api/admin/mailing/cold/tg-users?botId=${encodeURIComponent(selectedBotId)}&status=${encodeURIComponent(statusFilter)}`,
        { headers: authHeaders }
      );
      const data = await res.json();
      if (data.success) {
        const loadedUsers: ExternalTgUserRow[] = Array.isArray(data.users) ? data.users : [];
        setUsers(loadedUsers);
        setActiveUsers(
          Array.isArray(data.activeUsers)
            ? data.activeUsers
            : loadedUsers.filter((u) => u.subscriptionStatus === 'Активный')
        );
        if (data.stats) setStats(data.stats);
      }
    } catch (err) {
      console.error('Failed to load external TG users:', err);
    } finally {
      setIsLoadingUsers(false);
    }
  }, [selectedBotId, statusFilter, currentUser?.id]);

  useEffect(() => {
    void loadBots();
  }, [loadBots]);

  useEffect(() => {
    void loadBotUsers();
  }, [loadBotUsers]);

  const selectedBot = useMemo(() => bots.find((b) => b.id === selectedBotId) || null, [bots, selectedBotId]);

  const handleSaveBot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBotId && !botTokenInput.trim()) {
      onNotify('error', 'Введите токен стороннего Telegram-бота');
      return;
    }
    setIsSavingBot(true);
    try {
      const res = await fetch('/api/admin/mailing/cold/bots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          id: editingBotId || undefined,
          name: botName.trim(),
          botToken: botTokenInput.trim() || undefined,
          proxyType,
          apiBaseUrl: proxyType === 'custom_cloudflare' ? customApiUrl.trim() : undefined
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.bot) {
        throw new Error(data.error || 'Не удалось сохранить и проверить бота');
      }
      onNotify('success', data.message || 'Бот проверен и сохранён');
      setShowBotForm(false);
      setEditingBotId('');
      setBotName('');
      setBotTokenInput('');
      await loadBots();
      setSelectedBotId(data.bot.id);
    } catch (err: any) {
      onNotify('error', err?.message || 'Ошибка подключения стороннего бота');
    } finally {
      setIsSavingBot(false);
    }
  };

  const handleDeleteBot = async () => {
    if (!selectedBot) return;
    try {
      const res = await fetch(`/api/admin/mailing/cold/bots/${encodeURIComponent(selectedBot.id)}`, {
        method: 'DELETE',
        headers: authHeaders
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Ошибка удаления');
      onNotify('success', 'Внешний бот и его база удалены');
      setSelectedBotId('');
      await loadBots();
    } catch (err: any) {
      onNotify('error', err?.message || 'Не удалось удалить бота');
    }
  };

  const handleImportTgIds = async ({ rawText, batchLabel }: { rawText: string; batchLabel?: string }) => {
    if (!selectedBotId) throw new Error('Сначала выберите или добавьте бота');
    const res = await fetch('/api/admin/mailing/cold/tg-users/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({ botId: selectedBotId, rawText, batchLabel })
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || 'Ошибка импорта ID');
    onNotify('success', data.message || `Загружено ${data.addedCount} ID`);
    await loadBotUsers();
  };

  const handleClearUsers = async () => {
    if (!selectedBotId) return;
    try {
      const res = await fetch('/api/admin/mailing/cold/tg-users', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ botId: selectedBotId })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Ошибка очистки базы');
      onNotify('success', 'База Telegram ID выбранного бота очищена');
      await loadBotUsers();
    } catch (err: any) {
      onNotify('error', err?.message || 'Ошибка очистки базы');
    }
  };

  // Verified active subscribers only (always full unfiltered list matching stats.active)
  const verifiedActiveRecipients: MailingRecipientItem[] = useMemo(() => {
    return activeUsers
      .filter((u) => u.subscriptionStatus === 'Активный')
      .map((u) => ({
        userId: u.id,
        telegramId: u.telegramId,
        email: '',
        firstName: u.firstName,
        lastName: u.lastName,
        username: u.username,
        photoUrl: '',
        status: 'Активный',
        tariff: u.batchLabel || 'Холодная база',
        displayName: u.displayName
      }));
  }, [activeUsers]);

  const canComposeMailing = Boolean(selectedBot && stats.active > 0);

  return (
    <div className="space-y-5 min-w-0">
      {/* Step 1: External Bot Connection & Selector */}
      <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm">
        <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 sm:p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
                <Bot size={20} />
              </span>
              <div className="min-w-0">
                <h3 className="text-[17px] sm:text-[18px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                  Шаг 1. Сторонний Telegram-бот и база получателей
                </h3>
                <p className="text-[14px] text-slate-700 break-words">
                  Токен хранится в отдельной таблице PostgreSQL; перед рассылкой обязательна каскадная проверка подписки на этого бота.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setEditingBotId('');
                setBotName('');
                setBotTokenInput('');
                setShowBotForm((p) => !p);
              }}
              className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
            >
              <Plus size={16} />
              <span>{showBotForm ? 'Скрыть форму' : 'Добавить стороннего бота'}</span>
            </button>
          </div>

          {showBotForm && (
            <form
              onSubmit={handleSaveBot}
              className="p-4 rounded-2xl bg-white/80 border border-pink-300 space-y-3"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[14px] font-bold text-slate-800 mb-1">
                    Название бота для админки
                  </label>
                  <input
                    type="text"
                    value={botName}
                    onChange={(e) => setBotName(e.target.value)}
                    placeholder="Например: Партнёрский бот воронки"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-bold text-slate-800 mb-1">
                    Токен бота (от @BotFather)
                  </label>
                  <div className="relative">
                    <input
                      type={showToken ? 'text' : 'password'}
                      value={botTokenInput}
                      onChange={(e) => setBotTokenInput(e.target.value)}
                      placeholder={editingBotId ? 'Оставьте пустым, чтобы не менять токен' : '123456789:AAF...'}
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-white border border-pink-300 text-[14px] font-mono text-slate-900 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-600 cursor-pointer"
                    >
                      {showToken ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <GradientSelect
                  label="Шлюз Telegram Bot API"
                  value={proxyType}
                  onChange={setProxyType}
                  options={[
                    { value: 'dialog_ai', label: 'Шлюз Dialog AI (рекомендуется)' },
                    { value: 'custom_cloudflare', label: 'Свой прокси-домен' }
                  ]}
                />
                {proxyType === 'custom_cloudflare' && (
                  <div>
                    <label className="block text-[14px] font-bold text-slate-800 mb-1">
                      URL своего прокси-сервера
                    </label>
                    <input
                      type="url"
                      value={customApiUrl}
                      onChange={(e) => setCustomApiUrl(e.target.value)}
                      placeholder="https://tg-proxy.example.com"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={isSavingBot}
                  className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {isSavingBot ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                  <span>Проверить токен (getMe) и сохранить</span>
                </button>
              </div>
            </form>
          )}

          {/* Select existing bot */}
          {bots.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-col md:flex-row items-stretch md:items-end gap-2.5">
                <div className="flex-1 min-w-0">
                  <GradientSelect
                    label="Выбранный сторонний бот"
                    value={selectedBotId}
                    onChange={setSelectedBotId}
                    options={bots.map((b) => ({
                      value: b.id,
                      label: `${b.name}${b.botUsername ? ` (@${b.botUsername})` : ''} · ${b.tokenHint}`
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
                    <span>Загрузить ID пользователей</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteBot}
                    disabled={!selectedBot}
                    className="px-3.5 py-2.5 rounded-xl bg-white/85 border border-rose-300 text-rose-700 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 size={15} />
                    <span>Удалить бота</span>
                  </button>
                </div>
              </div>

              {/* Stats bar & Cascading Subscription Check Controls */}
              {selectedBot && (
                <div className="p-4 rounded-2xl bg-white/75 border border-pink-300 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[14px]">
                    <div className="p-2.5 rounded-xl bg-sky-50/90 border border-sky-200 font-bold text-slate-900">
                      Всего ID: {stats.total}
                    </div>
                    <div className="p-2.5 rounded-xl bg-pink-50/90 border border-pink-200 font-bold text-pink-800">
                      Активны: {stats.active}
                    </div>
                    <div className="p-2.5 rounded-xl bg-orange-50/90 border border-orange-200 font-bold text-orange-800">
                      Не проверены: {stats.unchecked}
                    </div>
                    <div className="p-2.5 rounded-xl bg-orange-50/80 border border-orange-200 font-bold text-slate-800">
                      Не подписаны: {stats.notSubscribed}
                    </div>
                    <div className="p-2.5 rounded-xl bg-rose-50/90 border border-rose-200 font-bold text-rose-700">
                      Блок: {stats.blocked}
                    </div>
                    <div className="p-2.5 rounded-xl bg-rose-50/90 border border-rose-200 font-bold text-rose-700">
                      Удалён/Ошиб.: {stats.deleted + stats.error}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 flex-wrap">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={stats.total === 0}
                        onClick={() =>
                          setCheckModalState({ open: true, onlyUnchecked: true, onlyErrors: false })
                        }
                        className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50 shadow-xs"
                      >
                        <ShieldCheck size={16} />
                        <span>
                          {stats.unchecked > 0
                            ? `Проверить подписку каскадно (${stats.unchecked} новых)`
                            : 'Перепроверить всю базу каскадно'}
                        </span>
                      </button>

                      {stats.error > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setCheckModalState({ open: true, onlyUnchecked: false, onlyErrors: true })
                          }
                          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-bold flex items-center gap-2 cursor-pointer shadow-xs"
                        >
                          <RotateCcw size={15} />
                          <span>Повторить ошибки ({stats.error})</span>
                        </button>
                      )}

                      {stats.unchecked === 0 && stats.total > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setCheckModalState({ open: true, onlyUnchecked: false, onlyErrors: false })
                          }
                          className="px-3.5 py-2.5 rounded-xl bg-white border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <RefreshCw size={15} className="text-pink-600" />
                          <span>Обновить все статусы</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="w-52">
                        <GradientSelect
                          compact
                          value={statusFilter}
                          onChange={setStatusFilter}
                          options={[
                            { value: 'all', label: 'Фильтр: Все статусы' },
                            { value: 'Активный', label: 'Только Активные' },
                            { value: 'unchecked', label: 'Только Не проверенные' },
                            { value: 'Ошибка', label: 'Только с ошибкой' },
                            { value: 'Не подписан', label: 'Не подписаны' },
                            { value: 'Блок', label: 'Заблокировали бота' },
                            { value: 'Удален', label: 'Аккаунт удалён' }
                          ]}
                        />
                      </div>
                      {stats.total > 0 && (
                        <button
                          type="button"
                          onClick={handleClearUsers}
                          className="px-3 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 text-[14px] font-bold cursor-pointer"
                        >
                          Очистить базу
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Compact Table Preview of Imported Cold TG Users */}
                  <div className="max-h-52 overflow-y-auto rounded-2xl bg-white/85 border border-pink-200 divide-y divide-pink-100">
                    {isLoadingUsers ? (
                      <div className="p-4 text-[14px] text-slate-700 text-center">Загрузка базы ID...</div>
                    ) : users.length === 0 ? (
                      <div className="p-4 text-[14px] text-slate-600 text-center">
                        Нажмите «Загрузить ID пользователей», чтобы сформировать холодную базу для этого бота.
                      </div>
                    ) : (
                      users.slice(0, 150).map((u) => (
                        <div
                          key={u.id}
                          className="px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-[14px]"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 break-words">{u.displayName}</span>
                            {u.username && (
                              <span className="ml-1.5 text-pink-700 font-semibold">{u.username}</span>
                            )}
                            <span className="ml-2 font-mono text-slate-600">ID: {u.telegramId}</span>
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-lg font-bold border self-start sm:self-center shrink-0 ${
                              u.subscriptionStatus === 'Активный'
                                ? 'bg-sky-100 text-sky-900 border-sky-300'
                                : u.subscriptionStatus === 'unchecked'
                                ? 'bg-pink-50 text-pink-800 border-pink-300'
                                : u.subscriptionStatus === 'Не подписан'
                                ? 'bg-orange-100 text-orange-900 border-orange-300'
                                : 'bg-rose-100 text-rose-800 border-rose-300'
                            }`}
                          >
                            {u.subscriptionStatus === 'unchecked' ? 'Не проверен' : u.subscriptionStatus}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-5 rounded-2xl bg-white/80 border border-pink-200 text-center space-y-2">
              <div className="text-[15px] font-bold text-slate-900">
                {isLoadingBots
                  ? 'Загрузка подключённых ботов...'
                  : 'Пока не добавлено ни одного стороннего Telegram-бота'}
              </div>
              <div className="text-[14px] text-slate-700">
                Нажмите «Добавить стороннего бота», вставьте токен от @BotFather и загрузите список Telegram ID.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Step 2: Permission Gate -> Rich Constructor */}
      {!canComposeMailing ? (
        <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
          <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 p-5 flex items-start gap-3">
            <span className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
              <Lock size={20} />
            </span>
            <div className="space-y-1 min-w-0">
              <h4 className="text-[16px] font-extrabold text-slate-900">
                Шаг 2. Конструктор Rich-рассылки откроется после проверки подписки
              </h4>
              <p className="text-[14px] text-slate-800 leading-relaxed break-words">
                Для защиты бота от блокировок и спам-жалоб система допускает к рассылке только проверенных активных подписчиков. Загрузите Telegram ID и запустите «Проверить подписку каскадно» — как только найдётся хотя бы 1 активный пользователь (сейчас: {stats.active}), здесь откроется полноценный Rich-конструктор с мультивыбором.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500">
            <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/90 via-pink-100/90 to-orange-100/90 px-4 py-3 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[14px] font-bold text-slate-900">
                Шаг 2 открыт: подтверждено {stats.active} активных подписчиков бота{' '}
                <span className="text-pink-700">
                  @{selectedBot?.botUsername || selectedBot?.name}
                </span>
                . Отправка пойдёт через его токен.
              </span>
            </div>
          </div>

          <TelegramRichMailingConstructor
            key={`cold_tg_${selectedBot?.id}`}
            currentUser={currentUser}
            recipients={verifiedActiveRecipients}
            isLoadingRecipients={isLoadingUsers}
            onRefreshRecipients={loadBotUsers}
            defaultBatchSize={defaultBatchSize || 5}
            defaultDelayMs={defaultDelayMs || 1200}
            externalBotId={selectedBot?.id}
            externalBotLabel={
              selectedBot?.botUsername
                ? `@${selectedBot.botUsername}`
                : selectedBot?.name
            }
            initialDraft={initialDraft}
            onLaunchCampaign={async (payload) => {
              await onLaunchCampaign({
                ...payload,
                sourceType: 'cold_tg',
                externalBotId: selectedBot?.id
              });
            }}
            onNotify={onNotify}
          />
        </div>
      )}

      <ColdImportModal
        isOpen={showImportModal}
        mode="telegram_ids"
        targetLabel={selectedBot ? `${selectedBot.name} (@${selectedBot.botUsername || 'бот'})` : 'Внешний бот'}
        onClose={() => setShowImportModal(false)}
        onSubmitImport={handleImportTgIds}
      />

      <ColdBotCheckProgressModal
        isOpen={checkModalState.open}
        botId={selectedBotId}
        botTitle={selectedBot ? `${selectedBot.name} (@${selectedBot.botUsername || 'бот'})` : ''}
        userId={currentUser?.id}
        onlyUnchecked={checkModalState.onlyUnchecked}
        onlyErrors={Boolean(checkModalState.onlyErrors)}
        onClose={() => {
          setCheckModalState((prev) => ({ ...prev, open: false }));
          void loadBotUsers();
        }}
        onReopen={() => setCheckModalState((prev) => ({ ...prev, open: true }))}
        onCompletedOrUpdated={loadBotUsers}
      />
    </div>
  );
};
