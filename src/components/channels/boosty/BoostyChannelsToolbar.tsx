import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  Flame,
  HelpCircle,
  Loader2,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2
} from 'lucide-react';
import { BoostyAccountModal } from './BoostyAccountModal';
import {
  BOOSTY_ACCESS_LABELS,
  BOOSTY_MODE_LABELS,
  BoostyPostItem,
  BoostyPublicAccount
} from './types';

export interface BoostyChannelsToolbarProps {
  userId: string;
}

export const BoostyChannelsToolbar: React.FC<BoostyChannelsToolbarProps> = ({ userId }) => {
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<BoostyPublicAccount[]>([]);
  const [expanded, setExpanded] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<BoostyPublicAccount | null>(null);
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');
  const [openPostsId, setOpenPostsId] = useState('');
  const [postsByAccount, setPostsByAccount] = useState<Record<string, BoostyPostItem[]>>({});
  const [loadingPostsId, setLoadingPostsId] = useState('');
  const [copiedId, setCopiedId] = useState('');

  const loadData = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/boosty/accounts?userId=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      }
    } catch {
      setNotice('Не удалось загрузить блоги Boosty.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadAccountPosts = async (accountId: string) => {
    setLoadingPostsId(accountId);
    try {
      const res = await fetch(`/api/boosty/posts?accountId=${encodeURIComponent(accountId)}&limit=15`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setPostsByAccount((prev) => ({ ...prev, [accountId]: Array.isArray(data.posts) ? data.posts : [] }));
      }
    } catch {} finally {
      setLoadingPostsId('');
    }
  };

  const handleVerify = async (acc: BoostyPublicAccount) => {
    setBusyId(acc.id);
    setNotice('');
    try {
      const res = await fetch(`/api/boosty/accounts/${encodeURIComponent(acc.id)}/verify`, {
        method: 'POST',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setNotice(data?.error || 'Не удалось проверить блог Boosty.');
      } else if (data.profile?.verifiedLive) {
        setNotice(
          `Блог «${acc.displayName}» проверен онлайн · подписчиков: ${data.profile.followersCount}, постов: ${data.profile.postCount}.`
        );
      } else {
        setNotice(data.warning || 'Конвертер Boosty активен; публичный API временно не ответил.');
      }
      await loadData();
    } catch {
      setNotice('Ошибка проверки блога Boosty.');
    } finally {
      setBusyId('');
    }
  };

  const handleTestPost = async (acc: BoostyPublicAccount) => {
    setBusyId(acc.id);
    setNotice('');
    try {
      const res = await fetch('/api/boosty/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          accountId: acc.id,
          title: `Тест Boosty: ${acc.displayName}`,
          bodyText: `<h2>Проверка конвертера Boosty</h2><p>Посты из Telegram, ВКонтакте, Одноклассников и Дзена автоматически очищаются от лишних тегов, кнопок и UTM-меток.</p><ul><li>Заголовок до 180 символов</li><li>Автотизер для закрытых записей</li><li>До 10 тегов и 20 изображений</li></ul>`,
          tags: acc.defaultTags || 'boosty, тест, контент',
          accessLevel: acc.defaultAccessLevel,
          priceRub: acc.defaultPriceRub,
          sourceType: 'test',
          skipDedup: true
        })
      });
      const data = await res.json().catch(() => null);
      const first = Array.isArray(data?.results) ? data.results[0] : null;
      if (!res.ok || !data?.ok || !first?.ok) {
        setNotice(first?.error || data?.error || 'Не удалось выполнить тест Boosty.');
      } else if (first.status === 'published') {
        setNotice(`Тестовый пост отправлен через Webhook: ${first.url}`);
      } else {
        setNotice('Тестовый пост подготовлен для Boosty — откройте «Посты и заготовки» ниже, скопируйте в 1 клик и вставьте в редактор Boosty!');
      }
      await loadData();
      if (openPostsId === acc.id) await loadAccountPosts(acc.id);
    } catch {
      setNotice('Ошибка тестового запуска Boosty.');
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = async (acc: BoostyPublicAccount) => {
    setBusyId(acc.id);
    setNotice('');
    try {
      const res = await fetch(`/api/boosty/accounts/${encodeURIComponent(acc.id)}`, {
        method: 'DELETE',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setNotice(data?.error || 'Не удалось отключить блог Boosty.');
        return;
      }
      setNotice(`Блог «${acc.displayName}» отключён.`);
      await loadData();
    } catch {} finally {
      setBusyId('');
    }
  };

  const copyPostBundle = async (post: BoostyPostItem) => {
    const tagsStr = post.tags ? `\n\nТеги: ${post.tags}` : '';
    const teaserPart =
      post.teaserText && post.accessLevel !== 'public'
        ? `\n\n--- Тизер (виден всем) ---\n${post.teaserText}\n--- Полный пост ---`
        : '';
    const full = `${post.title}${teaserPart}\n\n${post.bodyText}${tagsStr}`.trim();
    try {
      await navigator.clipboard.writeText(full);
      setCopiedId(post.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === post.id ? '' : prev)), 2000);
    } catch {}
  };

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
      <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 backdrop-blur-xl p-4 sm:p-5 space-y-3.5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="p-2 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shrink-0">
              <Flame className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 to-sky-600 bg-clip-text text-transparent break-words">
                Boosty · Платные и открытые посты ({accounts.length})
              </h3>
              <p className="text-[14px] text-slate-700 font-medium break-words">
                Кросспостинг из Telegram, ВК, ОК и Дзена: конвертер с автотизером, уровнями доступа, тегами до 10 шт. и опциональным Webhook-мостом
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditingAccount(null);
                setModalOpen(true);
              }}
              className="h-10 px-3.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Подключить</span>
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
            <div className="rounded-2xl bg-white/75 border border-pink-300 p-3 space-y-2 min-w-0">
              <button
                type="button"
                onClick={() => setGuideOpen((p) => !p)}
                className="w-full flex items-center justify-between gap-2 text-left text-[14px] font-extrabold text-slate-900 cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <HelpCircle className="w-4 h-4 text-pink-600 shrink-0" />
                  <span className="break-words">Как работает перенос из Telegram и других соцсетей в Boosty</span>
                </span>
                {guideOpen ? <ChevronUp className="w-4 h-4 text-pink-600 shrink-0" /> : <ChevronDown className="w-4 h-4 text-pink-600 shrink-0" />}
              </button>
              {guideOpen && (
                <div className="pt-2 border-t border-pink-200 text-[14px] text-slate-800 space-y-1.5">
                  <p className="break-words">
                    • <b>Быстрое подключение (без паролей):</b> вставьте ссылку <code>boosty.to/ваш-блог</code> — мы подтянем название, аватар и счётчики из публичного API Boosty.
                  </p>
                  <p className="break-words">
                    • <b>Из Telegram, ВК, ОК, Дзена и RSS:</b> добавьте блок «Публикация в Boosty» в любой сценарий — текст очистится от HTML/кнопок/UTM, соберётся заголовок (≤180 симв.), тизер для платных постов, до 10 тегов и до 20 фото.
                  </p>
                  <p className="break-words">
                    • <b>Автопостинг через Webhook:</b> поскольку у Boosty нет публичного OAuth API для публикации, для полной автоматизации можно подключить свой Webhook-мост (токен шифруется на сервере).
                  </p>
                </div>
              )}
            </div>

            {loading ? (
              <div className="flex items-center gap-2 text-[14px] font-bold text-slate-800 py-2">
                <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
                <span>Загружаем блоги Boosty...</span>
              </div>
            ) : accounts.length === 0 ? (
              <div className="p-4 rounded-2xl bg-white/80 border border-pink-300 text-[14px] text-slate-800 space-y-1.5">
                <p className="font-bold">Пока нет подключённых блогов Boosty.</p>
                <p className="break-words">
                  Нажмите «Подключить», вставьте ссылку на свой блог Boosty — и переносите посты из Telegram и других соцсетей в редакторе, кросспостинге и сценариях.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 min-w-0">
                {accounts.map((acc) => {
                  const isBusy = busyId === acc.id;
                  const postsOpen = openPostsId === acc.id;
                  const posts = postsByAccount[acc.id] || [];
                  return (
                    <div key={acc.id} className="rounded-2xl bg-white/80 border border-pink-300 p-3.5 space-y-2.5 min-w-0">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
                        <div className="flex items-start gap-3 min-w-0">
                          {acc.avatarUrl ? (
                            <img
                              src={acc.avatarUrl}
                              alt={acc.displayName}
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-2xl object-cover border border-pink-300 shrink-0"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center font-extrabold text-[15px] shrink-0">
                              B
                            </div>
                          )}
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <a
                                href={acc.profileUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[15px] font-extrabold text-pink-700 hover:underline break-words flex items-center gap-1"
                              >
                                <span>{acc.displayName}</span>
                                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                              </a>
                              <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold">
                                {BOOSTY_MODE_LABELS[acc.publishMode]}
                              </span>
                              <span className="px-2 py-0.5 rounded-lg bg-white border border-pink-300 text-slate-900 text-[14px] font-bold">
                                {BOOSTY_ACCESS_LABELS[acc.defaultAccessLevel]}
                                {acc.defaultAccessLevel === 'paid' && acc.defaultPriceRub > 0
                                  ? ` · ${acc.defaultPriceRub} ₽`
                                  : ''}
                              </span>
                              {!acc.isOwn && <span className="text-[14px] font-semibold text-pink-700">{acc.ownerName}</span>}
                            </div>
                            <div className="text-[14px] text-slate-700 break-words">
                              Подписчиков: <b>{acc.followersCount}</b> · Постов в блоге: <b>{acc.postCount}</b> · Из платформы: <b>{acc.postsCount}</b>
                            </div>
                            {acc.lastCheckMessage && (
                              <div className="text-[14px] text-slate-600 break-words">{acc.lastCheckMessage}</div>
                            )}
                          </div>
                        </div>

                        {acc.isOwn && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAccount(acc);
                                setModalOpen(true);
                              }}
                              className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Settings2 className="w-4 h-4 text-pink-600" />
                              <span>Изменить</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDelete(acc)}
                              className="h-9 px-3 rounded-xl bg-white border border-rose-300 text-rose-700 text-[14px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                            >
                              <Trash2 className="w-4 h-4" />
                              <span>Удалить</span>
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleVerify(acc)}
                          className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw className={`w-4 h-4 text-pink-600 ${isBusy ? 'animate-spin' : ''}`} />
                          <span>Проверить</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTestPost(acc)}
                          className="h-9 px-3 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>{acc.publishMode === 'webhook' ? 'Тест Webhook' : 'Тест конвертера'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (postsOpen) {
                              setOpenPostsId('');
                            } else {
                              setOpenPostsId(acc.id);
                              await loadAccountPosts(acc.id);
                            }
                          }}
                          className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileText className="w-4 h-4 text-pink-600" />
                          <span>{postsOpen ? 'Скрыть посты' : 'Посты и заготовки'}</span>
                        </button>
                        <a
                          href={acc.newPostUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-pink-700 text-[14px] font-bold flex items-center gap-1.5"
                        >
                          <ExternalLink className="w-4 h-4" />
                          <span>Новый пост</span>
                        </a>
                      </div>

                      {postsOpen && (
                        <div className="p-3 rounded-xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-200 space-y-2 min-w-0">
                          {loadingPostsId === acc.id ? (
                            <div className="flex items-center gap-2 text-[14px] font-bold text-slate-800">
                              <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
                              <span>Загружаем посты...</span>
                            </div>
                          ) : posts.length === 0 ? (
                            <p className="text-[14px] text-slate-700">
                              Пока нет сохранённых или опубликованных постов для этого блога Boosty.
                            </p>
                          ) : (
                            <div className="space-y-2">
                              {posts.map((p) => (
                                <div
                                  key={p.id}
                                  className="p-2.5 rounded-xl bg-white/90 border border-pink-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0"
                                >
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="text-[14px] font-extrabold text-slate-900 break-words">
                                      {p.title}
                                    </div>
                                    <div className="text-[14px] text-slate-600 break-words">
                                      {p.status === 'published' ? 'Опубликовано (Webhook)' : 'Готово к вставке'} ·{' '}
                                      {BOOSTY_ACCESS_LABELS[p.accessLevel]}
                                      {p.accessLevel === 'paid' && p.priceRub > 0 ? ` (${p.priceRub} ₽)` : ''} ·{' '}
                                      {new Date(p.publishedAt).toLocaleDateString('ru-RU')} ·{' '}
                                      {p.sourceType === 'scenario' ? 'Сценарий' : p.sourceType === 'test' ? 'Тест' : 'Редактор'}
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => copyPostBundle(p)}
                                      className="h-9 px-3 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                      {copiedId === p.id ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                      <span>{copiedId === p.id ? 'Скопировано' : 'Копировать'}</span>
                                    </button>
                                    {p.url && (
                                      <a
                                        href={p.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-pink-700 text-[14px] font-bold flex items-center gap-1"
                                      >
                                        <ExternalLink className="w-4 h-4" />
                                        <span>Открыть</span>
                                      </a>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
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
        <BoostyAccountModal
          userId={userId}
          editingAccount={editingAccount}
          onClose={() => setModalOpen(false)}
          onSaved={loadData}
        />
      )}
    </div>
  );
};
