import React from 'react';
import type { PresenceDisplayStatus } from '../../types';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';

interface PresenceDotProps {
  status: PresenceDisplayStatus;
  className?: string;
  size?: 'sm' | 'md';
}

export function PresenceDot({ status, className, size = 'sm' }: PresenceDotProps) {
  const { t } = useLanguage();
  const label = t(`admin.users.presence.${status}`);
  const dim = size === 'md' ? 'w-3 h-3' : 'w-2.5 h-2.5';

  return (
    <span
      className={cn('relative inline-flex shrink-0 items-center justify-center', dim, className)}
      title={label}
      aria-label={label}
    >
      {status === 'live' && (
        <span
          className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping"
          aria-hidden="true"
        />
      )}
      <span
        className={cn(
          'relative inline-flex rounded-full',
          dim,
          status === 'live' && 'bg-emerald-500 ring-2 ring-emerald-200',
          status === 'active' && 'bg-emerald-500',
          status === 'idle' && 'bg-amber-400 ring-2 ring-amber-100',
          status === 'offline' && 'bg-slate-400'
        )}
      />
    </span>
  );
}

interface PresenceBadgeProps {
  status: PresenceDisplayStatus;
  onClick?: () => void;
  className?: string;
}

export function PresenceBadge({ status, onClick, className }: PresenceBadgeProps) {
  const { t } = useLanguage();
  const label = t(`admin.users.presence.${status}`);

  const styles =
    status === 'live'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
      : status === 'active'
        ? 'bg-emerald-50/80 text-emerald-700 border-emerald-200/80 hover:bg-emerald-100'
        : status === 'idle'
          ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/70';

  const content = (
    <>
      <PresenceDot status={status} />
      <span>{label}</span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(
          'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer',
          styles,
          className
        )}
        title={t('admin.users.viewActivityTooltip')}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-bold uppercase tracking-wider whitespace-nowrap',
        styles,
        className
      )}
    >
      {content}
    </span>
  );
}
