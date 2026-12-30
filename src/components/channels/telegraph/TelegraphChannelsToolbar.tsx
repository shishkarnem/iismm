import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  FileText,
  HelpCircle,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2
} from 'lucide-react';
import { TelegraphAccountModal } from './TelegraphAccountModal';
import { TelegraphPostItem, TelegraphPublicAccount } from './types';

export interface TelegraphChannelsToolbarProps {
  userId: string;
}

export const TelegraphChannelsToolbar: React.FC<TelegraphChannelsToolbarProps> = ({ userId }) => {
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<TelegraphPublicAccount[]>([]);
  const [expanded, setExpanded] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<TelegraphPublicAccount | null>(null);
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');
  const [openPostsId, setOpenPostsId] = useState('');
  const [postsByAccount, setPostsByAccount] = useState<Record<string, TelegraphPostItem[]>>({});
  const [loadingPostsId, setLoadingPostsId] = useState('');
  const [authLinkNotice, setAuthLinkNotice] = useState<{ accountId: string; url: string } | null>(null);

  const loadData = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/telegraph/accounts?userId=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      }
    } catch {
      setNotice('Не удалось загрузить аккаунты Telegraph.');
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
      const res = await fetch(`/api/telegraph/posts?accountId=${encodeURIComponent(accountId)}&limit=15`, {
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

  const handleVerify = async (acc: TelegraphPublicAccount) => {
    setBusyId(acc.id);
    setNotice('');
    try {
      const res = await fetch(`/api/telegraph/accounts/${encodeURIComponent(acc.id)}/verify`, {
        method: 'POST',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setNotice(data?.error || 'Не удалось проверить аккаунт Telegraph.');
      } else {
        setNotice(`Аккаунт «${acc.shortName}» проверен · статей на Telegra.ph: ${data.pageCount ?? 0}.`);
      }
      await loadData();
    } catch {
      setNotice('Ошибка проверки аккаунта Telegraph.');
    } finally {
      setBusyId('');
    }
  };

  const handleTestPublish = async (acc: TelegraphPublicAccount) => {
    setBusyId(acc.id);
    setNotice('');
    try {
      const res = await fetch('/api/telegraph/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          accountId: acc.id,
          title: `Проверка Telegraph: ${acc.shortName}`,
          bodyText: `<p>Это тестовая статья для проверки публикации из платформы в аккаунт <strong>${acc.shortName}</strong>.</p><p>Заголовки, абзацы, списки, цитаты и изображения конвертируются автоматически.</p>`,
          sourceType: 'test',
          skipDedup: true
        })
      });
      const data = await res.json().catch(() => null);
      const first = Array.isArray(data?.results) ? data.results[0] : null;
      if (!res.ok || !data?.ok || !first?.ok) {
        setNotice(first?.error || data?.error || 'Не удалось опубликовать тестовую статью.');
      } else {
        setNotice(`Тестовая статья опубликована: ${first.url}`);
        await loadData();
        if (openPostsId === acc.id) await loadAccountPosts(acc.id);
      }
    } catch {
      setNotice('Ошибка тестовой публикации.');
    } finally {
      setBusyId('');
    }
  };

  const handleGetAuthLink = async (acc: TelegraphPublicAccount) => {
    setBusyId(acc.id);
    setNotice('');
    try {
      const res = await fetch(`/api/telegraph/accounts/${encodeURIComponent(acc.id)}/auth-link`, {
        method: 'POST',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.authUrl) {
        setNotice(data?.error || 'Не удалось получить ссылку входа на Telegra.ph.');
      } else {
        setAuthLinkNotice({ accountId: acc.id, url: data.authUrl });
      }
    } catch {
      setNotice('Ошибка получения ссылки входа.');
    } finally {
      setBusyId('');
    }
  };

  const handleRotateToken = async (acc: TelegraphPublicAccount) => {
    setBusyId(acc.id);
    setNotice('');
    try {
      const res = await fetch(`/api/telegraph/accounts/${encodeURIComponent(acc.id)}/revoke`, {
        method: 'POST',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setNotice(data?.error || 'Не удалось перевыпустить токен.');
      } else {
        setNotice(`Токен для «${acc.shortName}» успешно обновлён (${data.tokenHint}).`);
        await loadData();
      }
    } catch {
      setNotice('Ошибка перевыпуска токена.');
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = async (acc: TelegraphPublicAccount) => {
    setBusyId(acc.id);
    setNotice('');
    try {
      const res = await fetch(`/api/telegraph/accounts/${encodeURIComponent(acc.id)}`, {
        method: 'DELETE',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setNotice(data?.error || 'Не удалось отключить аккаунт.');
        return;
      }
      setNotice(`Аккаунт «${acc.shortName}» отключён от платформы.`);
      await loadData();
    } catch {} finally {
      setBusyId('');
    }
  };

  const handleRefreshViews = async (accountId: string, postId: string) => {
    try {
      const res = await fetch(`/api/telegraph/posts/${encodeURIComponent(postId)}/refresh-views`, {
        method: 'POST',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setPostsByAccount((prev) => ({
          ...prev,
          [accountId]: (prev[accountId] || []).map((p) => (p.id === postId ? { ...p, views: data.views } : p))
        }));
      }
    } catch {}
  };

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
      <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 backdrop-blur-xl p-4 sm:p-5 space-y-3.5 min-w-0">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="p-2 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 to-sky-600 bg-clip-text text-transparent break-words">
                Telegraph · Лонгриды на telegra.ph ({accounts.length})
              </h3>
              <p className="text-[14px] text-slate-700 font-medium break-words">
                Создайте аккаунт в 1 клик и публикуйте красивые статьи с фото и ссылками из редактора и сценариев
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
          <div className="p-3 rounded-2xl bg-white/90 border border-pink-300 text-[14px] font-bold text-slate-900 break-all">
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
                  <span className="break-words">Как работает Telegraph (лимиты и возможности)</span>
                </span>
                {guideOpen ? (
                  <ChevronUp className="w-4 h-4 text-pink-600 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-pink-600 shrink-0" />
                )}
              </button>
              {guideOpen && (
                <div className="pt-2 border-t border-pink-200 text-[14px] text-slate-800 space-y-1.5">
                  <p className="break-words">
                    • <b>Подключение в 1 клик:</b> не нужно подтверждать домен, создавать ботов или получать API-ключи — мы создаём аккаунт на <b>telegra.ph</b> автоматически.
                  </p>
                  <p className="break-words">
                    • <b>Разметка:</b> автоматически конвертируем Markdown, HTML и Telegram-блоки (заголовки, списки, цитаты, таблицы в списки, ссылки, все картинки и MP4-видео).
                  </p>
                  <p className="break-words">
                    • <b>Лимиты Telegraph:</b> заголовок до 256 симв., автор до 128 симв., объём статьи до <b>64 КБ</b> JSON (автоматически контролируем размер при публикации).
                  </p>
                  <p className="break-words">
                    • <b>Важно:</b> API Telegra.ph не поддерживает удаление уже опубликованных страниц — но их можно редактировать и обновлять просмотры.
                  </p>
                </div>
              )}
            </div>

            {loading ? (
              <div className="flex items-center gap-2 text-[14px] font-bold text-slate-800 py-2">
                <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
                <span>Загружаем аккаунты Telegraph...</span>
              </div>
            ) : accounts.length === 0 ? (
              <div className="p-4 rounded-2xl bg-white/80 border border-pink-300 text-[14px] text-slate-800 space-y-1.5">
                <p className="font-bold">Пока нет подключённых аккаунтов Telegraph.</p>
                <p className="break-words">
                  Нажмите «Подключить» → «Создать в 1 клик», чтобы сразу публиковать лонгриды с Instant View в Telegram.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 min-w-0">
                {accounts.map((acc) => {
                  const isBusy = busyId === acc.id;
                  const postsOpen = openPostsId === acc.id;
                  const posts = postsByAccount[acc.id] || [];
                  return (
                    <div
                      key={acc.id}
                      className="rounded-2xl bg-white/80 border border-pink-300 p-3.5 space-y-2.5 min-w-0"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[15px] font-extrabold text-slate-900 break-words">
                              {acc.shortName}
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold">
                              {acc.status === 'active' ? 'Активен' : 'Нужна проверка'}
                            </span>
                            {!acc.isOwn && (
                              <span className="text-[14px] font-semibold text-pink-700">
                                {acc.ownerName}
                              </span>
                            )}
                          </div>
                          <div className="text-[14px] text-slate-700 break-words">
                            Автор: <b>{acc.authorName || 'Не указан'}</b> · Статей на telegra.ph: <b>{acc.pageCount}</b> · Из платформы: <b>{acc.postsCount}</b> · Токен: <span className="font-mono">{acc.tokenHint}</span>
                          </div>
                          {acc.lastCheckMessage && (
                            <div className="text-[14px] text-slate-600 break-words">{acc.lastCheckMessage}</div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {acc.isOwn && (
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
                          )}
                          {acc.isOwn && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDelete(acc)}
                              className="h-9 px-3 rounded-xl bg-white border border-rose-300 text-rose-700 text-[14px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                            >
                              <Trash2 className="w-4 h-4" />
                              <span>Удалить</span>
                            </button>
                          )}
                        </div>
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
                          onClick={() => handleTestPublish(acc)}
                          className="h-9 px-3 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>Тестовая статья</span>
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
                          <span>{postsOpen ? 'Скрыть статьи' : 'Опубликованные'}</span>
                        </button>
                        {acc.isOwn && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleGetAuthLink(acc)}
                            className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <ExternalLink className="w-4 h-4 text-sky-600" />
                            <span>Войти в Telegra.ph</span>
                          </button>
                        )}
                        {acc.isOwn && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRotateToken(acc)}
                            className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <KeyRound className="w-4 h-4 text-orange-500" />
                            <span>Обновить токен</span>
                          </button>
                        )}
                      </div>

                      {authLinkNotice && authLinkNotice.accountId === acc.id && (
                        <div className="p-3 rounded-xl bg-gradient-to-r from-sky-50 via-pink-50 to-orange-50 border border-pink-300 text-[14px] space-y-1">
                          <div className="font-bold text-slate-900">
                            Одноразовая ссылка для входа в этот аккаунт Telegra.ph (действует 5 мин.):
                          </div>
                          <a
                            href={authLinkNotice.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-pink-700 font-bold underline break-all"
                          >
                            {authLinkNotice.url}
                          </a>
                        </div>
                      )}

                      {postsOpen && (
                        <div className="p-3 rounded-xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-200 space-y-2 min-w-0">
                          {loadingPostsId === acc.id ? (
                            <div className="flex items-center gap-2 text-[14px] font-bold text-slate-800">
                              <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
                              <span>Загружаем статьи...</span>
                            </div>
                          ) : posts.length === 0 ? (
                            <p className="text-[14px] text-slate-700">
                              Из платформы пока не было публикаций на этот аккаунт.
                            </p>
                          ) : (
                            <div className="space-y-2">
                              {posts.map((p) => (
                                <div
                                  key={p.id}
                                  className="p-2.5 rounded-xl bg-white/90 border border-pink-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0"
                                >
                                  <div className="min-w-0">
                                    <a
                                      href={p.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-[14px] font-extrabold text-pink-700 hover:underline break-words flex items-center gap-1"
                                    >
                                      <span>{p.title}</span>
                                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                    </a>
                                    <div className="text-[14px] text-slate-600">
                                      {new Date(p.publishedAt).toLocaleDateString('ru-RU')} · {p.sourceType === 'scenario' ? 'Сценарий' : p.sourceType === 'test' ? 'Тест' : 'Редактор'}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleRefreshViews(acc.id, p.id)}
                                    className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-center"
                                  >
                                    <Eye className="w-4 h-4 text-pink-600" />
                                    <span>{p.views}</span>
                                  </button>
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
        <TelegraphAccountModal
          userId={userId}
          editingAccount={editingAccount}
          onClose={() => setModalOpen(false)}
          onSaved={loadData}
        />
      )}
    </div>
  );
};
