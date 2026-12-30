import React, { useEffect, useState } from 'react';
import { Info, Loader2, Save, ShieldCheck, X } from 'lucide-react';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import {
  getPlatformMeta,
  PLATFORM_CATALOG,
  type CrosspostChannelConfig,
  type CrosspostPlatform,
  type SafeCrosspostChannelView
} from './types';

interface PlatformChannelFormModalProps {
  open: boolean;
  editingChannel: SafeCrosspostChannelView | null;
  defaultPlatform?: CrosspostPlatform;
  globalOkConfigured: boolean;
  userId: string;
  onClose: () => void;
  onSaved: (message: string, verified: boolean) => void;
}

const DISCORD_MODE_OPTIONS = [
  { value: 'webhook', label: 'Webhook (простой способ)' },
  { value: 'bot', label: 'Bot API (токен + ID канала)' }
];

const AGG_METHOD_OPTIONS = [
  { value: 'POST', label: 'POST (рекомендуется)' },
  { value: 'PUT', label: 'PUT' }
];

const AGG_AUTH_OPTIONS = [
  { value: 'bearer', label: 'Authorization: Bearer <ключ>' },
  { value: 'x_api_key', label: 'X-API-Key: <ключ>' },
  { value: 'custom_header', label: 'Свой заголовок' },
  { value: 'none', label: 'Без авторизации' }
];

const AGG_PING_OPTIONS = [
  { value: 'post_ping', label: 'Тестовый пинг-запрос (event: ping)' },
  { value: 'head_check', label: 'Только проверка доступности (HEAD)' }
];

export const PlatformChannelFormModal: React.FC<PlatformChannelFormModalProps> = ({
  open,
  editingChannel,
  defaultPlatform = 'discord',
  globalOkConfigured,
  userId,
  onClose,
  onSaved
}) => {
  const [platform, setPlatform] = useState<CrosspostPlatform>(defaultPlatform);
  const [name, setName] = useState('');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [secretToken, setSecretToken] = useState('');
  const [verifyNow, setVerifyNow] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorText, setErrorText] = useState('');

  // Discord
  const [discordMode, setDiscordMode] = useState<'webhook' | 'bot'>('webhook');
  const [discordChannelId, setDiscordChannelId] = useState('');
  const [discordUsername, setDiscordUsername] = useState('');
  const [discordAvatarUrl, setDiscordAvatarUrl] = useState('');
  // OK.ru
  const [okGroupId, setOkGroupId] = useState('');
  const [okAppKey, setOkAppKey] = useState('');
  const [okAppSecret, setOkAppSecret] = useState('');
  // Pinterest
  const [pinterestBoardId, setPinterestBoardId] = useState('');
  const [pinterestUseSandbox, setPinterestUseSandbox] = useState(false);
  // MAX
  const [maxChatId, setMaxChatId] = useState('');
  // Aggregator
  const [aggregatorMethod, setAggregatorMethod] = useState<'POST' | 'PUT'>('POST');
  const [aggregatorAuthType, setAggregatorAuthType] = useState<'bearer' | 'x_api_key' | 'custom_header' | 'none'>('bearer');
  const [aggregatorAuthHeader, setAggregatorAuthHeader] = useState('X-API-Key');
  const [aggregatorTargetPlatforms, setAggregatorTargetPlatforms] = useState('');
  const [aggregatorPingMode, setAggregatorPingMode] = useState<'post_ping' | 'head_check'>('post_ping');

  useEffect(() => {
    if (!open) return;
    setErrorText('');
    setSecretToken('');
    setOkAppSecret('');
    if (editingChannel) {
      const cfg = editingChannel.config || {};
      setPlatform(editingChannel.platform);
      setName(editingChannel.name || '');
      setEndpointUrl('');
      setVerifyNow(editingChannel.platform !== 'max' || editingChannel.hasSecret);
      setDiscordMode(cfg.discordMode === 'bot' ? 'bot' : 'webhook');
      setDiscordChannelId(cfg.discordChannelId || '');
      setDiscordUsername(cfg.discordUsername || '');
      setDiscordAvatarUrl(cfg.discordAvatarUrl || '');
      setOkGroupId(cfg.okGroupId || '');
      setOkAppKey(cfg.okAppKey || '');
      setPinterestBoardId(cfg.pinterestBoardId || '');
      setPinterestUseSandbox(Boolean(cfg.pinterestUseSandbox));
      setMaxChatId(cfg.maxChatId || '');
      setAggregatorMethod(cfg.aggregatorMethod === 'PUT' ? 'PUT' : 'POST');
      setAggregatorAuthType(cfg.aggregatorAuthType || 'bearer');
      setAggregatorAuthHeader(cfg.aggregatorAuthHeader || 'X-API-Key');
      setAggregatorTargetPlatforms(Array.isArray(cfg.aggregatorTargetPlatforms) ? cfg.aggregatorTargetPlatforms.join(', ') : '');
      setAggregatorPingMode(cfg.aggregatorPingMode === 'head_check' ? 'head_check' : 'post_ping');
    } else {
      setPlatform(defaultPlatform);
      setName('');
      setEndpointUrl('');
      setVerifyNow(defaultPlatform !== 'max');
      setDiscordMode('webhook');
      setDiscordChannelId('');
      setDiscordUsername('');
      setDiscordAvatarUrl('');
      setOkGroupId('');
      setOkAppKey('');
      setPinterestBoardId('');
      setPinterestUseSandbox(false);
      setMaxChatId('');
      setAggregatorMethod('POST');
      setAggregatorAuthType('bearer');
      setAggregatorAuthHeader('X-API-Key');
      setAggregatorTargetPlatforms('');
      setAggregatorPingMode('post_ping');
    }
  }, [open, editingChannel, defaultPlatform]);

  if (!open) return null;

  const meta = getPlatformMeta(platform);
  const platformOptions = PLATFORM_CATALOG.map((p) => ({
    value: p.id,
    label: p.title,
    sublabel: p.badge
  }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');

    if (!name.trim()) {
      setErrorText('Укажите понятное название канала или группы.');
      return;
    }

    const config: CrosspostChannelConfig = {};
    if (platform === 'discord') {
      config.discordMode = discordMode;
      config.discordChannelId = discordChannelId.trim();
      config.discordUsername = discordUsername.trim();
      config.discordAvatarUrl = discordAvatarUrl.trim();
      if (discordMode === 'webhook' && !endpointUrl.trim() && !editingChannel?.endpointHint) {
        setErrorText('Вставьте Discord Webhook URL канала.');
        return;
      }
      if (discordMode === 'bot') {
        if (!secretToken.trim() && !editingChannel?.hasSecret) {
          setErrorText('Вставьте Bot Token Discord.');
          return;
        }
        if (!discordChannelId.trim()) {
          setErrorText('Укажите ID канала Discord.');
          return;
        }
      }
    } else if (platform === 'okru') {
      config.okGroupId = okGroupId.replace(/\D+/g, '');
      config.okAppKey = okAppKey.trim();
      if (!secretToken.trim() && !editingChannel?.hasSecret) {
        setErrorText('Вставьте вечный Access Token приложения OK.ru.');
        return;
      }
      if (!globalOkConfigured && !okAppKey.trim() && !editingChannel?.config?.okAppKey) {
        setErrorText('Укажите Application Key (публичный ключ OK.ru) или заполните общие ключи в админке.');
        return;
      }
      if (!globalOkConfigured && !okAppSecret.trim() && !editingChannel?.hasSecret) {
        setErrorText('Укажите Secret Key приложения OK.ru или заполните общие ключи в админке.');
        return;
      }
    } else if (platform === 'pinterest') {
      config.pinterestBoardId = pinterestBoardId.trim();
      config.pinterestUseSandbox = pinterestUseSandbox;
      if (!secretToken.trim() && !editingChannel?.hasSecret) {
        setErrorText('Вставьте Access Token Pinterest (права pins:write и boards:read).');
        return;
      }
    } else if (platform === 'max') {
      config.maxChatId = maxChatId.trim();
    } else if (platform === 'aggregator') {
      config.aggregatorMethod = aggregatorMethod;
      config.aggregatorAuthType = aggregatorAuthType;
      config.aggregatorAuthHeader = aggregatorAuthHeader.trim() || 'X-API-Key';
      config.aggregatorPingMode = aggregatorPingMode;
      config.aggregatorTargetPlatforms = aggregatorTargetPlatforms
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (!endpointUrl.trim() && !editingChannel?.endpointHint) {
        setErrorText('Укажите HTTP(S)-адрес вашего API-шлюза или вебхука.');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await fetch('/api/crosspost/platforms/channels', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId
        },
        body: JSON.stringify({
          id: editingChannel?.id,
          platform,
          name: name.trim(),
          endpointUrl: endpointUrl.trim(),
          secretToken: secretToken.trim(),
          ...(platform === 'okru' && okAppSecret.trim() ? { okAppSecret: okAppSecret.trim() } : {}),
          config,
          verifyNow: platform === 'max' ? Boolean(secretToken.trim() || editingChannel?.hasSecret) && verifyNow : verifyNow
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setErrorText(data?.error || 'Не удалось сохранить подключение');
        return;
      }
      onSaved(data.message || 'Подключение сохранено', Boolean(data.verified));
      onClose();
    } catch {
      setErrorText('Ошибка сети при сохранении подключения');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-gradient-to-br from-sky-200/55 via-pink-200/55 to-orange-200/55 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl p-[2px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-lg my-auto max-h-[92vh] flex flex-col">
        <div className="bg-gradient-to-br from-sky-100/95 via-pink-100/95 via-orange-100/95 via-pink-100/95 to-sky-100/95 backdrop-blur-md rounded-[22px] flex flex-col overflow-hidden max-h-[92vh]">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 p-4 sm:p-5 border-b border-pink-300/60 bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white">
            <div className="min-w-0">
              <h4 className="text-[18px] font-bold leading-snug break-words">
                {editingChannel ? `Настройки: ${editingChannel.name}` : 'Новое подключение площадки'}
              </h4>
              <p className="text-[14px] text-white/95 font-medium mt-0.5 break-words">
                Ключи и токены шифруются на сервере и не отображаются открыто
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-white/25 hover:bg-white/40 text-white flex items-center justify-center shrink-0 cursor-pointer transition-all"
              aria-label="Закрыть"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 overflow-y-auto text-[14px]">
            {!editingChannel && (
              <GradientSelect
                label="Площадка"
                value={platform}
                onChange={(val) => {
                  const next = val as CrosspostPlatform;
                  setPlatform(next);
                  setVerifyNow(next !== 'max');
                  setErrorText('');
                }}
                options={platformOptions}
              />
            )}

            <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-200/80 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Info className="w-4 h-4 text-orange-600 shrink-0" />
                <span className="font-bold text-slate-900">{meta.title}</span>
                <span className="px-2.5 py-0.5 rounded-lg bg-gradient-to-r from-sky-200 via-pink-200 to-orange-200 text-[14px] font-bold text-slate-900">
                  {meta.badge}
                </span>
              </div>
              <p className="text-[14px] text-slate-800 leading-relaxed break-words">{meta.summary}</p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[14px] font-bold text-slate-900">Название подключения *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  platform === 'discord'
                    ? 'Например: Discord новости проекта'
                    : platform === 'okru'
                    ? 'Например: Группа в Одноклассниках'
                    : platform === 'pinterest'
                    ? 'Например: Доска идей Pinterest'
                    : platform === 'max'
                    ? 'Например: MAX канал (на будущее)'
                    : 'Например: Свой шлюз n8n / Make'
                }
                className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border-2 border-pink-300/80 focus:border-pink-500 outline-none text-[14px] text-slate-900 font-medium"
              />
            </div>

            {/* DISCORD */}
            {platform === 'discord' && (
              <div className="space-y-3.5 p-3.5 rounded-2xl bg-white/65 border border-sky-200/80">
                <GradientSelect
                  label="Режим подключения Discord"
                  value={discordMode}
                  onChange={(v) => setDiscordMode(v === 'bot' ? 'bot' : 'webhook')}
                  options={DISCORD_MODE_OPTIONS}
                />
                {discordMode === 'webhook' ? (
                  <>
                    <div className="space-y-1.5">
                      <label className="block text-[14px] font-bold text-slate-900">
                        Webhook URL канала {editingChannel?.endpointHint ? '(оставьте пустым, чтобы не менять)' : '*'}
                      </label>
                      <input
                        type="url"
                        value={endpointUrl}
                        onChange={(e) => setEndpointUrl(e.target.value)}
                        placeholder={editingChannel?.endpointHint || 'https://discord.com/api/webhooks/...'}
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border-2 border-pink-300/80 focus:border-pink-500 outline-none text-[14px] text-slate-900 font-medium break-all"
                      />
                      <p className="text-[14px] text-slate-700 leading-relaxed">
                        Где взять: Настройки канала Discord → Интеграции → Вебхуки → Новый вебхук → Копировать URL.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="block text-[14px] font-bold text-slate-900">Имя отправителя (необяз.)</label>
                        <input
                          type="text"
                          value={discordUsername}
                          onChange={(e) => setDiscordUsername(e.target.value)}
                          placeholder="По умолчанию из вебхука"
                          className="w-full px-3.5 py-2 rounded-2xl bg-white/90 border border-pink-300 outline-none text-[14px] text-slate-900"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="block text-[14px] font-bold text-slate-900">URL аватара (необяз.)</label>
                        <input
                          type="url"
                          value={discordAvatarUrl}
                          onChange={(e) => setDiscordAvatarUrl(e.target.value)}
                          placeholder="https://..."
                          className="w-full px-3.5 py-2 rounded-2xl bg-white/90 border border-pink-300 outline-none text-[14px] text-slate-900"
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <label className="block text-[14px] font-bold text-slate-900">
                        Bot Token Discord {editingChannel?.hasSecret ? '(сохранён — оставьте пустым, чтобы не менять)' : '*'}
                      </label>
                      <input
                        type="password"
                        value={secretToken}
                        onChange={(e) => setSecretToken(e.target.value)}
                        placeholder={editingChannel?.secretHint || 'Вставьте токен бота'}
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border-2 border-pink-300/80 focus:border-pink-500 outline-none text-[14px] text-slate-900"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-[14px] font-bold text-slate-900">ID канала Discord *</label>
                      <input
                        type="text"
                        value={discordChannelId}
                        onChange={(e) => setDiscordChannelId(e.target.value)}
                        placeholder="Например: 1234567890123456789"
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border-2 border-pink-300/80 focus:border-pink-500 outline-none text-[14px] text-slate-900"
                      />
                    </div>
                  </>
                )}
              </div>
            )}

            {/* OK.RU */}
            {platform === 'okru' && (
              <div className="space-y-3.5 p-3.5 rounded-2xl bg-white/65 border border-orange-200/80">
                <div className="p-3 rounded-xl bg-white/85 border border-orange-200 text-[14px] text-slate-800 leading-relaxed">
                  <b>Работает без ограничений из РФ:</b> создайте приложение в <b>apiok.ru</b>, выдайте права <b>VALUABLE_ACCESS, GROUP_CONTENT, PHOTO_CONTENT</b> и получите вечный токен.
                  {globalOkConfigured && (
                    <span className="block mt-1 font-semibold text-sky-900">
                      Общие Application Key и Secret Key уже заполнены в админке — ниже можно оставить их пустыми!
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[14px] font-bold text-slate-900">ID группы OK.ru (пусто = личная стена)</label>
                    <input
                      type="text"
                      value={okGroupId}
                      onChange={(e) => setOkGroupId(e.target.value)}
                      placeholder="Например: 70000001234567"
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border border-pink-300 outline-none text-[14px] text-slate-900"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[14px] font-bold text-slate-900">
                      Access Token (вечный токен) {editingChannel?.hasSecret ? '(сохранён)' : '*'}
                    </label>
                    <input
                      type="password"
                      value={secretToken}
                      onChange={(e) => setSecretToken(e.target.value)}
                      placeholder={editingChannel?.secretHint || 'Вставьте токен OK.ru'}
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border-2 border-pink-300/80 focus:border-pink-500 outline-none text-[14px] text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[14px] font-bold text-slate-900">
                      Application Key {globalOkConfigured ? '(необяз.)' : '*'}
                    </label>
                    <input
                      type="text"
                      value={okAppKey}
                      onChange={(e) => setOkAppKey(e.target.value)}
                      placeholder={globalOkConfigured ? 'Берётся из админки' : 'Публичный ключ приложения'}
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border border-pink-300 outline-none text-[14px] text-slate-900 break-all"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[14px] font-bold text-slate-900">
                      Secret Key {globalOkConfigured ? '(необяз.)' : editingChannel?.hasSecret ? '(сохранён)' : '*'}
                    </label>
                    <input
                      type="password"
                      value={okAppSecret}
                      onChange={(e) => setOkAppSecret(e.target.value)}
                      placeholder={globalOkConfigured ? 'Берётся из админки' : 'Секретный ключ приложения'}
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border border-pink-300 outline-none text-[14px] text-slate-900"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* PINTEREST */}
            {platform === 'pinterest' && (
              <div className="space-y-3.5 p-3.5 rounded-2xl bg-white/65 border border-pink-200/80">
                <div className="p-3 rounded-xl bg-white/85 border border-pink-200 text-[14px] text-slate-800 leading-relaxed">
                  Официальный API v5 (бесплатно). Нужен токен с правами <b>pins:write</b> и <b>boards:read</b>. Если оставить ID доски пустым — при проверке система сама найдёт ваши доски и подставит первую.
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[14px] font-bold text-slate-900">
                    Access Token Pinterest {editingChannel?.hasSecret ? '(сохранён — оставьте пустым, чтобы не менять)' : '*'}
                  </label>
                  <input
                    type="password"
                    value={secretToken}
                    onChange={(e) => setSecretToken(e.target.value)}
                    placeholder={editingChannel?.secretHint || 'pina_...'}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border-2 border-pink-300/80 focus:border-pink-500 outline-none text-[14px] text-slate-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[14px] font-bold text-slate-900">
                    ID доски (Board ID — можно оставить пустым для автоподбора)
                  </label>
                  <input
                    type="text"
                    value={pinterestBoardId}
                    onChange={(e) => setPinterestBoardId(e.target.value)}
                    placeholder="Например: 123456789012345678"
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border border-pink-300 outline-none text-[14px] text-slate-900"
                  />
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-white/80 border border-pink-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pinterestUseSandbox}
                    onChange={(e) => setPinterestUseSandbox(e.target.checked)}
                    className="w-4 h-4 mt-1 accent-pink-500 shrink-0"
                  />
                  <span className="text-[14px] text-slate-900 leading-snug">
                    Тестовый режим (Sandbox) — включите, если приложение Pinterest ещё не прошло одобрение на Standard Access.
                  </span>
                </label>
              </div>
            )}

            {/* MAX FUTURE */}
            {platform === 'max' && (
              <div className="space-y-3.5 p-3.5 rounded-2xl bg-white/65 border border-orange-200/80">
                <div className="p-3 rounded-xl bg-orange-50/90 border border-orange-300 text-[14px] text-slate-900 leading-relaxed">
                  <b>Задел на будущее:</b> регистрация ботов на <b>dev.max.ru</b> пока требует статус НПД (самозанятый), ИП или ООО. Можно сохранить карточку сейчас без токена и включить позже.
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[14px] font-bold text-slate-900">Токен бота MAX (необяз.)</label>
                  <input
                    type="password"
                    value={secretToken}
                    onChange={(e) => setSecretToken(e.target.value)}
                    placeholder={editingChannel?.secretHint || 'Будет выдан после регистрации на dev.max.ru'}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border-2 border-pink-300/80 focus:border-pink-500 outline-none text-[14px] text-slate-900"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[14px] font-bold text-slate-900">chat_id канала или чата MAX</label>
                  <input
                    type="text"
                    value={maxChatId}
                    onChange={(e) => setMaxChatId(e.target.value)}
                    placeholder="Например: -100123456789"
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border border-pink-300 outline-none text-[14px] text-slate-900"
                  />
                </div>
              </div>
            )}

            {/* AGGREGATOR */}
            {platform === 'aggregator' && (
              <div className="space-y-3.5 p-3.5 rounded-2xl bg-white/65 border border-pink-200/80">
                <div className="space-y-1.5">
                  <label className="block text-[14px] font-bold text-slate-900">
                    URL шлюза / Webhook {editingChannel?.endpointHint ? '(оставьте пустым, чтобы не менять)' : '*'}
                  </label>
                  <input
                    type="url"
                    value={endpointUrl}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder={editingChannel?.endpointHint || 'https://example.com/webhook/crosspost'}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border-2 border-pink-300/80 focus:border-pink-500 outline-none text-[14px] text-slate-900 break-all"
                  />
                  <p className="text-[14px] text-slate-700 leading-relaxed">
                    Сервер отправляет JSON с полями title, text, mediaUrls, linkUrl и targetPlatforms. Платные агрегаторы не включены.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <GradientSelect
                    label="HTTP-метод"
                    value={aggregatorMethod}
                    onChange={(v) => setAggregatorMethod(v === 'PUT' ? 'PUT' : 'POST')}
                    options={AGG_METHOD_OPTIONS}
                  />
                  <GradientSelect
                    label="Авторизация"
                    value={aggregatorAuthType}
                    onChange={(v) => setAggregatorAuthType(v as 'bearer' | 'x_api_key' | 'custom_header' | 'none')}
                    options={AGG_AUTH_OPTIONS}
                  />
                </div>

                {aggregatorAuthType !== 'none' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {aggregatorAuthType === 'custom_header' && (
                      <div className="space-y-1.5">
                        <label className="block text-[14px] font-bold text-slate-900">Имя заголовка</label>
                        <input
                          type="text"
                          value={aggregatorAuthHeader}
                          onChange={(e) => setAggregatorAuthHeader(e.target.value)}
                          placeholder="X-Webhook-Token"
                          className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border border-pink-300 outline-none text-[14px] text-slate-900"
                        />
                      </div>
                    )}
                    <div className={`space-y-1.5 ${aggregatorAuthType !== 'custom_header' ? 'sm:col-span-2' : ''}`}>
                      <label className="block text-[14px] font-bold text-slate-900">
                        Секретный ключ / токен {editingChannel?.hasSecret ? '(сохранён)' : ''}
                      </label>
                      <input
                        type="password"
                        value={secretToken}
                        onChange={(e) => setSecretToken(e.target.value)}
                        placeholder={editingChannel?.secretHint || 'Введите ключ, если требуется шлюзом'}
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border border-pink-300 outline-none text-[14px] text-slate-900"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-[14px] font-bold text-slate-900">Целевые площадки (через запятую)</label>
                  <input
                    type="text"
                    value={aggregatorTargetPlatforms}
                    onChange={(e) => setAggregatorTargetPlatforms(e.target.value)}
                    placeholder="Например: x, reddit, threads"
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-white/90 border border-pink-300 outline-none text-[14px] text-slate-900"
                  />
                </div>

                <GradientSelect
                  label="Способ проверки связи"
                  value={aggregatorPingMode}
                  onChange={(v) => setAggregatorPingMode(v === 'head_check' ? 'head_check' : 'post_ping')}
                  options={AGG_PING_OPTIONS}
                />
              </div>
            )}

            <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-white/75 border border-pink-200 cursor-pointer">
              <input
                type="checkbox"
                checked={verifyNow}
                onChange={(e) => setVerifyNow(e.target.checked)}
                className="w-4 h-4 mt-1 accent-pink-500 shrink-0"
              />
              <span className="text-[14px] text-slate-900 font-medium leading-snug">
                Сразу проверить подключение после сохранения
                {platform === 'max' && !secretToken.trim() && !editingChannel?.hasSecret ? ' (активируется после добавления токена)' : ''}
              </span>
            </label>

            {errorText && (
              <div className="p-3 rounded-2xl bg-rose-100/90 border-2 border-rose-300 text-rose-900 text-[14px] font-semibold break-words">
                {errorText}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-pink-200/70">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-2xl bg-white/90 border border-pink-300 text-slate-800 text-[14px] font-bold cursor-pointer hover:bg-white transition-all"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[14px] font-bold flex items-center gap-2 cursor-pointer shadow-sm hover:opacity-95 disabled:opacity-60 transition-all"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{saving ? 'Сохраняем...' : 'Сохранить подключение'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2 text-[14px] text-slate-700 pt-1">
              <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
              <span>Токены не передаются обратно в браузер после сохранения.</span>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
