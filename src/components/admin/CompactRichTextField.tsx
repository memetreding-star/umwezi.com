import React, { useMemo, useRef } from 'react';
import ReactQuill from 'react-quill-new';
import 'react-quill-new/dist/quill.snow.css';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import { stripHtmlToPlain } from './BulletListField';

interface CompactRichTextFieldProps {
  id?: string;
  label: string;
  required?: boolean;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
  value: string;
  onChange: (htmlValue: string) => void;
  placeholder?: string;
  helperText?: string;
  maxLength?: number;
  minHeight?: 'sm' | 'md';
  error?: string;
}

const COMPACT_FORMATS = ['bold', 'italic', 'underline', 'list', 'link'];

export function CompactRichTextField({
  id,
  label,
  required = false,
  icon: Icon,
  value,
  onChange,
  placeholder,
  helperText,
  maxLength = 3000,
  minHeight = 'md',
  error,
}: CompactRichTextFieldProps) {
  const { t, formatNumber } = useLanguage();
  const quillRef = useRef<any>(null);

  const modules = useMemo(
    () => ({
      toolbar: [
        ['bold', 'italic', 'underline'],
        [{ list: 'bullet' }, { list: 'ordered' }],
        ['link'],
        ['clean'],
      ],
    }),
    []
  );

  const plainLength = React.useMemo(() => stripHtmlToPlain(value).length, [value]);
  const isOverLimit = plainLength > maxLength;

  const handleChange = (
    html: string,
    _delta: any,
    _source: string,
    editor: { getText: () => string; getHTML: () => string }
  ) => {
    const rawText = editor.getText().replace(/\n$/, '');
    if (rawText.length === 0) {
      onChange('');
      return;
    }
    const quill = quillRef.current?.getEditor?.();
    if (rawText.length > maxLength && quill) {
      quill.deleteText(maxLength, rawText.length - maxLength, 'silent');
      const clampedHtml = quill.root?.innerHTML || html;
      onChange(clampedHtml);
      return;
    }
    onChange(html);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="text-xs sm:text-[13px] font-bold text-black inline-flex items-center gap-1.5"
        >
          {Icon && <Icon size={15} className="text-[#083d91] shrink-0" />}
          <span>
            {label} {required && <span className="text-red-600">*</span>}
          </span>
        </label>
        <span
          className={cn(
            'text-[11px] font-semibold tabular-nums',
            isOverLimit ? 'text-red-600' : 'text-black/70'
          )}
        >
          {t('admin.opps.charCount', {
            count: formatNumber(plainLength),
            max: formatNumber(maxLength),
          })}
        </span>
      </div>

      <div
        id={id}
        aria-invalid={Boolean(error)}
        className={cn(
          'compact-quill-editor rounded-xl overflow-hidden bg-white border transition-all',
          minHeight === 'sm' ? 'compact-quill-sm' : 'compact-quill-md',
          error
            ? 'border-red-500 ring-2 ring-red-100'
            : 'border-[#DCE5F2] focus-within:border-[#083d91] focus-within:ring-2 focus-within:ring-[#083d91]/15'
        )}
      >
        <ReactQuill
          ref={quillRef}
          theme="snow"
          value={value || ''}
          onChange={handleChange}
          modules={modules}
          formats={COMPACT_FORMATS}
          placeholder={placeholder}
        />
      </div>

      {(error || helperText) && (
        <div className="flex items-center justify-between gap-2 min-h-[16px]">
          {error ? (
            <p role="alert" className="text-xs font-semibold text-red-600">
              {error}
            </p>
          ) : (
            <p className="text-[11px] text-black/70">{helperText}</p>
          )}
        </div>
      )}
    </div>
  );
}
