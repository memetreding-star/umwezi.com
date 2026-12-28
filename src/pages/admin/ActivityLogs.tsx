import React from 'react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { collection, getDocs, query, orderBy, limit, deleteDoc, doc } from 'firebase/firestore';
import { format, subDays } from 'date-fns';
import { Search, Shield, User, Clock, Terminal, Trash2, Download, ShieldAlert } from 'lucide-react';
import { cn, extractErrorMessage } from '../../lib/utils';
import { ActivityLog } from '../../types';
import { useAdminAuth } from './AdminLayout';
import { canPurgeSystemHistory } from '../../lib/permissions';
import { logActivity } from '../../lib/services';
import { DeleteConfirmModal } from '../../components/admin/DeleteConfirmModal';
import { ActionFeedbackBanner, FeedbackState } from '../../components/admin/BulkActionBar';
import * as XLSX from 'xlsx';
import { useLanguage } from '../../lib/LanguageContext';
import { translateModuleLabel } from '../../lib/i18n';

export function ActivityLogs() {
  const { userProfile } = useAdminAuth();
  const { t, language, formatDate, formatNumber } = useLanguage();
  const [logs, setLogs] = React.useState<ActivityLog[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [searchTerm, setSearchTerm] = React.useState('');
  const [actionFilter, setActionFilter] = React.useState<'all'| 'deletions'>('all');
  const [retentionDays, setRetentionDays] = React.useState<number>(90);
  const [purgeOpen, setPurgeOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState<FeedbackState | null>(null);

  const isSuperAdmin = canPurgeSystemHistory(userProfile);

  const getActionLabel = (rawAction?: string) => {
    switch (rawAction) {
      case 'create': return t('admin.logs.action.create');
      case 'edit': return t('admin.logs.action.edit');
      case 'publish': return t('admin.logs.action.publish');
      case 'delete': return t('admin.logs.action.delete');
      case 'soft_delete': return t('admin.logs.action.soft_delete');
      case 'permanent_delete': return t('admin.logs.action.permanent_delete');
      case 'bulk_delete': return t('admin.logs.action.bulk_delete');
      case 'empty_trash': return t('admin.logs.action.empty_trash');
      case 'purge': return t('admin.logs.action.purge');
      case 'restore': return t('admin.logs.action.restore');
      case 'login': return t('admin.logs.action.login');
      case 'logout': return t('admin.logs.action.logout');
      case 'export': return t('admin.logs.action.export');
      default: return (rawAction || '').replace(/_/g, ' ');
    }
  };

  const fetchLogs = async () => {
    setLoading(true);
    try {
      let snap;
      try {
        const q = query(collection(db, 'activityLogs'), orderBy('timestamp', 'desc'), limit(200));
        snap = await getDocs(q);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'activityLogs');
      }
      setLogs(snap.docs.map(d => ({ id: d.id, ...d.data() } as ActivityLog)));
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({ type: 'error', resolveMessage: ({ t: tr }) => raw || tr('admin.logs.loadErr') });
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    fetchLogs();
  }, []);

  const getActionColor = (action: string) => {
    switch (action) {
      case 'create': return 'text-emerald-600 bg-emerald-50';
      case 'restore': return 'text-teal-600 bg-teal-50';
      case 'delete':
      case 'permanent_delete':
      case 'bulk_delete':
      case 'empty_trash':
      case 'purge':
        return 'text-red-600 bg-red-50';
      case 'edit': return 'text-amber-600 bg-amber-50';
      case 'login': return 'text-blue-600 bg-blue-50';
      default: return 'text-slate-600 bg-slate-50';
    }
  };

  const filteredLogs = logs.filter(l => {
    const matchesSearch =
      (l.adminName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (l.details || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (l.recordTitle || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (l.module || '').toLowerCase().includes(searchTerm.toLowerCase());
    if (actionFilter === 'deletions') {
      return matchesSearch && ['delete', 'soft_delete', 'permanent_delete', 'bulk_delete', 'empty_trash', 'purge', 'restore'].includes(l.action);
    }
    return matchesSearch;
  });

  const exportArchive = () => {
    const ws = XLSX.utils.json_to_sheet(filteredLogs.map(l => ({
      [t('admin.logs.colTimestamp')]: l.timestamp,
      [t('admin.logs.colAdminId')]: l.adminId,
      [t('admin.logs.colAdminName')]: l.adminName,
      [t('admin.logs.colModule')]: translateModuleLabel(language, l.module),
      [t('admin.logs.colAction')]: getActionLabel(l.action),
      [t('admin.logs.colDeletionType')]: l.deletionType ? getActionLabel(l.deletionType) : '',
      [t('admin.logs.colRecordType')]: l.recordType ? translateModuleLabel(language, l.recordType) : '',
      [t('admin.logs.colRecordId')]: l.targetId || '',
      [t('admin.logs.colRecordTitle')]: l.recordTitle || '',
      [t('admin.logs.colReason')]: l.reason || '',
      [t('admin.logs.colDetails')]: l.details || '',
    })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, t('admin.logs.excelSheet'));
    XLSX.writeFile(wb, `Admin_Audit_Archive_${format(new Date(), 'yyyyMMdd')}.xlsx`);
  };

  const handleRetentionPurge = async (reason?: string) => {
    try {
      const snap = await getDocs(collection(db, 'activityLogs'));
      const cutoff = subDays(new Date(), retentionDays);
      const oldDocs = snap.docs.filter(d => {
        const ts = d.data().timestamp;
        return ts && new Date(ts) < cutoff;
      });

      let deleted = 0;
      for (const d of oldDocs) {
        try {
          await deleteDoc(doc(db, 'activityLogs', d.id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `activityLogs/${d.id}`);
        }
        deleted++;
      }

      await logActivity('settings', 'purge', `Permanently purged ${deleted} audit log(s) older than ${retentionDays} days`, null, {
        recordType: 'activityLogs',
        recordTitle: `${deleted} old audit logs`,
        deletionType: 'purge',
        reason,
      });

      setFeedback({
        type: 'success',
        resolveMessage: ({ t: tr, formatNumber: fn }) =>
          tr('admin.logs.purgedLogsMsg', { count: fn(deleted), days: fn(retentionDays) }),
      });
      await fetchLogs();
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({ type: 'error', resolveMessage: ({ t: tr }) => raw || tr('admin.logs.purgePermFail') });
      throw new Error(raw || t('admin.logs.purgePermFail'));
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#102B4E]">{t('admin.logs.title')}</h1>
          <p className="text-sm sm:text-base text-slate-500 mt-1">{t('admin.logs.subtitle')}</p>
        </div>
        <button
          onClick={exportArchive}
          className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-2 shadow-sm">
          <Download size={16} /> {t('admin.logs.exportArchive')}
        </button>
      </div>

      <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Super Admin Log Retention Controls */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-100 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3 text-xs text-slate-600">
          <ShieldAlert size={18} className="text-[#083D91] flex-shrink-0 mt-0.5 sm:mt-0"/>
          <span>
            {t('admin.logs.immutableNote')}{' '}
            {isSuperAdmin ? t('admin.logs.superAdminEnabled') : t('admin.logs.readOnlyView')}
          </span>
        </div>
        {isSuperAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={retentionDays}
              onChange={e => setRetentionDays(Number(e.target.value))}
              className="min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold">
              <option value={30}>{t('admin.reports.older30')}</option>
              <option value={90}>{t('admin.reports.older90')}</option>
              <option value={180}>{t('admin.reports.older180')}</option>
            </select>
            <button
              onClick={() => setPurgeOpen(true)}
              className="min-h-[40px] px-4 py-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl text-xs font-bold flex items-center gap-1.5">
              <Trash2 size={14} /> {t('admin.logs.purgeArchived')}
            </button>
          </div>
        )}
      </div>

      <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            type="text" placeholder={t('admin.logs.searchPlaceholder')} className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none" value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setActionFilter('all')}
            className={cn("min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold", actionFilter === 'all'? "bg-[#083D91] text-white": "bg-slate-50 text-slate-500")}
          >
            {t('admin.logs.allEvents')}
          </button>
          <button
            onClick={() => setActionFilter('deletions')}
            className={cn("min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold", actionFilter === 'deletions'? "bg-red-600 text-white": "bg-slate-50 text-slate-500")}
          >
            {t('admin.logs.deletionsRestores')}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
          {[1, 2, 3, 4, 5].map(n => (
            <div key={n} className="p-4 flex items-center gap-4 animate-pulse">
              <div className="w-8 h-8 rounded-lg bg-slate-100 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-56 bg-slate-200 rounded" />
                <div className="h-3 w-72 bg-slate-100 rounded" />
              </div>
              <div className="h-4 w-28 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="bg-white p-12 sm:p-20 rounded-2xl border border-slate-200/80 text-center text-slate-400 italic">
          {t('admin.logs.empty')}
        </div>
      ) : (
        <>
          {/* Mobile List */}
          <div className="md:hidden bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
            {filteredLogs.map((log) => (
              <div key={log.id} className="p-4 flex items-start gap-3 hover:bg-slate-50/70 transition-colors">
                <div className={cn('p-2 rounded-lg flex-shrink-0 mt-0.5', getActionColor(log.action))}>
                  <Terminal size={15} />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-[#102B4E] break-all">{log.adminName || log.adminId}</span>
                    <span className={cn('text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded', getActionColor(log.action))}>
                      {getActionLabel(log.deletionType || log.action)}
                    </span>
                  </div>
                  {log.recordTitle && (
                    <p className="text-xs font-semibold text-slate-700 break-words">{log.recordTitle}</p>
                  )}
                  <p className="text-xs text-slate-600 break-words">{log.details}</p>
                  {log.reason && (
                    <p className="text-[11px] text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg inline-block break-words">
                      <strong>{t('admin.logs.reasonLabel')}</strong> {log.reason}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-400 tabular-nums pt-0.5">
                    <span className="font-semibold text-slate-500">{translateModuleLabel(language, log.recordType || log.module)}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1"><Clock size={11} /> {formatDate(log.timestamp, 'datetime')}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Tablet & Desktop Table List */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[820px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3.5 pl-5 pr-3">{t('admin.logs.colAction')}</th>
                    <th className="py-3.5 px-3">{t('admin.logs.colAdminName')}</th>
                    <th className="py-3.5 px-3">{t('admin.logs.colModule')}</th>
                    <th className="py-3.5 px-3">{t('admin.logs.colDetails')}</th>
                    <th className="py-3.5 pl-3 pr-5 text-right">{t('admin.logs.colTimestamp')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70 transition-colors align-top">
                      <td className="py-3.5 pl-5 pr-3 whitespace-nowrap">
                        <span className={cn('inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-md', getActionColor(log.action))}>
                          <Terminal size={12} />
                          {getActionLabel(log.deletionType || log.action)}
                        </span>
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="font-bold text-[#102B4E] text-xs break-all">{log.adminName || log.adminId}</div>
                        <div className="text-[11px] text-slate-400 font-mono truncate max-w-[160px] flex items-center gap-1 mt-0.5">
                          <User size={10} className="shrink-0" /> {log.adminId}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-[11px] font-bold">
                          <Shield size={11} /> {translateModuleLabel(language, log.recordType || log.module)}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 max-w-[380px]">
                        {log.recordTitle && (
                          <p className="text-xs font-bold text-[#102B4E] truncate">{log.recordTitle}</p>
                        )}
                        <p className="text-xs text-slate-600 break-words">{log.details}</p>
                        {log.reason && (
                          <p className="text-[11px] text-amber-700 bg-amber-50 px-2.5 py-1 rounded mt-1 inline-block break-words">
                            <strong>{t('admin.logs.reasonLabel')}</strong> {log.reason}
                          </p>
                        )}
                        {log.targetId && (
                          <p className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">
                            {t('admin.logs.recordIdLabel', { id: log.targetId })}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDate(log.timestamp, 'datetime')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <DeleteConfirmModal
        isOpen={purgeOpen}
        onClose={() => setPurgeOpen(false)}
        onConfirm={handleRetentionPurge}
        title={t('admin.logs.modalPurgeTitle', { days: formatNumber(retentionDays) })}
        description={t('admin.logs.modalPurgeDesc')} confirmLabel={t('admin.logs.purgeArchived')}
        requireTypeDelete
        reasonRequired
      />
    </div>
  );
}
