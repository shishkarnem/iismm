import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Code,
  Eye,
  Gauge,
  Image as ImageIcon,
  Loader2,
  Mail,
  Monitor,
  Send,
  Smartphone,
  Sparkles
} from 'lucide-react';
import { UserAccount } from '../../../../types';
import { GradientSelect } from '../../../ui-kit/GradientDropdown';
import { ImageBuilderModal } from '../../../image-builder/ImageBuilderModal';
import { GallerySelectModal } from '../../../GallerySelectModal';
import { MailingRecipientItem, MailingRecipientsSelector } from '../MailingRecipientsSelector';
import {
  BRAND_EMAIL_HEART_URL,
  BRAND_EMAIL_LOGO_URL,
  EMAIL_PRESETS,
  buildFullEmailHtml,
  sanitizeEmailBodyHtml
} from './emailTemplates';
import { toBrowserMediaProxyUrl } from '../../../../constants/proTalkStorage';

const IsolatedEmailPreview: React.FC<{ html: string; previewWidth: 'desktop' | 'mobile' }> = ({
  html,
  previewWidth
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });

    const preSanitized = sanitizeEmailBodyHtml(html);
    const parser = new DOMParser();
    const doc = parser.parseFromString(preSanitized, 'text/html');

    doc.querySelectorAll('script, iframe, object, embed, base, link[rel="import"]').forEach((el) => el.remove());
    doc.querySelectorAll('*').forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (name.startsWith('on')) {
          el.removeAttribute(attr.name);
        } else if ((name === 'href' || name === 'src' || name === 'action') && (val.startsWith('javascript:') || val.startsWith('vbscript:') || val.startsWith('data:text/html'))) {
          el.setAttribute(attr.name, '#');
        }
      }
    });

    const styleTags = Array.from(doc.querySelectorAll('style'))
      .map((s) => `<style>${s.textContent || ''}</style>`)
      .join('');
    const bodyStyle = doc.body?.getAttribute('style') || 'margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;';
    const bodyInner = doc.body?.innerHTML || '';

    shadow.innerHTML = `${styleTags}<div style="box-sizing:border-box;min-height:100%;${bodyStyle}">${bodyInner}</div>`;
  }, [html]);

  return (
    <div
      ref={hostRef}
      aria-label="Предпросмотр HTML-письма"
      className={`h-[420px] overflow-y-auto overflow-x-hidden rounded-xl border border-pink-200 bg-white transition-all ${
        previewWidth === 'mobile' ? 'w-[340px]' : 'w-full'
      }`}
    />
  );
};

export interface EmailMailingInitialDraft {
  subject?: string;
  content?: string;
}

interface EmailHtmlMailingConstructorProps {
  currentUser: UserAccount;
  recipients: MailingRecipientItem[];
  isLoadingRecipients: boolean;
  onRefreshRecipients: () => void;
  defaultBatchSize: number;
  defaultDelayMs: number;
  defaultTestEmail?: string;
  initialDraft?: EmailMailingInitialDraft | null;
  onLaunchCampaign: (payload: {
    channel: 'email_html';
    title: string;
    subject: string;
    content: string;
    recipientUserIds: string[];
    batchSize: number;
    delayMs: number;
  }) => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const EmailHtmlMailingConstructor: React.FC<EmailHtmlMailingConstructorProps> = ({
  currentUser,
  recipients,
  isLoadingRecipients,
  onRefreshRecipients,
  defaultBatchSize,
  defaultDelayMs,
  defaultTestEmail,
  initialDraft,
  onLaunchCampaign,
  onNotify
}) => {
  const [mobilePane, setMobilePane] = useState<'editor' | 'preview'>('editor');
  const [selectedPresetId, setSelectedPresetId] = useState(EMAIL_PRESETS[0].id);
  const [subject, setSubject] = useState(initialDraft?.subject || EMAIL_PRESETS[0].subject);
  const [preheader, setPreheader] = useState(EMAIL_PRESETS[0].preheader);
  const [bannerTitle, setBannerTitle] = useState(EMAIL_PRESETS[0].bannerTitle);
  const [heroImageUrl, setHeroImageUrl] = useState('');
  const [bodyHtml, setBodyHtml] = useState(initialDraft?.content || EMAIL_PRESETS[0].bodyHtml);
  const [ctaText, setCtaText] = useState(EMAIL_PRESETS[0].ctaText);
  const [ctaUrl, setCtaUrl] = useState(EMAIL_PRESETS[0].ctaUrl);
  const [rawHtmlMode, setRawHtmlMode] = useState(Boolean(initialDraft?.content && initialDraft.content.includes('<!DOCTYPE html')));
  const [showBrandLogos, setShowBrandLogos] = useState(true);

  const [previewWidth, setPreviewWidth] = useState<'desktop' | 'mobile'>('desktop');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiTone, setAiTone] = useState('дружелюбный экспертный');
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);

  const [selectedRecipientIds, setSelectedRecipientIds] = useState<string[]>(() =>
    recipients.map((r) => r.userId)
  );
  const [batchSize, setBatchSize] = useState(String(defaultBatchSize || 3));
  const [delayMs, setDelayMs] = useState(String(defaultDelayMs || 2000));
  const [testEmail, setTestEmail] = useState(defaultTestEmail || currentUser?.email || '');
  const [isTestingEmail, setIsTestingEmail] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);

  const [showGalleryModal, setShowGalleryModal] = useState(false);
  const [showImageBuilder, setShowImageBuilder] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const hasAutoSelectedRef = useRef(false);
  useEffect(() => {
    if (!hasAutoSelectedRef.current && recipients.length > 0 && selectedRecipientIds.length === 0) {
      hasAutoSelectedRef.current = true;
      setSelectedRecipientIds(recipients.map((r) => r.userId));
    }
  }, [recipients, selectedRecipientIds.length]);

  useEffect(() => {
    if (!initialDraft) return;
    if (initialDraft.subject) {
      setSubject(initialDraft.subject);
      setBannerTitle(initialDraft.subject);
    }
    if (initialDraft.content) {
      setBodyHtml(initialDraft.content);
      setRawHtmlMode(/<html|<!doctype html/i.test(initialDraft.content));
    }
  }, [initialDraft]);

  const applyPreset = (presetId: string) => {
    const found = EMAIL_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setSelectedPresetId(found.id);
    setSubject(found.subject);
    setPreheader(found.preheader);
    setBannerTitle(found.bannerTitle);
    setBodyHtml(found.bodyHtml);
    setCtaText(found.ctaText);
    setCtaUrl(found.ctaUrl);
    setRawHtmlMode(false);
  };

  const insertBodySnippet = (snippet: string) => {
    const el = bodyRef.current;
    if (!el) {
      setBodyHtml((prev) => prev + snippet);
      return;
    }
    const start = el.selectionStart ?? bodyHtml.length;
    const end = el.selectionEnd ?? bodyHtml.length;
    const next = bodyHtml.slice(0, start) + snippet + bodyHtml.slice(end);
    setBodyHtml(next);
  };

  const fullEmailHtml = useMemo(
    () =>
      buildFullEmailHtml({
        subject,
        preheader,
        bannerTitle,
        heroImageUrl,
        bodyHtml,
        ctaText,
        ctaUrl,
        rawHtmlMode,
        showBrandLogos
      }),
    [subject, preheader, bannerTitle, heroImageUrl, bodyHtml, ctaText, ctaUrl, rawHtmlMode, showBrandLogos]
  );

  const previewHtmlForUser = useMemo(
    () => fullEmailHtml.replace(/\{\{\s*name\s*\}\}/gi, currentUser?.firstName || 'Пользователь'),
    [fullEmailHtml, currentUser?.firstName]
  );

  const handleGenerateEmailAi = async () => {
    if (!aiPrompt.trim()) {
      onNotify('error', 'Опишите тему или повод письма для ИИ-генерации');
      return;
    }
    setIsGeneratingAi(true);
    try {
      const res = await fetch('/api/admin/mailing/generate-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': String(currentUser?.id || '')
        },
        body: JSON.stringify({ prompt: aiPrompt.trim(), tone: aiTone })
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.generated) {
        throw new Error(data.error || 'Не удалось сгенерировать письмо');
      }
      const gen = data.generated;
      if (gen.subject) setSubject(String(gen.subject));
      if (gen.preheader) setPreheader(String(gen.preheader));
      if (gen.bannerTitle) setBannerTitle(String(gen.bannerTitle));
      if (gen.bodyHtml) {
        setRawHtmlMode(false);
        setBodyHtml(String(gen.bodyHtml));
      }
      if (gen.ctaText) setCtaText(String(gen.ctaText));
      onNotify('success', 'HTML-письмо успешно сгенерировано ИИ');
    } catch (err: any) {
      onNotify('error', err?.message || 'Ошибка при ИИ-генерации письма');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleSendTestEmail = async () => {
    if (!testEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail.trim())) {
      onNotify('error', 'Укажите корректный Email для тестового письма');
      return;
    }
    setIsTestingEmail(true);
    try {
      const res = await fetch('/api/admin/mailing/smtp/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': String(currentUser?.id || '')
        },
        body: JSON.stringify({
          to: testEmail.trim(),
          subject: subject.trim() || 'Тест Email-рассылки ИИSMM',
          html: previewHtmlForUser
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Ошибка отправки теста');
      onNotify('success', data.message || `Тестовое письмо отправлено на ${testEmail.trim()}`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Не удалось отправить тестовое письмо');
    } finally {
      setIsTestingEmail(false);
    }
  };

  const handleLaunchEmailMailing = async () => {
    if (!subject.trim()) {
      onNotify('error', 'Укажите тему письма перед запуском Email-рассылки');
      return;
    }
    if (!bodyHtml.trim()) {
      onNotify('error', 'Текст письма не может быть пустым');
      return;
    }
    if (selectedRecipientIds.length === 0) {
      onNotify('error', 'Выберите хотя бы одного получателя с заполненной почтой');
      return;
    }
    setIsLaunching(true);
    try {
      await onLaunchCampaign({
        channel: 'email_html',
        title: subject.trim(),
        subject: subject.trim(),
        content: fullEmailHtml,
        recipientUserIds: selectedRecipientIds,
        batchSize: Math.max(1, Math.min(100, Number(batchSize) || 3)),
        delayMs: Math.max(200, Math.min(90000, Number(delayMs) || 2000))
      });
    } finally {
      setIsLaunching(false);
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      <div className="lg:hidden">
        <GradientSelect
          label="Режим просмотра"
          value={mobilePane}
          onChange={(val) => setMobilePane(val === 'preview' ? 'preview' : 'editor')}
          options={[
            { value: 'editor', label: 'Конструктор HTML-письма' },
            { value: 'preview', label: 'Предпросмотр и запуск' }
          ]}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start min-w-0">
        {/* Left: HTML Constructor */}
        <div className={`lg:col-span-7 space-y-4 min-w-0 ${mobilePane === 'preview' ? 'hidden lg:block' : 'block'}`}>
          {/* AI Email Generator */}
          <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
            <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles size={18} className="text-pink-600" />
                <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 to-orange-500 bg-clip-text text-transparent">
                  ИИ-генератор HTML-письма
                </h3>
              </div>

              <textarea
                rows={2}
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Например: Пригласить пользователей на новый модуль ИИ-планировщика и подарить бонусные ИИрки..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 focus:outline-none resize-y"
              />

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="sm:w-56">
                  <GradientSelect
                    compact
                    value={aiTone}
                    onChange={setAiTone}
                    options={[
                      { value: 'дружелюбный экспертный', label: 'Тон: Дружелюбный' },
                      { value: 'деловой лаконичный', label: 'Тон: Деловой' },
                      { value: 'вовлекающий промо', label: 'Тон: Промо и анонс' }
                    ]}
                  />
                </div>
                <button
                  type="button"
                  disabled={isGeneratingAi}
                  onClick={handleGenerateEmailAi}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isGeneratingAi ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                  <span>Сгенерировать письмо ИИ</span>
                </button>
              </div>
            </div>
          </div>

          {/* Preset & Email Fields */}
          <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
            <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 space-y-3.5">
              <GradientSelect
                label="Готовый шаблон письма"
                value={selectedPresetId}
                onChange={applyPreset}
                options={EMAIL_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
              />

              {!rawHtmlMode && (
                <div className="p-3 rounded-2xl bg-gradient-to-r from-sky-50/90 via-pink-50/90 via-orange-50/90 via-pink-50/90 to-sky-50/90 border border-pink-300/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={toBrowserMediaProxyUrl(BRAND_EMAIL_LOGO_URL) || BRAND_EMAIL_LOGO_URL}
                      alt="Логотип ИИSMM"
                      className="h-7 w-auto rounded-lg bg-white/90 px-1.5 py-0.5 border border-pink-200 shrink-0"
                    />
                    <img
                      src={toBrowserMediaProxyUrl(BRAND_EMAIL_HEART_URL) || BRAND_EMAIL_HEART_URL}
                      alt="Сердце ИИSMM"
                      className="h-7 w-7 rounded-lg bg-white/90 p-0.5 border border-pink-200 shrink-0"
                    />
                    <span className="text-[14px] font-bold text-slate-800 leading-snug break-words">
                      Фирменные логотипы и градиенты в шапке и футере
                    </span>
                  </div>
                  <label className="flex items-center gap-2 text-[14px] font-bold text-slate-800 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={showBrandLogos}
                      onChange={(e) => setShowBrandLogos(e.target.checked)}
                      className="w-4 h-4 accent-pink-600 cursor-pointer"
                    />
                    <span>Включены</span>
                  </label>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[14px] font-bold text-slate-800 mb-1">
                    Тема письма (Subject)
                  </label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Тема письма"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-bold text-slate-800 mb-1">
                    Прехедер (подсказка в почтовике)
                  </label>
                  <input
                    type="text"
                    value={preheader}
                    onChange={(e) => setPreheader(e.target.value)}
                    placeholder="Короткий анонс письма"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              {!rawHtmlMode && (
                <>
                  <div>
                    <label className="block text-[14px] font-bold text-slate-800 mb-1">
                      Заголовок в шапке письма
                    </label>
                    <input
                      type="text"
                      value={bannerTitle}
                      onChange={(e) => setBannerTitle(e.target.value)}
                      placeholder="Главный заголовок баннера"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[14px] font-bold text-slate-800">
                      Картинка-обложка письма (URL необязателен)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="url"
                        value={heroImageUrl}
                        onChange={(e) => setHeroImageUrl(e.target.value)}
                        placeholder="https://..."
                        className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGalleryModal(true)}
                        className="px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-bold text-slate-800 flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ImageIcon size={16} className="text-pink-600" />
                        <span>Галерея</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowImageBuilder(true)}
                        className="px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles size={16} />
                        <span>Создать ИИ</span>
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* Body HTML toolbar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-[14px] font-bold text-slate-800">
                    {rawHtmlMode ? 'Полный HTML-код письма' : 'Текст и блоки письма (HTML)'}
                  </label>
                  <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rawHtmlMode}
                      onChange={(e) => setRawHtmlMode(e.target.checked)}
                      className="w-4 h-4 accent-pink-600 cursor-pointer"
                    />
                    <span>Свой HTML целиком</span>
                  </label>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: '+ {{name}}', snip: '{{name}}' },
                    { label: 'Абзац <p>', snip: '\n<p>Новый абзац текста</p>' },
                    { label: 'Жирный', snip: '<strong>выделение</strong>' },
                    { label: 'Список', snip: '\n<ul>\n  <li>Пункт 1</li>\n  <li>Пункт 2</li>\n</ul>' },
                    { label: 'Цитата', snip: '\n<blockquote>Важная мысль</blockquote>' },
                    { label: 'Ссылка', snip: '<a href="https://iismm.ru">текст ссылки</a>' },
                    {
                      label: '+ Лого ИИSMM',
                      snip: `\n<p><img src="${BRAND_EMAIL_LOGO_URL}" alt="ИИSMM" height="28" style="height:28px;width:auto;vertical-align:middle;" /></p>`
                    },
                    {
                      label: '+ Сердце',
                      snip: `<img src="${BRAND_EMAIL_HEART_URL}" alt="ИИSMM" width="24" height="24" style="width:24px;height:24px;vertical-align:middle;border-radius:6px;" />`
                    }
                  ].map((btn) => (
                    <button
                      key={btn.label}
                      type="button"
                      onClick={() => insertBodySnippet(btn.snip)}
                      className="px-2.5 py-1.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] font-bold text-slate-800 hover:bg-pink-100/70 cursor-pointer"
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>

                <textarea
                  ref={bodyRef}
                  rows={11}
                  value={bodyHtml}
                  onChange={(e) => setBodyHtml(e.target.value)}
                  className="w-full px-3.5 py-3 rounded-2xl bg-white/90 border border-pink-300 text-[14px] font-mono text-slate-900 focus:outline-none focus:border-pink-500 resize-y"
                />
              </div>

              {!rawHtmlMode && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[14px] font-bold text-slate-800 mb-1">
                      Текст кнопки (CTA)
                    </label>
                    <input
                      type="text"
                      value={ctaText}
                      onChange={(e) => setCtaText(e.target.value)}
                      placeholder="Перейти в кабинет"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[14px] font-bold text-slate-800 mb-1">
                      Ссылка кнопки (URL)
                    </label>
                    <input
                      type="url"
                      value={ctaUrl}
                      onChange={(e) => setCtaUrl(e.target.value)}
                      placeholder="https://iismm.ru/profile"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Live Iframe Preview + Test + Recipients + Launch */}
        <div className={`lg:col-span-5 space-y-4 min-w-0 ${mobilePane === 'editor' ? 'hidden lg:block' : 'block'}`}>
          <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
            <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Eye size={18} className="text-pink-600" />
                  <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 to-orange-500 bg-clip-text text-transparent">
                    Предпросмотр письма
                  </h3>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPreviewWidth('desktop')}
                    className={`px-3 py-1.5 rounded-xl text-[14px] font-bold flex items-center gap-1 cursor-pointer ${
                      previewWidth === 'desktop'
                        ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white'
                        : 'bg-white/85 border border-pink-300 text-slate-800'
                    }`}
                  >
                    <Monitor size={15} />
                    <span>Пк</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewWidth('mobile')}
                    className={`px-3 py-1.5 rounded-xl text-[14px] font-bold flex items-center gap-1 cursor-pointer ${
                      previewWidth === 'mobile'
                        ? 'bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white'
                        : 'bg-white/85 border border-pink-300 text-slate-800'
                    }`}
                  >
                    <Smartphone size={15} />
                    <span>Моб</span>
                  </button>
                </div>
              </div>

              <div className="p-2.5 rounded-2xl bg-white/85 border border-pink-200 text-[14px] space-y-0.5">
                <div className="font-bold text-slate-900 break-words">Тема: {subject || '—'}</div>
                {preheader && <div className="text-slate-600 break-words">{preheader}</div>}
              </div>

              <div className="flex justify-center bg-white/70 rounded-2xl border border-pink-200 p-2 overflow-hidden">
                <IsolatedEmailPreview html={previewHtmlForUser} previewWidth={previewWidth} />
              </div>

              <div className="pt-2 border-t border-pink-200/80 space-y-2">
                <label className="block text-[14px] font-bold text-slate-800">
                  Тест на почту через SMTP из БД
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="email"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    placeholder="admin@example.ru"
                    className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-white/85 border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isTestingEmail}
                    onClick={handleSendTestEmail}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    {isTestingEmail ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
                    <span>Тест на почту</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
            <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Gauge size={18} className="text-pink-600" />
                <h3 className="text-[16px] font-extrabold text-slate-900">
                  Антиспам-скорость отправки (SMTP)
                </h3>
              </div>

              <div className="text-[14px] text-slate-800 leading-snug">
                Отправка выполняется индивидуально каждому пользователю с Plain-Text дублем и адаптивным контролем нагрузки.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[14px] font-bold text-slate-800 mb-1">
                    Писем в пакете (1–100)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={batchSize}
                    onChange={(e) => setBatchSize(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-bold text-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[14px] font-bold text-slate-800 mb-1">
                    Пауза между пакетами (мс, до 90 000)
                  </label>
                  <input
                    type="number"
                    min={200}
                    max={90000}
                    step={200}
                    value={delayMs}
                    onChange={(e) => setDelayMs(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-bold text-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          <MailingRecipientsSelector
            channel="email_html"
            recipients={recipients}
            selectedIds={selectedRecipientIds}
            onChangeSelectedIds={setSelectedRecipientIds}
            isLoading={isLoadingRecipients}
            onRefresh={onRefreshRecipients}
          />

          <button
            type="button"
            disabled={isLaunching || selectedRecipientIds.length === 0}
            onClick={handleLaunchEmailMailing}
            className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-400 via-pink-500 to-sky-500 text-white font-extrabold text-[15px] shadow-md hover:brightness-105 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isLaunching ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
            <span>Запустить Email-рассылку ({selectedRecipientIds.length})</span>
          </button>
        </div>
      </div>

      <GallerySelectModal
        isOpen={showGalleryModal}
        onClose={() => setShowGalleryModal(false)}
        multiple={false}
        allowedMediaTypes="images"
        userId={currentUser?.id}
        onSelect={(urls) => {
          if (urls[0]) setHeroImageUrl(urls[0]);
          setShowGalleryModal(false);
        }}
      />

      <ImageBuilderModal
        isOpen={showImageBuilder}
        onClose={() => setShowImageBuilder(false)}
        editorFormat="rich"
        defaultTargetMode="photo"
        initialPrompt={bannerTitle || subject || aiPrompt}
        userId={currentUser?.id}
        userBalance={currentUser?.balance}
        onSelectImage={(url) => setHeroImageUrl(url)}
        onSelectImages={(urls) => {
          if (urls[0]) setHeroImageUrl(urls[0]);
        }}
      />
    </div>
  );
};
