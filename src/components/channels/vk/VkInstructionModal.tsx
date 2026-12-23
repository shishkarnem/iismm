import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  CheckCircle2,
  Copy,
  HelpCircle,
  KeyRound,
  Link2,
  Radio,
  Send,
  Shield,
  Users,
  X
} from 'lucide-react';

export interface VkInstructionModalProps {
  isOpen: boolean;
  onClose: () => void;
  callbackUrl?: string;
  onOpenAuth?: () => void;
  onOpenTargets?: () => void;
}

export const VkInstructionModal: React.FC<VkInstructionModalProps> = ({
  isOpen,
  onClose,
  callbackUrl = 'https://iismm.ru/api/vk/callback',
  onOpenAuth,
  onOpenTargets
}) => {
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (!isOpen || typeof document === 'undefined') return null;

  const copyCallbackUrl = async () => {
    try {
      await navigator.clipboard.writeText(callbackUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1600);
    } catch {
      // ignore
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[270] flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/55 via-pink-200/55 via-orange-200/55 via-pink-200/55 to-sky-200/55 backdrop-blur-md overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="my-auto w-full max-w-2xl max-h-[88vh] flex flex-col p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/92 via-pink-100/92 via-orange-100/92 via-pink-100/92 to-sky-100/92 backdrop-blur-xl flex flex-col max-h-[calc(88vh-3px)] min-w-0 overflow-hidden">
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-pink-300/80 flex items-start justify-between gap-3 shrink-0 min-w-0">
            <div className="flex items-start gap-3 min-w-0">
              <div className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[18px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent break-words">
                  Подробная инструкция: ВКонтакте и кросспостинг (в разработке)
                </h3>
                <p className="text-[14px] text-slate-800 font-medium break-words">
                  Пошаговая настройка привязки, сообществ и переноса постов в обе стороны
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/80 hover:bg-white border border-pink-300 text-slate-900 cursor-pointer shrink-0"
              aria-label="Закрыть инструкцию"
            >
              <X className="w-5 h-5 text-pink-600" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-left text-[14px] text-slate-900 leading-relaxed min-w-0">
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 border border-orange-300 text-slate-900 text-[14px] font-semibold flex items-start gap-2">
              <HelpCircle className="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
              <span className="break-words">
                Обратите внимание: интеграция с ВКонтакте находится в разработке и может временно работать нестабильно, пока завершаются настройки и согласование прав со стороны ВКонтакте.
              </span>
            </div>

            {/* Step 1 */}
            <section className="p-4 rounded-2xl bg-white/65 border border-pink-300/90 space-y-2 min-w-0">
              <div className="flex items-center gap-2 font-extrabold text-[15px]">
                <span className="w-7 h-7 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shrink-0">
                  1
                </span>
                <span className="flex items-center gap-1.5 break-words">
                  <Link2 className="w-4 h-4 text-sky-600 shrink-0" />
                  <span>Привяжите личный профиль ВКонтакте</span>
                </span>
              </div>
              <p className="break-words">
                Нажмите кнопку <strong>«Привязка ВК»</strong> (на странице каналов или в профиле). Откроется отдельное окно официального входа VK ID. Нажмите <strong>«Разрешить»</strong> — окно само закроется, и ваш профиль появится в списке площадок.
              </p>
              <p className="text-slate-700 break-words">
                Если в первый раз окно показало ошибку про устаревшую сессию — просто нажмите привязку повторно (проблема с перехватом возврата браузером уже исправлена, обновите страницу через Ctrl+F5 при необходимости).
              </p>
            </section>

            {/* Step 2 */}
            <section className="p-4 rounded-2xl bg-white/65 border border-pink-300/90 space-y-2 min-w-0">
              <div className="flex items-center gap-2 font-extrabold text-[15px]">
                <span className="w-7 h-7 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shrink-0">
                  2
                </span>
                <span className="flex items-center gap-1.5 break-words">
                  <Users className="w-4 h-4 text-pink-600 shrink-0" />
                  <span>Почему видна только личная страница и как добавить сообщество</span>
                </span>
              </div>
              <p className="break-words">
                ВКонтакте включает права на автоматическую загрузку списка ваших групп (<code>groups</code>) и публикацию с медиафайлами (<code>wall</code>, <code>photos</code>, <code>video</code>, <code>docs</code>) только после одобрения приложения <strong>ИИSMM (54980033)</strong> техподдержкой ВКонтакте.
              </p>
              <div className="p-3 rounded-xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-orange-300 space-y-1.5 break-words">
                <div className="font-extrabold text-slate-900">
                  Добавить сообщество можно уже сейчас (не дожидаясь одобрения!):
                </div>
                <p>
                  Откройте окно <strong>«Сообщества и личка ВК»</strong> и в поле <strong>«Добавить сообщество по ссылке»</strong> вставьте ссылку на вашу группу (например, <code>https://vk.com/my_group</code> или <code>https://vk.com/club123456</code>), либо её короткое имя / числовой ID, и нажмите <strong>«Добавить»</strong>. Сообщество сразу подтянется с названием и аватаркой — можно настраивать перенос постов <strong>ВКонтакте → Telegram</strong> через Callback API.
                </p>
              </div>
            </section>

            {/* Step 3 - Detailed Callback API */}
            <section className="p-4 rounded-2xl bg-white/65 border border-pink-300/90 space-y-3 min-w-0">
              <div className="flex items-center gap-2 font-extrabold text-[15px]">
                <span className="w-7 h-7 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shrink-0">
                  3
                </span>
                <span className="flex items-center gap-1.5 break-words">
                  <Radio className="w-4 h-4 text-orange-600 shrink-0" />
                  <span>Пошаговая настройка Callback API (ВКонтакте → Telegram)</span>
                </span>
              </div>

              <div className="space-y-2.5 pl-1">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <p className="break-words">
                    <strong>Шаг 3.1. Откройте настройки вашей группы в ВК:</strong> зайдите в сообщество → справа (или в меню сверху) нажмите <strong>«Управление»</strong> → раздел <strong>«Работа с API»</strong> → вкладка <strong>«Callback API»</strong>.
                  </p>
                </div>

                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <p className="break-words">
                    <strong>Шаг 3.2. Выберите версию API:</strong> в выпадающем списке <strong>«Версия API»</strong> укажите <strong>5.199</strong> (последняя поддерживаемая нашим сервером версия).
                  </p>
                </div>

                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <p className="break-words">
                      <strong>Шаг 3.3. Скопируйте «Строку подтверждения» из ВК к нам:</strong> на вкладке «Настройки сервера» ВКонтакте покажет поле <em>«Строка, которую должен вернуть сервер»</em> (например, <code>a8f31c9b</code>). Скопируйте её и вставьте в карточке вашего сообщества у нас в поле <strong>«Код подтверждения Callback API»</strong>, затем нажмите <strong>«Сохранить выбор и настройки»</strong>!
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <p className="break-words">
                      <strong>Шаг 3.4. Скопируйте наш «Секретный ключ» в ВК:</strong> в карточке сообщества у нас нажмите кнопку копирования рядом с полем <strong>«Секретный ключ»</strong> и вставьте его в поле <em>«Секретный ключ»</em> в настройках Callback API ВКонтакте. Без него сервер отклоняет запросы для вашей безопасности.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <div className="space-y-2 min-w-0 flex-1">
                    <p className="break-words">
                      <strong>Шаг 3.5. Вставьте «Адрес сервера» и нажмите «Подтвердить»:</strong>
                    </p>
                    <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 border border-pink-300">
                      <span className="font-bold break-all">{callbackUrl}</span>
                      <button
                        type="button"
                        onClick={copyCallbackUrl}
                        className="px-3 py-1 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-[14px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5 text-pink-600" />
                        <span>{copiedUrl ? 'Скопировано' : 'Копировать'}</span>
                      </button>
                    </div>
                    <p className="text-slate-700 break-words">
                      Убедитесь, что шаг 3.3 (код подтверждения) уже сохранён у нас, и только потом жмите в ВК кнопку <strong>«Подтвердить»</strong>.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <p className="break-words">
                    <strong>Шаг 3.6. Включите нужное событие:</strong> перейдите на соседнюю вкладку <strong>«Типы событий»</strong> в ВК и поставьте галочку напротив <strong>«Добавление записи на стене»</strong> (техническое имя — <code>wall_post_new</code>). Остальные события можно оставить выключенными.
                  </p>
                </div>

                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <p className="break-words">
                    <strong>Шаг 3.7. Подключите Telegram-канал:</strong> в карточке сообщества у нас включите галочку <strong>«ВКонтакте → Telegram»</strong> и укажите адрес канала (например, <code>@my_channel</code> или числовой ID чата). Обязательно проверьте, что наш бот <strong>@IIrkiBot</strong> добавлен в этот Telegram-канал как <strong>администратор с правом публикации</strong>!
                  </p>
                </div>
              </div>
            </section>

            {/* Step 4 - TG -> VK */}
            <section className="p-4 rounded-2xl bg-white/65 border border-pink-300/90 space-y-2 min-w-0">
              <div className="flex items-center gap-2 font-extrabold text-[15px]">
                <span className="w-7 h-7 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shrink-0">
                  4
                </span>
                <span className="flex items-center gap-1.5 break-words">
                  <Send className="w-4 h-4 text-pink-600 shrink-0" />
                  <span>Публикация и перенос Telegram → ВКонтакте</span>
                </span>
              </div>
              <ul className="space-y-1.5 list-disc pl-5 break-words">
                <li>
                  Можно выбрать <strong>только личную страницу</strong>, <strong>конкретные сообщества</strong> или нажать <strong>«Выбрать все»</strong> для одновременной публикации везде.
                </li>
                <li>
                  Лимиты стены ВКонтакте: до <strong>16 350 символов</strong> обычного текста и до <strong>10 вложений</strong> (фото, видео, документы). Сложная разметка Telegram очищается автоматически, ссылки сохраняются.
                </li>
                <li>
                  Защита от зацикливания встроена: пост, перенесённый из Telegram во ВКонтакте, не вернётся обратно в Telegram дублем.
                </li>
                <li>
                  После одобрения расширенных прав поддержкой ВК просто нажмите <strong>«Перепривязать»</strong> и <strong>«Обновить список»</strong> — отправка на стену с фото, видео и файлами активируется сразу.
                </li>
              </ul>
            </section>

            {/* Step 5 - FAQ */}
            <section className="p-4 rounded-2xl bg-white/65 border border-pink-300/90 space-y-2 min-w-0">
              <div className="flex items-center gap-2 font-extrabold text-[15px]">
                <HelpCircle className="w-5 h-5 text-pink-600 shrink-0" />
                <span>Частые вопросы и решения</span>
              </div>
              <div className="space-y-2 break-words">
                <p>
                  <strong>• ВКонтакте пишет «Сервер вернул неправильную строку»:</strong> проверьте, что вы сначала вставили строку подтверждения из ВК в карточку сообщества у нас и нажали «Сохранить выбор и настройки», и только потом нажали «Подтвердить» в ВК.
                </p>
                <p>
                  <strong>• Пост вышел в ВК, но не пришёл в Telegram:</strong> проверьте, что (1) включена галочка «ВКонтакте → Telegram», (2) в ВК отмечено событие «Добавление записи на стене» (`wall_post_new`), (3) секретный ключ совпадает до символа, и (4) бот <strong>@IIrkiBot</strong> является админом Telegram-канала.
                </p>
                <p>
                  <strong>• Горят оранжевые значки прав («Сообщества», «Стена», «Фото», «Видео», «Документы»):</strong> это значит, что заявка на расширенные права в поддержке ВКонтакте ещё на проверке. Как только их откроют, перепривяжите аккаунт в окне «Привязка ВК».
                </p>
              </div>
            </section>

            {/* Security Note */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-sky-300 flex items-start gap-2.5">
              <Shield className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
              <p className="text-[14px] text-slate-800 break-words">
                <strong>Безопасность:</strong> ваши токены ВКонтакте хранятся только на сервере в базе данных и никогда не передаются в браузер. Ключи Callback API проверяются в защищённом режиме.
              </p>
            </div>
          </div>

          {/* Footer actions */}
          <div className="p-4 border-t border-pink-300/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              {onOpenAuth && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuth();
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4 text-sky-600" />
                  <span>Привязка ВК</span>
                </button>
              )}
              {onOpenTargets && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenTargets();
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white/85 hover:bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Users className="w-4 h-4 text-pink-600" />
                  <span>Сообщества ВК</span>
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold cursor-pointer"
            >
              Понятно, закрыть
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
