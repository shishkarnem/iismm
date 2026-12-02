import React from 'react';
import { X, PlusCircle, CheckSquare, ChevronUp, ChevronDown } from 'lucide-react';
import { CachedMediaImage } from '../../CachedMediaImage';

interface JoinFolderModalProps {
  isOpen: boolean;
  folder: any | null;
  channels: any[];
  selectedChannelIds: string[];
  isDropdownOpen: boolean;
  setIsDropdownOpen: React.Dispatch<React.SetStateAction<boolean>>;
  channelSearchQuery: string;
  setChannelSearchQuery: (v: string) => void;
  isSubmitting: boolean;
  onClose: () => void;
  onNavigateChannels: () => void;
  onToggleChannel: (channelId: string) => void;
  onSelectAllEligible: (folder: any) => void;
  onClearSelection: () => void;
  onSubmit: () => void;
}

export const JoinFolderModal: React.FC<JoinFolderModalProps> = ({
  isOpen,
  folder,
  channels,
  selectedChannelIds,
  isDropdownOpen,
  setIsDropdownOpen,
  channelSearchQuery,
  setChannelSearchQuery,
  isSubmitting,
  onClose,
  onNavigateChannels,
  onToggleChannel,
  onSelectAllEligible,
  onClearSelection,
  onSubmit
}) => {
  if (!isOpen || !folder) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-sky-100/55 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-pink-200">
          <h2 className="text-base sm:text-lg font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
            Вступление в папку «{folder.title}»
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer rounded-xl transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4 text-[14px]">
          <div className="p-3 rounded-2xl bg-white/80 border border-pink-200 text-[14px] text-slate-800 leading-relaxed shadow-2xs">
            Порог подписчиков для входа: <strong className="text-slate-900 font-extrabold">от {folder.min_subscribers}</strong>. Участие бесплатное при соблюдении условий.
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1 mb-2">
              <label className="block text-[14px] font-extrabold text-slate-800">
                Выберите ваши каналы (выпадающий список, мультивыбор):
              </label>
              <button
                type="button"
                onClick={onNavigateChannels}
                className="text-[14px] font-bold text-pink-600 hover:text-pink-800 flex items-center gap-1 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Подключить новый канал</span>
              </button>
            </div>

            {channels.length === 0 ? (
              <div className="p-5 rounded-2xl bg-white border border-pink-200 text-center space-y-3 shadow-2xs">
                <p className="text-[14px] text-slate-700 font-medium">
                  У вас пока нет подключенных каналов в системе
                </p>
                <button
                  type="button"
                  onClick={onNavigateChannels}
                  className="px-5 py-2.5 rounded-2xl text-[14px] font-bold bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-md hover:opacity-95 transition-all cursor-pointer inline-flex items-center gap-2"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>Перейти к подключению каналов</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setIsDropdownOpen((prev) => !prev)}
                  className="w-full p-3.5 rounded-2xl bg-white/90 border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center justify-between gap-2 shadow-2xs hover:bg-white transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-2 truncate">
                    <CheckSquare className="w-4 h-4 text-pink-600 shrink-0" />
                    <span className="truncate">
                      {selectedChannelIds.length === 0
                        ? 'Выберите каналы (нажмите для открытия списка)'
                        : `Выбрано каналов: ${selectedChannelIds.length}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[14px] text-pink-600 font-extrabold hidden sm:inline">
                      {isDropdownOpen ? 'Свернуть список' : 'Показать список'}
                    </span>
                    {isDropdownOpen ? <ChevronUp className="w-4 h-4 text-pink-600" /> : <ChevronDown className="w-4 h-4 text-pink-600" />}
                  </div>
                </button>

                {isDropdownOpen && (
                  <div className="p-3 rounded-2xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-xl space-y-2 max-h-64 overflow-y-auto">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-pink-200">
                      <button
                        type="button"
                        onClick={() => onSelectAllEligible(folder)}
                        className="text-[14px] font-bold text-sky-700 hover:text-sky-900 cursor-pointer"
                      >
                        Выбрать все подходящие
                      </button>
                      <button
                        type="button"
                        onClick={onClearSelection}
                        className="text-[14px] font-bold text-rose-700 hover:text-rose-900 cursor-pointer"
                      >
                        Снять выбор
                      </button>
                    </div>

                    {channels.length > 4 && (
                      <div>
                        <input
                          type="text"
                          value={channelSearchQuery}
                          onChange={(e) => setChannelSearchQuery(e.target.value)}
                          placeholder="Поиск по названию канала..."
                          className="w-full px-3 py-1.5 rounded-xl bg-white border border-pink-200 text-[14px] text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-300 shadow-2xs"
                        />
                      </div>
                    )}

                    <div className="space-y-1.5">
                      {channels
                        .filter((ch) => {
                          if (!channelSearchQuery) return true;
                          const q = channelSearchQuery.toLowerCase();
                          return (
                            (ch.name && ch.name.toLowerCase().includes(q)) ||
                            (ch.title && ch.title.toLowerCase().includes(q)) ||
                            (ch.username && ch.username.toLowerCase().includes(q))
                          );
                        })
                        .map((ch) => {
                          const isSelected = selectedChannelIds.includes(String(ch.id));
                          const subs = ch.subscribers || ch.subscribersCount || 0;
                          const meetsThreshold = subs >= Number(folder.min_subscribers || 0);
                          const alreadyInFolder = (folder.participants || []).some(
                            (p: any) =>
                              String(p.channel_id) === String(ch.id) &&
                              p.status !== 'left' &&
                              p.status !== 'invited' &&
                              p.status !== 'declined'
                          );

                          return (
                            <div
                              key={ch.id}
                              onClick={() => onToggleChannel(String(ch.id))}
                              className={`p-2.5 rounded-xl border transition-all flex items-center justify-between gap-2.5 cursor-pointer ${
                                isSelected
                                  ? 'bg-white border-pink-400 shadow-xs ring-1 ring-pink-300'
                                  : 'bg-white/80 border-pink-100 hover:bg-white'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {}}
                                  className="w-4 h-4 accent-pink-600 rounded cursor-pointer shrink-0"
                                />
                                {ch.photoUrl || ch.avatarUrl ? (
                                  <CachedMediaImage
                                    src={ch.photoUrl || ch.avatarUrl}
                                    alt={ch.name || 'Канал'}
                                    className="w-8 h-8 rounded-lg object-cover shrink-0 border border-pink-200"
                                  />
                                ) : (
                                  <div className="w-8 h-8 rounded-lg bg-pink-100 text-pink-700 flex items-center justify-center font-bold text-[14px] shrink-0">
                                    {ch.name?.slice(0, 2) || '📢'}
                                  </div>
                                )}
                                <div className="truncate">
                                  <span className="font-bold text-[14px] text-slate-900 block truncate">{ch.name || ch.title}</span>
                                  <span className="text-[14px] text-slate-500 block truncate">
                                    {ch.username || ch.telegramUsername ? `@${(ch.username || ch.telegramUsername).replace(/^@/, '')} • ` : ''}
                                    {subs} подп.
                                  </span>
                                </div>
                              </div>

                              <div className="shrink-0 flex items-center gap-1.5">
                                {alreadyInFolder ? (
                                  <span className="text-[14px] text-sky-800 font-bold px-2 py-0.5 rounded-lg bg-sky-100 border border-sky-200">
                                    Уже в папке
                                  </span>
                                ) : !meetsThreshold ? (
                                  <span className="text-[14px] text-orange-800 font-bold px-2 py-0.5 rounded-lg bg-orange-100 border border-orange-200">
                                    Ниже порога
                                  </span>
                                ) : (
                                  <span className="text-[14px] text-sky-800 font-bold px-2 py-0.5 rounded-lg bg-sky-50 border border-sky-200">
                                    Подходит
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}

                {selectedChannelIds.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <span className="text-[14px] font-bold text-slate-800 block">
                      Выбранные каналы для вступления ({selectedChannelIds.length}):
                    </span>
                    <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto pr-1">
                      {selectedChannelIds.map((id) => {
                        const ch = channels.find((c) => String(c.id) === String(id));
                        if (!ch) return null;
                        return (
                          <div
                            key={id}
                            className="pl-2.5 pr-2 py-1 rounded-xl bg-white border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-2 shadow-2xs"
                          >
                            <span className="truncate max-w-[140px] sm:max-w-[200px]">{ch.name || ch.title}</span>
                            <button
                              type="button"
                              onClick={() => onToggleChannel(id)}
                              className="p-0.5 hover:bg-pink-100 rounded-md text-pink-600 cursor-pointer"
                              title="Убрать канал из выбора"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="p-3 rounded-2xl bg-white/70 border border-pink-100 text-[14px] text-slate-700 leading-relaxed shadow-2xs">
            За 1 час до публикации бот @IIrkiBot проверит наличие прав администратора на канале.
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-2xl bg-white/90 border border-pink-200 text-slate-700 text-[14px] font-bold hover:bg-white cursor-pointer transition-all"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={onSubmit}
              disabled={isSubmitting || selectedChannelIds.length === 0}
              className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-bold shadow-md hover:opacity-95 transition-all cursor-pointer disabled:opacity-50"
            >
              {isSubmitting
                ? 'Добавление...'
                : selectedChannelIds.length > 1
                ? `Вступить (${selectedChannelIds.length} канала)`
                : 'Вступить'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
