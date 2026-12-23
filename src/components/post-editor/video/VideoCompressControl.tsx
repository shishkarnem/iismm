import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Copy, Check, Loader2, Minimize2, Link2, Zap } from 'lucide-react';
import { GradientSelect } from '../../ui-kit/GradientDropdown';

interface VideoCompressControlProps {
  videoUrl: string;
  userId?: string;
  onCompressedReady: (permanentUrl: string) => void;
}

interface JobSnapshot {
  jobId: string;
  status:
    | 'queued'
    | 'downloading'
    | 'uploading_original'
    | 'compressing'
    | 'uploading_permanent'
    | 'done'
    | 'failed';
  priority: boolean;
  priorityCost: number;
  queuePosition: number;
  queueLength: number;
  estimatedWaitSec: number;
  progressText: string;
  targetMb: number;
  result?: {
    permanentUrl: string;
    isPermanent: boolean;
    originalTempUrl: string;
    originalExpiresHuman: string;
    originalSizeBytes: number;
    compressedSizeBytes: number;
    durationSec: number;
  };
  error?: string;
}

interface TempLinkInfo {
  url: string;
  expiresHuman: string;
}

const TARGET_SIZE_OPTIONS = [
  { value: '18.5', label: 'До 19 МБ (Telegram)', sublabel: 'Постоянное хранение в базе' },
  { value: '15', label: 'До 15 МБ (Компактное)', sublabel: 'Быстрая отправка с запасом' },
  { value: '10', label: 'До 10 МБ (Лёгкое)', sublabel: 'Для мобильных сетей' },
  { value: '50', label: 'До 50 МБ (Временное S3)', sublabel: 'Хранится 60 минут' }
];

function formatMb(bytes: number): string {
  return `${(Math.max(0, bytes) / (1024 * 1024)).toFixed(1)} МБ`;
}

function formatWait(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `~${s} сек`;
  const min = Math.ceil(s / 60);
  return `~${min} мин`;
}

export const VideoCompressControl: React.FC<VideoCompressControlProps> = ({
  videoUrl,
  userId,
  onCompressedReady
}) => {
  const [targetMb, setTargetMb] = useState<string>('18.5');
  const [job, setJob] = useState<JobSnapshot | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isBoosting, setIsBoosting] = useState(false);
  const [isCreatingTempLink, setIsCreatingTempLink] = useState(false);
  const [tempLink, setTempLink] = useState<TempLinkInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string>('');
  const pollTimerRef = useRef<number | null>(null);
  const appliedJobRef = useRef<string>('');

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => stopPolling();
  }, [stopPolling]);

  const pollJob = useCallback(
    async (jobId: string) => {
      try {
        const res = await fetch(`/api/media/video/jobs/${encodeURIComponent(jobId)}`);
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok || !data?.job) {
          setErrorMsg(data?.error || 'Не удалось обновить статус сжатия.');
          return;
        }
        const nextJob: JobSnapshot = data.job;
        setJob(nextJob);

        if (nextJob.status === 'done') {
          if (nextJob.result?.permanentUrl && appliedJobRef.current !== nextJob.jobId) {
            appliedJobRef.current = nextJob.jobId;
            if (nextJob.result.isPermanent) {
              onCompressedReady(nextJob.result.permanentUrl);
            }
          }
          return;
        }

        if (nextJob.status === 'failed') {
          setErrorMsg(nextJob.error || 'Не удалось сжать видео.');
          return;
        }

        pollTimerRef.current = window.setTimeout(() => {
          void pollJob(jobId);
        }, 2500);
      } catch {
        pollTimerRef.current = window.setTimeout(() => {
          void pollJob(jobId);
        }, 4000);
      }
    },
    [onCompressedReady]
  );

  const handleStartCompress = async (priority = false) => {
    if (!videoUrl.trim()) return;
    stopPolling();
    setErrorMsg('');
    setIsSubmitting(true);

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (userId) headers['x-user-id'] = userId;

      const res = await fetch('/api/media/video/compress', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url: videoUrl.trim(),
          targetMb: Number(targetMb) || 18.5,
          priority,
          userId
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.job) {
        setErrorMsg(data?.error || 'Не удалось поставить видео в очередь сжатия.');
        return;
      }
      setJob(data.job);
      pollTimerRef.current = window.setTimeout(() => {
        void pollJob(data.job.jobId);
      }, 2000);
    } catch {
      setErrorMsg('Сетевая ошибка при запуске сжатия.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBoostJob = async () => {
    if (!job?.jobId) return;
    setErrorMsg('');
    setIsBoosting(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (userId) headers['x-user-id'] = userId;

      const res = await fetch(`/api/media/video/jobs/${encodeURIComponent(job.jobId)}/boost`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ userId })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.job) {
        setErrorMsg(data?.error || 'Не удалось ускорить очередь.');
        return;
      }
      setJob(data.job);
    } catch {
      setErrorMsg('Сетевая ошибка при ускорении очереди.');
    } finally {
      setIsBoosting(false);
    }
  };

  const handleCreateTempLink = async () => {
    if (!videoUrl.trim()) return;
    setErrorMsg('');
    setIsCreatingTempLink(true);
    try {
      const res = await fetch('/api/media/s3/temp-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: videoUrl.trim(), ttl: '1h' })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.url) {
        setErrorMsg(data?.error || 'Не удалось создать временную ссылку.');
        return;
      }
      setTempLink({
        url: data.url,
        expiresHuman: data.expiresHuman || 'через 1 час'
      });
    } catch {
      setErrorMsg('Сетевая ошибка при создании временной ссылки.');
    } finally {
      setIsCreatingTempLink(false);
    }
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const isActive =
    job !== null &&
    job.status !== 'done' &&
    job.status !== 'failed';

  return (
    <div className="w-full rounded-2xl p-3.5 border border-pink-300/90 bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[14px] font-semibold bg-gradient-to-r from-sky-600 via-pink-600 to-orange-600 bg-clip-text text-transparent">
          Сжатие видео и временная ссылка (60 мин)
        </div>
        <div className="text-[14px] text-slate-700">
          Бесплатно в очереди
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
        <div className="w-full sm:w-64">
          <GradientSelect
            value={targetMb}
            onChange={(val) => setTargetMb(val)}
            options={TARGET_SIZE_OPTIONS}
            placeholder="Выберите размер"
          />
        </div>

        <button
          type="button"
          disabled={isSubmitting || isActive}
          onClick={() => void handleStartCompress(false)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[14px] font-semibold text-white bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm hover:opacity-95 disabled:opacity-60 transition-opacity cursor-pointer"
        >
          {isSubmitting || isActive ? <Loader2 size={16} className="animate-spin shrink-0" /> : <Minimize2 size={16} className="shrink-0" />}
          <span>Сжать видео бесплатно</span>
        </button>

        <button
          type="button"
          disabled={isCreatingTempLink}
          onClick={() => void handleCreateTempLink()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[14px] font-medium text-slate-900 border border-pink-400 bg-white/80 hover:bg-white disabled:opacity-60 transition-colors cursor-pointer"
        >
          {isCreatingTempLink ? <Loader2 size={16} className="animate-spin shrink-0" /> : <Link2 size={16} className="shrink-0 text-pink-600" />}
          <span>Ссылка на 60 мин</span>
        </button>
      </div>

      {isActive && job && (
        <div className="rounded-xl p-3 border border-pink-300 bg-white/80 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[14px] text-slate-900 font-medium">
            <Loader2 size={16} className="animate-spin text-pink-600 shrink-0" />
            <span className="break-words">{job.progressText}</span>
          </div>

          {job.status === 'queued' && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[14px] text-slate-700">
              <div className="inline-flex flex-wrap items-center gap-2">
                <Clock size={16} className="text-orange-500 shrink-0" />
                <span>
                  Место в очереди: <b>{job.queuePosition}</b> из {job.queueLength} · ожидание {formatWait(job.estimatedWaitSec)}
                </span>
              </div>

              {!job.priority && (
                <button
                  type="button"
                  disabled={isBoosting}
                  onClick={() => void handleBoostJob()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-[14px] font-semibold text-white bg-gradient-to-r from-orange-500 via-pink-500 to-sky-500 hover:opacity-95 disabled:opacity-60 cursor-pointer"
                >
                  {isBoosting ? <Loader2 size={15} className="animate-spin shrink-0" /> : <Zap size={15} className="shrink-0" />}
                  <span>Ускорить за 10 ИИрок</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {job?.status === 'done' && job.result && (
        <div className="rounded-xl p-3 border border-pink-300 bg-white/85 space-y-2 text-[14px] text-slate-800">
          <div className="font-semibold bg-gradient-to-r from-sky-600 via-pink-600 to-orange-600 bg-clip-text text-transparent">
            Готово: {formatMb(job.result.originalSizeBytes)} → {formatMb(job.result.compressedSizeBytes)}
          </div>
          <div className="text-slate-700">
            {job.result.isPermanent
              ? 'Сжатая копия до 19 МБ сохранена постоянно и подставлена в пост.'
              : 'Сжатая копия больше 19 МБ сохранена во временное хранилище на 60 минут.'}
          </div>

          {!job.result.isPermanent && job.result.permanentUrl && (
            <div className="flex flex-wrap items-center gap-2 break-all">
              <a
                href={job.result.permanentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-sky-700 hover:text-pink-700 break-all"
              >
                {job.result.permanentUrl}
              </a>
              <button
                type="button"
                onClick={() => void handleCopy('compressed', job.result!.permanentUrl)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-pink-300 bg-white text-[14px] text-slate-800 cursor-pointer"
              >
                {copiedKey === 'compressed' ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedKey === 'compressed' ? 'Скопировано' : 'Копировать'}</span>
              </button>
            </div>
          )}

          {job.result.originalTempUrl && (
            <div className="pt-1 border-t border-pink-200 space-y-1">
              <div className="text-slate-700">
                Оригинал (удалится {job.result.originalExpiresHuman}):
              </div>
              <div className="flex flex-wrap items-center gap-2 break-all">
                <a
                  href={job.result.originalTempUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-sky-700 hover:text-pink-700 break-all"
                >
                  {job.result.originalTempUrl}
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopy('orig', job.result!.originalTempUrl)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-pink-300 bg-white text-[14px] text-slate-800 cursor-pointer"
                >
                  {copiedKey === 'orig' ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedKey === 'orig' ? 'Скопировано' : 'Копировать'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {tempLink && (
        <div className="rounded-xl p-3 border border-pink-300 bg-white/85 space-y-1 text-[14px] text-slate-800">
          <div className="text-slate-700">
            Временная ссылка (удалится {tempLink.expiresHuman}):
          </div>
          <div className="flex flex-wrap items-center gap-2 break-all">
            <a
              href={tempLink.url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-sky-700 hover:text-pink-700 break-all"
            >
              {tempLink.url}
            </a>
            <button
              type="button"
              onClick={() => void handleCopy('temp', tempLink.url)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-pink-300 bg-white text-[14px] text-slate-800 cursor-pointer"
            >
              {copiedKey === 'temp' ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedKey === 'temp' ? 'Скопировано' : 'Копировать'}</span>
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl p-2.5 border border-orange-400 bg-orange-50/90 text-[14px] text-slate-900 break-words">
          {errorMsg}
        </div>
      )}
    </div>
  );
};
