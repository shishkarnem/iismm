import React from 'react';
import {
  Anchor,
  Eraser,
  FileText,
  Image as ImageIcon,
  Redo2,
  Sparkles,
  Table as TableIcon,
  Undo2
} from 'lucide-react';
import { CollapsibleSection } from '../../ui-kit/CollapsibleSection';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import { ResponsiveActionBtn, UnboxedMetaLine } from '../../ui-kit/ResponsiveActionBtn';
import { BUILTIN_DRAFTS, BuiltinTemplateItem } from '../core/editorTypesAndTemplates';
import { TelegramFloatingToolbar } from '../../TelegramFloatingToolbar';
import { ActiveSelectionStyles } from '../core/formatSpanHelpers';
import { getActiveUserTelegramPremium } from '../../../utils/telegram/telegramPremiumFlag';

interface EditorPublicationTextSectionProps {
  postText: string;
  onChangePostText: (val: string) => void;
  messageFormat: 'rich' | 'markdown_v2' | 'html';
  isTelegramPremium?: boolean;
  hasAttachment: boolean;
  effectiveChars?: number;
  charLimit?: number;
  isOverLimit?: boolean;
  limitHighlightPulse?: boolean;
  linkPreviewEnabled: boolean;
  onChangeLinkPreviewEnabled: (val: boolean) => void;
  linkPreviewAboveText?: boolean;
  onChangeLinkPreviewAboveText?: (val: boolean) => void;
  onApplyTemplate: (tpl: BuiltinTemplateItem) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  toolbarRef: React.RefObject<HTMLDivElement | null>;
  toolbarPos: { top: number; left: number; arrow?: 'top' | 'bottom'; arrowLeft?: number } | null;
  selectedText: string;
  activeStyles: ActiveSelectionStyles;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClearText: () => void;
  onApplyFormat: (fmt: string) => void;
  onSelectionChange: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onCloseToolbar: () => void;
  onOpenLinkModal: () => void;
  onOpenQuoteModal: () => void;
  onOpenTableModal: () => void;
  onOpenMediaModal: (tab?: 'photo' | 'video' | 'audio' | 'document' | 'collage' | 'slideshow' | 'slider') => void;
  onOpenButtonModal?: () => void;
  onOpenEmojiTimeModal: (tab?: 'emoji' | 'custom_emoji' | 'time' | 'latex') => void;
  onOpenAnchorModal: (tab?: 'create' | 'link' | 'tg_ref' | 'footnote') => void;
}

export const EditorPublicationTextSection: React.FC<EditorPublicationTextSectionProps> = ({
  postText,
  onChangePostText,
  messageFormat,
  isTelegramPremium,
  hasAttachment,
  effectiveChars,
  charLimit,
  isOverLimit: isOverLimitProp,
  limitHighlightPulse = false,
  linkPreviewEnabled,
  onChangeLinkPreviewEnabled,
  linkPreviewAboveText = false,
  onChangeLinkPreviewAboveText,
  onApplyTemplate,
  textareaRef,
  toolbarRef,
  toolbarPos,
  selectedText,
  activeStyles,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onClearText,
  onApplyFormat,
  onSelectionChange,
  onKeyDown,
  onCloseToolbar,
  onOpenLinkModal,
  onOpenQuoteModal,
  onOpenTableModal,
  onOpenMediaModal,
  onOpenButtonModal,
  onOpenEmojiTimeModal,
  onOpenAnchorModal
}) => {
  const isRich = messageFormat === 'rich';
  const resolvedIsPremium = Boolean(isTelegramPremium ?? getActiveUserTelegramPremium());
  const maxChars = charLimit ?? (isRich ? 32000 : hasAttachment ? 1024 : 4096);
  const shownChars = effectiveChars ?? postText.length;
  const isOverLimit = isOverLimitProp ?? shownChars > maxChars;
  const summary = isOverLimit
    ? `${shownChars} / ${maxChars} симв. · Превышен лимит Telegram`
    : `${shownChars} / ${maxChars} симв. · Выделите фрагмент текста для панели форматирования`;

  const templateOptions = BUILTIN_DRAFTS.map((tpl) => ({
    value: tpl.id,
    label: tpl.title,
    meta: tpl.format === 'rich' ? 'Rich' : 'Пост v2'
  }));

  return (
    <CollapsibleSection
      title="Текст публикации"
      summary={summary}
      icon={<FileText size={17} />}
      defaultOpen
    >
      <div className="space-y-3 min-w-0">
        {/* Full-width Template Dropdown so placeholder/labels never wrap vertically */}
        <div className="w-full min-w-0">
          <GradientSelect
            compact
            value=""
            placeholder="Подставить готовый шаблон структуры поста..."
            onChange={(tplId) => {
              const found = BUILTIN_DRAFTS.find((t) => t.id === tplId);
              if (found) onApplyTemplate(found);
            }}
            options={templateOptions}
          />
        </div>

        {/* Block-level inserts (Rich: Медиа, Таблица, Якорь) + Compact Undo / Redo / Clear */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {isRich && (
              <>
                <ResponsiveActionBtn
                  icon={<ImageIcon size={16} />}
                  label="Медиа"
                  title="Вставить иллюстрацию, коллаж, карусель, видео или аудио"
                  showLabelFrom="sm"
                  variant="outline"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onOpenMediaModal('photo')}
                />
                <ResponsiveActionBtn
                  icon={<TableIcon size={16} />}
                  label="Таблица"
                  title="Вставить таблицу в статью"
                  showLabelFrom="sm"
                  variant="outline"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={onOpenTableModal}
                />
                <ResponsiveActionBtn
                  icon={<Anchor size={16} />}
                  label="Якорь"
                  title="Вставить якорь оглавления или сноску"
                  showLabelFrom="sm"
                  variant="outline"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onOpenAnchorModal('create')}
                />
                {resolvedIsPremium && (
                  <ResponsiveActionBtn
                    icon={<Sparkles size={16} />}
                    label="Премиум эмодзи"
                    title="Вставить кастомный Telegram-эмодзи (доступно с Telegram Premium)"
                    showLabelFrom="sm"
                    variant="outline"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onOpenEmojiTimeModal('custom_emoji')}
                  />
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-1 ml-auto">
            <button
              type="button"
              disabled={!canUndo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={onUndo}
              title="Отменить"
              aria-label="Отменить"
              className="w-8 h-8 rounded-xl bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 border border-pink-300/90 text-pink-600 flex items-center justify-center shadow-2xs hover:brightness-102 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={onRedo}
              title="Повторить"
              aria-label="Повторить"
              className="w-8 h-8 rounded-xl bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 border border-pink-300/90 text-pink-600 flex items-center justify-center shadow-2xs hover:brightness-102 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Redo2 size={14} />
            </button>
            {postText.length > 0 && (
              <button
                type="button"
                onClick={onClearText}
                title="Очистить поле текста"
                aria-label="Очистить поле текста"
                className="w-8 h-8 rounded-xl bg-gradient-to-r from-rose-500 via-pink-600 to-orange-500 text-white flex items-center justify-center shadow-2xs hover:brightness-105 transition-all cursor-pointer"
              >
                <Eraser size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Textarea with Floating Selection Toolbar */}
        <div className="relative">
          <TelegramFloatingToolbar
            toolbarRef={toolbarRef as React.RefObject<HTMLDivElement>}
            toolbarPos={toolbarPos}
            selectedText={selectedText}
            messageFormat={messageFormat}
            isTelegramPremium={resolvedIsPremium}
            activeStyles={activeStyles}
            onApplyFormat={onApplyFormat}
            onOpenLinkModal={onOpenLinkModal}
            onOpenTableModal={onOpenTableModal}
            onOpenMediaModal={onOpenMediaModal}
            onOpenButtonModal={onOpenButtonModal}
            onOpenFormulaModal={() => onOpenEmojiTimeModal('latex')}
            onOpenQuoteModal={onOpenQuoteModal}
            onOpenEmojiTimeModal={onOpenEmojiTimeModal}
            onOpenAnchorModal={onOpenAnchorModal}
            onClose={onCloseToolbar}
            isFixed
          />

          <textarea
            ref={textareaRef as React.RefObject<HTMLTextAreaElement>}
            rows={12}
            value={postText}
            onChange={(e) => onChangePostText(e.target.value)}
            onSelect={onSelectionChange}
            onKeyUp={onSelectionChange}
            onMouseUp={onSelectionChange}
            onKeyDown={onKeyDown}
            placeholder={
              isRich
                ? 'Введите текст статьи... Выделите любое слово или абзац, чтобы открыть всплывающую панель форматирования Rich / Instant View.'
                : 'Введите текст поста... Выделите фрагмент текста для быстрого оформления жирного шрифта, курсива, спойлера, цитаты или ссылки.'
            }
            className={`w-full min-h-[260px] px-4 py-3 rounded-2xl text-[15px] text-slate-900 leading-relaxed placeholder:text-slate-500 focus:outline-none resize-y transition-all ${
              isOverLimit
                ? `bg-rose-50/55 border-2 border-rose-500 focus:border-rose-600 ${
                    limitHighlightPulse
                      ? 'ring-4 ring-rose-400/80 shadow-[0_0_20px_rgba(244,63,94,0.35)]'
                      : 'ring-2 ring-rose-400/55'
                  }`
                : 'bg-white/85 border border-pink-300/80 focus:border-pink-500'
            }`}
          />
        </div>

        <div className="flex items-start justify-between gap-3 flex-wrap pt-0.5">
          <div className="flex flex-col gap-2 min-w-0">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={linkPreviewEnabled}
                onChange={(e) => onChangeLinkPreviewEnabled(e.target.checked)}
                className="w-4 h-4 accent-pink-600 rounded cursor-pointer shrink-0"
              />
              <span className="text-[14px] text-slate-800 font-medium leading-snug">
                Показывать предпоказ ссылки в постах
              </span>
            </label>
            {linkPreviewEnabled && onChangeLinkPreviewAboveText && (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <span className="text-[14px] text-slate-700">Расположение превью:</span>
                <button
                  type="button"
                  onClick={() => onChangeLinkPreviewAboveText(true)}
                  className={`px-3 py-1 rounded-xl text-[14px] font-semibold transition-all cursor-pointer ${
                    linkPreviewAboveText
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shadow-xs'
                      : 'bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 border border-pink-300/80 text-slate-800 hover:border-pink-400'
                  }`}
                >
                  Сверху поста
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLinkPreviewAboveText(false)}
                  className={`px-3 py-1 rounded-xl text-[14px] font-semibold transition-all cursor-pointer ${
                    !linkPreviewAboveText
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white shadow-xs'
                      : 'bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 border border-pink-300/80 text-slate-800 hover:border-pink-400'
                  }`}
                >
                  Снизу поста
                </button>
              </div>
            )}
          </div>

          {isOverLimit ? (
            <div
              className={`px-3 py-1.5 rounded-xl bg-rose-100/95 border-2 border-rose-500 text-rose-800 text-[14px] font-bold leading-snug break-words ${
                limitHighlightPulse ? 'ring-2 ring-rose-400/80' : ''
              }`}
            >
              {shownChars} / {maxChars} симв. · Превышен лимит Telegram (удалите минимум {shownChars - maxChars} симв.)
            </div>
          ) : (
            <UnboxedMetaLine items={[`${shownChars} / ${maxChars} симв.`]} />
          )}
        </div>
      </div>
    </CollapsibleSection>
  );
};
