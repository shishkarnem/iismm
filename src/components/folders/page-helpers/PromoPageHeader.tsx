import React from 'react';
import {
  FolderHeart,
  Layers,
  PlusCircle,
  Check,
  RefreshCw,
  Search,
  X,
  Folder,
  AlertCircle
} from 'lucide-react';
import { PROMO_CATEGORIES } from '../../../types';
import { AcademyHelpButton } from '../../academy/AcademyHelpModal';
import InviteConfirmationBanner from '../InviteConfirmationBanner';
import { CachedMediaImage } from '../../CachedMediaImage';

interface PromoPageHeaderProps {
  activeTab: 'folders' | 'selections' | 'archive';
  setActiveTab: (v: 'folders' | 'selections' | 'archive') => void;
  isLoading: boolean;
  onRefresh: () => void;
  onCreateFolder: () => void;
  onCreateSelection: () => void;
  onNavigate: (path: string) => void;
  pendingInvitations: { folders: any[]; selections: any[] };
  onConfirmInvitation: (type: 'folder' | 'selection', id: string, subId: string) => Promise<void>;
  onDeclineInvitation: (type: 'folder' | 'selection', id: string, subId: string) => Promise<void>;
  toastSuccess: string | null;
  onClearToast: () => void;
  channels: any[];
  viewScope: 'all' | 'my_organized' | 'joined';
  setViewScope: (v: 'all' | 'my_organized' | 'joined') => void;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  selectedCategory: string;
  setSelectedCategory: (v: string) => void;
}

export const PromoPageHeader: React.FC<PromoPageHeaderProps> = ({
  activeTab,
  setActiveTab,
  isLoading,
  onRefresh,
  onCreateFolder,
  onCreateSelection,
  onNavigate,
  pendingInvitations,
  onConfirmInvitation,
  onDeclineInvitation,
  toastSuccess,
  onClearToast,
  channels,
  viewScope,
  setViewScope,
  searchQuery,
  setSearchQuery,
  selectedCategory,
  setSelectedCategory
}) => {
  return (
    <>
      <div className="p-4 md:p-6 mb-6 rounded-3xl bg-gradient-to-r from-sky-50/80 via-pink-50/80 via-orange-50/80 via-pink-50/80 to-sky-50/80 backdrop-blur-md border border-pink-200/80 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl md:text-2xl font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
              Взаимное продвижение: папки и подборки
            </h1>
            <p className="text-[14px] text-slate-700 mt-1 leading-relaxed">
              Объединяйтесь с проверенными каналами для взрывного роста аудитории в Telegram без затрат на рекламу
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'folders' ? (
              <button
                id="btn-create-folder"
                type="button"
                onClick={onCreateFolder}
                className="px-4 py-2.5 rounded-2xl text-[14px] font-bold bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-md hover:opacity-95 transition-all flex items-center gap-2 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Создать папку</span>
              </button>
            ) : (
              <button
                id="btn-create-selection"
                type="button"
                onClick={onCreateSelection}
                className="px-4 py-2.5 rounded-2xl text-[14px] font-bold bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-md hover:opacity-95 transition-all flex items-center gap-2 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Создать подборку</span>
              </button>
            )}

            <button
              type="button"
              onClick={onRefresh}
              className="p-2.5 rounded-2xl bg-white/80 border border-pink-200 text-slate-700 hover:bg-white transition-all cursor-pointer"
              title="Обновить список"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>

            <AcademyHelpButton sectionSlug="folders-selections" onNavigate={onNavigate} showLabelOnDesktop={true} label="Справка" />
          </div>
        </div>

        <InviteConfirmationBanner
          invitations={pendingInvitations}
          onConfirm={onConfirmInvitation}
          onDecline={onDeclineInvitation}
          isLoading={isLoading}
        />

        {toastSuccess && (
          <div className="mt-4 p-3.5 rounded-2xl bg-white/80 border border-pink-300/80 text-[14px] font-semibold text-slate-800 shadow-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-slate-800">
              <Check className="w-4 h-4 text-sky-600 shrink-0" />
              <span>{toastSuccess}</span>
            </div>
            <button type="button" onClick={onClearToast} className="text-slate-500 hover:text-slate-800 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="mt-5 pt-4 border-t border-pink-100/80 flex flex-col md:flex-row items-stretch md:items-center gap-3">
          <div className="flex flex-col sm:flex-row gap-2 flex-1">
            <button
              id="tab-btn-folders"
              type="button"
              onClick={() => setActiveTab('folders')}
              className={`flex-1 py-3 px-4 rounded-2xl text-[14px] font-bold transition-all text-center flex items-center justify-center gap-2.5 cursor-pointer ${
                activeTab === 'folders'
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-md'
                  : 'bg-white/70 border border-pink-200/80 text-slate-700 hover:bg-white'
              }`}
            >
              <FolderHeart className="w-4 h-4 shrink-0" />
              <span>1. Папки (единый пост + папка Telegram)</span>
            </button>

            <button
              id="tab-btn-selections"
              type="button"
              onClick={() => setActiveTab('selections')}
              className={`flex-1 py-3 px-4 rounded-2xl text-[14px] font-bold transition-all text-center flex items-center justify-center gap-2.5 cursor-pointer ${
                activeTab === 'selections'
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-md'
                  : 'bg-white/70 border border-pink-200/80 text-slate-700 hover:bg-white'
              }`}
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span>2. Подборки Rich с аватарами каналов</span>
            </button>

            <button
              id="tab-btn-archive"
              type="button"
              onClick={() => setActiveTab('archive')}
              className={`flex-1 py-3 px-4 rounded-2xl text-[14px] font-bold transition-all text-center flex items-center justify-center gap-2.5 cursor-pointer ${
                activeTab === 'archive'
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-md'
                  : 'bg-white/70 border border-pink-200/80 text-slate-700 hover:bg-white'
              }`}
            >
              <Folder className="w-4 h-4 shrink-0" />
              <span>3. Архив (папки и подборки)</span>
            </button>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-pink-100/60 space-y-3">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[14px] text-slate-800">
              <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 shrink-0" />
              <span className="font-bold">Ваши подключенные каналы в системе:</span>
              <strong className="text-slate-900 font-black text-[14px] px-2.5 py-0.5 rounded-xl bg-white/90 border border-pink-200 shadow-2xs">
                {channels.length}
              </strong>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('/channels')}
              className="w-full sm:w-auto px-4 py-2.5 rounded-2xl text-[14px] font-bold bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-xs hover:opacity-95 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4 shrink-0" />
              <span>Добавить канал в систему</span>
            </button>
          </div>

          {channels.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {channels.map((ch: any) => (
                <div
                  key={ch.id}
                  onClick={() => onNavigate('/channels')}
                  className="p-2 px-3 rounded-2xl bg-white/80 border border-pink-200/90 flex items-center gap-2.5 shadow-2xs cursor-pointer hover:bg-white transition-all"
                  title="Нажмите для перехода в управление каналом"
                >
                  {ch.photoUrl || ch.avatarUrl ? (
                    <CachedMediaImage src={ch.photoUrl || ch.avatarUrl} alt={ch.name || 'Канал'} className="w-8 h-8 rounded-xl object-cover border border-pink-200 shrink-0" />
                  ) : (
                    <div className="w-8 h-8 rounded-xl bg-pink-100 text-pink-700 flex items-center justify-center text-[14px] font-bold shrink-0">
                      {ch.name?.slice(0, 2)}
                    </div>
                  )}
                  <div className="text-[14px]">
                    <span className="font-bold text-slate-900 block leading-tight">{ch.name || ch.title}</span>
                    <span className="text-slate-600 text-[14px]">
                      {ch.username || ch.telegramUsername || ''} • {ch.subscribers || ch.subscribersCount || 0} подп.
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[14px] text-slate-700">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-amber-500 shrink-0" />
                <span>У вас пока нет добавленных каналов. Добавьте ваш Telegram-канал в систему, чтобы участвовать в папках и подборках.</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/channels')}
                className="text-[14px] font-bold text-sky-700 hover:text-sky-900 underline flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>Подключить канал сейчас →</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="p-4 mb-6 rounded-3xl bg-gradient-to-r from-sky-50/70 via-pink-50/70 via-orange-50/70 via-pink-50/70 to-sky-50/70 backdrop-blur-md border border-pink-200/70 space-y-3">
        <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-pink-200/60">
          {([
            { id: 'all', label: 'Все сборы' },
            { id: 'my_organized', label: 'Созданные мной (организатор)' },
            { id: 'joined', label: 'Где я участвую' }
          ] as const).map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => setViewScope(sc.id)}
              className={`px-3.5 py-1.5 rounded-xl text-[14px] font-bold transition-all cursor-pointer ${
                viewScope === sc.id
                  ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-xs'
                  : 'bg-white/80 border border-pink-200 text-slate-700 hover:bg-white'
              }`}
            >
              {sc.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по названию, автору или тексту..."
              className="w-full pl-10 pr-4 py-2.5 bg-white/90 border border-pink-200 rounded-2xl text-[14px] text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-300"
            />
          </div>

          <div className="w-full md:w-64">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full px-4 py-2.5 bg-white/90 border border-pink-200 rounded-2xl text-[14px] font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-pink-300 cursor-pointer"
            >
              <option value="Все">Все 10 категорий</option>
              {PROMO_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </>
  );
};
