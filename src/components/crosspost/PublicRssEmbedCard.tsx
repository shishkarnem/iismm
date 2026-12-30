import React, { useMemo, useState } from 'react';
import { Bot, Check, Code2, Copy, Eye, EyeOff, Globe, Rss } from 'lucide-react';
import { Channel } from '../../types';
import { GradientSelect } from '../ui-kit/GradientDropdown';
import { ResponsiveActionBtn } from '../ui-kit/ResponsiveActionBtn';
import {
  deduplicateChannels,
  formatChannelOptionLabel,
  getChannelCanonicalValue
} from '../../utils/telegram/channelCanonicalizer';

interface PublicRssEmbedCardProps {
  channels?: Channel[];
}

export const PublicRssEmbedCard: React.FC<PublicRssEmbedCardProps> = ({ channels = [] }) => {
  const initialChannel = useMemo(() => {
    const first = channels[0] as any;
    return String(first?.username || first?.channel_id || 'SAV_AI').trim();
  }, [channels]);

  const [selectedChannel, setSelectedChannel] = useState<string>(initialChannel);
  const [customChannel, setCustomChannel] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState<boolean>(false);

  const rawTarget = selectedChannel === '__custom__' ? customChannel.trim() : selectedChannel.trim();
  const cleanChannelKey = (rawTarget || 'SAV_AI')
    .replace(/^https?:\/\/t\.me\//i, '')
    .replace(/^@/, '')
    .replace(/[^\w.-]/g, '')
    .toLowerCase() || 'sav_ai';

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const rssXmlUrl = `${origin}/rss/channel/${encodeURIComponent(cleanChannelKey)}.xml`;
  const dzenRssUrl = `${origin}/rss/dzen/${encodeURIComponent(cleanChannelKey)}.xml`;
  const rssJsonUrl = `${origin}/api/public/rss/${encodeURIComponent(cleanChannelKey)}`;
  const embedUrl = `${origin}/embed/channel/${encodeURIComponent(cleanChannelKey)}?limit=6`;

  const iframeCode = `<iframe
  id="iismm-feed-${cleanChannelKey}"
  src="${embedUrl}"
  style="width:100%;min-height:620px;border:0;border-radius:20px;background:transparent;"
  loading="lazy"
  title="Лента публикаций канала"
></iframe>
<script>
  window.addEventListener('message', function (e) {
    if (e.data && e.data.type === 'iismm-embed-height') {
      var frame = document.getElementById('iismm-feed-${cleanChannelKey}');
      if (frame) frame.style.height = Math.max(420, Number(e.data.height || 620)) + 'px';
    }
  });
</script>`;

  const aiIntegrationPrompt = `Инструкция для ИИ-агента / разработчика по подключению кросспоста из Telegram-канала на сайт или в блог:

1. Источник постов:
   - Публичный RSS 2.0 XML: ${rssXmlUrl}
   - Публичный JSON API: ${rssJsonUrl}
   - Встраиваемый iframe-виджет: ${embedUrl}

2. Как синхронизировать посты на сайт/блог без дублей:
   - Делай периодический GET-запрос на RSS XML или JSON API (например раз в 5-15 минут).
   - У каждого поста есть уникальный идентификатор <guid> (или item.guid / item.id), дата <pubDate> (publishedAt), заголовок <title>, HTML-текст <description> и обложка <enclosure url="..." />.
   - Перед сохранением статьи на сайт проверяй уникальность по guid/id, чтобы избежать дублей.

3. Если сайт на конструкторе (WordPress, Tilda, Webflow, Ghost, самописный HTML/React):
   - Для готовой ленты вставь iframe-код выше в HTML-блок страницы — он автоматически подстраивает высоту и показывает фото и ссылки на оригиналы.
   - Для автоматического импорта статей в CMS подключи RSS-ссылку ${rssXmlUrl} в любой плагин RSS-импорта (WP All Import, Feedzy, Make/n8n или собственный cron-скрипт).

4. Посты попадают в этот RSS автоматически сразу после публикации или парсинга ботом @iismmAI (бесплатно, в реальном времени).`;

  const handleCopy = (value: string, key: string) => {
    navigator.clipboard.writeText(value);
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 2200);
  };

  const channelOptions = useMemo(() => {
    const deduped = deduplicateChannels(channels || []);
    const list = deduped.map((c: any) => {
      const val = getChannelCanonicalValue(c);
      return { value: val, label: formatChannelOptionLabel(c), meta: val };
    });
    return [...list, { value: '__custom__', label: 'Другой канал (@username)', meta: 'Вручную' }];
  }, [channels]);

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
      <div className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md rounded-[22.5px] p-4 sm:p-6 space-y-5 text-[14px]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-pink-300/70 pb-4">
          <div className="flex items-start gap-3 min-w-0">
            <span className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
              <Rss size={20} />
            </span>
            <div className="min-w-0">
              <h4 className="text-[17px] font-bold text-slate-900">
                Публичный RSS, код iframe и инструкция для нейросети (кросспост на свой сайт)
              </h4>
              <p className="text-[14px] text-slate-700 leading-snug">
                Транслируйте посты из Telegram-канала (и опубликованные, и спарсенные через @iismmAI) на любой сайт, блог, Tilda, WordPress или нейроагента.
              </p>
            </div>
          </div>
        </div>

        {/* Channel Picker */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
          <GradientSelect
            label="Выберите канал для генерации RSS и iframe"
            value={selectedChannel}
            onChange={setSelectedChannel}
            options={channelOptions}
          />
          {selectedChannel === '__custom__' && (
            <div>
              <label className="block font-bold text-slate-800 mb-1">@username канала</label>
              <input
                type="text"
                value={customChannel}
                onChange={(e) => setCustomChannel(e.target.value)}
                placeholder="@my_channel"
                className="w-full bg-white border border-pink-300 rounded-xl px-3.5 py-2.5 text-[14px] text-slate-900"
              />
            </div>
          )}
        </div>

        {/* Block 1: Public RSS URLs */}
        <div className="p-4 rounded-2xl bg-white/85 border border-pink-300 space-y-3">
          <div className="flex items-center gap-2 font-bold text-slate-900 text-[15px]">
            <Globe size={17} className="text-pink-600 shrink-0" />
            <span>1. Публичные ссылки RSS и JSON фида</span>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <input
                type="text"
                readOnly
                value={rssXmlUrl}
                aria-label="Ссылка на RSS XML"
                className="flex-1 min-w-0 bg-gradient-to-r from-sky-50/80 via-pink-50/80 to-orange-50/80 border border-pink-200 rounded-xl px-3.5 py-2 font-mono text-[14px] text-slate-900"
              />
              <ResponsiveActionBtn
                variant="vivid"
                alwaysShowLabel
                icon={copiedId === 'rss_xml' ? <Check size={15} /> : <Copy size={15} />}
                label={copiedId === 'rss_xml' ? 'Скопировано' : 'Копировать RSS'}
                onClick={() => handleCopy(rssXmlUrl, 'rss_xml')}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <input
                type="text"
                readOnly
                value={rssJsonUrl}
                aria-label="Ссылка на JSON ленту"
                className="flex-1 min-w-0 bg-gradient-to-r from-sky-50/80 via-pink-50/80 to-orange-50/80 border border-pink-200 rounded-xl px-3.5 py-2 font-mono text-[14px] text-slate-900"
              />
              <ResponsiveActionBtn
                variant="outline"
                alwaysShowLabel
                icon={copiedId === 'rss_json' ? <Check size={15} /> : <Copy size={15} />}
                label={copiedId === 'rss_json' ? 'Скопировано' : 'Копировать JSON'}
                onClick={() => handleCopy(rssJsonUrl, 'rss_json')}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <input
                type="text"
                readOnly
                value={dzenRssUrl}
                aria-label="Ссылка на RSS для Студии Дзена"
                className="flex-1 min-w-0 bg-gradient-to-r from-sky-50/80 via-pink-50/80 to-orange-50/80 border border-orange-300 rounded-xl px-3.5 py-2 font-mono text-[14px] text-slate-900"
              />
              <ResponsiveActionBtn
                variant="vivid"
                alwaysShowLabel
                icon={copiedId === 'rss_dzen' ? <Check size={15} /> : <Copy size={15} />}
                label={copiedId === 'rss_dzen' ? 'Скопировано' : 'RSS для Дзена'}
                onClick={() => handleCopy(dzenRssUrl, 'rss_dzen')}
              />
            </div>
          </div>
        </div>

        {/* Block 2: Iframe Widget Code & Live Preview */}
        <div className="p-4 rounded-2xl bg-white/85 border border-pink-300 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-[15px]">
              <Code2 size={17} className="text-sky-600 shrink-0" />
              <span>2. Код виджета iframe для вставки на сайт или в блог</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ResponsiveActionBtn
                variant="outline"
                alwaysShowLabel
                icon={showPreview ? <EyeOff size={15} /> : <Eye size={15} />}
                label={showPreview ? 'Скрыть предпросмотр' : 'Предпросмотр виджета'}
                onClick={() => setShowPreview((p) => !p)}
              />
              <ResponsiveActionBtn
                variant="vivid"
                alwaysShowLabel
                icon={copiedId === 'iframe' ? <Check size={15} /> : <Copy size={15} />}
                label={copiedId === 'iframe' ? 'Код скопирован' : 'Скопировать код iframe'}
                onClick={() => handleCopy(iframeCode, 'iframe')}
              />
            </div>
          </div>

          <pre className="p-3.5 rounded-xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-200 font-mono text-[14px] text-slate-900 overflow-x-auto whitespace-pre-wrap break-all">
            {iframeCode}
          </pre>

          {showPreview && (
            <div className="rounded-2xl overflow-hidden border border-pink-300 bg-white/70 p-2">
              <iframe
                src={embedUrl}
                title="Предпросмотр ленты канала"
                className="w-full min-h-[420px] border-0 rounded-xl"
              />
            </div>
          )}
        </div>

        {/* Block 3: AI & Developer Prompt Instruction */}
        <div className="p-4 rounded-2xl bg-white/85 border border-pink-300 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-[15px]">
              <Bot size={17} className="text-orange-600 shrink-0" />
              <span>3. Готовая инструкция для нейросети (вставьте своему ИИ или разработчику)</span>
            </div>
            <ResponsiveActionBtn
              variant="vivid"
              alwaysShowLabel
              icon={copiedId === 'ai_prompt' ? <Check size={15} /> : <Copy size={15} />}
              label={copiedId === 'ai_prompt' ? 'Инструкция скопирована' : 'Скопировать для нейросети'}
              onClick={() => handleCopy(aiIntegrationPrompt, 'ai_prompt')}
            />
          </div>

          <pre className="p-3.5 rounded-xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-200 font-sans text-[14px] text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
            {aiIntegrationPrompt}
          </pre>
        </div>
      </div>
    </div>
  );
};
