import React from 'react';
import { RichTextEditor } from './RichTextEditor';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';

interface BulletListFieldProps {
  id?: string;
  label: string;
  required?: boolean;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  value: string;
  onChange: (htmlValue: string) => void;
  placeholder?: string;
  maxLength?: number;
  rows?: number;
  error?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function stripHtmlToPlain(html?: string): string {
  if (!html) return '';
  return html
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/li>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function hasComplexHtml(html?: string): boolean {
  if (!html) return false;
  return /<(h[1-6]|table|blockquote|img|a|strong|em)\b/i.test(html);
}

function bulletLinesToHtml(raw: string): string {
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';

  const hasExplicitBullets = lines.some((l) => /^[•\-*]\s+/.test(l));
  if (hasExplicitBullets || lines.length > 1) {
    const items = lines
      .map((l) => l.replace(/^[•\-*]\s*/, '').trim())
      .filter(Boolean)
      .map((l) => `<li>${escapeHtml(l)}</li>`)
      .join('');
    return items ? `<ul>${items}</ul>` : '';
  }

  return `<p>${escapeHtml(lines[0])}</p>`;
}

export function BulletListField({
  id,
  label,
  required = false,
  icon: Icon,
  value,
  onChange,
  placeholder,
  maxLength = 2000,
  rows = 3,
  error,
}: BulletListFieldProps) {
  const { t, formatNumber } = useLanguage();
  const [richMode, setRichMode] = React.useState<boolean>(() => hasComplexHtml(value));
  const [textDraft, setTextDraft] = React.useState<string>(() => stripHtmlToPlain(value));
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  // Sync external changes (e.g. switching job or duplicate) without breaking typing
  const lastHtmlRef = React.useRef<string>(value);
  React.useEffect(() => {
    if (value !== lastHtmlRef.current) {
      lastHtmlRef.current = value;
      setTextDraft(stripHtmlToPlain(value));
      if (hasComplexHtml(value)) setRichMode(true);
    }
  }, [value]);

  const handleTextChange = (nextText: string) => {
    const clamped = nextText.slice(0, maxLength);
    setTextDraft(clamped);
    const html = bulletLinesToHtml(clamped);
    lastHtmlRef.current = html;
    onChange(html);
  };

  const handleAddBullet = () => {
    const prefix = textDraft.trim().length === 0 ? '• ' : textDraft.endsWith('\n') ? '• ' : '\n• ';
    const next = `${textDraft}${prefix}`.slice(0, maxLength);
    handleTextChange(next);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(next.length, next.length);
      }
    });
  };

  const charLen = richMode ? stripHtmlToPlain(value).length : textDraft.length;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs sm:text-[13px] font-bold text-[#102B4E]">
          {label} {required && <span className="text-red-500">*</span>}
        </label>

        <div className="flex items-center gap-2">
          {!richMode && (
            <button
              type="button"
              onClick={handleAddBullet}
              className="px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold transition-colors cursor-pointer"
            >
              {t('admin.opps.addBullet')}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (richMode) {
                setTextDraft(stripHtmlToPlain(value));
              }
              setRichMode((prev) => !prev);
            }}
            className="text-[11px] font-semibold text-slate-500 hover:text-[#083D91] underline-offset-2 hover:underline cursor-pointer"
          >
            {richMode ? t('admin.opps.switchBulletEditor') : t('admin.opps.switchRichEditor')}
          </button>
        </div>
      </div>

      {richMode ? (
        <div className={cn('rounded-xl overflow-hidden', error && 'ring-2 ring-red-400')}>
          <RichTextEditor
            value={value}
            onChange={(html) => {
              lastHtmlRef.current = html;
              onChange(html);
            }}
            placeholder={placeholder}
          />
        </div>
      ) : (
        <div
          className={cn(
            'flex rounded-xl border bg-white overflow-hidden transition-all focus-within:ring-2',
            error
              ? 'border-red-400 focus-within:border-red-500 focus-within:ring-red-100'
              : 'border-slate-200 focus-within:border-emerald-600 focus-within:ring-emerald-100'
          )}
        >
          <div className="w-11 sm:w-12 bg-slate-50 border-r border-slate-200/80 flex items-center justify-center shrink-0 text-slate-500">
            <Icon size={18} />
          </div>
          <textarea
            ref={textareaRef}
            id={id}
            rows={rows}
            value={textDraft}
            onChange={(e) => handleTextChange(e.target.value)}
            placeholder={placeholder}
            aria-invalid={Boolean(error)}
            className="w-full p-3 text-sm text-[#102B4E] placeholder:text-slate-400 bg-transparent focus:outline-none resize-y leading-relaxed"
          />
        </div>
      )}

      <div className="flex items-center justify-between gap-2 min-h-[16px]">
        {error ? (
          <p role="alert" className="text-xs font-semibold text-red-600">
            {error}
          </p>
        ) : (
          <span />
        )}
        <span className="text-[11px] font-medium text-slate-400 tabular-nums ml-auto">
          {t('admin.opps.charCount', { count: formatNumber(charLen), max: formatNumber(maxLength) })}
        </span>
      </div>
    </div>
  );
}
