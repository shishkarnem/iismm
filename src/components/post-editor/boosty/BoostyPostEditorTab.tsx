import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flame,
  Loader2,
  RefreshCw,
  Send
} from 'lucide-react';
import {
  BOOSTY_ACCESS_LABELS,
  BoostyAccessLevel,
  BoostyConvertResult,
  BoostyPublicAccount
} from '../../channels/boosty/types';

export interface BoostyPostEditorTabProps {
  userId: string;
  initialTitle?: string;
  initialText?: string;
  initialCoverUrl?: string;
}

export const BoostyPostEditorTab: React.FC<BoostyPostEditorTabProps> = ({
  userId,
  initialTitle = '',
  initialText = '',
  initialCoverUrl = ''
}) => {
  const [accounts, setAccounts] = useState<BoostyPublicAccount[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState(initialTitle.slice(0, 180));
  const [bodyText, setBodyText] = useState(initialText);
  const [teaserText, setTeaserText] = useState('');
  const [coverUrl, setCoverUrl] = useState(initialCoverUrl);
  const [videoUrl, setVideoUrl] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [tags, setTags] = useState('');
  const [accessLevel, setAccessLevel] = useState<BoostyAccessLevel>('public');
  const [priceRub, setPriceRub] = useState('');
  const [includeSource, setIncludeSource] = useState(false);
  const [disableComments, setDisableComments] = useState(false);

  const [converting, setConverting] = useState(false);
  const [converted, setConverted] = useState<BoostyConvertResult | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [publishedLinks, setPublishedLinks] = useState<Array<{ name: string; url: string; status: string }>>([]);

  useEffect(() => {
    if (!userId) return;
    setLoading(true);
    fetch(`/api/boosty/accounts?userId=${encodeURIComponent(userId)}`, {
      cache: 'no-store',
      headers: { 'x-user-id': userId }
    })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.accounts)) {
          setAccounts(d.accounts);
          setSelectedIds(
            d.accounts
              .filter((a: BoostyPublicAccount) => a.isSelected && a.status === 'active')
              .map((a: BoostyPublicAccount) => a.id)
          );
        }
      })
      .catch(() => null)
      .finally(() => setLoading(false));
  }, [userId]);

  const toggleAccount = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConvert = async () => {
    setErrorMsg('');
    if (!title.trim() && !bodyText.trim()) {
      setErrorMsg('Введите заголовок или текст для конвертации под правила Boosty.');
      return;
    }
    setConverting(true);
    try {
      const res = await fetch('/api/boosty/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          title: title.trim(),
          bodyText: bodyText.trim(),
          teaserText: teaserText.trim(),
          coverUrl: coverUrl.trim(),
          videoUrl: videoUrl.trim(),
          linkUrl: linkUrl.trim(),
          tags: tags.trim(),
          accessLevel,
          priceRub: Number(priceRub || 0) || 0,
          disableComments,
          includeSource
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Не удалось конвертировать текст.');
      }
      setConverted(data.result);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка конвертации Boosty.');
    } finally {
      setConverting(false);
    }
  };

  const handlePublish = async () => {
    setErrorMsg('');
    setResultMsg('');
    setPublishedLinks([]);
    if (!selectedIds.length) {
      setErrorMsg('Выберите хотя бы один блог Boosty.');
      return;
    }
    if (!title.trim() && !bodyText.trim()) {
      setErrorMsg('Введите заголовок или текст публикации.');
      return;
    }
    setPublishing(true);
    try {
      const res = await fetch('/api/boosty/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
        body: JSON.stringify({
          userId,
          accountIds: selectedIds,
          title: title.trim(),
          bodyText: bodyText.trim(),
          teaserText: teaserText.trim(),
          coverUrl: coverUrl.trim(),
          videoUrl: videoUrl.trim(),
          linkUrl: linkUrl.trim(),
          tags: tags.trim(),
          accessLevel,
          priceRub: Number(priceRub || 0) || 0,
          disableComments,
          includeSource,
          sourceType: 'editor'
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        const firstErr = Array.isArray(data?.results) ? data.results.find((r: any) => !r.ok)?.error : '';
        throw new Error(firstErr || data?.error || 'Не удалось подготовить или опубликовать пост в Boosty.');
      }
      const okItems = (data.results || []).filter((r: any) => r.ok);
      setPublishedLinks(
        okItems.map((r: any) => ({
          name: r.accountName,
          url: r.url || 'https://boosty.to/',
          status: r.status || 'prepared'
        }))
      );
      const liveCount = okItems.filter((r: any) => r.status === 'published').length;
      setResultMsg(
        liveCount > 0
          ? `Опубликовано в Boosty (${liveCount} бл.), подготовлено: ${okItems.length - liveCount}.`
          : `Пост подготовлен для Boosty (${okItems.length} бл.) — скопируйте текст и откройте форму нового поста!`
      );
      if (!converted) {
        await handleConvert();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка публикации в Boosty.');
    } finally {
      setPublishing(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2000);
    } catch {}
  };

  const hasWebhookSelected = accounts.some(
    (a) => selectedIds.includes(a.id) && a.publishMode === 'webhook'
  );
  const firstSelectedNewPostUrl =
    accounts.find((a) => selectedIds.includes(a.id))?.newPostUrl || 'https://boosty.to/';

  return (
    <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
      <div className="rounded-[22.5px] bg-gradient-to-br from-sky-100/88 via-pink-100/88 via-orange-100/88 to-sky-100/88 backdrop-blur-xl p-4 sm:p-5 space-y-4 min-w-0">
        <div className="flex items-center gap-2.5 border-b border-pink-300/70 pb-2.5">
          <Flame className="w-5 h-5 text-pink-600 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-[16px] font-extrabold bg-gradient-to-r from-sky-600 via-pink-600 via-orange-500 to-sky-600 bg-clip-text text-transparent">
              Редактор и конвертер постов для Boosty
            </h3>
            <p className="text-[14px] text-slate-700 font-medium break-words">
              Адаптация постов из Telegram, ВК, ОК, Дзена и ЖЖ: чистый текст без кнопок и UTM, тизер для платных записей, до 10 тегов и до 20 фото
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[14px] font-extrabold text-slate-900">Блоги Boosty:</div>
          {loading ? (
            <div className="text-[14px] font-bold text-slate-800 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
              <span>Загружаем блоги...</span>
            </div>
          ) : accounts.length === 0 ? (
            <div className="p-3 rounded-2xl bg-white/85 border border-pink-300 text-[14px] font-semibold text-slate-800">
              Вы можете сразу пользоваться конвертером ниже или подключить блог во вкладке «Каналы» → «Boosty».
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {accounts.map((acc) => {
                const active = selectedIds.includes(acc.id);
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => toggleAccount(acc.id)}
                    className={`p-3 rounded-2xl border text-left text-[14px] font-bold cursor-pointer transition-all min-w-0 ${
                      active
                        ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white border-pink-400'
                        : 'bg-white/85 text-slate-900 border-pink-300'
                    }`}
                  >
                    <div className="break-words">{acc.displayName}</div>
                    <div className={`text-[14px] font-medium ${active ? 'text-white/95' : 'text-slate-600'}`}>
                      {acc.publishMode === 'webhook' ? 'Webhook-автопостинг' : 'Конвертер + 1 клик'} · {acc.postsCount} публ.
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
          <div className="space-y-3 min-w-0">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-[14px] font-bold text-slate-900">Заголовок поста</label>
                <span className="text-[14px] font-bold text-slate-700">{title.length}/180</span>
              </div>
              <input
                type="text"
                maxLength={180}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Заголовок публикации для Boosty"
                className="w-full h-11 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>

            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">
                Исходный текст (из Telegram, ВК, ОК, Дзена, HTML или Markdown)
              </label>
              <textarea
                rows={7}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="Вставьте пост — конвертер уберёт кнопки Telegram, HTML-скрипты и UTM-метки, оформит списки и ссылки для Boosty..."
                className="w-full p-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Доступ к посту</label>
                <select
                  value={accessLevel}
                  onChange={(e) => setAccessLevel(e.target.value as BoostyAccessLevel)}
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] font-semibold text-slate-900"
                >
                  {(Object.keys(BOOSTY_ACCESS_LABELS) as BoostyAccessLevel[]).map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {BOOSTY_ACCESS_LABELS[lvl]}
                    </option>
                  ))}
                </select>
              </div>
              {accessLevel === 'paid' ? (
                <div>
                  <label className="block text-[14px] font-bold text-slate-900 mb-1">Цена (₽)</label>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={priceRub}
                    onChange={(e) => setPriceRub(e.target.value)}
                    placeholder="299"
                    className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[14px] font-bold text-slate-900 mb-1">Теги (до 10 через запятую)</label>
                  <input
                    type="text"
                    maxLength={240}
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    placeholder="эксклюзив, гайд, ии"
                    className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                  />
                </div>
              )}
            </div>

            {accessLevel === 'paid' && (
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Теги (до 10 через запятую)</label>
                <input
                  type="text"
                  maxLength={240}
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="эксклюзив, гайд, ии"
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
            )}

            {accessLevel !== 'public' && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[14px] font-bold text-slate-900">Тизер (виден всем до оплаты)</label>
                  <span className="text-[14px] font-bold text-slate-700">{teaserText.length}/600</span>
                </div>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={teaserText}
                  onChange={(e) => setTeaserText(e.target.value)}
                  placeholder="Если пусто, возьмём первый абзац поста автоматически"
                  className="w-full p-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Обложка / фото (URL)</label>
                <input
                  type="url"
                  value={coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[14px] font-bold text-slate-900 mb-1">Видео (URL, необязательно)</label>
                <input
                  type="url"
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-[14px] font-bold text-slate-900 mb-1">Ссылка на источник (Telegram / ВК / сайт)</label>
              <input
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://..."
                className="w-full h-10 px-3 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900"
              />
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSource}
                  onChange={(e) => setIncludeSource(e.target.checked)}
                  className="w-4 h-4 accent-pink-600"
                />
                <span>Добавить строку «Источник: ссылка» в конце</span>
              </label>
              <label className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={disableComments}
                  onChange={(e) => setDisableComments(e.target.checked)}
                  className="w-4 h-4 accent-pink-600"
                />
                <span>Отключить комментарии (для Webhook-моста)</span>
              </label>
            </div>
          </div>

          <div className="rounded-2xl bg-white/85 border border-pink-300 p-4 space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[14px] font-extrabold text-pink-700">Результат конвертера Boosty</div>
              <button
                type="button"
                disabled={converting}
                onClick={handleConvert}
                className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 text-pink-600 ${converting ? 'animate-spin' : ''}`} />
                <span>Проверить правила</span>
              </button>
            </div>

            {converted ? (
              <div className="space-y-3 min-w-0">
                <div className="text-[14px] text-slate-700 font-semibold break-words">
                  Символов: <b>{converted.sizeChars}</b> · Фото: <b>{converted.images.length}/20</b> · Тегов: <b>{converted.tags.length}/10</b> · Доступ: <b>{BOOSTY_ACCESS_LABELS[converted.accessLevel]}</b>
                </div>

                {converted.warnings.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-gradient-to-r from-orange-100/80 via-pink-100/80 to-sky-100/80 border border-orange-300 space-y-1">
                    {converted.warnings.map((w, i) => (
                      <div key={i} className="flex items-start gap-1.5 text-[14px] font-semibold text-slate-900 break-words">
                        <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                {converted.teaserText && converted.accessLevel !== 'public' && (
                  <div className="p-2.5 rounded-xl bg-sky-50/90 border border-sky-200 space-y-1">
                    <div className="text-[14px] font-bold text-slate-900">Тизер (виден всем):</div>
                    <div className="text-[14px] text-slate-800 break-words">{converted.teaserText}</div>
                  </div>
                )}

                <div className="space-y-1">
                  <div className="text-[14px] font-extrabold text-slate-900">{converted.title}</div>
                  <pre className="p-3 rounded-xl bg-white border border-pink-200 text-[14px] text-slate-800 whitespace-pre-wrap break-words max-h-60 overflow-y-auto font-sans leading-relaxed">
                    {converted.bodyText}
                  </pre>
                </div>

                {converted.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {converted.tags.map((t) => (
                      <span key={t} className="px-2 py-0.5 rounded-lg bg-white border border-pink-200 text-[14px] font-semibold text-slate-800">
                        {t}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => copyText('bundle', converted.copyBundle)}
                    className="h-9 px-3 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 to-orange-500 text-white text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKey === 'bundle' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedKey === 'bundle' ? 'Скопировано' : 'Копировать всё'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText('tags', converted.tags.join(', '))}
                    className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-slate-900 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKey === 'tags' ? <Check className="w-4 h-4 text-pink-600" /> : <Copy className="w-4 h-4 text-pink-600" />}
                    <span>Только теги</span>
                  </button>
                  <a
                    href={firstSelectedNewPostUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="h-9 px-3 rounded-xl bg-white border border-pink-300 text-pink-700 text-[14px] font-bold flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Открыть Boosty</span>
                  </a>
                </div>
              </div>
            ) : (
              <div className="text-[14px] text-slate-700 space-y-2 py-2">
                <p className="break-words">
                  Нажмите <b>«Проверить правила»</b>, чтобы получить чистый текст для Boosty, тизер для платной публикации, нормализованные теги (до 10 шт.) и список картинок.
                </p>
                <p className="break-words">
                  Поддерживается вставка из Telegram (v2 и Rich), ВКонтакте, Одноклассников, Дзена, LiveJournal и Markdown.
                </p>
              </div>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-2xl bg-white/90 border border-rose-300 text-rose-700 text-[14px] font-bold break-words">
            {errorMsg}
          </div>
        )}
        {resultMsg && (
          <div className="p-3 rounded-2xl bg-white/90 border border-pink-300 text-slate-900 text-[14px] font-bold space-y-1.5">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-5 h-5 text-pink-600 shrink-0 mt-0.5" />
              <span className="break-words">{resultMsg}</span>
            </div>
            {publishedLinks.map((lnk, idx) => (
              <div key={idx} className="pl-7">
                <a
                  href={lnk.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-pink-700 underline flex items-center gap-1 break-all"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>{lnk.name} ({lnk.status === 'published' ? 'Опубликовано' : 'Открыть форму поста'})</span>
                </a>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleConvert}
            disabled={converting}
            className="h-11 px-5 rounded-2xl bg-white/90 border border-pink-300 text-slate-900 text-[14px] font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 text-pink-600 ${converting ? 'animate-spin' : ''}`} />
            <span>Конвертировать под правила</span>
          </button>

          <button
            type="button"
            onClick={handlePublish}
            disabled={publishing || accounts.length === 0}
            className="h-11 px-6 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>{hasWebhookSelected ? 'Опубликовать в Boosty' : 'Сохранить для Boosty'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
