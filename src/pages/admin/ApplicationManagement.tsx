import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  updateDoc,
} from 'firebase/firestore';
import {
  Building2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Mail,
  Phone,
  RefreshCw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { logActivity } from '@/src/lib/services';
import { ApplicationStatus, OpportunityApplication } from '@/src/types';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_META,
  buildStatusNotificationMessage,
  escapeCsvCell,
  isSafeDocumentUrl,
} from '@/src/lib/applications';
import { DeleteConfirmModal } from '@/src/components/admin/DeleteConfirmModal';
import { ActionFeedbackBanner, FeedbackState } from '@/src/components/admin/BulkActionBar';
import { useAdminAuth } from './AdminLayout';
import { extractErrorMessage, safeFormatDate } from '@/src/lib/utils';

export function ApplicationManagement() {
  const { userProfile, userRole } = useAdminAuth();
  const canDelete =
    userRole === 'super_admin' || (userRole === 'admin' && userProfile?.canDelete === true);

  const [applications, setApplications] = useState<OpportunityApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ApplicationStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedApp, setSelectedApp] = useState<OpportunityApplication | null>(null);
  const [statusDraft, setStatusDraft] = useState<ApplicationStatus>('submitted');
  const [notesDraft, setNotesDraft] = useState('');
  const [savingReview, setSavingReview] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<OpportunityApplication | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const fetchApplications = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDocs(collection(db, 'applications'));
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as OpportunityApplication))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setApplications(rows);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'applications');
      } catch {
        setFeedback({
          type: 'error',
          message: 'Unable to load applications right now. Please try again.',
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchApplications();
  }, [fetchApplications]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return applications.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        a.applicantName.toLowerCase().includes(q) ||
        a.applicantEmail.toLowerCase().includes(q) ||
        a.opportunityTitle.toLowerCase().includes(q) ||
        a.organization.toLowerCase().includes(q)
      );
    });
  }, [applications, categoryFilter, searchTerm, statusFilter]);

  const statusCounts = useMemo(() => {
    const map: Record<string, number> = { all: applications.length };
    APPLICATION_STATUSES.forEach((s) => {
      map[s] = 0;
    });
    applications.forEach((a) => {
      map[a.status] = (map[a.status] || 0) + 1;
    });
    return map;
  }, [applications]);

  const openReviewModal = (app: OpportunityApplication) => {
    setSelectedApp(app);
    setStatusDraft(app.status);
    setNotesDraft(app.adminNotes || '');
  };

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp) return;

    const statusChanged = statusDraft !== selectedApp.status;
    const cleanNotes = notesDraft.trim().slice(0, 2000);
    const nowIso = new Date().toISOString();

    setSavingReview(true);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'applications', selectedApp.id), {
        status: statusDraft,
        adminNotes: cleanNotes,
        updatedAt: nowIso,
      });

      if (statusChanged && selectedApp.applicantId) {
        const notif = buildStatusNotificationMessage(
          selectedApp.opportunityTitle,
          statusDraft,
          cleanNotes
        );
        await addDoc(collection(db, 'users', selectedApp.applicantId, 'notifications'), {
          title: notif.title,
          message: notif.message,
          type: 'application_update',
          read: false,
          link: '/applications',
          createdAt: nowIso,
        }).catch(() => {});
      }

      await logActivity(
        'applications',
        'edit',
        `Updated application for ${selectedApp.applicantName} (${selectedApp.opportunityTitle}) to ${statusDraft}`,
        selectedApp.id
      ).catch(() => {});

      setApplications((prev) =>
        prev.map((row) =>
          row.id === selectedApp.id
            ? { ...row, status: statusDraft, adminNotes: cleanNotes, updatedAt: nowIso }
            : row
        )
      );
      setSelectedApp(null);
      setFeedback({
        type: 'success',
        message: statusChanged
          ? `Application updated to ${APPLICATION_STATUS_META[statusDraft].label} and applicant notified.`
          : 'Application notes saved successfully.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: extractErrorMessage(err, 'Failed to update application. Please try again.'),
      });
    } finally {
      setSavingReview(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    await deleteDoc(doc(db, 'applications', deleteTarget.id));
    await logActivity(
      'applications',
      'delete',
      `Deleted application by ${deleteTarget.applicantName} for ${deleteTarget.opportunityTitle}`,
      deleteTarget.id
    ).catch(() => {});
    setApplications((prev) => prev.filter((a) => a.id !== deleteTarget.id));
    setFeedback({
      type: 'success',
      message: `Deleted application from "${deleteTarget.applicantName}".`,
    });
  };

  const handleExportCsv = () => {
    const headers = [
      'Application ID',
      'Applicant Name',
      'Applicant Email',
      'Applicant Phone',
      'Opportunity',
      'Organization',
      'Category',
      'Status',
      'Admin Notes',
      'Submitted At',
      'Document URL',
    ];
    const rows = filtered.map((a) =>
      [
        escapeCsvCell(a.id),
        escapeCsvCell(a.applicantName),
        escapeCsvCell(a.applicantEmail),
        escapeCsvCell(a.applicantPhone || ''),
        escapeCsvCell(a.opportunityTitle),
        escapeCsvCell(a.organization),
        escapeCsvCell(a.category),
        escapeCsvCell(a.status),
        escapeCsvCell(a.adminNotes || ''),
        escapeCsvCell(a.createdAt),
        escapeCsvCell(a.cvUrl || ''),
      ].join(',')
    );
    const csv = [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `umwezi-applications-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#102B4E]">Applications</h1>
          <p className="text-sm text-slate-500 mt-1">
            Review submitted applications, update review status, and notify applicants automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={fetchApplications}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            <Download size={14} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {(['all', 'submitted', 'under_review', 'shortlisted', 'accepted', 'rejected'] as const).map(
          (key) => {
            const label = key === 'all' ? 'All Total' : APPLICATION_STATUS_META[key].label;
            const active = statusFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-[#083D91] border-[#083D91] text-white shadow-sm'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-[#083D91]/40'
                }`}
              >
                <div className={`text-[11px] font-bold ${active ? 'text-white/80' : 'text-slate-500'}`}>
                  {label}
                </div>
                <div className="text-xl font-extrabold mt-0.5 tabular-nums">
                  {statusCounts[key] || 0}
                </div>
              </button>
            );
          }
        )}
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by applicant, email, opportunity, or organization..."
            className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:bg-white focus:border-[#083D91]"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium focus:outline-none focus:border-[#083D91]"
        >
          <option value="all">All Categories</option>
          <option value="Jobs">Jobs</option>
          <option value="Scholarships">Scholarships</option>
          <option value="Tenders">Tenders</option>
          <option value="Others">Others</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | ApplicationStatus)}
          className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium focus:outline-none focus:border-[#083D91]"
        >
          <option value="all">All Statuses</option>
          {APPLICATION_STATUSES.map((st) => (
            <option key={st} value={st}>
              {APPLICATION_STATUS_META[st].label}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 flex items-center justify-center">
            <div className="animate-spin w-8 h-8 border-4 border-[#083D91] border-t-transparent rounded-full" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Send size={28} className="mx-auto text-slate-300" />
            <h2 className="text-base font-bold text-[#102B4E]">No applications found</h2>
            <p className="text-xs text-slate-500">
              {applications.length === 0
                ? 'Submitted applications from users will appear here automatically.'
                : 'Try adjusting your search or filter selections.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-3.5">Applicant</th>
                  <th className="px-5 py-3.5">Opportunity</th>
                  <th className="px-5 py-3.5">Category</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Submitted</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((app) => {
                  const meta = APPLICATION_STATUS_META[app.status] || APPLICATION_STATUS_META.submitted;
                  return (
                    <tr key={app.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5 min-w-[200px]">
                        <div className="font-bold text-[#102B4E]">{app.applicantName}</div>
                        <div className="text-xs text-slate-500">{app.applicantEmail}</div>
                      </td>
                      <td className="px-5 py-3.5 min-w-[220px]">
                        <div className="font-semibold text-slate-800 line-clamp-1">
                          {app.opportunityTitle}
                        </div>
                        <div className="text-xs text-slate-500">{app.organization}</div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                          {app.category}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex text-xs font-bold px-2.5 py-1 rounded-full border ${meta.bg} ${meta.text} ${meta.border}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                        {safeFormatDate(app.createdAt, 'MMM d, yyyy', '—')}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openReviewModal(app)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] text-xs font-bold cursor-pointer"
                          >
                            <Eye size={13} />
                            <span>Review</span>
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(app)}
                              aria-label={`Delete application from ${app.applicantName}`}
                              className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Review Drawer / Modal */}
      {selectedApp && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!savingReview) setSelectedApp(null);
          }}
        >
          <div
            className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold text-[#102B4E]">
                  {selectedApp.applicantName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {selectedApp.opportunityTitle} · {selectedApp.organization}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                disabled={savingReview}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveReview} className="p-6 space-y-5 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <Mail size={14} className="text-[#083D91] shrink-0" />
                  <a href={`mailto:${selectedApp.applicantEmail}`} className="text-slate-700 font-semibold hover:underline truncate">
                    {selectedApp.applicantEmail}
                  </a>
                </div>
                <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <Phone size={14} className="text-[#083D91] shrink-0" />
                  <span className="text-slate-700 font-semibold">
                    {selectedApp.applicantPhone || 'No phone provided'}
                  </span>
                </div>
                <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-50 border border-slate-100 sm:col-span-2">
                  <Building2 size={14} className="text-[#083D91] shrink-0" />
                  <span className="text-slate-700 font-medium">
                    Submitted {safeFormatDate(selectedApp.createdAt, 'MMM d, yyyy HH:mm', '—')}
                  </span>
                </div>
              </div>

              {selectedApp.coverNote && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Cover Note
                  </h3>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700 whitespace-pre-line">
                    {selectedApp.coverNote}
                  </div>
                </div>
              )}

              {selectedApp.cvUrl && isSafeDocumentUrl(selectedApp.cvUrl) && (
                <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#EAF2FF] border border-[#DCE5F2]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText size={18} className="text-[#083D91] shrink-0" />
                    <span className="text-xs font-bold text-[#0F2B5B] truncate">
                      {selectedApp.cvName || 'Supporting Document'}
                    </span>
                  </div>
                  <a
                    href={
                      selectedApp.cvUrl.includes('/api/media/')
                        ? `${selectedApp.cvUrl}?download=1`
                        : selectedApp.cvUrl
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#083D91] text-white text-xs font-bold shrink-0"
                  >
                    <ExternalLink size={12} />
                    <span>Open</span>
                  </a>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="review-status" className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    Application Status
                  </label>
                  <select
                    id="review-status"
                    value={statusDraft}
                    onChange={(e) => setStatusDraft(e.target.value as ApplicationStatus)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:border-[#083D91]"
                  >
                    {APPLICATION_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {APPLICATION_STATUS_META[st].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="review-notes" className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    Reviewer Note (Visible to applicant)
                  </label>
                  <textarea
                    id="review-notes"
                    rows={3}
                    maxLength={2000}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Add feedback or next-step instructions..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#083D91]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={savingReview}
                  onClick={() => setSelectedApp(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingReview}
                  className="px-6 py-2.5 rounded-xl bg-[#0D8A4E] hover:bg-[#0A703F] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingReview ? 'Saving...' : 'Save & Notify Applicant'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Application?"
        itemName={deleteTarget ? `${deleteTarget.applicantName} — ${deleteTarget.opportunityTitle}` : undefined}
        description="This will permanently delete this application record. This action cannot be undone."
        confirmLabel="Delete Application"
        showReasonInput={false}
      />
    </div>
  );
}
