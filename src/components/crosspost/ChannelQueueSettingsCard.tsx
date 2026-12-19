import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Check, Loader2, Plus, Trash2 } from 'lucide-react';
import { Channel } from '../../types';
import { GradientSelect } from '../ui-kit/GradientDropdown';
import { ResponsiveActionBtn } from '../ui-kit/ResponsiveActionBtn';
import {
  deduplicateChannels,
  doesSelectionMatchChannel,
  formatChannelOptionLabel,
  getChannelCanonicalValue
} from '../../utils/telegram/channelCanonicalizer';

interface ChannelQueueSettingsCardProps {
  channels?: Channel[];
  currentUser?: any;
}

interface ChannelQueueConfigState {
  enabled: boolean;
  timezone: string;
  slots: string[];
  daysOfWeek: number[];
  minIntervalMinutes: number;
  defaultDeliveryMode: 'queue' | 'immediate';
}

const WEEKDAY_ITEMS = [
  { id: 1, label: 'Пн' },
  { id: 2, label: 'Вт' },
  { id: 3, label: 'Ср' },
  { id: 4, label: 'Чт' },
  { id: 5, label: 'Пт' },
  { id: 6, label: 'Сб' },
  { id: 7, label: 'Вс' }
];

const TIMEZONE_OPTIONS = [
  { value: 'Europe/Moscow', label: 'Москва (Europe/Moscow, MSK)' },
  { value: 'Europe/Kaliningrad', label: 'Калининград (Europe/Kaliningrad)' },
  { value: 'Europe/Samara', label: 'Самара (Europe/Samara)' },
  { value: 'Asia/Yekaterinburg', label: 'Екатеринбург (Asia/Yekaterinburg)' },
  { value: 'Asia/Novosibirsk', label: 'Новосибирск (Asia/Novosibirsk)' },
  { value: 'Asia/Vladivostok', label: 'Владивосток (Asia/Vladivostok)' },
  { value: 'Europe/Minsk', label: 'Минск (Europe/Minsk)' },
  { value: 'Asia/Almaty', label: 'Алматы (Asia/Almaty)' },
  { value: 'UTC', label: 'UTC' }
];

export const ChannelQueueSettingsCard: React.FC<ChannelQueueSettingsCardProps> = ({
  channels = [],
  currentUser
}) => {
  const userId = String(currentUser?.id || '').trim();
  const dedupedChannels = useMemo(() => deduplicateChannels(channels || []), [channels]);
  const initialChannel = useMemo(() => {
    const first = dedupedChannels[0];
    return first ? getChannelCanonicalValue(first) : '';
  }, [dedupedChannels]);

  const [selectedChannel, setSelectedChannel] = useState<string>(initialChannel);
  const [customChannel, setCustomChannel] = useState<string>('');
  const [newSlotTime, setNewSlotTime] = useState<string>('19:30');
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [upcoming, setUpcoming] = useState<Array<{ scheduledIso: string; humanLabel: string }>>([]);

  const [config, setConfig] = useState<ChannelQueueConfigState>({
    enabled: true,
    timezone: 'Europe/Moscow',
    slots: ['09:00', '13:00', '17:00', '21:00'],
    daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
    minIntervalMinutes: 30,
    defaultDeliveryMode: 'queue'
  });

  useEffect(() => {
    if (!selectedChannel && initialChannel) {
      setSelectedChannel(initialChannel);
    }
  }, [initialChannel, selectedChannel]);

  const effectiveChannel = selectedChannel === '__custom__' ? customChannel.trim() : selectedChannel.trim();

  const loadQueueSettings = useCallback(async () => {
    if (!userId || !effectiveChannel) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/channel-queue/settings?channel=${encodeURIComponent(effectiveChannel)}&userId=${encodeURIComponent(userId)}`,
        { headers: { 'x-user-id': userId } }
      );
      const data = await res.json().catch(() => null);
      if (data?.settings) {
        setConfig({
          enabled: data.settings.enabled !== false,
          timezone: data.settings.timezone || 'Europe/Moscow',
          slots: Array.isArray(data.settings.slots) && data.settings.slots.length > 0
            ? data.settings.slots
            : ['09:00', '13:00', '17:00', '21:00'],
          daysOfWeek: Array.isArray(data.settings.daysOfWeek) && data.settings.daysOfWeek.length > 0
            ? data.settings.daysOfWeek
            : [1, 2, 3, 4, 5, 6, 7],
          minIntervalMinutes: Number(data.settings.minIntervalMinutes || 30),
          defaultDeliveryMode: data.settings.defaultDeliveryMode === 'immediate' ? 'immediate' : 'queue'
        });
      }
      if (Array.isArray(data?.upcoming)) {
        setUpcoming(data.upcoming);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [effectiveChannel, userId]);

  useEffect(() => {
    void loadQueueSettings();
  }, [loadQueueSettings]);

  const handleSave = async () => {
    if (!userId || !effectiveChannel) {
      setFeedback('Выберите канал или укажите @username канала для сохранения очереди.');
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const matched = dedupedChannels.find((c) => doesSelectionMatchChannel(effectiveChannel, c)) as any;
      const res = await fetch('/api/channel-queue/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          channel: effectiveChannel,
          channelLabel: matched ? formatChannelOptionLabel(matched) : effectiveChannel,
          ...config
        })
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Не удалось сохранить очередь канала');
      }
      if (Array.isArray(data.upcoming)) setUpcoming(data.upcoming);
      setFeedback('Расписание очереди канала сохранено на сервере.');
    } catch (err: any) {
      setFeedback(err?.message || 'Ошибка сохранения настроек очереди');
    } finally {
      setSaving(false);
    }
  };

  const addSlot = () => {
    if (!/^\d{2}:\d{2}$/.test(newSlotTime)) return;
    setConfig((prev) => {
      if (prev.slots.includes(newSlotTime)) return prev;
      return { ...prev, slots: [...prev.slots, newSlotTime].sort() };
    });
  };

  const removeSlot = (slot: string) => {
    setConfig((prev) => ({
      ...prev,
      slots: prev.slots.length > 1 ? prev.slots.filter((s) => s !== slot) : prev.slots
    }));
  };

  const toggleDay = (dayId: number) => {
    setConfig((prev) => {
      const exists = prev.daysOfWeek.includes(dayId);
      const next = exists ? prev.daysOfWeek.filter((d) => d !== dayId) : [...prev.daysOfWeek, dayId];
      return {
        ...prev,
        daysOfWeek: next.length > 0 ? next.sort((a, b) => a - b) : prev.daysOfWeek
      };
    });
  };

  const channelOptions = useMemo(() => {
    const list = dedupedChannels.map((c: any) => {
      const val = getChannelCanonicalValue(c);
      return { value: val, label: formatChannelOptionLabel(c), meta: val };
    });
    return [...list, { value: '__custom__', label: 'Другой канал (@username)', meta: 'Вручную' }];
  }, [dedupedChannels]);

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
      <div className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md rounded-[22.5px] p-4 sm:p-6 space-y-5 text-[14px]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-pink-300/70 pb-4">
          <div className="flex items-start gap-3 min-w-0">
            <span className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shrink-0">
              <CalendarClock size={20} />
            </span>
            <div className="min-w-0">
              <h4 className="text-[17px] font-bold text-slate-900">
                Очередь канала (временные слоты публикаций)
              </h4>
              <p className="text-[14px] text-slate-700 leading-snug">
                Настройте окна выхода постов в течение дня. И парсер, и личный бот, и редактор постов автоматически ставят посты в ближайшее свободное окно без наложений.
              </p>
            </div>
          </div>

          <ResponsiveActionBtn
            variant="vivid"
            alwaysShowLabel
            icon={saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
            label="Сохранить очередь"
            onClick={handleSave}
            disabled={saving}
          />
        </div>

        {feedback && (
          <div className="p-3 rounded-2xl bg-white/85 border border-pink-300 font-semibold text-slate-900">
            {feedback}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 items-end">
          <div className="space-y-2 min-w-0">
            <GradientSelect
              label="Канал"
              value={selectedChannel}
              onChange={setSelectedChannel}
              options={channelOptions}
              placeholder="Выберите канал"
            />
            {selectedChannel === '__custom__' && (
              <input
                type="text"
                value={customChannel}
                onChange={(e) => setCustomChannel(e.target.value)}
                placeholder="@channel или -100..."
                className="w-full bg-white border border-pink-300 rounded-xl px-3.5 py-2 text-[14px] text-slate-900"
              />
            )}
          </div>

          <GradientSelect
            label="Часовой пояс канала"
            value={config.timezone}
            onChange={(val) => setConfig((prev) => ({ ...prev, timezone: val }))}
            options={TIMEZONE_OPTIONS}
          />

          <GradientSelect
            label="Режим по умолчанию после редакции"
            value={config.defaultDeliveryMode}
            onChange={(val) =>
              setConfig((prev) => ({
                ...prev,
                defaultDeliveryMode: val === 'immediate' ? 'immediate' : 'queue'
              }))
            }
            options={[
              { value: 'queue', label: 'Ставить в очередь канала', meta: 'По слотам' },
              { value: 'immediate', label: 'Отправлять сразу в канал', meta: 'Мгновенно' }
            ]}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Slots List */}
          <div className="p-4 rounded-2xl bg-white/80 border border-pink-300 space-y-3 min-w-0">
            <div className="font-bold text-slate-900">Окна выхода в течение дня</div>
            <div className="flex flex-wrap gap-2">
              {config.slots.map((slot) => (
                <div
                  key={slot}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-100 via-pink-100 to-orange-100 border border-pink-300 font-bold text-slate-900"
                >
                  <span>{slot}</span>
                  {config.slots.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeSlot(slot)}
                      title="Удалить окно"
                      className="text-rose-600 hover:text-rose-800 cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="time"
                value={newSlotTime}
                onChange={(e) => setNewSlotTime(e.target.value)}
                className="bg-white border border-pink-300 rounded-xl px-3 py-2 font-bold text-slate-900 text-[14px]"
              />
              <ResponsiveActionBtn
                variant="outline"
                alwaysShowLabel
                icon={<Plus size={15} />}
                label="Добавить окно"
                onClick={addSlot}
              />
            </div>
          </div>

          {/* Days & Interval */}
          <div className="p-4 rounded-2xl bg-white/80 border border-pink-300 space-y-3 min-w-0">
            <div className="font-bold text-slate-900">Дни недели и минимальный интервал</div>
            <div className="flex flex-wrap gap-2">
              {WEEKDAY_ITEMS.map((d) => {
                const active = config.daysOfWeek.includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => toggleDay(d.id)}
                    className={`min-w-[44px] px-3 py-2 rounded-xl font-bold text-[14px] border cursor-pointer transition-all ${
                      active
                        ? 'bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white border-white/50 shadow-2xs'
                        : 'bg-white text-slate-700 border-pink-300'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <label className="font-semibold text-slate-800">Минимальный интервал между постами (мин):</label>
              <input
                type="number"
                min={5}
                max={720}
                value={config.minIntervalMinutes}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    minIntervalMinutes: Math.max(5, Math.min(720, parseInt(e.target.value, 10) || 30))
                  }))
                }
                className="w-24 bg-white border border-pink-300 rounded-xl px-3 py-1.5 font-bold text-slate-900 text-[14px]"
              />
            </div>
          </div>
        </div>

        {/* Upcoming Free Slots Preview */}
        <div className="p-4 rounded-2xl bg-white/80 border border-pink-300 space-y-2.5">
          <div className="font-bold text-slate-900 flex items-center gap-2">
            <span>Ближайшие свободные слоты очереди для {effectiveChannel || 'канала'}</span>
            {loading && <Loader2 size={15} className="animate-spin text-pink-600" />}
          </div>
          {upcoming.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {upcoming.map((u, idx) => (
                <span
                  key={u.scheduledIso + idx}
                  className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-50 via-pink-50 to-orange-50 border border-pink-300 text-[14px] font-semibold text-slate-900"
                >
                  #{idx + 1}: {u.humanLabel}
                </span>
              ))}
            </div>
          ) : (
            <div className="text-[14px] text-slate-600">
              Выберите канал, чтобы увидеть ближайшие свободные окна очереди.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
