import React, { useEffect, useState } from 'react';
import { Activity, Bot, Coins, Database, FileText, Globe, Settings as SettingsIcon, Shield, Sparkles, Users } from 'lucide-react';
import { PostgresTableManager } from './PostgresTableManager';
import TelegramBotSettings from './TelegramBotSettings';
import { Settings, User } from '../types';
import { GradientSelect } from './ui-kit/GradientDropdown';
import { AdminSettingsTab } from './admin/AdminSettingsTab';
import { AdminUsersTab } from './admin/AdminUsersTab';
import { AdminPostsDbTab, AdminTriggersTab } from './admin/AdminTriggersAndPostsTabs';
import { AdminPricingPanel } from './admin/pricing/AdminPricingPanel';
import { AdminPromptsTab } from './admin/prompts/AdminPromptsTab';
import { AdminEcosystemProductsTab } from './admin/ecosystem/AdminEcosystemProductsTab';
import { notifyPricingConfigUpdated } from '../hooks/usePricingConfig';

import { AdminAccessGate } from './admin/security/AdminAccessGate';
import { UserAccount } from '../types';

interface SystemAdminProps {
  currentUser?: UserAccount;
  currentUserEmail: string;
  triggerToast: (type: 'success' | 'error', message: string) => void;
  onDeleteDayRequest?: (id: string) => Promise<void>;
  onEditPost?: (id: string) => void;
}

type AdminSubTab = 'sql' | 'prompts' | 'ecosystem' | 'bot' | 'triggers' | 'posts' | 'settings' | 'pricing' | 'users';

export default function SystemAdmin({
  currentUser,
  currentUserEmail = '',
  triggerToast = (type, msg) => console.log(type, msg),
  onDeleteDayRequest,
  onEditPost
}: Partial<SystemAdminProps>) {
  const effectiveUser: UserAccount = currentUser || ({
    id: '',
    email: currentUserEmail || '',
    role: 'user',
    balance: 0,
    createdAt: new Date().toISOString()
  } as UserAccount);
  const [activeSubTab, setActiveSubTab] = useState<AdminSubTab>('sql');

  const [users, setUsers] = useState<User[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);

  const [posts, setPosts] = useState<any[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);

  const [settings, setSettings] = useState<Settings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  const [dbCronList, setDbCronList] = useState<any[]>([]);
  const [cronLoading, setCronLoading] = useState(false);
  const [runningCronId, setRunningCronId] = useState<string | null>(null);


  const fetchPosts = async () => {
    setPostsLoading(true);
    try {
      const res = await fetch('/api/day-requests');
      if (res.ok) {
        const data = await res.json();
        setPosts(data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setPostsLoading(false);
    }
  };

  const fetchCronList = async () => {
    setCronLoading(true);
    try {
      const res = await fetch('/api/cron');
      if (res.ok) {
        const data = await res.json();
        setDbCronList(data.items || []);
      }
    } catch (e) {
      console.error('Failed to load cron list:', e);
    } finally {
      setCronLoading(false);
    }
  };

  const fetchUsers = async () => {
    setUsersLoading(true);
    try {
      const res = await fetch('/api/users');
      if (res.ok) {
        const data = await res.json();
        setUsers(data);
      } else {
        triggerToast('error', 'Не удалось загрузить пользователей системы.');
      }
    } catch {
      triggerToast('error', 'Ошибка сети при загрузке пользователей.');
    } finally {
      setUsersLoading(false);
    }
  };

  const fetchSettings = async () => {
    setSettingsLoading(true);
    try {
      const res = await fetch('/api/settings');
      if (res.ok) {
        const data = await res.json();
        setSettings(data);
      } else {
        triggerToast('error', 'Не удалось загрузить настройки системы.');
      }
    } catch {
      triggerToast('error', 'Ошибка сети при получении настроек.');
    } finally {
      setSettingsLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
    fetchSettings();
    fetchCronList();
  }, []);

  useEffect(() => {
    if (activeSubTab === 'posts') {
      fetchPosts();
    }
  }, [activeSubTab]);

  const handleSaveSettings = async () => {
    if (!settings) return;
    setIsSavingSettings(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings)
      });
      if (res.ok) {
        const updated = await res.json();
        setSettings(updated);
        notifyPricingConfigUpdated();
        triggerToast('success', 'Настройки системы успешно применены и сохранены');
      } else {
        triggerToast('error', 'Ошибка сохранения настроек.');
      }
    } catch {
      triggerToast('error', 'Ошибка сети при сохранении настроек.');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleRunCronTask = async (cronId: string) => {
    setRunningCronId(cronId);
    try {
      const res = await fetch(`/api/cron/${cronId}/run`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        triggerToast('success', data.result?.message || 'Фоновая задача успешно выполнена');
        await fetchCronList();
      } else {
        triggerToast('error', data.error || 'Ошибка при запуске задачи');
      }
    } catch {
      triggerToast('error', 'Ошибка сети при запуске задачи');
    } finally {
      setRunningCronId(null);
    }
  };

  const handleConfirmDeletePost = async (id: string, title: string) => {
    try {
      const cleanId = String(id || '').trim();
      if (onDeleteDayRequest) {
        await onDeleteDayRequest(cleanId);
      } else {
        const res = await fetch(`/api/day-requests/${cleanId}`, { method: 'DELETE' });
        if (!res.ok) throw new Error('Ошибка при удалении');
      }
      setPosts((prev) => prev.filter((p) => String(p.id || '').trim() !== cleanId));
      triggerToast('success', `Публикация «${title}» удалена из базы данных.`);
      await fetchPosts();
    } catch {
      triggerToast('error', 'Ошибка сети при удалении публикации.');
    }
  };

  const handlePublishNow = async (post: any) => {
    try {
      const targetChannels =
        post.channels && post.channels.length > 0 ? post.channels : [post.channel || '@IIrkiBot'];
      let lastErr = '';
      let success = true;
      let fallbackNoticeMsg = '';

      for (const ch of targetChannels) {
        const res = await fetch('/api/telegram/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            channel: ch,
            title: post.title || 'Публикация из базы',
            rawText: post.postText || post.requestTemplate || post.content || post.title || '',
            format: post.messageFormat || 'rich',
            signature: post.signature,
            attachmentType: post.attachmentType,
            attachmentUrl: post.attachmentUrl,
            attachmentUrls: post.attachmentUrls,
            inlineButtons: post.inlineButtons,
            telegramId: 169262990
          })
        });
        const data = await res.json();
        if (!data.success) {
          success = false;
          lastErr = data.error || 'Ошибка отправки';
        } else if (data.fallbackNotice) {
          fallbackNoticeMsg = data.fallbackNotice;
        }
      }

      if (success) {
        triggerToast('success', fallbackNoticeMsg || `Публикация «${post.title}» успешно отправлена`);
        await fetch(`/api/day-requests/${post.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'sent' })
        });
        await fetchPosts();
      } else {
        triggerToast('error', `Ошибка отправки: ${lastErr}`);
      }
    } catch {
      triggerToast('error', 'Ошибка сети при публикации.');
    }
  };

  const handleTestSendDM = async (post: any) => {
    try {
      const res = await fetch('/api/telegram/test-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: post.title || 'Публикация из базы',
          text: post.postText || post.requestTemplate || post.content || post.title || '',
          format: post.messageFormat || 'rich',
          signature: post.signature,
          attachmentType: post.attachmentType,
          attachmentUrl: post.attachmentUrl,
          attachmentUrls: post.attachmentUrls,
          inlineButtons: post.inlineButtons,
          telegramId: 169262990
        })
      });
      const data = await res.json();
      if (data.success) {
        triggerToast('success', `Публикация «${post.title || 'без названия'}» отправлена в личные сообщения`);
      } else {
        triggerToast('error', `Ошибка отправки: ${data.error}`);
      }
    } catch {
      triggerToast('error', 'Ошибка сети при тестовой отправке.');
    }
  };

  const adminTabOptions = [
    { value: 'sql', label: 'Инспектор базы данных', icon: <Database size={16} /> },
    { value: 'prompts', label: 'Промпты и шаблоны ИИ', icon: <Sparkles size={16} /> },
    { value: 'ecosystem', label: 'Продукты экосистемы', icon: <Globe size={16} /> },
    { value: 'pricing', label: 'Цены, ИИрки и тарифы', icon: <Coins size={16} /> },
    { value: 'bot', label: 'Бот, прокси и резервные копии', icon: <Bot size={16} /> },
    { value: 'triggers', label: 'Триггеры и расписания', icon: <Activity size={16} /> },
    { value: 'posts', label: 'База публикаций', icon: <FileText size={16} /> },
    { value: 'settings', label: 'Интеграции, сборка и нейромодели', icon: <SettingsIcon size={16} /> },
    { value: 'users', label: 'Пользователи и балансы', icon: <Users size={16} /> }
  ];

  return (
    <AdminAccessGate currentUser={effectiveUser}>
    <div className="space-y-6 pb-12 min-w-0">
      {/* Переключатель разделов: вертикальный выпадающий список на мобильных и градиентные вкладки на десктопе */}
      <div className="lg:hidden">
        <GradientSelect
          label="Раздел системного администрирования"
          value={activeSubTab}
          onChange={(val) => setActiveSubTab(val as AdminSubTab)}
          options={adminTabOptions}
          buttonVariant="vivid"
        />
      </div>

      <div className="hidden lg:block p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
        <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-2 flex flex-wrap gap-1.5">
          {adminTabOptions.map((tab) => {
            const active = activeSubTab === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setActiveSubTab(tab.value as AdminSubTab)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-[14px] font-bold transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-sm'
                    : 'text-slate-800 hover:bg-white/60'
                }`}
              >
                <span className={active ? 'text-white' : 'text-pink-600'}>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {activeSubTab === 'sql' && <PostgresTableManager triggerToast={triggerToast} />}

      {activeSubTab === 'prompts' && <AdminPromptsTab triggerToast={triggerToast} />}

      {activeSubTab === 'ecosystem' && (
        <AdminEcosystemProductsTab
          currentUser={
            users.find(
              (u) =>
                String(u.email || '').toLowerCase() ===
                String(currentUserEmail || '').toLowerCase()
            ) ||
            ({
              id: '16926299042',
              email: currentUserEmail || 'airoborent@gmail.com',
              role: 'admin'
            } as any)
          }
          triggerToast={triggerToast}
        />
      )}

      {activeSubTab === 'bot' && (
        <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
          <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 backdrop-blur-md p-4 sm:p-6">
            <TelegramBotSettings />
          </div>
        </div>
      )}

      {activeSubTab === 'pricing' && (
        <AdminPricingPanel triggerToast={triggerToast} />
      )}

      {activeSubTab === 'settings' && (
        <AdminSettingsTab
          settings={settings}
          settingsLoading={settingsLoading}
          isSavingSettings={isSavingSettings}
          adminUserId={
            String(
              users.find(
                (u) =>
                  String(u.email || '').toLowerCase() ===
                  String(currentUserEmail || '').toLowerCase()
              )?.id || '16926299042'
            )
          }
          onChangeSettings={setSettings}
          onSaveSettings={handleSaveSettings}
          triggerToast={triggerToast}
        />
      )}

      {activeSubTab === 'users' && (
        <AdminUsersTab
          users={users}
          usersLoading={usersLoading}
          currentUserEmail={currentUserEmail}
          onRefreshUsers={fetchUsers}
          triggerToast={triggerToast}
        />
      )}

      {activeSubTab === 'triggers' && (
        <AdminTriggersTab
          dbCronList={dbCronList}
          cronLoading={cronLoading}
          runningCronId={runningCronId}
          onRunCronTask={handleRunCronTask}
        />
      )}

      {activeSubTab === 'posts' && (
        <AdminPostsDbTab
          posts={posts}
          postsLoading={postsLoading}
          onRefreshPosts={fetchPosts}
          onEditPost={onEditPost}
          onTestSendDM={handleTestSendDM}
          onPublishNow={handlePublishNow}
          onConfirmDeletePost={handleConfirmDeletePost}
        />
      )}
    </div>
    </AdminAccessGate>
  );
}
