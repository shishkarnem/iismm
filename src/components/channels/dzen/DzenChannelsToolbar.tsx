import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  HelpCircle,
  Loader2,
  Newspaper,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2
} from 'lucide-react';
import { DzenChannelModal } from './DzenChannelModal';
import { DzenPublicChannel, DzenReadinessCheck } from './types';

export interface DzenChannelsToolbarProps {
  userId: string;
}

const FALLBACK_CATEGORIES = [
  'Новости', 'Технологии', 'Бизнес', 'Маркетинг', 'Психология',
  'Образование', 'Юмор', 'Здоровье', 'Еда', 'Путешествия'
];

export const DzenChannelsToolbar: React.FC<DzenChannelsToolbarProps> = ({ userId }) => {
  const [loading, setLoading] = useState(true);
  const [channels, setChannels] = useState<DzenPublicChannel[]>([]);
  const [categories, setCategories] = useState<string[]>(FALLBACK_CATEGORIES);
  const [expanded, setExpanded] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<DzenPublicChannel | null>(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [checks, setChecks] = useState<Record<string, DzenReadinessCheck>>({});
  const [checkingSlug, setCheckingSlug] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const chRes = await fetch(`/api/dzen/channels?userId=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const chData = await chRes.json().catch(() => null);
      if (chRes.ok && chData?.ok) {
        setChannels(Array.isArray(chData.channels) ? chData.channels : []);
        if (Array.isArray(chData.categories) && chData.categories.length > 0) {
          setCategories(chData.categories);
        }
      }
    } catch {
      setNotice('Не удалось загрузить каналы Дзена.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const copyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2000);
    } catch {}
  };

  const handleCheckReadiness = async (slug: string) => {
    setCheckingSlug(slug);
    try {
      const res = await fetch(`/rss/dzen/feed/${encodeURIComponent(slug)}/check`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data?.ok) {
        setChecks((prev) => ({ ...prev, [slug]: data }));
      }
    } catch {} finally {
      setCheckingSlug('');
    }
  };

  const handleTestPost = async (ch: DzenPublicChannel) => {
    setNotice('');
    try {
      const res = await fetch('/api/dzen/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          channelId: ch.id,
          title: `Проверочная запись: ${ch.name}`,
          bodyText: `Это тестовая публикация для проверки RSS-ленты канала «${ch.name}». Она помогает убедиться, что заголовок, текст и ссылка корректно читаются Студией Дзена.`,
          coverUrl: ch.coverUrl || undefined,
          sourceType: 'test',
          skipDedup: true
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice(data?.error || 'Не удалось добавить тестовый пост.');
        return;
      }
      setNotice(`Тестовая запись добавлена в RSS-ленту «${ch.name}».`);
      await loadData();
      await handleCheckReadiness(ch.slug);
    } catch {
      setNotice('Ошибка добавления тестовой записи.');
    }
  };

  const handleDelete = async (ch: DzenPublicChannel) => {
    setNotice('');
    try {
      const res = await fetch(`/api/dzen/channels/${encodeURIComponent(ch.id)}`, {
        method: 'DELETE',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice(data?.error || 'Не удалось удалить канал.');
        return;
      }
      setNotice(`Канал «${ch.name}» удалён.`);
      await loadData();
    } catch {}
  };

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
      <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 backdrop-blur-xl p-4 sm:p-5 space-y-3.5 min-w-0">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="p-2 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shrink-0">
              <Newspaper className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 to-sky-600 bg-clip-text text-transparent break-words">
                Дзен · Личные RSS-ленты и @zen_sync_bot ({channels.length})
              </h3>
              <p className="text-[14px] text-slate-700 font-medium break-words">
                Создавайте канал Дзена в 1 клик, получайте свою RSS 2.0-ленту и публикуйте из редактора и сценариев
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditingChannel(null);
                setModalOpen(true);
              }}
              className="h-10 px-3.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Добавить канал</span>
            </button>
            <button
              type="button"
              onClick={() => setExpanded((p) => !p)}
              className="h-10 px-3 rounded-xl bg-white/85 border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1 cursor-pointer"
            >
              {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              <span>{expanded ? 'Скрыть' : 'Показать'}</span>
            </button>
          </div>
        </div>

        {notice && (
          <div className="p-3 rounded-2xl bg-white/90 border border-pink-300 text-[14px] font-bold text-slate-900 break-words">
            {notice}
          </div>
        )}

        {expanded && (
          <div className="space-y-3 min-w-0">
            {/* Clean user-facing instructions (no admin domain verification UI here!) */}
            <div className="rounded-2xl bg-white/75 border border-pink-300 p-3 space-y-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setGuideOpen((p) => !p)}
                className="w-full flex items-center justify-between gap-2 text-left text-[14px] font-extrabold text-slate-900 cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <HelpCircle className="w-4 h-4 text-pink-600 shrink-0" />
                  <span className="break-words">Как подключить свой канал в Дзене (2 способа)</span>
                </span>
                {guideOpen ? (
                  <ChevronUp className="w-4 h-4 text-pink-600 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-pink-600 shrink-0" />
                )}
              </button>

              {guideOpen && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-pink-200 text-[14px] text-slate-800">
                  <div className="p-3 rounded-xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-200 space-y-1.5">
                    <div className="font-extrabold text-slate-900">
                      Способ 1 · Через @zen_sync_bot (быстрый)
                    </div>
                    <p className="leading-snug break-words">
                      1. Откройте официального бота Дзена <b>@zen_sync_bot</b> и привяжите ваш Telegram-канал к каналу в Дзене (1 канал TG = 1 канал Дзена).
                    </p>
                    <p className="leading-snug break-words">
                      2. Здесь нажмите «Добавить канал» → режим <b>@zen_sync_bot</b> и сохраните ссылку на Telegram-канал.
                    </p>
                    <p className="leading-snug text-slate-700 break-words">
                      Подходит всем без сайта и без подтверждения домена.
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-200 space-y-1.5">
                    <div className="font-extrabold text-slate-900">
                      Способ 2 · Через свою RSS 2.0-ленту
                    </div>
                    <p className="leading-snug break-words">
                      1. Нажмите «Добавить канал» → режим <b>RSS 2.0-лента</b> и скопируйте вашу уникальную ссылку.
                    </p>
                    <p className="leading-snug break-words">
                      2. Наполните ленту через вкладку <b>«Посты» → «Дзен»</b> или сценарий (нужно минимум 10 статей, из них 3 за последние 30 дней).
                    </p>
                    <p className="leading-snug text-slate-700 break-words">
                      3. Нажмите «Проверить готовность», затем добавьте ссылку в Студии Дзена в разделе <b>«Настройки» → «Свой сайт» → «Настроить трансляцию материалов»</b>. Если Студия Дзена запросит подтверждение домена, используйте свой сайт или обратитесь к администратору.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {loading ? (
              <div className="flex items-center gap-2 text-[14px] font-bold text-slate-800 py-2">
                <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
                <span>Загружаем каналы Дзена...</span>
              </div>
            ) : channels.length === 0 ? (
              <div className="p-4 rounded-2xl bg-white/80 border border-pink-300 text-[14px] text-slate-800 space-y-2">
                <p className="font-bold">Пока нет подключённых каналов Дзена.</p>
                <p className="break-words">
                  Нажмите «Добавить канал», чтобы получить персональную RSS-ленту вида{' '}
                  <span className="font-mono text-pink-700">/rss/dzen/feed/ваш-канал.xml</span> или сохранить связку с{' '}
                  <span className="font-bold">@zen_sync_bot</span>.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 min-w-0">
                {channels.map((ch) => {
                  const check = checks[ch.slug];
                  return (
                    <div
                      key={ch.id}
                      className="rounded-2xl bg-white/80 border border-pink-300 p-3.5 space-y-2.5 min-w-0"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[15px] font-extrabold text-slate-900 break-words">
                              {ch.name}
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold">
                              {ch.mode === 'zen_sync_bot' ? '@zen_sync_bot' : 'RSS 2.0'}
                            </span>
                            {!ch.isOwn && (
                              <span className="text-[14px] font-semibold text-pink-700">
                                {ch.ownerName}
                              </span>
                            )}
                          </div>
                          <div className="text-[14px] text-slate-700 break-words">
                            Рубрика: {ch.category} · Публикаций в ленте: <b>{ch.postsCount}</b>
                            {ch.mode === 'zen_sync_bot' && ch.tgChannelHandle ? ` · TG: ${ch.tgChannelHandle}` : ''}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {ch.isOwn && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingChannel(ch);
                                setModalOpen(true);
                              }}
                              className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Settings2 className="w-4 h-4 text-pink-600" />
                              <span>Изменить</span>
                            </button>
                          )}
                          {ch.isOwn && (
                            <button
                              type="button"
                              onClick={() => handleDelete(ch)}
                              className="h-9 px-3 rounded-xl bg-white border border-rose-300 text-rose-700 text-[14px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                              <span>Удалить</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="p-2.5 rounded-xl bg-gradient-to-r from-sky-50 via-pink-50 to-orange-50 border border-pink-200 flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
                        <span className="flex-1 text-[14px] font-mono text-slate-900 break-all min-w-0">
                          {ch.feedUrl}
                        </span>
                        <div className="flex flex-wrap gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => copyText(ch.feedUrl, ch.id)}
                            className="h-9 px-3 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            {copiedKey === ch.id ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                            <span>{copiedKey === ch.id ? 'Скопировано' : 'Копировать RSS'}</span>
                          </button>
                          <a
                            href={ch.pageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1"
                          >
                            <ExternalLink className="w-4 h-4 text-pink-600" />
                            <span>Страница</span>
                          </a>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCheckReadiness(ch.slug)}
                          disabled={checkingSlug === ch.slug}
                          className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          {checkingSlug === ch.slug ? (
                            <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
                          ) : (
                            <RefreshCw className="w-4 h-4 text-pink-600" />
                          )}
                          <span>Проверить готовность</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTestPost(ch)}
                          className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Sparkles className="w-4 h-4 text-orange-500" />
                          <span>Тестовый пост в RSS</span>
                        </button>
                      </div>

                      {check && (
                        <div className="p-3 rounded-xl bg-white/90 border border-pink-200 text-[14px] text-slate-900 space-y-1">
                          <div className="font-bold">
                            Всего: {check.totalItems} · За 30 дней: {check.last30DaysItems} · С обложкой: {check.withCoverCount} ·{' '}
                            {check.meetsInitialDzenRules ? 'Готово для подключения в Студии Дзена' : 'Нужно ещё наполнить ленту'}
                          </div>
                          {check.warnings.map((w, idx) => (
                            <div key={idx} className="text-orange-700 font-medium break-words">• {w}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {modalOpen && (
        <DzenChannelModal
          userId={userId}
          categories={categories}
          editingChannel={editingChannel}
          onClose={() => setModalOpen(false)}
          onSaved={loadData}
        />
      )}
    </div>
  );
};
