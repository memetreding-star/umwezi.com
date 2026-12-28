import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { Bookmark, LogIn, UserPlus, X } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { AdminUser, Opportunity, SavedOpportunity } from '../types';
import { isStaffRole } from './authProfile';
import { trackOpportunityAnalytics } from './opportunityUtils';
import { flushPresenceBeforeSignOut, startPresenceTracker } from './presenceService';

export interface UserAuthContextValue {
  user: User | null;
  profile: AdminUser | null;
  isStaff: boolean;
  authReady: boolean;
  savedList: SavedOpportunity[];
  savedIds: Set<string>;
  savedCount: number;
  isSaved: (oppId: string) => boolean;
  savingIds: Set<string>;
  applicationsCount: number;
  appliedOpportunityIds: Set<string>;
  unreadNotificationsCount: number;
  toggleSave: (opp: Opportunity, source?: string) => Promise<boolean>;
  removeSaved: (oppId: string, options?: { silent?: boolean; throwOnError?: boolean }) => Promise<boolean>;
  signOutUser: () => Promise<void>;
  promptAuthForSave: (opp: Opportunity) => void;
}

const UserAuthContext = createContext<UserAuthContextValue>({
  user: null,
  profile: null,
  isStaff: false,
  authReady: false,
  savedList: [],
  savedIds: new Set<string>(),
  savedCount: 0,
  isSaved: () => false,
  savingIds: new Set<string>(),
  applicationsCount: 0,
  appliedOpportunityIds: new Set<string>(),
  unreadNotificationsCount: 0,
  toggleSave: async () => false,
  removeSaved: async () => false,
  signOutUser: async () => {},
  promptAuthForSave: () => {},
});

export function buildSavedOpportunityPayload(opp: Opportunity): Omit<SavedOpportunity, 'id'> {
  return {
    opportunityId: opp.id.slice(0, 128),
    title: (opp.title || 'Opportunity').trim().slice(0, 200),
    slug: (opp.slug || opp.id || 'opportunity').trim().slice(0, 200),
    organization: (opp.organization || opp.institution || opp.issuingOrg || 'Umwezi').trim().slice(0, 200),
    category: (['Jobs', 'Scholarships', 'Tenders', 'Others'].includes(opp.category) ? opp.category : 'Others') as SavedOpportunity['category'],
    location: opp.location ? opp.location.trim().slice(0, 200) : '',
    deadline: opp.deadline ? opp.deadline.trim().slice(0, 64) : '',
    organizationLogo: opp.organizationLogo ? opp.organizationLogo.trim().slice(0, 2000) : '',
    savedAt: new Date().toISOString(),
  };
}

export async function saveOpportunityForUser(uid: string, opp: Opportunity): Promise<void> {
  if (!uid || !opp?.id) return;
  const ref = doc(db, 'users', uid, 'savedOpportunities', opp.id);
  const payload = buildSavedOpportunityPayload(opp);
  try {
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/savedOpportunities/${opp.id}`);
  }
}

export function UserAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<AdminUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [savedList, setSavedList] = useState<SavedOpportunity[]>([]);
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const [applicationsCount, setApplicationsCount] = useState(0);
  const [appliedOpportunityIds, setAppliedOpportunityIds] = useState<Set<string>>(new Set());
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [authPromptOpp, setAuthPromptOpp] = useState<Opportunity | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  useEffect(() => {
    let profileUnsub: (() => void) | null = null;
    let savedUnsub: (() => void) | null = null;
    let appsUnsub: (() => void) | null = null;
    let notifsUnsub: (() => void) | null = null;
    let presenceStop: (() => void) | null = null;

    const cleanupUserSubListeners = () => {
      if (savedUnsub) {
        savedUnsub();
        savedUnsub = null;
      }
      if (appsUnsub) {
        appsUnsub();
        appsUnsub = null;
      }
      if (notifsUnsub) {
        notifsUnsub();
        notifsUnsub = null;
      }
      if (presenceStop) {
        presenceStop();
        presenceStop = null;
      }
    };

    const cleanupListeners = () => {
      if (profileUnsub) {
        profileUnsub();
        profileUnsub = null;
      }
      cleanupUserSubListeners();
    };

    const resetUserDerivedState = () => {
      setSavedList([]);
      setApplicationsCount(0);
      setAppliedOpportunityIds(new Set());
      setUnreadNotificationsCount(0);
    };

    const unsubAuth = auth.onAuthStateChanged(async (fbUser) => {
      cleanupListeners();
      setUser(fbUser);

      if (!fbUser || !fbUser.emailVerified) {
        setProfile(null);
        resetUserDerivedState();
        setAuthReady(true);
        return;
      }

      const userRef = doc(db, 'users', fbUser.uid);
      profileUnsub = onSnapshot(
        userRef,
        (snap) => {
          if (snap.exists()) {
            const p = { id: snap.id, ...snap.data() } as AdminUser;
            setProfile(p);
            if (p.status === 'active') {
              if (!presenceStop) {
                presenceStop = startPresenceTracker(fbUser.uid);
              }
              if (!savedUnsub) {
                savedUnsub = onSnapshot(
                  collection(db, 'users', fbUser.uid, 'savedOpportunities'),
                  (savedSnap) => {
                    const items = savedSnap.docs
                      .map((d) => ({ id: d.id, ...d.data() } as SavedOpportunity))
                      .sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
                    setSavedList(items);
                  },
                  () => {
                    setSavedList([]);
                  }
                );
              }
              if (!appsUnsub) {
                const appsQuery = query(
                  collection(db, 'applications'),
                  where('applicantId', '==', fbUser.uid)
                );
                appsUnsub = onSnapshot(
                  appsQuery,
                  (appsSnap) => {
                    setApplicationsCount(appsSnap.size);
                    const activeOppIds = new Set<string>();
                    appsSnap.docs.forEach((d) => {
                      const data = d.data() as { opportunityId?: string; status?: string };
                      if (data.opportunityId && data.status !== 'withdrawn') {
                        activeOppIds.add(data.opportunityId);
                      }
                    });
                    setAppliedOpportunityIds(activeOppIds);
                  },
                  () => {
                    setApplicationsCount(0);
                    setAppliedOpportunityIds(new Set());
                  }
                );
              }
              if (!notifsUnsub) {
                notifsUnsub = onSnapshot(
                  collection(db, 'users', fbUser.uid, 'notifications'),
                  (notifSnap) => {
                    let unread = 0;
                    notifSnap.docs.forEach((d) => {
                      const data = d.data() as { read?: boolean };
                      if (data.read === false) unread += 1;
                    });
                    setUnreadNotificationsCount(unread);
                  },
                  () => {
                    setUnreadNotificationsCount(0);
                  }
                );
              }
            } else {
              cleanupUserSubListeners();
              resetUserDerivedState();
            }
          } else {
            // Check once if doc is simply pending verification sync
            getDoc(userRef)
              .then((s) => {
                if (s.exists()) {
                  setProfile({ id: s.id, ...s.data() } as AdminUser);
                } else {
                  setProfile(null);
                  cleanupUserSubListeners();
                  resetUserDerivedState();
                }
              })
              .catch(() => {
                setProfile(null);
                cleanupUserSubListeners();
                resetUserDerivedState();
              });
          }
          setAuthReady(true);
        },
        () => {
          setProfile(null);
          cleanupUserSubListeners();
          resetUserDerivedState();
          setAuthReady(true);
        }
      );
    });

    return () => {
      cleanupListeners();
      unsubAuth();
    };
  }, []);

  const savedIds = useMemo(() => new Set(savedList.map((s) => s.opportunityId || s.id)), [savedList]);
  const isSaved = useCallback((oppId: string) => savedIds.has(oppId), [savedIds]);

  const promptAuthForSave = useCallback((opp: Opportunity) => {
    setAuthPromptOpp(opp);
  }, []);

  const toggleSave = useCallback(
    async (opp: Opportunity, source: string = 'card'): Promise<boolean> => {
      if (!opp?.id) return false;

      if (!user || !user.emailVerified || profile?.status !== 'active') {
        setAuthPromptOpp(opp);
        return false;
      }

      const alreadySaved = savedIds.has(opp.id);
      setSavingIds((prev) => new Set(prev).add(opp.id));
      try {
        const ref = doc(db, 'users', user.uid, 'savedOpportunities', opp.id);
        if (alreadySaved) {
          await deleteDoc(ref);
          trackOpportunityAnalytics({
            type: 'bookmark',
            opp,
            action: 'unsave',
            source,
          });
          showToast('Removed from saved opportunities.');
          return false;
        } else {
          await saveOpportunityForUser(user.uid, opp);
          trackOpportunityAnalytics({
            type: 'bookmark',
            opp,
            action: 'save',
            source,
          });
          showToast('Saved to your opportunities.');
          return true;
        }
      } catch (err) {
        try {
          handleFirestoreError(
            err,
            alreadySaved ? OperationType.DELETE : OperationType.WRITE,
            `users/${user.uid}/savedOpportunities/${opp.id}`
          );
        } catch {
          showToast('Could not update bookmark. Please try again.');
        }
        return alreadySaved;
      } finally {
        setSavingIds((prev) => {
          const next = new Set(prev);
          next.delete(opp.id);
          return next;
        });
      }
    },
    [profile?.status, savedIds, showToast, user]
  );

  const removeSaved = useCallback(
    async (
      oppId: string,
      options?: { silent?: boolean; throwOnError?: boolean }
    ): Promise<boolean> => {
      if (!user || !oppId) return false;
      setSavingIds((prev) => new Set(prev).add(oppId));
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'savedOpportunities', oppId));
        if (!options?.silent) {
          showToast('Saved opportunity permanently removed.');
        }
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/savedOpportunities/${oppId}`);
        } catch (wrappedErr) {
          if (options?.throwOnError) {
            throw wrappedErr;
          }
          if (!options?.silent) {
            showToast('Could not remove saved opportunity. Please try again.');
          }
        }
        return false;
      } finally {
        setSavingIds((prev) => {
          const next = new Set(prev);
          next.delete(oppId);
          return next;
        });
      }
    },
    [showToast, user]
  );

  const signOutUser = useCallback(async () => {
    await flushPresenceBeforeSignOut().catch(() => {});
    await auth.signOut().catch(() => {});
    setProfile(null);
    setSavedList([]);
    setApplicationsCount(0);
    setAppliedOpportunityIds(new Set());
    setUnreadNotificationsCount(0);
  }, []);

  const currentRedirectUrl =
    typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : '/';

  const handleNavigateAuth = (mode: 'login' | 'register') => {
    if (!authPromptOpp) return;
    const targetOppId = authPromptOpp.id;
    setAuthPromptOpp(null);
    const params = new URLSearchParams();
    params.set('redirect', currentRedirectUrl);
    params.set('save', targetOppId);
    const targetPath = mode === 'register' ? '/signup' : '/login';
    window.location.assign(`${targetPath}?${params.toString()}`);
  };

  return (
    <UserAuthContext.Provider
      value={{
        user,
        profile,
        isStaff: isStaffRole(profile?.role),
        authReady,
        savedList,
        savedIds,
        savedCount: savedList.length,
        isSaved,
        savingIds,
        applicationsCount,
        appliedOpportunityIds,
        unreadNotificationsCount,
        toggleSave,
        removeSaved,
        signOutUser,
        promptAuthForSave,
      }}
    >
      {children}

      {/* Login / Register Prompt Modal for Logged-Out Bookmarks */}
      {authPromptOpp && (
        <div
          className="fixed inset-0 z-[100] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-auth-modal-title"
          onClick={() => setAuthPromptOpp(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 space-y-5 animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center shrink-0">
                  <Bookmark size={20} />
                </div>
                <div>
                  <h3 id="save-auth-modal-title" className="text-lg font-extrabold text-slate-900 leading-snug">
                    Save this opportunity
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{authPromptOpp.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAuthPromptOpp(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">
              Sign in or create a free Umwezi account to bookmark opportunities and access them anytime from your Saved Dashboard. After signing in, this opportunity will be saved automatically.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => handleNavigateAuth('login')}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#083D91] text-white text-sm font-bold hover:bg-[#062E6E] transition-colors cursor-pointer"
              >
                <LogIn size={16} />
                Log In
              </button>
              <button
                type="button"
                onClick={() => handleNavigateAuth('register')}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#EAF2FF] text-[#083D91] border border-[#DCE5F2] text-sm font-bold hover:bg-[#DCE8FF] transition-colors cursor-pointer"
              >
                <UserPlus size={16} />
                Create Account
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subtle Bottom Toast */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-[95] px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs sm:text-sm font-semibold shadow-xl border border-slate-700 flex items-center gap-2"
        >
          <Bookmark size={14} className="text-[#4ADE80]" />
          <span>{toastMsg}</span>
        </div>
      )}
    </UserAuthContext.Provider>
  );
}

export const useUserAuth = () => useContext(UserAuthContext);
