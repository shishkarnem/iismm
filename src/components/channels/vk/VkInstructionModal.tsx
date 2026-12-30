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
import { VkTargetItem } from './types';

export interface VkInstructionModalProps {
  isOpen: boolean;
  onClose: () => void;
  callbackUrl?: string;
  target?: VkTargetItem | null;
  onOpenAuth?: () => void;
  onOpenTargets?: () => void;
}

export const VkInstructionModal: React.FC<VkInstructionModalProps> = ({
  isOpen,
  onClose,
  callbackUrl = 'https://iismm.ru/api/vk/callback',
  target = null,
  onOpenAuth,
  onOpenTargets
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!isOpen || typeof document === 'undefined') return null;

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[290] flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/50 via-pink-200/50 via-orange-200/50 via-pink-200/50 to-sky-200/50 backdrop-blur-md overflow-y-auto"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="my-auto w-full max-w-2xl max-h-[88vh] flex flex-col p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-xl flex flex-col max-h-[calc(88vh-3px)] min-w-0 overflow-hidden">
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-pink-300/80 flex items-start justify-between gap-3 shrink-0 min-w-0">
            <div className="flex items-start gap-3 min-w-0">
              <div className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[18px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent break-words">
                  {target
                    ? `Инструкция для «${target.name}»`
                    : 'Подробная инструкция: ВКонтакте и кросспостинг'}
                </h3>
                <p className="text-[14px] text-slate-800 font-medium break-words">
                  {target
                    ? 'Где взять код подтверждения, секретный ключ и включить события в ВК'
                    : 'Пошаговая настройка привязки, сообществ и переноса постов в обе стороны'}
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
            {/* Highlighted quick-copy box when opened for a specific community */}
            {target && target.targetType === 'group' && (
              <section className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 border border-sky-400 space-y-2.5 min-w-0">
                <div className="font-extrabold text-[15px] text-slate-900 flex items-center gap-2">
                  <Radio className="w-4 h-4 text-sky-600 shrink-0" />
                  <span className="break-words">Готовые данные для Callback API — {target.name}</span>
                </div>

                <div className="space-y-1.5 min-w-0">
                  <div className="font-bold text-slate-800">1. Адрес сервера (вставить в ВК):</div>
                  <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-white/80 border border-pink-300">
                    <span className="font-semibold break-all flex-1 min-w-0">{callbackUrl}</span>
                    <button
                      type="button"
                      onClick={() => copyValue('target_url', callbackUrl)}
                      className="px-3 py-1 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedKey === 'target_url' ? 'Скопировано' : 'Копировать'}</span>
                    </button>
                  </div>
                </div>

                {target.callbackSecret && (
                  <div className="space-y-1.5 min-w-0">
                    <div className="font-bold text-slate-800">2. Секретный ключ (вставить в ВК):</div>
                    <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-white/80 border border-pink-300">
                      <span className="font-semibold break-all flex-1 min-w-0">{target.callbackSecret}</span>
                      <button
                        type="button"
                        onClick={() => copyValue('target_secret', target.callbackSecret || '')}
                        className="px-3 py-1 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedKey === 'target_secret' ? 'Скопировано' : 'Копировать'}</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="text-slate-800 break-words">
                  <strong>3. Код подтверждения Callback API:</strong>{' '}
                  {target.confirmationCode
                    ? `сейчас сохранён «${target.confirmationCode}».`
                    : 'пока пуст — возьмите строку из настроек Callback API в вашем сообществе ВК (см. шаг 3.3 ниже) и вставьте её в карточку у нас.'}
                </div>

                <div className="text-slate-800 break-words">
                  <strong>4. Связанный Telegram-канал:</strong>{' '}
                  {target.tgChannelId ? target.tgChannelId : 'не указан (включите галочку «ВКонтакте → Telegram» и укажите @канал или ID).'}
                </div>
              </section>
            )}

            {/* Step 1 - Detailed Callback API (shown FIRST when opened for a specific group!) */}
            <section className="p-4 rounded-2xl bg-white/65 border border-pink-300/90 space-y-3 min-w-0">
              <div className="flex items-center gap-2 font-extrabold text-[15px]">
                <span className="w-7 h-7 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shrink-0">
                  1
                </span>
                <span className="flex items-center gap-1.5 break-words">
                  <Radio className="w-4 h-4 text-orange-600 shrink-0" />
                  <span>Где взять настройки Callback API в сообществе ВК</span>
                </span>
              </div>

              <div className="space-y-2.5 pl-1">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <p className="break-words">
                    <strong>Шаг 1.1. Откройте управление сообществом:</strong> зайдите в вашу группу ВКонтакте (нужны права администратора или владельца) → справа нажмите <strong>«Управление»</strong> → раздел <strong>«Работа с API»</strong> → вкладка <strong>«Callback API»</strong>.
                  </p>
                </div>

                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <p className="break-words">
                    <strong>Шаг 1.2. Настройки сервера и версия API:</strong> на вкладке <strong>«Настройки сервера»</strong> в поле <strong>«Версия API»</strong> выберите <strong>5.199</strong>.
                  </p>
                </div>

                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <p className="break-words">
                    <strong>Шаг 1.3. Код подтверждения (строка из ВК → к нам):</strong> скопируйте значение из поля <em>«Строка, которую должен вернуть сервер»</em> (например, <code>a8f31c9b</code>), вставьте в карточке сообщества у нас в поле <strong>«Код подтверждения Callback API»</strong> и нажмите <strong>«Сохранить выбор и настройки»</strong>.
                  </p>
                </div>

                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <p className="break-words">
                    <strong>Шаг 1.4. Секретный ключ (от нас → в ВК):</strong> скопируйте <strong>«Секретный ключ»</strong> из карточки сообщества у нас (или из блока выше) и вставьте его в поле <em>«Секретный ключ»</em> в настройках Callback API ВКонтакте. Без него сервер отклоняет запросы.
                  </p>
                </div>

                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <div className="space-y-2 min-w-0 flex-1">
                    <p className="break-words">
                      <strong>Шаг 1.5. Адрес сервера (от нас → в ВК):</strong> вставьте адрес ниже в поле <em>«Адрес сервера»</em> и нажмите в ВК кнопку <strong>«Подтвердить»</strong> (строка из шага 1.3 уже должна быть сохранена у нас!):
                    </p>
                    <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 to-orange-100/85 border border-pink-300">
                      <span className="font-bold break-all flex-1 min-w-0">{callbackUrl}</span>
                      <button
                        type="button"
                        onClick={() => copyValue('global_url', callbackUrl)}
                        className="px-3 py-1 rounded-xl bg-white/90 hover:bg-white border border-pink-300 text-[14px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5 text-pink-600" />
                        <span>{copiedKey === 'global_url' ? 'Скопировано' : 'Копировать'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <p className="break-words">
                    <strong>Шаг 1.6. Включите событие новой записи:</strong> откройте вкладку <strong>«Типы событий»</strong> в ВК и поставьте галочку напротив <strong>«Добавление записи на стене»</strong> (<code>wall_post_new</code>). Остальные события можно оставить выключенными.
                  </p>
                </div>

                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-1" />
                  <p className="break-words">
                    <strong>Шаг 1.7. Подключите Telegram-канал:</strong> в карточке сообщества у нас включите галочку <strong>«ВКонтакте → Telegram»</strong>, введите <code>@my_channel</code> или числовой ID канала и нажмите <strong>«Сохранить выбор и настройки»</strong>. Проверьте, что бот <strong>@IIrkiBot</strong> добавлен администратором этого Telegram-канала с правом публикации!
                  </p>
                </div>
              </div>
            </section>

            {/* Step 2 - OAuth */}
            <section className="p-4 rounded-2xl bg-white/65 border border-pink-300/90 space-y-2 min-w-0">
              <div className="flex items-center gap-2 font-extrabold text-[15px]">
                <span className="w-7 h-7 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shrink-0">
                  2
                </span>
                <span className="flex items-center gap-1.5 break-words">
                  <Link2 className="w-4 h-4 text-sky-600 shrink-0" />
                  <span>Привязка личного профиля и обновление списка групп</span>
                </span>
              </div>
              <p className="break-words">
                Нажмите <strong>«Привязка ВК»</strong> → в окне VK ID нажмите <strong>«Разрешить»</strong>. Все ваши сообщества, где вы администратор или редактор, подтянутся автоматически через кнопку <strong>«Обновить список»</strong>.
              </p>
              <p className="text-slate-700 break-words">
                Если нужное сообщество не появилось сразу, добавьте его вручную в поле <strong>«Добавить сообщество вручную»</strong> — вставьте ссылку (например, <code>https://vk.com/my_group</code>), короткое имя или числовой ID.
              </p>
            </section>

            {/* Step 3 - TG -> VK */}
            <section className="p-4 rounded-2xl bg-white/65 border border-pink-300/90 space-y-2 min-w-0">
              <div className="flex items-center gap-2 font-extrabold text-[15px]">
                <span className="w-7 h-7 rounded-full bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white flex items-center justify-center shrink-0">
                  3
                </span>
                <span className="flex items-center gap-1.5 break-words">
                  <Send className="w-4 h-4 text-pink-600 shrink-0" />
                  <span>Автопостинг Telegram → ВКонтакте и редактор постов</span>
                </span>
              </div>
              <ul className="space-y-1.5 list-disc pl-5 break-words">
                <li>
                  Можно включить галочку <strong>«Telegram → ВКонтакте»</strong> для личной страницы, отдельных сообществ или всех сразу. Если поле Telegram-канала оставить пустым, в ВК уйдут посты из любого вашего канала.
                </li>
                <li>
                  Разметка Telegram V2 и Rich очищается автоматически: таблицы переводятся в читаемый список строк, внешние ссылки выводятся в формате <strong>Название: https://...</strong>, а медиа из блоков видео, галерей, коллажей и слайдшоу прикрепляются вложениями (до 10 файлов, видео до 1 ГБ).
                </li>
                <li>
                  Защита от дублей включена: пост, перенесённый из Telegram во ВКонтакте, не вернётся обратно в Telegram.
                </li>
              </ul>
            </section>

            {/* Step 4 - FAQ */}
            <section className="p-4 rounded-2xl bg-white/65 border border-pink-300/90 space-y-2 min-w-0">
              <div className="flex items-center gap-2 font-extrabold text-[15px]">
                <HelpCircle className="w-5 h-5 text-pink-600 shrink-0" />
                <span>Частые вопросы и решения</span>
              </div>
              <div className="space-y-2 break-words">
                <p>
                  <strong>• ВКонтакте пишет «Сервер вернул неправильную строку»:</strong> сначала сохраните строку подтверждения из ВК в карточке сообщества у нас («Сохранить выбор и настройки»), и только потом жмите «Подтвердить» в ВК.
                </p>
                <p>
                  <strong>• Пост вышел в ВК, но не пришёл в Telegram:</strong> проверьте, что (1) включена галочка «ВКонтакте → Telegram», (2) в ВК отмечено событие <code>wall_post_new</code> («Добавление записи на стене»), (3) секретный ключ совпадает до символа, и (4) бот <strong>@IIrkiBot</strong> является администратором Telegram-канала.
                </p>
                <p>
                  <strong>• Где найти «Секретный ключ», если его нет в ВК:</strong> ключ генерируется нашим сервером и уже указан в карточке каждого сообщества. Просто скопируйте его к себе в настройки Callback API ВКонтакте.
                </p>
              </div>
            </section>

            {/* Security Note */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-sky-300 flex items-start gap-2.5">
              <Shield className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
              <p className="text-[14px] text-slate-800 break-words">
                <strong>Безопасность:</strong> токены ВКонтакте хранятся только на сервере в базе данных и не передаются в браузер. Ключи Callback API проверяются в защищённом режиме.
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
