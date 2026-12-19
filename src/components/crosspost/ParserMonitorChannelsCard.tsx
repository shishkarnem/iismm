import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  HelpCircle,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2
} from 'lucide-react';
import { ResponsiveActionBtn } from '../ui-kit/ResponsiveActionBtn';
import { deduplicateMonitoredChannelItems } from '../../utils/telegram/sourceChannelsHelper';

export interface ParserBotStatus {
  id: string;
  botUsername: string;
  botName: string;
  botId: string;
  syncMode?: 'polling' | 'webhook';
  webhookUrl: string;
  webhookActive: boolean;
  lastWebhookAt?: string;
  maskedToken: string;
  isTokenConfigured: boolean;
}

export interface MonitoredChannelItem {
  channelKey: string;
  userId: string;
  chatId: string;
  chatUsername: string;
  chatTitle: string;
  botUsername: string;
  isAdmin: boolean;
  memberStatus: string;
  lastVerifiedAt: string;
}

interface ParserMonitorChannelsCardProps {
  currentUser?: any;
  onJumpToRules?: () => void;
}

const ADMIN_DEEP_LINK_BASE =
  'https://t.me/iismmAI?startchannel&admin=post_messages+edit_messages+delete_messages';

export const ParserMonitorChannelsCard: React.FC<ParserMonitorChannelsCardProps> = ({
  currentUser,
  onJumpToRules
}) => {
  const userId = String(currentUser?.id || '').trim();
  const userRole = String(currentUser?.role || '').trim().toLowerCase();
  const userEmail = String(currentUser?.email || '').trim().toLowerCase();
  const userTelegramId = String(currentUser?.telegramId || '').trim();
  const isAdmin = Boolean(
    userRole === 'admin' ||
      userRole === 'superadmin' ||
      userEmail === 'airoborent@gmail.com' ||
      userEmail === 'shishkarnem@gmail.com' ||
      userId === '169262990' ||
      userId === '16926299042' ||
      userTelegramId === '169262990'
  );
  const [botStatus, setBotStatus] = useState<ParserBotStatus | null>(null);
  const [monitoredChannels, setMonitoredChannels] = useState<MonitoredChannelItem[]>([]);
  const [channelInput, setChannelInput] = useState<string>('');
  const [loadingList, setLoadingList] = useState<boolean>(true);
  const [activatingWebhook, setActivatingWebhook] = useState<boolean>(false);
  const [checkingAdmin, setCheckingAdmin] = useState<boolean>(false);
  const [refreshingKey, setRefreshingKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const loadParserData = useCallback(async () => {
    setLoadingList(true);
    try {
      const statusRes = await fetch('/api/parser/bot-status', {
        headers: userId
          ? {
              'x-user-id': userId,
              ...(userEmail ? { 'x-user-email': userEmail } : {})
            }
          : undefined
      });
      const statusData = await statusRes.json().catch(() => null);
      if (statusData?.bot) setBotStatus(statusData.bot);

      if (userId) {
        const monRes = await fetch(
          `/api/parser/monitored-channels?userId=${encodeURIComponent(userId)}`,
          { headers: { 'x-user-id': userId } }
        );
        const monData = await monRes.json().catch(() => null);
        if (Array.isArray(monData?.channels)) {
          setMonitoredChannels(deduplicateMonitoredChannelItems(monData.channels));
        }
      }
    } catch {
      // ignore silent load errors
    } finally {
      setLoadingList(false);
    }
  }, [userEmail, userId]);

  useEffect(() => {
    void loadParserData();
  }, [loadParserData]);

  const botUsername = botStatus?.botUsername || '@iismmAI';
  const cleanBotHandle = botUsername.replace(/^@/, '') || 'iismmAI';

  const copyText = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2200);
  };

  const handleActivateWebhook = async () => {
    if (!userId || !isAdmin) {
      setFeedback({ type: 'error', text: 'Управление вебхуком бота-парсера доступно только администратору.' });
      return;
    }
    setActivatingWebhook(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/parser/setup-webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId,
          ...(userEmail ? { 'x-user-email': userEmail } : {})
        },
        body: JSON.stringify({ userId, userEmail, baseUrl: window.location.origin })
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Не удалось активировать вебхук');
      }
      setFeedback({
        type: 'success',
        text: `Вебхук для ${botUsername} успешно активирован (${data.webhookUrl || 'онлайн'}).`
      });
      await loadParserData();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Ошибка активации вебхука' });
    } finally {
      setActivatingWebhook(false);
    }
  };

  const handleCheckAndAddChannel = async (targetOverride?: string) => {
    const rawTarget = String(targetOverride ?? channelInput).trim();
    if (!userId) {
      setFeedback({ type: 'error', text: 'Войдите в аккаунт, чтобы добавить канал в мониторинг.' });
      return;
    }
    if (!rawTarget || rawTarget === '*') {
      setFeedback({
        type: 'error',
        text: 'Укажите конкретный юзернейм канала (@channel) или ID (-100...). Маска «*» запрещена.'
      });
      return;
    }

    if (targetOverride) setRefreshingKey(rawTarget);
    else setCheckingAdmin(true);
    setFeedback(null);

    try {
      const res = await fetch('/api/parser/check-channel-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ userId, channel: rawTarget })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Не удалось проверить канал');
      }

      if (!targetOverride && data.isAdmin) {
        setChannelInput('');
      }

      setFeedback({
        type: data.isAdmin ? 'success' : 'error',
        text: data.isAdmin
          ? `Бот ${botUsername} подтвержден администратором в «${data.chatTitle || data.chatUsername}». Канал обновлен и автоматически подключен к парсингу.`
          : `Бот ${botUsername} пока не имеет прав администратора в канале (${data.error || data.memberStatus || 'нет доступа'}).`
      });
      await loadParserData();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Ошибка проверки прав бота в канале' });
    } finally {
      setCheckingAdmin(false);
      setRefreshingKey(null);
    }
  };

  const handleRemoveMonitored = async (channelKey: string) => {
    if (!userId) return;
    try {
      const res = await fetch(
        `/api/parser/monitored-channels/${encodeURIComponent(channelKey)}?userId=${encodeURIComponent(userId)}`,
        { method: 'DELETE', headers: { 'x-user-id': userId } }
      );
      if (res.ok) {
        setMonitoredChannels((prev) => prev.filter((c) => c.channelKey !== channelKey));
        setFeedback({ type: 'info', text: 'Канал удален из списка мониторинга парсера.' });
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
      <div className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md rounded-[22.5px] p-4 sm:p-6 space-y-5 text-[14px]">
        {/* Header & Webhook Status */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-pink-300/70 pb-4">
          <div className="flex items-start gap-3 min-w-0">
            <span className="p-3 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-sm shrink-0">
              <Bot size={22} />
            </span>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-[17px] sm:text-[18px] font-bold bg-gradient-to-r from-sky-700 via-pink-600 to-orange-600 bg-clip-text text-transparent">
                  Парсинг Telegram-каналов ({botUsername})
                </h4>
                <span className="px-2.5 py-0.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] font-bold text-pink-700">
                  Парсинг 0 Иирок
                </span>
              </div>
              <p className="text-[14px] text-slate-700 leading-snug break-words">
                Все новые посты из подключенных каналов автоматически сохраняются в вашу Историю и Календарь без перезаписи. Если не задан рерайт или сценарий, пост сразу попадает в Rss-ленту.
              </p>
              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2 text-[14px] text-slate-800">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Radio
                      size={15}
                      className={
                        botStatus?.webhookActive && botStatus?.syncMode !== 'polling'
                          ? 'text-sky-600'
                          : 'text-orange-600'
                      }
                    />
                    {botStatus?.webhookActive && botStatus?.syncMode !== 'polling'
                      ? 'Вебхук активен в реальном времени (настраивать повторно не нужно)'
                      : 'Режим опроса (polling) — нажмите кнопку справа для перехода на вебхук'}
                  </span>
                  {botStatus?.maskedToken && (
                    <span className="text-slate-600 font-mono">Токен: {botStatus.maskedToken}</span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAdmin && (
              <ResponsiveActionBtn
                variant="vivid"
                alwaysShowLabel
                icon={activatingWebhook ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                label={
                  botStatus?.webhookActive && botStatus?.syncMode !== 'polling'
                    ? 'Обновить вебхук'
                    : 'Активировать вебхук'
                }
                onClick={handleActivateWebhook}
                disabled={activatingWebhook}
              />
            )}
            <ResponsiveActionBtn
              variant="outline"
              alwaysShowLabel
              icon={copiedKey === 'parser_bot' ? <Check size={16} /> : <Copy size={16} />}
              label={copiedKey === 'parser_bot' ? 'Скопировано' : botUsername}
              onClick={() => copyText(botUsername, 'parser_bot')}
            />
          </div>
        </div>

        {feedback && (
          <div className="p-3.5 rounded-2xl bg-white/85 border border-pink-300 flex items-start gap-2.5 text-[14px] font-semibold text-slate-900 break-words">
            <CheckCircle2
              size={18}
              className={`shrink-0 mt-0.5 ${feedback.type === 'error' ? 'text-rose-600' : 'text-pink-600'}`}
            />
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Guides */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-white/80 border border-pink-300/80 space-y-3 min-w-0">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-[15px]">
              <ShieldCheck size={18} className="text-sky-600 shrink-0" />
              <span>1. Подключение канала к автопарсингу (0 Иирок)</span>
            </div>
            <ol className="list-decimal list-inside space-y-1.5 text-[14px] text-slate-700 leading-relaxed">
              <li>Добавьте <b>{botUsername}</b> администратором в канал-источник (достаточно права на просмотр/публикацию).</li>
              <li>Нажмите <b>«Проверить и добавить»</b> ниже — канал автоматически обновится в списке и сразу начнет отслеживаться.</li>
              <li>Отсечка наших собственных постов от @IIrkiBot и дублей срабатывает автоматически.</li>
            </ol>
            <a
              href={ADMIN_DEEP_LINK_BASE}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white font-bold text-[14px] shadow-xs hover:brightness-105 transition-all"
            >
              <Plus size={16} />
              <span>Добавить {botUsername} админом в канал</span>
              <ExternalLink size={14} />
            </a>
          </div>

          <div className="p-4 rounded-2xl bg-white/80 border border-pink-300/80 space-y-3 min-w-0">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-[15px]">
              <Sparkles size={18} className="text-pink-600 shrink-0" />
              <span>2. Личный рерайт пересылкой в личку ({botUsername})</span>
            </div>
            <ol className="list-decimal list-inside space-y-1.5 text-[14px] text-slate-700 leading-relaxed">
              <li>Откройте личный чат с <b>{botUsername}</b> и нажмите <b>/start</b>.</li>
              <li>Перешлите боту любой пост или фотоальбом из чужого канала (даже без прав админа).</li>
              <li>Выберите под постом свой канал, стиль (2 или 3 Иирки), очередь или мгновенную публикацию.</li>
            </ol>
            <a
              href={`https://t.me/${cleanBotHandle}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-xl bg-white/95 border border-pink-300 text-pink-700 font-bold text-[14px] shadow-2xs hover:bg-white transition-all"
            >
              <Send size={15} />
              <span>Открыть личку {botUsername}</span>
              <ExternalLink size={14} />
            </a>
          </div>
        </div>

        {/* Add & List Persisted Monitored Channels */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white/80 border border-pink-300 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 className="text-[16px] font-bold text-slate-900">
              Отслеживаемые каналы парсинга ({monitoredChannels.length})
            </h5>
            {onJumpToRules && (
              <button
                type="button"
                onClick={onJumpToRules}
                className="text-[14px] font-bold text-pink-700 hover:text-sky-700 underline cursor-pointer"
              >
                Перейти к правилам рерайта →
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2 min-w-0">
            <input
              type="text"
              value={channelInput}
              onChange={(e) => setChannelInput(e.target.value)}
              placeholder="@source_channel или -100..."
              className="flex-1 min-w-0 bg-white border border-pink-300 rounded-xl px-3.5 py-2.5 text-[14px] text-slate-900"
            />
            <ResponsiveActionBtn
              variant="vivid"
              alwaysShowLabel
              icon={checkingAdmin ? <Loader2 size={15} className="animate-spin" /> : <HelpCircle size={15} />}
              label="Проверить и добавить"
              onClick={() => handleCheckAndAddChannel()}
              disabled={checkingAdmin}
            />
          </div>

          {loadingList ? (
            <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-200 flex items-center gap-2 text-slate-700">
              <Loader2 size={16} className="animate-spin text-pink-600" />
              <span>Загрузка отслеживаемых каналов...</span>
            </div>
          ) : monitoredChannels.length === 0 ? (
            <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-200 text-slate-700">
              Пока нет сохраненных каналов для мониторинга. Введите адрес канала выше и нажмите «Проверить и добавить».
            </div>
          ) : (
            <div className="space-y-2.5">
              {monitoredChannels.map((ch) => (
                <div
                  key={ch.channelKey}
                  className="p-3.5 rounded-2xl bg-white/90 border border-pink-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 break-words">
                        {ch.chatTitle || ch.chatUsername || ch.channelKey}
                      </span>
                      {ch.chatUsername && (
                        <span className="text-[14px] font-mono text-pink-700">{ch.chatUsername}</span>
                      )}
                      <span
                        className={`px-2.5 py-0.5 rounded-xl border text-[14px] font-semibold ${
                          ch.isAdmin
                            ? 'bg-gradient-to-r from-sky-100 via-pink-100 to-orange-100 border-pink-300 text-sky-800'
                            : 'bg-orange-50 border-orange-300 text-orange-800'
                        }`}
                      >
                        {ch.isAdmin ? `Админ ${ch.botUsername || '@iismmAI'} подтвержден` : `Нет прав (${ch.memberStatus || 'ошибка'})`}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <ResponsiveActionBtn
                      variant="outline"
                      alwaysShowLabel
                      icon={
                        refreshingKey === (ch.chatUsername || ch.channelKey) ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : (
                          <RefreshCw size={15} />
                        )
                      }
                      label="Проверить"
                      onClick={() => handleCheckAndAddChannel(ch.chatUsername || ch.channelKey)}
                      disabled={refreshingKey === (ch.chatUsername || ch.channelKey)}
                    />
                    <ResponsiveActionBtn
                      variant="danger"
                      showLabelFrom="never"
                      icon={<Trash2 size={15} />}
                      label="Удалить канал"
                      onClick={() => handleRemoveMonitored(ch.channelKey)}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
