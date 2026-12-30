import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  Settings2,
  ShieldCheck,
  UserCircle2,
  Users
} from 'lucide-react';
import { OkAccountPublic, OkTargetPublic } from './types';
import { OkAuthModal } from './OkAuthModal';
import { OkTargetsModal } from './OkTargetsModal';
import { OkLimitsDashboardPanel } from './OkLimitsDashboardPanel';
import { OkMobileSectionNav, OkMobileSectionId } from './mobile/OkMobileSectionNav';
import { OkTargetSettingsDrawer } from './mobile/OkTargetSettingsDrawer';

export interface OkChannelsToolbarProps {
  userId: string;
}

interface OkCapabilitiesResponse {
  profile?: boolean;
  groups?: boolean;
  photos?: boolean;
  videos?: boolean;
  momentsApi?: boolean;
  momentsNote?: string;
  error?: string;
}

const DEFAULT_COLLAPSED = 6;

export const OkChannelsToolbar: React.FC<OkChannelsToolbarProps> = ({ userId }) => {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [connected, setConnected] = useState(false);
  const [account, setAccount] = useState<OkAccountPublic | null>(null);
  const [teamAccounts, setTeamAccounts] = useState<OkAccountPublic[]>([]);
  const [targets, setTargets] = useState<OkTargetPublic[]>([]);
  const [redirectUri, setRedirectUri] = useState('https://iismm.ru/api/ok/callback');
  const [expanded, setExpanded] = useState(false);
  const [activeSection, setActiveSection] = useState<OkMobileSectionId>('status');
  const [openModal, setOpenModal] = useState<'none' | 'auth' | 'targets'>('none');
  const [settingsTarget, setSettingsTarget] = useState<OkTargetPublic | null>(null);
  const [capLoading, setCapLoading] = useState(false);
  const [caps, setCaps] = useState<OkCapabilitiesResponse | null>(null);

  const loadStatus = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/ok/status?userId=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) return;
      setConfigured(Boolean(data.configured));
      setConnected(Boolean(data.connected));
      setAccount(data.account || null);
      setTeamAccounts(Array.isArray(data.teamAccounts) ? data.teamAccounts : []);
      setTargets(Array.isArray(data.targets) ? data.targets : []);
      if (data.redirectUri) setRedirectUri(String(data.redirectUri));
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [userId]);

  const loadCapabilities = useCallback(async () => {
    if (!userId) return;
    setCapLoading(true);
    try {
      const res = await fetch(`/api/ok/capabilities?userId=${encodeURIComponent(userId)}`, {
        cache: 'no-store',
        headers: { 'x-user-id': userId }
      });
      const data = await res.json();
      if (res.ok && data?.ok && data.capabilities) {
        setCaps(data.capabilities);
      } else {
        setCaps({ error: data?.error || 'Не удалось проверить права токена OK.ru.' });
      }
    } catch {
      setCaps({ error: 'Ошибка соединения при проверке прав OK.ru.' });
    } finally {
      setCapLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (activeSection === 'rights' && !caps && !capLoading) {
      void loadCapabilities();
    }
  }, [activeSection, caps, capLoading, loadCapabilities]);

  const ownTargets = targets.filter((t) => t.isOwn);
  const ownSelected = ownTargets.filter((t) => t.isSelected).length;
  const teamOnlyCount = targets.length - ownTargets.length;
  const visibleTargets = expanded ? targets : targets.slice(0, DEFAULT_COLLAPSED);

  const capRows: Array<{ label: string; ok?: boolean; detail: string }> = [
    {
      label: 'Профиль и личная стена',
      ok: caps?.profile,
      detail: 'Публикация в личную ленту и чтение профиля'
    },
    {
      label: 'Управление группами',
      ok: caps?.groups,
      detail: 'Получение списка групп и постинг от имени сообщества'
    },
    {
      label: 'Загрузка фото и альбомов',
      ok: caps?.photos,
      detail: 'До 10 изображений на пост (автоконверсия WebP → JPEG)'
    },
    {
      label: 'Загрузка видео',
      ok: caps?.videos,
      detail: 'До 250 МБ на ролик с ожиданием обработки'
    },
    {
      label: 'API Историй / «Моментов» OK.ru',
      ok: caps?.momentsApi,
      detail:
        caps?.momentsNote ||
        'Зависит от прав приложения на apiok.ru. При ограничении доступен тизер со ссылкой в ленту.'
    }
  ];

  return (
    <>
      <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
        <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/82 via-pink-100/82 via-orange-100/82 via-pink-100/82 to-sky-100/82 backdrop-blur-xl px-3.5 py-3 space-y-3 min-w-0">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white font-extrabold text-[14px] flex items-center justify-center shrink-0">
                OK
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-extrabold text-slate-900 break-words">
                  Одноклассники (личная стена и группы)
                </div>
                <div className="text-[14px] text-slate-700 font-medium break-words">
                  {loading ? (
                    'Проверка базы данных...'
                  ) : account ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                      <span>
                        {account.fullName} · моих: {ownTargets.length}
                        {teamOnlyCount > 0 ? ` · команды: ${teamOnlyCount}` : ''}
                      </span>
                    </span>
                  ) : targets.length > 0 ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <Users className="w-4 h-4 text-pink-600 shrink-0" />
                      <span>Доступно площадок: {targets.length}</span>
                    </span>
                  ) : (
                    'Не привязан'
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setOpenModal('auth')}
                className="h-10 px-3.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Link2 className="w-4 h-4 shrink-0" />}
                <span>{connected ? 'Профиль OK.ru' : 'Привязать OK.ru'}</span>
              </button>

              <button
                type="button"
                onClick={() => setOpenModal('targets')}
                className="h-10 px-3.5 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Users className="w-4 h-4 text-pink-600 shrink-0" />
                <span>Выбрать ({ownSelected}/{ownTargets.length})</span>
              </button>
            </div>
          </div>

          {/* Mobile-safe single-screen section switcher (no horizontal scroll) */}
          <OkMobileSectionNav
            activeSection={activeSection}
            onChange={setActiveSection}
            targetsCount={targets.length}
          />

          {/* Section 1: Status & Profile */}
          {activeSection === 'status' && (
            <div className="space-y-2.5 min-w-0">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-2xl bg-white/75 border border-sky-300 text-[14px]">
                  <div className="text-slate-600 font-bold">Статус</div>
                  <div className="text-slate-900 font-extrabold mt-0.5 break-words">
                    {connected ? 'Подключено' : configured ? 'Готово к входу' : 'Нужна настройка OAuth'}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-white/75 border border-pink-300 text-[14px]">
                  <div className="text-slate-600 font-bold">Личка и группы</div>
                  <div className="text-slate-900 font-extrabold mt-0.5">
                    Выбрано {ownSelected} из {ownTargets.length}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-white/75 border border-orange-300 text-[14px]">
                  <div className="text-slate-600 font-bold">Команда</div>
                  <div className="text-slate-900 font-extrabold mt-0.5">
                    {teamOnlyCount > 0 ? `Доступно ещё ${teamOnlyCount}` : 'Общих площадок нет'}
                  </div>
                </div>
              </div>

              {teamAccounts.length > 0 && (
                <div className="px-3 py-2 rounded-xl bg-white/65 border border-pink-300/80 text-[14px] text-slate-800 flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-extrabold text-slate-900">Профили команды OK.ru:</span>
                  {teamAccounts.map((ta) => (
                    <span
                      key={ta.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-xl bg-gradient-to-r from-sky-100/90 via-pink-100/90 to-orange-100/90 border border-pink-300 text-[14px] font-bold text-slate-900"
                    >
                      <UserCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                      <span className="break-words">{ta.fullName}</span>
                      <span className="text-slate-600">({ta.ownerName || 'Команда'})</span>
                    </span>
                  ))}
                </div>
              )}

              <div className="p-3 rounded-2xl bg-white/70 border border-pink-300 text-[14px] text-slate-800 break-words">
                Нажмите «Личка и группы», чтобы включить мгновенный кросспостинг TG → OK, настроить Истории/Моменты или отправить тестовый пост в один клик.
              </div>
            </div>
          )}

          {/* Section 2: Targets with per-target Settings & Test Post */}
          {activeSection === 'targets' && (
            <div className="space-y-2.5 min-w-0">
              {targets.length === 0 ? (
                <div className="p-3.5 rounded-2xl bg-white/75 border border-orange-300 text-[14px] text-slate-900 font-semibold break-words">
                  Пока нет подключенных площадок Одноклассников. Нажмите «Привязать OK.ru» и отметьте личную стену или группы.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[14px] font-extrabold text-slate-900">
                      Подключенные площадки ({targets.length})
                    </span>
                    {targets.length > DEFAULT_COLLAPSED && (
                      <button
                        type="button"
                        onClick={() => setExpanded((v) => !v)}
                        className="px-3 py-1 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {expanded ? <ChevronUp className="w-4 h-4 text-pink-600" /> : <ChevronDown className="w-4 h-4 text-pink-600" />}
                        <span>{expanded ? 'Свернуть' : `Показать все (${targets.length})`}</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 min-w-0">
                    {visibleTargets.map((t) => {
                      const isGroup = t.targetType === 'group';
                      const okUrl =
                        isGroup && t.groupId
                          ? `https://ok.ru/group/${t.groupId}`
                          : t.okUserId
                          ? `https://ok.ru/profile/${t.okUserId}`
                          : 'https://ok.ru/';

                      return (
                        <div
                          key={t.id}
                          className="p-3 rounded-2xl bg-gradient-to-r from-sky-50/75 via-pink-50/75 via-orange-50/75 via-pink-50/75 to-sky-50/75 border border-pink-300/90 flex items-start gap-3 min-w-0"
                        >
                          <div className="w-11 h-11 rounded-xl overflow-hidden border border-orange-400 bg-white/85 shrink-0 flex items-center justify-center">
                            {t.avatarUrl ? (
                              <img
                                src={t.avatarUrl}
                                alt={t.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-[14px] font-extrabold text-orange-600">OK</span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-extrabold">
                                OK.ru
                              </span>
                              <span className="px-2 py-0.5 rounded-lg bg-white/85 border border-sky-300 text-slate-900 text-[14px] font-bold">
                                {isGroup ? 'Группа' : 'Личка'}
                              </span>
                              <span className="px-2 py-0.5 rounded-lg bg-white/85 border border-pink-300 text-slate-900 text-[14px] font-bold">
                                {t.isOwn ? 'Мой' : `Команда: ${t.ownerName || ''}`}
                              </span>
                            </div>
                            <div className="font-extrabold text-[15px] text-slate-900 break-words">
                              {t.name}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <button
                                type="button"
                                onClick={() => setSettingsTarget(t)}
                                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Settings2 className="w-4 h-4 shrink-0" />
                                <span>Настройки / Тест</span>
                              </button>
                              <a
                                href={okUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[14px] text-sky-700 hover:underline font-bold break-all"
                              >
                                <span>{isGroup ? `group/${t.groupId}` : 'Открыть'}</span>
                                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                              </a>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Section 3: Embedded Limits & Deferred Queue */}
          {activeSection === 'limits' && (
            <div className="min-w-0">
              <OkLimitsDashboardPanel
                userId={userId}
                isOpen={true}
                onClose={() => setActiveSection('status')}
                asModal={false}
              />
            </div>
          )}

          {/* Section 4: Token Capabilities & Moments API check */}
          {activeSection === 'rights' && (
            <div className="space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[14px] font-extrabold text-slate-900">
                  <ShieldCheck className="w-4 h-4 text-pink-600 shrink-0" />
                  <span>Проверка прав токена OK.ru и API «Моментов»</span>
                </div>
                <button
                  type="button"
                  disabled={capLoading}
                  onClick={() => void loadCapabilities()}
                  className="h-9 px-3 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 text-pink-600 ${capLoading ? 'animate-spin' : ''}`} />
                  <span>Проверить снова</span>
                </button>
              </div>

              {capLoading ? (
                <div className="p-4 rounded-2xl bg-white/75 border border-pink-300 flex items-center gap-2 text-[14px] font-bold text-slate-800">
                  <Loader2 className="w-4 h-4 animate-spin text-pink-600 shrink-0" />
                  <span>Проверяем доступные методы Одноклассников...</span>
                </div>
              ) : caps?.error ? (
                <div className="p-3.5 rounded-2xl bg-orange-50/90 border border-orange-300 text-[14px] font-bold text-slate-900 break-words">
                  {caps.error}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {capRows.map((row) => (
                    <div
                      key={row.label}
                      className="p-3 rounded-2xl bg-white/80 border border-pink-300 space-y-1 text-[14px] min-w-0"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-extrabold text-slate-900 break-words">{row.label}</span>
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[14px] font-extrabold shrink-0 ${
                            row.ok
                              ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white'
                              : 'bg-orange-100 border border-orange-300 text-slate-900'
                          }`}
                        >
                          {row.ok ? 'Доступно' : 'Ограничено'}
                        </span>
                      </div>
                      <p className="text-slate-700 leading-snug break-words">{row.detail}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <OkAuthModal
        isOpen={openModal === 'auth'}
        onClose={() => setOpenModal('none')}
        userId={userId}
        configured={configured}
        connected={connected}
        account={account}
        redirectUri={redirectUri}
        onStatusChanged={loadStatus}
        onOpenTargets={() => setOpenModal('targets')}
      />

      <OkTargetsModal
        isOpen={openModal === 'targets'}
        onClose={() => setOpenModal('none')}
        userId={userId}
        connected={connected}
        targets={targets}
        onTargetsUpdated={(next) => {
          setTargets(next);
          void loadStatus();
        }}
        onOpenAuth={() => setOpenModal('auth')}
      />

      <OkTargetSettingsDrawer
        userId={userId}
        target={settingsTarget}
        onClose={() => setSettingsTarget(null)}
        onSaved={() => void loadStatus()}
      />
    </>
  );
};
