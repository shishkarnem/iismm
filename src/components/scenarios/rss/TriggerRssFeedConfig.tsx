import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  HelpCircle,
  Loader2,
  Plus,
  RefreshCw,
  Rss,
  Trash2,
  Zap
} from 'lucide-react';
import {
  RSS_FINDING_INSTRUCTIONS,
  RSS_PRESET_FEEDS,
  normalizeRssTriggerConfig
} from '../../../shared/rssFeedPresets';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import { CollapsibleSection } from '../../ui-kit/CollapsibleSection';
import { ResponsiveActionBtn } from '../../ui-kit/ResponsiveActionBtn';
import { MarkdownRenderer } from '../../MarkdownRenderer';
import { RssPostPreviewModal, RssPreviewModalItem } from './RssPostPreviewModal';
import { RssPollerStatusPanel } from './RssPollerStatusPanel';
import { RssHunterPanel } from './RssHunterPanel';

interface TriggerRssFeedConfigProps {
  config: Record<string, any>;
  activeUserId: string;
  scenarioId?: string;
  scenarioEnabled?: boolean;
  scenarioCategory?: string;
  targetChannels?: string[];
  onToggleScenarioEnabled?: (scenarioId: string, nextEnabled: boolean) => Promise<boolean> | void;
  onUpdateConfig: (patch: Record<string, any>, immediateSave?: boolean) => void;
}

function formatRssPreviewDate(iso?: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

const WEEKDAY_LABELS: Array<{ day: number; label: string }> = [
  { day: 1, label: 'Пн' },
  { day: 2, label: 'Вт' },
  { day: 3, label: 'Ср' },
  { day: 4, label: 'Чт' },
  { day: 5, label: 'Пт' },
  { day: 6, label: 'Сб' },
  { day: 7, label: 'Вс' }
];

export const TriggerRssFeedConfig: React.FC<TriggerRssFeedConfigProps> = ({
  config,
  activeUserId,
  scenarioId,
  scenarioEnabled,
  scenarioCategory,
  targetChannels,
  onToggleScenarioEnabled,
  onUpdateConfig
}) => {
  const norm = normalizeRssTriggerConfig(config);
  const rawUrls: string[] = Array.isArray(config?.rssUrls)
    ? config.rssUrls
    : norm.urls.length > 0
    ? norm.urls
    : [''];

  const [newUrlInput, setNewUrlInput] = useState('');
  const [selectedPresetUrl, setSelectedPresetUrl] = useState<string>('');
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<any | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [modalPreviewItem, setModalPreviewItem] = useState<RssPreviewModalItem | null>(null);

  const commitUrls = (nextList: string[], immediate = true) => {
    const cleaned = nextList.map((u) => String(u || '').trim()).filter(Boolean);
    onUpdateConfig({ rssUrls: cleaned }, immediate);
  };

  const handleAddUrl = (candidateRaw?: string) => {
    const val = String(candidateRaw ?? newUrlInput).trim();
    if (!val || !/^https?:\/\//i.test(val)) {
      setPreviewError('Введите корректный адрес Rss-ленты, начиная с https:// или http://');
      return;
    }
    setPreviewError(null);
    const merged = Array.from(new Set([...rawUrls.filter(Boolean), val]));
    commitUrls(merged, true);
    if (!candidateRaw) setNewUrlInput('');
  };

  const handlePreviewFeed = async () => {
    setIsPreviewLoading(true);
    setPreviewError(null);
    try {
      const res = await fetch('/api/rss-trigger/preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': activeUserId
        },
        body: JSON.stringify({
          ...config,
          scenarioId,
          rssUrls: rawUrls.filter((u) => /^https?:\/\//i.test(String(u || '').trim()))
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Не удалось проверить Rss-источник');
      }
      setPreviewData(data);
      if (data?.error) setPreviewError(data.error);
    } catch (err: any) {
      setPreviewError(err?.message || 'Ошибка проверки Rss-ленты');
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const cronTimes = norm.customCronTimes && norm.customCronTimes.length > 0 ? norm.customCronTimes : ['09:00'];
  const cronDays = norm.customCronDays && norm.customCronDays.length > 0 ? norm.customCronDays : [1, 2, 3, 4, 5, 6, 7];
  const checkInterval = norm.checkIntervalMinutes || 5;

  return (
    <div className="space-y-4 pt-1 text-[14px] min-w-0">
      {/* Intro Banner */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 border border-pink-300 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Rss size={18} className="text-pink-600 shrink-0" />
            <span>
              Триггер «Внешняя Rss-лента» ·{' '}
              {norm.aiSelectBest ? '2 Иирки (нейро-отбор)' : '0 Иирок'}
              {norm.outputFormatMode === 'rich' ? ' · Rich' : ''}
            </span>
          </div>
          <span className="px-2.5 py-1 rounded-xl bg-white/85 border border-pink-300 font-bold text-pink-700 text-[14px]">
            Поддержка мульти-лент и дедупликации
          </span>
        </div>
        <p className="text-slate-800 leading-relaxed">
          Автоматически считывает новости, статьи, блоги и подборки по одной или нескольким Rss / Atom-ссылкам, сохраняет обложки в облако и передает полные материалы в рерайт или публикацию без повторов.
        </p>
      </div>

      {/* Collapsible Help Instructions */}
      <CollapsibleSection
        title="Где брать Rss-ссылки и как работает настройка"
        summary="4 подсказки по поиску фидов на любых сайтах"
        icon={<HelpCircle size={16} />}
        defaultOpen={false}
      >
        <ul className="space-y-2 text-[14px] text-slate-800 list-disc pl-5">
          {RSS_FINDING_INSTRUCTIONS.map((tip, idx) => (
            <li key={idx} className="leading-snug">
              {tip}
            </li>
          ))}
        </ul>
      </CollapsibleSection>

      {/* Preset Picker + Multiple RSS URLs */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 to-sky-50/85 border border-pink-300 space-y-3 min-w-0">
        <div className="font-bold text-slate-900 flex items-center gap-2">
          <Plus size={16} className="text-pink-600 shrink-0" />
          <span>Источники Rss ({rawUrls.filter(Boolean).length})</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-2 items-end">
          <GradientSelect
            label={`Добавить из ${RSS_PRESET_FEEDS.length} проверенных готовых Rss-источников`}
            value={selectedPresetUrl}
            searchable
            placeholder="Выберите готовую ленту (Habr, HNRSS, OpenAI, Lenta, NASA, N+1, РБК)"
            onChange={(val) => {
              setSelectedPresetUrl(val);
              if (val) handleAddUrl(val);
            }}
            options={[
              { value: '', label: 'Выбрать готовый источник...' },
              ...RSS_PRESET_FEEDS.map((f) => ({
                value: f.url,
                label: `${f.title}`,
                hint: `${f.category} · ${f.url}`
              }))
            ]}
          />
        </div>

        <div className="space-y-2">
          {rawUrls.map((urlVal, idx) => (
            <div key={idx} className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <span className="font-mono text-slate-700 font-bold w-6 text-center shrink-0">
                  #{idx + 1}
                </span>
                <input
                  type="url"
                  value={urlVal}
                  onChange={(e) => {
                    const copy = [...rawUrls];
                    copy[idx] = e.target.value;
                    onUpdateConfig({ rssUrls: copy }, false);
                  }}
                  onBlur={() => commitUrls(rawUrls, true)}
                  placeholder="https://site.ru/rss.xml"
                  className="flex-1 min-w-0 bg-white/90 border border-pink-300 rounded-xl px-3 py-2 text-[14px] text-slate-900 font-mono"
                />
              </div>
              <ResponsiveActionBtn
                variant="danger"
                showLabelFrom="never"
                icon={<Trash2 size={15} />}
                label="Удалить ссылку"
                onClick={() => {
                  const next = rawUrls.filter((_, i) => i !== idx);
                  commitUrls(next, true);
                }}
              />
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          <input
            type="url"
            value={newUrlInput}
            onChange={(e) => setNewUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddUrl();
              }
            }}
            placeholder="Вставьте свою ссылку на Rss / Atom (https://...)"
            className="flex-1 min-w-0 bg-white/90 border border-pink-300 rounded-xl px-3.5 py-2 text-[14px] text-slate-900 font-mono"
          />
          <ResponsiveActionBtn
            variant="vivid"
            alwaysShowLabel
            icon={<Plus size={15} />}
            label="Добавить ссылку"
            onClick={() => handleAddUrl()}
          />
        </div>
      </div>

      {/* Mode Switcher: On Update vs Schedule */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 to-sky-50/85 border border-pink-300 space-y-3">
        <div className="font-bold text-slate-900 flex items-center gap-2">
          <Clock size={16} className="text-sky-600 shrink-0" />
          <span>Режим запуска триггера</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onUpdateConfig({ rssTriggerMode: 'on_update' }, true)}
            className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer ${
              norm.triggerMode === 'on_update'
                ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-white shadow-md'
                : 'bg-white/85 text-slate-900 border-pink-300 hover:bg-white'
            }`}
          >
            <div className="font-bold text-[14px] flex items-center gap-1.5">
              <Zap size={15} className="shrink-0" />
              <span>По обновлению (авто)</span>
            </div>
            <div className={`text-[14px] mt-0.5 ${norm.triggerMode === 'on_update' ? 'text-white/95' : 'text-slate-700'}`}>
              Поллер проверяет ленты каждые {checkInterval} мин. и запускает при новой записи
            </div>
          </button>

          <button
            type="button"
            onClick={() => onUpdateConfig({ rssTriggerMode: 'schedule' }, true)}
            className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer ${
              norm.triggerMode === 'schedule'
                ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-white shadow-md'
                : 'bg-white/85 text-slate-900 border-pink-300 hover:bg-white'
            }`}
          >
            <div className="font-bold text-[14px] flex items-center gap-1.5">
              <Clock size={15} className="shrink-0" />
              <span>Строго по расписанию</span>
            </div>
            <div className={`text-[14px] mt-0.5 ${norm.triggerMode === 'schedule' ? 'text-white/95' : 'text-slate-700'}`}>
              Забор свежих новостей по выбранным дням и часам Мск
            </div>
          </button>
        </div>

        {norm.triggerMode === 'on_update' && (
          <div className="p-3 rounded-xl bg-white/85 border border-pink-200 space-y-2">
            <span className="font-bold text-slate-800 block">
              Интервал автоматической проверки новых записей:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {[5, 10, 15, 30, 60].map((mins) => {
                const active = checkInterval === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => onUpdateConfig({ rssCheckIntervalMinutes: mins }, true)}
                    className={`px-3 py-1.5 rounded-xl font-bold text-[14px] border cursor-pointer transition-all ${
                      active
                        ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-white/60 shadow-xs'
                        : 'bg-white text-slate-800 border-pink-300 hover:bg-pink-50'
                    }`}
                  >
                    {mins} мин.
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {norm.triggerMode === 'schedule' && (
          <div className="p-3 rounded-xl bg-white/85 border border-pink-200 space-y-3">
            <div className="space-y-1.5">
              <span className="font-bold text-slate-800 block">Дни недели проверки (Мск):</span>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAY_LABELS.map((w) => {
                  const active = cronDays.includes(w.day);
                  return (
                    <button
                      key={w.day}
                      type="button"
                      onClick={() => {
                        const next = active
                          ? cronDays.filter((d) => d !== w.day)
                          : [...cronDays, w.day].sort((a, b) => a - b);
                        onUpdateConfig({ rssCronDays: next.length > 0 ? next : [1, 2, 3, 4, 5, 6, 7] }, true);
                      }}
                      className={`min-w-[40px] px-2.5 py-1.5 rounded-xl font-bold text-[14px] border cursor-pointer transition-all ${
                        active
                          ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-white/50'
                          : 'bg-white text-slate-700 border-pink-200 hover:bg-pink-50'
                      }`}
                    >
                      {w.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="font-bold text-slate-800 block">Время проверки (ЧЧ:ММ):</span>
              <div className="flex flex-wrap items-center gap-2">
                {cronTimes.map((tStr, idx) => (
                  <div key={idx} className="flex items-center gap-1">
                    <input
                      type="time"
                      value={tStr}
                      onChange={(e) => {
                        const copy = [...cronTimes];
                        copy[idx] = e.target.value || '09:00';
                        onUpdateConfig({ rssCronTimes: copy }, true);
                      }}
                      className="bg-white border border-pink-300 rounded-xl px-2.5 py-1.5 text-[14px] font-bold text-slate-900"
                    />
                    {cronTimes.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateConfig(
                            { rssCronTimes: cronTimes.filter((_, i) => i !== idx) },
                            true
                          )
                        }
                        className="p-1.5 rounded-lg bg-rose-100 text-rose-700 cursor-pointer"
                        title="Удалить время"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))}
                {cronTimes.length < 6 && (
                  <ResponsiveActionBtn
                    variant="outline"
                    icon={<Plus size={14} />}
                    label="Добавить время"
                    onClick={() =>
                      onUpdateConfig({ rssCronTimes: [...cronTimes, '18:00'] }, true)
                    }
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Poller Status, Comparison Diagnostics & Reset History */}
      <RssPollerStatusPanel
        scenarioId={scenarioId}
        activeUserId={activeUserId}
        scenarioEnabled={scenarioEnabled}
        config={config}
        onToggleScenarioEnabled={onToggleScenarioEnabled}
        onResetComplete={() => {
          if (previewData) {
            void handlePreviewFeed();
          }
        }}
      />

      {/* AI Best-Article Selection (2 Iirky) */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 to-sky-50/85 border border-pink-300 space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-slate-900 flex items-center gap-2">
            <Zap size={16} className="text-pink-600 shrink-0" />
            <span>Нейро-отбор лучшей статьи из ленты</span>
          </span>
          <span className="px-2.5 py-1 rounded-xl bg-white/90 border border-pink-300 font-bold text-pink-700 text-[14px]">
            {norm.aiSelectBest ? 'Включено · 2 Иирки' : 'Выключено · 0 Иирок'}
          </span>
        </div>

        <label className="flex items-start gap-3 p-3 rounded-xl bg-white/85 border border-pink-200 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(norm.aiSelectBest)}
            onChange={(e) => onUpdateConfig({ rssAiSelectBest: e.target.checked }, true)}
            className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
          />
          <span className="text-[14px] font-semibold text-slate-900 leading-snug">
            Нейросеть изучит свежие посты из всех выбранных лент и выберет одну самую интересную статью под тематику вашего канала (2 Иирки за отбор)
          </span>
        </label>

        <RssHunterPanel
          activeUserId={activeUserId}
          currentUrls={norm.urls}
          aiSelectMode={norm.aiSelectMode === 'viral_hunter' ? 'viral_hunter' : 'channel_match'}
          includeKeywords={norm.includeKeywords}
          excludeKeywords={norm.excludeKeywords}
          onUpdateConfig={onUpdateConfig}
        />

        {norm.aiSelectBest && (
          <div className="space-y-3 p-3 rounded-xl bg-white/85 border border-pink-200">
            {(scenarioCategory || (targetChannels && targetChannels.length > 0)) && (
              <div className="text-[14px] text-slate-700 break-words">
                Автоконтекст сценария:{' '}
                <strong className="text-slate-900">
                  {[
                    targetChannels && targetChannels.length > 0
                      ? `Каналы: ${targetChannels.join(', ')}`
                      : '',
                    scenarioCategory ? `Тематика: ${scenarioCategory}` : ''
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </strong>
              </div>
            )}

            <div>
              <label className="block font-semibold text-slate-800 mb-1">
                Тематика канала для отбора (если пусто — берется из настроек канала и сценария)
              </label>
              <input
                type="text"
                value={config?.rssAiTopic ?? norm.aiSelectChannelTopic ?? ''}
                onChange={(e) => onUpdateConfig({ rssAiTopic: e.target.value }, false)}
                onBlur={() =>
                  onUpdateConfig({ rssAiTopic: config?.rssAiTopic ?? '' }, true)
                }
                placeholder="Например: Ии-инструменты, наука, практические разборы для предпринимателей"
                className="w-full bg-white/95 border border-pink-300 rounded-xl px-3 py-2 text-[14px] text-slate-900"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">
                Пожелания к выбору статьи (необязательно)
              </label>
              <input
                type="text"
                value={config?.rssAiCriteria ?? norm.aiSelectCriteria ?? ''}
                onChange={(e) => onUpdateConfig({ rssAiCriteria: e.target.value }, false)}
                onBlur={() =>
                  onUpdateConfig({ rssAiCriteria: config?.rssAiCriteria ?? '' }, true)
                }
                placeholder="Выбирать кейсы, исследования и нестандартные открытия, избегать коротких заметок"
                className="w-full bg-white/95 border border-pink-300 rounded-xl px-3 py-2 text-[14px] text-slate-900"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-800">
                  Сколько последних постов изучать для выбора: {norm.aiSelectCandidatesLimit || 12} шт.
                </span>
                <span className="text-[14px] font-semibold text-pink-700">От 3 до 25 статей</span>
              </div>
              <input
                type="range"
                min={3}
                max={25}
                step={1}
                value={norm.aiSelectCandidatesLimit || 12}
                onChange={(e) =>
                  onUpdateConfig(
                    { rssAiCandidatesLimit: Math.min(25, Math.max(3, Number(e.target.value) || 12)) },
                    true
                  )
                }
                className="w-full accent-pink-500 cursor-pointer"
              />
            </div>

            <label className="flex items-start gap-3 p-3 rounded-xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 to-orange-50/85 border border-pink-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(norm.aiAllowOffTopic)}
                onChange={(e) => onUpdateConfig({ rssAiAllowOffTopic: e.target.checked }, true)}
                className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
              />
              <span className="text-[14px] font-semibold text-slate-900 leading-snug">
                Брать любые записи (даже не по теме) для адаптации нейросетью — если точных совпадений или свежих постов по фильтру нет, триггер подберёт лучшую запись из архива до 7 дней
              </span>
            </label>

            <div className="text-[14px] text-slate-700 leading-snug">
              Кнопка проверки примера ниже остается бесплатной (0 Иирок). При запуске сценария или тесте этого блока срабатывает нейроанализ и списываются 2 Иирки — только если найдены свежие записи.
            </div>
          </div>
        )}
      </div>

      {/* Batch Count Slider (1..30) + Digest Mode */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 to-sky-50/85 border border-pink-300 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-slate-900">
            {norm.aiSelectBest
              ? 'При включенном нейро-отборе в сценарий передается 1 лучшая выбранная статья'
              : `Сколько свежих записей брать за раз: ${norm.itemsCount} шт.`}
          </span>
          {!norm.aiSelectBest && (
            <span className="text-[14px] font-semibold text-pink-700">От 1 до 30 материалов</span>
          )}
        </div>

        {!norm.aiSelectBest && (
          <>
            <input
              type="range"
              min={1}
              max={30}
              step={1}
              value={norm.itemsCount}
              onChange={(e) =>
                onUpdateConfig({ rssItemsCount: Number(e.target.value) || 1 }, true)
              }
              className="w-full accent-pink-500 cursor-pointer"
            />

            <label className="flex items-start gap-3 p-3 rounded-xl bg-white/85 border border-pink-200 cursor-pointer">
              <input
                type="checkbox"
                checked={norm.digestCombine}
                onChange={(e) => onUpdateConfig({ rssDigestCombine: e.target.checked }, true)}
                className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
              />
              <span className="text-[14px] font-semibold text-slate-900 leading-snug">
                Объединять выбранные записи в один общий пост-дайджест (если выключено — каждая новая запись запустит свой отдельный прогон)
              </span>
            </label>
          </>
        )}
      </div>

      {/* Output Post Format Mode (auto -> v2, or forced v2 / Rich) */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 to-sky-50/85 border border-pink-300 space-y-2.5 min-w-0">
        <GradientSelect
          label="Формат поста на выходе из Rss"
          value={norm.outputFormatMode}
          onChange={(val) =>
            onUpdateConfig(
              { rssOutputFormat: val === 'rich' ? 'rich' : val === 'v2' ? 'v2' : 'auto' },
              true
            )
          }
          options={[
            {
              value: 'auto',
              label: 'Авто (по умолчанию v2 для Rss · 0 Иирок)',
              meta: 'Рекомендуется'
            },
            {
              value: 'v2',
              label: 'Принудительно v2 (Telegram Html · 0 Иирок)',
              meta: 'До 1024 / 4096'
            },
            {
              value: 'rich',
              label: 'Принудительно Rich (Markdown-статья · +1 Иирка без рерайта)',
              meta: 'Лонгрид'
            }
          ]}
        />
        <p className="text-[14px] text-slate-700 leading-snug">
          В режиме «Авто» материалы из Rss передаются в формате v2. При выборе «Принудительно Rich» без дальнейшего блока рерайта нейросеть оформит Rss-запись как Rich-статью за 1 Иирку (если далее стоит рерайт — он сразу напишет в Rich без доплаты).
        </p>
      </div>

      {/* Fields Extraction & Filters */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 to-sky-50/85 border border-pink-300 space-y-3">
        <div className="font-bold text-slate-900">Какие поля извлекать из Rss</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {[
            { key: 'title', label: 'Заголовок записи' },
            { key: 'description', label: 'Текст и описание' },
            { key: 'media', label: 'Картинки и видео' },
            { key: 'link', label: 'Ссылка на оригинал' },
            { key: 'pubDate', label: 'Дата публикации' },
            { key: 'authorCategory', label: 'Автор и рубрика' }
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white/85 border border-pink-200 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={Boolean((norm.fields as any)[item.key])}
                onChange={(e) =>
                  onUpdateConfig(
                    {
                      rssFields: {
                        ...norm.fields,
                        [item.key]: e.target.checked
                      }
                    },
                    true
                  )
                }
                className="w-4 h-4 rounded border-pink-300 text-pink-600 shrink-0"
              />
              <span className="font-semibold text-slate-900">{item.label}</span>
            </label>
          ))}
        </div>

        <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white/85 border border-pink-200 cursor-pointer">
          <input
            type="checkbox"
            checked={norm.reuploadMediaToCloud !== false}
            onChange={(e) => onUpdateConfig({ rssReuploadMedia: e.target.checked }, true)}
            className="w-4 h-4 mt-1 rounded border-pink-300 text-pink-600 shrink-0"
          />
          <span className="font-semibold text-slate-900 leading-snug">
            Переносить обложки и медиа на наш облачный сервер (надежная отправка в Telegram)
          </span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <GradientSelect
            label="Защита от повторов в Бд"
            value={norm.dedupScope}
            onChange={(val) => onUpdateConfig({ rssDedupScope: val }, true)}
            options={[
              { value: 'per_scenario', label: 'По этому сценарию (рекомендуется)' },
              { value: 'per_user', label: 'Глобально по всем вашим сценариям' },
              { value: 'none', label: 'Без защиты (брать любые записи)' }
            ]}
          />

          <div className="space-y-2">
            <label className="block font-bold text-slate-800">
              Период свежести записей:{' '}
              {norm.maxAgeHours <= 0
                ? 'Без ограничения'
                : norm.maxAgeHours < 24
                ? `за ${norm.maxAgeHours} ч.`
                : `за ${norm.maxAgeDays} дн. (${norm.maxAgeHours} ч.)`}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { hours: 6, days: 0, label: '6 ч.' },
                { hours: 12, days: 0, label: '12 ч.' },
                { hours: 24, days: 1, label: '1 день' },
                { hours: 48, days: 2, label: '2 дня' },
                { hours: 72, days: 3, label: '3 дня' },
                { hours: 120, days: 5, label: '5 дней' },
                { hours: 168, days: 7, label: '7 дней' },
                { hours: 0, days: 0, label: 'Любая дата' }
              ].map((opt) => {
                const active = norm.maxAgeHours === opt.hours;
                return (
                  <button
                    key={opt.hours}
                    type="button"
                    onClick={() =>
                      onUpdateConfig({ rssMaxAgeDays: opt.days, rssMaxAgeHours: opt.hours }, true)
                    }
                    className={`px-3 py-1.5 rounded-xl font-semibold text-[14px] border cursor-pointer transition-all ${
                      active
                        ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-white/60 shadow-xs'
                        : 'bg-white/85 text-slate-800 border-pink-300 hover:bg-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <GradientSelect
              label="Что делать с оригинальными медиа из Rss"
              value={norm.sourceMediaMode}
              onChange={(val) =>
                onUpdateConfig(
                  {
                    rssSourceMediaMode: val,
                    rssFields: {
                      ...norm.fields,
                      media: val !== 'remove_original'
                    }
                  },
                  true
                )
              }
              options={[
                { value: 'keep_original', label: 'Оставлять оригинальные медиа и в референсы' },
                { value: 'replace_with_generated', label: 'Заменять генерацией (оригиналы как референс)' },
                { value: 'remove_original', label: 'Убирать оригинальные медиа полностью' }
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold text-slate-800 mb-1">
              Фильтр: обязательные слова (через запятую)
            </label>
            <input
              type="text"
              value={config?.rssIncludeKeywords || ''}
              onChange={(e) => onUpdateConfig({ rssIncludeKeywords: e.target.value }, false)}
              onBlur={() =>
                onUpdateConfig({ rssIncludeKeywords: config?.rssIncludeKeywords || '' }, true)
              }
              placeholder="нейросеть, ии, обновление"
              className="w-full bg-white/90 border border-pink-300 rounded-xl px-3 py-2 text-[14px] text-slate-900"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-800 mb-1">
              Фильтр: стоп-слова (через запятую)
            </label>
            <input
              type="text"
              value={config?.rssExcludeKeywords || ''}
              onChange={(e) => onUpdateConfig({ rssExcludeKeywords: e.target.value }, false)}
              onBlur={() =>
                onUpdateConfig({ rssExcludeKeywords: config?.rssExcludeKeywords || '' }, true)
              }
              placeholder="реклама, erid, 18+"
              className="w-full bg-white/90 border border-pink-300 rounded-xl px-3 py-2 text-[14px] text-slate-900"
            />
          </div>
        </div>
      </div>

      {/* Live Preview Button & Output */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 to-sky-100/80 border border-pink-300 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="font-bold text-slate-900">
            Проверка фида в реальном времени
          </span>
          <ResponsiveActionBtn
            variant="vivid"
            alwaysShowLabel
            icon={
              isPreviewLoading ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <RefreshCw size={15} />
              )
            }
            label="Проверить Rss и показать пример поста"
            disabled={isPreviewLoading}
            onClick={handlePreviewFeed}
          />
        </div>

        {previewError && (
          <div className="p-3 rounded-xl bg-rose-100/85 border border-rose-300 text-rose-900 font-semibold">
            {previewError}
          </div>
        )}

        {previewData && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-slate-800">
              <CheckCircle2 size={16} className="text-pink-600 shrink-0" />
              <span>
                Загружено: <b>{previewData.totalFetched || 0}</b> ·{' '}
                {norm.maxAgeHours <= 0 ? 'за весь период' : norm.maxAgeHours < 24 ? `за последние ${norm.maxAgeHours} ч.` : `за последние ${norm.maxAgeDays} дн. (${norm.maxAgeHours} ч.)`}:{' '}
                <b>{previewData.freshMatchedCount ?? previewData.afterFilterCount ?? 0}</b>
                {scenarioId && (
                  <>
                    {' '}
                    · новых для запуска: <b>{previewData.unseenCount ?? 0}</b> · уже в истории:{' '}
                    <b>{previewData.seenCount ?? 0}</b>
                  </>
                )}
              </span>
            </div>

            {previewData.usedArchiveFallback && (
              <div className="p-3.5 rounded-2xl bg-orange-100/90 border border-orange-300 text-slate-900 flex items-start gap-2.5 leading-snug">
                <AlertTriangle size={18} className="text-orange-600 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-1 break-words">
                  <div className="font-bold">
                    За последние {norm.maxAgeDays} дн. в выбранной ленте нет ни одной подходящей записи (0 шт.).
                  </div>
                  <div>
                    {previewData.newestPubDateIso
                      ? `Самая свежая статья в этом источнике датирована ${formatRssPreviewDate(previewData.newestPubDateIso)} Мск.`
                      : 'Даты публикаций в ленте старше указанного порога.'}{' '}
                    Ниже показаны архивные записи только для примера структуры — рабочий запуск сценария их не возьмет. Для ежедневных постов добавьте ленту с регулярными обновлениями (например, «Наука и техника — все свежие за сутки (Lenta.ru)») или выберите период до 7 дней.
                  </div>
                </div>
              </div>
            )}

            {Array.isArray(previewData.feedsMeta) && previewData.feedsMeta.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {previewData.feedsMeta.map((fm: any, i: number) => (
                  <span
                    key={i}
                    className="px-2.5 py-1 rounded-xl bg-white/90 border border-pink-200 text-slate-800 font-medium text-[14px]"
                  >
                    {fm.title}: {fm.count} шт.
                  </span>
                ))}
              </div>
            )}

            {previewData.previewPost && (
              <div className="p-4 rounded-2xl bg-white/95 border border-pink-300 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900 min-w-0">
                    <Eye size={16} className="text-sky-600 shrink-0" />
                    <span className="break-words">
                      Пример собранного материала ({previewData.previewPost.rssItemsCount} зап. ·{' '}
                      {previewData.previewPost.detectedFormat === 'rich' ? 'Rich' : 'v2'}
                      {previewData.previewPost.pubDateIso
                        ? ` · от ${formatRssPreviewDate(previewData.previewPost.pubDateIso)} Мск`
                        : ''}
                      )
                    </span>
                  </div>
                  <ResponsiveActionBtn
                    variant="outline"
                    alwaysShowLabel
                    icon={<Eye size={14} />}
                    label="Открыть во весь экран"
                    onClick={() =>
                      setModalPreviewItem({
                        title: previewData.previewPost.title || 'Материал из Rss',
                        pubDateIso: previewData.previewPost.pubDateIso,
                        link: previewData.previewPost.sourceUrl,
                        feedTitle: previewData.previewPost.rssFeedTitle,
                        imageUrl: previewData.previewPost.imageUrl,
                        mediaUrls: previewData.previewPost.imageUrls,
                        fullText: previewData.previewPost.parsedText || previewData.previewPost.text || '',
                        formattedText: previewData.previewPost.text || '',
                        detectedFormat: previewData.previewPost.detectedFormat === 'rich' ? 'rich' : 'v2'
                      })
                    }
                  />
                </div>
                <div className="max-h-80 overflow-y-auto pr-1">
                  <MarkdownRenderer
                    content={String(previewData.previewPost.text || previewData.previewPost.parsedText || '')}
                    format={previewData.previewPost.detectedFormat === 'rich' ? 'rich' : 'v2'}
                    attachmentType={
                      previewData.previewPost.attachmentType && previewData.previewPost.attachmentType !== 'none'
                        ? previewData.previewPost.attachmentType
                        : undefined
                    }
                    attachmentUrl={previewData.previewPost.imageUrl || undefined}
                    attachmentUrls={previewData.previewPost.imageUrls || undefined}
                  />
                </div>
              </div>
            )}

            {Array.isArray(previewData.sampleItems) && previewData.sampleItems.length > 0 && (
              <div className="space-y-2">
                <div className="font-bold text-slate-900">
                  {previewData.usedArchiveFallback
                    ? 'Архивные записи ленты (старше фильтра свежести, показаны для примера):'
                    : 'Посты из ленты (нажмите на любой, чтобы открыть полный текст):'}
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {previewData.sampleItems.map((sample: any, idx: number) => {
                    const pubLabel = sample.pubDateIso
                      ? `${formatRssPreviewDate(sample.pubDateIso)} Мск`
                      : 'Без даты в ленте';
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setModalPreviewItem(sample)}
                        className="w-full text-left p-3 rounded-2xl bg-white/90 hover:bg-white border border-pink-300 transition-all cursor-pointer flex flex-col sm:flex-row sm:items-start justify-between gap-2.5"
                      >
                        <div className="min-w-0 space-y-1.5 flex-1">
                          <div className="font-bold text-slate-900 break-words leading-snug">
                            {sample.title}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[14px]">
                            <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-100 via-pink-100 to-orange-100 border border-pink-200 font-semibold text-slate-800">
                              Дата: {pubLabel}
                            </span>
                            {norm.maxAgeHours > 0 && (
                              <span
                                className={`px-2 py-0.5 rounded-lg border font-semibold ${
                                  sample.isFreshByAge
                                    ? 'bg-sky-100/90 border-sky-300 text-sky-900'
                                    : 'bg-orange-100/90 border-orange-300 text-orange-900'
                                }`}
                              >
                                {sample.isFreshByAge ? `За ${norm.maxAgeDays} дн.` : 'Архив'}
                              </span>
                            )}
                            {scenarioId && (
                              <span
                                className={`px-2 py-0.5 rounded-lg border font-semibold ${
                                  sample.isSeen
                                    ? 'bg-pink-100/80 border-pink-300 text-slate-700'
                                    : 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 border-transparent text-white'
                                }`}
                              >
                                {sample.isSeen ? 'Уже обработана' : 'Новая'}
                              </span>
                            )}
                          </div>
                          <div className="text-[14px] text-slate-700 line-clamp-2 break-words">
                            {sample.excerpt || sample.fullText}
                          </div>
                        </div>
                        <span className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-bold text-[14px] shrink-0 self-start">
                          Читать
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <RssPostPreviewModal item={modalPreviewItem} onClose={() => setModalPreviewItem(null)} />
    </div>
  );
};
