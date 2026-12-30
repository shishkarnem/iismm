import React, { useMemo, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Info,
  Radio,
  Send,
  Sparkles
} from 'lucide-react';
import { Channel } from '../types';
import { GradientSelect } from './ui-kit/GradientDropdown';
import { AcademyHelpButton } from './academy/AcademyHelpModal';
import { ParserMonitorChannelsCard } from './crosspost/ParserMonitorChannelsCard';
import { TelegramParserCrosspostSection } from './crosspost/TelegramParserCrosspostSection';
import { ChannelQueueSettingsCard } from './crosspost/ChannelQueueSettingsCard';
import { PublicRssEmbedCard } from './crosspost/PublicRssEmbedCard';
import { RssPresetsCatalogCard } from './crosspost/RssPresetsCatalogCard';
import { ExternalPlatformsManager } from './crosspost/platforms/ExternalPlatformsManager';
import { DzenRssCard } from './crosspost/dzen/DzenRssCard';
import { LjChannelsToolbar } from './channels/livejournal/LjChannelsToolbar';
import { BastyonChannelsToolbar } from './channels/bastyon/BastyonChannelsToolbar';
import { BoostyChannelsToolbar } from './channels/boosty/BoostyChannelsToolbar';
import {
  deduplicateChannels,
  formatChannelOptionLabel,
  formatChannelOptionSublabel
} from '../utils/telegram/channelCanonicalizer';

interface FreeCrosspostingViewProps {
  channels?: Channel[];
  currentUser?: any;
}

type CrosspostSectionFilter =
  | 'tg_parser'
  | 'crosspost_rules'
  | 'channel_queue'
  | 'rss_presets'
  | 'rss_embed'
  | 'external_api'
  | 'dzen_setka'
  | 'livejournal'
  | 'bastyon'
  | 'boosty';

const SECTION_OPTIONS: Array<{ value: CrosspostSectionFilter; label: string }> = [
  { value: 'tg_parser', label: 'Парсинг (@iismmAI)' },
  { value: 'crosspost_rules', label: 'Рерайт и автосценарии' },
  { value: 'channel_queue', label: 'Очередь канала (слоты)' },
  { value: 'rss_presets', label: 'Внешние Rss-ленты (10 готовых)' },
  { value: 'rss_embed', label: 'Лента Rss и виджет на сайт' },
  { value: 'external_api', label: 'Внешние площадки (API)' },
  { value: 'dzen_setka', label: 'Дзен и Сетка' },
  { value: 'livejournal', label: 'LiveJournal (ЖЖ)' },
  { value: 'bastyon', label: 'Bastyon (Pocketnet)' },
  { value: 'boosty', label: 'Boosty (TG/ВК/ОК → Boosty)' }
];

export default function FreeCrosspostingView({ channels = [], currentUser }: FreeCrosspostingViewProps) {
  const [activeSection, setActiveSection] = useState<CrosspostSectionFilter>('tg_parser');
  const [copiedBot, setCopiedBot] = useState<string | null>(null);

  const dedupedChannels = useMemo(() => deduplicateChannels(channels || []), [channels]);

  const handleCopy = (text: string, botId: string) => {
    navigator.clipboard.writeText(text);
    setCopiedBot(botId);
    setTimeout(() => setCopiedBot(null), 2500);
  };

  return (
    <div className="space-y-6 text-left text-[14px]">
      {/* Top Welcome Banner + Section Switcher */}
      <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-xs">
        <div className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md rounded-[22.5px] p-4 sm:p-6 space-y-4">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-3 py-1 bg-white/90 border border-pink-200/80 rounded-xl text-[14px] font-bold text-pink-600 shadow-2xs">
                  Парсинг 0 Иирок
                </span>
                <span className="px-3 py-1 bg-white/90 border border-orange-200/80 rounded-xl text-[14px] font-bold text-orange-600 shadow-2xs">
                  Связанные автосценарии и слоты
                </span>
              </div>
              <AcademyHelpButton
                sectionSlug="crossposting-parser"
                showLabelOnDesktop={true}
                label="Справка"
              />
            </div>
            <h3 className="text-[18px] sm:text-[20px] font-bold text-slate-900">
              Кросспостинг, парсинг и расписание каналов
            </h3>
            <p className="text-[14px] text-slate-700 font-medium leading-relaxed max-w-4xl">
              Независимые разделы для работы с контентом: подключение отслеживаемых каналов к боту-парсеру <b>@iismmAI</b>, правила рерайта с двусторонней привязкой к сценариям, расписание слотов очереди канала, публичная лента Rss и интеграция с Дзеном и Сеткой.
            </p>
          </div>

          {/* Mobile Dropdown Switcher (Zero horizontal scroll) */}
          <div className="md:hidden">
            <GradientSelect
              label="Раздел кросспостинга"
              value={activeSection}
              onChange={(v) => setActiveSection(v as CrosspostSectionFilter)}
              options={SECTION_OPTIONS}
            />
          </div>

          {/* Desktop Wrap Buttons */}
          <div className="hidden md:flex flex-wrap items-center gap-2">
            {SECTION_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setActiveSection(opt.value)}
                className={`px-3.5 py-2 rounded-2xl text-[14px] font-bold transition-all cursor-pointer border shadow-2xs ${
                  activeSection === opt.value
                    ? 'bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white border-white/40'
                    : 'bg-white/90 text-slate-700 border-pink-200/80 hover:bg-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION 1: PARSING (@iismmAI) */}
      {activeSection === 'tg_parser' && (
        <ParserMonitorChannelsCard
          currentUser={currentUser}
          onJumpToRules={() => setActiveSection('crosspost_rules')}
        />
      )}

      {/* SECTION 2: REWRITE RULES & LINKED SCENARIOS */}
      {activeSection === 'crosspost_rules' && (
        <TelegramParserCrosspostSection channels={dedupedChannels} currentUser={currentUser} />
      )}

      {/* SECTION 3: CHANNEL QUEUE SLOTS */}
      {activeSection === 'channel_queue' && (
        <ChannelQueueSettingsCard channels={dedupedChannels} currentUser={currentUser} />
      )}

      {/* SECTION 4: EXTERNAL RSS PRESETS CATALOG */}
      {activeSection === 'rss_presets' && (
        <RssPresetsCatalogCard channels={dedupedChannels} currentUser={currentUser} />
      )}

      {/* SECTION 5: PUBLIC RSS & WEBSITE WIDGET */}
      {activeSection === 'rss_embed' && <PublicRssEmbedCard channels={dedupedChannels} />}

      {/* SECTION 6: EXTERNAL PLATFORMS (WAVE 1 API) */}
      {activeSection === 'external_api' && <ExternalPlatformsManager currentUser={currentUser} />}

      {/* SECTION 6B: LIVEJOURNAL (XML-RPC) */}
      {activeSection === 'livejournal' && (
        <LjChannelsToolbar userId={String(currentUser?.id || currentUser?.telegram_id || '')} />
      )}

      {/* SECTION 6C: BASTYON (POCKETNET) */}
      {activeSection === 'bastyon' && (
        <BastyonChannelsToolbar userId={String(currentUser?.id || currentUser?.telegram_id || '')} />
      )}

      {/* SECTION 6D: BOOSTY (CROSSPOST FROM TG/VK/OK/DZEN) */}
      {activeSection === 'boosty' && (
        <BoostyChannelsToolbar userId={String(currentUser?.id || currentUser?.telegram_id || '')} />
      )}

      {/* SECTION 7: DZEN & SETKA */}
      {activeSection === 'dzen_setka' && (
        <div className="space-y-6">
          <DzenRssCard channels={dedupedChannels} currentUser={currentUser} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md border border-pink-200/80 rounded-3xl p-5 md:p-6 shadow-xs flex flex-col justify-between space-y-6">
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-pink-200/70 pb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-white/90 border border-pink-200 flex items-center justify-center text-xl shadow-2xs shrink-0">
                    ☯️
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-[16px] font-bold text-slate-900">Телеграм → Дзен</h4>
                      <span className="px-2.5 py-0.5 rounded-lg bg-white/80 border border-orange-200 text-[14px] font-bold text-orange-600">
                        0 ₽ / навсегда
                      </span>
                    </div>
                    <p className="text-[14px] text-pink-700 font-semibold mt-0.5 break-words">
                      Синхробот Дзена • @zen_sync_bot
                    </p>
                  </div>
                </div>

                <a
                  href="https://t.me/zen_sync_bot"
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 hover:opacity-95 text-white text-[14px] font-bold transition-all shadow-2xs shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span>В Telegram</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="bg-white/80 border border-pink-200/80 rounded-2xl p-4 space-y-2">
                <h5 className="text-[15px] font-bold text-slate-800 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-orange-500 shrink-0" />
                  <span>Что такое «Синхробот Дзена»?</span>
                </h5>
                <p className="text-[14px] text-slate-700 leading-relaxed font-medium">
                  Официальный бот от команды платформы Дзен. Он автоматически транслирует новые посты из вашего Telegram-канала прямо в блог на Дзене, превращая их в статьи или короткие посты с медиафайлами.
                </p>
              </div>

              <div className="space-y-2">
                <h5 className="text-[14px] font-bold text-slate-800">Возможности и особенности:</h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[14px]">
                  <div className="p-3 rounded-xl bg-white/75 border border-pink-100 space-y-1">
                    <p className="font-bold text-slate-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-orange-500 shrink-0" />
                      <span>Авто или ручной режим</span>
                    </p>
                    <p className="text-[14px] text-slate-600">
                      Публикуйте автоматически сразу или отправляйте боту избранные посты вручную.
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-white/75 border border-pink-100 space-y-1">
                    <p className="font-bold text-slate-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-orange-500 shrink-0" />
                      <span>Обложка и заголовок</span>
                    </p>
                    <p className="text-[14px] text-slate-600">
                      Первое предложение становится заголовком (до 140 симв.), а фото — обложкой.
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-white/75 border border-pink-100 space-y-1">
                    <p className="font-bold text-slate-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-orange-500 shrink-0" />
                      <span>Поддержка медиа до 20 мб</span>
                    </p>
                    <p className="text-[14px] text-slate-600">
                      Картинки, видео и альбомы бережно переносятся в ваш канал Дзена.
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-white/75 border border-pink-100 space-y-1">
                    <p className="font-bold text-slate-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-orange-500 shrink-0" />
                      <span>Аналитика Дзена</span>
                    </p>
                    <p className="text-[14px] text-slate-600">
                      Полная совместимость со встроенной статистикой Дзена.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <h5 className="text-[14px] font-bold text-slate-800">Пошаговая инструкция по подключению:</h5>
                <div className="space-y-2">
                  {[
                    { step: '1', title: 'Получите код в Дзене', desc: 'В студии Дзена перейдите в Настройки → Телеграм-бот (Кросспостинг) и скопируйте секретный код.' },
                    { step: '2', title: 'Запустите бота @zen_sync_bot', desc: 'Откройте чат с ботом в Telegram, нажмите «Старт» и отправьте скопированный код.' },
                    { step: '3', title: 'Инициируйте привязку', desc: 'Отправьте команду /sync боту в чате.' },
                    { step: '4', title: 'Сделайте бота админом канала', desc: 'Добавьте @zen_sync_bot в администраторы вашего публичного Telegram-канала.' },
                    { step: '5', title: 'Отправьте ссылку на канал', desc: 'Пришлите боту публичную ссылку на ваш канал и выберите режим постинга.' }
                  ].map((s) => (
                    <div key={s.step} className="flex items-start gap-3 p-3 rounded-xl bg-white/80 border border-pink-100 text-[14px]">
                      <div className="w-6 h-6 rounded-full bg-gradient-to-r from-orange-400 to-pink-500 text-white font-bold flex items-center justify-center text-[14px] shrink-0 mt-0.5">
                        {s.step}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800">{s.title}</p>
                        <p className="text-slate-600 text-[14px] mt-0.5">{s.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-pink-200/70 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href="https://t.me/zen_sync_bot"
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 min-w-[180px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 hover:opacity-95 text-white text-[14px] font-bold transition-all shadow-2xs"
                >
                  <Bot className="w-4 h-4" />
                  <span>Запустить @zen_sync_bot</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>

                <button
                  type="button"
                  onClick={() => handleCopy('@zen_sync_bot', 'zen')}
                  className="flex items-center gap-1.5 py-2.5 px-3.5 rounded-xl bg-white/90 hover:bg-white text-slate-700 border border-pink-200 text-[14px] font-bold cursor-pointer transition-all shadow-2xs"
                >
                  {copiedBot === 'zen' ? (
                    <>
                      <Check className="w-4 h-4 text-orange-500" />
                      <span className="text-orange-600">Скопировано</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-slate-500" />
                      <span>Копировать @zen_sync_bot</span>
                    </>
                  )}
                </button>
              </div>

              <a
                href="https://t.me/zen_sync_bot?startchannel=true"
                target="_blank"
                rel="noreferrer"
                className="w-full flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white/75 hover:bg-white text-pink-700 border border-pink-200 text-[14px] font-bold transition-all"
              >
                <span>Быстро добавить @zen_sync_bot в администраторы канала</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          <div className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md border border-pink-200/80 rounded-3xl p-5 md:p-6 shadow-xs flex flex-col justify-between space-y-6">
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-pink-200/70 pb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-white/90 border border-pink-200 flex items-center justify-center text-xl shadow-2xs shrink-0">
                    🕸️
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-[16px] font-bold text-slate-900">Телеграм → Сетка</h4>
                      <span className="px-2.5 py-0.5 rounded-lg bg-white/80 border border-pink-200 text-[14px] font-bold text-pink-600">
                        0 ₽ / навсегда
                      </span>
                    </div>
                    <p className="text-[14px] text-pink-700 font-semibold mt-0.5 break-words">
                      Телепорт в Сетку • @teleport_by_setka_bot
                    </p>
                  </div>
                </div>

                <a
                  href="https://t.me/teleport_by_setka_bot"
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 hover:opacity-95 text-white text-[14px] font-bold transition-all shadow-2xs shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span>В Telegram</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="bg-white/80 border border-pink-200/80 rounded-2xl p-4 space-y-2">
                <h5 className="text-[15px] font-bold text-slate-800 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-pink-500 shrink-0" />
                  <span>Что такое «Телепорт в Сетку»?</span>
                </h5>
                <p className="text-[14px] text-slate-700 leading-relaxed font-medium">
                  Официальный сервис автопостинга для профессиональной деловой социальной сети Сетка. Позволяет авторам Telegram транслировать экспертные мысли, кейсы и статьи на новую технологическую аудиторию.
                </p>
                <div className="p-3 rounded-xl bg-amber-50/90 border border-amber-200 text-[14px] text-amber-900 font-medium">
                  <span className="font-bold">Ограничения: </span>
                  до 4000 символов текста в формате v2 и только картинки и альбомы, остальные форматы пока недоступны у официального бота Сетки.
                </div>
              </div>

              <div className="space-y-2">
                <h5 className="text-[14px] font-bold text-slate-800">Возможности и особенности:</h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[14px]">
                  <div className="p-3 rounded-xl bg-white/75 border border-pink-100 space-y-1">
                    <p className="font-bold text-slate-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-pink-500 shrink-0" />
                      <span>Деловая аудитория</span>
                    </p>
                    <p className="text-[14px] text-slate-600">
                      Привлечение специалистов, разработчиков, дизайнеров и маркетологов.
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-white/75 border border-pink-100 space-y-1">
                    <p className="font-bold text-slate-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-pink-500 shrink-0" />
                      <span>Синхронизация медиа</span>
                    </p>
                    <p className="text-[14px] text-slate-600">
                      Текстовые посты, форматирование, ссылки и иллюстрации сохраняются при переносе.
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-white/75 border border-pink-100 space-y-1">
                    <p className="font-bold text-slate-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-pink-500 shrink-0" />
                      <span>Гибкие настройки</span>
                    </p>
                    <p className="text-[14px] text-slate-600">
                      Возможность кросспостить весь канал или только отдельные избранные заметки.
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-white/75 border border-pink-100 space-y-1">
                    <p className="font-bold text-slate-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-pink-500 shrink-0" />
                      <span>Официальная безопасность</span>
                    </p>
                    <p className="text-[14px] text-slate-600">
                      Прямая авторизация через личный профиль Сетки без передачи паролей.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <h5 className="text-[14px] font-bold text-slate-800">Пошаговая инструкция по подключению:</h5>
                <div className="space-y-2">
                  {[
                    { step: '1', title: 'Авторизуйтесь в Сетке', desc: 'Убедитесь, что у вас есть активный аккаунт в приложении или веб-версии Сетки.' },
                    { step: '2', title: 'Откройте бота @teleport_by_setka_bot', desc: 'Запустите бота в Telegram нажатием кнопки «Старт» (/start).' },
                    { step: '3', title: 'Свяжите аккаунты', desc: 'Перейдите по ссылке авторизации от бота и подтвердите привязку Telegram-аккаунта к Сетке.' },
                    { step: '4', title: 'Сделайте бота админом', desc: 'Добавьте @teleport_by_setka_bot в администраторы Telegram-канала с правами публикации.' },
                    { step: '5', title: 'Завершите настройку', desc: 'Отправьте боту адрес вашего публичного канала и начните публикацию контента.' }
                  ].map((s) => (
                    <div key={s.step} className="flex items-start gap-3 p-3 rounded-xl bg-white/80 border border-pink-100 text-[14px]">
                      <div className="w-6 h-6 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-bold flex items-center justify-center text-[14px] shrink-0 mt-0.5">
                        {s.step}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800">{s.title}</p>
                        <p className="text-slate-600 text-[14px] mt-0.5">{s.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-pink-200/70 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href="https://t.me/teleport_by_setka_bot"
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 min-w-[180px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 hover:opacity-95 text-white text-[14px] font-bold transition-all shadow-2xs"
                >
                  <Bot className="w-4 h-4" />
                  <span>Запустить @teleport_by_setka_bot</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>

                <button
                  type="button"
                  onClick={() => handleCopy('@teleport_by_setka_bot', 'setka')}
                  className="flex items-center gap-1.5 py-2.5 px-3.5 rounded-xl bg-white/90 hover:bg-white text-slate-700 border border-pink-200 text-[14px] font-bold cursor-pointer transition-all shadow-2xs"
                >
                  {copiedBot === 'setka' ? (
                    <>
                      <Check className="w-4 h-4 text-pink-500" />
                      <span className="text-pink-600">Скопировано</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-slate-500" />
                      <span>Копировать @teleport_by_setka_bot</span>
                    </>
                  )}
                </button>
              </div>

              <a
                href="https://t.me/teleport_by_setka_bot?startchannel=true"
                target="_blank"
                rel="noreferrer"
                className="w-full flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white/75 hover:bg-white text-pink-700 border border-pink-200 text-[14px] font-bold transition-all"
              >
                <span>Быстро добавить @teleport_by_setka_bot в администраторы канала</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
        </div>
      )}

      {/* Helpful Tips & Deduplicated Connected Channels */}
      <div className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md border border-pink-200/80 rounded-3xl p-5 md:p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-pink-200/70 pb-3">
          <div className="flex items-center gap-2">
            <Radio className="w-5 h-5 text-orange-500 shrink-0" />
            <h4 className="text-[16px] font-bold text-slate-800">
              Ваши подключенные каналы ({dedupedChannels.length})
            </h4>
          </div>
          <span className="text-[14px] text-slate-600 font-medium">
            Используйте эти каналы для очереди, Rss и рерайта
          </span>
        </div>

        {dedupedChannels.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3">
            {dedupedChannels.map((ch) => (
              <div
                key={ch.id}
                className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-2xl bg-white/80 border border-pink-200 text-[14px] font-semibold text-slate-800 shadow-2xs"
              >
                <span className="w-2.5 h-2.5 rounded-full bg-orange-400 shrink-0" />
                <span className="font-bold">{formatChannelOptionLabel(ch)}</span>
                <span className="text-pink-600 font-mono text-[14px]">{formatChannelOptionSublabel(ch)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[14px] text-slate-600">
            У вас пока нет добавленных каналов в базе данных. Добавьте ваш канал в разделе «Каналы», чтобы удобно управлять автопостингом.
          </p>
        )}

        <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-100 text-[14px] text-slate-700 space-y-1.5">
          <p className="font-bold text-slate-800 flex items-center gap-1.5">
            <Info className="w-4 h-4 text-orange-500 shrink-0" />
            <span>Важно знать перед подключением:</span>
          </p>
          <ul className="list-disc list-inside space-y-1 text-[14px] text-slate-600 leading-relaxed pl-1">
            <li>Для автопарсинга канала добавьте бота <b>@iismmAI</b> администратором канала-источника.</li>
            <li>Чтобы переписывать и ставить в очередь посты из любого чужого канала без добавления бота, просто перешлите пост боту <b>@iismmAI</b> в личку.</li>
            <li>Исходный спарсенный пост сохраняется в Историю и Календарь, не перезаписывается рерайтом, а при активном рерайте или сценарии в Rss уходит только итоговая переработанная версия.</li>
            <li>Система автоматически отсекает собственные публикации от <b>@IIrkiBot</b> и повторные дубли на входе.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
