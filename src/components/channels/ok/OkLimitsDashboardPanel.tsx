import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Gauge,
  Loader2,
  Play,
  RefreshCw,
  Save,
  Trash2,
  X
} from 'lucide-react';
import { OkDeferredJobView, OkLimitsPolicy, OkTargetLimitStatus } from './types';

export interface OkLimitsDashboardPanelProps {
  userId: string;
  isOpen?: boolean;
  onClose?: () => void;
  asModal?: boolean;
}

const DEFAULT_POLICY: OkLimitsPolicy = {
  groupPostsPerDay: 30,
  groupPostsPerHour: 5,
  groupMinPostIntervalMin: 12,
  userPostsPerDay: 15,
  userPostsPerHour: 3,
  userMinPostIntervalMin: 15,
  videosPerDay: 8,
  videosPerHour: 2,
  photosPerDay: 200,
  photosPerHour: 60,
  multiTargetStaggerMin: 2,
  multiTargetJitterSec: 60
};

export const OkLimitsDashboardPanel: React.FC<OkLimitsDashboardPanelProps> = ({
  userId,
  isOpen = true,
  onClose,
  asModal = false
}) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [policy, setPolicy] = useState<OkLimitsPolicy>(DEFAULT_POLICY);
  const [targets, setTargets] = useState<OkTargetLimitStatus[]>([]);
  const [jobs, setJobs] = useState<OkDeferredJobView[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/ok/limits/dashboard?userId=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) return;
      if (data.policy) setPolicy({ ...DEFAULT_POLICY, ...data.policy });
      setTargets(Array.isArray(data.targets) ? data.targets : []);
      setJobs(Array.isArray(data.jobs) ? data.jobs : []);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (isOpen) void loadDashboard();
  }, [isOpen, loadDashboard]);

  if (!isOpen) return null;

  const handleSavePolicy = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch('/api/ok/limits/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({ userId, policy })
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        if (data.policy) setPolicy(data.policy);
        setNotice('Лимиты Одноклассников сохранены.');
        await loadDashboard();
      } else {
        setNotice(data?.error || 'Не удалось сохранить лимиты.');
      }
    } catch {
      setNotice('Ошибка сети.');
    } finally {
      setSaving(false);
    }
  };

  const handleRunJob = async (id: string) => {
    setNotice(null);
    const res = await fetch(`/api/ok/limits/jobs/${encodeURIComponent(id)}/run`, {
      method: 'POST',
      headers: { 'x-user-id': userId }
    });
    const data = await res.json();
    setNotice(data?.ok ? 'Публикация выполнена!' : data?.error || 'Ошибка запуска задачи.');
    await loadDashboard();
  };

  const handleCancelJob = async (id: string) => {
    await fetch(`/api/ok/limits/jobs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'x-user-id': userId }
    });
    await loadDashboard();
  };

  const pct = (val: number, max: number) => Math.min(100, Math.round((val / Math.max(1, max)) * 100));

  const content = (
    <div className="space-y-3.5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Gauge className="w-5 h-5 text-pink-600 shrink-0" />
          <h4 className="text-[16px] font-extrabold text-slate-900 break-words">
            Лимиты и очередь Одноклассников
          </h4>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="h-9 px-3 rounded-xl bg-white/85 hover:bg-white border border-sky-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 text-sky-600 ${loading ? 'animate-spin' : ''}`} />
            <span>Обновить</span>
          </button>
          {asModal && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="w-9 h-9 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="p-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] font-bold text-slate-900 break-words">
          {notice}
        </div>
      )}

      {/* Collapsible policy editor */}
      <div className="rounded-2xl bg-white/65 border border-pink-300 overflow-hidden">
        <button
          type="button"
          onClick={() => setPolicyOpen((v) => !v)}
          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-[14px] font-extrabold text-slate-900 cursor-pointer"
        >
          <span>Настроить лимиты (группы, личка, фото, видео)</span>
          {policyOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
        </button>

        {policyOpen && (
          <div className="p-3.5 pt-2 border-t border-pink-200 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 text-[14px]">
              {(
                [
                  ['groupPostsPerDay', 'Группы: постов/день'],
                  ['groupPostsPerHour', 'Группы: постов/час'],
                  ['groupMinPostIntervalMin', 'Группы: пауза (мин)'],
                  ['userPostsPerDay', 'Личка: постов/день'],
                  ['userPostsPerHour', 'Личка: постов/час'],
                  ['userMinPostIntervalMin', 'Личка: пауза (мин)'],
                  ['videosPerDay', 'Видео в сутки'],
                  ['videosPerHour', 'Видео в час'],
                  ['photosPerHour', 'Фото в час'],
                  ['multiTargetStaggerMin', 'Сдвиг между целями (мин)'],
                  ['multiTargetJitterSec', 'Случайный сдвиг (сек)']
                ] as Array<[keyof OkLimitsPolicy, string]>
              ).map(([key, label]) => (
                <label key={key} className="space-y-1">
                  <span className="block font-semibold text-slate-800">{label}</span>
                  <input
                    type="number"
                    min={0}
                    value={policy[key]}
                    onChange={(e) => setPolicy((p) => ({ ...p, [key]: Number(e.target.value) || 0 }))}
                    className="w-full h-9 px-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                  />
                </label>
              ))}
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={handleSavePolicy}
              className="h-10 px-4 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>Сохранить лимиты</span>
            </button>
          </div>
        )}
      </div>

      {/* Per-target live usage bars */}
      {targets.length === 0 ? (
        <div className="p-4 rounded-2xl bg-white/65 border border-pink-200 text-[14px] text-slate-700 font-medium">
          Нет подключенных площадок Одноклассников.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 min-w-0">
          {targets.map((t) => (
            <div
              key={t.targetId}
              className="p-3 rounded-2xl bg-white/75 border border-pink-300 space-y-2 min-w-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="text-[14px] font-extrabold text-slate-900 break-words">
                  {t.targetName}
                </div>
                <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-100 via-pink-100 to-orange-100 border border-pink-300 text-[14px] font-bold text-slate-900">
                  {t.isOwn ? (t.targetType === 'group' ? 'Группа' : 'Личка') : `Команда: ${t.ownerName || ''}`}
                </span>
              </div>

              {(
                [
                  ['Посты / день', t.usage.postsLastDay, t.limits.postsPerDay],
                  ['Посты / час', t.usage.postsLastHour, t.limits.postsPerHour],
                  ['Видео / день', t.usage.videosLastDay, t.limits.videosPerDay],
                  ['Фото / час', t.usage.photosLastHour, t.limits.photosPerHour]
                ] as Array<[string, number, number]>
              ).map(([label, used, max]) => (
                <div key={label} className="space-y-1 text-[14px]">
                  <div className="flex justify-between font-semibold text-slate-800">
                    <span>{label}</span>
                    <span>
                      {used} / {max}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white border border-pink-200 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500"
                      style={{ width: `${pct(used, max)}%` }}
                    />
                  </div>
                </div>
              ))}

              <div className="text-[14px] font-semibold text-slate-700 flex flex-wrap items-center gap-1.5 pt-0.5">
                <Clock className="w-4 h-4 text-orange-600 shrink-0" />
                <span>
                  {t.isLimitedNow
                    ? `${t.limitNote} · след. окно: ${t.nextPostSlotLabel}`
                    : `Готово к публикации · в очереди: ${t.usage.queuedJobs}`}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Deferred queue */}
      <div className="space-y-2">
        <div className="text-[15px] font-extrabold text-slate-900">
          Очередь отложенных по лимитам ({jobs.length})
        </div>
        {jobs.length === 0 ? (
          <div className="p-3 rounded-2xl bg-white/60 border border-pink-200 text-[14px] text-slate-700">
            Очередь пуста — все публикации уходят сразу.
          </div>
        ) : (
          <div className="space-y-2">
            {jobs.map((j) => (
              <div
                key={j.id}
                className="p-3 rounded-2xl bg-white/75 border border-pink-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0"
              >
                <div className="min-w-0 space-y-1 text-[14px]">
                  <div className="font-extrabold text-slate-900 break-words">
                    {j.targetName} ·{' '}
                    <span className="text-pink-700">
                      {j.status === 'queued'
                        ? 'В очереди'
                        : j.status === 'done'
                        ? 'Опубликовано'
                        : j.status === 'cancelled'
                        ? 'Отменено'
                        : 'Ошибка'}
                    </span>
                  </div>
                  <div className="text-slate-700 break-words">
                    {j.textPreview || 'Без текста'} {j.mediaCount > 0 ? `(медиа: ${j.mediaCount})` : ''}
                  </div>
                  <div className="text-slate-600 break-words">
                    Слот: {j.scheduledForLabel} · {j.reasonText || j.lastError}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {j.postUrl && (
                    <a
                      href={j.postUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-3 rounded-xl bg-white border border-sky-300 text-sky-700 text-[14px] font-bold inline-flex items-center gap-1"
                    >
                      <span>Открыть</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {j.status === 'queued' && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleRunJob(j.id)}
                        className="h-9 px-3 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Опубликовать</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCancelJob(j.id)}
                        aria-label="Отменить задачу"
                        className="h-9 px-2.5 rounded-xl bg-white border border-orange-300 text-orange-600 inline-flex items-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  if (asModal) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-200/35 backdrop-blur-md"
        onClick={onClose}
      >
        <div
          className="w-full max-w-3xl max-h-[92vh] overflow-y-auto p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-lg"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="rounded-[22px] bg-gradient-to-r from-sky-100/92 via-pink-100/92 via-orange-100/92 via-pink-100/92 to-sky-100/92 backdrop-blur-xl p-4 sm:p-5">
            {content}
          </div>
        </div>
      </div>
    );
  }

  return content;
};
