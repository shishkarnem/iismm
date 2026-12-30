import React, { useEffect, useState } from 'react';
import { BookOpen, Image as ImageIcon, LayoutGrid, Loader2, Radio, Send, Sparkles, Users } from 'lucide-react';
import { WorkflowNode } from '../../../types';
import { VkTargetItem } from '../../channels/vk/types';
import { VK_REFERENCE_ONLY_IMAGE_MODELS } from '../../post-editor/vk/VkReferenceImagePickerModal';
import { VkPublishOptionsSection } from './VkPublishOptionsSection';

export interface VkScenarioNodeConfigProps {
  node: WorkflowNode;
  activeUserId?: string;
  onUpdateConfig: (patch: Record<string, any>, saveImmediate?: boolean) => void;
}

export const VkScenarioNodeConfig: React.FC<VkScenarioNodeConfigProps> = ({
  node,
  activeUserId = '',
  onUpdateConfig
}) => {
  const cfg = node.config || {};
  const [teamTargets, setTeamTargets] = useState<VkTargetItem[]>([]);
  const [loadingTargets, setLoadingTargets] = useState(false);

  useEffect(() => {
    if (node.type !== 'action_publish_vk' || !activeUserId) return;
    let cancelled = false;
    setLoadingTargets(true);
    fetch(`/api/vk/team-targets?userId=${encodeURIComponent(activeUserId)}`, {
      cache: 'no-store',
      headers: { 'x-user-id': activeUserId }
    })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.ok && Array.isArray(data.teamTargets)) {
          setTeamTargets(data.teamTargets);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingTargets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [node.type, activeUserId]);

  if (node.type === 'trigger_vk_community') {
    const enableRewrite = Boolean(cfg.vkEnableRewrite);
    const targetFormat: 'v2' | 'rich' = cfg.vkTargetFormat === 'rich' ? 'rich' : 'v2';
    const enableRefImage = Boolean(cfg.vkEnableImageRestyle);
    const refModelId = String(cfg.vkRefImageModel || 'func_829');

    return (
      <div className="space-y-4 text-left text-[14px] min-w-0">
        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 border border-pink-300 text-slate-900 font-semibold flex items-start gap-2">
          <Sparkles className="w-5 h-5 text-pink-600 shrink-0 mt-0.5" />
          <span className="break-words">
            Блок «Парсер сообщества ВК»: по умолчанию работает чистый кросспостинг без рерайта (0 ИИрок). По желанию можно включить рерайт за 2 ИИрки в формат V2 или Rich.
          </span>
        </div>

        <div className="space-y-1.5">
          <label className="block font-extrabold text-slate-900 flex items-center gap-1.5">
            <Radio className="w-4 h-4 text-pink-600 shrink-0" />
            <span>Сообщество-источник ВКонтакте (ссылка или ID)</span>
          </label>
          <input
            type="text"
            value={cfg.vkSourceCommunity || ''}
            onChange={(e) => onUpdateConfig({ vkSourceCommunity: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ vkSourceCommunity: cfg.vkSourceCommunity || '' }, true)}
            placeholder="https://vk.com/my_group или club123456"
            className="w-full px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
          />
        </div>

        {/* Rewrite toggle: default 0 Iirki pure crosspost, optional 2 Iirki AI rewrite */}
        <div className="p-3.5 rounded-2xl bg-white/70 border border-pink-300 space-y-3">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={enableRewrite}
              onChange={(e) =>
                onUpdateConfig({ vkEnableRewrite: e.target.checked }, true)
              }
              className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-extrabold text-slate-900">
                Включить ИИ-рерайт поста (2 ИИрки)
              </div>
              <div className="text-slate-700 break-words">
                {enableRewrite
                  ? 'Пост будет переписан нейросетью по промпту из базы данных (2 ИИрки за запуск).'
                  : 'Выключено: чистый кросспостинг с очисткой ВК-разметки (0 ИИрок).'}
              </div>
            </div>
          </label>

          <div className="space-y-1.5">
            <div className="font-bold text-slate-900">Формат результата для Telegram:</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                { id: 'v2', label: 'Telegram V2' },
                { id: 'rich', label: 'Telegram Rich' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateConfig({ vkTargetFormat: opt.id }, true)}
                  className={`px-3.5 py-2 rounded-xl border font-bold cursor-pointer ${
                    targetFormat === opt.id
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-pink-400'
                      : 'bg-white/85 text-slate-900 border-pink-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Image reference restyling toggle (ONLY reference-capable models) */}
        <div className="p-3.5 rounded-2xl bg-white/70 border border-pink-300 space-y-3">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={enableRefImage}
              onChange={(e) =>
                onUpdateConfig({ vkEnableImageRestyle: e.target.checked }, true)
              }
              className="mt-1 w-4 h-4 accent-sky-500 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-sky-600 shrink-0" />
                <span>Переделывать картинки из ВК по референсу</span>
              </div>
              <div className="text-slate-700 break-words">
                Временные ссылки ВК сохраняются в постоянную галерею; доступны только модели с поддержкой референса.
              </div>
            </div>
          </label>

          {enableRefImage && (
            <div className="space-y-2">
              {VK_REFERENCE_ONLY_IMAGE_MODELS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdateConfig({ vkRefImageModel: m.id }, true)}
                  className={`w-full px-3 py-2 rounded-xl border text-left font-bold flex items-center justify-between gap-2 cursor-pointer ${
                    refModelId === m.id
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-pink-400'
                      : 'bg-white/85 text-slate-900 border-pink-300'
                  }`}
                >
                  <span className="break-words">{m.label}</span>
                  <Sparkles className="w-4 h-4 shrink-0" />
                </button>
              ))}
              <textarea
                rows={2}
                value={cfg.vkRefStyleHint || ''}
                onChange={(e) => onUpdateConfig({ vkRefStyleHint: e.target.value }, false)}
                onBlur={() => onUpdateConfig({ vkRefStyleHint: cfg.vkRefStyleHint || '' }, true)}
                placeholder="Пожелания по стилю для промпта vk_image_restyle_prompt"
                className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  // action_publish_vk
  const layoutMode: 'carousel' | 'grid' =
    cfg.vkPrimaryAttachmentsMode === 'grid' ? 'grid' : 'carousel';
  const videoKindMode: 'auto' | 'video' | 'clip' =
    ['auto', 'video', 'clip'].includes(String(cfg.vkVideoKindMode))
      ? cfg.vkVideoKindMode
      : 'auto';
  const autoConvertSquare = cfg.vkAutoConvertSquare !== false;

  return (
    <div className="space-y-4 text-left text-[14px] min-w-0">
      <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 border border-pink-300 text-slate-900 font-semibold flex items-start gap-2">
        <Sparkles className="w-5 h-5 text-pink-600 shrink-0 mt-0.5" />
        <span className="break-words">
          Блок «Публикация во ВКонтакте»: автоматически очищает разметку Telegram/RSS, берёт первые 10 вложений, поддерживает видео до 1 ГБ, учитывает лимиты ВК и распределяет ролики между VK Видео и VK Клипами.
        </span>
      </div>

      <div className="space-y-2">
        <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
          <LayoutGrid className="w-4 h-4 text-pink-600" />
          <span>Отображение фото, видео и смешанных альбомов:</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onUpdateConfig({ vkPrimaryAttachmentsMode: 'carousel' }, true)}
            className={`px-3.5 py-2 rounded-xl border font-bold cursor-pointer ${
              layoutMode === 'carousel'
                ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-pink-400'
                : 'bg-white/85 text-slate-900 border-pink-300'
            }`}
          >
            Карусель (по умолчанию)
          </button>
          <button
            type="button"
            onClick={() => onUpdateConfig({ vkPrimaryAttachmentsMode: 'grid' }, true)}
            className={`px-3.5 py-2 rounded-xl border font-bold cursor-pointer ${
              layoutMode === 'grid'
                ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-pink-400'
                : 'bg-white/85 text-slate-900 border-pink-300'
            }`}
          >
            Сетка / коллаж
          </button>
        </div>
      </div>

      <div className="p-3.5 rounded-2xl bg-white/70 border border-pink-300 space-y-3">
        <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
          <Send className="w-4 h-4 text-sky-600" />
          <span>Маршрутизация видео и единые метаданные альбома</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {[
            { id: 'auto', label: 'Авто' },
            { id: 'video', label: 'VK Видео' },
            { id: 'clip', label: 'VK Клип' }
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onUpdateConfig({ vkVideoKindMode: opt.id }, true)}
              className={`px-3 py-2 rounded-xl border font-bold cursor-pointer ${
                videoKindMode === opt.id
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-pink-400'
                  : 'bg-white/85 text-slate-900 border-pink-300'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={autoConvertSquare}
            onChange={(e) => onUpdateConfig({ vkAutoConvertSquare: e.target.checked }, true)}
            className="mt-1 w-4 h-4 accent-pink-500 shrink-0"
          />
          <span className="font-semibold text-slate-900 break-words">
            Автоматически конвертировать квадратное видео (1:1) в вертикаль 9:16 с размытым фоном для VK Клипов
          </span>
        </label>

        <div>
          <label className="block font-bold text-slate-800 mb-1">
            Единое название видео/альбома ({String(cfg.vkSharedVideoTitle || '').length} / 128)
          </label>
          <input
            type="text"
            maxLength={128}
            value={cfg.vkSharedVideoTitle || ''}
            onChange={(e) => onUpdateConfig({ vkSharedVideoTitle: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ vkSharedVideoTitle: cfg.vkSharedVideoTitle || '' }, true)}
            placeholder="Подставится ко всем видео в посте"
            className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-800 mb-1">
            Единое описание видео/альбома ({String(cfg.vkSharedVideoDescription || '').length} / 5 000)
          </label>
          <textarea
            rows={3}
            maxLength={5000}
            value={cfg.vkSharedVideoDescription || ''}
            onChange={(e) => onUpdateConfig({ vkSharedVideoDescription: e.target.value }, false)}
            onBlur={() => onUpdateConfig({ vkSharedVideoDescription: cfg.vkSharedVideoDescription || '' }, true)}
            placeholder="Если оставить пустым, используется текст поста (до 5 000 символов)"
            className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
          />
        </div>
      </div>

      <div className="p-3.5 rounded-2xl bg-white/75 border border-pink-300 space-y-2.5">
        <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
          <Users className="w-4 h-4 text-pink-600 shrink-0" />
          <span>Куда публиковать (личные и командные страницы ВК)</span>
        </div>
        {loadingTargets ? (
          <div className="flex items-center gap-2 text-slate-700 font-semibold">
            <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
            <span>Загрузка площадок ВКонтакте...</span>
          </div>
        ) : teamTargets.length === 0 ? (
          <div className="flex items-start gap-2 text-slate-700">
            <BookOpen className="w-4 h-4 text-pink-600 shrink-0 mt-0.5" />
            <span className="break-words">
              Привяжите профиль ВК на странице «Каналы» (/channels) или попросите владельца команды добавить площадки.
            </span>
          </div>
        ) : (
          <>
            <p className="text-slate-700 break-words">
              Если ничего не отмечено, используются площадки с галочкой «Для публикаций» из раздела «Каналы».
            </p>
            <div className="flex flex-wrap gap-2">
              {teamTargets.map((t) => {
                const selectedIds: string[] = Array.isArray(cfg.vkTargetIds)
                  ? cfg.vkTargetIds.map(String)
                  : [];
                const active = selectedIds.includes(t.id);
                const typeLabel = t.targetType === 'group' ? 'сообщество' : 'личная';
                const ownerTag =
                  t.isOwn === false
                    ? ` · команда${t.ownerName ? `: ${t.ownerName}` : ''}`
                    : '';
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? selectedIds.filter((id) => id !== t.id)
                        : [...selectedIds, t.id];
                      onUpdateConfig({ vkTargetIds: next }, true);
                    }}
                    className={`px-3 py-1.5 rounded-xl border font-bold text-left break-words cursor-pointer ${
                      active
                        ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white border-pink-400'
                        : 'bg-white/85 text-slate-900 border-pink-300'
                    }`}
                  >
                    {t.name} ({typeLabel}{ownerTag})
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      <VkPublishOptionsSection node={node} onUpdateConfig={onUpdateConfig} />
    </div>
  );
};
