import React from 'react';
import { X, Folder, AlertCircle, Eye, Loader2, CheckCircle2 } from 'lucide-react';
import { FOLDER_LINK_MACRO } from '../../../shared/promoLifecycle';

interface FolderEditorHeaderProps {
  isEdit: boolean;
  onClose: () => void;
  feedbackMessage: { type: 'success' | 'error'; text: string } | null;
  onClearFeedback: () => void;
  activeTab: 'editor' | 'preview';
  setActiveTab: (v: 'editor' | 'preview') => void;
}

export const FolderEditorHeader: React.FC<FolderEditorHeaderProps> = ({
  isEdit,
  onClose,
  feedbackMessage,
  onClearFeedback,
  activeTab,
  setActiveTab
}) => {
  return (
    <>
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-pink-200">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white shadow-2xs shrink-0">
            <Folder className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent break-words">
              {isEdit ? 'Редактирование папки каналов' : 'Создание новой папки каналов'}
            </h2>
            <p className="text-[14px] text-slate-600">
              Настройте пост с макросом {'{{folder_link}}'}, условия набора и расписание выхода
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white/80 border border-pink-200 text-slate-600 hover:text-slate-900 cursor-pointer shrink-0"
          aria-label="Закрыть"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-3.5 rounded-2xl bg-white/85 border border-pink-200 text-[14px] text-slate-800 space-y-1">
        <p className="font-bold text-slate-900">Как проходит сбор папки в 3 шага:</p>
        <p>1. Создайте папку с пустой ссылкой и вставьте макрос <strong className="font-bold text-pink-700">{FOLDER_LINK_MACRO}</strong> в текст или кнопку.</p>
        <p>2. Когда наберётся минимум каналов, набор завершится и бот пришлёт вам в Telegram полный список каналов для создания папки.</p>
        <p>3. Вставьте полученную ссылку Telegram в папку — она автоматически заменит {FOLDER_LINK_MACRO} во всех текстах и кнопках, а статус станет «Папка готова».</p>
      </div>

      {feedbackMessage && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center gap-2.5 text-[14px] ${
            feedbackMessage.type === 'success'
              ? 'bg-sky-50/90 border-sky-300 text-sky-900'
              : 'bg-rose-50/90 border-rose-300 text-rose-900'
          }`}
        >
          {feedbackMessage.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-sky-600 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
          )}
          <span className="font-bold flex-1 break-words">{feedbackMessage.text}</span>
          <button
            type="button"
            onClick={onClearFeedback}
            className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-1.5 rounded-2xl bg-white/80 border border-pink-200 shadow-2xs">
        <button
          type="button"
          onClick={() => setActiveTab('editor')}
          className={`flex-1 py-2 px-3 rounded-xl font-bold text-[14px] transition-all cursor-pointer ${
            activeTab === 'editor'
              ? 'bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white shadow-2xs'
              : 'text-slate-700 hover:bg-pink-50/50'
          }`}
        >
          Параметры и редактор
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('preview')}
          className={`flex-1 py-2 px-3 rounded-xl font-bold text-[14px] transition-all cursor-pointer inline-flex items-center justify-center gap-2 ${
            activeTab === 'preview'
              ? 'bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white shadow-2xs'
              : 'text-slate-700 hover:bg-pink-50/50'
          }`}
        >
          <Eye className="w-4 h-4 shrink-0" />
          <span>Предпросмотр поста</span>
        </button>
      </div>
    </>
  );
};

interface FolderEditorFooterProps {
  isEdit: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: () => void;
}

export const FolderEditorFooter: React.FC<FolderEditorFooterProps> = ({
  isEdit,
  isSubmitting,
  onClose,
  onSubmit
}) => {
  return (
    <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-3 border-t border-pink-200">
      <button
        type="button"
        onClick={onClose}
        className="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-white border border-pink-200 text-slate-800 font-bold hover:bg-slate-50 cursor-pointer text-[14px]"
      >
        Отмена
      </button>
      <button
        type="button"
        onClick={onSubmit}
        disabled={isSubmitting}
        className="w-full sm:w-auto px-7 py-2.5 rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white font-black shadow-md hover:opacity-95 cursor-pointer text-[14px] flex items-center justify-center gap-2 disabled:opacity-50"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Сохранение...</span>
          </>
        ) : (
          <span>{isEdit ? 'Сохранить изменения' : 'Открыть набор в папку'}</span>
        )}
      </button>
    </div>
  );
};
