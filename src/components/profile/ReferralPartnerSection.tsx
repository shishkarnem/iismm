import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Check,
  Code,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  RotateCcw,
  Send,
  Sparkles,
  Users
} from 'lucide-react';
import { renderV2Mode } from '../markdown/markdownRenderers';
import { BRAND_ASSETS, normalizeProTalkMediaUrl, toBrowserMediaProxyUrl } from '../../constants/proTalkStorage';

export type PromoChannelId = 'tg' | 'vk' | 'wa' | 'setka' | 'ok';

export interface PartnerPerson {
  id: string;
  telegramId?: number;
  firstName: string;
  username?: string;
  photoUrl?: string;
  createdAt?: string;
}

export interface ReferralStatsData {
  referralLink: string;
  referralRewardBalance: number;
  invitedCount: number;
  invitedUsers: Array<PartnerPerson & { createdAt: string }>;
  referredBy?: PartnerPerson | null;
}

interface ReferralPartnerSectionProps {
  userId: string;
  telegramId?: number;
  fallbackRewardBalance?: number;
  referralStats: ReferralStatsData | null;
  localChannels: any[];
  selectedPromoChannelId: string;
  onSelectPromoChannelId: (val: string) => void;
  isPublishingPromo: boolean;
  promoPublishStatus: { type: 'success' | 'error'; message: string } | null;
  onClearPromoPublishStatus: () => void;
  onPublishPromo: (text: string) => void;
}

const PROMO_CHANNELS: Array<{ id: PromoChannelId; label: string }> = [
  { id: 'tg', label: 'Telegram' },
  { id: 'vk', label: 'ВКонтакте' },
  { id: 'wa', label: 'WhatsApp' },
  { id: 'setka', label: 'Сетка' },
  { id: 'ok', label: 'Одноклассники' }
];

function stripLeadingAt(raw?: string): string {
  return String(raw || '').trim().replace(/^@+/, '');
}

function openSocialNetworkProfile(targetId?: string | number) {
  if (!targetId) return;
  window.history.pushState(null, '', `/social/${targetId}`);
  window.dispatchEvent(new Event('popstate'));
}

function buildDefaultTemplates(tgRefLink: string, webRefLink: string): Record<PromoChannelId, string> {
  return {
    tg: `🔥 *Делюсь крутым сервисом для автопостинга и генерации контента с ИИ — ИИSMM!*\n\n🤖 Автоматически создаёт посты, пишет сильные тексты, генерирует обложки и делает мгновенный кросспостинг в Telegram, ВК, Сетку и ещё 10+ соцсетей в один клик.\n\n🎁 _Забирайте 300 ИИрок бонусом на баланс при регистрации:_\n📱 [Открыть в Telegram Mini App](${tgRefLink})\n🌐 [Зарегистрироваться в браузере (веб-версия)](${webRefLink})`,
    vk: `🔥 *Рекомендую ИИSMM — мощную платформу для автопостинга и генерации контента с искусственным интеллектом!*\n\n✨ Генерирует контент-планы, пишет посты, создаёт нейроиллюстрации и публикует во все соцсети на автомате.\n\n🎁 _Получите 300 ИИрок бонусом на баланс при регистрации:_\n📱 [Перейти в Telegram Mini App](${tgRefLink})\n🌐 [Открыть веб-версию ИИSMM](${webRefLink})`,
    wa: `👋 *Привет! Нашёл классный сервис ИИSMM для автоматического ведения соцсетей и создания постов нейросетью.*\n\n🎁 _Переходите и забирайте +300 ИИрок на баланс в подарок:_\n📱 [Запустить в Telegram Mini App](${tgRefLink})\n🌐 [Открыть в браузере](${webRefLink})`,
    setka: `🚀 *Автоматизируйте создание контента и кросспостинг с ИИSMM!*\n\n🤖 Искусственный интеллект готовит регулярные посты, подбирает обложки и публикует в Сетку и Telegram.\n\n🎁 _Регистрируйтесь и получайте +300 ИИрок на баланс:_\n📱 [Подключиться через Telegram Mini App](${tgRefLink})\n🌐 [Регистрация через браузер](${webRefLink})`,
    ok: `✨ *Друзья, делюсь сервисом ИИSMM для удобного ведения групп и каналов с помощью искусственного интеллекта.*\n\n🎁 _Попробуйте бесплатно — при регистрации дарят 300 ИИрок на баланс:_\n📱 [Открыть в Telegram Mini App](${tgRefLink})\n🌐 [Перейти на сайт ИИSMM](${webRefLink})`
  };
}

function markdownV2ToSharePlain(md: string): string {
  return String(md || '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1: $2')
    .replace(/\|\|([\s\S]*?)\|\|/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/(?<![A-Za-zА-Яа-яЁё0-9_@])_([^_\n]+?)_(?![A-Za-zА-Яа-яЁё0-9_])/g, '$1')
    .replace(/~([^~\n]+)~/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^>\s?/gm, '')
    .replace(/\\([_*[\]()~`>#+\-=|{}.!\\])/g, '$1');
}

const PartnerAvatarThumb: React.FC<{
  photoUrl?: string;
  firstName?: string;
  sizeClass?: string;
  onClick?: () => void;
}> = ({ photoUrl, firstName, sizeClass = 'w-10 h-10', onClick }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const directSrc = useMemo(() => {
    const clean = String(photoUrl || '').trim();
    if (!clean) return '';
    return normalizeProTalkMediaUrl(clean) || clean;
  }, [photoUrl]);

  useEffect(() => {
    setImgFailed(false);
  }, [directSrc]);

  const mascotSrc = toBrowserMediaProxyUrl(BRAND_ASSETS.defaultMascotAvatar) || BRAND_ASSETS.defaultMascotAvatar;

  return (
    <button
      type="button"
      onClick={onClick}
      title="Открыть профиль в соцсети ИИSMM"
      className={`${sizeClass} rounded-full overflow-hidden border-2 border-pink-300 bg-gradient-to-tr from-sky-200 via-pink-200 to-orange-200 text-white font-bold text-[14px] flex items-center justify-center shrink-0 shadow-xs cursor-pointer hover:scale-105 transition-transform`}
    >
      {directSrc && !imgFailed ? (
        <img
          src={toBrowserMediaProxyUrl(directSrc) || directSrc}
          alt={firstName || 'Профиль'}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <img
          src={mascotSrc}
          alt={firstName || 'Профиль'}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      )}
    </button>
  );
};

export const ReferralPartnerSection: React.FC<ReferralPartnerSectionProps> = ({
  userId,
  telegramId,
  fallbackRewardBalance = 0,
  referralStats,
  localChannels,
  selectedPromoChannelId,
  onSelectPromoChannelId,
  isPublishingPromo,
  promoPublishStatus,
  onClearPromoPublishStatus,
  onPublishPromo
}) => {
  const currentOrigin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://iismm.ru';
  const refUserId = telegramId || userId || '16926299042';
  const webRefLink = `${currentOrigin}/?ref=${refUserId}`;
  const tgRefLink = referralStats?.referralLink || `https://t.me/IIrkiBot/app?startapp=${refUserId}`;

  const defaultTemplates = useMemo(
    () => buildDefaultTemplates(tgRefLink, webRefLink),
    [tgRefLink, webRefLink]
  );

  const [promoChannel, setPromoChannel] = useState<PromoChannelId>('tg');
  const [editedDrafts, setEditedDrafts] = useState<Partial<Record<PromoChannelId, string>>>({});
  const [viewMode, setViewMode] = useState<'split' | 'edit' | 'preview'>('split');
  const [copiedLinkType, setCopiedLinkType] = useState<'web' | 'tg' | 'post_v2' | 'post_plain' | null>(null);
  const [isLinkFormOpen, setIsLinkFormOpen] = useState(false);
  const [linkLabelInput, setLinkLabelInput] = useState('');
  const [linkUrlInput, setLinkUrlInput] = useState(tgRefLink);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const defaultText = defaultTemplates[promoChannel];
  const currentText = editedDrafts[promoChannel] ?? defaultText;
  const isModified = currentText !== defaultText;

  const setCurrentChannelText = (nextVal: string) => {
    setEditedDrafts((prev) => ({
      ...prev,
      [promoChannel]: nextVal
    }));
  };

  const handleResetToDefault = () => {
    setEditedDrafts((prev) => {
      const next = { ...prev };
      delete next[promoChannel];
      return next;
    });
  };

  const handleCopyText = (text: string, type: 'web' | 'tg' | 'post_v2' | 'post_plain') => {
    navigator.clipboard?.writeText(text);
    setCopiedLinkType(type);
    setTimeout(() => {
      setCopiedLinkType((prev) => (prev === type ? null : prev));
    }, 2200);
  };

  const wrapSelectionV2 = (prefix: string, suffix: string, placeholder: string) => {
    const el = textareaRef.current;
    if (!el) {
      setCurrentChannelText(`${currentText}\n${prefix}${placeholder}${suffix}`);
      return;
    }
    const start = el.selectionStart ?? currentText.length;
    const end = el.selectionEnd ?? currentText.length;
    const selected = currentText.slice(start, end) || placeholder;
    const nextVal = `${currentText.slice(0, start)}${prefix}${selected}${suffix}${currentText.slice(end)}`;
    setCurrentChannelText(nextVal);

    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      textareaRef.current.focus();
      const cursorStart = start + prefix.length;
      const cursorEnd = cursorStart + selected.length;
      textareaRef.current.setSelectionRange(cursorStart, cursorEnd);
    });
  };

  const insertAtCursor = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      setCurrentChannelText(`${currentText}\n${snippet}`);
      return;
    }
    const start = el.selectionStart ?? currentText.length;
    const end = el.selectionEnd ?? currentText.length;
    const nextVal = `${currentText.slice(0, start)}${snippet}${currentText.slice(end)}`;
    setCurrentChannelText(nextVal);

    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      textareaRef.current.focus();
      const pos = start + snippet.length;
      textareaRef.current.setSelectionRange(pos, pos);
    });
  };

  const openInlineLinkBuilder = () => {
    const el = textareaRef.current;
    const selected = el
      ? currentText.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0).trim()
      : '';
    setLinkLabelInput(selected || 'Перейти в ИИSMM');
    setLinkUrlInput(tgRefLink);
    setIsLinkFormOpen((prev) => !prev);
  };

  const handleInsertMaskedLink = (e: React.FormEvent) => {
    e.preventDefault();
    const label = linkLabelInput.trim() || 'Перейти по ссылке';
    let url = linkUrlInput.trim() || tgRefLink;
    if (!/^https?:\/\//i.test(url) && !/^tg:\/\//i.test(url)) {
      url = `https://${url}`;
    }
    const mdLink = `[${label}](${url})`;
    const el = textareaRef.current;
    if (el && el.selectionEnd > el.selectionStart) {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const nextVal = `${currentText.slice(0, start)}${mdLink}${currentText.slice(end)}`;
      setCurrentChannelText(nextVal);
    } else {
      insertAtCursor(mdLink);
    }
    setIsLinkFormOpen(false);
  };

  const sharePlain = markdownV2ToSharePlain(currentText);
  const shareUrlByChannel: Partial<Record<PromoChannelId, string>> = {
    tg: `https://t.me/share/url?url=${encodeURIComponent(tgRefLink)}&text=${encodeURIComponent(sharePlain)}`,
    vk: `https://vk.com/share.php?url=${encodeURIComponent(webRefLink)}&title=${encodeURIComponent('ИИSMM — Умный автопостинг с ИИ')}&comment=${encodeURIComponent(sharePlain)}`,
    wa: `https://api.whatsapp.com/send?text=${encodeURIComponent(sharePlain)}`,
    ok: `https://connect.ok.ru/offer?url=${encodeURIComponent(webRefLink)}&title=${encodeURIComponent('ИИSMM — Автопостинг с ИИ')}`
  };
  const activeShareUrl = shareUrlByChannel[promoChannel];
  const activeChannelLabel = PROMO_CHANNELS.find((c) => c.id === promoChannel)?.label || 'Telegram';

  const inviter = referralStats?.referredBy;
  const inviterTargetId = inviter?.telegramId || inviter?.id || '16926299042';
  const inviterHandle = stripLeadingAt(inviter?.username);

  return (
    <div className="bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-md rounded-3xl p-4 sm:p-6 border border-pink-300 shadow-md text-left space-y-6">
      {/* Header */}
      <div className="border-b border-pink-200/80 pb-3 flex flex-col sm:flex-row justify-between sm:items-center gap-3">
        <div className="min-w-0">
          <h3 className="font-bold text-[16px] text-slate-900 flex items-center gap-2">
            <Award className="w-5 h-5 text-pink-500 shrink-0" />
            <span className="bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 via-pink-600 to-sky-600 bg-clip-text text-transparent font-extrabold">
              Реферальная программа: получайте +300 ИИрок за каждого друга
            </span>
          </h3>
          <p className="text-[14px] text-slate-700 font-medium mt-1">
            Увеличивайте лимит ИИрок! Приглашайте друзей в сервис и получайте по +300 ИИрок за каждую новую регистрацию.
          </p>
        </div>
        <div className="px-4 py-2.5 bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white rounded-2xl shadow-sm text-center shrink-0">
          <span className="text-[14px] font-bold block opacity-95">Реферальный баланс</span>
          <span className="text-[16px] font-black font-mono">
            +{(referralStats?.referralRewardBalance ?? fallbackRewardBalance).toLocaleString('ru-RU')} ИИрок 🪙
          </span>
        </div>
      </div>

      {/* Links + Invited Users Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-[14px] font-semibold">
        {/* Unique Link Generator */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-sky-100/70 via-pink-100/70 via-orange-100/70 via-pink-100/70 to-sky-100/70 border border-pink-200 rounded-2xl space-y-4 shadow-2xs min-w-0">
          {/* Link 1: Web Browser / Email */}
          <div className="space-y-1.5">
            <span className="text-[14px] text-slate-800 font-bold flex items-center gap-1.5">
              <span>🌐</span>
              <span>Ссылка для браузера (E-mail регистрация)</span>
            </span>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                readOnly
                value={webRefLink}
                className="flex-1 min-w-0 bg-white/90 border border-pink-200 px-3 py-2 rounded-xl text-[14px] font-mono font-bold text-slate-800 select-all focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleCopyText(webRefLink, 'web')}
                className="px-4 py-2 bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all shrink-0 text-[14px] shadow-xs"
              >
                {copiedLinkType === 'web' ? <Check className="w-4 h-4 shrink-0" /> : <Copy className="w-4 h-4 shrink-0" />}
                <span>{copiedLinkType === 'web' ? 'Скопировано' : 'Копировать'}</span>
              </button>
            </div>
          </div>

          {/* Link 2: Telegram Mini App */}
          <div className="space-y-1.5 pt-2 border-t border-pink-200/70">
            <span className="text-[14px] text-slate-800 font-bold flex items-center gap-1.5">
              <span>📱</span>
              <span>Ссылка для Telegram Mini App</span>
            </span>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                readOnly
                value={tgRefLink}
                className="flex-1 min-w-0 bg-white/90 border border-pink-200 px-3 py-2 rounded-xl text-[14px] font-mono font-bold text-slate-800 select-all focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleCopyText(tgRefLink, 'tg')}
                className="px-4 py-2 bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all shrink-0 text-[14px] shadow-xs"
              >
                {copiedLinkType === 'tg' ? <Check className="w-4 h-4 shrink-0" /> : <Copy className="w-4 h-4 shrink-0" />}
                <span>{copiedLinkType === 'tg' ? 'Скопировано' : 'Копировать'}</span>
              </button>
            </div>
          </div>

          {/* Rules & Inviter card */}
          <div className="p-3.5 bg-white/75 border border-pink-200 text-[14px] text-slate-800 leading-relaxed rounded-xl space-y-2.5">
            <p className="font-medium">
              🎁 <strong>Условия начисления:</strong> Отправьте любую из ссылок другу или опубликуйте в канале. При регистрации реферала по правилам через E-mail или Telegram вам автоматически начислится <strong>+300 ИИрок 🪙</strong> на баланс!
            </p>

            {inviter && (
              <div className="pt-2.5 border-t border-pink-200 flex items-center gap-3 flex-wrap">
                <PartnerAvatarThumb
                  photoUrl={inviter.photoUrl}
                  firstName={inviter.firstName}
                  sizeClass="w-9 h-9"
                  onClick={() => openSocialNetworkProfile(inviterTargetId)}
                />
                <div className="text-[14px] text-slate-700 font-medium flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
                  <span>🤝 Вы были приглашены пользователем:</span>
                  <button
                    type="button"
                    onClick={() => openSocialNetworkProfile(inviterTargetId)}
                    title="Открыть профиль в нашей соцсети"
                    className="font-bold underline decoration-pink-400 text-pink-700 hover:text-sky-700 cursor-pointer text-left"
                  >
                    {inviter.firstName}
                  </button>
                  {inviterHandle ? (
                    <a
                      href={`https://t.me/${encodeURIComponent(inviterHandle)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Открыть @${inviterHandle} в Telegram`}
                      className="font-mono font-bold text-sky-700 hover:text-pink-700 underline decoration-sky-400 inline-flex items-center gap-0.5"
                    >
                      <span>@{inviterHandle}</span>
                    </a>
                  ) : inviter.telegramId ? (
                    <span className="font-mono text-slate-600">(ID: {inviter.telegramId})</span>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Invited Users List */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-sky-100/70 via-pink-100/70 via-orange-100/70 via-pink-100/70 to-sky-100/70 border border-pink-200 rounded-2xl space-y-3 shadow-2xs min-w-0">
          <div className="flex justify-between items-center border-b border-pink-200/70 pb-2">
            <span className="text-[15px] font-bold text-slate-900 block">
              Приглашённые пользователи ({referralStats?.invitedCount || 0})
            </span>
          </div>

          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-0.5">
            {referralStats?.invitedUsers && referralStats.invitedUsers.length > 0 ? (
              referralStats.invitedUsers.map((r, idx) => {
                const targetId = r.telegramId || r.id;
                const handle = stripLeadingAt(r.username);
                return (
                  <div
                    key={r.id || idx}
                    className="p-3 bg-white/85 hover:bg-white transition-colors rounded-xl border border-pink-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <PartnerAvatarThumb
                        photoUrl={r.photoUrl}
                        firstName={r.firstName}
                        sizeClass="w-10 h-10"
                        onClick={() => openSocialNetworkProfile(targetId)}
                      />
                      <div className="space-y-0.5 text-left min-w-0">
                        <button
                          type="button"
                          onClick={() => openSocialNetworkProfile(targetId)}
                          title="Открыть профиль в нашей соцсети"
                          className="text-slate-900 hover:text-pink-700 font-bold text-[14px] block truncate cursor-pointer underline decoration-pink-300 text-left max-w-full"
                        >
                          {r.firstName}
                        </button>
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[14px] text-slate-600 font-mono">
                          {handle ? (
                            <a
                              href={`https://t.me/${encodeURIComponent(handle)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Открыть @${handle} в Telegram`}
                              className="text-sky-700 hover:text-pink-700 underline decoration-sky-400 font-bold"
                            >
                              @{handle}
                            </a>
                          ) : (
                            <span>ID: {r.telegramId || r.id}</span>
                          )}
                          <span>•</span>
                          <span>{new Date(r.createdAt).toLocaleDateString('ru-RU')}</span>
                        </div>
                      </div>
                    </div>

                    <span className="text-pink-700 font-extrabold text-[14px] inline-flex items-center gap-1 bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 px-3 py-1 rounded-xl border border-pink-200 shrink-0 self-start sm:self-center">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>+300 ИИрок</span>
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="p-6 bg-white/75 rounded-2xl border border-dashed border-pink-200 text-center space-y-2">
                <Users className="w-8 h-8 text-pink-400 mx-auto" />
                <p className="text-[14px] text-slate-700 font-semibold">У вас пока нет приглашённых пользователей.</p>
                <p className="text-[14px] text-slate-600 font-medium">
                  Скопируйте реферальную ссылку и отправьте друзьям, чтобы получить по +300 ИИрок!
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Ready-made Social Post with MarkdownV2 Editor, Masked Links & Live Preview */}
      <div className="p-4 sm:p-5 bg-gradient-to-r from-sky-100/70 via-pink-100/70 via-orange-100/70 via-pink-100/70 to-sky-100/70 border border-pink-200 rounded-2xl space-y-4 shadow-2xs text-left">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-pink-200/70 pb-3">
          <div className="min-w-0">
            <h4 className="font-bold text-[15px] text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-pink-500 shrink-0" />
              <span className="bg-gradient-to-r from-sky-600 via-pink-600 to-orange-500 bg-clip-text text-transparent font-extrabold">
                Готовый пост для социальных сетей (Markdown v2)
              </span>
            </h4>
            <p className="text-[14px] text-slate-700 font-medium mt-0.5">
              Реферальные ссылки уже спрятаны под текстом. Отредактируйте пост в формате Markdown v2, проверьте предпросмотр и отправьте в канал.
            </p>
          </div>

          {/* Mobile select dropdown (zero horizontal scroll) */}
          <div className="block sm:hidden w-full">
            <select
              value={promoChannel}
              onChange={(e) => setPromoChannel(e.target.value as PromoChannelId)}
              className="w-full rounded-xl border border-pink-300 bg-white/90 px-3 py-2 text-[14px] font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-400 cursor-pointer"
            >
              {PROMO_CHANNELS.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  Соцсеть: {ch.label}
                </option>
              ))}
            </select>
          </div>

          {/* Wrapped buttons on tablet/desktop (zero horizontal scroll) */}
          <div className="hidden sm:flex flex-wrap gap-1.5">
            {PROMO_CHANNELS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => setPromoChannel(ch.id)}
                className={`px-3 py-1.5 rounded-xl text-[14px] font-bold transition-all cursor-pointer ${
                  promoChannel === ch.id
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                    : 'bg-white/85 border border-pink-200 text-slate-800 hover:bg-white'
                }`}
              >
                {ch.label}
              </button>
            ))}
          </div>
        </div>

        {/* View Switcher + Rollback to Default Template */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'split' as const, label: 'Редактор + Предпросмотр', icon: Edit3 },
              { id: 'edit' as const, label: 'Редактор v2', icon: Code },
              { id: 'preview' as const, label: 'Предпросмотр', icon: Eye }
            ].map((mode) => {
              const Icon = mode.icon;
              const active = viewMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setViewMode(mode.id)}
                  className={`px-3 py-1.5 rounded-xl text-[14px] font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                    active
                      ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs'
                      : 'bg-white/85 border border-pink-200 text-slate-800 hover:bg-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{mode.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleResetToDefault}
            disabled={!isModified}
            title="Вернуть исходный стандартный шаблон со спрятанными реферальными ссылками"
            className={`px-3.5 py-1.5 rounded-xl text-[14px] font-bold flex items-center gap-1.5 transition-all ${
              isModified
                ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-xs cursor-pointer hover:opacity-95'
                : 'bg-white/70 border border-pink-200 text-slate-500 cursor-default'
            }`}
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>{isModified ? 'Откатить к стандартному шаблону' : 'Стандартный шаблон'}</span>
          </button>
        </div>

        {/* Editor and Preview Area */}
        <div className={`grid gap-4 ${viewMode === 'split' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}>
          {viewMode !== 'preview' && (
            <div className="p-3.5 bg-white/85 rounded-2xl border border-pink-200 space-y-2.5 min-w-0">
              {/* Markdown v2 Formatting Toolbar */}
              <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-pink-100">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => wrapSelectionV2('*', '*', 'жирный текст')}
                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-pink-200 text-[14px] font-extrabold text-slate-800 cursor-pointer hover:brightness-98"
                  title="Жирный (*текст*)"
                >
                  *Ж*
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => wrapSelectionV2('_', '_', 'курсив')}
                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-pink-200 text-[14px] italic font-bold text-slate-800 cursor-pointer"
                  title="Курсив (_текст_)"
                >
                  _К_
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => wrapSelectionV2('__', '__', 'подчёркнутый')}
                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-pink-200 text-[14px] underline font-bold text-slate-800 cursor-pointer"
                  title="Подчёркнутый (__текст__)"
                >
                  __П__
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => wrapSelectionV2('~', '~', 'зачёркнутый')}
                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-pink-200 text-[14px] line-through font-bold text-slate-800 cursor-pointer"
                  title="Зачёркнутый (~текст~)"
                >
                  ~З~
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => wrapSelectionV2('||', '||', 'скрытый текст')}
                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-pink-200 text-[14px] font-bold text-slate-800 cursor-pointer flex items-center gap-1"
                  title="Спойлер (||текст||)"
                >
                  <EyeOff className="w-3.5 h-3.5 text-pink-600" />
                  <span>Спойлер</span>
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => wrapSelectionV2('`', '`', 'код')}
                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-pink-200 text-[14px] font-mono font-bold text-slate-800 cursor-pointer"
                  title="Моноширинный код (`код`)"
                >
                  `Код`
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertAtCursor('\n> Цитата')}
                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-pink-200 text-[14px] font-bold text-slate-800 cursor-pointer"
                  title="Цитата (> текст)"
                >
                  &gt; Цитата
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={openInlineLinkBuilder}
                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold cursor-pointer flex items-center gap-1 shadow-2xs"
                  title="Спрятать ссылку под текстом [текст](url)"
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Ссылка под текстом</span>
                </button>
              </div>

              {/* Inline Link Inserter Box */}
              {isLinkFormOpen && (
                <form
                  onSubmit={handleInsertMaskedLink}
                  className="p-3 rounded-xl bg-gradient-to-r from-sky-100/80 via-pink-100/80 to-orange-100/80 border border-pink-200 space-y-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={linkLabelInput}
                      onChange={(e) => setLinkLabelInput(e.target.value)}
                      placeholder="Текст ссылки"
                      className="w-full rounded-lg border border-pink-300 bg-white px-2.5 py-1.5 text-[14px] text-slate-900"
                    />
                    <input
                      type="text"
                      value={linkUrlInput}
                      onChange={(e) => setLinkUrlInput(e.target.value)}
                      placeholder="https://..."
                      className="w-full rounded-lg border border-pink-300 bg-white px-2.5 py-1.5 text-[14px] font-mono text-slate-900"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      className="px-3 py-1 rounded-lg bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold cursor-pointer"
                    >
                      Вставить
                    </button>
                    <button
                      type="button"
                      onClick={() => setLinkUrlInput(tgRefLink)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-pink-200 text-slate-800 text-[14px] font-semibold cursor-pointer"
                    >
                      Подставить Mini App
                    </button>
                    <button
                      type="button"
                      onClick={() => setLinkUrlInput(webRefLink)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-pink-200 text-slate-800 text-[14px] font-semibold cursor-pointer"
                    >
                      Подставить Web
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsLinkFormOpen(false)}
                      className="px-2.5 py-1 rounded-lg bg-white/80 text-slate-600 text-[14px] font-semibold cursor-pointer ml-auto"
                    >
                      Отмена
                    </button>
                  </div>
                </form>
              )}

              {/* Quick Referral Anchor Chips */}
              <div className="flex flex-wrap items-center gap-1.5 text-[14px]">
                <span className="text-slate-600 font-semibold">Быстрая вставка ссылки под текстом:</span>
                <button
                  type="button"
                  onClick={() => insertAtCursor(`[Открыть в Telegram Mini App](${tgRefLink})`)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-pink-200 text-pink-700 font-bold text-[14px] cursor-pointer hover:bg-pink-50"
                >
                  + Mini App ссылка
                </button>
                <button
                  type="button"
                  onClick={() => insertAtCursor(`[Зарегистрироваться в браузере](${webRefLink})`)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-pink-200 text-sky-700 font-bold text-[14px] cursor-pointer hover:bg-sky-50"
                >
                  + Веб-ссылка
                </button>
              </div>

              <textarea
                ref={textareaRef}
                value={currentText}
                onChange={(e) => setCurrentChannelText(e.target.value)}
                rows={10}
                className="w-full rounded-xl border border-pink-300 bg-white/95 p-3 text-[14px] text-slate-900 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-pink-400 resize-y"
                placeholder="Текст поста в формате Telegram Markdown v2..."
              />
              <div className="flex items-center justify-between text-[14px] text-slate-600 font-medium flex-wrap gap-2">
                <span>Формат: Telegram Markdown v2 (*жирный*, _курсив_, [текст](ссылка))</span>
                <span className="font-mono">{currentText.length} симв.</span>
              </div>
            </div>
          )}

          {viewMode !== 'edit' && (
            <div className="p-4 bg-white/90 rounded-2xl border border-pink-200 space-y-2.5 min-w-0 flex flex-col justify-between">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-pink-100">
                  <span className="text-[14px] font-bold text-slate-800 flex items-center gap-1.5">
                    <Eye className="w-4 h-4 text-pink-500 shrink-0" />
                    <span>Предпросмотр поста ({activeChannelLabel})</span>
                  </span>
                  <span className="text-[14px] text-pink-700 font-semibold">Ссылки скрыты под текстом</span>
                </div>
                <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-100/55 via-pink-100/55 via-orange-100/55 via-pink-100/55 to-sky-100/55 border border-pink-200/80 text-[14px] text-slate-900 leading-relaxed break-words">
                  {renderV2Mode(currentText, false)}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Actions Row */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => handleCopyText(currentText, 'post_v2')}
            className="px-4 py-2 bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs transition-all"
          >
            {copiedLinkType === 'post_v2' ? <Check className="w-4 h-4 shrink-0" /> : <Copy className="w-4 h-4 shrink-0" />}
            <span>{copiedLinkType === 'post_v2' ? 'Скопировано (v2)!' : 'Скопировать пост (v2)'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleCopyText(sharePlain, 'post_plain')}
            className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-800 text-[14px] font-bold rounded-xl border border-pink-200 flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs"
          >
            {copiedLinkType === 'post_plain' ? <Check className="w-4 h-4 text-pink-600 shrink-0" /> : <Copy className="w-4 h-4 text-pink-500 shrink-0" />}
            <span>{copiedLinkType === 'post_plain' ? 'Скопировано без разметки!' : 'Копировать без разметки'}</span>
          </button>

          {activeShareUrl && (
            <a
              href={activeShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-800 text-[14px] font-bold rounded-xl border border-pink-200 flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs"
            >
              <ExternalLink className="w-4 h-4 text-pink-500 shrink-0" />
              <span>Поделиться в {activeChannelLabel}</span>
            </a>
          )}
        </div>

        {/* Send to Connected User Channel */}
        <div className="pt-3 border-t border-pink-200/80 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="text-[14px] text-slate-800 font-bold flex items-center gap-1.5">
              <Send className="w-4 h-4 text-orange-500 shrink-0" />
              <span>Отправка отредактированного v2-поста в свой Telegram-канал:</span>
            </span>
          </div>

          {localChannels && localChannels.length > 0 ? (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <select
                value={selectedPromoChannelId || localChannels[0]?.id || localChannels[0]?.channelId || ''}
                onChange={(e) => onSelectPromoChannelId(e.target.value)}
                className="flex-1 bg-white border border-pink-200 text-slate-800 text-[14px] font-bold p-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-400"
              >
                {localChannels.map((ch) => (
                  <option key={ch.id || ch.channelId} value={ch.id || ch.channelId}>
                    {ch.title || ch.name || ch.handle || 'Канал'} ({ch.handle || ch.channelId || 'Telegram'})
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={isPublishingPromo}
                onClick={() => onPublishPromo(currentText)}
                className="px-4 py-2.5 bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 hover:opacity-95 text-white text-[14px] font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-all shrink-0 disabled:opacity-50"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>{isPublishingPromo ? 'Отправляем...' : 'Опубликовать в канал 🚀'}</span>
              </button>
            </div>
          ) : (
            <div className="p-3.5 bg-white/80 border border-dashed border-pink-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[14px]">
              <div className="space-y-0.5">
                <strong className="text-slate-800 block">У вас ещё нет привязанных каналов в базе данных</strong>
                <p className="text-slate-600 font-medium">Привяжите свой Telegram-канал, чтобы отправлять готовые посты в 1 клик</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  window.history.pushState(null, '', '/channels');
                  window.dispatchEvent(new Event('popstate'));
                }}
                className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-800 font-bold rounded-xl border border-pink-300 shadow-2xs cursor-pointer shrink-0 text-[14px] flex items-center justify-center gap-1"
              >
                <span>Привязать канал 📢</span>
              </button>
            </div>
          )}

          {promoPublishStatus && (
            <div
              className={`p-3 rounded-xl border text-[14px] font-bold flex items-center justify-between gap-2 ${
                promoPublishStatus.type === 'success'
                  ? 'bg-sky-50 text-sky-900 border-sky-200'
                  : 'bg-rose-50 text-rose-900 border-rose-200'
              }`}
            >
              <span>{promoPublishStatus.message}</span>
              <button
                type="button"
                onClick={onClearPromoPublishStatus}
                className="text-slate-500 hover:text-slate-800 font-bold px-2 cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
