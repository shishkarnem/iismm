import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Rss
} from 'lucide-react';
import { Channel } from '../../../types';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import {
  deduplicateChannels,
  formatChannelOptionLabel,
  getChannelCanonicalValue
} from '../../../utils/telegram/channelCanonicalizer';

interface DzenRssCardProps {
  channels?: Channel[];
  currentUser?: any;
}

interface ValidationResult {
  totalItems: number;
  last30DaysItems: number;
  withCoverCount: number;
  meetsInitialDzenRules: boolean;
  warnings: string[];
  sampleTitles: string[];
  feedUrl: string;
}

export const DzenRssCard: React.FC<DzenRssCardProps> = ({ channels = [], currentUser }) => {
  const userId = currentUser?.id ? String(currentUser.id) : '';
  const deduped = useMemo(() => deduplicateChannels(channels || []), [channels]);
  const defaultSource = userId ? '__user_all__' : deduped[0] ? getChannelCanonicalValue(deduped[0]) : 'all';

  const [sourceKey, setSourceKey] = useState<string>(defaultSource);
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const cleanChannelKey =
    sourceKey && sourceKey !== '__user_all__'
      ? sourceKey.replace(/^https?:\/\/t\.me\//i, '').replace(/^@/, '').replace(/[^\w.-]/g, '').toLowerCase()
      : '';

  const feedUrl =
    sourceKey === '__user_all__' && userId
      ? `${origin}/rss/dzen/user/${encodeURIComponent(userId)}.xml`
      : `${origin}/rss/dzen/${encodeURIComponent(cleanChannelKey || 'all')}.xml`;

  const options = useMemo(() => {
    const list: Array<{ value: string; label: string; meta?: string }> = [];
    if (userId) {
      list.push({
        value: '__user_all__',
        label: 'Все мои публикации и сценарии (без привязки к TG)',
        meta: 'Мульти-фид'
      });
    }
    for (const c of deduped) {
      const val = getChannelCanonicalValue(c);
      list.push({ value: val, label: formatChannelOptionLabel(c), meta: val });
    }
    if (list.length === 0) {
      list.push({ value: 'all', label: 'Общая лента публикаций', meta: 'all' });
    }
    return list;
  }, [deduped, userId]);

  const handleCopy = () => {
    navigator.clipboard.writeText(feedUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  };

  const handleValidate = async () => {
    setChecking(true);
    setCheckError(null);
    setValidation(null);
    try {
      const qs =
        sourceKey === '__user_all__' && userId
          ? `mode=user&userId=${encodeURIComponent(userId)}`
          : `mode=channel&channelKey=${encodeURIComponent(cleanChannelKey || 'all')}`;
      const res = await fetch(`/api/dzen/rss/validate?${qs}`, {
        cache: 'no-store',
        headers: userId ? { 'x-user-id': userId } : undefined
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setCheckError(data?.error || 'Не удалось проверить RSS-ленту.');
        return;
      }
      setValidation(data.validation);
    } catch {
      setCheckError('Ошибка соединения при проверке RSS-ленты.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
      <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-xl p-4 sm:p-6 space-y-4 text-[14px] min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-pink-300/70 pb-3.5">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shrink-0">
              <Rss className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-[17px] font-extrabold text-slate-900 break-words">
                  Дзен: официальный RSS-фид для полноценных статей
                </h4>
                <span className="px-2.5 py-0.5 rounded-lg bg-white/85 border border-pink-300 text-[14px] font-bold text-pink-700">
                  Без лимитов @zen_sync_bot
                </span>
              </div>
              <p className="text-slate-700 font-medium mt-0.5 break-words">
                Работает для физлиц без ИП/ООО и даже без Telegram: передаёт полный текст с абзацами, заголовками, обложкой (&lt;enclosure&gt;), картинками (&lt;figure&gt;) и видео.
              </p>
            </div>
          </div>
        </div>

        {/* Comparison note */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <div className="p-3 rounded-2xl bg-white/75 border border-sky-300 space-y-1">
            <div className="font-extrabold text-slate-900">Чем RSS лучше @zen_sync_bot</div>
            <p className="text-slate-700 leading-snug break-words">
              Нет ограничения «1 публичный TG-канал = 1 Дзен», сохраняются заголовки, списки, цитаты и обложки; можно объединять сразу несколько сценариев в одну ленту.
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-white/75 border border-orange-300 space-y-1">
            <div className="font-extrabold text-slate-900">Что важно учесть</div>
            <p className="text-slate-700 leading-snug break-words">
              В Студии Дзена нужно один раз подтвердить свой сайт/домен (мета-тегом или файлом). Автообновление из RSS работает 7 дней для каждой статьи.
            </p>
          </div>
        </div>

        {/* Source selector */}
        <div className="space-y-2.5">
          <GradientSelect
            label="Источник публикаций для RSS-ленты Дзена"
            value={sourceKey}
            onChange={(val) => {
              setSourceKey(val);
              setValidation(null);
            }}
            options={options}
          />

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              readOnly
              value={feedUrl}
              aria-label="Ссылка на RSS-ленту для Дзена"
              className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-white/95 border border-pink-300 font-mono text-[14px] text-slate-900"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="h-11 px-4 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-extrabold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Скопировано' : 'Копировать RSS'}</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={checking}
              onClick={() => void handleValidate()}
              className="h-10 px-4 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-slate-900 font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {checking ? <Loader2 className="w-4 h-4 animate-spin text-pink-600" /> : <RefreshCw className="w-4 h-4 text-pink-600" />}
              <span>Проверить готовность ленты</span>
            </button>
            <a
              href={feedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-10 px-4 rounded-xl bg-white/90 hover:bg-white border border-sky-300 text-sky-800 font-bold inline-flex items-center gap-1.5"
            >
              <span>Открыть XML</span>
              <ExternalLink className="w-4 h-4 shrink-0" />
            </a>
          </div>
        </div>

        {/* Validation feedback */}
        {checkError && (
          <div className="p-3 rounded-2xl bg-orange-50/90 border border-orange-300 font-bold text-slate-900 break-words">
            {checkError}
          </div>
        )}

        {validation && (
          <div className="p-3.5 rounded-2xl bg-white/85 border border-pink-300 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                {validation.meetsInitialDzenRules ? (
                  <CheckCircle2 className="w-5 h-5 text-sky-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-orange-600 shrink-0" />
                )}
                <span>
                  {validation.meetsInitialDzenRules
                    ? 'Лента готова к подключению в Студии Дзена!'
                    : 'Лента работает, но есть подсказки перед подключением'}
                </span>
              </div>
              <span className="text-slate-700 font-bold">
                Всего: {validation.totalItems} · За 30 дн.: {validation.last30DaysItems} · С обложкой: {validation.withCoverCount}
              </span>
            </div>

            {validation.warnings.length > 0 && (
              <ul className="list-disc pl-5 space-y-1 text-slate-800">
                {validation.warnings.map((w, idx) => (
                  <li key={idx} className="break-words">{w}</li>
                ))}
              </ul>
            )}

            {validation.sampleTitles.length > 0 && (
              <div className="text-slate-700">
                <span className="font-bold text-slate-900">Последние статьи в фиде: </span>
                <span className="break-words">{validation.sampleTitles.join(' · ')}</span>
              </div>
            )}
          </div>
        )}

        {/* Quick 4-step guide */}
        <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-200 space-y-1.5">
          <div className="font-extrabold text-slate-900">Как подключить в Студии Дзена за 4 шага:</div>
          <ol className="list-decimal pl-5 space-y-1 text-slate-800 leading-snug">
            <li className="break-words">Откройте Студию Дзена → Настройки → привязка сайта и подтвердите свой домен.</li>
            <li className="break-words">В разделе импорта RSS вставьте скопированную ссылку выше.</li>
            <li className="break-words">Убедитесь, что в ленте есть минимум 10 свежих публикаций (кнопка «Проверить готовность ленты»).</li>
            <li className="break-words">Новые посты из сценариев и редактора будут подтягиваться в Дзен автоматически как полноценные статьи.</li>
          </ol>
        </div>
      </div>
    </div>
  );
};
