import React, { useMemo, useRef, useState } from 'react';
import { FileUp, Loader2, Upload, X } from 'lucide-react';

interface ColdImportModalProps {
  isOpen: boolean;
  mode: 'telegram_ids' | 'emails';
  targetLabel: string;
  onClose: () => void;
  onSubmitImport: (payload: { rawText: string; batchLabel?: string }) => Promise<void>;
}

const EMAIL_FINDER_RE = /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;

export const ColdImportModal: React.FC<ColdImportModalProps> = ({
  isOpen,
  mode,
  targetLabel,
  onClose,
  onSubmitImport
}) => {
  const [rawText, setRawText] = useState('');
  const [batchLabel, setBatchLabel] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorText, setErrorText] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const previewStats = useMemo(() => {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (mode === 'telegram_ids') {
      const ids = new Set<string>();
      for (const l of lines) {
        const chunks = /^[\d\s,;]+$/.test(l) ? l.split(/[\s,;]+/) : [l];
        for (const c of chunks) {
          const m = c.replace(/["']/g, '').trim().match(/^(\d{5,15})(?:[\s;,\t|]+|$)/);
          if (m) ids.add(m[1]);
        }
      }
      return { lines: lines.length, uniqueValid: ids.size };
    }

    const emails = new Set<string>();
    for (const l of lines) {
      const matches = l.match(EMAIL_FINDER_RE) || [];
      for (const m of matches) emails.add(m.toLowerCase());
    }
    return { lines: lines.length, uniqueValid: emails.size };
  }, [rawText, mode]);

  if (!isOpen) return null;

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setRawText((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
      setErrorText('');
    } catch {
      setErrorText('Не удалось прочитать выбранный файл');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleImport = async () => {
    if (!rawText.trim() || previewStats.uniqueValid === 0) {
      setErrorText(
        mode === 'telegram_ids'
          ? 'Добавьте хотя бы один корректный числовой Telegram ID (от 5 цифр)'
          : 'Добавьте хотя бы один корректный Email-адрес'
      );
      return;
    }
    setErrorText('');
    setIsSubmitting(true);
    try {
      await onSubmitImport({
        rawText,
        batchLabel: mode === 'telegram_ids' ? batchLabel.trim() : undefined
      });
      setRawText('');
      setBatchLabel('');
      onClose();
    } catch (err: any) {
      setErrorText(err?.message || 'Ошибка при загрузке списка');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-gradient-to-br from-sky-200/50 via-pink-200/50 via-orange-200/50 via-pink-200/50 to-sky-200/50 backdrop-blur-sm overflow-y-auto">
      <div className="my-auto w-full max-w-2xl p-[2px] rounded-3xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-2xl min-w-0">
        <div className="rounded-[22px] bg-gradient-to-r from-sky-100/90 via-pink-100/90 via-orange-100/90 via-pink-100/90 to-sky-100/90 backdrop-blur-xl p-4 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto min-w-0">
          <div className="flex items-start justify-between gap-3 border-b border-pink-300/80 pb-3.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="p-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white shrink-0">
                <Upload className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-[17px] sm:text-[18px] font-extrabold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 to-sky-700 bg-clip-text text-transparent break-words">
                  {mode === 'telegram_ids'
                    ? 'Массовый импорт Telegram ID'
                    : 'Массовый импорт Email-адресов'}
                </h3>
                <p className="text-[14px] text-slate-700 break-words">
                  База назначения: <span className="font-bold text-slate-900">{targetLabel}</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/85 border border-pink-300 text-slate-800 cursor-pointer shrink-0"
            >
              <X size={18} />
            </button>
          </div>

          {mode === 'telegram_ids' && (
            <div className="space-y-1.5">
              <label className="block text-[14px] font-bold text-slate-800">
                Метка импорта (опционально)
              </label>
              <input
                type="text"
                value={batchLabel}
                onChange={(e) => setBatchLabel(e.target.value)}
                placeholder="Например: База вебинара от 28 ноября"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/90 border border-pink-300 text-[14px] text-slate-900 focus:outline-none focus:border-pink-500"
              />
            </div>
          )}

          <div className="space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="text-[14px] font-bold text-slate-800">
                {mode === 'telegram_ids'
                  ? 'Вставьте список (каждый ID с новой строки, можно с именем: 123456789;Иван)'
                  : 'Вставьте Email-адреса (по одному в строке, поддерживается CSV с именем: mail@site.ru;Иван)'}
              </label>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.csv,text/plain,text/csv"
                  onChange={handleFilePicked}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl bg-white/90 border border-pink-300 text-slate-800 text-[14px] font-bold flex items-center gap-1.5 cursor-pointer hover:bg-pink-50"
                >
                  <FileUp size={16} className="text-pink-600" />
                  <span>Загрузить .txt / .csv</span>
                </button>
              </div>
            </div>

            <textarea
              rows={9}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={
                mode === 'telegram_ids'
                  ? '169262990;Александр\n504938271;@username\n981273645'
                  : 'ivan@example.ru;Иван\nolga@company.com\nПетр <petr@domain.ru>'
              }
              className="w-full px-3.5 py-3 rounded-2xl bg-white/90 border border-pink-300 text-[14px] font-mono text-slate-900 focus:outline-none focus:border-pink-500 resize-y"
            />
          </div>

          <div className="p-3 rounded-2xl bg-white/80 border border-pink-200 flex flex-wrap items-center justify-between gap-2 text-[14px]">
            <span className="font-semibold text-slate-800">
              Строк в тексте: <span className="font-mono font-bold">{previewStats.lines}</span>
            </span>
            <span className="font-bold text-pink-700">
              Распознано уникальных:{' '}
              <span className="font-mono">{previewStats.uniqueValid}</span>
            </span>
          </div>

          {errorText && (
            <div className="p-3 rounded-2xl bg-white/90 border border-rose-300 text-[14px] font-bold text-rose-700 break-words">
              {errorText}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 flex-wrap pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-2xl bg-white/85 border border-pink-300 text-slate-800 text-[14px] font-bold cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={isSubmitting || previewStats.uniqueValid === 0}
              onClick={handleImport}
              className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 to-sky-500 text-white text-[14px] font-extrabold flex items-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
            >
              {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
              <span>Сохранить в базу ({previewStats.uniqueValid})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
