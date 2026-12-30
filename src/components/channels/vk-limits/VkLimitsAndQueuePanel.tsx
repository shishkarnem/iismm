import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  Save,
  Settings2,
  Trash2
} from 'lucide-react';

interface VkPolicy {
  groupPostsPerDay: number;
  groupPostsPerHour: number;
  groupMinPostIntervalMin: number;
  userPostsPerDay: number;
  userPostsPerHour: number;
  userMinPostIntervalMin: number;
  videosPerDay: number;
  videosPerHour: number;
  minVideoIntervalMin: number;
  photosPerDay: number;
  photosPerHour: number;
  docsPerDay: number;
  docsPerHour: number;
  storiesPerDay?: number;
  storiesPerHour?: number;
  tokenMinPostIntervalSec: number;
  multiTargetStaggerMin: number;
  multiTargetJitterSec: number;
  reuseMediaAcrossTargets: boolean;
}

interface VkTokenCooldownView {
  active: boolean;
  untilMs?: number;
  untilLabel?: string;
  reasonCode?: string;
  reasonText?: string;
}

interface VkTargetLimitStatus {
  targetId: string;
  targetOwnerId: string;
  name: string;
  targetType: 'user' | 'group';
  isOwn: boolean;
  ownerName: string;
  limits: {
    postsPerDay: number;
    postsPerHour: number;
    videosPerDay: number;
    videosPerHour: number;
    photosPerDay: number;
    photosPerHour: number;
    storiesPerDay?: number;
    storiesPerHour?: number;
  };
  usage: {
    postsLastHour: number;
    postsLastDay: number;
    videosLastHour: number;
    videosLastDay: number;
    photosLastHour: number;
    photosLastDay: number;
    storiesLastHour?: number;
    storiesLastDay?: number;
    queuedJobs: number;
  };
  isLimitedNow: boolean;
  limitNote: string;
  tokenCooldownLabel?: string;
  nextPostSlotLabel: string;
}

interface VkDeferredJobView {
  id: string;
  targetId: string;
  targetName: string;
  targetType: 'user' | 'group';
  source: string;
  textPreview: string;
  photosCount: number;
  videosCount: number;
  docsCount: number;
  reasonText: string;
  scheduledForLabel: string;
  status: 'queued' | 'processing' | 'done' | 'failed' | 'cancelled';
  lastError: string;
  postUrl: string;
}

function sourceRu(src: string): string {
  switch (src) {
    case 'crosspost':
      return 'Автокросспостинг TG → ВК';
    case 'parser':
      return 'Парсер';
    case 'rss':
      return 'RSS-лента';
    case 'scenario':
      return 'Сценарий';
    default:
      return 'Редактор постов';
  }
}

function statusRu(status: VkDeferredJobView['status']): string {
  switch (status) {
    case 'queued':
      return 'Ожидает слота';
    case 'processing':
      return 'Публикуется';
    case 'done':
      return 'Опубликовано';
    case 'failed':
      return 'Ошибка';
    case 'cancelled':
      return 'Отменено';
    default:
      return status;
  }
}

function pct(used: number, max: number): number {
  if (!max || max <= 0) return 0;
  return Math.min(100, Math.round((used / max) * 100));
}

export const VkLimitsAndQueuePanel: React.FC<{ userId: string }> = ({ userId }) => {
  const [expanded, setExpanded] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [policy, setPolicy] = useState<VkPolicy | null>(null);
  const [draftPolicy, setDraftPolicy] = useState<VkPolicy | null>(null);
  const [targets, setTargets] = useState<VkTargetLimitStatus[]>([]);
  const [queue, setQueue] = useState<VkDeferredJobView[]>([]);
  const [activeQueueCount, setActiveQueueCount] = useState(0);
  const [tokenCooldown, setTokenCooldown] = useState<VkTokenCooldownView | null>(null);

  const loadOverview = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/vk/limits/overview?userId=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось загрузить лимиты ВКонтакте');
      }
      setPolicy(data.policy || null);
      setDraftPolicy(data.policy || null);
      setTargets(Array.isArray(data.targets) ? data.targets : []);
      setQueue(Array.isArray(data.queue) ? data.queue : []);
      setActiveQueueCount(Number(data.activeQueueCount || 0));
      setTokenCooldown(data.tokenCooldown || null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка загрузки лимитов ВКонтакте');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSavePolicy = async () => {
    if (!draftPolicy) return;
    setSaving(true);
    setNotice('');
    setErrorMsg('');
    try {
      const res = await fetch('/api/vk/limits/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId
        },
        body: JSON.stringify({ userId, policy: draftPolicy })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Не удалось сохранить лимиты');
      setPolicy(data.policy);
      setDraftPolicy(data.policy);
      setNotice('Безопасные лимиты ВКонтакте сохранены.');
      void loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка сохранения лимитов');
    } finally {
      setSaving(false);
    }
  };

  const handleJobAction = async (jobId: string, action: 'cancel' | 'retry-now') => {
    setBusyJobId(jobId);
    setNotice('');
    setErrorMsg('');
    try {
      const res = await fetch(`/api/vk/limits/queue/${encodeURIComponent(jobId)}/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId
        },
        body: JSON.stringify({ userId })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Не удалось выполнить действие');
      setNotice(
        action === 'cancel'
          ? 'Перенесённая публикация отменена.'
          : 'Публикация поставлена в ближайший цикл отправки.'
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка управления очередью');
    } finally {
      setBusyJobId(null);
    }
  };

  const [runningReady, setRunningReady] = useState(false);

  const handleRunReady = async () => {
    setRunningReady(true);
    setNotice('');
    setErrorMsg('');
    try {
      const res = await fetch('/api/vk/limits/queue/run-ready', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId
        },
        body: JSON.stringify({ userId })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Не удалось запустить готовые публикации');
      setNotice(
        data.triggered > 0
          ? `Запущено из очереди: ${data.triggered}, опубликовано: ${data.processed ?? 0}.`
          : 'Готовых публикаций в очереди пока нет.'
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка запуска очереди');
    } finally {
      setRunningReady(false);
    }
  };

  const limitedCount = targets.filter((t) => t.isLimitedNow).length;

  return (
    <div className="pt-2 border-t border-pink-300/60 space-y-2.5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="px-3.5 py-2 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-extrabold inline-flex flex-wrap items-center gap-2 cursor-pointer"
        >
          <Clock className="w-4 h-4 text-orange-600 shrink-0" />
          <span>Лимиты и переносы ВК</span>
          {activeQueueCount > 0 && (
            <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-extrabold">
              В очереди: {activeQueueCount}
            </span>
          )}
          {(limitedCount > 0 || tokenCooldown?.active) && (
            <span className="px-2 py-0.5 rounded-lg bg-orange-100 border border-orange-300 text-orange-900 text-[14px] font-bold">
              {tokenCooldown?.active ? `Пауза аккаунта` : `Пауза: ${limitedCount}`}
            </span>
          )}
          {expanded ? (
            <ChevronUp className="w-4 h-4 text-pink-600 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-pink-600 shrink-0" />
          )}
        </button>

        {expanded && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className="px-3 py-1.5 rounded-xl bg-white/85 hover:bg-white border border-sky-300 text-slate-900 text-[14px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings2 className="w-4 h-4 text-sky-600" />
              <span>{showSettings ? 'Скрыть настройки' : 'Настроить лимиты'}</span>
            </button>
            <button
              type="button"
              disabled={runningReady || activeQueueCount === 0}
              onClick={() => void handleRunReady()}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 disabled:opacity-50 text-white text-[14px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {runningReady ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              <span>Запустить готовые</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadOverview()}
              className="px-3 py-1.5 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 text-pink-600 ${loading ? 'animate-spin' : ''}`} />
              <span>Обновить</span>
            </button>
          </div>
        )}
      </div>

      {/* Prominent banner even when collapsed if posts were rescheduled or token is cooled down */}
      {tokenCooldown?.active && (
        <div className="p-3 rounded-xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 to-orange-100/75 border border-orange-400 text-[14px] text-slate-900 font-semibold flex items-start gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
          <span className="break-words">
            {tokenCooldown.reasonText || 'Аккаунт ВКонтакте временно на паузе из-за ограничений API.'}{' '}
            {tokenCooldown.untilLabel ? `Следующая отправка после ${tokenCooldown.untilLabel}.` : ''}
          </span>
        </div>
      )}
      {!expanded && !tokenCooldown?.active && (activeQueueCount > 0 || limitedCount > 0) && (
        <div className="p-3 rounded-xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-orange-300 text-[14px] text-slate-900 font-semibold flex items-start gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
          <span className="break-words">
            {activeQueueCount > 0
              ? `В очереди переносов ВК сейчас ${activeQueueCount} публикаций из-за временных лимитов. Уведомления о переносе отправляются в личные сообщения Telegram.`
              : `На ${limitedCount} площадках ВК сейчас активна защитная пауза по лимитам.`}
          </span>
        </div>
      )}

      {expanded && (
        <div className="space-y-3 min-w-0">
          {notice && (
            <div className="p-3 rounded-xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 border border-sky-300 text-[14px] font-bold text-slate-900 break-words">
              {notice}
            </div>
          )}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-white/85 border border-rose-300 text-[14px] font-bold text-rose-900 break-words">
              {errorMsg}
            </div>
          )}

          {/* Settings editor */}
          {showSettings && draftPolicy && (
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-50/80 via-pink-50/80 via-orange-50/80 to-sky-50/80 border border-pink-300 space-y-3">
              <div className="text-[15px] font-extrabold text-slate-900">
                Безопасные лимиты ВКонтакте (при превышении — автоматический перенос и уведомление в личку)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-[14px]">
                {[
                  { key: 'groupPostsPerDay', label: 'Посты в сообщество / сутки' },
                  { key: 'groupPostsPerHour', label: 'Посты в сообщество / час' },
                  { key: 'groupMinPostIntervalMin', label: 'Пауза в сообществе (мин.)' },
                  { key: 'userPostsPerDay', label: 'Посты на личной / сутки' },
                  { key: 'userPostsPerHour', label: 'Посты на личной / час' },
                  { key: 'userMinPostIntervalMin', label: 'Пауза на личной (мин.)' },
                  { key: 'videosPerDay', label: 'Видео и клипы / сутки' },
                  { key: 'videosPerHour', label: 'Видео и клипы / час' },
                  { key: 'minVideoIntervalMin', label: 'Пауза между видео (мин.)' },
                  { key: 'photosPerDay', label: 'Фото / сутки' },
                  { key: 'photosPerHour', label: 'Фото / час' },
                  { key: 'storiesPerDay', label: 'Истории / сутки' },
                  { key: 'storiesPerHour', label: 'Истории / час' },
                  { key: 'docsPerDay', label: 'Документы / сутки' },
                  { key: 'tokenMinPostIntervalSec', label: 'Пауза между постами аккаунта (сек.)' },
                  { key: 'multiTargetStaggerMin', label: 'Сдвиг между группами (мин.)' },
                  { key: 'multiTargetJitterSec', label: 'Случайный разброс сдвига (сек.)' }
                ].map((f) => (
                  <label key={f.key} className="block space-y-1 min-w-0">
                    <span className="font-bold text-slate-800 block break-words">{f.label}</span>
                    <input
                      type="number"
                      min={f.key === 'multiTargetJitterSec' ? 0 : 1}
                      value={(draftPolicy as any)[f.key] ?? 0}
                      onChange={(e) =>
                        setDraftPolicy((prev) =>
                          prev ? { ...prev, [f.key]: Number(e.target.value) } : prev
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
                    />
                  </label>
                ))}
              </div>
              <label className="flex items-start gap-2.5 text-[14px] text-slate-900 font-semibold cursor-pointer min-w-0">
                <input
                  type="checkbox"
                  checked={draftPolicy.reuseMediaAcrossTargets !== false}
                  onChange={(e) =>
                    setDraftPolicy((prev) =>
                      prev ? { ...prev, reuseMediaAcrossTargets: e.target.checked } : prev
                    )
                  }
                  className="mt-1 h-4 w-4 accent-pink-500 shrink-0"
                />
                <span className="break-words">
                  Переиспользовать загруженные видео, фото и документы при отправке в несколько групп и личку с одного аккаунта (экономит лимит загрузок ВК)
                </span>
              </label>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSavePolicy()}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 disabled:opacity-55 text-white text-[14px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>Сохранить лимиты</span>
              </button>
            </div>
          )}

          {/* Policy summary */}
          {policy && (
            <div className="p-3 rounded-xl bg-white/60 border border-pink-200 text-[14px] text-slate-800 break-words">
              <strong className="text-slate-900">Текущие пороги безопасности:</strong>{' '}
              сообщества — до {policy.groupPostsPerDay} постов/сутки ({policy.groupPostsPerHour}/час, пауза {policy.groupMinPostIntervalMin} мин.);
              личная страница — до {policy.userPostsPerDay}/сутки ({policy.userPostsPerHour}/час, пауза {policy.userMinPostIntervalMin} мин.);
              видео/клипы — до {policy.videosPerDay}/сутки ({policy.videosPerHour}/час, пауза {policy.minVideoIntervalMin} мин.);
              фото — до {policy.photosPerHour}/час ({policy.photosPerDay}/сутки);
              истории — до {policy.storiesPerHour ?? 5}/час ({policy.storiesPerDay ?? 15}/сутки);
              общая пауза аккаунта — {policy.tokenMinPostIntervalSec ?? 90} сек.;
              сдвиг при мультипостинге — {policy.multiTargetStaggerMin ?? 2} мин. (+ до {policy.multiTargetJitterSec ?? 90} сек. случайно);
              повторное использование медиа — {policy.reuseMediaAcrossTargets !== false ? 'включено' : 'выключено'}.
            </div>
          )}

          {/* Deferred queue */}
          <div className="space-y-2 min-w-0">
            <div className="text-[14px] font-extrabold text-slate-900">
              Очередь перенесённых публикаций ВК ({queue.length})
            </div>
            {queue.length === 0 ? (
              <div className="p-3 rounded-xl bg-white/55 border border-pink-200 text-[14px] text-slate-700">
                Перенесённых публикаций пока нет — все лимиты свободны.
              </div>
            ) : (
              <div className="space-y-2">
                {queue.map((job) => (
                  <div
                    key={job.id}
                    className="p-3 rounded-2xl bg-gradient-to-r from-sky-50/80 via-pink-50/80 via-orange-50/80 to-sky-50/80 border border-pink-300 space-y-2 text-[14px] min-w-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white font-extrabold">
                          {statusRu(job.status)}
                        </span>
                        <span className="font-extrabold text-slate-900 break-words">
                          {job.targetName}
                        </span>
                        <span className="text-slate-700 font-semibold">
                          ({sourceRu(job.source)})
                        </span>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-lg bg-white/85 border border-orange-300 text-slate-900 font-bold shrink-0">
                        {job.scheduledForLabel}
                      </span>
                    </div>

                    <div className="text-slate-800 break-words">
                      <strong>Причина переноса:</strong> {job.reasonText || 'Ограничение частоты ВКонтакте'}
                      {(job.photosCount > 0 || job.videosCount > 0) && (
                        <span>
                          {' '}· Вложения:{' '}
                          {[
                            job.photosCount > 0 ? `фото ${job.photosCount}` : '',
                            job.videosCount > 0 ? `видео ${job.videosCount}` : ''
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      )}
                    </div>

                    {job.textPreview && (
                      <div className="text-slate-700 break-words">«{job.textPreview}...»</div>
                    )}
                    {job.lastError && (
                      <div className="text-rose-800 font-semibold break-words">
                        Ошибка: {job.lastError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {job.postUrl && (
                        <a
                          href={job.postUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-white/85 border border-sky-300 text-sky-700 font-bold"
                        >
                          <span>Открыть пост</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      {job.status === 'queued' && (
                        <>
                          <button
                            type="button"
                            disabled={busyJobId === job.id}
                            onClick={() => void handleJobAction(job.id, 'retry-now')}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-white/85 hover:bg-white border border-sky-300 text-slate-900 font-bold cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5 text-sky-600" />
                            <span>Попробовать сейчас</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyJobId === job.id}
                            onClick={() => void handleJobAction(job.id, 'cancel')}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-white/85 hover:bg-white border border-orange-300 text-orange-700 font-bold cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Отменить</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Per-target live usage meters */}
          {targets.length > 0 && (
            <div className="space-y-2 min-w-0">
              <div className="text-[14px] font-extrabold text-slate-900">
                Текущий расход квот по площадкам (за 1 ч / 24 ч)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {targets.slice(0, 12).map((t) => (
                  <div
                    key={t.targetId}
                    className="p-3 rounded-2xl bg-white/65 border border-pink-300 space-y-2 text-[14px] min-w-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-extrabold text-slate-900 break-words">{t.name}</span>
                      <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-100 via-pink-100 to-orange-100 border border-pink-300 text-slate-900 font-bold shrink-0">
                        {t.isLimitedNow ? `Слот: ${t.nextPostSlotLabel}` : 'Доступно'}
                      </span>
                    </div>

                    {[
                      {
                        label: `Посты: ${t.usage.postsLastDay}/${t.limits.postsPerDay} сут · ${t.usage.postsLastHour}/${t.limits.postsPerHour} ч`,
                        p: Math.max(pct(t.usage.postsLastDay, t.limits.postsPerDay), pct(t.usage.postsLastHour, t.limits.postsPerHour))
                      },
                      {
                        label: `Видео: ${t.usage.videosLastDay}/${t.limits.videosPerDay} сут · ${t.usage.videosLastHour}/${t.limits.videosPerHour} ч`,
                        p: Math.max(pct(t.usage.videosLastDay, t.limits.videosPerDay), pct(t.usage.videosLastHour, t.limits.videosPerHour))
                      },
                      {
                        label: `Фото: ${t.usage.photosLastHour}/${t.limits.photosPerHour} ч · ${t.usage.photosLastDay}/${t.limits.photosPerDay} сут`,
                        p: Math.max(pct(t.usage.photosLastHour, t.limits.photosPerHour), pct(t.usage.photosLastDay, t.limits.photosPerDay))
                      },
                      {
                        label: `Истории: ${t.usage.storiesLastDay ?? 0}/${t.limits.storiesPerDay ?? 15} сут · ${t.usage.storiesLastHour ?? 0}/${t.limits.storiesPerHour ?? 5} ч`,
                        p: Math.max(pct(t.usage.storiesLastDay ?? 0, t.limits.storiesPerDay ?? 15), pct(t.usage.storiesLastHour ?? 0, t.limits.storiesPerHour ?? 5))
                      }
                    ].map((bar) => (
                      <div key={bar.label} className="space-y-1">
                        <div className="text-slate-800 font-medium break-words">{bar.label}</div>
                        <div className="h-2 rounded-full bg-white/80 border border-pink-200 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500"
                            style={{ width: `${bar.p}%` }}
                          />
                        </div>
                      </div>
                    ))}

                    {t.tokenCooldownLabel && (
                      <div className="text-orange-900 font-bold break-words">{t.tokenCooldownLabel}</div>
                    )}
                    {t.limitNote && !t.tokenCooldownLabel && (
                      <div className="text-orange-800 font-semibold break-words">{t.limitNote}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
