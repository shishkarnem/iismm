import React from 'react';
import {
  Users,
  PlusCircle,
  Sparkles,
  ExternalLink,
  FileText,
  Edit3,
  Trash2
} from 'lucide-react';
import { SelectionParticipantItem } from './selectionEditorUtils';
import { toBrowserMediaProxyUrl } from '../../../constants/proTalkStorage';

interface SelectionParticipantsSectionProps {
  participants: SelectionParticipantItem[];
  onOpenAddNew: () => void;
  onAssembleFullPost: () => void;
  onInsertBlock: (chan: SelectionParticipantItem) => void;
  onOpenEdit: (chan: SelectionParticipantItem, idx: number) => void;
  onRemove: (idx: number) => void;
}

export const SelectionParticipantsSection: React.FC<SelectionParticipantsSectionProps> = ({
  participants,
  onOpenAddNew,
  onAssembleFullPost,
  onInsertBlock,
  onOpenEdit,
  onRemove
}) => {
  return (
    <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-sky-400/15 via-pink-400/15 via-orange-400/15 via-pink-400/15 to-sky-400/15 backdrop-blur-md border border-pink-200/80 space-y-4 shadow-2xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-pink-200/70 pb-3">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-pink-600 shrink-0" />
          <div>
            <h3 className="text-[14px] font-black text-slate-900 leading-tight">
              Редактор списка каналов-участников ({participants.length})
            </h3>
            <p className="text-[14px] text-slate-600 mt-0.5">
              Каналы из базы данных: аватар, описание и кнопка подписки
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenAddNew}
            className="px-3.5 py-1.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs hover:opacity-95 transition-all"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Добавить канал</span>
          </button>

          <button
            type="button"
            onClick={onAssembleFullPost}
            className="px-3.5 py-1.5 rounded-2xl bg-white/90 border border-sky-300 text-sky-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs hover:bg-white transition-all"
            title="Собрать весь пост: обложка, заголовок, подзаголовок и каналы"
          >
            <Sparkles className="w-4 h-4 text-sky-600" />
            <span>Собрать весь пост</span>
          </button>
        </div>
      </div>

      {participants.length === 0 ? (
        <div className="p-6 text-center rounded-2xl bg-white/70 border border-pink-200/80 space-y-2">
          <Users className="w-10 h-10 mx-auto text-pink-400" />
          <p className="text-[14px] font-bold text-slate-800">
            В этой подборке пока нет вступивших каналов в базе данных
          </p>
          <p className="text-[14px] text-slate-600 max-w-md mx-auto">
            Нажмите «Добавить канал» выше или используйте кнопку вступления в карточке подборки
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {participants.map((chan, idx) => {
            const directUrl = chan.channel_username
              ? `https://t.me/${chan.channel_username.replace(/^@/, '')}`
              : '';
            return (
              <div
                key={chan.id || idx}
                className="p-3.5 rounded-2xl bg-white/85 border border-pink-200/90 shadow-2xs flex flex-col md:flex-row md:items-start justify-between gap-3.5"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  {chan.channel_avatar_url ? (
                    <img
                      src={toBrowserMediaProxyUrl(chan.channel_avatar_url) || chan.channel_avatar_url}
                      alt=""
                      className="w-12 h-12 rounded-2xl object-cover shrink-0 border border-pink-200 shadow-2xs"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl bg-pink-100 text-pink-700 flex items-center justify-center font-bold text-[14px] shrink-0 border border-pink-200">
                      {chan.channel_name?.slice(0, 2) || '📢'}
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-[14px] text-slate-900 truncate">
                        {idx + 1}. {chan.channel_name}
                      </span>
                      {chan.channel_username && (
                        <a
                          href={directUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[14px] font-bold text-sky-700 hover:text-sky-900 flex items-center gap-1"
                        >
                          <span>@{chan.channel_username.replace(/^@/, '')}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 text-[14px] font-bold">
                        Одобрен ИИ
                      </span>
                    </div>

                    <p className="text-[14px] text-slate-700 leading-relaxed break-words italic">
                      {chan.promo_text ? `«${chan.promo_text}»` : 'Описание отсутствует'}
                    </p>

                    <div className="p-2 rounded-xl bg-orange-50/60 border border-orange-200/70 text-[14px] font-mono text-slate-700 space-y-0.5 mt-1 overflow-x-auto">
                      <div>## [{chan.channel_name}]({directUrl || 'https://t.me/'})</div>
                      <div>![]({chan.channel_avatar_url || 'https://...'})</div>
                      <div>&lt;i&gt;{chan.promo_text || 'описание'}&lt;/i&gt;</div>
                      <div className="h-2" />
                      <div>&lt;tg-button-row align=&quot;center&quot;&gt;&lt;tg-button type=&quot;url&quot; style=&quot;primary&quot; url=&quot;{directUrl || 'https://t.me/'}&quot;&gt;✅ Подписаться на канал&lt;/tg-button&gt;&lt;/tg-button-row&gt;</div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-end md:self-start pt-2 md:pt-0 border-t md:border-t-0 border-pink-100 w-full md:w-auto justify-end">
                  <button
                    type="button"
                    onClick={() => onInsertBlock(chan)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-sky-300 text-sky-800 hover:bg-sky-50 text-[14px] font-bold cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                    title="Вставить этот блок в текст Rich-поста"
                  >
                    <FileText className="w-3.5 h-3.5 text-sky-600" />
                    <span>Вставить блок</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenEdit(chan, idx)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-pink-300 text-slate-800 hover:bg-pink-50 text-[14px] font-bold cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                    title="Редактировать описание и аватар канала"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-pink-600" />
                    <span>Изменить</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRemove(idx)}
                    className="p-1.5 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 text-[14px] cursor-pointer shadow-2xs"
                    title="Удалить канал из подборки"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
