import React from 'react';
import ReactDOM from 'react-dom';
import {
  Bookmark,
  Folder,
  ChevronDown,
  Trash2,
  Save,
  FileText,
  X,
  Loader2
} from 'lucide-react';
import { BUILTIN_DRAFTS } from '../../PostTelegramEditor';

interface FolderTemplatesBarProps {
  title: string;
  folderTemplates: any[];
  isFolderTemplatesOpen: boolean;
  setIsFolderTemplatesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onApplyFolderTemplate: (tmpl: any) => void;
  onDeleteTemplate: (id: string, e: React.MouseEvent) => void;
  onOpenSaveFolderTemplate: () => void;
}

export const FolderTemplatesBar: React.FC<FolderTemplatesBarProps> = ({
  folderTemplates,
  isFolderTemplatesOpen,
  setIsFolderTemplatesOpen,
  onApplyFolderTemplate,
  onDeleteTemplate,
  onOpenSaveFolderTemplate
}) => (
  <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-50 via-pink-50 via-orange-50 via-pink-50 to-sky-50 border border-pink-200/90 flex flex-wrap items-center justify-between gap-2.5 shadow-2xs">
    <div className="flex items-center gap-2">
      <Bookmark className="w-4 h-4 text-pink-500 shrink-0" />
      <span className="text-[14px] font-bold text-slate-800">Шаблоны папок:</span>
    </div>

    <div className="flex flex-wrap items-center gap-2">
      <div className="relative">
        <button
          type="button"
          onClick={() => setIsFolderTemplatesOpen((prev) => !prev)}
          className="px-3 py-1.5 rounded-xl bg-white border border-pink-200 hover:bg-pink-50/50 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
        >
          <Folder className="w-4 h-4 text-sky-500" />
          <span>Загрузить шаблон ({folderTemplates.length})</span>
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isFolderTemplatesOpen ? 'rotate-180' : ''}`} />
        </button>

        {isFolderTemplatesOpen && (
          <div className="absolute left-0 sm:right-0 sm:left-auto top-full mt-1.5 w-72 sm:w-80 max-h-72 overflow-y-auto bg-white border border-pink-200 rounded-2xl shadow-xl z-50 p-2 space-y-1">
            {folderTemplates.length === 0 ? (
              <div className="p-3 text-center text-[14px] text-slate-500">
                У вас пока нет сохраненных шаблонов папок.
              </div>
            ) : (
              folderTemplates.map((tmpl) => (
                <div
                  key={tmpl.id}
                  onClick={() => onApplyFolderTemplate(tmpl)}
                  className="p-2.5 rounded-xl hover:bg-pink-50/60 cursor-pointer border border-transparent hover:border-pink-200 transition-all flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[14px] text-slate-800 truncate">{tmpl.name}</div>
                    <div className="text-[14px] text-slate-500 truncate">
                      {tmpl.title || 'Без названия'} • от {tmpl.min_subscribers || 0} подп.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => onDeleteTemplate(tmpl.id, e)}
                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                    title="Удалить шаблон"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onOpenSaveFolderTemplate}
        className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 to-orange-400 text-white font-bold text-[14px] shadow-2xs hover:opacity-95 transition-all cursor-pointer inline-flex items-center gap-1.5"
      >
        <Save className="w-4 h-4" />
        <span>Сохранить как шаблон папки</span>
      </button>
    </div>
  </div>
);

interface FolderTextTemplatesBarProps {
  messageFormat: 'v2' | 'rich';
  textTemplates: any[];
  dbPostTemplates: any[];
  isTextTemplatesOpen: boolean;
  setIsTextTemplatesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onApplyTextTemplate: (tmpl: any, target: 'main' | 'repeat', mode: 'replace' | 'append') => void;
  onDeleteTemplate: (id: string, e: React.MouseEvent) => void;
  onOpenSaveTextTemplate: () => void;
}

export const FolderTextTemplatesBar: React.FC<FolderTextTemplatesBarProps> = ({
  messageFormat,
  textTemplates,
  dbPostTemplates,
  isTextTemplatesOpen,
  setIsTextTemplatesOpen,
  onApplyTextTemplate,
  onDeleteTemplate,
  onOpenSaveTextTemplate
}) => {
  const builtinDraftsForMode = BUILTIN_DRAFTS.filter((d) => (d.format || 'v2') === messageFormat);
  const totalTemplatesCount = textTemplates.length + dbPostTemplates.length + builtinDraftsForMode.length;

  return (
    <div className="p-3.5 rounded-3xl bg-gradient-to-r from-sky-50 via-pink-50 via-orange-50 via-pink-50 to-sky-50 border border-pink-200/90 flex flex-wrap items-center justify-between gap-2.5 shadow-2xs">
      <div className="flex items-center gap-2">
        <FileText className="w-4 h-4 text-pink-500 shrink-0" />
        <span className="text-[14px] font-bold text-slate-800">Шаблоны текстов:</span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <button
            type="button"
            onClick={() => setIsTextTemplatesOpen((prev) => !prev)}
            className="px-3 py-1.5 rounded-xl bg-white border border-pink-200 hover:bg-pink-50 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
          >
            <span>Вставить шаблон текста ({totalTemplatesCount})</span>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isTextTemplatesOpen ? 'rotate-180' : ''}`} />
          </button>

          {isTextTemplatesOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setIsTextTemplatesOpen(false)} />
              <div className="absolute left-0 sm:right-0 sm:left-auto top-full mt-1.5 w-80 sm:w-96 max-h-96 overflow-y-auto bg-white/95 border border-pink-300 rounded-3xl shadow-2xl z-50 p-3 space-y-3 backdrop-blur-md">
                <div className="flex items-center justify-between border-b border-pink-200 pb-2 px-1">
                  <span className="font-extrabold text-[14px] text-slate-800">
                    Шаблоны для {messageFormat === 'rich' ? 'Rich' : 'Markdown V2'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsTextTemplatesOpen(false)}
                    className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {builtinDraftsForMode.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[14px] font-bold text-pink-600 px-1">
                      Встроенные шаблоны ({builtinDraftsForMode.length}):
                    </div>
                    {builtinDraftsForMode.map((draft) => (
                      <div
                        key={draft.id}
                        onClick={() => onApplyTextTemplate({ content: draft.content, name: draft.title, format: draft.format }, 'main', 'replace')}
                        className="p-2.5 rounded-2xl bg-white/80 hover:bg-pink-50/80 cursor-pointer border border-pink-100 hover:border-pink-300 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="text-lg">{draft.badge}</span>
                          <div className="min-w-0">
                            <div className="font-bold text-[14px] text-slate-800 truncate">{draft.title}</div>
                            <div className="text-[14px] text-slate-500 truncate">{draft.subtitle}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onApplyTextTemplate({ content: draft.content, name: draft.title, format: draft.format }, 'main', 'append');
                          }}
                          className="px-2 py-0.5 rounded-lg bg-pink-100 hover:bg-pink-200 text-pink-700 text-[14px] font-bold cursor-pointer shrink-0"
                        >
                          +В конец
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {dbPostTemplates.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-pink-100">
                    <div className="text-[14px] font-bold text-sky-600 px-1">
                      Шаблоны из постов ({dbPostTemplates.length}):
                    </div>
                    {dbPostTemplates.map((pt) => (
                      <div
                        key={pt.id}
                        onClick={() => onApplyTextTemplate({ content: pt.content, name: pt.name || pt.title }, 'main', 'replace')}
                        className="p-2.5 rounded-2xl bg-white/80 hover:bg-sky-50/80 cursor-pointer border border-sky-100 hover:border-sky-300 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[14px] text-slate-800 truncate">{pt.name || pt.title || 'Шаблон поста'}</div>
                          <div className="text-[14px] text-slate-500 truncate">{pt.content?.slice(0, 50)}...</div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onApplyTextTemplate({ content: pt.content, name: pt.name || pt.title }, 'main', 'append');
                          }}
                          className="px-2 py-0.5 rounded-lg bg-sky-100 hover:bg-sky-200 text-sky-700 text-[14px] font-bold cursor-pointer shrink-0"
                        >
                          +В конец
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-1.5 pt-2 border-t border-pink-100">
                  <div className="text-[14px] font-bold text-orange-600 px-1">
                    Сохраненные шаблоны папок ({textTemplates.length}):
                  </div>
                  {textTemplates.length === 0 ? (
                    <div className="p-2.5 text-center text-[14px] text-slate-500 bg-white/60 rounded-xl">
                      Пока нет сохраненных текстов.
                    </div>
                  ) : (
                    textTemplates.map((tmpl) => (
                      <div
                        key={tmpl.id}
                        onClick={() => onApplyTextTemplate(tmpl, 'main', 'replace')}
                        className="p-2.5 rounded-2xl bg-white/80 hover:bg-orange-50/80 cursor-pointer border border-orange-100 hover:border-orange-300 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[14px] text-slate-800 truncate">{tmpl.name}</div>
                          <div className="text-[14px] text-slate-500 truncate">{tmpl.post_text?.slice(0, 50)}...</div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onApplyTextTemplate(tmpl, 'main', 'append');
                            }}
                            className="px-2 py-0.5 rounded-lg bg-orange-100 hover:bg-orange-200 text-orange-700 text-[14px] font-bold cursor-pointer"
                          >
                            +В конец
                          </button>
                          <button
                            type="button"
                            onClick={(e) => onDeleteTemplate(tmpl.id, e)}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenSaveTextTemplate}
          className="px-3 py-1.5 rounded-xl bg-white border border-pink-300 hover:bg-pink-50 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
        >
          <Save className="w-3.5 h-3.5 text-pink-500" />
          <span>Сохранить текст в шаблоны</span>
        </button>
      </div>
    </div>
  );
};

interface FolderTemplateSaveModalProps {
  isOpen: boolean;
  templateSaveType: 'folder' | 'text';
  templateSaveName: string;
  setTemplateSaveName: (val: string) => void;
  isSavingTemplate: boolean;
  onSave: () => void;
  onClose: () => void;
}

export const FolderTemplateSaveModal: React.FC<FolderTemplateSaveModalProps> = ({
  isOpen,
  templateSaveType,
  templateSaveName,
  setTemplateSaveName,
  isSavingTemplate,
  onSave,
  onClose
}) => {
  if (!isOpen) return null;
  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-sky-100/55 backdrop-blur-md">
      <div className="w-full max-w-md p-5 rounded-3xl bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 backdrop-blur-md border border-pink-300 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-pink-200 pb-2">
          <h3 className="text-[16px] font-black bg-gradient-to-r from-sky-600 via-pink-600 via-orange-600 to-sky-600 bg-clip-text text-transparent">
            {templateSaveType === 'folder' ? 'Сохранить шаблон папки' : 'Сохранить шаблон текста'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-white/80 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="block text-[14px] font-bold text-slate-800 mb-1">
              Название шаблона *
            </label>
            <input
              type="text"
              value={templateSaveName}
              onChange={(e) => setTemplateSaveName(e.target.value)}
              placeholder={templateSaveType === 'folder' ? 'Например: Бизнес папка 10 каналов' : 'Например: Приветственный текст'}
              className="w-full bg-white/90 border border-pink-300 rounded-xl px-3.5 py-2 text-[14px] text-slate-900 font-medium focus:outline-none focus:border-pink-400"
              autoFocus
            />
          </div>
          <p className="text-[14px] text-slate-700 leading-relaxed">
            {templateSaveType === 'folder'
              ? 'Все параметры папки (название, категории, обложка, текст поста, формат Rich/V2, инлайн-кнопки и правила) будут сохранены на сервере.'
              : 'Текст поста и выбранный формат разметки будут сохранены на сервере для быстрой вставки.'}
          </p>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-pink-200">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white/90 border border-pink-300 text-slate-700 font-bold text-[14px] hover:bg-pink-50 cursor-pointer"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={isSavingTemplate}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white font-bold text-[14px] shadow-2xs hover:opacity-95 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {isSavingTemplate && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Сохранить</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
