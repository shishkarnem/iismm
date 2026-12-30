import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  History,
  Loader2,
  Map as MapIcon,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2
} from 'lucide-react';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import { ExternalCrosspostPublisher } from './ExternalCrosspostPublisher';
import { PlatformChannelFormModal } from './PlatformChannelFormModal';
import {
  getJobStatusMeta,
  getPlatformMeta,
  getStatusBadgeMeta,
  PLATFORM_CATALOG,
  ROADMAP_WAVES,
  type CrosspostJobRecord,
  type CrosspostPlatform,
  type SafeCrosspostChannelView
} from './types';

interface ExternalPlatformsManagerProps {
  currentUser?: any;
}

type ManagerTab = 'channels' | 'publish' | 'jobs' | 'roadmap';

const TAB_OPTIONS: Array<{ value: ManagerTab; label: string }> = [
  { value: 'channels', label: 'Каналы и подключения' },
  { value: 'publish', label: 'Опубликовать пост' },
  { value: 'jobs', label: 'Журнал публикаций' },
  { value: 'roadmap', label: 'Дорожная карта (волны 2–4)' }
];

function formatDateRu(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export const ExternalPlatformsManager: React.FC<ExternalPlatformsManagerProps> = ({ currentUser }) => {
  const userId = String(currentUser?.id || '').trim();

  const [activeTab, setActiveTab] = useState<ManagerTab>('channels');
  const [channels, setChannels] = useState<SafeCrosspostChannelView[]>([]);
  const [jobs, setJobs] = useState<CrosspostJobRecord[]>([]);
  const [globalOkConfigured, setGlobalOkConfigured] = useState(false);
  const [loadingChannels, setLoadingChannels] = useState(false);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyChannelId, setBusyChannelId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<SafeCrosspostChannelView | null>(null);
  const [defaultPlatform, setDefaultPlatform] = useState<CrosspostPlatform>('discord');

  const fetchChannels = useCallback(async () => {
    if (!userId) return;
    setLoadingChannels(true);
    try {
      const res = await fetch('/api/crosspost/platforms/channels', {
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (data?.success) {
        setChannels(Array.isArray(data.channels) ? data.channels : []);
        setGlobalOkConfigured(Boolean(data.globalOkConfigured));
      } else {
        setBanner({ type: 'err', text: data?.error || 'Не удалось загрузить подключения' });
      }
    } catch {
      setBanner({ type: 'err', text: 'Ошибка сети при загрузке подключений' });
    } finally {
      setLoadingChannels(false);
    }
  }, [userId]);

  const fetchJobs = useCallback(async () => {
    if (!userId) return;
    setLoadingJobs(true);
    try {
      const res = await fetch('/api/crosspost/platforms/jobs?limit=60', {
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (data?.success) {
        setJobs(Array.isArray(data.jobs) ? data.jobs : []);
      }
    } catch {
      // Quietly handle transient job load failure
    } finally {
      setLoadingJobs(false);
    }
  }, [userId]);

  useEffect(() => {
    fetchChannels();
    fetchJobs();
  }, [fetchChannels, fetchJobs]);

  const openAddModal = (platform: CrosspostPlatform = 'discord') => {
    setEditingChannel(null);
    setDefaultPlatform(platform);
    setModalOpen(true);
  };

  const openEditModal = (ch: SafeCrosspostChannelView) => {
    setEditingChannel(ch);
    setDefaultPlatform(ch.platform);
    setModalOpen(true);
  };

  const handleTestChannel = async (ch: SafeCrosspostChannelView) => {
    setBusyChannelId(ch.id);
    setBanner(null);
    try {
      const res = await fetch(`/api/crosspost/platforms/channels/${encodeURIComponent(ch.id)}/test`, {
        method: 'POST',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setBanner({ type: 'err', text: data?.error || 'Ошибка проверки подключения' });
      } else {
        setBanner({ type: data.verified ? 'ok' : 'err', text: data.message || 'Проверка завершена' });
      }
      await fetchChannels();
    } catch {
      setBanner({ type: 'err', text: 'Ошибка сети при проверке подключения' });
    } finally {
      setBusyChannelId(null);
    }
  };

  const handleDeleteChannel = async (id: string) => {
    setBusyChannelId(id);
    setBanner(null);
    try {
      const res = await fetch(`/api/crosspost/platforms/channels/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setBanner({ type: 'err', text: data?.error || 'Ошибка удаления' });
      } else {
        setBanner({ type: 'ok', text: 'Подключение удалено' });
        setConfirmDeleteId(null);
      }
      await fetchChannels();
    } catch {
      setBanner({ type: 'err', text: 'Ошибка сети при удалении' });
    } finally {
      setBusyChannelId(null);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setRetryingJobId(jobId);
    setBanner(null);
    try {
      const res = await fetch(`/api/crosspost/platforms/jobs/${encodeURIComponent(jobId)}/retry`, {
        method: 'POST',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setBanner({ type: 'err', text: data?.error || 'Не удалось повторить отправку' });
      } else {
        setBanner({ type: data.outcome?.ok ? 'ok' : 'err', text: data.message || 'Повтор выполнен' });
      }
      await fetchJobs();
    } catch {
      setBanner({ type: 'err', text: 'Ошибка сети при повторе отправки' });
    } finally {
      setRetryingJobId(null);
    }
  };

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-xs text-[14px]">
      <div className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md rounded-[22.5px] p-4 sm:p-6 space-y-5">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 border-b border-pink-300/60 pb-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[14px] font-bold">
                Волна 1
              </span>
              <span className="px-3 py-1 rounded-xl bg-white/85 border border-pink-200 text-pink-800 text-[14px] font-bold">
                0 ₽ · Без платных API
              </span>
            </div>
            <h4 className="text-[18px] sm:text-[20px] font-bold text-slate-900 break-words">
              Внешние площадки (единый каркас кросспостинга)
            </h4>
            <p className="text-[14px] text-slate-800 leading-relaxed max-w-4xl">
              Подключайте <b>Discord</b>, <b>Одноклассники (OK.ru)</b>, <b>Pinterest</b>, собственный <b>API-агрегатор</b> и заранее сохраняйте шаблон для <b>MAX</b> (после оформления НПД/ИП/ООО). LinkedIn убран по вашему запросу, экспериментальный JWT не используется.
            </p>
          </div>

          <button
            type="button"
            onClick={() => openAddModal('discord')}
            className="w-full md:w-auto px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[14px] font-bold flex items-center justify-center gap-2 cursor-pointer shrink-0 shadow-sm hover:opacity-95"
          >
            <Plus className="w-4 h-4" />
            <span>Добавить канал</span>
          </button>
        </div>

        {/* Sub-tab Switcher: Mobile dropdown / Desktop wrap */}
        <div className="md:hidden">
          <GradientSelect
            label="Вкладка раздела"
            value={activeTab}
            onChange={(v) => setActiveTab(v as ManagerTab)}
            options={TAB_OPTIONS}
          />
        </div>

        <div className="hidden md:flex flex-wrap items-center gap-2">
          {TAB_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setActiveTab(opt.value)}
              className={`px-4 py-2 rounded-2xl text-[14px] font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === opt.value
                  ? 'bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white border-white/40'
                  : 'bg-white/85 text-slate-800 border-pink-200/80 hover:bg-white'
              }`}
            >
              {opt.value === 'channels' && <Plug className="w-4 h-4" />}
              {opt.value === 'publish' && <Send className="w-4 h-4" />}
              {opt.value === 'jobs' && <History className="w-4 h-4" />}
              {opt.value === 'roadmap' && <MapIcon className="w-4 h-4" />}
              <span>{opt.label}</span>
              {opt.value === 'channels' && channels.length > 0 && (
                <span className="px-1.5 rounded-lg bg-white/30 text-[14px]">{channels.length}</span>
              )}
            </button>
          ))}
        </div>

        {/* Banner Notification */}
        {banner && (
          <div
            className={`p-3.5 rounded-2xl border-2 text-[14px] font-semibold flex items-center justify-between gap-3 ${
              banner.type === 'ok'
                ? 'bg-sky-100/90 border-sky-300 text-sky-950'
                : 'bg-rose-100/90 border-rose-300 text-rose-950'
            }`}
          >
            <span className="break-words">{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="px-2.5 py-1 rounded-xl bg-white/80 text-slate-800 text-[14px] font-bold cursor-pointer shrink-0"
            >
              Скрыть
            </button>
          </div>
        )}

        {/* TAB 1: CHANNELS */}
        {activeTab === 'channels' && (
          <div className="space-y-5">
            {/* Quick-add ready cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {PLATFORM_CATALOG.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-2xl bg-white/75 border border-pink-200/80 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[16px] font-bold text-slate-900">{item.title}</span>
                    </div>
                    <span className="inline-block px-2.5 py-0.5 rounded-lg bg-gradient-to-r from-sky-200 via-pink-200 to-orange-200 text-[14px] font-bold text-slate-900">
                      {item.badge}
                    </span>
                    <p className="text-[14px] text-slate-700 leading-relaxed break-words">{item.requirements}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAddModal(item.id)}
                    className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[14px] font-bold cursor-pointer hover:opacity-95 transition-all"
                  >
                    {item.isFuture ? 'Сохранить на будущее' : 'Подключить'}
                  </button>
                </div>
              ))}
            </div>

            {/* Connected channels list */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="text-[16px] font-bold text-slate-900">
                  Подключённые каналы ({channels.length})
                </h5>
                <button
                  type="button"
                  onClick={fetchChannels}
                  disabled={loadingChannels}
                  className="px-3 py-1.5 rounded-xl bg-white/90 border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingChannels ? 'animate-spin' : ''}`} />
                  <span>Обновить</span>
                </button>
              </div>

              {loadingChannels && channels.length === 0 ? (
                <div className="p-6 rounded-2xl bg-white/70 border border-pink-200 flex items-center justify-center gap-2 text-slate-800 font-semibold">
                  <Loader2 className="w-5 h-5 animate-spin text-pink-600" />
                  <span>Загрузка подключений...</span>
                </div>
              ) : channels.length === 0 ? (
                <div className="p-5 rounded-2xl bg-white/70 border border-pink-200 text-slate-800 leading-relaxed">
                  Пока нет ни одного внешнего подключения. Выберите карточку выше (например, <b>Discord</b> — быстрее всего через Webhook) и нажмите «Подключить».
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {channels.map((ch) => {
                    const meta = getPlatformMeta(ch.platform);
                    const badge = getStatusBadgeMeta(ch.status);
                    const busy = busyChannelId === ch.id;
                    return (
                      <div
                        key={ch.id}
                        className="p-4 rounded-2xl bg-white/80 border-2 border-pink-200/80 space-y-3 flex flex-col justify-between"
                      >
                        <div className="space-y-2 min-w-0">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[16px] font-bold text-slate-900 break-words">{ch.name}</p>
                              <p className="text-[14px] text-slate-700 font-semibold">{meta.title}</p>
                            </div>
                            <span className={`px-2.5 py-1 rounded-xl border text-[14px] font-bold shrink-0 ${badge.className}`}>
                              {badge.label}
                            </span>
                          </div>

                          <div className="space-y-1 text-[14px] text-slate-700">
                            {ch.endpointHint && (
                              <p className="break-all">
                                Адрес: <span className="font-semibold text-slate-900">{ch.endpointHint}</span>
                              </p>
                            )}
                            {ch.hasSecret && (
                              <p className="flex items-center gap-1.5">
                                <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
                                <span className="break-all">Ключ зашифрован ({ch.secretHint || '••••'})</span>
                              </p>
                            )}
                            {ch.platform === 'aggregator' && Array.isArray(ch.config.aggregatorTargetPlatforms) && ch.config.aggregatorTargetPlatforms.length > 0 && (
                              <p className="break-words">
                                Площадки: <b>{ch.config.aggregatorTargetPlatforms.join(', ')}</b>
                              </p>
                            )}
                            {ch.lastCheckMessage && (
                              <p className="p-2.5 rounded-xl bg-white/80 border border-pink-200/70 text-slate-800 break-words">
                                {ch.lastCheckMessage}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-pink-200/60">
                          <button
                            type="button"
                            onClick={() => handleTestChannel(ch)}
                            disabled={busy}
                            className="px-3 py-1.5 rounded-xl bg-white/95 border border-sky-300 text-sky-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                            <span>Проверить</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditModal(ch)}
                            className="px-3 py-1.5 rounded-xl bg-white/95 border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                            <span>Изменить</span>
                          </button>

                          {confirmDeleteId === ch.id ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteChannel(ch.id)}
                                disabled={busy}
                                className="px-3 py-1.5 rounded-xl bg-rose-500 text-white text-[14px] font-bold cursor-pointer disabled:opacity-60"
                              >
                                Точно удалить
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-3 py-1.5 rounded-xl bg-white border border-pink-200 text-slate-800 text-[14px] font-bold cursor-pointer"
                              >
                                Отмена
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(ch.id)}
                              className="px-3 py-1.5 rounded-xl bg-white/95 border border-rose-300 text-rose-800 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                              <span>Удалить</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: PUBLISH */}
        {activeTab === 'publish' && (
          <ExternalCrosspostPublisher
            userId={userId}
            channels={channels}
            onPublished={fetchJobs}
            onOpenAddChannel={() => openAddModal('discord')}
          />
        )}

        {/* TAB 3: JOBS */}
        {activeTab === 'jobs' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-[16px] font-bold text-slate-900">
                История отправок ({jobs.length})
              </h5>
              <button
                type="button"
                onClick={fetchJobs}
                disabled={loadingJobs}
                className="px-3 py-1.5 rounded-xl bg-white/90 border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${loadingJobs ? 'animate-spin' : ''}`} />
                <span>Обновить</span>
              </button>
            </div>

            {loadingJobs && jobs.length === 0 ? (
              <div className="p-6 rounded-2xl bg-white/70 border border-pink-200 flex items-center justify-center gap-2 text-slate-800 font-semibold">
                <Loader2 className="w-5 h-5 animate-spin text-pink-600" />
                <span>Загрузка журнала...</span>
              </div>
            ) : jobs.length === 0 ? (
              <div className="p-5 rounded-2xl bg-white/70 border border-pink-200 text-slate-800">
                Публикаций через внешние API пока не было. Перейдите на вкладку «Опубликовать пост», чтобы сделать первую отправку.
              </div>
            ) : (
              <div className="space-y-3">
                {jobs.map((job) => {
                  const badge = getJobStatusMeta(job.status);
                  const meta = getPlatformMeta(job.platform);
                  return (
                    <div
                      key={job.id}
                      className="p-4 rounded-2xl bg-white/80 border border-pink-200/80 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 break-words">
                            {job.title || job.formattedText.slice(0, 80) || 'Публикация'}
                          </p>
                          <p className="text-[14px] text-slate-700 break-words">
                            {meta.title} · {job.channelName} · {formatDateRu(job.createdAt)} · Попыток: {job.attempts}
                          </p>
                        </div>
                        <span className={`px-2.5 py-1 rounded-xl border text-[14px] font-bold shrink-0 ${badge.className}`}>
                          {badge.label}
                        </span>
                      </div>

                      {job.errorText && (
                        <div className="p-2.5 rounded-xl bg-rose-50/90 border border-rose-300 text-rose-900 text-[14px] break-words">
                          {job.errorText}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {job.externalPostUrl && (
                          <a
                            href={job.externalPostUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-1.5 rounded-xl bg-white border border-sky-300 text-sky-900 text-[14px] font-bold flex items-center gap-1.5"
                          >
                            <span>Открыть пост</span>
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        )}
                        {job.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => handleRetryJob(job.id)}
                            disabled={retryingJobId === job.id}
                            className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            {retryingJobId === job.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <RotateCcw className="w-4 h-4" />
                            )}
                            <span>Повторить</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: ROADMAP */}
        {activeTab === 'roadmap' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ROADMAP_WAVES.map((item) => (
              <div
                key={item.wave}
                className="p-4 rounded-2xl bg-white/80 border border-pink-200/80 space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-lg bg-gradient-to-r from-sky-200 via-pink-200 to-orange-200 text-[14px] font-bold text-slate-900">
                  {item.wave}
                </span>
                <h5 className="text-[16px] font-bold text-slate-900 break-words">{item.title}</h5>
                <p className="text-[14px] font-semibold text-pink-800 break-words">{item.platforms}</p>
                <p className="text-[14px] text-slate-700 leading-relaxed break-words">
                  <b>Условия:</b> {item.access}. {item.note}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <PlatformChannelFormModal
        open={modalOpen}
        editingChannel={editingChannel}
        defaultPlatform={defaultPlatform}
        globalOkConfigured={globalOkConfigured}
        userId={userId}
        onClose={() => setModalOpen(false)}
        onSaved={(message, verified) => {
          setBanner({ type: verified ? 'ok' : 'err', text: message });
          fetchChannels();
        }}
      />
    </div>
  );
};
