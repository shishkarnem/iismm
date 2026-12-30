import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  FileEdit,
  Image as ImageIcon,
  Link2,
  Send,
  X
} from 'lucide-react';
import { toBrowserMediaProxyUrl } from '../../../../constants/proTalkStorage';
import { RichPreviewRenderer } from '../../../post-editor/preview/RichPreviewRenderer';
import { normalizeToButtonRows } from '../../../post-editor/usePostEditorPersistence';
import { MailingCampaignRecord } from '../MailingHistorySection';

interface CampaignMessagePreviewModalProps {
  campaign: MailingCampaignRecord | null;
  onClose: () => void;
  onRepeatWithDraft: (updatedCampaign: MailingCampaignRecord) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type MobilePane = 'preview' | 'editor' | 'meta';

function isVideoUrl(url: string): boolean {
  const clean = String(url || '').split('?')[0].toLowerCase();
  return /\.(mp4|mov|webm|m4v|avi|mkv)$/.test(clean);
}

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const CampaignMessagePreviewModal: React.FC<CampaignMessagePreviewModalProps> = ({
  campaign,
  onClose,
  onRepeatWithDraft,
  onNotify
}) => {
  const [pane, setPane] = useState<MobilePane>('preview');
  const [editedTitle, setEditedTitle] = useState('');
  const [editedSubject, setEditedSubject] = useState('');
  const [editedContent, setEditedContent] = useState('');
  const [copiedKey, setCopiedKey] = useState<string>('');

  useEffect(() => {
    if (!campaign) return;
    setEditedTitle(campaign.title || '');
    setEditedSubject(campaign.subject || '');
    setEditedContent(campaign.content || '');
    setPane('preview');
    setCopiedKey('');
  }, [campaign?.id]);

  const parsedAttachments = useMemo(() => {
    if (!campaign?.attachmentsJson) {
      return { attachmentType: 'none', attachmentUrl: '', attachmentUrls: [] as string[] };
    }
    try {
      const obj = JSON.parse(campaign.attachmentsJson);
      return {
        attachmentType: String(obj?.attachmentType || 'none'),
        attachmentUrl: String(obj?.attachmentUrl || ''),
        attachmentUrls: Array.isArray(obj?.attachmentUrls)
          ? obj.attachmentUrls.map(String).filter(Boolean)
          : []
      };
    } catch {
      return { attachmentType: 'none', attachmentUrl: '', attachmentUrls: [] as string[] };
    }
  }, [campaign?.attachmentsJson]);

  const parsedButtonsRaw = useMemo(() => {
    if (!campaign?.inlineButtonsJson) return [] as any[];
    try {
      const arr = JSON.parse(campaign.inlineButtonsJson);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }, [campaign?.inlineButtonsJson]);

  const buttonRows = useMemo(() => normalizeToButtonRows(parsedButtonsRaw), [parsedButtonsRaw]);

  const mediaList = useMemo(() => {
    const urls = [...parsedAttachments.attachmentUrls];
    if (parsedAttachments.attachmentUrl && !urls.includes(parsedAttachments.attachmentUrl)) {
      urls.unshift(parsedAttachments.attachmentUrl);
    }
    return urls.filter(Boolean);
  }, [parsedAttachments]);

  if (!campaign) return null;

  const isTelegram = campaign.channel === 'telegram_rich';
  const hasMeta = mediaList.length > 0 || buttonRows.length > 0;

  const handleCopy = async (key: string, text: string, label: string) => {
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedKey(key);
      onNotify('success', `${label} скопировано в буфер обмена`);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2000);
    } else {
      onNotify('error', 'Не удалось скопировать — выделите текст вручную и нажмите Ctrl+C');
    }
  };

  const buildFullCopyBundle = () => {
    const parts: string[] = [];
    if (isTelegram) {
      if (editedTitle.trim()) parts.push(`Заголовок: ${editedTitle.trim()}`);
      parts.push(editedContent);
      if (buttonRows.length > 0) {
        const btnLines: string[] = [];
        buttonRows.forEach((row) => {
          row.buttons.forEach((b) => {
            btnLines.push(`- ${b.text}${b.url ? ` (${b.url})` : ''}`);
          });
        });
        if (btnLines.length > 0) {
          parts.push(`\nКнопки:\n${btnLines.join('\n')}`);
        }
      }
      if (mediaList.length > 0) {
        parts.push(`\nВложения:\n${mediaList.join('\n')}`);
      }
    } else {
      if (editedSubject.trim()) parts.push(`Тема: ${editedSubject.trim()}`);
      parts.push(editedContent);
    }
    return parts.join('\n\n');
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-2.5 sm:p-5 bg-gradient-to-br from-sky-200/55 via-pink-200/55 via-orange-200/55 via-pink-200/55 to-sky-200/55 backdrop-blur-md">
      <div className="w-full max-w-6xl max-h-[92vh] flex flex-col p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0">
        <div className="flex flex-col max-h-[calc(92vh-4px)] rounded-[22px] bg-gradient-to-br from-sky-100/95 via-pink-100/95 via-orange-100/95 via-pink-100/95 to-sky-100/95 backdrop-blur-xl p-3.5 sm:p-5 gap-3 overflow-hidden min-w-0">
          {/* Header */}
          <div className="flex items-start justify-between gap-2.5 min-w-0">
            <div className="min-w-0 space-y-0.5">
              <h3 className="text-[17px] sm:text-[19px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                Исходное сообщение: предпросмотр и редактор
              </h3>
              <p className="text-[14px] text-slate-700 break-words">
                {isTelegram ? 'Telegram Rich' : 'Email HTML'} · Создана{' '}
                {new Date(campaign.createdAt).toLocaleString('ru-RU')} · {editedContent.length} симв.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/85 border border-pink-300 text-slate-800 cursor-pointer shrink-0"
              aria-label="Закрыть"
            >
              <X size={18} />
            </button>
          </div>

          {/* Mobile vertical/wrap switcher (no horizontal scroll) */}
          <div className="flex flex-wrap gap-2 lg:hidden">
            {[
              { id: 'preview' as const, label: 'Предпросмотр', icon: <Eye size={15} /> },
              { id: 'editor' as const, label: 'Редактор и копирование', icon: <FileEdit size={15} /> },
              ...(hasMeta
                ? [{ id: 'meta' as const, label: `Кнопки и медиа (${buttonRows.length + mediaList.length})`, icon: <Link2 size={15} /> }]
                : [])
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPane(item.id)}
                className={`px-3.5 py-2 rounded-xl text-[14px] font-bold flex items-center gap-1.5 cursor-pointer ${
                  pane === item.id
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shadow-xs'
                    : 'bg-white/85 border border-pink-300 text-slate-800'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          {/* Content grid: side-by-side on desktop */}
          <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-2 gap-3.5 min-w-0">
            {/* Left: Live Preview */}
            <div
              className={`${
                pane === 'preview' ? 'flex' : 'hidden'
              } lg:flex flex-col min-h-0 rounded-2xl bg-white/80 border border-pink-200 p-3.5 space-y-2.5 overflow-y-auto min-w-0`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[15px] font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Eye size={16} className="text-pink-600" />
                  <span>Предпросмотр {isTelegram ? 'Telegram Rich' : 'Email HTML'}</span>
                </span>
              </div>

              {isTelegram ? (
                <div className="space-y-3 min-w-0">
                  {mediaList.length > 0 && (
                    <div
                      className={`grid gap-2 ${
                        mediaList.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                      }`}
                    >
                      {mediaList.map((rawUrl, idx) => {
                        const proxied = toBrowserMediaProxyUrl(rawUrl) || rawUrl;
                        return isVideoUrl(rawUrl) ? (
                          <video
                            key={`${rawUrl}_${idx}`}
                            src={proxied}
                            controls
                            muted
                            playsInline
                            preload="metadata"
                            className="w-full max-h-60 rounded-xl border border-pink-200 bg-white object-contain"
                          />
                        ) : (
                          <img
                            key={`${rawUrl}_${idx}`}
                            src={proxied}
                            alt={`Вложение ${idx + 1}`}
                            className="w-full max-h-64 rounded-xl border border-pink-200 bg-white object-cover"
                          />
                        );
                      })}
                    </div>
                  )}

                  <div className="rounded-2xl bg-gradient-to-br from-sky-50/75 via-pink-50/75 to-orange-50/75 border border-pink-200/90 p-3.5 space-y-2.5 min-w-0 break-words">
                    <RichPreviewRenderer
                      postText={editedContent.replace(/\{\{\s*name\s*\}\}/gi, 'Имя')}
                      isRich
                    />
                  </div>

                  {buttonRows.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-[14px] font-bold text-slate-700">Inline-кнопки:</div>
                      {buttonRows.map((row) => (
                        <div key={row.id} className="flex flex-wrap gap-1.5">
                          {row.buttons.map((btn) => (
                            <div
                              key={btn.id}
                              className="flex-1 min-w-[120px] text-center px-3 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold break-words"
                              title={btn.url || undefined}
                            >
                              {btn.text}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 flex flex-col gap-2 min-w-0">
                  {editedSubject && (
                    <div className="px-3 py-2 rounded-xl bg-pink-50/80 border border-pink-200 text-[14px] text-slate-900 break-words">
                      <span className="font-bold">Тема:</span> {editedSubject}
                    </div>
                  )}
                  <iframe
                    srcDoc={editedContent.replace(/\{\{\s*name\s*\}\}/gi, 'Имя')}
                    title="Предпросмотр исходного письма"
                    sandbox=""
                    className="w-full min-h-[340px] flex-1 rounded-2xl bg-white border border-pink-200"
                  />
                </div>
              )}
            </div>

            {/* Right: Editable source & Copy controls */}
            <div
              className={`${
                pane === 'editor' ? 'flex' : 'hidden'
              } lg:flex flex-col min-h-0 rounded-2xl bg-white/85 border border-pink-200 p-3.5 space-y-2.5 overflow-y-auto min-w-0`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[15px] font-extrabold text-slate-900 flex items-center gap-1.5">
                  <FileEdit size={16} className="text-sky-600" />
                  <span>Исходный текст (можно править и копировать)</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {isTelegram ? (
                  <div className="sm:col-span-2">
                    <label className="block text-[14px] font-bold text-slate-800 mb-1">
                      Название рассылки
                    </label>
                    <input
                      type="text"
                      value={editedTitle}
                      onChange={(e) => setEditedTitle(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                    />
                  </div>
                ) : (
                  <div className="sm:col-span-2">
                    <label className="block text-[14px] font-bold text-slate-800 mb-1">
                      Тема письма
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={editedSubject}
                        onChange={(e) => setEditedSubject(e.target.value)}
                        className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white border border-pink-300 text-[14px] text-slate-900 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopy('subject', editedSubject, 'Тема письма')}
                        className="px-3 py-2 rounded-xl bg-white border border-sky-300 text-[14px] font-bold text-slate-800 flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        {copiedKey === 'subject' ? <Check size={15} className="text-sky-600" /> : <Copy size={15} className="text-sky-600" />}
                        <span>{copiedKey === 'subject' ? 'Готово' : 'Тема'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <textarea
                value={editedContent}
                onChange={(e) => setEditedContent(e.target.value)}
                rows={12}
                className="w-full flex-1 min-h-[240px] px-3.5 py-2.5 rounded-xl bg-white border border-pink-300 text-[14px] text-slate-900 font-mono leading-relaxed focus:outline-none focus:border-pink-500 resize-y"
              />

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      'content',
                      editedContent,
                      isTelegram ? 'Текст сообщения' : 'HTML-код письма'
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === 'content' ? <Check size={15} /> : <Copy size={15} />}
                  <span>
                    {copiedKey === 'content'
                      ? 'Скопировано!'
                      : isTelegram
                      ? 'Скопировать текст'
                      : 'Скопировать HTML'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopy('bundle', buildFullCopyBundle(), 'Всё сообщение')}
                  className="px-3.5 py-2 rounded-xl bg-white border border-sky-300 text-slate-800 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === 'bundle' ? <Check size={15} className="text-sky-600" /> : <Copy size={15} className="text-sky-600" />}
                  <span>{copiedKey === 'bundle' ? 'Скопировано!' : 'Скопировать всё'}</span>
                </button>
              </div>

              {hasMeta && (
                <div className="pt-2 border-t border-pink-200/80 space-y-2">
                  {mediaList.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[14px] font-bold text-slate-800 flex items-center gap-1.5">
                        <ImageIcon size={15} className="text-pink-600" />
                        <span>Ссылки на медиа ({mediaList.length})</span>
                      </div>
                      {mediaList.map((u, idx) => (
                        <div key={`${u}_link_${idx}`} className="flex items-center gap-2 text-[14px]">
                          <span className="flex-1 min-w-0 truncate text-slate-700 font-mono">{u}</span>
                          <button
                            type="button"
                            onClick={() => void handleCopy(`media_${idx}`, u, 'Ссылка на медиа')}
                            className="px-2.5 py-1 rounded-lg bg-white border border-pink-300 text-[14px] font-bold text-slate-800 cursor-pointer shrink-0"
                          >
                            {copiedKey === `media_${idx}` ? 'OK' : 'Коп.'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {buttonRows.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[14px] font-bold text-slate-800 flex items-center gap-1.5">
                        <Link2 size={15} className="text-sky-600" />
                        <span>Ссылки кнопок</span>
                      </div>
                      {buttonRows.flatMap((row) => row.buttons).map((btn) => (
                        <div key={btn.id} className="flex items-center gap-2 text-[14px] flex-wrap">
                          <span className="font-bold text-slate-900">{btn.text}:</span>
                          <span className="flex-1 min-w-0 break-all text-slate-700 font-mono">
                            {btn.url || '—'}
                          </span>
                          {btn.url && (
                            <button
                              type="button"
                              onClick={() => void handleCopy(`btn_${btn.id}`, btn.url || '', 'Ссылка кнопки')}
                              className="px-2.5 py-1 rounded-lg bg-white border border-pink-300 text-[14px] font-bold text-slate-800 cursor-pointer shrink-0"
                            >
                              {copiedKey === `btn_${btn.id}` ? 'OK' : 'Коп.'}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Mobile-only meta tab */}
            {pane === 'meta' && hasMeta && (
              <div className="flex lg:hidden flex-col rounded-2xl bg-white/85 border border-pink-200 p-3.5 space-y-3 min-w-0">
                {mediaList.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[15px] font-extrabold text-slate-900">Вложения ({mediaList.length})</div>
                    {mediaList.map((u, idx) => (
                      <div key={`${u}_m_${idx}`} className="p-2.5 rounded-xl bg-pink-50/70 border border-pink-200 space-y-1.5">
                        <div className="text-[14px] font-mono break-all text-slate-700">{u}</div>
                        <button
                          type="button"
                          onClick={() => void handleCopy(`m_media_${idx}`, u, 'Ссылка на медиа')}
                          className="px-3 py-1.5 rounded-xl bg-white border border-pink-300 text-[14px] font-bold text-slate-800 cursor-pointer"
                        >
                          {copiedKey === `m_media_${idx}` ? 'Скопировано!' : 'Копировать ссылку'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {buttonRows.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[15px] font-extrabold text-slate-900">Inline-кнопки</div>
                    {buttonRows.flatMap((row) => row.buttons).map((btn) => (
                      <div key={`m_${btn.id}`} className="p-2.5 rounded-xl bg-sky-50/70 border border-sky-200 space-y-1">
                        <div className="text-[14px] font-bold text-slate-900">{btn.text}</div>
                        {btn.url && <div className="text-[14px] font-mono break-all text-slate-700">{btn.url}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                onRepeatWithDraft({
                  ...campaign,
                  title: editedTitle,
                  subject: editedSubject,
                  content: editedContent
                });
                onClose();
              }}
              className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-xs"
            >
              <Send size={16} />
              <span>Повторить в конструкторе</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-2xl bg-white/85 border border-pink-300 text-slate-800 text-[14px] font-bold cursor-pointer"
            >
              Закрыть
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
