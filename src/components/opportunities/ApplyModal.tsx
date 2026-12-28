import React, { useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  LogIn,
  Paperclip,
  Send,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { addDoc, collection } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useUserAuth } from '@/src/lib/UserAuthContext';
import { Opportunity } from '@/src/types';
import {
  buildApplicationPayload,
  validateApplicationDraft,
} from '@/src/lib/applications';
import {
  DOCUMENT_ACCEPT,
  formatFileSize,
  uploadMediaFile,
  validateUploadFile,
} from '@/src/lib/mediaUpload';
import { trackOpportunityAnalytics } from '@/src/lib/opportunityUtils';
import { extractErrorMessage } from '@/src/lib/utils';

interface ApplyModalProps {
  isOpen: boolean;
  onClose: () => void;
  opportunity: Opportunity;
  alreadyApplied?: boolean;
  onSubmitted?: () => void;
}

export function ApplyModal({
  isOpen,
  onClose,
  opportunity,
  alreadyApplied = false,
  onSubmitted,
}: ApplyModalProps) {
  const { user, profile } = useUserAuth();
  const [applicantName, setApplicantName] = useState('');
  const [applicantEmail, setApplicantEmail] = useState('');
  const [applicantPhone, setApplicantPhone] = useState('');
  const [coverNote, setCoverNote] = useState('');
  const [cvUrl, setCvUrl] = useState('');
  const [cvName, setCvName] = useState('');
  const [cvSize, setCvSize] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setApplicantName(profile?.displayName || user?.displayName || '');
    setApplicantEmail(profile?.email || user?.email || '');
    setApplicantPhone(profile?.phoneNumber || '');
    setCoverNote('');
    setCvUrl('');
    setCvName('');
    setCvSize(null);
    setErrorMsg(null);
    setSubmittedSuccess(false);
  }, [isOpen, profile?.displayName, profile?.email, profile?.phoneNumber, user?.displayName, user?.email]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && !uploading) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, submitting, uploading]);

  if (!isOpen) return null;

  const isEligibleUser = Boolean(user && user.emailVerified && profile?.status === 'active');
  const redirectTarget =
    typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : '/';

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;

    const validationErr = validateUploadFile(file, 'document');
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    setErrorMsg(null);
    setUploading(true);
    setUploadProgress(5);
    try {
      const uploaded = await uploadMediaFile({
        file,
        kind: 'document',
        registerMedia: false,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setCvUrl(uploaded.url);
      setCvName(uploaded.name || file.name);
      setCvSize(uploaded.size || file.size);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err, 'Failed to upload document. Please try again.'));
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isEligibleUser || alreadyApplied) return;

    const validationErr = validateApplicationDraft({
      applicantName,
      applicantEmail,
      applicantPhone,
      coverNote,
      cvUrl,
      cvName,
    });
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const payload = buildApplicationPayload(opportunity, user.uid, {
        applicantName,
        applicantEmail,
        applicantPhone,
        coverNote,
        cvUrl,
        cvName,
      });

      try {
        await addDoc(collection(db, 'applications'), payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'applications');
      }

      trackOpportunityAnalytics({
        type: 'apply_now',
        opp: opportunity,
        source: 'umwezi_inline_apply',
      });

      setSubmittedSuccess(true);
      onSubmitted?.();
    } catch (err) {
      setErrorMsg(extractErrorMessage(err, 'Could not submit your application. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apply-modal-title"
      onClick={() => {
        if (!submitting && !uploading) onClose();
      }}
    >
      <div
        className="w-full max-w-xl bg-white rounded-2xl border border-[#DCE5F2] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-3 bg-[#F8FAFC]">
          <div className="min-w-0">
            <h2 id="apply-modal-title" className="text-lg font-extrabold text-[#0F2B5B]">
              Apply on Umwezi
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">{opportunity.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting || uploading}
            aria-label="Close application form"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto">
          {!user ? (
            <div className="text-center py-4 space-y-5">
              <div className="w-14 h-14 rounded-2xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center mx-auto">
                <Send size={24} />
              </div>
              <div className="space-y-2 max-w-sm mx-auto">
                <h3 className="text-lg font-extrabold text-[#0F2B5B]">Sign in to apply</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Create a free Umwezi account or sign in to submit your application and track status updates directly from your dashboard.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <NavLink
                  to={`/login?redirect=${encodeURIComponent(redirectTarget)}`}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-sm font-bold transition-colors"
                >
                  <LogIn size={16} />
                  <span>Log In</span>
                </NavLink>
                <NavLink
                  to={`/signup?redirect=${encodeURIComponent(redirectTarget)}`}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] border border-[#DCE5F2] text-sm font-bold transition-colors"
                >
                  <UserPlus size={16} />
                  <span>Create Account</span>
                </NavLink>
              </div>
            </div>
          ) : !isEligibleUser ? (
            <div className="text-center py-4 space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                <AlertCircle size={26} />
              </div>
              <div className="space-y-1.5 max-w-sm mx-auto">
                <h3 className="text-lg font-extrabold text-[#0F2B5B]">Account verification required</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Please verify your email address and make sure your account is active before submitting applications.
                </p>
              </div>
              <NavLink
                to="/profile"
                onClick={onClose}
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#083D91] text-white text-sm font-bold hover:bg-[#062E6E]"
              >
                Go to My Profile
              </NavLink>
            </div>
          ) : submittedSuccess ? (
            <div className="text-center py-4 space-y-5">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 size={28} />
              </div>
              <div className="space-y-2 max-w-sm mx-auto">
                <h3 className="text-xl font-extrabold text-[#0F2B5B]">Application Submitted</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Your application for <strong>{opportunity.title}</strong> has been received. You will be notified as soon as its review status changes.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3 justify-center pt-1">
                <NavLink
                  to="/applications"
                  onClick={onClose}
                  className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-sm font-bold"
                >
                  Track My Applications
                </NavLink>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          ) : alreadyApplied ? (
            <div className="text-center py-4 space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center mx-auto">
                <CheckCircle2 size={26} />
              </div>
              <div className="space-y-1.5 max-w-sm mx-auto">
                <h3 className="text-lg font-extrabold text-[#0F2B5B]">Already Applied</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  You already have an active application for this opportunity. You can check its status or withdraw it from My Applications.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3 justify-center pt-1">
                <NavLink
                  to="/applications"
                  onClick={onClose}
                  className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#083D91] text-white text-sm font-bold hover:bg-[#062E6E]"
                >
                  View My Applications
                </NavLink>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {errorMsg && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm font-medium flex items-start gap-2"
                >
                  <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="apply-name" className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    Full Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="apply-name"
                    type="text"
                    required
                    maxLength={150}
                    value={applicantName}
                    onChange={(e) => setApplicantName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#083D91] focus:ring-2 focus:ring-[#083D91]/15"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="apply-email" className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    Email <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="apply-email"
                    type="email"
                    required
                    maxLength={150}
                    value={applicantEmail}
                    onChange={(e) => setApplicantEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#083D91] focus:ring-2 focus:ring-[#083D91]/15"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="apply-phone" className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    Phone Number
                  </label>
                  <input
                    id="apply-phone"
                    type="tel"
                    maxLength={40}
                    value={applicantPhone}
                    onChange={(e) => setApplicantPhone(e.target.value)}
                    placeholder="+250788123456"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#083D91] focus:ring-2 focus:ring-[#083D91]/15"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="apply-cover" className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Cover Note / Message
                </label>
                <textarea
                  id="apply-cover"
                  rows={4}
                  maxLength={5000}
                  value={coverNote}
                  onChange={(e) => setCoverNote(e.target.value)}
                  placeholder="Briefly describe your experience, motivation, or relevant qualifications..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#083D91] focus:ring-2 focus:ring-[#083D91]/15 resize-y"
                />
                <div className="text-[11px] text-slate-400 text-right">
                  {coverNote.length}/5000
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                  CV / Supporting Document (Optional)
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={DOCUMENT_ACCEPT}
                  onChange={handleFileSelected}
                  className="hidden"
                />
                {cvUrl ? (
                  <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F4F7FC] border border-[#DCE5F2]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText size={18} className="text-[#083D91] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0F2B5B] truncate">{cvName || 'Attached Document'}</p>
                        {cvSize ? (
                          <p className="text-[11px] text-slate-500">{formatFileSize(cvSize)}</p>
                        ) : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCvUrl('');
                        setCvName('');
                        setCvSize(null);
                      }}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                      aria-label="Remove attached document"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full min-h-[52px] px-4 py-3 rounded-xl border border-dashed border-[#083D91]/40 bg-[#F8FAFC] hover:bg-[#EAF2FF]/60 text-[#083D91] text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <Paperclip size={16} />
                    <span>
                      {uploading
                        ? `Uploading document... ${uploadProgress}%`
                        : 'Upload PDF, DOC, DOCX, or Image (max 15 MB)'}
                    </span>
                  </button>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting || uploading}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || uploading}
                  className="px-6 py-2.5 rounded-xl bg-[#0D8A4E] hover:bg-[#0A703F] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Send size={15} />
                  )}
                  <span>{submitting ? 'Submitting...' : 'Submit Application'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
