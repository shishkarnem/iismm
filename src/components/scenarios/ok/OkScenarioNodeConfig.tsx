import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckSquare,
  ExternalLink,
  Eye,
  Film,
  Loader2,
  RefreshCw,
  Sparkles,
  Square
} from 'lucide-react';
import { WorkflowNode } from '../../../types';
import { OkTargetPublic } from '../../channels/ok/types';
import { OkStoriesOptionsSection } from './OkStoriesOptionsSection';

export interface OkScenarioNodeConfigProps {
  node: WorkflowNode;
  activeUserId: string;
  scenarioId?: string;
  onUpdateConfig: (patch: Record<string, any>, immediateSave?: boolean) => void;
}

export const OkScenarioNodeConfig: React.FC<OkScenarioNodeConfigProps> = ({
  node,
  activeUserId,
  scenarioId,
  onUpdateConfig
}) => {
  const cfg = node.config || {};
  const [targets, setTargets] = useState<OkTargetPublic[]>([]);
  const [loading, setLoading] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewPosts, setPreviewPosts] = useState<any[]>([]);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [pollStatus, setPollStatus] = useState<string | null>(null);
  const [pollBusy, setPollBusy] = useState(false);

  const loadTargets = useCallback(async () => {
    if (!activeUserId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/ok/status?userId=${encodeURIComponent(activeUserId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': activeUserId }
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        setTargets(Array.isArray(data.targets) ? data.targets : []);
      }
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [activeUserId]);

  useEffect(() => {
    void loadTargets();
  }, [loadTargets]);

  if (node.type === 'action_publish_ok') {
    const selectedIds: string[] = Array.isArray(cfg.okTargetIds) ? cfg.okTargetIds : [];
    const toggle = (id: string) => {
      const next = selectedIds.includes(id)
        ? selectedIds.filter((x) => x !== id)
        : [...selectedIds, id];
      onUpdateConfig({ okTargetIds: next }, true);
    };

    return (
      <div className="space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[14px] font-extrabold text-slate-900">
            Площадки OK.ru для публикации ({selectedIds.length})
          </div>
          <button
            type="button"
            onClick={() => void loadTargets()}
            className="h-8 px-2.5 rounded-lg bg-white/85 border border-sky-300 text-slate-900 text-[14px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-sky-600 ${loading ? 'animate-spin' : ''}`} />
            <span>Обновить</span>
          </button>
        </div>

        {targets.length === 0 ? (
          <div className="p-3 rounded-2xl bg-white/75 border border-orange-300 text-[14px] text-slate-900 font-semibold break-words">
            Нет подключенных площадок OK.ru. Привяжите профиль и группы в разделе «Каналы».
          </div>
        ) : (
          <div className="space-y-2">
            {targets.map((t) => {
              const checked = selectedIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggle(t.id)}
                  className={`w-full p-2.5 rounded-xl border text-left flex items-center gap-2.5 cursor-pointer min-w-0 ${
                    checked ? 'bg-white/95 border-pink-500' : 'bg-white/65 border-pink-200'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="w-5 h-5 text-pink-600 shrink-0" />
                  ) : (
                    <Square className="w-5 h-5 text-slate-500 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1 text-[14px]">
                    <div className="font-extrabold text-slate-900 break-words">{t.name}</div>
                    <div className="text-slate-700">
                      {t.targetType === 'group' ? 'Группа' : 'Личка'} ·{' '}
                      {t.isOwn ? 'Вы' : `Команда: ${t.ownerName || ''}`}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <input
          type="text"
          value={cfg.okTitle || ''}
          onChange={(e) => onUpdateConfig({ okTitle: e.target.value }, false)}
          onBlur={() => onUpdateConfig({ okTitle: cfg.okTitle || '' }, true)}
          placeholder="Необязательный заголовок поста"
          className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 placeholder:text-slate-500"
        />

        <input
          type="url"
          value={cfg.okLinkUrl || ''}
          onChange={(e) => onUpdateConfig({ okLinkUrl: e.target.value }, false)}
          onBlur={() => onUpdateConfig({ okLinkUrl: cfg.okLinkUrl || '' }, true)}
          placeholder="Необязательная ссылка (https://...)"
          className="w-full h-10 px-3 rounded-xl bg-white/90 border border-sky-300 text-[14px] text-slate-900 placeholder:text-slate-500"
        />

        {/* Shared video title, description & vertical 9:16 convert */}
        <div className="p-3 rounded-2xl bg-white/75 border border-sky-300 space-y-2.5 text-[14px]">
          <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
            <Film className="w-4 h-4 text-sky-600 shrink-0" />
            <span>Параметры видео для OK.ru (если в посте есть ролик)</span>
          </div>
          <input
            type="text"
            value={cfg.okSharedVideoTitle || ''}
            onChange={(e) => onUpdateConfig({ okSharedVideoTitle: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ okSharedVideoTitle: cfg.okSharedVideoTitle || '' }, true)}
            placeholder="Общий заголовок видео (необязательно)"
            className="w-full h-10 px-3 rounded-xl bg-white/95 border border-sky-300 text-[14px] text-slate-900 placeholder:text-slate-500"
          />
          <textarea
            value={cfg.okSharedVideoDescription || ''}
            onChange={(e) => onUpdateConfig({ okSharedVideoDescription: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ okSharedVideoDescription: cfg.okSharedVideoDescription || '' }, true)}
            rows={2}
            placeholder="Общее описание видео (необязательно)"
            className="w-full p-2.5 rounded-xl bg-white/95 border border-sky-300 text-[14px] text-slate-900 placeholder:text-slate-500"
          />
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.okAutoConvertSquare === true}
              onChange={(e) => onUpdateConfig({ okAutoConvertSquare: e.target.checked }, true)}
              className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
            />
            <span className="text-slate-800 break-words">
              Адаптировать квадратные и горизонтальные видео под вертикальный формат 9:16
            </span>
          </label>
        </div>

        {/* Opt-in Stories / Moments 9:16 (OFF by default) */}
        <OkStoriesOptionsSection cfg={cfg} onUpdateConfig={onUpdateConfig} />
      </div>
    );
  }

  // Reverse trigger: trigger_ok_group
  const groups = targets.filter((t) => t.targetType === 'group');
  const handlePreview = async () => {
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewPosts([]);
    try {
      const res = await fetch('/api/ok/trigger/poll-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': activeUserId },
        body: JSON.stringify({
          userId: activeUserId,
          targetId: cfg.okSourceTargetId || '',
          groupId: cfg.okSourceGroupId || ''
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setPreviewError(data?.error || 'Не удалось прочитать посты группы.');
        return;
      }
      setPreviewPosts(Array.isArray(data.data) ? data.data : []);
    } catch {
      setPreviewError('Ошибка соединения с сервером.');
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <div className="space-y-3 min-w-0">
      <div className="p-3 rounded-2xl bg-white/70 border border-pink-300 text-[14px] text-slate-800 break-words">
        Обратный триггер: следит за новыми публикациями в группе Одноклассников и передаёт текст, фото и видео дальше в Telegram или ВКонтакте.
      </div>

      {groups.length > 0 && (
        <label className="block space-y-1 text-[14px]">
          <span className="font-extrabold text-slate-900">Выберите вашу группу или группу команды:</span>
          <select
            value={cfg.okSourceTargetId || ''}
            onChange={(e) => {
              const id = e.target.value;
              const found = groups.find((g) => g.id === id);
              onUpdateConfig(
                {
                  okSourceTargetId: id,
                  okSourceGroupId: found?.groupId || cfg.okSourceGroupId || ''
                },
                true
              );
            }}
            className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
          >
            <option value="">— Указать ID группы вручную —</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.isOwn ? 'Вы' : `Команда: ${g.ownerName || ''}`})
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="block space-y-1 text-[14px]">
        <span className="font-extrabold text-slate-900">ID или ссылка группы OK.ru:</span>
        <input
          type="text"
          value={cfg.okSourceGroupId || ''}
          onChange={(e) => onUpdateConfig({ okSourceGroupId: e.target.value }, false)}
          onBlur={() => onUpdateConfig({ okSourceGroupId: cfg.okSourceGroupId || '' }, true)}
          placeholder="Например: 54123456789012"
          className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 placeholder:text-slate-500"
        />
      </label>

      <label className="block space-y-1 text-[14px]">
        <span className="font-extrabold text-slate-900">Интервал проверки (мин.):</span>
        <input
          type="number"
          min={5}
          max={1440}
          value={Number(cfg.okPollIntervalMinutes || 10)}
          onChange={(e) =>
            onUpdateConfig({ okPollIntervalMinutes: Math.max(5, Number(e.target.value) || 10) }, true)
          }
          className="w-full h-10 px-3 rounded-xl bg-white/90 border border-sky-300 text-[14px] text-slate-900"
        />
      </label>

      {/* Rewrite & restyle controls matching VK parity */}
      <div className="p-3 rounded-2xl bg-white/75 border border-pink-300 space-y-2.5 text-[14px]">
        <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-pink-600 shrink-0" />
          <span>Обработка текста и фото при переносе</span>
        </div>
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.okEnableRewrite === true}
            onChange={(e) => onUpdateConfig({ okEnableRewrite: e.target.checked }, true)}
            className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
          />
          <span className="text-slate-800 break-words">
            Нейросетевой рерайт текста под следующую соцсеть (<strong>2 Иирки</strong>). Если выключено — чистый перенос (<strong>0 Иирок</strong>).
          </span>
        </label>

        {cfg.okEnableRewrite === true && (
          <label className="block space-y-1">
            <span className="font-bold text-slate-900">Целевой формат текста:</span>
            <select
              value={cfg.okRewriteFormat || 'v2'}
              onChange={(e) => onUpdateConfig({ okRewriteFormat: e.target.value }, true)}
              className="w-full h-10 px-3 rounded-xl bg-white/95 border border-pink-300 text-[14px] text-slate-900"
            >
              <option value="v2">Telegram v2 / компактный пост</option>
              <option value="rich">Rich / развёрнутая статья</option>
            </select>
          </label>
        )}

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.okEnableImageRestyle === true}
            onChange={(e) => onUpdateConfig({ okEnableImageRestyle: e.target.checked }, true)}
            className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
          />
          <span className="text-slate-800 break-words">
            Обновлять стиль иллюстраций через следующий блок генерации изображений
          </span>
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={previewLoading}
          onClick={() => void handlePreview()}
          className="h-10 px-4 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer"
        >
          {previewLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
          <span>Проверить последний пост</span>
        </button>

        {scenarioId && (
          <button
            type="button"
            disabled={pollBusy}
            onClick={async () => {
              setPollBusy(true);
              setPollStatus(null);
              try {
                const res = await fetch('/api/ok/trigger/poll-now', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'x-user-id': activeUserId },
                  body: JSON.stringify({ userId: activeUserId, scenarioId })
                });
                const data = await res.json();
                if (!res.ok || !data?.ok) {
                  setPollStatus(data?.error || 'Не удалось выполнить опрос группы.');
                } else if (data.initializedBaseline) {
                  setPollStatus('Точка отсчёта установлена. Следующие новые посты автоматически запустят сценарий!');
                } else if (Number(data.enqueuedCount || 0) > 0) {
                  setPollStatus(`Найдено новых постов: ${data.enqueuedCount}. Сценарий запущен!`);
                } else {
                  setPollStatus(data.skippedReason || 'Новых публикаций с прошлой проверки пока нет.');
                }
              } catch {
                setPollStatus('Ошибка соединения с сервером.');
              } finally {
                setPollBusy(false);
              }
            }}
            className="h-10 px-4 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-2 cursor-pointer"
          >
            {pollBusy ? <Loader2 className="w-4 h-4 animate-spin text-pink-600" /> : <RefreshCw className="w-4 h-4 text-pink-600" />}
            <span>Запустить мониторинг сейчас</span>
          </button>
        )}
      </div>

      {pollStatus && (
        <div className="p-2.5 rounded-xl bg-sky-50/90 border border-sky-300 text-[14px] font-bold text-slate-900 break-words">
          {pollStatus}
        </div>
      )}

      {previewError && (
        <div className="p-2.5 rounded-xl bg-orange-50/90 border border-orange-300 text-[14px] font-bold text-slate-900 break-words">
          {previewError}
        </div>
      )}

      {previewPosts.length > 0 && (
        <div className="space-y-2">
          {previewPosts.slice(0, 3).map((p: any, idx: number) => (
            <div
              key={`${p.topicId || idx}`}
              className="p-3 rounded-xl bg-white/80 border border-pink-200 text-[14px] space-y-1"
            >
              <div className="font-bold text-slate-900 break-words">
                {(p.text || 'Пост без текста').slice(0, 220)}
              </div>
              {p.postUrl && (
                <a
                  href={p.postUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-sky-700 font-bold hover:underline"
                >
                  <span>Открыть в OK.ru</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
