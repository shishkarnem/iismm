import React, { useState } from 'react';
import ShinyLogo from './ShinyLogo';
import { useAppVersion } from './footer/useAppVersion';
import {
  FileText,
  Users,
  User,
  CalendarDays,
  FolderHeart,
  Compass,
  PanelLeftClose,
  PanelLeftOpen
} from 'lucide-react';

interface SidebarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  tariff?: 'free' | 'pro' | 'vip';
  tokens?: number;
  iirky?: number;
  balanceRub?: number;
  userName?: string;
  telegramUsername?: string;
  userId?: string;
  onOpenOnboardingTour?: () => void;
  isOnboardingCompleted?: boolean;
}

const SIDEBAR_COLLAPSE_STORAGE_KEY = 'iismm_sidebar_collapsed';

export default function Sidebar({
  currentPath,
  onNavigate,
  userId = '16926299042',
  onOpenOnboardingTour,
  isOnboardingCompleted = false
}: SidebarProps) {
  const appVersion = useAppVersion();
  const postsCabinetPath = `/posts${userId || '16926299042'}/redactor`;

  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleCollapse = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSE_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  // Active Core Navigation
  const navItems = [
    { label: 'Профиль', path: '/profile', icon: <User className="w-5 h-5 text-orange-500 shrink-0" /> },
    { label: 'Соцсеть', path: '/social', icon: <Users className="w-5 h-5 text-pink-500 shrink-0" /> },
    { label: 'Посты', path: postsCabinetPath, icon: <FileText className="w-5 h-5 text-indigo-500 shrink-0" /> },
    { label: 'Календарь', path: '/calendar', icon: <CalendarDays className="w-5 h-5 text-sky-500 shrink-0" /> },
    { label: 'Папки', path: '/folders', icon: <FolderHeart className="w-5 h-5 text-rose-500 shrink-0" /> }
  ];

  return (
    <aside
      className={`hidden md:flex flex-col shrink-0 bg-gradient-to-b from-sky-100/70 via-pink-100/70 via-orange-100/70 via-pink-100/70 to-sky-100/70 backdrop-blur-xl border-r border-pink-300/70 h-screen sticky top-0 justify-between z-20 gap-2 overflow-y-auto no-scrollbar shadow-xs transition-all duration-200 ${
        isCollapsed ? 'w-20 p-3' : 'w-64 p-4'
      }`}
    >
      <div className="space-y-4">
        {/* Brand header + desktop collapse/expand button */}
        {isCollapsed ? (
          <div className="flex flex-col items-center gap-2.5 pt-1">
            <button
              type="button"
              id="btn-sidebar-toggle-collapse"
              onClick={handleToggleCollapse}
              title="Развернуть меню"
              aria-label="Развернуть меню"
              className="w-11 h-11 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs hover:opacity-95 transition-all flex items-center justify-center cursor-pointer"
            >
              <PanelLeftOpen className="w-5 h-5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 px-1 pt-1">
            <div className="cursor-pointer min-w-0" onClick={() => onNavigate('/')}>
              <ShinyLogo height={34} />
            </div>
            <button
              type="button"
              id="btn-sidebar-toggle-collapse"
              onClick={handleToggleCollapse}
              title="Свернуть меню"
              aria-label="Свернуть меню"
              className="w-9 h-9 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs hover:opacity-95 transition-all flex items-center justify-center shrink-0 cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Core Navigation */}
        <div className="pt-1">
          <nav className="space-y-1.5">
            {navItems.map((item) => {
              const isPostsItem = item.label === 'Посты';
              const isPostsRelated =
                isPostsItem &&
                (currentPath.startsWith('/posts') ||
                  currentPath.startsWith('/neuroplan') ||
                  currentPath.startsWith('/scenarios') ||
                  currentPath.startsWith('/crosspost'));
              const isActive =
                isPostsRelated ||
                currentPath === item.path ||
                currentPath.startsWith(item.path + '/');

              return (
                <button
                  id={`btn-sidebar-nav-${item.path.substring(1)}`}
                  key={item.path}
                  type="button"
                  onClick={() => onNavigate(item.path)}
                  title={item.label}
                  className={`w-full flex items-center rounded-2xl text-[14px] font-bold transition-all cursor-pointer ${
                    isCollapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3.5 py-2.5 text-left'
                  } ${
                    isActive
                      ? 'iirky-card-block text-orange-600 font-extrabold shadow-xs bg-white/85 border border-orange-300/80'
                      : 'text-slate-800 hover:bg-white/65 hover:text-slate-950'
                  }`}
                >
                  <span className={isActive ? 'text-orange-500 shrink-0' : 'text-slate-600 shrink-0'}>
                    {item.icon}
                  </span>
                  {!isCollapsed && <span className="text-[14px] font-bold truncate">{item.label}</span>}
                </button>
              );
            })}

            {onOpenOnboardingTour && (
              <button
                type="button"
                id="btn-sidebar-onboarding-tour"
                onClick={onOpenOnboardingTour}
                title="Вводный тур"
                className={`w-full flex items-center rounded-2xl text-[14px] font-bold transition-all cursor-pointer ${
                  isCollapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3.5 py-2.5 text-left'
                } ${
                  isOnboardingCompleted
                    ? 'text-slate-800 hover:bg-white/65 hover:text-slate-950'
                    : 'bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 hover:opacity-95 text-slate-900 border border-pink-300 shadow-2xs'
                }`}
              >
                <span className="text-sky-500 shrink-0">
                  <Compass className="w-5 h-5 text-sky-500" />
                </span>
                {!isCollapsed && <span className="text-[14px] font-bold truncate">Вводный тур</span>}
              </button>
            )}
          </nav>
        </div>
      </div>

      <div className="pt-3 border-t border-pink-300/60 px-1 text-center text-[14px] font-medium text-slate-700">
        {isCollapsed ? appVersion : `ИИSMM ${appVersion}`}
      </div>
    </aside>
  );
}
