import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  Bookmark,
  Briefcase,
  Camera,
  CheckCircle2,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Mail,
  MailCheck,
  Phone,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  UserPlus,
} from 'lucide-react';
import {
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
} from 'firebase/auth';
import { doc, updateDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useUserAuth } from '@/src/lib/UserAuthContext';
import {
  normalizePhoneNumber,
  removeAccountStatusIndex,
  removePhoneLookupEntry,
  syncAccountStatusIndex,
  syncPhoneLookupEntry,
} from '@/src/lib/phoneAuth';
import {
  IMAGE_ACCEPT,
  uploadMediaFile,
  validateUploadFile,
} from '@/src/lib/mediaUpload';
import { extractErrorMessage } from '@/src/lib/utils';

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  editor: 'Editor',
  content_manager: 'Content Manager',
  user: 'Member',
};

export function ProfilePage() {
  const navigate = useNavigate();
  const {
    user,
    profile,
    isStaff,
    authReady,
    savedCount,
    applicationsCount,
    unreadNotificationsCount,
    signOutUser,
  } = useUserAuth();

  const [displayName, setDisplayName] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarPreviewErr, setAvatarPreviewErr] = useState(false);

  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [resetSending, setResetSending] = useState(false);
  const [resetCooldown, setResetCooldown] = useState(0);
  const [verifySending, setVerifySending] = useState(false);
  const [verifyChecking, setVerifyChecking] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!profile && !user) return;
    setDisplayName(profile?.displayName || user?.displayName || '');
    setPhoneInput(profile?.phoneNumber || '');
    setAvatarUrl(profile?.avatarUrl || user?.photoURL || '');
    setAvatarPreviewErr(false);
  }, [profile?.displayName, profile?.phoneNumber, profile?.avatarUrl, user?.displayName, user?.photoURL, user]);

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResetCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resetCooldown]);

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file || !user) return;

    const validationError = validateUploadFile(file, 'avatar');
    if (validationError) {
      setFeedback({ type: 'error', message: validationError });
      return;
    }

    setUploadingAvatar(true);
    setUploadProgress(5);
    setFeedback(null);
    try {
      const result = await uploadMediaFile({
        file,
        kind: 'avatar',
        maxDimension: 640,
        registerMedia: false,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setAvatarUrl(result.url);
      setAvatarPreviewErr(false);
      setFeedback({
        type: 'success',
        message: 'Photo uploaded. Click Save Changes to update your profile.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: extractErrorMessage(err, 'Unable to upload profile photo. Please try again.'),
      });
    } finally {
      setUploadingAvatar(false);
      setUploadProgress(0);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;

    setFeedback(null);
    const cleanName = displayName.trim().slice(0, 150);
    const rawPhone = phoneInput.trim().slice(0, 40);
    const normalizedPhone = rawPhone ? (normalizePhoneNumber(rawPhone) || '') : '';
    const cleanAvatar = avatarUrl.trim().slice(0, 2000);

    if (!cleanName) {
      setFeedback({ type: 'error', message: 'Please enter your full name.' });
      return;
    }
    if (rawPhone && !normalizedPhone) {
      setFeedback({
        type: 'error',
        message: 'Please enter a valid Rwanda phone number (e.g. +250788123456 or 0788123456).',
      });
      return;
    }
    if (cleanAvatar && !/^(https?:\/\/|\/api\/media\/)/i.test(cleanAvatar)) {
      setFeedback({
        type: 'error',
        message: 'Profile photo URL must start with https://, http://, or be an uploaded image.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const prevNormPhone = normalizePhoneNumber(profile.phoneNumber || '');
    const emailLower = (profile.email || user.email || '').trim().toLowerCase();

    setSaving(true);
    try {
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          displayName: cleanName,
          phoneNumber: normalizedPhone,
          avatarUrl: cleanAvatar,
          updatedAt: nowIso,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }

      if (auth.currentUser) {
        await updateProfile(auth.currentUser, {
          displayName: cleanName,
          photoURL: cleanAvatar || null,
        }).catch(() => {});
      }

      if (prevNormPhone && prevNormPhone !== normalizedPhone) {
        await removePhoneLookupEntry(prevNormPhone).catch(() => {});
        await removeAccountStatusIndex(null, prevNormPhone).catch(() => {});
      }
      if (normalizedPhone && emailLower) {
        await syncPhoneLookupEntry(normalizedPhone, emailLower, user.uid).catch(() => {});
      }
      if (emailLower) {
        await syncAccountStatusIndex({
          userId: user.uid,
          email: emailLower,
          phoneNumber: normalizedPhone || null,
          status: profile.status,
          role: profile.role,
          passwordSetupCompleted: Boolean(profile.passwordSetupCompleted ?? true),
        }).catch(() => {});
      }

      setPhoneInput(normalizedPhone);
      setFeedback({
        type: 'success',
        message: 'Your profile has been updated successfully.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: extractErrorMessage(err, 'Could not save your profile changes. Please try again.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSendPasswordReset = async () => {
    const targetEmail = (user?.email || profile?.email || '').trim();
    if (!targetEmail || resetCooldown > 0) return;

    setResetSending(true);
    setFeedback(null);
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      setResetCooldown(60);
      setFeedback({
        type: 'success',
        message: `Password reset instructions have been sent to ${targetEmail}.`,
      });
    } catch (err: unknown) {
      const fbCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      setFeedback({
        type: 'error',
        message:
          fbCode === 'auth/too-many-requests'
            ? 'Too many requests. Please wait a few minutes and try again.'
            : 'Unable to send password reset email right now. Please try again.',
      });
    } finally {
      setResetSending(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setVerifySending(true);
    setFeedback(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setFeedback({
        type: 'success',
        message: `Verification link sent to ${auth.currentUser.email}.`,
      });
    } catch {
      setFeedback({
        type: 'error',
        message: 'Could not send verification email right now. Please try again shortly.',
      });
    } finally {
      setVerifySending(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    setVerifyChecking(true);
    setFeedback(null);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      if (auth.currentUser.emailVerified) {
        window.location.reload();
      } else {
        setFeedback({
          type: 'error',
          message: 'Your email is still unverified. Please open the link in your inbox first.',
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        message: 'Could not check verification status. Please try again.',
      });
    } finally {
      setVerifyChecking(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    navigate('/', { replace: true });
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
            <UserIcon size={26} />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-extrabold text-[#0F2B5B]">My Account</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sign in or create a free account to manage your profile, saved opportunities, and security settings.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={() => navigate('/login?redirect=%2Fprofile')}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-sm font-bold transition-colors cursor-pointer"
            >
              <LogIn size={16} />
              <span>Login</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/signup?redirect=%2Fprofile')}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] text-sm font-bold border border-[#DCE5F2] transition-colors cursor-pointer"
            >
              <UserPlus size={16} />
              <span>Sign Up</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user.emailVerified) {
    return (
      <div className="bg-[#F4F7FC] min-h-[75vh] flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full bg-white rounded-2xl border border-[#DCE5F2] shadow-sm p-8 space-y-5 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
            <MailCheck size={28} />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-extrabold text-[#0F2B5B]">Verify Your Email</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              We sent a verification link to <strong>{user.email}</strong>. Please open it to activate your profile and saved opportunities.
            </p>
          </div>

          {feedback && (
            <div
              role="status"
              className={`p-3.5 rounded-xl text-xs sm:text-sm font-medium flex items-start gap-2 text-left ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border border-rose-200 text-rose-700'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={16} className="shrink-0 mt-0.5" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={handleRefreshVerification}
              disabled={verifyChecking}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0D8A4E] hover:bg-[#0A703F] text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw size={16} className={verifyChecking ? 'animate-spin' : ''} />
              <span>{verifyChecking ? 'Checking...' : 'I Have Verified My Email'}</span>
            </button>
            <button
              type="button"
              onClick={handleResendVerification}
              disabled={verifySending}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-bold disabled:opacity-50 cursor-pointer"
            >
              <Mail size={15} />
              <span>{verifySending ? 'Sending...' : 'Resend Verification Email'}</span>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-bold text-slate-500 hover:text-rose-600 cursor-pointer"
            >
              <LogOut size={14} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const effectiveRoleLabel = ROLE_LABELS[profile?.role || 'user'] || 'Member';
  const effectiveName = (profile?.displayName || user.displayName || user.email?.split('@')[0] || 'Member').trim();
  const memberSince = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : null;

  return (
    <div className="bg-[#F4F7FC] min-h-screen py-8 sm:py-12 px-4 sm:px-6">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Profile Header Card */}
        <div className="bg-white rounded-2xl border border-[#DCE5F2] p-5 sm:p-7 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-[#083D91] text-white flex items-center justify-center text-2xl font-extrabold overflow-hidden shrink-0 ring-4 ring-[#EAF2FF]">
              {avatarUrl && !avatarPreviewErr ? (
                <img
                  src={avatarUrl}
                  alt={effectiveName}
                  onError={() => setAvatarPreviewErr(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                effectiveName.charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0 space-y-1">
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F2B5B] truncate">
                {effectiveName}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 truncate">{user.email}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EAF2FF] text-[#083D91] text-[11px] font-bold">
                  <ShieldCheck size={12} />
                  {effectiveRoleLabel}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                  <CheckCircle2 size={12} />
                  Verified
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            {isStaff && (
              <NavLink
                to="/admin"
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] text-xs sm:text-sm font-bold transition-colors"
              >
                <LayoutDashboard size={15} />
                <span>Admin Panel</span>
              </NavLink>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
            >
              <LogOut size={15} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Feedback Banner */}
        {feedback && (
          <div
            role="status"
            className={`p-4 rounded-2xl text-xs sm:text-sm font-semibold flex items-start gap-2.5 border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 size={18} className="shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <AlertCircle size={18} className="shrink-0 mt-0.5 text-rose-600" />
            )}
            <span className="flex-1">{feedback.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Edit Profile Form */}
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-8 bg-white rounded-2xl border border-[#DCE5F2] p-5 sm:p-7 shadow-xs space-y-5"
          >
            <div>
              <h2 className="text-lg font-extrabold text-[#0F2B5B]">Profile Details</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Changes are saved directly to your account and synced across devices.
              </p>
            </div>

            {/* Avatar Upload */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl bg-[#F8FAFC] border border-slate-200/80">
              <div className="w-16 h-16 rounded-xl bg-[#083D91] text-white flex items-center justify-center text-xl font-extrabold overflow-hidden shrink-0">
                {avatarUrl && !avatarPreviewErr ? (
                  <img
                    src={avatarUrl}
                    alt={effectiveName}
                    onError={() => setAvatarPreviewErr(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  effectiveName.charAt(0).toUpperCase()
                )}
              </div>
              <div className="flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={IMAGE_ACCEPT}
                    onChange={handleAvatarSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingAvatar}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#083D91] hover:bg-[#062E6E] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                  >
                    <Camera size={14} />
                    <span>{uploadingAvatar ? `Uploading ${uploadProgress}%` : 'Upload Photo'}</span>
                  </button>
                  {avatarUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setAvatarUrl('');
                        setAvatarPreviewErr(false);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 text-slate-600 hover:text-rose-600 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                    >
                      <Trash2 size={13} />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  JPG, PNG, or WebP up to 15 MB.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="profile-name"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600"
                >
                  Full Name <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <UserIcon size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="profile-name"
                    type="text"
                    required
                    maxLength={150}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full min-h-[46px] pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] focus:outline-none focus:border-[#083D91] focus:ring-2 focus:ring-[#083D91]/15"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="profile-email"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600"
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="profile-email"
                    type="email"
                    disabled
                    value={user.email || ''}
                    className="w-full min-h-[46px] pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-500 cursor-not-allowed"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="profile-phone"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600"
                >
                  Phone Number (Optional)
                </label>
                <div className="relative">
                  <Phone size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="profile-phone"
                    type="tel"
                    maxLength={40}
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="+250788123456"
                    className="w-full min-h-[46px] pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] focus:outline-none focus:border-[#083D91] focus:ring-2 focus:ring-[#083D91]/15"
                  />
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={saving || uploadingAvatar}
                className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[#0D8A4E] hover:bg-[#0A703F] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer"
              >
                {saving ? (
                  <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
                ) : (
                  <Save size={16} />
                )}
                <span>{saving ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          </form>

          {/* Right Summary & Security Column */}
          <div className="lg:col-span-4 space-y-5">
            <div className="bg-white rounded-2xl border border-[#DCE5F2] p-5 shadow-xs space-y-4">
              <h2 className="text-base font-extrabold text-[#0F2B5B]">Activity & Shortcuts</h2>
              <NavLink
                to="/saved"
                className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F4F7FC] hover:bg-[#EAF2FF] border border-[#DCE5F2] transition-colors"
              >
                <span className="inline-flex items-center gap-2.5 text-sm font-bold text-[#0F2B5B]">
                  <Bookmark size={16} className="text-[#083D91]" />
                  Saved Opportunities
                </span>
                <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full bg-[#083D91] text-white text-xs font-bold">
                  {savedCount}
                </span>
              </NavLink>
              <NavLink
                to="/applications"
                className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F4F7FC] hover:bg-[#EAF2FF] border border-[#DCE5F2] transition-colors"
              >
                <span className="inline-flex items-center gap-2.5 text-sm font-bold text-[#0F2B5B]">
                  <Briefcase size={16} className="text-[#083D91]" />
                  My Applications
                </span>
                <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full bg-[#083D91] text-white text-xs font-bold">
                  {applicationsCount}
                </span>
              </NavLink>
              <NavLink
                to="/notifications"
                className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F4F7FC] hover:bg-[#EAF2FF] border border-[#DCE5F2] transition-colors"
              >
                <span className="inline-flex items-center gap-2.5 text-sm font-bold text-[#0F2B5B]">
                  <Bell size={16} className="text-[#083D91]" />
                  Notifications
                </span>
                <span
                  className={`inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full text-xs font-bold ${
                    unreadNotificationsCount > 0
                      ? 'bg-[#0D8A4E] text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {unreadNotificationsCount}
                </span>
              </NavLink>
              {memberSince && (
                <div className="text-xs text-slate-500 flex items-center justify-between px-1">
                  <span>Member since</span>
                  <span className="font-semibold text-slate-700">{memberSince}</span>
                </div>
              )}
              <div className="text-xs text-slate-500 flex items-center justify-between px-1">
                <span>Account status</span>
                <span className="font-bold text-emerald-700 capitalize">
                  {profile?.status || 'active'}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#DCE5F2] p-5 shadow-xs space-y-3">
              <div className="flex items-center gap-2 text-[#0F2B5B]">
                <KeyRound size={17} className="text-[#083D91]" />
                <h2 className="text-base font-extrabold">Password & Security</h2>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Need to change your password? Send a secure password reset link to your email address.
              </p>
              <button
                type="button"
                onClick={handleSendPasswordReset}
                disabled={resetSending || resetCooldown > 0}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-[#083D91]/30 bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <KeyRound size={14} />
                <span>
                  {resetSending
                    ? 'Sending...'
                    : resetCooldown > 0
                      ? `Resend in ${resetCooldown}s`
                      : 'Send Password Reset Email'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
