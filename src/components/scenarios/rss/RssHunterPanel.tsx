import React, { useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Flame,
  Loader2,
  MessageSquare,
  Play,
  Sparkles,
  Video
} from 'lucide-react';
import {
  RSS_HUNTER_GROUPS,
  RSS_HUNTER_PACK_URLS,
  RssAiSelectMode
} from '../../../shared/rssFeedPresets';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import { CollapsibleSection } from '../../ui-kit/CollapsibleSection';

interface RssHunterDigestStory {
  title: string;
  viralScore: number;
  pubDateMsk: string;
  editorialSummary: string;
  whatToShow: string;
  whyShare: string;
  discussionHook: string;
  coverIdea: string;
  signalLabel: string;
  editorialOnly: boolean;
  independentSourcesCount: number;
  link: string;
  videoLinks: string[];
  discussionUrl?: string;
  feedTitle: string;
  isFutureOrMissingDate?: boolean;
}

interface RssHunterDigestResponse {
  ok: boolean;
  sliceTimeMsk: string;
  windowLabel: string;
  respondedFeeds: number;
  totalFeeds: number;
  notModifiedCount: number;
  unavailableFeeds: Array<{ url: string; error: string }>;
  totalFetched: number;
  uniqueEvents: number;
  hasRealAudienceSignals: boolean;
  usedArchiveFallback: boolean;
  warningNote?: string;
  openingPick?: { title: string; reason: string };
  stories: RssHunterDigestStory[];
}

interface RssHunterPanelProps {
  activeUserId: string;
  currentUrls: string[];
  aiSelectMode: RssAiSelectMode;
  includeKeywords?: string;
  excludeKeywords?: string;
  onUpdateConfig: (patch: Record<string, any>, immediateSave?: boolean) => void;
}

const GRADIENT_SURFACE =
  'bg-gradient-to-r from-sky-100/65 via-pink-100/65 via-orange-100/65 via-pink-100/65 to-sky-100/65';
const GRADIENT_BUTTON =
  'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border border-pink-400/80 shadow-xs hover:opacity-95 transition-opacity cursor-pointer';

export const RssHunterPanel: React.FC<RssHunterPanelProps> = ({
  activeUserId,
  currentUrls,
  aiSelectMode,
  includeKeywords,
  excludeKeywords,
  onUpdateConfig
}) => {
  const [isLoadingDigest, setIsLoadingDigest] = useState(false);
  const [digestError, setDigestError] = useState<string | null>(null);
  const [digest, setDigest] = useState<RssHunterDigestResponse | null>(null);

  const handleApplyNews24h = () => {
    const newsFeeds = [
      'https://lenta.ru/rss/news/russia',
      'https://ria.ru/export/rss2/archive/index.xml',
      'https://rssexport.rbc.ru/rbcnews/news/30/full.rss',
      'https://tass.ru/rss/v2.xml'
    ];
    const existing = Array.isArray(currentUrls) ? currentUrls.filter(Boolean) : [];
    const mergedFeeds = Array.from(new Set([...existing, ...newsFeeds])).slice(0, 19);
    onUpdateConfig(
      {
        rssAiSelectBest: true,
        rssAiSelectMode: 'channel_match',
        rssMaxAgeDays: 1,
        rssMaxAgeHours: 24,
        rssAiAllowOffTopic: true,
        rssItemsCount: 1,
        rssDigestCombine: false,
        rssUrls: existing.length > 0 ? existing : mergedFeeds
      },
      true
    );
  };

  const handleApplyHunterPack = () => {
    onUpdateConfig(
      {
        rssUrls: RSS_HUNTER_PACK_URLS,
        rssAiSelectBest: true,
        rssAiSelectMode: 'viral_hunter',
        rssMaxAgeDays: 1,
        rssMaxAgeHours: 24,
        rssAiAllowOffTopic: true,
        rssItemsCount: 1,
        rssDigestCombine: false
      },
      true
    );
  };

  const handleLoadTop5Digest = async (useFullPack = false) => {
    setIsLoadingDigest(true);
    setDigestError(null);
    try {
      const validCurrent = (currentUrls || []).filter((u) => /^https?:\/\//i.test(String(u || '').trim()));
      const urlsToQuery = useFullPack || validCurrent.length === 0 ? RSS_HUNTER_PACK_URLS : validCurrent;
      const res = await fetch('/api/rss-trigger/hunter-digest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': activeUserId
        },
        body: JSON.stringify({
          rssUrls: urlsToQuery,
          windowHours: 24,
          rssIncludeKeywords: includeKeywords || '',
          rssExcludeKeywords: excludeKeywords || ''
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Не удалось собрать подборку ТОП-5');
      }
      setDigest(data);
    } catch (err: any) {
      setDigestError(err?.message || 'Ошибка загрузки дайджеста RSS Hunter');
    } finally {
      setIsLoadingDigest(false);
    }
  };

  return (
    <div className="space-y-3 text-[14px] min-w-0">
      {/* Mode selector */}
      <div className={`p-3.5 rounded-2xl ${GRADIENT_SURFACE} border border-pink-300 space-y-2.5 min-w-0`}>
        <GradientSelect
          label="Режим нейро-отбора статьи"
          value={aiSelectMode}
          onChange={(val) =>
            onUpdateConfig(
              {
                rssAiSelectBest: true,
                rssAiSelectMode: val === 'viral_hunter' ? 'viral_hunter' : 'channel_match'
              },
              true
            )
          }
          options={[
            {
              value: 'channel_match',
              label: 'Под тему канала (классический отбор)',
              hint: 'Учитывает описание канала и рубрику'
            },
            {
              value: 'viral_hunter',
              label: 'RSS Hunter — вирусные техно-истории',
              hint: '6 весов: неожиданность, зрелищность, желание переслать, HNRSS'
            }
          ]}
        />

        <div className="flex flex-col sm:flex-row flex-wrap gap-2">
          <button
            type="button"
            onClick={handleApplyNews24h}
            className={`px-3.5 py-2 rounded-xl font-bold text-[14px] flex items-center justify-center gap-1.5 ${GRADIENT_BUTTON}`}
          >
            <Sparkles size={15} className="shrink-0" />
            <span className="break-words">Инфоповод за 24 ч. · 2 ИИрки</span>
          </button>

          <button
            type="button"
            onClick={handleApplyHunterPack}
            className={`px-3.5 py-2 rounded-xl font-bold text-[14px] flex items-center justify-center gap-1.5 ${GRADIENT_BUTTON}`}
          >
            <Flame size={15} className="shrink-0" />
            <span className="break-words">Пакет RSS Hunter (19 техно-лент)</span>
          </button>

          <button
            type="button"
            disabled={isLoadingDigest}
            onClick={() => void handleLoadTop5Digest(false)}
            className={`px-3.5 py-2 rounded-xl font-bold text-[14px] flex items-center justify-center gap-1.5 disabled:opacity-60 ${GRADIENT_BUTTON}`}
          >
            {isLoadingDigest ? (
              <Loader2 size={15} className="animate-spin shrink-0" />
            ) : (
              <Play size={15} className="shrink-0" />
            )}
            <span className="break-words">ТОП-5 за 24ч</span>
          </button>
        </div>

        <CollapsibleSection
          title="Состав пакета RSS Hunter (6 групп · 19 лент)"
          summary="RU техно, Hacker News (HNRSS), ИИ, роботы и игры, космос, курьёзы"
          icon={<Flame size={16} />}
          defaultOpen={false}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[14px] text-slate-900">
            {RSS_HUNTER_GROUPS.map((grp) => (
              <div
                key={grp.id}
                className="p-2.5 rounded-xl bg-white/65 border border-pink-200 space-y-1 min-w-0"
              >
                <div className="font-bold text-slate-900 break-words">{grp.label}</div>
                <div className="text-slate-700 break-words">{grp.urls.length} источников</div>
              </div>
            ))}
          </div>
        </CollapsibleSection>
      </div>

      {/* Error */}
      {digestError && (
        <div className="p-3 rounded-xl bg-rose-100/80 border border-rose-300 text-rose-900 font-semibold break-words">
          {digestError}
        </div>
      )}

      {/* Ranked TOP-5 Digest Result */}
      {digest && (
        <div className={`p-3.5 rounded-2xl ${GRADIENT_SURFACE} border border-pink-300 space-y-3 min-w-0`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-slate-900 flex items-center gap-2 min-w-0">
              <Flame size={17} className="text-orange-600 shrink-0" />
              <span className="break-words">
                Дайджест RSS Hunter · {digest.sliceTimeMsk}
              </span>
            </div>
            <button
              type="button"
              disabled={isLoadingDigest}
              onClick={() => void handleLoadTop5Digest(true)}
              className={`px-3 py-1.5 rounded-xl font-bold text-[14px] ${GRADIENT_BUTTON}`}
            >
              По всем 19 лентам
            </button>
          </div>

          {digest.warningNote && (
            <div className="p-2.5 rounded-xl bg-orange-100/75 border border-orange-300 text-slate-900 flex items-start gap-2 leading-snug">
              <AlertTriangle size={17} className="text-orange-600 shrink-0 mt-0.5" />
              <span className="break-words min-w-0">{digest.warningNote}</span>
            </div>
          )}

          {digest.stories.length === 0 ? (
            <div className="p-3 rounded-xl bg-white/70 border border-pink-200 text-slate-900 font-semibold">
              Нет данных RSS за выбранное окно. Попробуйте кнопку «По всем 19 лентам».
            </div>
          ) : (
            <div className="space-y-3">
              {digest.stories.map((st, idx) => (
                <div
                  key={`${st.link}_${idx}`}
                  className="p-3.5 rounded-2xl bg-white/75 border border-pink-300 space-y-2 min-w-0"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 min-w-0">
                    <div className="font-bold text-slate-900 leading-snug break-words min-w-0 flex-1">
                      {idx + 1}. {st.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <span className="px-2.5 py-1 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-bold text-[14px]">
                        {st.viralScore}/100
                      </span>
                      <span className="px-2.5 py-1 rounded-xl bg-sky-100/80 border border-sky-300 text-slate-900 font-semibold text-[14px]">
                        {st.pubDateMsk}
                      </span>
                    </div>
                  </div>

                  {st.editorialSummary && (
                    <p className="text-slate-900 leading-relaxed break-words">{st.editorialSummary}</p>
                  )}

                  <div className="grid grid-cols-1 gap-1.5 text-slate-900">
                    {st.whatToShow && (
                      <div className="break-words">
                        <strong>Что показать:</strong> {st.whatToShow}
                      </div>
                    )}
                    {st.whyShare && (
                      <div className="break-words">
                        <strong>Почему перешлют:</strong> {st.whyShare}
                      </div>
                    )}
                    <div className="break-words">
                      <strong>Сигнал:</strong> {st.signalLabel}
                    </div>
                    {st.discussionHook && (
                      <div className="break-words">
                        <strong>В эфир:</strong> {st.discussionHook}
                      </div>
                    )}
                    {st.coverIdea && (
                      <div className="break-words">
                        <strong>Обложка:</strong> {st.coverIdea}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {st.link && (
                      <a
                        href={st.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-xl bg-sky-100/85 border border-sky-300 text-slate-900 font-semibold inline-flex items-center gap-1.5 hover:bg-sky-200/80"
                      >
                        <ExternalLink size={14} className="shrink-0" />
                        <span>Оригинал</span>
                      </a>
                    )}
                    {st.videoLinks.length > 0 && (
                      <a
                        href={st.videoLinks[0]}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-xl bg-orange-100/85 border border-orange-300 text-slate-900 font-semibold inline-flex items-center gap-1.5 hover:bg-orange-200/80"
                      >
                        <Video size={14} className="shrink-0" />
                        <span>Видео</span>
                      </a>
                    )}
                    {st.discussionUrl && (
                      <a
                        href={st.discussionUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-xl bg-pink-100/85 border border-pink-300 text-slate-900 font-semibold inline-flex items-center gap-1.5 hover:bg-pink-200/80"
                      >
                        <MessageSquare size={14} className="shrink-0" />
                        <span>Обсуждение</span>
                      </a>
                    )}
                    <span className="text-slate-700 font-medium break-words">
                      {st.feedTitle}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {digest.openingPick && (
            <div className="p-3 rounded-xl bg-white/80 border border-pink-300 text-slate-900 break-words leading-snug">
              <strong>Открывающая тема:</strong> {digest.openingPick.title} — {digest.openingPick.reason}
            </div>
          )}

          <div className="text-[14px] text-slate-800 flex flex-wrap gap-x-3 gap-y-1 break-words border-t border-pink-200 pt-2">
            <span>Окно: {digest.windowLabel}</span>
            <span>Лент ответило: {digest.respondedFeeds}/{digest.totalFeeds}</span>
            {digest.notModifiedCount > 0 && <span>Из кэша 304: {digest.notModifiedCount}</span>}
            <span>Записей: {digest.totalFetched}</span>
            <span>Уникальных событий: {digest.uniqueEvents}</span>
            {digest.unavailableFeeds.length > 0 && (
              <span className="text-rose-800 font-semibold">
                Недоступно источников: {digest.unavailableFeeds.length}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
