import React from 'react';
import { Calendar, Sparkles, Loader2, Check, Send } from 'lucide-react';
import { GallerySelectModal } from '../../GallerySelectModal';
import { ChatMediaModal } from '../../ChatFormatModals';
import { ImageBuilderModal } from '../../image-builder';
import { SelectionParticipantItem } from './selectionEditorUtils';

interface SelectionScheduleFooterProps {
  isEdit: boolean;
  minParticipants: number;
  setMinParticipants: (v: number) => void;
  maxParticipants: number;
  setMaxParticipants: (v: number) => void;
  minSubscribers: number;
  setMinSubscribers: (v: number) => void;
  scheduledAt: string;
  setScheduledAt: (v: string) => void;
  rules: string;
  setRules: (v: string) => void;
  isSendingTest: boolean;
  isSubmitting: boolean;
  onSendTest: () => void;
  onClose: () => void;
}

export const SelectionScheduleFooter: React.FC<SelectionScheduleFooterProps> = ({
  isEdit,
  minParticipants,
  setMinParticipants,
  maxParticipants,
  setMaxParticipants,
  minSubscribers,
  setMinSubscribers,
  scheduledAt,
  setScheduledAt,
  rules,
  setRules,
  isSendingTest,
  isSubmitting,
  onSendTest,
  onClose
}) => {
  return (
    <>
      <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-sky-400/15 via-pink-400/15 via-orange-400/15 via-pink-400/15 to-sky-400/15 backdrop-blur-md border border-pink-200/80 space-y-4 shadow-2xs">
        <div className="flex items-center gap-2 border-b border-pink-200/70 pb-2">
          <Calendar className="w-4 h-4 text-pink-600 shrink-0" />
          <span className="text-[14px] font-bold text-slate-900">
            Условия участия и график публикации
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="text-[14px] font-bold text-slate-800 block mb-1">
              Мин. каналов (для запуска)
            </label>
            <input
              type="number"
              min={1}
              max={50}
              value={minParticipants}
              onChange={(e) => {
                const raw = Number(e.target.value);
                setMinParticipants(Number.isFinite(raw) ? Math.min(50, Math.max(1, raw)) : 5);
              }}
              className="w-full px-3 py-2 rounded-2xl bg-white/90 border border-pink-200 text-slate-900 font-medium text-[14px]"
            />
            <span className="block mt-1 text-[14px] text-slate-600">
              Если меньше — автоперенос на 1 неделю
            </span>
          </div>

          <div>
            <label className="text-[14px] font-bold text-slate-800 block mb-1">
              Макс. участников (до 50)
            </label>
            <input
              type="number"
              min={2}
              max={50}
              value={maxParticipants}
              onChange={(e) => {
                const raw = Number(e.target.value);
                setMaxParticipants(Number.isFinite(raw) ? Math.min(50, Math.max(2, raw)) : 10);
              }}
              className="w-full px-3 py-2 rounded-2xl bg-white/90 border border-pink-200 text-slate-900 font-medium text-[14px]"
            />
            <span className="block mt-1 text-[14px] text-slate-600">
              Лимит Rich-поста: до 50 каналов
            </span>
          </div>

          <div>
            <label className="text-[14px] font-bold text-slate-800 block mb-1">
              Мин. подписчиков
            </label>
            <input
              type="number"
              min={0}
              value={minSubscribers}
              onChange={(e) => setMinSubscribers(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-2xl bg-white/90 border border-pink-200 text-slate-900 font-medium text-[14px]"
            />
          </div>

          <div>
            <label className="text-[14px] font-bold text-slate-800 block mb-1">
              Дата и время публикации (МСК) *
            </label>
            <input
              type="datetime-local"
              required
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="w-full px-3 py-2 rounded-2xl bg-white/90 border border-pink-200 text-slate-900 font-medium text-[14px]"
            />
          </div>
        </div>

        <div>
          <label className="text-[14px] font-bold text-slate-800 block mb-1">
            Правила размещения в каналах-участниках
          </label>
          <input
            type="text"
            value={rules}
            onChange={(e) => setRules(e.target.value)}
            placeholder="Например: 24 часа в ленте, 2 часа в топе без перекрытия"
            className="w-full px-3.5 py-2 rounded-2xl bg-white/90 border border-pink-200 text-slate-900 font-medium text-[14px]"
          />
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onSendTest}
          disabled={isSendingTest}
          className="w-full sm:w-auto px-4 py-2.5 rounded-2xl bg-white/90 border border-pink-200 text-slate-800 font-bold text-[14px] cursor-pointer inline-flex items-center justify-center gap-2 shadow-2xs hover:bg-white transition-all disabled:opacity-50"
        >
          {isSendingTest ? <Loader2 className="w-4 h-4 animate-spin text-pink-600" /> : <Send className="w-4 h-4 text-pink-600" />}
          <span>Тест себе в Telegram</span>
        </button>

        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-2xl bg-white/90 border border-pink-200 text-slate-700 font-bold text-[14px] hover:bg-white cursor-pointer transition-all"
          >
            Отмена
          </button>

          <button
            type="submit"
            disabled={isSubmitting}
            className="px-6 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 hover:opacity-95 text-white font-black text-[14px] shadow-md cursor-pointer transition-all disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Сохранение...</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4 stroke-[3]" />
                <span>{isEdit ? 'Сохранить изменения' : 'Открыть набор в подборку'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </>
  );
};

interface SelectionAuxModalsProps {
  currentUser: any;
  categories: string[];
  headerTitle: string;
  imageUrl: string;
  setImageUrl: (v: string) => void;
  setPostText: React.Dispatch<React.SetStateAction<string>>;
  editingChannel: SelectionParticipantItem | null;
  setEditingChannel: React.Dispatch<React.SetStateAction<SelectionParticipantItem | null>>;
  isGalleryOpen: boolean;
  setIsGalleryOpen: (v: boolean) => void;
  isChannelGalleryOpen: boolean;
  setIsChannelGalleryOpen: (v: boolean) => void;
  mediaModalState: { isOpen: boolean; type: 'photo' | 'slideshow' | 'collage'; target: 'cover' | 'channel' | 'text' };
  setMediaModalState: React.Dispatch<React.SetStateAction<{ isOpen: boolean; type: 'photo' | 'slideshow' | 'collage'; target: 'cover' | 'channel' | 'text' }>>;
  onApplyMediaBlock: (code: string) => void;
  imageBuilderTarget: 'cover' | 'channel' | null;
  setImageBuilderTarget: (v: 'cover' | 'channel' | null) => void;
  onBalanceUpdated?: (newBalance: number) => void;
  setFeedbackMessage: (v: { type: 'success' | 'error' | 'info'; text: string } | null) => void;
}

export const SelectionAuxModals: React.FC<SelectionAuxModalsProps> = ({
  currentUser,
  categories,
  headerTitle,
  imageUrl,
  setImageUrl,
  setPostText,
  editingChannel,
  setEditingChannel,
  isGalleryOpen,
  setIsGalleryOpen,
  isChannelGalleryOpen,
  setIsChannelGalleryOpen,
  mediaModalState,
  setMediaModalState,
  onApplyMediaBlock,
  imageBuilderTarget,
  setImageBuilderTarget,
  onBalanceUpdated,
  setFeedbackMessage
}) => {
  const userIdStr = String(currentUser?.id || currentUser?.telegramId || '16926299042');
  return (
    <>
      <GallerySelectModal
        isOpen={isGalleryOpen}
        onClose={() => setIsGalleryOpen(false)}
        userId={userIdStr}
        title="Выбор обложки для подборки из галереи"
        onSelect={(urls) => {
          if (urls.length > 0) {
            setImageUrl(urls[0]);
            setPostText((prev) => {
              const md = `![](${urls[0]})`;
              if (prev.includes(urls[0])) return prev;
              return prev ? `${md}\n\n${prev}` : md;
            });
          }
        }}
      />

      <GallerySelectModal
        isOpen={isChannelGalleryOpen}
        onClose={() => setIsChannelGalleryOpen(false)}
        userId={userIdStr}
        title="Выбор аватара канала из галереи"
        onSelect={(urls) => {
          if (urls.length > 0 && editingChannel) {
            setEditingChannel({ ...editingChannel, channel_avatar_url: urls[0] });
          }
          setIsChannelGalleryOpen(false);
        }}
      />

      {mediaModalState.isOpen && (
        <ChatMediaModal
          isOpen={mediaModalState.isOpen}
          onClose={() => setMediaModalState((prev) => ({ ...prev, isOpen: false }))}
          onApply={onApplyMediaBlock}
          initialType={mediaModalState.type}
        />
      )}

      <ImageBuilderModal
        isOpen={imageBuilderTarget !== null}
        onClose={() => setImageBuilderTarget(null)}
        title="Генерация картинки"
        editorFormat="rich"
        defaultTargetMode="photo"
        allowMultiple={imageBuilderTarget !== 'channel'}
        initialPrompt={
          imageBuilderTarget === 'channel'
            ? `Аватар или иллюстрация для Telegram канала "${editingChannel?.channel_name || categories[0] || 'Бизнес'}"`
            : headerTitle
            ? `Стильная обложка для подборки каналов Telegram: "${headerTitle}". Категория: ${categories[0] || 'Бизнес'}.`
            : `Стильная обложка для подборки каналов Telegram. Категория: ${categories[0] || 'Бизнес'}.`
        }
        userId={userIdStr}
        userBalance={Number(currentUser?.pointsBalance ?? currentUser?.balance ?? 0)}
        onRefreshUser={() => onBalanceUpdated?.(Number(currentUser?.pointsBalance ?? currentUser?.balance ?? 0))}
        onSelectImage={(url) => {
          if (imageBuilderTarget === 'channel' && editingChannel) {
            setEditingChannel({ ...editingChannel, channel_avatar_url: url });
            setFeedbackMessage({ type: 'success', text: 'Картинка канала сгенерирована!' });
          } else {
            setImageUrl(url);
            setPostText((prev) => {
              const md = `![](${url})`;
              if (prev.includes(url)) return prev;
              return prev ? `${md}\n\n${prev}` : md;
            });
            setFeedbackMessage({ type: 'success', text: 'Обложка подборки создана и вставлена в публикацию!' });
          }
          setImageBuilderTarget(null);
        }}
        onSelectImages={(urls, targetMode) => {
          if (!urls || urls.length === 0) return;
          if (imageBuilderTarget === 'channel' && editingChannel) {
            setEditingChannel({ ...editingChannel, channel_avatar_url: urls[0] });
            setFeedbackMessage({ type: 'success', text: 'Картинка канала сгенерирована!' });
            setImageBuilderTarget(null);
            return;
          }

          if (targetMode === 'slideshow') {
            const snippet = `<tg-slideshow>\n${urls.map((u) => `![](${u})`).join('\n')}\n</tg-slideshow>`;
            if (!imageUrl) setImageUrl(urls[0]);
            setPostText((prev) => (prev ? `${snippet}\n\n${prev}` : snippet));
            setFeedbackMessage({ type: 'success', text: `Слайдер (${urls.length} фото) создан и вставлен в подборку!` });
          } else if (targetMode === 'collage') {
            const snippet = `<tg-collage>\n${urls.map((u) => `![](${u})`).join('\n')}\n</tg-collage>`;
            if (!imageUrl) setImageUrl(urls[0]);
            setPostText((prev) => (prev ? `${snippet}\n\n${prev}` : snippet));
            setFeedbackMessage({ type: 'success', text: `Коллаж (${urls.length} фото) создан и вставлен в подборку!` });
          } else {
            setImageUrl(urls[0]);
            setPostText((prev) => {
              const md = `![](${urls[0]})`;
              if (prev.includes(urls[0])) return prev;
              return prev ? `${md}\n\n${prev}` : md;
            });
            setFeedbackMessage({ type: 'success', text: 'Обложка подборки создана и вставлена в публикацию!' });
          }
          setImageBuilderTarget(null);
        }}
      />
    </>
  );
};
