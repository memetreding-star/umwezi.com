import React, { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit,
  Globe,
  KeyRound,
  Laptop,
  Lock,
  Mail,
  Phone,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  X,
} from 'lucide-react';
import { AdminUser, UserPresence, UserPresenceSession } from '../../types';
import { useLanguage } from '../../lib/LanguageContext';
import { translateModuleLabel, translateRole, translateStatus } from '../../lib/i18n';
import { isUserPasswordSetupDone, PRIMARY_SUPER_ADMIN_EMAIL } from '../../lib/userManagement';
import {
  aggregateUserSessions,
  derivePresenceStatus,
  formatLastSeenLabel,
  toMillis,
} from '../../lib/presence';
import { subscribeUserSessions } from '../../lib/presenceService';
import { PresenceBadge, PresenceDot } from './PresenceBadge';
import { cn } from '../../lib/utils';

interface UserDetailDrawerProps {
  user: AdminUser | null;
  presence?: UserPresence | null;
  canEdit: boolean;
  canDelete: boolean;
  isSelf: boolean;
  protectionReason: string | null;
  inviting: boolean;
  resettingPassword: boolean;
  onClose: () => void;
  onEdit: (user: AdminUser) => void;
  onToggleStatus: (user: AdminUser) => void;
  onSendInvite: (user: AdminUser) => void;
  onSendPasswordReset: (user: AdminUser) => void;
  onDelete: (user: AdminUser) => void;
}

export function UserDetailDrawer({
  user,
  presence,
  canEdit,
  canDelete,
  isSelf,
  protectionReason,
  inviting,
  resettingPassword,
  onClose,
  onEdit,
  onToggleStatus,
  onSendInvite,
  onSendPasswordReset,
  onDelete,
}: UserDetailDrawerProps) {
  const { t, language, formatDate, formatNumber } = useLanguage();
  const [copiedField, setCopiedField] = useState<'email' | 'phone' | 'id' | null>(null);
  const [sessions, setSessions] = useState<UserPresenceSession[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, onClose]);

  useEffect(() => {
    setCopiedField(null);
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) {
      setSessions([]);
      setSessionsLoaded(false);
      return;
    }
    setSessionsLoaded(false);
    const unsub = subscribeUserSessions(
      user.id,
      (list) => {
        setSessions(list);
        setSessionsLoaded(true);
      },
      () => {
        setSessions([]);
        setSessionsLoaded(true);
      }
    );
    return () => unsub();
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [user?.id]);

  if (!user) return null;

  const isPrimary = (user.email || '').trim().toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL;
  const passwordReady = isUserPasswordSetupDone(user);
  const initials = (user.displayName || user.email || 'U')[0].toUpperCase();

  const aggregated = aggregateUserSessions(sessions, nowMs);
  const summaryStatus = derivePresenceStatus(presence, nowMs);
  const effectiveStatus = aggregated.activeSessionCount > 0 ? aggregated.status : summaryStatus;
  const lastSeenMs =
    aggregated.lastSeenMs ?? toMillis(presence?.lastSeenAt) ?? toMillis(presence?.lastHeartbeatAt);
  const lastActivityMs =
    aggregated.lastActivityMs ?? toMillis(presence?.lastActivityAt);
  const lastLoginMs =
    toMillis(presence?.lastLoginAt) ?? toMillis(user.lastLoginAt);
  const lastSeenRelative = formatLastSeenLabel(effectiveStatus, lastSeenMs, nowMs, {
    activeNow: t('admin.users.presence.activeNow'),
    justNow: t('admin.users.presence.justNow'),
    minutesAgo: (n) => t('admin.users.presence.minutesAgo', { count: formatNumber(n) }),
    todayAt: (time) => t('admin.users.presence.todayAt', { time }),
    yesterdayAt: (time) => t('admin.users.presence.yesterdayAt', { time }),
    never: t('admin.users.neverLoggedIn'),
  });

  const currentDevice = aggregated.primarySession?.device || presence?.currentDevice || '';
  const currentBrowser = aggregated.primarySession?.browser || presence?.currentBrowser || '';
  const currentOs = aggregated.primarySession?.os || presence?.currentOs || '';
  const currentPath = aggregated.primarySession?.currentPath || presence?.currentPath || '';

  const DeviceIcon = (deviceName: string) => {
    if (deviceName === 'Mobile') return Smartphone;
    if (deviceName === 'Tablet') return Tablet;
    return Laptop;
  };

  const copyText = (field: 'email' | 'phone' | 'id', value: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedField(field);
    window.setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 1800);
  };

  const statusClasses =
    user.status === 'active'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
      : user.status === 'pending'
        ? 'bg-amber-50 text-amber-700 border-amber-200/80'
        : 'bg-red-50 text-red-700 border-red-200/80';

  const StatusIcon =
    user.status === 'active' ? CheckCircle2 : user.status === 'pending' ? Clock : ShieldAlert;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-[2px] animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-detail-drawer-title"
    >
      <div
        className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-3">
          <h2 id="user-detail-drawer-title" className="text-base font-bold text-[#102B4E]">
            {t('admin.users.drawerTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Profile Banner */}
          <div className="flex items-start gap-4">
            <div className="relative shrink-0">
              <div className="w-16 h-16 rounded-2xl bg-[#083D91]/10 text-[#083D91] border border-slate-200 flex items-center justify-center font-extrabold text-xl overflow-hidden">
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.displayName || user.email}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span>{initials}</span>
                )}
              </div>
              <span className="absolute -bottom-1 -right-1 p-0.5 bg-white rounded-full shadow-sm">
                <PresenceDot status={effectiveStatus} size="md" />
              </span>
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <h3 className="text-lg font-extrabold text-[#102B4E] break-words">
                {user.displayName || t('common.notSpecified')}
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <PresenceBadge status={effectiveStatus} />
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#083D91]/10 text-[#083D91] text-[11px] font-bold">
                  {translateRole(language, user.role)}
                </span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold uppercase tracking-wider',
                    statusClasses
                  )}
                >
                  <StatusIcon size={11} />
                  {translateStatus(language, user.status)}
                </span>
                {isPrimary && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-bold">
                    <Lock size={10} />
                    {t('admin.users.protected')}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Live Presence & Activity Panel */}
          <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                <Activity size={12} className="text-[#083D91]" />
                {t('admin.users.presence.drawerHeading')}
              </p>
              <span className="text-[11px] font-bold text-[#083D91]">
                {t('admin.users.presence.activeSessionsCount', {
                  count: formatNumber(aggregated.activeSessionCount),
                })}
              </span>
            </div>

            <dl className="grid grid-cols-1 gap-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">{t('admin.users.presence.currentStatus')}</dt>
                <dd>
                  <PresenceBadge status={effectiveStatus} />
                </dd>
              </div>
              <div className="flex items-start justify-between gap-2">
                <dt className="text-slate-500">{t('admin.users.presence.colLastSeen')}</dt>
                <dd className="text-right">
                  <span className="font-semibold text-slate-800 block">{lastSeenRelative}</span>
                  {lastSeenMs !== null && (
                    <span className="text-[11px] text-slate-500 block">
                      {formatDate(new Date(lastSeenMs).toISOString(), 'datetime')}
                    </span>
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">{t('admin.users.presence.lastActivity')}</dt>
                <dd className="font-semibold text-slate-700 text-right">
                  {lastActivityMs !== null
                    ? formatDate(new Date(lastActivityMs).toISOString(), 'datetime')
                    : t('admin.users.neverLoggedIn')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">{t('admin.users.colLastLogin')}</dt>
                <dd className="font-semibold text-slate-700 text-right">
                  {lastLoginMs !== null
                    ? formatDate(new Date(lastLoginMs).toISOString(), 'datetime')
                    : t('admin.users.neverLoggedIn')}
                </dd>
              </div>
              {(currentDevice || currentBrowser || currentOs) && (
                <div className="flex items-start justify-between gap-2">
                  <dt className="text-slate-500">{t('admin.users.presence.deviceInfo')}</dt>
                  <dd className="text-right font-semibold text-slate-700">
                    {[currentDevice, currentBrowser, currentOs].filter(Boolean).join(' · ')}
                  </dd>
                </div>
              )}
              {currentPath && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500">{t('admin.users.presence.currentPage')}</dt>
                  <dd className="font-mono text-[11px] text-slate-600 truncate max-w-[190px]" title={currentPath}>
                    {currentPath}
                  </dd>
                </div>
              )}
            </dl>

            {/* Active Sessions Breakdown */}
            <div className="pt-2.5 border-t border-slate-200/70 space-y-2">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                {t('admin.users.presence.sessionsListTitle')}
              </p>
              {!sessionsLoaded ? (
                <p className="text-xs text-slate-400 animate-pulse">{t('common.loading')}</p>
              ) : aggregated.liveSessions.length === 0 ? (
                <p className="text-xs text-slate-500 italic">{t('admin.users.presence.noActiveSessions')}</p>
              ) : (
                <ul className="space-y-2">
                  {aggregated.liveSessions.map((sess) => {
                    const Icon = DeviceIcon(sess.device);
                    const sessStatus = derivePresenceStatus(
                      {
                        state: sess.state,
                        lastHeartbeatAt: sess.lastHeartbeatAt,
                        lastActivityAt: sess.lastActivityAt,
                        lastSeenAt: sess.updatedAt,
                      },
                      nowMs
                    );
                    const startedMs = toMillis(sess.startedAt);
                    return (
                      <li
                        key={sess.sessionId}
                        className="bg-white rounded-xl border border-slate-200/80 p-2.5 flex items-start gap-2.5"
                      >
                        <div className="w-8 h-8 rounded-lg bg-[#083D91]/10 text-[#083D91] flex items-center justify-center shrink-0 mt-0.5">
                          <Icon size={15} />
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-800 truncate">
                              {[sess.device, sess.browser].filter(Boolean).join(' · ')}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-600 shrink-0">
                              <PresenceDot status={sessStatus} />
                              {t(`admin.users.presence.${sessStatus}`)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                            <Globe size={11} className="shrink-0 text-slate-400" />
                            <span>{sess.os}</span>
                            {sess.currentPath ? <span>· {sess.currentPath}</span> : null}
                          </p>
                          {startedMs !== null && (
                            <p className="text-[10px] text-slate-400">
                              {t('admin.users.presence.startedAt', {
                                time: formatDate(new Date(startedMs).toISOString(), 'datetime'),
                              })}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Account Info */}
          <div className="bg-slate-50 rounded-2xl border border-slate-200/80 divide-y divide-slate-200/70">
            <div className="px-4 py-2.5">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                {t('admin.users.drawerAccountInfo')}
              </p>
            </div>

            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0 flex items-center gap-2.5">
                <Mail size={15} className="text-slate-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    {t('admin.users.colEmail')}
                  </p>
                  <p className="text-xs font-semibold text-slate-800 break-all">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => copyText('email', user.email)}
                className="px-2 py-1 rounded-lg text-[11px] font-bold text-[#083D91] hover:bg-white border border-transparent hover:border-slate-200 inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedField === 'email' ? <Check size={12} /> : <Copy size={12} />}
                {copiedField === 'email' ? t('admin.users.copiedBtn') : t('admin.users.copyValue')}
              </button>
            </div>

            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0 flex items-center gap-2.5">
                <Phone size={15} className="text-slate-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    {t('admin.users.colPhone')}
                  </p>
                  <p className="text-xs font-semibold text-slate-800">
                    {user.phoneNumber || '—'}
                  </p>
                </div>
              </div>
              {user.phoneNumber && (
                <button
                  type="button"
                  onClick={() => copyText('phone', user.phoneNumber || '')}
                  className="px-2 py-1 rounded-lg text-[11px] font-bold text-[#083D91] hover:bg-white border border-transparent hover:border-slate-200 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedField === 'phone' ? <Check size={12} /> : <Copy size={12} />}
                  {copiedField === 'phone' ? t('admin.users.copiedBtn') : t('admin.users.copyValue')}
                </button>
              )}
            </div>

            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  {t('admin.users.drawerUserId')}
                </p>
                <p className="text-[11px] font-mono text-slate-600 break-all">{user.id}</p>
              </div>
              <button
                type="button"
                onClick={() => copyText('id', user.id)}
                className="px-2 py-1 rounded-lg text-[11px] font-bold text-[#083D91] hover:bg-white border border-transparent hover:border-slate-200 inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedField === 'id' ? <Check size={12} /> : <Copy size={12} />}
                {copiedField === 'id' ? t('admin.users.copiedBtn') : t('admin.users.copyValue')}
              </button>
            </div>
          </div>

          {/* Permissions */}
          <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-4 space-y-2.5">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              {t('admin.users.permissionsLabel')}
            </p>
            {user.role === 'super_admin' && (
              <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                <ShieldCheck size={14} /> {t('admin.users.fullAccess')}
              </p>
            )}
            {user.role === 'admin' && (
              <div className="space-y-1.5 text-xs text-slate-700">
                <p className="font-semibold">{t('admin.users.softRestoreAccess')}</p>
                {user.canManageUsers && (
                  <p className="text-teal-700 font-bold flex items-center gap-1.5">
                    <ShieldCheck size={13} /> {t('admin.users.adminUserAccessBadge')}
                  </p>
                )}
              </div>
            )}
            {user.role === 'content_manager' && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-700">
                  {user.canDelete ? t('admin.users.softDeleteAssigned') : t('common.edit')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {user.assignedModules && user.assignedModules.length > 0 ? (
                    user.assignedModules.map((mod) => (
                      <span
                        key={mod}
                        className="px-2 py-0.5 rounded-md bg-[#083D91]/10 text-[#083D91] text-[11px] font-bold"
                      >
                        {translateModuleLabel(language, mod)}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-slate-500">{t('common.all')}</span>
                  )}
                </div>
              </div>
            )}
            {user.role === 'editor' && (
              <p className="text-xs font-medium text-slate-700">
                {user.canDelete ? t('admin.users.softDeleteOwn') : t('common.edit')}
              </p>
            )}
            {user.role === 'user' && (
              <p className="text-xs text-slate-500">{t('admin.users.noAdminAccess')}</p>
            )}
          </div>

          {/* Security & Activity Timeline */}
          <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-4 space-y-3">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              {t('admin.users.drawerTimeline')}
            </p>
            <dl className="grid grid-cols-1 gap-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">{t('admin.users.colPasswordStatus')}</dt>
                <dd>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold',
                      passwordReady
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                        : 'bg-amber-50 text-amber-700 border-amber-200/80'
                    )}
                  >
                    {passwordReady ? <ShieldCheck size={11} /> : <KeyRound size={11} />}
                    {passwordReady ? t('admin.users.pwdCreated') : t('admin.users.pwdNotCreated')}
                  </span>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">{t('admin.users.colRegistered')}</dt>
                <dd className="font-semibold text-slate-700">
                  {formatDate(user.createdAt, 'datetime', '—')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">{t('admin.users.colLastLogin')}</dt>
                <dd className="font-semibold text-slate-700">
                  {user.lastLoginAt
                    ? formatDate(user.lastLoginAt, 'datetime')
                    : t('admin.users.neverLoggedIn')}
                </dd>
              </div>
              {user.passwordUpdatedAt && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500">{t('admin.users.drawerPasswordUpdatedAt')}</dt>
                  <dd className="font-semibold text-slate-700">
                    {formatDate(user.passwordUpdatedAt, 'datetime')}
                  </dd>
                </div>
              )}
              {user.setupInviteSentAt && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500">{t('admin.users.drawerInviteSentAt')}</dt>
                  <dd className="font-semibold text-slate-700">
                    {formatDate(user.setupInviteSentAt, 'datetime')}
                  </dd>
                </div>
              )}
              {user.linkedFromId && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500">{t('admin.users.drawerLinkedFrom')}</dt>
                  <dd className="font-mono text-[11px] text-slate-600 break-all">
                    {user.linkedFromId}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </div>

        {/* Footer Quick Actions */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 space-y-2.5">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
            {t('admin.users.drawerQuickActions')}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => onEdit(user)}
              className="min-h-[40px] px-3 py-2 rounded-xl bg-[#083D91] hover:bg-[#07366D] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              <Edit size={14} /> {t('common.edit')}
            </button>

            {!passwordReady && user.status === 'active' ? (
              <button
                type="button"
                disabled={!canEdit || inviting}
                onClick={() => onSendInvite(user)}
                className="min-h-[40px] px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Send size={14} />
                {inviting ? t('common.saving') : t('admin.users.resendInviteShort')}
              </button>
            ) : (
              <button
                type="button"
                disabled={!canEdit || resettingPassword || user.status === 'suspended'}
                onClick={() => onSendPasswordReset(user)}
                className="min-h-[40px] px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <KeyRound size={14} />
                {resettingPassword ? t('common.saving') : t('admin.users.resetPasswordBtn')}
              </button>
            )}

            <button
              type="button"
              disabled={!canEdit || isSelf || isPrimary}
              onClick={() => onToggleStatus(user)}
              className={cn(
                'min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer',
                user.status === 'active'
                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              )}
            >
              {user.status === 'active' ? <ShieldAlert size={14} /> : <CheckCircle2 size={14} />}
              {user.status === 'active' ? t('admin.users.suspend') : t('admin.users.activate')}
            </button>

            <button
              type="button"
              disabled={!canDelete || Boolean(protectionReason)}
              title={protectionReason || undefined}
              onClick={() => onDelete(user)}
              className="min-h-[40px] px-3 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200/70 text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 size={14} /> {t('common.delete')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
