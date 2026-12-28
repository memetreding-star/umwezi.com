import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  query,
  QueryDocumentSnapshot,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { AdminUser } from '../types';
import { syncAccountStatusIndex, syncPhoneLookupEntry } from './phoneAuth';
import { needsBootstrapSuperAdminPromotion } from './authClient';

export const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'memetreding@gmail.com';
export const STAFF_ROLES: AdminUser['role'][] = ['super_admin', 'admin', 'editor', 'content_manager'];

const ROLE_PRIORITY: Record<string, number> = {
  super_admin: 5,
  admin: 4,
  content_manager: 3,
  editor: 2,
  user: 1,
};

function pickBestMatchingUserDoc(
  docs: QueryDocumentSnapshot<DocumentData>[]
): QueryDocumentSnapshot<DocumentData> | undefined {
  if (docs.length === 0) return undefined;
  return [...docs].sort((a, b) => {
    const aData = a.data() as Omit<AdminUser, 'id'>;
    const bData = b.data() as Omit<AdminUser, 'id'>;
    const aRoleRank = ROLE_PRIORITY[aData.role] ?? 0;
    const bRoleRank = ROLE_PRIORITY[bData.role] ?? 0;
    if (bRoleRank !== aRoleRank) return bRoleRank - aRoleRank;
    const aActive = aData.status === 'active' ? 1 : 0;
    const bActive = bData.status === 'active' ? 1 : 0;
    return bActive - aActive;
  })[0];
}

export function isStaffRole(role?: string | null): boolean {
  return Boolean(role && STAFF_ROLES.includes(role as AdminUser['role']));
}

export type VerifyUserAccessResult =
  | { ok: true; profile: AdminUser; isStaff: boolean; isNewSession: boolean }
  | { ok: false; reason: 'unverified' | 'pending' | 'suspended' | 'unauthorized' };

/**
 * Verifies the signed-in Firebase user against the Firestore `users` registry,
 * claims pre-provisioned profiles on first sign-in, enforces active status,
 * updates `lastLoginAt`, and keeps `phoneLookup` & `accountStatusIndex` in sync.
 */
export async function verifyAndSyncUserAccount(
  user: User,
  options?: {
    updateLastLogin?: boolean;
    markPasswordSetupCompleted?: boolean;
    passwordUpdatedAt?: string;
  }
): Promise<VerifyUserAccessResult> {
  if (!user.emailVerified) {
    return { ok: false, reason: 'unverified' };
  }

  const cleanEmail = (user.email || '').trim().toLowerCase();
  const isBootstrapAdmin = cleanEmail === BOOTSTRAP_SUPER_ADMIN_EMAIL;
  const nowIso = new Date().toISOString();
  const userDocRef = doc(db, 'users', user.uid);
  let userDoc;
  try {
    userDoc = await getDoc(userDocRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
  }

  const sessionKey = 'rw_admin_login_logged';
  const isNewSession =
    options?.updateLastLogin === true ||
    typeof window === 'undefined' ||
    sessionStorage.getItem(sessionKey) !== user.uid;

  let profile: AdminUser;

  if (!userDoc.exists()) {
    if (isBootstrapAdmin) {
      const data: Omit<AdminUser, 'id'> = {
        email: cleanEmail.slice(0, 150),
        displayName: (user.displayName || '').trim().slice(0, 150),
        avatarUrl: (user.photoURL || '').trim().slice(0, 2000),
        role: 'super_admin',
        status: 'active',
        canDelete: true,
        canManageUsers: true,
        assignedModules: [],
        passwordSetupCompleted: true,
        createdAt: nowIso,
        lastLoginAt: nowIso,
        updatedAt: nowIso,
      };
      try {
        await setDoc(userDocRef, data);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
      }
      profile = { id: user.uid, ...data };
    } else {
      let preSnap;
      try {
        preSnap = await getDocs(
          query(collection(db, 'users'), where('email', '==', cleanEmail))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'users');
      }
      const preDoc = pickBestMatchingUserDoc(preSnap.docs);
      if (!preDoc) {
        const publicUserData: Omit<AdminUser, 'id'> = {
          email: cleanEmail.slice(0, 150),
          displayName: (user.displayName || cleanEmail.split('@')[0] || 'Member').trim().slice(0, 150),
          avatarUrl: (user.photoURL || '').trim().slice(0, 2000),
          role: 'user',
          status: 'active',
          canDelete: false,
          canManageUsers: false,
          assignedModules: [],
          passwordSetupCompleted: true,
          createdAt: nowIso,
          lastLoginAt: nowIso,
          updatedAt: nowIso,
        };
        try {
          await setDoc(userDocRef, publicUserData);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
        }
        profile = { id: user.uid, ...publicUserData };
      } else {
        const preData = preDoc.data() as Omit<AdminUser, 'id'>;

        if (preData.status === 'suspended') {
          return { ok: false, reason: 'suspended' };
        }
        if (preData.status === 'pending') {
          return { ok: false, reason: 'pending' };
        }

        const passwordUpdatedAt =
          options?.passwordUpdatedAt || preData.passwordUpdatedAt || (options?.markPasswordSetupCompleted ? nowIso : undefined);

        const claimedProfile: Omit<AdminUser, 'id'> = {
          email: cleanEmail.slice(0, 150),
          displayName: (preData.displayName || user.displayName || '').trim().slice(0, 150),
          phoneNumber: (preData.phoneNumber || '').trim().slice(0, 40),
          avatarUrl: (preData.avatarUrl || user.photoURL || '').trim().slice(0, 2000),
          role: preData.role,
          status: preData.status,
          ...(typeof preData.canDelete === 'boolean' ? { canDelete: preData.canDelete } : {}),
          ...(typeof preData.canManageUsers === 'boolean' ? { canManageUsers: preData.canManageUsers } : {}),
          ...(Array.isArray(preData.assignedModules) ? { assignedModules: preData.assignedModules } : {}),
          passwordSetupCompleted: true,
          ...(passwordUpdatedAt ? { passwordUpdatedAt } : {}),
          createdAt: preData.createdAt || nowIso,
          lastLoginAt: nowIso,
          updatedAt: nowIso,
          linkedFromId: preDoc.id,
        };

        try {
          await setDoc(userDocRef, claimedProfile);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
        }
        await deleteDoc(preDoc.ref).catch(() => {});
        profile = { id: user.uid, ...claimedProfile };
      }
    }
  } else {
    const data = userDoc.data() as Omit<AdminUser, 'id'>;

    // Check if an admin pre-provisioned a separate doc with the same verified email
    if (!isBootstrapAdmin && data.role === 'user' && data.status !== 'suspended') {
      let preSnap;
      try {
        preSnap = await getDocs(
          query(collection(db, 'users'), where('email', '==', cleanEmail))
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'users');
      }
      const otherPreDoc = pickBestMatchingUserDoc(
        preSnap.docs.filter((d) => d.id !== user.uid)
      );
      if (otherPreDoc) {
        const preData = otherPreDoc.data() as Omit<AdminUser, 'id'>;
        const shouldMerge =
          data.status === 'pending' ||
          isStaffRole(preData.role) ||
          preData.status === 'suspended';
        if (shouldMerge) {
          if (preData.status === 'suspended') {
            return { ok: false, reason: 'suspended' };
          }
          if (preData.status === 'pending') {
            return { ok: false, reason: 'pending' };
          }
        const passwordUpdatedAt =
          options?.passwordUpdatedAt || preData.passwordUpdatedAt || data.passwordUpdatedAt;

        const mergedProfile: Omit<AdminUser, 'id'> = {
          email: cleanEmail.slice(0, 150),
          displayName: (preData.displayName || data.displayName || user.displayName || '').trim().slice(0, 150),
          phoneNumber: (preData.phoneNumber || data.phoneNumber || '').trim().slice(0, 40),
          avatarUrl: (preData.avatarUrl || data.avatarUrl || user.photoURL || '').trim().slice(0, 2000),
          role: preData.role,
          status: preData.status,
          ...(typeof preData.canDelete === 'boolean' ? { canDelete: preData.canDelete } : {}),
          ...(typeof preData.canManageUsers === 'boolean' ? { canManageUsers: preData.canManageUsers } : {}),
          ...(Array.isArray(preData.assignedModules) ? { assignedModules: preData.assignedModules } : {}),
          passwordSetupCompleted: true,
          ...(passwordUpdatedAt ? { passwordUpdatedAt } : {}),
          createdAt: preData.createdAt || data.createdAt || nowIso,
          lastLoginAt: nowIso,
          updatedAt: nowIso,
          linkedFromId: otherPreDoc.id,
        };
        try {
          await setDoc(userDocRef, mergedProfile);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
        }
        await deleteDoc(otherPreDoc.ref).catch(() => {});
        profile = { id: user.uid, ...mergedProfile };
        if (profile.phoneNumber) {
          syncPhoneLookupEntry(profile.phoneNumber, profile.email, user.uid).catch(() => {});
        }
        syncAccountStatusIndex({
          userId: user.uid,
          email: profile.email,
          phoneNumber: profile.phoneNumber,
          status: profile.status,
          role: profile.role,
          passwordSetupCompleted: true,
        }).catch(() => {});
        return {
          ok: true,
          profile,
          isStaff: isStaffRole(profile.role),
          isNewSession,
        };
        }
      }
    }

    const promoteBootstrap =
      isBootstrapAdmin &&
      needsBootstrapSuperAdminPromotion(BOOTSTRAP_SUPER_ADMIN_EMAIL, {
        email: cleanEmail,
        role: data.role,
        status: data.status,
        canDelete: data.canDelete,
        canManageUsers: data.canManageUsers,
      });

    if (!promoteBootstrap) {
      if (data.status === 'suspended') {
        return { ok: false, reason: 'suspended' };
      }
      if (data.status === 'pending') {
        return { ok: false, reason: 'pending' };
      }
    }

    const shouldCompleteSetup =
      options?.markPasswordSetupCompleted === true || data.passwordSetupCompleted !== true;
    const nextUpdate: Record<string, unknown> = {};
    if (isNewSession) {
      nextUpdate.lastLoginAt = nowIso;
    }
    if (promoteBootstrap) {
      nextUpdate.email = cleanEmail.slice(0, 150);
      nextUpdate.role = 'super_admin';
      nextUpdate.status = 'active';
      nextUpdate.canDelete = true;
      nextUpdate.canManageUsers = true;
      nextUpdate.assignedModules = [];
      nextUpdate.updatedAt = nowIso;
    }
    if (shouldCompleteSetup) {
      nextUpdate.passwordSetupCompleted = true;
      nextUpdate.updatedAt = nowIso;
      if (options?.passwordUpdatedAt || !data.passwordUpdatedAt) {
        nextUpdate.passwordUpdatedAt = options?.passwordUpdatedAt || nowIso;
      }
    }

    if (Object.keys(nextUpdate).length > 0) {
      try {
        await updateDoc(userDocRef, nextUpdate);
      } catch (err) {
        if (promoteBootstrap) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
        }
      }
    }

    profile = {
      id: user.uid,
      ...data,
      ...(promoteBootstrap
        ? {
            email: cleanEmail.slice(0, 150),
            role: 'super_admin' as const,
            status: 'active' as const,
            canDelete: true,
            canManageUsers: true,
            assignedModules: [],
          }
        : {}),
      passwordSetupCompleted: true,
      ...(nextUpdate.passwordUpdatedAt ? { passwordUpdatedAt: String(nextUpdate.passwordUpdatedAt) } : {}),
      lastLoginAt: isNewSession ? nowIso : data.lastLoginAt,
    };
  }

  if (profile.phoneNumber) {
    syncPhoneLookupEntry(profile.phoneNumber, profile.email, user.uid).catch(() => {});
  }
  syncAccountStatusIndex({
    userId: user.uid,
    email: profile.email,
    phoneNumber: profile.phoneNumber,
    status: profile.status,
    role: profile.role,
    passwordSetupCompleted: Boolean(profile.passwordSetupCompleted ?? true),
  }).catch(() => {});

  return {
    ok: true,
    profile,
    isStaff: isStaffRole(profile.role),
    isNewSession,
  };
}
