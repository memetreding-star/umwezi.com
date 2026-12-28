import React from 'react';
import { useNavigate, useLocation, NavLink } from 'react-router-dom';
import { auth, db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { Opportunity } from '@/src/types';
import { saveOpportunityForUser } from '@/src/lib/UserAuthContext';
import {
  AlertCircle,
  ArrowLeft,
  Briefcase,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  Phone,
  ShieldCheck,
  TrendingUp,
  User,
  Users,
  Handshake,
} from 'lucide-react';
import { useSettings } from '@/src/lib/SettingsContext';
import { useLanguage } from '@/src/lib/LanguageContext';
import {
  classifyLoginIdentifier,
  EMAIL_FORMAT_REGEX,
  evaluatePasswordStrength,
  hashAndSaveOwnerPassword,
  isLikelyPhoneInput,
  maskEmail,
  normalizePhoneNumber,
  syncAccountStatusIndex,
  syncPhoneLookupEntry,
} from '@/src/lib/phoneAuth';
import { verifyAndSyncUserAccount } from '@/src/lib/authProfile';
import { logActivity } from '@/src/lib/services';
import { PasswordStrengthChecklist } from './auth/AuthSplitShell';
import loginHeroImg from '@/src/assets/images/login_hero_rwanda_1796632813316.jpg';

type AuthMode = 'login' | 'register';

function GoogleBadgeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function AdminPage({ initialMode = 'login' }: { initialMode?: AuthMode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { settings } = useSettings();
  const { t } = useLanguage();

  const [mode, setMode] = React.useState<AuthMode>(initialMode);
  const [loading, setLoading] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);
  const [googleSigningIn, setGoogleSigningIn] = React.useState(false);

  // Unified Login State
  const [identifier, setIdentifier] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [rememberMe, setRememberMe] = React.useState(true);

  // Registration State
  const [regName, setRegName] = React.useState('');
  const [regEmail, setRegEmail] = React.useState('');
  const [regPhone, setRegPhone] = React.useState('');
  const [regPassword, setRegPassword] = React.useState('');
  const [regConfirmPassword, setRegConfirmPassword] = React.useState('');
  const [showRegPassword, setShowRegPassword] = React.useState(false);

  // Feedback State
  const [errorKey, setErrorKey] = React.useState('');
  const [rawError, setRawError] = React.useState('');
  const [successKey, setSuccessKey] = React.useState('');
  const [successEmailHint, setSuccessEmailHint] = React.useState('');
  const [canResendVerify, setCanResendVerify] = React.useState(false);
  const [resendingVerify, setResendingVerify] = React.useState(false);

  // Prevent auth listener race during explicit login/registration transaction
  const manualAuthFlowRef = React.useRef(false);

  const brandName = (settings.websiteName || 'Umwezi').trim();

  const clearAlerts = () => {
    setErrorKey('');
    setRawError('');
    setSuccessKey('');
    setSuccessEmailHint('');
    setCanResendVerify(false);
  };

  React.useEffect(() => {
    const params = new URLSearchParams(location.search);
    const reason = params.get('error');
    const urlMode = params.get('mode');
    if (urlMode === 'register' || initialMode === 'register') {
      setMode('register');
    } else if (urlMode === 'login' || initialMode === 'login') {
      setMode('login');
    }
    if (reason === 'unverified') {
      setErrorKey('auth.unverifiedErr');
      setRawError('');
      setCanResendVerify(true);
    } else if (reason === 'pending') {
      setErrorKey('auth.pendingErr');
      setRawError('');
    } else if (reason === 'suspended') {
      setErrorKey('auth.suspendedErr');
      setRawError('');
    } else if (reason === 'unauthorized') {
      setErrorKey('auth.unauthorizedErr');
      setRawError('');
    }
  }, [initialMode, location.search]);

  const routeAuthenticatedUser = React.useCallback(
    async (user: NonNullable<typeof auth.currentUser>, methodLabel: string) => {
      const verification = await verifyAndSyncUserAccount(user, { updateLastLogin: true });
      if (!verification.ok) {
        const allowResend = verification.reason === 'unverified';
        await auth.signOut().catch(() => {});
        setCanResendVerify(allowResend);
        const keyMap: Record<typeof verification.reason, string> = {
          unverified: 'auth.unverifiedAccountErr',
          pending: 'auth.pendingErr',
          suspended: 'auth.suspendedErr',
          unauthorized: 'auth.unauthorizedErr',
        };
        setErrorKey(keyMap[verification.reason]);
        setRawError('');
        return false;
      }

      if (typeof window !== 'undefined') {
        sessionStorage.setItem('rw_admin_login_logged', user.uid);
      }

      const params = new URLSearchParams(location.search);
      const saveOppId = params.get('save')?.trim();
      const rawRedirect = params.get('redirect')?.trim();
      const safeRedirect =
        rawRedirect && rawRedirect.startsWith('/') && !rawRedirect.startsWith('//')
          ? rawRedirect
          : null;

      if (saveOppId && verification.profile.status === 'active') {
        try {
          const oppSnap = await getDoc(doc(db, 'opportunities', saveOppId));
          if (oppSnap.exists()) {
            await saveOpportunityForUser(user.uid, {
              id: oppSnap.id,
              ...oppSnap.data(),
            } as Opportunity);
          }
        } catch {
          // Non-fatal bookmark auto-save fallback
        }
      }

      if (verification.isStaff) {
        logActivity('auth', 'login', `Signed in via ${methodLabel}`).catch(() => {});
        navigate(safeRedirect || '/admin', { replace: true });
      } else {
        const userTarget = safeRedirect && !safeRedirect.startsWith('/admin') ? safeRedirect : '/';
        navigate(userTarget, { replace: true });
      }
      return true;
    },
    [location.search, navigate]
  );

  React.useEffect(() => {
    let mounted = true;
    const unsubscribe = auth.onAuthStateChanged(async (u) => {
      if (!mounted) return;
      if (manualAuthFlowRef.current) return;

      if (!u) {
        setLoading(false);
        return;
      }

      try {
        await routeAuthenticatedUser(u, 'Session');
      } catch (err) {
        console.error('Auth verification check error:', err);
        await auth.signOut().catch(() => {});
        if (mounted) {
          setErrorKey('auth.signInFailed');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [routeAuthenticatedUser]);

  const mapAuthErrorToKey = (code?: string): string => {
    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
      case 'invalid_credential':
        return 'auth.invalidCredentials';
      case 'auth/invalid-email':
      case 'invalid_identifier':
        return 'auth.invalidIdentifierErr';
      case 'password_required':
        return 'auth.passwordRequired';
      case 'account_pending':
        return 'auth.pendingErr';
      case 'auth/user-disabled':
      case 'user_disabled':
      case 'account_suspended':
        return 'auth.suspendedErr';
      case 'auth/too-many-requests':
      case 'too_many_requests':
        return 'auth.tooManyAttempts';
      case 'auth/operation-not-allowed':
      case 'operation_not_allowed':
        return 'auth.emailProviderDisabled';
      case 'auth/email-already-in-use':
        return 'auth.emailAlreadyUsed';
      case 'auth/weak-password':
        return 'auth.strongPasswordRequired';
      case 'auth/popup-blocked':
        return 'auth.popupBlocked';
      case 'auth/popup-closed-by-user':
        return 'auth.popupClosed';
      default:
        return 'auth.signInFailed';
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();

    const classified = classifyLoginIdentifier(identifier);
    if (classified.kind === 'empty') {
      setErrorKey('auth.identifierRequired');
      return;
    }
    if (classified.kind === 'invalid') {
      setErrorKey('auth.invalidIdentifierErr');
      return;
    }

    setSubmitting(true);
    manualAuthFlowRef.current = true;
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );

      let emailToSignIn = '';
      try {
        const resp = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: classified.value, password }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          email?: string;
          code?: string;
          error?: string;
          requiresPasswordSetup?: boolean;
          setupToken?: string;
          maskedEmail?: string;
          maskedPhone?: string;
        };

        if (resp.ok && data.requiresPasswordSetup && data.setupToken) {
          navigate(`/create-password?token=${encodeURIComponent(data.setupToken)}`, {
            state: {
              setupToken: data.setupToken,
              maskedEmail: data.maskedEmail,
              maskedPhone: data.maskedPhone,
              identifier: classified.value,
            },
          });
          return;
        }

        if (resp.ok && data.email) {
          emailToSignIn = data.email;
        } else if (resp.status >= 500 && classified.kind === 'email' && password) {
          // Graceful fallback only for transient server errors when signing in with email + password
          emailToSignIn = classified.value;
        } else {
          setErrorKey(mapAuthErrorToKey(data.code));
          return;
        }
      } catch (networkErr) {
        if (classified.kind === 'email' && password) {
          emailToSignIn = classified.value;
        } else {
          throw networkErr;
        }
      }

      const cred = await signInWithEmailAndPassword(auth, emailToSignIn, password);
      await routeAuthenticatedUser(
        cred.user,
        classified.kind === 'phone' ? 'Phone & Password' : 'Email & Password'
      );
    } catch (err: unknown) {
      const fbCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (fbCode) {
        setErrorKey(mapAuthErrorToKey(fbCode));
      } else {
        setErrorKey('auth.signInFailed');
      }
    } finally {
      manualAuthFlowRef.current = false;
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    const classified = classifyLoginIdentifier(identifier);
    if (classified.kind === 'empty' || classified.kind === 'invalid' || !password) {
      setErrorKey('auth.resendNeedsCredentials');
      return;
    }
    setResendingVerify(true);
    manualAuthFlowRef.current = true;
    try {
      let emailToSignIn = classified.value;
      if (classified.kind === 'phone') {
        const resp = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: classified.value, password }),
        });
        const data = (await resp.json().catch(() => ({}))) as { email?: string; code?: string };
        if (!resp.ok || !data.email) {
          setErrorKey(mapAuthErrorToKey(data.code));
          return;
        }
        emailToSignIn = data.email;
      }
      const cred = await signInWithEmailAndPassword(auth, emailToSignIn, password);
      await sendEmailVerification(cred.user);
      await auth.signOut().catch(() => {});
      clearAlerts();
      setSuccessKey('auth.verificationResent');
      setSuccessEmailHint(emailToSignIn);
    } catch (err: unknown) {
      const fbCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      setErrorKey(fbCode ? mapAuthErrorToKey(fbCode) : 'auth.signInFailed');
    } finally {
      manualAuthFlowRef.current = false;
      setResendingVerify(false);
    }
  };

  const handleGoogleLogin = async () => {
    clearAlerts();
    setGoogleSigningIn(true);
    manualAuthFlowRef.current = true;
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      const cred = await signInWithPopup(auth, new GoogleAuthProvider());
      await routeAuthenticatedUser(cred.user, 'Google');
    } catch (err: unknown) {
      const fbCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (fbCode) {
        setErrorKey(mapAuthErrorToKey(fbCode));
      } else if (err instanceof Error && err.message) {
        setRawError(err.message);
      } else {
        setErrorKey('auth.signInFailed');
      }
    } finally {
      manualAuthFlowRef.current = false;
      setGoogleSigningIn(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();

    const cleanName = regName.trim().slice(0, 150);
    const cleanEmail = regEmail.trim().toLowerCase().slice(0, 150);
    const rawPhoneTrimmed = regPhone.trim();
    const normalizedPhone = rawPhoneTrimmed ? normalizePhoneNumber(rawPhoneTrimmed) : '';

    if (!cleanName) {
      setErrorKey('auth.regNameRequired');
      return;
    }
    if (!cleanEmail || !EMAIL_FORMAT_REGEX.test(cleanEmail)) {
      setErrorKey('auth.invalidEmailErr');
      return;
    }
    if (rawPhoneTrimmed && !normalizedPhone) {
      setErrorKey('auth.invalidRwandaPhoneErr');
      return;
    }
    if (!evaluatePasswordStrength(regPassword).isStrong) {
      setErrorKey('auth.strongPasswordRequired');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrorKey('auth.passwordMismatch');
      return;
    }

    setSubmitting(true);
    manualAuthFlowRef.current = true;
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, regPassword);
      await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});

      const nowIso = new Date().toISOString();
      const idToken = await cred.user.getIdToken().catch(() => '');
      const passwordUpdatedAt = idToken
        ? await hashAndSaveOwnerPassword(cred.user.uid, idToken, regPassword).catch(() => null)
        : null;

      try {
        await setDoc(doc(db, 'users', cred.user.uid), {
          email: cleanEmail,
          displayName: cleanName,
          ...(normalizedPhone ? { phoneNumber: normalizedPhone } : {}),
          role: 'user',
          status: 'active',
          canDelete: false,
          canManageUsers: false,
          assignedModules: [],
          passwordSetupCompleted: true,
          passwordUpdatedAt: passwordUpdatedAt || nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${cred.user.uid}`);
      }

      if (normalizedPhone) {
        await syncPhoneLookupEntry(normalizedPhone, cleanEmail, cred.user.uid).catch(() => {});
      }
      await syncAccountStatusIndex({
        userId: cred.user.uid,
        email: cleanEmail,
        phoneNumber: normalizedPhone || null,
        status: 'active',
        role: 'user',
        passwordSetupCompleted: true,
      }).catch(() => {});
      await sendEmailVerification(cred.user).catch(() => {});

      const params = new URLSearchParams(location.search);
      const saveOppId = params.get('save')?.trim() || undefined;
      const rawRedirect = params.get('redirect')?.trim();
      const safeRedirect =
        rawRedirect && rawRedirect.startsWith('/') && !rawRedirect.startsWith('//')
          ? rawRedirect
          : undefined;

      setRegName('');
      setRegEmail('');
      setRegPhone('');
      setRegPassword('');
      setRegConfirmPassword('');

      navigate('/verify-identity?mode=first-time', {
        replace: true,
        state: {
          mode: 'first-time',
          maskedEmail: maskEmail(cleanEmail),
          passwordUpdatedAt: passwordUpdatedAt || nowIso,
          redirect: safeRedirect,
          saveOppId,
        },
      });
    } catch (err: unknown) {
      await auth.signOut().catch(() => {});
      const fbCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (fbCode) {
        setErrorKey(mapAuthErrorToKey(fbCode));
      } else {
        setErrorKey('auth.signInFailed');
      }
    } finally {
      manualAuthFlowRef.current = false;
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F1F5F9] flex items-center justify-center">
        <div className="animate-spin w-10 h-10 border-4 border-[#0D8A4E] border-t-transparent rounded-full" />
      </div>
    );
  }

  const displayError = errorKey ? t(errorKey) : rawError;
  const displaySuccess = successKey
    ? t(successKey, successEmailHint ? { email: successEmailHint } : undefined)
    : '';
  const showingPhoneIcon = isLikelyPhoneInput(identifier);

  const heroFeatures = [
    { icon: Briefcase, label: t('auth.featureJobs') },
    { icon: Users, label: t('auth.featureSkills') },
    { icon: Handshake, label: t('auth.featureNetwork') },
    { icon: TrendingUp, label: t('auth.featureGoals') },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#EEF4FB] via-[#F8FAFC] to-[#ECFDF5] flex flex-col items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-5xl bg-white rounded-2xl sm:rounded-3xl shadow-2xl shadow-slate-900/10 border border-slate-200/80 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Promotional Hero Panel */}
        <div className="lg:col-span-5 relative min-h-[300px] sm:min-h-[360px] lg:min-h-[640px] flex flex-col justify-between overflow-hidden bg-[#062C6B]">
          <img
            src={loginHeroImg}
            alt={brandName}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
          {/* Top bright sky scrim for crisp Umwezi branding & welcome text */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-white/95 via-white/70 via-40% to-[#062C6B]/85"
          />

          <div className="relative z-10 p-6 sm:p-8 text-center lg:text-left">
            <NavLink to="/" className="inline-flex items-center gap-3 group">
              <div className="w-11 h-11 sm:w-12 sm:h-12 bg-[#083D91] rounded-full flex items-center justify-center p-1.5 shadow-md ring-2 ring-white">
                <img
                  src={settings.logoUrl}
                  alt={brandName}
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="text-left">
                <span className="block text-xl sm:text-2xl font-extrabold tracking-tight text-[#083D91] leading-none">
                  {brandName}
                </span>
                <span className="block text-[11px] font-bold text-[#0D8A4E] tracking-wide mt-1">
                  {t('auth.heroTagline')}
                </span>
              </div>
            </NavLink>

            <h2 className="mt-5 sm:mt-6 text-2xl sm:text-[26px] font-extrabold text-[#0F172A] leading-tight">
              {t('auth.heroWelcomeTitle')}
            </h2>
            <p className="mt-1.5 text-sm font-medium text-[#1E293B] max-w-xs mx-auto lg:mx-0">
              {t('auth.heroWelcomeSubtitle', { name: brandName })}
            </p>
          </div>

          {/* Bottom 4-pillar feature bar */}
          <div className="relative z-10 p-3 sm:p-4 mt-auto">
            <div className="bg-[#065F46]/90 backdrop-blur-md border border-white/15 rounded-2xl px-2 py-3 grid grid-cols-4 divide-x divide-white/20 text-white text-center shadow-lg">
              {heroFeatures.map(({ icon: Icon, label }) => (
                <div key={label} className="px-1.5 flex flex-col items-center justify-start gap-1.5">
                  <Icon size={18} className="text-amber-300 shrink-0" aria-hidden="true" />
                  <span className="text-[11px] font-bold leading-tight">{label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Unified Auth Column */}
        <div className="lg:col-span-7 flex flex-col justify-between bg-white">
          <div className="p-5 sm:p-8 lg:p-10 space-y-6">
            {/* Top Utility Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <NavLink
                to="/"
                className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-[#083D91] transition-colors"
              >
                <ArrowLeft size={14} aria-hidden="true" />
                {t('auth.returnPublic')}
              </NavLink>
            </div>

            {/* Header */}
            <div className="text-center space-y-1.5">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A] tracking-tight">
                {mode === 'login'
                  ? t('auth.loginHeading', { name: brandName })
                  : t('auth.registerHeading', { name: brandName })}
              </h1>
              <p className="text-sm text-slate-600">
                {mode === 'login' ? t('auth.loginSubtitle') : t('auth.registerSubtitle')}
              </p>
            </div>

            {/* Alerts */}
            {displayError && (
              <div
                role="alert"
                className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-medium rounded-xl flex items-start gap-2.5"
              >
                <AlertCircle size={17} className="text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex-1 space-y-2">
                  <p>{displayError}</p>
                  {canResendVerify && (
                    <button
                      type="button"
                      onClick={handleResendVerification}
                      disabled={resendingVerify}
                      className="text-xs font-bold text-[#083D91] hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      {resendingVerify ? t('auth.sending') : t('auth.resendVerificationBtn')}
                    </button>
                  )}
                </div>
              </div>
            )}

            {displaySuccess && (
              <div
                role="status"
                className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs sm:text-sm font-medium rounded-xl flex items-start gap-2.5"
              >
                <CheckCircle2
                  size={17}
                  className="text-emerald-600 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <p>{displaySuccess}</p>
              </div>
            )}

            {/* MODE 1: UNIFIED LOGIN FORM */}
            {mode === 'login' && (
              <form onSubmit={handlePasswordLogin} className="space-y-4" noValidate>
                <div className="space-y-1.5">
                  <label
                    htmlFor="login-identifier"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600"
                  >
                    {t('auth.identifierLabel')}
                  </label>
                  <div className="relative">
                    <span
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
                      aria-hidden="true"
                    >
                      {showingPhoneIcon ? (
                        <Phone size={18} className="text-[#0D8A4E]" />
                      ) : identifier.includes('@') ? (
                        <Mail size={18} className="text-[#083D91]" />
                      ) : (
                        <User size={18} />
                      )}
                    </span>
                    <input
                      id="login-identifier"
                      name="identifier"
                      type="text"
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={t('auth.identifierLabel')}
                      className="w-full min-h-[48px] pl-11 pr-4 py-3 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20 transition-all"
                    />
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {t('auth.identifierHelper')}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600"
                  >
                    {t('auth.passwordLabel')}
                  </label>
                  <div className="relative">
                    <span
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
                      aria-hidden="true"
                    >
                      <Lock size={18} />
                    </span>
                    <input
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t('auth.passwordLabel')}
                      className="w-full min-h-[48px] pl-11 pr-12 py-3 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-[#0F172A] rounded-lg cursor-pointer"
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {t('auth.firstTimeLoginHint')}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3 pt-0.5">
                  <label className="inline-flex items-center gap-2 text-sm text-slate-700 font-medium cursor-pointer select-none min-h-[40px]">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-[#083D91] focus:ring-[#083D91]"
                    />
                    <span>{t('auth.rememberMe')}</span>
                  </label>
                  <NavLink
                    to="/forgot-password"
                    className="min-h-[40px] inline-flex items-center text-sm font-bold text-[#0D8A4E] hover:text-[#065F46] hover:underline"
                  >
                    {t('auth.forgotPassword')}
                  </NavLink>
                </div>

                <button
                  type="submit"
                  disabled={submitting || googleSigningIn}
                  className="min-h-[48px] w-full bg-[#0D8A4E] hover:bg-[#0A703F] text-white py-3.5 px-6 rounded-xl font-bold text-sm flex items-center justify-center gap-2.5 shadow-lg shadow-emerald-900/15 transition-all active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? (
                    <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
                  ) : (
                    <LogIn size={19} aria-hidden="true" />
                  )}
                  {submitting ? t('auth.signingIn') : t('auth.loginBtn')}
                </button>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200" />
                  <span className="px-3 text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    {t('auth.or')}
                  </span>
                  <div className="flex-grow border-t border-slate-200" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={submitting || googleSigningIn}
                  className="min-h-[48px] w-full bg-white hover:bg-slate-50 border border-slate-300 text-[#0F172A] py-3 px-5 rounded-xl font-semibold text-sm flex items-center justify-center gap-3 shadow-sm transition-all active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                >
                  {googleSigningIn ? (
                    <div className="animate-spin w-4 h-4 border-2 border-[#083D91] border-t-transparent rounded-full" />
                  ) : (
                    <GoogleBadgeIcon />
                  )}
                  {googleSigningIn ? t('auth.signingIn') : t('auth.googleSignIn')}
                </button>

                <p className="text-center text-sm text-slate-600 pt-1">
                  {t('auth.noAccountPrompt')}{' '}
                  <button
                    type="button"
                    onClick={() => {
                      clearAlerts();
                      setMode('register');
                    }}
                    className="font-bold text-[#0D8A4E] hover:text-[#065F46] hover:underline cursor-pointer"
                  >
                    {t('auth.registerNow')}
                  </button>
                </p>
              </form>
            )}

            {/* MODE 2: INLINE REGISTER ACCOUNT (PENDING ADMIN APPROVAL) */}
            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5" noValidate>
                <div className="space-y-1">
                  <label
                    htmlFor="reg-name"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600"
                  >
                    {t('auth.fullNameLabel')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder={t('auth.fullNamePlaceholder')}
                    className="w-full min-h-[44px] px-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label
                      htmlFor="reg-email"
                      className="block text-xs font-bold uppercase tracking-wider text-slate-600"
                    >
                      {t('auth.regEmailLabel')} <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full min-h-[44px] px-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="reg-phone"
                      className="block text-xs font-bold uppercase tracking-wider text-slate-600"
                    >
                      {t('auth.regPhoneLabel')}
                    </label>
                    <input
                      id="reg-phone"
                      type="tel"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="+250788123456"
                      className="w-full min-h-[44px] px-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label
                      htmlFor="reg-password"
                      className="block text-xs font-bold uppercase tracking-wider text-slate-600"
                    >
                      {t('auth.passwordLabel')} <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        id="reg-password"
                        type={showRegPassword ? 'text' : 'password'}
                        required
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="••••••"
                        className="w-full min-h-[44px] pl-4 pr-11 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword((p) => !p)}
                        aria-label={
                          showRegPassword ? t('auth.hidePassword') : t('auth.showPassword')
                        }
                        className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 cursor-pointer"
                      >
                        {showRegPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="reg-confirm-password"
                      className="block text-xs font-bold uppercase tracking-wider text-slate-600"
                    >
                      {t('auth.confirmPasswordLabel')} <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="reg-confirm-password"
                      type={showRegPassword ? 'text' : 'password'}
                      required
                      value={regConfirmPassword}
                      onChange={(e) => setRegConfirmPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full min-h-[44px] px-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20"
                    />
                  </div>
                </div>

                <PasswordStrengthChecklist password={regPassword} />

                <div className="flex flex-col sm:flex-row gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      clearAlerts();
                      setMode('login');
                    }}
                    className="min-h-[46px] sm:w-1/3 border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-xl font-bold text-sm cursor-pointer"
                  >
                    {t('auth.backToLogin')}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || googleSigningIn}
                    className="min-h-[46px] flex-1 bg-[#0D8A4E] hover:bg-[#0A703F] text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-md disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? (
                      <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
                    ) : (
                      <CheckCircle2 size={17} aria-hidden="true" />
                    )}
                    {submitting ? t('auth.creatingAccount') : t('auth.createAccountBtn')}
                  </button>
                </div>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200" />
                  <span className="px-3 text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    {t('auth.or')}
                  </span>
                  <div className="flex-grow border-t border-slate-200" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={submitting || googleSigningIn}
                  className="min-h-[46px] w-full bg-white hover:bg-slate-50 border border-slate-300 text-[#0F172A] py-2.5 px-5 rounded-xl font-semibold text-sm flex items-center justify-center gap-3 shadow-sm transition-all active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                >
                  {googleSigningIn ? (
                    <div className="animate-spin w-4 h-4 border-2 border-[#083D91] border-t-transparent rounded-full" />
                  ) : (
                    <GoogleBadgeIcon />
                  )}
                  {googleSigningIn ? t('auth.signingIn') : t('auth.googleSignIn')}
                </button>
              </form>
            )}
          </div>

          {/* Card Footer Security Bar */}
          <div className="bg-emerald-50/90 border-t border-emerald-100 px-6 py-3.5 flex items-center justify-center gap-2 text-xs font-semibold text-emerald-800">
            <ShieldCheck size={16} className="text-[#0D8A4E] shrink-0" aria-hidden="true" />
            <span>{t('auth.secureDataFooter', { name: brandName })}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
