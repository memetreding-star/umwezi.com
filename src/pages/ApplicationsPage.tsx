import React, { useEffect, useMemo, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { collection, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import {
  ArrowRight,
  Briefcase,
  Building2,
  ExternalLink,
  FileText,
  LogIn,
  RotateCcw,
  Send,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useUserAuth } from '@/src/lib/UserAuthContext';
import { ApplicationStatus, OpportunityApplication } from '@/src/types';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_META,
  canWithdrawApplication,
  isSafeDocumentUrl,
} from '@/src/lib/applications';
import { getOpportunityRoutePath } from '@/src/lib/publicData';
import { ActionFeedbackBanner, FeedbackState } from '@/src/components/admin/BulkActionBar';
import { safeFormatDate } from '@/src/lib/utils';

export function ApplicationsPage() {
  const navigate = useNavigate();
  const { user, profile, authReady } = useUserAuth();
  const [applications, setApplications] = useState<OpportunityApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | ApplicationStatus>('all');
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  useEffect(() => {
    if (!authReady) return;
    if (!user || !user.emailVerified || profile?.status !== 'active') {
      setApplications([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const q = query(collection(db, 'applications'), where('applicantId', '==', user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as OpportunityApplication))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setApplications(items);
        setLoading(false);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'applications');
        } catch {
          setFeedback({
            type: 'error',
            message: 'Unable to load your applications right now. Please refresh and try again.',
          });
        }
        setLoading(false);
      }
    );

    return () => unsub();
  }, [authReady, profile?.status, user]);

  const filteredApps = useMemo(() => {
    if (statusFilter === 'all') return applications;
    return applications.filter((a) => a.status === statusFilter);
  }, [applications, statusFilter]);

  const handleWithdraw = async (app: OpportunityApplication) => {
    if (!canWithdrawApplication(app.status)) return;
    setWithdrawingId(app.id);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'applications', app.id), {
        status: 'withdrawn',
        updatedAt: new Date().toISOString(),
      });
      setFeedback({
        type: 'success',
        message: `Withdrew your application for "${app.opportunityTitle}".`,
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `applications/${app.id}`);
      } catch {
        setFeedback({
          type: 'error',
          message: 'Could not withdraw this application. Please try again.',
        });
      }
    } finally {
      setWithdrawingId(null);
    }
  };

  if (!authReady) {
    return (
      <div className="bg-[#F4F7FC] min-h-[70vh] flex items-center justify-center px-4">
        <div className="animate-spin w-10 h-10 border-4 border-[#083D91] border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="bg-[#F4F7FC] min-h-[75vh] flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full bg-white rounded-2xl border border-[#DCE5F2] shadow-sm p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center mx-auto">
            <Send size={26} />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-extrabold text-[#0F2B5B]">My Applications</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sign in or create a free account to submit applications on Umwezi and track review updates in real time.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={() => navigate('/login?redirect=%2Fapplications')}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-sm font-bold transition-colors cursor-pointer"
            >
              <LogIn size={16} />
              <span>Login</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/signup?redirect=%2Fapplications')}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] text-sm font-bold border border-[#DCE5F2] transition-colors cursor-pointer"
            >
              <span>Sign Up</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user.emailVerified || profile?.status !== 'active') {
    return (
      <div className="bg-[#F4F7FC] min-h-[75vh] flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full bg-white rounded-2xl border border-[#DCE5F2] shadow-sm p-8 text-center space-y-4">
          <h1 className="text-xl font-extrabold text-[#0F2B5B]">Verify your account first</h1>
          <p className="text-sm text-slate-600">
            Please verify your email address in your profile to access and submit applications.
          </p>
          <NavLink
            to="/profile"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#083D91] text-white text-sm font-bold hover:bg-[#062E6E]"
          >
            Go to My Profile
          </NavLink>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#F4F7FC] min-h-screen py-10 sm:py-12 px-4 sm:px-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white rounded-2xl border border-[#DCE5F2] p-5 sm:p-6 shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center shrink-0">
              <Briefcase size={22} />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F2B5B]">
                My Applications
              </h1>
              <p className="text-xs sm:text-sm text-slate-500">
                {applications.length} {applications.length === 1 ? 'application' : 'applications'} submitted through your account
              </p>
            </div>
          </div>

          <NavLink
            to="/opportunities"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-xs sm:text-sm font-bold transition-colors self-start sm:self-auto"
          >
            <span>Browse Opportunities</span>
            <ArrowRight size={15} />
          </NavLink>
        </div>

        <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

        {/* Status filter bar */}
        {applications.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-[#083D91] text-white border-[#083D91]'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              All ({applications.length})
            </button>
            {APPLICATION_STATUSES.map((st) => {
              const count = applications.filter((a) => a.status === st).length;
              if (count === 0) return null;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
                    statusFilter === st
                      ? 'bg-[#083D91] text-white border-[#083D91]'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {APPLICATION_STATUS_META[st].label} ({count})
                </button>
              );
            })}
          </div>
        )}

        {loading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-32 rounded-2xl bg-white border border-[#DCE5F2] animate-pulse" />
            ))}
          </div>
        ) : filteredApps.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#DCE5F2] p-12 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center mx-auto">
              <Send size={24} />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="text-lg font-extrabold text-[#0F2B5B]">
                {applications.length === 0 ? 'No applications yet' : 'No applications match this filter'}
              </h2>
              <p className="text-sm text-slate-500">
                {applications.length === 0
                  ? 'When you apply to a job, scholarship, or tender on Umwezi, your submissions and status updates appear here.'
                  : 'Try selecting another status filter to view your other submissions.'}
              </p>
            </div>
            {applications.length === 0 && (
              <NavLink
                to="/opportunities"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-sm font-bold"
              >
                <span>Explore Opportunities</span>
                <ArrowRight size={15} />
              </NavLink>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {filteredApps.map((app) => {
              const meta = APPLICATION_STATUS_META[app.status] || APPLICATION_STATUS_META.submitted;
              const detailRoute = getOpportunityRoutePath({
                category: app.category,
                slug: app.opportunitySlug,
              });
              const safeCv = app.cvUrl && isSafeDocumentUrl(app.cvUrl) ? app.cvUrl : '';

              return (
                <div
                  key={app.id}
                  className="bg-white rounded-2xl border border-[#DCE5F2] p-5 sm:p-6 shadow-xs space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-teal-700 bg-teal-50 px-2.5 py-0.5 rounded-full">
                          {app.category}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${meta.bg} ${meta.text} ${meta.border}`}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <NavLink
                        to={detailRoute}
                        className="block text-base sm:text-lg font-extrabold text-[#0F2B5B] hover:text-[#083D91] transition-colors"
                      >
                        {app.opportunityTitle}
                      </NavLink>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Building2 size={13} />
                          {app.organization}
                        </span>
                        <span>Applied {safeFormatDate(app.createdAt, 'MMM d, yyyy', 'Recently')}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <NavLink
                        to={detailRoute}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DCE5F2] text-[#083D91] hover:bg-[#EAF2FF] text-xs font-bold transition-colors"
                      >
                        <ExternalLink size={13} />
                        <span>View Listing</span>
                      </NavLink>
                      {canWithdrawApplication(app.status) && (
                        <button
                          type="button"
                          disabled={withdrawingId === app.id}
                          onClick={() => handleWithdraw(app)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw size={13} />
                          <span>{withdrawingId === app.id ? 'Withdrawing...' : 'Withdraw'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {app.coverNote && (
                    <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-100 text-xs sm:text-sm text-slate-700 whitespace-pre-line">
                      {app.coverNote}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    {safeCv && (
                      <a
                        href={safeCv.includes('/api/media/') ? `${safeCv}?download=1` : safeCv}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-bold text-[#083D91] hover:underline"
                      >
                        <FileText size={14} />
                        <span>{app.cvName || 'View Attached Document'}</span>
                      </a>
                    )}
                    {app.adminNotes && (
                      <div className="w-full p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                        <strong className="font-bold">Reviewer Note:</strong> {app.adminNotes}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
