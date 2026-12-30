import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  HelpCircle,
  Loader2,
  PenSquare,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
  Users
} from 'lucide-react';
import { LjAccountModal } from './LjAccountModal';
import { LJ_SECURITY_LABELS, LjPostItem, LjPublicAccount } from './types';

export interface LjChannelsToolbarProps {
  userId: string;
}

export const LjChannelsToolbar: React.FC<LjChannelsToolbarProps> = ({ userId }) => {
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<LjPublicAccount[]>([]);
  const [expanded, setExpanded] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<LjPublicAccount | null>(null);
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');
  const [openPostsId, setOpenPostsId] = useState('');
  const [postsByAccount, setPostsByAccount] = useState<Record<string, LjPostItem[]>>({});
  const [loadingPostsId, setLoadingPostsId] = useState('');

  const loadData = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/livejournal/accounts?userId=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      }
    } catch {
      setNotice('Не удалось загрузить аккаунты LiveJournal.');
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
      const res = await fetch(`/api/livejournal/posts?accountId=${encodeURIComponent(accountId)}&limit=15`, {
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

  const handleVerify = async (acc: LjPublicAccount) => {
    setBusyId(acc.id);
    setNotice('');
    try {
      const res = await fetch(`/api/livejournal/accounts/${encodeURIComponent(acc.id)}/verify`, {
        method: 'POST',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setNotice(data?.error || 'Не удалось проверить аккаунт LiveJournal.');
      } else {
        const commCount = Array.isArray(data.usejournals) ? data.usejournals.length : 0;
        setNotice(`Журнал «${acc.username}» проверен · доступно сообществ: ${commCount}.`);
      }
      await loadData();
    } catch {
      setNotice('Ошибка проверки аккаунта LiveJournal.');
    } finally {
      setBusyId('');
    }
  };

  const handleTestPublish = async (acc: LjPublicAccount) => {
    setBusyId(acc.id);
    setNotice('');
    try {
      const res = await fetch('/api/livejournal/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          accountId: acc.id,
          usejournal: acc.defaultJournal || acc.username,
          subject: `Проверка LiveJournal: ${acc.username}`,
          bodyText: `<p>Это тестовая запись для проверки публикации в журнал <strong>${acc.username}</strong>.</p><p>Заголовки, списки, цитаты, таблицы, тег &lt;lj-cut&gt; и изображения оформляются автоматически.</p>`,
          security: 'private',
          tags: 'тест, iismm',
          sourceType: 'test',
          skipDedup: true
        })
      });
      const data = await res.json().catch(() => null);
      const first = Array.isArray(data?.results) ? data.results[0] : null;
      if (!res.ok || !data?.ok || !first?.ok) {
        setNotice(first?.error || data?.error || 'Не удалось опубликовать тестовую запись.');
      } else {
        setNotice(`Приватная тестовая запись опубликована: ${first.url}`);
        await loadData();
        if (openPostsId === acc.id) await loadAccountPosts(acc.id);
      }
    } catch {
      setNotice('Ошибка тестовой публикации в LiveJournal.');
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = async (acc: LjPublicAccount) => {
    setBusyId(acc.id);
    setNotice('');
    try {
      const res = await fetch(`/api/livejournal/accounts/${encodeURIComponent(acc.id)}`, {
        method: 'DELETE',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setNotice(data?.error || 'Не удалось отключить журнал.');
        return;
      }
      setNotice(`Аккаунт «${acc.username}» отключён от платформы.`);
      await loadData();
    } catch {} finally {
      setBusyId('');
    }
  };

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
      <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 backdrop-blur-xl p-4 sm:p-5 space-y-3.5 min-w-0">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="p-2 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shrink-0">
              <PenSquare className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 to-sky-600 bg-clip-text text-transparent break-words">
                LiveJournal (ЖЖ) · Блоги и сообщества ({accounts.length})
              </h3>
              <p className="text-[14px] text-slate-700 font-medium break-words">
                Публикация в личный журнал и сообщества с поддержкой &lt;lj-cut&gt;, тегов, таблиц и настроек приватности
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
                  <span className="break-words">Как работает интеграция LiveJournal (2FA, сообщества, &lt;lj-cut&gt;)</span>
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
                    • <b>Безопасная авторизация:</b> используется официальный XML-RPC с проверкой challenge-response (c0). Пароль в базе не хранится — только зашифрованный MD5-хеш.
                  </p>
                  <p className="break-words">
                    • <b>Если включена 2FA:</b> в настройках безопасности livejournal.com создайте отдельный пароль приложения и укажите его при подключении.
                  </p>
                  <p className="break-words">
                    • <b>Сообщества (usejournal):</b> после проверки автоматически подтягиваются все сообщества, куда у вашего аккаунта есть права публикации.
                  </p>
                  <p className="break-words">
                    • <b>Оформление:</b> Markdown и HTML автоматически преобразуются под ЖЖ (заголовки, списки, таблицы, цитаты, картинки, видео MP4 и классический &lt;lj-cut&gt;). Тестовая кнопка публикует <b>личную (приватную)</b> запись.
                  </p>
                </div>
              )}
            </div>

            {loading ? (
              <div className="flex items-center gap-2 text-[14px] font-bold text-slate-800 py-2">
                <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
                <span>Загружаем аккаунты LiveJournal...</span>
              </div>
            ) : accounts.length === 0 ? (
              <div className="p-4 rounded-2xl bg-white/80 border border-pink-300 text-[14px] text-slate-800 space-y-1.5">
                <p className="font-bold">Пока нет подключённых журналов LiveJournal.</p>
                <p className="break-words">
                  Нажмите «Подключить», введите логин и пароль — мы сразу проверим вход и подтянем список доступных сообществ.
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
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <a
                              href={acc.journalUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[15px] font-extrabold text-pink-700 hover:underline break-words flex items-center gap-1"
                            >
                              <span>{acc.username}</span>
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            </a>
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
                            Доступ: <b>{LJ_SECURITY_LABELS[acc.defaultSecurity]}</b> · По умолчанию: <b>{acc.defaultJournal || acc.username}</b> · Записей из платформы: <b>{acc.postsCount}</b>
                          </div>
                          {acc.usejournals.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[14px] text-slate-800">
                              <Users className="w-4 h-4 text-sky-600 shrink-0" />
                              <span className="font-semibold">Сообщества:</span>
                              {acc.usejournals.slice(0, 6).map((j) => (
                                <span
                                  key={j}
                                  className="px-2 py-0.5 rounded-lg bg-white border border-pink-200 text-slate-900 font-semibold break-all"
                                >
                                  {j}
                                </span>
                              ))}
                              {acc.usejournals.length > 6 && (
                                <span className="text-slate-600 font-semibold">+{acc.usejournals.length - 6}</span>
                              )}
                            </div>
                          )}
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
                          <span>Тестовая запись (приват.)</span>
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
                          <span>{postsOpen ? 'Скрыть записи' : 'Опубликованные'}</span>
                        </button>
                      </div>

                      {postsOpen && (
                        <div className="p-3 rounded-xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 to-orange-50/90 border border-pink-200 space-y-2 min-w-0">
                          {loadingPostsId === acc.id ? (
                            <div className="flex items-center gap-2 text-[14px] font-bold text-slate-800">
                              <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
                              <span>Загружаем записи...</span>
                            </div>
                          ) : posts.length === 0 ? (
                            <p className="text-[14px] text-slate-700">
                              Из платформы пока не было публикаций в этот журнал.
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
                                      <span>{p.subject}</span>
                                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                    </a>
                                    <div className="text-[14px] text-slate-600 break-words">
                                      {p.journal} · {LJ_SECURITY_LABELS[p.security]} · {new Date(p.publishedAt).toLocaleDateString('ru-RU')} · {p.sourceType === 'scenario' ? 'Сценарий' : p.sourceType === 'test' ? 'Тест' : 'Редактор'}
                                    </div>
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
        <LjAccountModal
          userId={userId}
          editingAccount={editingAccount}
          onClose={() => setModalOpen(false)}
          onSaved={loadData}
        />
      )}
    </div>
  );
};
