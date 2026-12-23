import React from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarClock,
  CheckCircle2,
  Globe,
  Loader2,
  Save,
  Send,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import { ResponsiveActionBtn } from '../../ui-kit/ResponsiveActionBtn';

export interface EditorActionControlsProps {
  publishToSocialFeed: boolean;
  onChangePublishToSocialFeed: (val: boolean) => void;
  publishedBlogSlug: string | null;
  isSaving: boolean;
  isTestingSend: boolean;
  isPublishingNow: boolean;
  hasSelectedDraft: boolean;
  selectedPostStatus?: string;
  isScheduledOrAutopost?: boolean;
  isOverLimit: boolean;
  onOverLimitAttempt?: () => void;
  onSaveDraft: () => void;
  onEnqueueChannelSlot?: () => void;
  onTestSendDm: () => void;
  onPublishNow: () => void;
  onRequestDeleteDraft?: () => void;
  onNavigate?: (path: string) => void;
}

export const EditorActionControlsCard: React.FC<EditorActionControlsProps> = ({
  publishToSocialFeed,
  onChangePublishToSocialFeed,
  publishedBlogSlug,
  isSaving,
  isTestingSend,
  isPublishingNow,
  hasSelectedDraft,
  selectedPostStatus,
  isScheduledOrAutopost = false,
  isOverLimit,
  onOverLimitAttempt,
  onSaveDraft,
  onEnqueueChannelSlot,
  onTestSendDm,
  onPublishNow,
  onRequestDeleteDraft,
  onNavigate
}) => {
  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-md">
      <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 backdrop-blur-xl p-4 sm:p-5 space-y-3.5 min-w-0">
        <div
          onClick={() => onChangePublishToSocialFeed(!publishToSocialFeed)}
          role="switch"
          aria-checked={publishToSocialFeed}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onChangePublishToSocialFeed(!publishToSocialFeed);
            }
          }}
          className="flex items-start gap-3 p-3 rounded-2xl bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 border border-pink-300/80 cursor-pointer select-none transition-all hover:border-pink-400"
        >
          <span
            className={`mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-all ${
              publishToSocialFeed
                ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 shadow-xs'
                : 'bg-white/90 border border-pink-300'
            }`}
          >
            <span
              className={`h-5 w-5 rounded-full transition-transform shadow-xs ${
                publishToSocialFeed
                  ? 'translate-x-5 bg-white'
                  : 'translate-x-0 bg-pink-300'
              }`}
            />
          </span>
          <span className="text-[14px] text-slate-900 font-medium leading-snug break-words min-w-0">
            Дублировать публикацию в открытую ленту блога платформы{' '}
            <a
              href="/posts"
              onClick={(e) => {
                e.stopPropagation();
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate('/posts');
                }
              }}
              className="font-bold text-pink-700 hover:text-sky-700 underline underline-offset-2"
            >
              iismm.ru/posts
            </a>
          </span>
        </div>

        {publishedBlogSlug && (
          <a
            href={`/posts/${publishedBlogSlug}`}
            onClick={(e) => {
              if (onNavigate) {
                e.preventDefault();
                onNavigate(`/posts/${publishedBlogSlug}`);
              }
            }}
            className="inline-flex items-center gap-1.5 text-[14px] font-bold text-pink-700 hover:text-sky-700 underline break-words"
          >
            <Globe size={15} className="shrink-0" />
            <span>Открыть опубликованную запись в ленте iismm.ru/posts</span>
          </a>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {isScheduledOrAutopost ? (
            <ResponsiveActionBtn
              icon={isSaving ? <Loader2 size={17} className="animate-spin" /> : <CalendarClock size={17} />}
              label="Сохранить в отложку"
              title={
                isOverLimit
                  ? 'Превышен лимит символов Telegram — сократите текст перед сохранением'
                  : 'Сохранить публикацию и активировать расписание отложенного постинга'
              }
              variant="vivid"
              alwaysShowLabel
              onClick={isOverLimit && onOverLimitAttempt ? onOverLimitAttempt : onSaveDraft}
              disabled={isSaving}
              className={`flex-1 min-w-[180px] ${
                isOverLimit ? 'opacity-45 grayscale-[45%] cursor-not-allowed' : ''
              }`}
            />
          ) : selectedPostStatus === 'опубликован' ? (
            <ResponsiveActionBtn
              icon={isSaving ? <Loader2 size={17} className="animate-spin" /> : <Save size={17} />}
              label="Сохранить изменения"
              title={
                isOverLimit
                  ? 'Превышен лимит символов Telegram — сократите текст перед сохранением'
                  : 'Сохранить отредактированный пост без включения автопубликации'
              }
              variant="vivid"
              alwaysShowLabel
              onClick={isOverLimit && onOverLimitAttempt ? onOverLimitAttempt : onSaveDraft}
              disabled={isSaving}
              className={`flex-1 min-w-[180px] ${
                isOverLimit ? 'opacity-45 grayscale-[45%] cursor-not-allowed' : ''
              }`}
            />
          ) : (
            <ResponsiveActionBtn
              icon={isSaving ? <Loader2 size={17} className="animate-spin" /> : <Save size={17} />}
              label="Сохранить"
              title={
                isOverLimit
                  ? 'Превышен лимит символов Telegram — сократите текст перед сохранением'
                  : 'Сохранить черновик и расписание'
              }
              variant="outline"
              onClick={isOverLimit && onOverLimitAttempt ? onOverLimitAttempt : onSaveDraft}
              disabled={isSaving}
              className={isOverLimit ? 'opacity-45 grayscale-[45%] cursor-not-allowed' : ''}
            />
          )}

          <ResponsiveActionBtn
            icon={isTestingSend ? <Loader2 size={17} className="animate-spin" /> : <Sparkles size={17} />}
            label="Тест в личку"
            title={
              isOverLimit
                ? 'Превышен лимит символов Telegram — сократите текст перед отправкой'
                : 'Отправить тестовый пост себе в личные сообщения от @IIrkiBot'
            }
            variant="outline"
            onClick={isOverLimit && onOverLimitAttempt ? onOverLimitAttempt : onTestSendDm}
            disabled={isTestingSend}
            className={isOverLimit ? 'opacity-45 grayscale-[45%] cursor-not-allowed' : ''}
          />

          {onEnqueueChannelSlot && (
            <ResponsiveActionBtn
              icon={isSaving ? <Loader2 size={17} className="animate-spin" /> : <CalendarClock size={17} />}
              label="В очередь канала"
              title={
                isOverLimit
                  ? 'Превышен лимит символов Telegram — сократите текст перед постановкой в очередь'
                  : 'Автоматически поставить пост в ближайшее свободное окно очереди выбранного канала'
              }
              variant="outline"
              onClick={isOverLimit && onOverLimitAttempt ? onOverLimitAttempt : onEnqueueChannelSlot}
              disabled={isSaving}
              className={isOverLimit ? 'opacity-45 grayscale-[45%] cursor-not-allowed' : ''}
            />
          )}

          {!isScheduledOrAutopost && (
            <ResponsiveActionBtn
              icon={isPublishingNow ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
              label="Опубликовать"
              title={
                isOverLimit
                  ? 'Превышен лимит символов Telegram — сократите текст перед публикацией'
                  : 'Опубликовать пост в выбранные каналы прямо сейчас'
              }
              variant={selectedPostStatus === 'опубликован' ? 'outline' : 'vivid'}
              alwaysShowLabel={selectedPostStatus !== 'опубликован'}
              onClick={isOverLimit && onOverLimitAttempt ? onOverLimitAttempt : onPublishNow}
              disabled={isPublishingNow}
              className={`${selectedPostStatus === 'опубликован' ? '' : 'flex-1 min-w-[150px]'} ${
                isOverLimit ? 'opacity-45 grayscale-[45%] cursor-not-allowed' : ''
              }`}
            />
          )}

          {hasSelectedDraft && onRequestDeleteDraft && (
            <ResponsiveActionBtn
              icon={<Trash2 size={17} />}
              label="Удалить"
              title="Удалить текущий черновик"
              variant="danger"
              showLabelFrom="lg"
              onClick={onRequestDeleteDraft}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export interface EditorBottomStatusToastProps {
  statusMessage: { type: 'success' | 'error' | 'info'; text: string } | null;
  onClear: () => void;
}

export const EditorBottomStatusToast: React.FC<EditorBottomStatusToastProps> = ({
  statusMessage,
  onClear
}) => {
  if (!statusMessage || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 sm:bottom-5 left-1/2 -translate-x-1/2 z-[120] w-[calc(100%-24px)] max-w-xl pointer-events-auto"
    >
      <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-xl">
        <div className="flex items-start justify-between gap-2.5 px-4 py-3 rounded-[14.5px] bg-gradient-to-r from-sky-100/92 via-pink-100/92 via-orange-100/92 via-pink-100/92 to-sky-100/92 backdrop-blur-xl">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <CheckCircle2
              size={18}
              className={`mt-0.5 shrink-0 ${
                statusMessage.type === 'error' ? 'text-rose-600' : 'text-pink-600'
              }`}
            />
            <span
              className={`text-[14px] font-semibold leading-snug break-words ${
                statusMessage.type === 'error' ? 'text-rose-800' : 'text-slate-900'
              }`}
            >
              {statusMessage.text}
            </span>
          </div>
          <button
            type="button"
            onClick={onClear}
            title="Скрыть уведомление"
            className="p-1 rounded-lg hover:bg-white/70 text-slate-600 hover:text-slate-900 cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
