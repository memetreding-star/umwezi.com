import React, { useState, useEffect, useMemo } from 'react';
import { db, auth, handleFirestoreError, OperationType } from '../../lib/firebase';
import { collection, getDocs, addDoc, doc, updateDoc } from 'firebase/firestore';
import { AdminUser, PresenceDisplayStatus, UserPresence } from '../../types';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  ShieldAlert,
  Trash2,
  Mail,
  Phone,
  CheckCircle2,
  Clock,
  Lock,
  Edit,
  X,
  UserPlus,
  Search,
  RefreshCw,
  ShieldCheck,
  Users as UsersIcon,
  KeyRound,
  Send,
  Copy,
  Check,
  Download,
  Eye,
} from 'lucide-react';
import {
  cleanupDeletedUsersRelatedData,
  logActivity,
  permanentDeleteRecord,
  bulkPermanentDeleteRecords,
} from '../../lib/services';
import { cn, extractErrorMessage } from '../../lib/utils';
import { DeleteConfirmModal } from '../../components/admin/DeleteConfirmModal';
import { BulkActionBar, ActionFeedbackBanner, FeedbackState } from '../../components/admin/BulkActionBar';
import { ImageUploadField } from '../../components/admin/ImageUploadField';
import { UserDetailDrawer } from '../../components/admin/UserDetailDrawer';
import { PresenceBadge, PresenceDot } from '../../components/admin/PresenceBadge';
import {
  derivePresenceStatus,
  formatLastSeenLabel,
  toMillis,
} from '../../lib/presence';
import { subscribeAllUserPresence } from '../../lib/presenceService';
import { useLanguage } from '../../lib/LanguageContext';
import { translateRole, translateStatus, translateModuleLabel } from '../../lib/i18n';
import { useAdminAuth } from './AdminLayout';
import {
  canAccessUserManagement,
  canAssignUserRole,
  canDeleteUsers,
  canModifyTargetUser,
} from '../../lib/permissions';
import {
  normalizePhoneNumber,
  removeAccountStatusIndex,
  removePhoneLookupEntry,
  syncAccountStatusIndex,
  syncPhoneLookupEntry,
} from '../../lib/phoneAuth';
import { isApiFallbackStatus } from '../../lib/authClient';
import { requestPasswordResetForClient } from '../../lib/authFallback';
import {
  buildUsersCsv,
  computeUserSummaryCounts,
  filterAndSortUsers,
  getUserProtectionReasonKey,
  isUserPasswordSetupDone,
  PasswordFilterOption,
  PRIMARY_SUPER_ADMIN_EMAIL,
  UserSortOption,
} from '../../lib/userManagement';

const MODULE_CHOICES = ['News', 'Jobs', 'Scholarships', 'Tenders'] as const;
const ALL_ROLES: AdminUser['role'][] = ['super_admin', 'admin', 'editor', 'content_manager', 'user'];
const ALL_STATUSES: AdminUser['status'][] = ['active', 'pending', 'suspended'];
const PAGE_SIZE = 10;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface UserFormState {
  id?: string;
  displayName: string;
  email: string;
  phoneNumber: string;
  avatarUrl: string;
  role: AdminUser['role'];
  status: AdminUser['status'];
  canDelete: boolean;
  canManageUsers: boolean;
  assignedModules: string[];
}

const INITIAL_FORM_STATE: UserFormState = {
  displayName: '',
  email: '',
  phoneNumber: '',
  avatarUrl: '',
  role: 'editor',
  status: 'active',
  canDelete: false,
  canManageUsers: false,
  assignedModules: [],
};

export function UserManagement() {
  const { t, language, formatDate, formatNumber } = useLanguage();
  const { userProfile } = useAdminAuth();

  const hasAccess = canAccessUserManagement(userProfile);
  const isSuperAdmin = userProfile?.role === 'super_admin';
  const actorCanDeleteUsers = canDeleteUsers(userProfile);

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [presenceMap, setPresenceMap] = useState<Map<string, UserPresence>>(() => new Map());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  // Filters & Pagination
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [presenceFilter, setPresenceFilter] = useState<'all' | 'online' | PresenceDisplayStatus>('all');
  const [passwordFilter, setPasswordFilter] = useState<PasswordFilterOption>('all');
  const [sortBy, setSortBy] = useState<UserSortOption>('newest');
  const [currentPage, setCurrentPage] = useState(1);

  // Selection, Bulk Status & Deletion
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [detailUser, setDetailUser] = useState<AdminUser | null>(null);

  // Add / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [formState, setFormState] = useState<UserFormState>(INITIAL_FORM_STATE);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingUser, setSavingUser] = useState(false);

  // First-Time Setup Invitation & Password Reset State
  const [invitingUserId, setInvitingUserId] = useState<string | null>(null);
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);
  const [inviteDialog, setInviteDialog] = useState<{
    name: string;
    email: string;
    inviteUrl: string;
    expiresAt: string;
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const isPasswordSetupDone = (user: AdminUser): boolean => isUserPasswordSetupDone(user);

  const fetchUsers = async () => {
    if (!hasAccess) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const snap = await getDocs(collection(db, 'users'));
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as AdminUser));
      setUsers(list);
      setDetailUser((prev) => (prev ? list.find((u) => u.id === prev.id) || null : null));
    } catch (e) {
      console.error(e);
      setFeedback({ type: 'error', messageKey: 'admin.users.loadErr' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasAccess]);

  useEffect(() => {
    if (!hasAccess) {
      setPresenceMap(new Map());
      return;
    }
    const unsub = subscribeAllUserPresence(
      (nextMap) => {
        setPresenceMap(nextMap);
      },
      () => {
        setPresenceMap(new Map());
      }
    );
    return () => unsub();
  }, [hasAccess]);

  useEffect(() => {
    if (!hasAccess) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [hasAccess]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, roleFilter, statusFilter, presenceFilter, passwordFilter, sortBy]);

  useEffect(() => {
    if (!modalOpen && !inviteDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (inviteDialog) setInviteDialog(null);
      else if (modalOpen && !savingUser) {
        setModalOpen(false);
        setEditingUser(null);
        setFormError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, inviteDialog, savingUser]);

  const activeSuperAdmins = useMemo(
    () => users.filter((u) => u.role === 'super_admin' && u.status === 'active'),
    [users]
  );

  const statusCounts = useMemo(() => computeUserSummaryCounts(users), [users]);

  const getUserPresenceStatus = (userId: string): PresenceDisplayStatus =>
    derivePresenceStatus(presenceMap.get(userId), nowMs);

  const getUserLastSeenText = (userId: string): { label: string; exact: string | null } => {
    const p = presenceMap.get(userId);
    const status = derivePresenceStatus(p, nowMs);
    const lastSeenMs = toMillis(p?.lastSeenAt) ?? toMillis(p?.lastHeartbeatAt);
    const label = formatLastSeenLabel(status, lastSeenMs, nowMs, {
      activeNow: t('admin.users.presence.activeNow'),
      justNow: t('admin.users.presence.justNow'),
      minutesAgo: (n) => t('admin.users.presence.minutesAgo', { count: formatNumber(n) }),
      todayAt: (time) => t('admin.users.presence.todayAt', { time }),
      yesterdayAt: (time) => t('admin.users.presence.yesterdayAt', { time }),
      never: t('admin.users.neverLoggedIn'),
    });
    const exact =
      lastSeenMs !== null ? formatDate(new Date(lastSeenMs).toISOString(), 'datetime') : null;
    return { label, exact };
  };

  const onlineUsersCount = useMemo(() => {
    let count = 0;
    for (const u of users) {
      const s = derivePresenceStatus(presenceMap.get(u.id), nowMs);
      if (s === 'live' || s === 'active') count += 1;
    }
    return count;
  }, [users, presenceMap, nowMs]);

  const filteredUsers = useMemo(() => {
    const base = filterAndSortUsers(users, {
      searchTerm,
      roleFilter,
      statusFilter,
      passwordFilter,
      sortBy,
    });
    if (presenceFilter === 'all') return base;
    return base.filter((u) => {
      const s = derivePresenceStatus(presenceMap.get(u.id), nowMs);
      if (presenceFilter === 'online') return s === 'live' || s === 'active';
      return s === presenceFilter;
    });
  }, [users, searchTerm, roleFilter, statusFilter, presenceFilter, passwordFilter, sortBy, presenceMap, nowMs]);

  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    roleFilter !== 'all' ||
    statusFilter !== 'all' ||
    presenceFilter !== 'all' ||
    passwordFilter !== 'all' ||
    sortBy !== 'newest';

  const clearAllFilters = () => {
    setSearchTerm('');
    setRoleFilter('all');
    setStatusFilter('all');
    setPresenceFilter('all');
    setPasswordFilter('all');
    setSortBy('newest');
  };

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedUsers = useMemo(
    () => filteredUsers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredUsers, safePage]
  );

  const getProtectionReasonKey = (user: AdminUser): string | null =>
    getUserProtectionReasonKey(
      user,
      auth.currentUser?.uid,
      activeSuperAdmins.length,
      canModifyTargetUser(userProfile, user)
    );

  const getProtectionReason = (user: AdminUser): string | null => {
    const key = getProtectionReasonKey(user);
    return key ? t(key) : null;
  };

  const openAddModal = () => {
    setEditingUser(null);
    setFormState({
      ...INITIAL_FORM_STATE,
      role: 'editor',
      status: 'active',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (user: AdminUser) => {
    if (!canModifyTargetUser(userProfile, user)) {
      setFeedback({ type: 'error', messageKey: 'admin.users.superAdminOnlyHint' });
      return;
    }
    setEditingUser(user);
    setFormState({
      id: user.id,
      displayName: user.displayName || '',
      email: user.email || '',
      phoneNumber: user.phoneNumber || '',
      avatarUrl: user.avatarUrl || '',
      role: user.role,
      status: user.status,
      canDelete: user.canDelete ?? user.role !== 'editor',
      canManageUsers: Boolean(user.canManageUsers),
      assignedModules: Array.isArray(user.assignedModules) ? [...user.assignedModules] : [],
    });
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (savingUser) return;
    setModalOpen(false);
    setEditingUser(null);
    setFormError(null);
  };

  const handleSaveUserForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanName = formState.displayName.trim().slice(0, 150);
    const cleanEmail = formState.email.trim().toLowerCase().slice(0, 150);
    const rawPhone = formState.phoneNumber.trim().slice(0, 40);
    const normalizedPhone = rawPhone ? normalizePhoneNumber(rawPhone) : null;
    if (rawPhone && !normalizedPhone) {
      setFormError(t('admin.users.validationPhoneInvalid'));
      return;
    }
    const cleanPhone = normalizedPhone || '';
    const cleanAvatar = formState.avatarUrl.trim().slice(0, 2000);

    if (!cleanName) {
      setFormError(t('admin.users.validationNameRequired'));
      return;
    }
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      setFormError(t('admin.users.validationEmailRequired'));
      return;
    }

    if (!canAssignUserRole(userProfile, formState.role)) {
      setFormError(t('admin.users.superAdminOnlyHint'));
      return;
    }

    if (
      editingUser &&
      editingUser.role === 'super_admin' &&
      formState.role !== 'super_admin' &&
      activeSuperAdmins.length <= 1
    ) {
      setFormError(t('admin.users.cannotDowngradeLastSuper'));
      return;
    }

    if (
      editingUser &&
      editingUser.id === auth.currentUser?.uid &&
      formState.status !== 'active'
    ) {
      setFormError(t('admin.users.cannotSuspendSelf'));
      return;
    }

    const duplicate = users.find(
      (u) => (u.email || '').trim().toLowerCase() === cleanEmail && u.id !== editingUser?.id
    );
    if (duplicate) {
      setFormError(t('admin.users.duplicateEmailErr', { email: cleanEmail }));
      return;
    }

    if (cleanPhone) {
      const duplicatePhone = users.find(
        (u) =>
          normalizePhoneNumber(u.phoneNumber || '') === cleanPhone &&
          u.id !== editingUser?.id
      );
      if (duplicatePhone) {
        setFormError(t('admin.users.duplicatePhoneErr', { phone: cleanPhone }));
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const isPrimary = cleanEmail === PRIMARY_SUPER_ADMIN_EMAIL;
    const effectiveRole: AdminUser['role'] = isPrimary ? 'super_admin' : formState.role;
    const effectiveStatus: AdminUser['status'] = isPrimary ? 'active' : formState.status;
    const effectiveCanDelete =
      effectiveRole === 'super_admin' || effectiveRole === 'admin'
        ? true
        : effectiveRole === 'user'
          ? false
          : Boolean(formState.canDelete);
    const effectiveCanManageUsers =
      effectiveRole === 'super_admin'
        ? true
        : effectiveRole === 'admin'
          ? isSuperAdmin
            ? Boolean(formState.canManageUsers)
            : Boolean(editingUser?.canManageUsers)
          : false;
    const effectiveModules =
      effectiveRole === 'content_manager' ? formState.assignedModules.slice(0, 10) : [];

    setSavingUser(true);
    try {
      if (editingUser) {
        const updatePayload: Record<string, unknown> = {
          displayName: cleanName,
          email: isPrimary ? PRIMARY_SUPER_ADMIN_EMAIL : cleanEmail,
          phoneNumber: cleanPhone,
          avatarUrl: cleanAvatar,
          role: effectiveRole,
          status: effectiveStatus,
          canDelete: effectiveCanDelete,
          canManageUsers: effectiveCanManageUsers,
          assignedModules: effectiveModules,
          updatedAt: nowIso,
        };
        if (!editingUser.createdAt) {
          updatePayload.createdAt = nowIso;
        }
        try {
          await updateDoc(doc(db, 'users', editingUser.id), updatePayload);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${editingUser.id}`);
        }
        const prevNormPhone = normalizePhoneNumber(editingUser.phoneNumber || '');
        const targetEmail = isPrimary ? PRIMARY_SUPER_ADMIN_EMAIL : cleanEmail;
        if (prevNormPhone && prevNormPhone !== cleanPhone) {
          await removePhoneLookupEntry(prevNormPhone);
        }
        if ((editingUser.email || '').trim().toLowerCase() !== targetEmail || (prevNormPhone && prevNormPhone !== cleanPhone)) {
          await removeAccountStatusIndex(editingUser.email, editingUser.phoneNumber).catch(() => {});
        }
        if (cleanPhone) {
          await syncPhoneLookupEntry(cleanPhone, targetEmail, editingUser.id).catch(() => {});
        }
        await syncAccountStatusIndex({
          userId: editingUser.id,
          email: targetEmail,
          phoneNumber: cleanPhone,
          status: effectiveStatus,
          role: effectiveRole,
          passwordSetupCompleted: isPasswordSetupDone(editingUser),
        }).catch(() => {});
        await logActivity(
          'users',
          'edit',
          `Updated user ${cleanName} (${cleanEmail}) [${effectiveRole} · ${effectiveStatus}]`,
          editingUser.id
        );
        setFeedback({
          type: 'success',
          messageKey: 'admin.users.updatedMsg',
          messageParams: { name: cleanName },
        });
      } else {
        const createPayload: Omit<AdminUser, 'id'> = {
          displayName: cleanName,
          email: cleanEmail,
          phoneNumber: cleanPhone,
          avatarUrl: cleanAvatar,
          role: effectiveRole,
          status: effectiveStatus,
          canDelete: effectiveCanDelete,
          canManageUsers: effectiveCanManageUsers,
          assignedModules: effectiveModules,
          passwordSetupCompleted: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        let createdId = '';
        try {
          const ref = await addDoc(collection(db, 'users'), createPayload);
          createdId = ref.id;
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'users');
        }
        if (cleanPhone) {
          await syncPhoneLookupEntry(cleanPhone, cleanEmail, createdId || undefined).catch(() => {});
        }
        await syncAccountStatusIndex({
          userId: createdId || undefined,
          email: cleanEmail,
          phoneNumber: cleanPhone,
          status: effectiveStatus,
          role: effectiveRole,
          passwordSetupCompleted: false,
        }).catch(() => {});
        await logActivity(
          'users',
          effectiveStatus === 'active' ? 'publish' : 'create',
          `Created user ${cleanName} (${cleanEmail}) [${effectiveRole} · ${effectiveStatus}]`,
          createdId || null
        );
        setFeedback({
          type: 'success',
          messageKey:
            effectiveStatus === 'active' ? 'admin.users.publishedMsg' : 'admin.users.createdMsg',
          messageParams: { name: cleanName },
        });
      }

      setModalOpen(false);
      setEditingUser(null);
      await fetchUsers();
    } catch (err: unknown) {
      const raw = extractErrorMessage(err, '');
      setFormError(raw || t('admin.users.saveFail'));
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.users.saveFail'),
      });
    } finally {
      setSavingUser(false);
    }
  };

  const handlePublishUser = async (user: AdminUser) => {
    if (!canModifyTargetUser(userProfile, user)) {
      setFeedback({ type: 'error', messageKey: 'admin.users.superAdminOnlyHint' });
      return;
    }
    const nowIso = new Date().toISOString();
    try {
      try {
        await updateDoc(doc(db, 'users', user.id), {
          status: 'active',
          updatedAt: nowIso,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.id}`);
      }
      await syncAccountStatusIndex({
        userId: user.id,
        email: user.email,
        phoneNumber: user.phoneNumber,
        status: 'active',
        role: user.role,
        passwordSetupCompleted: isPasswordSetupDone(user),
      }).catch(() => {});
      await logActivity(
        'users',
        'publish',
        `Published & activated user ${user.displayName || user.email}`,
        user.id
      );
      setFeedback({
        type: 'success',
        messageKey: 'admin.users.publishedMsg',
        messageParams: { name: user.displayName || user.email },
      });
      await fetchUsers();
    } catch (e: unknown) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.users.statusUpdateFail'),
      });
    }
  };

  const updateRole = async (userId: string, role: AdminUser['role']) => {
    const target = users.find((u) => u.id === userId);
    if (!target) return;
    if (!canModifyTargetUser(userProfile, target) || !canAssignUserRole(userProfile, role)) {
      setFeedback({ type: 'error', messageKey: 'admin.users.superAdminOnlyHint' });
      return;
    }
    if (target.role === 'super_admin' && role !== 'super_admin' && activeSuperAdmins.length <= 1) {
      setFeedback({ type: 'error', messageKey: 'admin.users.cannotDowngradeLastSuper' });
      return;
    }
    try {
      const nowIso = new Date().toISOString();
      const nextManageUsers =
        role === 'super_admin' ? true : role === 'admin' ? Boolean(target.canManageUsers) : false;
      try {
        await updateDoc(doc(db, 'users', userId), {
          role,
          canManageUsers: nextManageUsers,
          updatedAt: nowIso,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${userId}`);
      }
      await syncAccountStatusIndex({
        userId: target.id,
        email: target.email,
        phoneNumber: target.phoneNumber,
        status: target.status,
        role,
        passwordSetupCompleted: isPasswordSetupDone(target),
      }).catch(() => {});
      await logActivity('users', 'edit', `Updated user role to ${role}`, userId);
      setFeedback({ type: 'success', messageKey: 'admin.users.roleUpdated' });
      await fetchUsers();
    } catch (e: unknown) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.users.roleUpdateFail'),
      });
    }
  };

  const toggleStatus = async (user: AdminUser) => {
    if (user.id === auth.currentUser?.uid) {
      setFeedback({ type: 'error', messageKey: 'admin.users.cannotSuspendSelf' });
      return;
    }
    if (!canModifyTargetUser(userProfile, user)) {
      setFeedback({ type: 'error', messageKey: 'admin.users.superAdminOnlyHint' });
      return;
    }
    const newStatus: AdminUser['status'] = user.status === 'active' ? 'suspended' : 'active';
    try {
      try {
        await updateDoc(doc(db, 'users', user.id), {
          status: newStatus,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.id}`);
      }
      await syncAccountStatusIndex({
        userId: user.id,
        email: user.email,
        phoneNumber: user.phoneNumber,
        status: newStatus,
        role: user.role,
        passwordSetupCompleted: isPasswordSetupDone(user),
      }).catch(() => {});
      await logActivity('users', 'edit', `Changed user status to ${newStatus}`, user.id);
      setFeedback({
        type: 'success',
        resolveMessage: ({ t: tr, language: l }) =>
          tr('admin.users.statusUpdated', {
            email: user.email,
            status: translateStatus(l, newStatus),
          }),
      });
      await fetchUsers();
    } catch (e: unknown) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.users.statusUpdateFail'),
      });
    }
  };

  const handleSendSetupInvite = async (user: AdminUser) => {
    if (!canModifyTargetUser(userProfile, user)) {
      setFeedback({ type: 'error', messageKey: 'admin.users.superAdminOnlyHint' });
      return;
    }
    if (user.status !== 'active' || isPasswordSetupDone(user)) {
      return;
    }
    const current = auth.currentUser;
    if (!current) return;

    setInvitingUserId(user.id);
    try {
      const nowIso = new Date().toISOString();
      let useDirectEmailFallback = false;
      let tokenData: { token?: string; expiresAt?: string; code?: string } = {};

      try {
        const idToken = await current.getIdToken();
        const resp = await fetch('/api/auth/create-invite-token', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            targetUserId: user.id,
            targetEmail: user.email,
            targetPhone: user.phoneNumber || '',
            targetStatus: user.status,
          }),
        });
        if (isApiFallbackStatus(resp.status, resp.headers.get('content-type'))) {
          useDirectEmailFallback = true;
        } else {
          tokenData = (await resp.json().catch(() => ({}))) as typeof tokenData;
          if (!resp.ok || !tokenData.token) {
            setFeedback({ type: 'error', messageKey: 'admin.users.inviteFail' });
            return;
          }
        }
      } catch {
        useDirectEmailFallback = true;
      }

      if (useDirectEmailFallback) {
        await sendPasswordResetEmail(auth, user.email, {
          url: `${window.location.origin}/reset-password`,
        });
        await updateDoc(doc(db, 'users', user.id), {
          setupInviteSentAt: nowIso,
          updatedAt: nowIso,
        }).catch(() => {});
        await syncAccountStatusIndex({
          userId: user.id,
          email: user.email,
          phoneNumber: user.phoneNumber,
          status: user.status,
          role: user.role,
          passwordSetupCompleted: false,
        }).catch(() => {});
        await logActivity(
          'users',
          'invite',
          `Sent password setup email to ${user.displayName || user.email}`,
          user.id
        );
        setFeedback({
          type: 'success',
          messageKey: 'admin.users.inviteResetEmailSentMsg',
          messageParams: { email: user.email },
        });
        await fetchUsers();
        return;
      }

      await updateDoc(doc(db, 'users', user.id), {
        setupInviteSentAt: nowIso,
        updatedAt: nowIso,
      }).catch(() => {});

      await syncAccountStatusIndex({
        userId: user.id,
        email: user.email,
        phoneNumber: user.phoneNumber,
        status: user.status,
        role: user.role,
        passwordSetupCompleted: false,
      }).catch(() => {});

      await logActivity(
        'users',
        'invite',
        `Generated first-time password setup invitation for ${user.displayName || user.email}`,
        user.id
      );

      const inviteUrl = `${window.location.origin}/create-password?token=${encodeURIComponent(
        tokenData.token || ''
      )}`;
      setCopiedInvite(false);
      setInviteDialog({
        name: user.displayName || user.email,
        email: user.email,
        inviteUrl,
        expiresAt: tokenData.expiresAt || nowIso,
      });
      setFeedback({
        type: 'success',
        messageKey: 'admin.users.inviteReadyMsg',
        messageParams: { name: user.displayName || user.email },
      });
      await fetchUsers();
    } catch {
      setFeedback({ type: 'error', messageKey: 'admin.users.inviteFail' });
    } finally {
      setInvitingUserId(null);
    }
  };

  const handleSendPasswordReset = async (user: AdminUser) => {
    if (!canModifyTargetUser(userProfile, user)) {
      setFeedback({ type: 'error', messageKey: 'admin.users.superAdminOnlyHint' });
      return;
    }
    if (!user.email || user.status === 'suspended') return;
    setResettingUserId(user.id);
    try {
      const result = await requestPasswordResetForClient({
        kind: 'email',
        value: user.email.trim().toLowerCase(),
      });
      if (result.kind === 'error') {
        setFeedback({ type: 'error', messageKey: 'admin.users.resetPasswordFail' });
        return;
      }
      await logActivity(
        'users',
        'invite',
        `Sent password reset link to ${user.email}`,
        user.id
      );
      setFeedback({
        type: 'success',
        messageKey: 'admin.users.resetPasswordSentMsg',
        messageParams: { email: user.email },
      });
    } catch {
      setFeedback({ type: 'error', messageKey: 'admin.users.resetPasswordFail' });
    } finally {
      setResettingUserId(null);
    }
  };

  const handleBulkStatusChange = async (nextStatus: 'active' | 'suspended') => {
    const targets = users.filter(
      (u) =>
        selectedIds.has(u.id) &&
        canModifyTargetUser(userProfile, u) &&
        u.id !== auth.currentUser?.uid &&
        (u.email || '').trim().toLowerCase() !== PRIMARY_SUPER_ADMIN_EMAIL &&
        u.status !== nextStatus
    );
    if (targets.length === 0) {
      setFeedback({ type: 'error', messageKey: 'admin.users.allProtectedErr' });
      return;
    }
    setBulkUpdating(true);
    try {
      const nowIso = new Date().toISOString();
      let succeeded = 0;
      for (const u of targets) {
        try {
          await updateDoc(doc(db, 'users', u.id), {
            status: nextStatus,
            updatedAt: nowIso,
          });
          await syncAccountStatusIndex({
            userId: u.id,
            email: u.email,
            phoneNumber: u.phoneNumber,
            status: nextStatus,
            role: u.role,
            passwordSetupCompleted: isPasswordSetupDone(u),
          }).catch(() => {});
          succeeded += 1;
        } catch {
          // Continue updating remaining selected users
        }
      }
      if (succeeded > 0) {
        await logActivity(
          'users',
          'edit',
          `Bulk updated ${succeeded} user account(s) to ${nextStatus}`
        );
      }
      setFeedback({
        type: succeeded === targets.length ? 'success' : succeeded > 0 ? 'warning' : 'error',
        messageKey: succeeded > 0 ? 'admin.users.bulkStatusUpdatedMsg' : 'admin.users.bulkStatusFail',
        messageParams: { count: formatNumber(succeeded) },
      });
      setSelectedIds(new Set());
      await fetchUsers();
    } finally {
      setBulkUpdating(false);
    }
  };

  const handleExportCsv = () => {
    if (filteredUsers.length === 0) {
      setFeedback({ type: 'warning', messageKey: 'admin.users.exportEmptyErr' });
      return;
    }
    const csv = buildUsersCsv(filteredUsers);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `umwezi-users-${dateStamp}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setFeedback({
      type: 'success',
      messageKey: 'admin.users.exportSuccessMsg',
      messageParams: { count: formatNumber(filteredUsers.length) },
    });
  };

  const handleConfirmDelete = async (reason?: string) => {
    if (!deleteTarget) return;
    if (!actorCanDeleteUsers) {
      setFeedback({ type: 'error', messageKey: 'errors.permissionDenied' });
      throw new Error(t('errors.permissionDenied'));
    }
    const guardKey = getProtectionReasonKey(deleteTarget);
    if (guardKey) {
      setFeedback({ type: 'error', messageKey: guardKey });
      throw new Error(t(guardKey));
    }
    const targetSnapshot = deleteTarget;
    const targetEmail = targetSnapshot.email;
    try {
      await permanentDeleteRecord('users', targetSnapshot.id, targetEmail, 'users', reason, async () => {
        await cleanupDeletedUsersRelatedData([targetSnapshot]);
      });
      setFeedback({
        type: 'success',
        messageKey: 'admin.users.deletedMsg',
        messageParams: { email: targetEmail },
      });
      setDeleteTarget(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(targetSnapshot.id);
        return next;
      });
      await fetchUsers();
    } catch (e: unknown) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.users.deleteFail'),
      });
      throw new Error(raw || t('admin.users.deleteFail'));
    }
  };

  const handleBulkDelete = async (reason?: string) => {
    if (!actorCanDeleteUsers) {
      setFeedback({ type: 'error', messageKey: 'errors.permissionDenied' });
      throw new Error(t('errors.permissionDenied'));
    }
    const selected = users.filter((u) => selectedIds.has(u.id));
    const deletable = selected.filter((u) => !getProtectionReasonKey(u));
    const skipped = selected.length - deletable.length;

    if (deletable.length === 0) {
      setFeedback({ type: 'error', messageKey: 'admin.users.allProtectedErr' });
      throw new Error(t('admin.users.allProtectedErr'));
    }

    const res = await bulkPermanentDeleteRecords(
      'users',
      deletable.map((u) => ({ id: u.id, title: u.email })),
      'users',
      reason,
      async (succeededIds) => {
        const deletedSet = new Set(succeededIds);
        await cleanupDeletedUsersRelatedData(deletable.filter((u) => deletedSet.has(u.id)));
      }
    );

    setFeedback({
      type: res.failed > 0 || skipped > 0 ? (res.succeeded > 0 ? 'warning' : 'error') : 'success',
      resolveMessage: ({ t: tr, formatNumber: fn }) =>
        `${tr('admin.users.bulkDeletedMsg', { count: fn(res.succeeded) })}${
          skipped > 0 ? ` ${tr('admin.users.skippedProtected', { count: fn(skipped) })}` : ''
        }`,
      resolveDetails: ({ t: tr, formatNumber: fn }) =>
        skipped > 0
          ? [...res.errors, tr('admin.users.skippedProtected', { count: fn(skipped) })]
          : res.errors,
    });
    if (res.succeeded === 0 && res.failed > 0) {
      throw new Error(res.errors[0] || t('admin.users.bulkDeleteFail'));
    }
    setSelectedIds(new Set());
    await fetchUsers();
  };

  const renderStatusBadge = (status: AdminUser['status']) => {
    const styles =
      status === 'active'
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
        : status === 'pending'
          ? 'bg-amber-50 text-amber-700 border-amber-200/70'
          : 'bg-red-50 text-red-700 border-red-200/70';

    const Icon = status === 'active' ? CheckCircle2 : status === 'pending' ? Clock : ShieldAlert;

    return (
      <span
        className={cn(
          'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-bold uppercase tracking-wider whitespace-nowrap',
          styles
        )}
      >
        <Icon size={12} />
        {translateStatus(language, status)}
      </span>
    );
  };

  const renderPasswordBadge = (user: AdminUser) => {
    const created = isPasswordSetupDone(user);
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-bold whitespace-nowrap',
          created
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
            : 'bg-amber-50 text-amber-700 border-amber-200/70'
        )}
      >
        {created ? <ShieldCheck size={12} /> : <KeyRound size={12} />}
        {created ? t('admin.users.pwdCreated') : t('admin.users.pwdNotCreated')}
      </span>
    );
  };

  const renderPermissionsSummary = (user: AdminUser) => {
    if (user.role === 'super_admin') {
      return <span className="text-[11px] text-slate-500">{t('admin.users.fullAccess')}</span>;
    }
    if (user.role === 'admin') {
      return (
        <div className="flex flex-wrap items-center gap-1 mt-1">
          <span className="text-[11px] text-slate-500">{t('admin.users.softRestoreAccess')}</span>
          {user.canManageUsers && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 text-[10px] font-bold">
              <ShieldCheck size={10} /> {t('admin.users.adminUserAccessBadge')}
            </span>
          )}
        </div>
      );
    }
    if (user.role === 'content_manager') {
      const mods = user.assignedModules || [];
      return (
        <div className="flex flex-wrap items-center gap-1 mt-1">
          {mods.length > 0 ? (
            mods.map((m) => (
              <span
                key={m}
                className="px-1.5 py-0.5 rounded bg-[#083D91]/10 text-[#083D91] text-[10px] font-bold"
              >
                {translateModuleLabel(language, m)}
              </span>
            ))
          ) : (
            <span className="text-[11px] text-slate-500">{t('common.all')}</span>
          )}
        </div>
      );
    }
    if (user.role === 'editor') {
      return (
        <span className="text-[11px] text-slate-500">
          {user.canDelete ? t('admin.users.softDeleteOwn') : t('common.edit')}
        </span>
      );
    }
    return <span className="text-[11px] text-slate-400">{t('admin.users.noAdminAccess')}</span>;
  };

  if (!hasAccess) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200/80 p-10 sm:p-16 text-center max-w-xl mx-auto my-8 space-y-4 shadow-sm">
        <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
          <Lock size={26} />
        </div>
        <h1 className="text-xl font-bold text-[#102B4E]">{t('admin.users.accessDeniedTitle')}</h1>
        <p className="text-sm text-slate-500 leading-relaxed">
          {t('admin.users.accessDeniedDesc')}
        </p>
      </div>
    );
  }

  if (loading) {
    return <div className="p-20 text-center animate-pulse text-slate-500">{t('admin.users.loading')}</div>;
  }

  const pageDeletableUsers = paginatedUsers.filter((u) => !getProtectionReasonKey(u));
  const allFilteredDeletable = filteredUsers.filter((u) => !getProtectionReasonKey(u));
  const assignableRoles = isSuperAdmin
    ? ALL_ROLES
    : ALL_ROLES.filter((r) => r !== 'super_admin');

  const showingStart = filteredUsers.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const showingEnd = Math.min(safePage * PAGE_SIZE, filteredUsers.length);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* Header & + Add User Button */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold text-[#102B4E]">
              {t('admin.users.title')}
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#083D91]/10 text-[#083D91] text-xs font-bold">
              <UsersIcon size={13} />
              {t('admin.users.totalCountBadge', { count: formatNumber(statusCounts.total) })}
            </span>
            <button
              type="button"
              onClick={() =>
                setPresenceFilter((prev) => (prev === 'online' ? 'all' : 'online'))
              }
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer',
                presenceFilter === 'online'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
              )}
            >
              <PresenceDot status={onlineUsersCount > 0 ? 'live' : 'offline'} />
              {t('admin.users.presence.onlineCountBadge', {
                count: formatNumber(onlineUsersCount),
              })}
            </button>
          </div>
          <p className="text-sm sm:text-base text-slate-500 mt-1">{t('admin.users.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={fetchUsers}
            disabled={loading}
            className="min-h-[44px] px-3.5 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            {t('admin.users.refreshBtn')}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="min-h-[44px] px-3.5 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer"
          >
            <Download size={15} />
            {t('admin.users.exportCsvBtn')}
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="min-h-[44px] px-5 py-2.5 bg-[#083D91] hover:bg-[#07366D] text-white rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg shadow-blue-900/15 transition-all active:scale-95 shrink-0 cursor-pointer"
          >
            <UserPlus size={18} />
            {t('admin.users.addUserBtn')}
          </button>
        </div>
      </div>

      {/* Status & Role Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={clearAllFilters}
          className={cn(
            'text-left p-3.5 rounded-2xl border transition-all cursor-pointer',
            statusFilter === 'all' && roleFilter === 'all' && passwordFilter === 'all'
              ? 'bg-[#083D91] text-white border-[#083D91] shadow-md'
              : 'bg-white text-slate-700 border-slate-200/80 hover:border-[#083D91]/40'
          )}
        >
          <span className={cn('text-[11px] font-bold uppercase tracking-wider block', statusFilter === 'all' && roleFilter === 'all' && passwordFilter === 'all' ? 'text-blue-100' : 'text-slate-400')}>
            {t('common.all')}
          </span>
          <span className="text-xl font-extrabold mt-0.5 block">{formatNumber(statusCounts.total)}</span>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('active')}
          className={cn(
            'text-left p-3.5 rounded-2xl border transition-all cursor-pointer',
            statusFilter === 'active'
              ? 'bg-emerald-600 text-white border-emerald-600 shadow-md'
              : 'bg-white text-slate-700 border-slate-200/80 hover:border-emerald-300'
          )}
        >
          <span className={cn('text-[11px] font-bold uppercase tracking-wider block', statusFilter === 'active' ? 'text-emerald-100' : 'text-emerald-600')}>
            {translateStatus(language, 'active')}
          </span>
          <span className="text-xl font-extrabold mt-0.5 block">{formatNumber(statusCounts.active)}</span>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('pending')}
          className={cn(
            'text-left p-3.5 rounded-2xl border transition-all cursor-pointer',
            statusFilter === 'pending'
              ? 'bg-amber-600 text-white border-amber-600 shadow-md'
              : 'bg-white text-slate-700 border-slate-200/80 hover:border-amber-300'
          )}
        >
          <span className={cn('text-[11px] font-bold uppercase tracking-wider block', statusFilter === 'pending' ? 'text-amber-100' : 'text-amber-600')}>
            {translateStatus(language, 'pending')}
          </span>
          <span className="text-xl font-extrabold mt-0.5 block">{formatNumber(statusCounts.pending)}</span>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('suspended')}
          className={cn(
            'text-left p-3.5 rounded-2xl border transition-all cursor-pointer',
            statusFilter === 'suspended'
              ? 'bg-red-600 text-white border-red-600 shadow-md'
              : 'bg-white text-slate-700 border-slate-200/80 hover:border-red-300'
          )}
        >
          <span className={cn('text-[11px] font-bold uppercase tracking-wider block', statusFilter === 'suspended' ? 'text-red-100' : 'text-red-600')}>
            {translateStatus(language, 'suspended')}
          </span>
          <span className="text-xl font-extrabold mt-0.5 block">{formatNumber(statusCounts.suspended)}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setRoleFilter((prev) => (prev === 'staff' ? 'all' : 'staff'));
            setStatusFilter('all');
          }}
          className={cn(
            'text-left p-3.5 rounded-2xl border transition-all cursor-pointer',
            roleFilter === 'staff'
              ? 'bg-[#102B4E] text-white border-[#102B4E] shadow-md'
              : 'bg-white text-slate-700 border-slate-200/80 hover:border-[#102B4E]/40'
          )}
        >
          <span className={cn('text-[11px] font-bold uppercase tracking-wider block', roleFilter === 'staff' ? 'text-slate-200' : 'text-[#083D91]')}>
            {t('admin.users.kpiStaff')}
          </span>
          <span className="text-xl font-extrabold mt-0.5 block">{formatNumber(statusCounts.staff)}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setPasswordFilter((prev) => (prev === 'pending_setup' ? 'all' : 'pending_setup'));
            setStatusFilter('active');
          }}
          className={cn(
            'text-left p-3.5 rounded-2xl border transition-all cursor-pointer',
            passwordFilter === 'pending_setup'
              ? 'bg-teal-600 text-white border-teal-600 shadow-md'
              : 'bg-white text-slate-700 border-slate-200/80 hover:border-teal-300'
          )}
        >
          <span className={cn('text-[11px] font-bold uppercase tracking-wider block', passwordFilter === 'pending_setup' ? 'text-teal-100' : 'text-teal-700')}>
            {t('admin.users.kpiNeedsSetup')}
          </span>
          <span className="text-xl font-extrabold mt-0.5 block">{formatNumber(statusCounts.needsSetup)}</span>
        </button>
      </div>

      <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Search & Filters */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
        <div className="flex flex-col xl:flex-row gap-3">
          <div className="relative flex-1 min-w-0">
            <Search
              size={18}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('admin.users.searchPlaceholder')}
              className="w-full min-h-[42px] pl-10 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#083D91]"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                aria-label={t('common.clear')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 xl:w-[780px] shrink-0">
            <select
              value={presenceFilter}
              onChange={(e) =>
                setPresenceFilter(e.target.value as 'all' | 'online' | PresenceDisplayStatus)
              }
              aria-label={t('admin.users.presence.filterAll')}
              className="min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:border-[#083D91]"
            >
              <option value="all">{t('admin.users.presence.filterAll')}</option>
              <option value="online">{t('admin.users.presence.filterOnline')}</option>
              <option value="live">{t('admin.users.presence.live')}</option>
              <option value="active">{t('admin.users.presence.active')}</option>
              <option value="idle">{t('admin.users.presence.idle')}</option>
              <option value="offline">{t('admin.users.presence.offline')}</option>
            </select>

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              aria-label={t('admin.users.colRole')}
              className="min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:border-[#083D91]"
            >
              <option value="all">{t('admin.users.filterRoleAll')}</option>
              <option value="staff">{t('admin.users.filterRoleStaff')}</option>
              {ALL_ROLES.map((r) => (
                <option key={r} value={r}>
                  {translateRole(language, r)}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label={t('admin.users.colStatus')}
              className="min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:border-[#083D91]"
            >
              <option value="all">{t('admin.users.filterStatusAll')}</option>
              {ALL_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {translateStatus(language, s)}
                </option>
              ))}
            </select>

            <select
              value={passwordFilter}
              onChange={(e) => setPasswordFilter(e.target.value as PasswordFilterOption)}
              aria-label={t('admin.users.colPasswordStatus')}
              className="min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:border-[#083D91]"
            >
              <option value="all">{t('admin.users.filterPwdAll')}</option>
              <option value="created">{t('admin.users.filterPwdCreated')}</option>
              <option value="pending_setup">{t('admin.users.filterPwdPending')}</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as UserSortOption)}
              aria-label={t('admin.users.sortNewest')}
              className="min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:border-[#083D91]"
            >
              <option value="newest">{t('admin.users.sortNewest')}</option>
              <option value="oldest">{t('admin.users.sortOldest')}</option>
              <option value="name">{t('admin.users.sortName')}</option>
              <option value="last_login">{t('admin.users.sortLastLogin')}</option>
            </select>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={clearAllFilters}
              className="text-xs font-bold text-[#083D91] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <X size={13} />
              {t('admin.users.clearFiltersBtn')}
            </button>
          </div>
        )}
      </div>

      {actorCanDeleteUsers && (
        <div className="space-y-2.5">
          <BulkActionBar
            selectedCount={selectedIds.size}
            pageCount={pageDeletableUsers.length}
            totalFilteredCount={allFilteredDeletable.length}
            allFilteredSelected={
              allFilteredDeletable.length > 0 &&
              allFilteredDeletable.every((u) => selectedIds.has(u.id))
            }
            onSelectPage={(checked) => {
              const next = new Set(selectedIds);
              if (checked) {
                pageDeletableUsers.forEach((u) => next.add(u.id));
              } else {
                pageDeletableUsers.forEach((u) => next.delete(u.id));
              }
              setSelectedIds(next);
            }}
            onSelectAllFiltered={() => setSelectedIds(new Set(allFilteredDeletable.map((u) => u.id)))}
            onClearSelection={() => setSelectedIds(new Set())}
            onBulkDelete={() => setBulkDeleteOpen(true)}
            canDelete={actorCanDeleteUsers}
          />
          {selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 justify-end">
              <button
                type="button"
                disabled={bulkUpdating}
                onClick={() => handleBulkStatusChange('active')}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 size={14} />
                {t('admin.users.bulkActivateBtn')}
              </button>
              <button
                type="button"
                disabled={bulkUpdating}
                onClick={() => handleBulkStatusChange('suspended')}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <ShieldAlert size={14} />
                {t('admin.users.bulkSuspendBtn')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Mobile List View */}
      <div className="lg:hidden">
        {paginatedUsers.length === 0 ? (
          <div className="bg-white p-12 rounded-2xl border border-slate-200/80 text-center text-slate-400 italic">
            {t('admin.users.empty')}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden shadow-sm">
            {paginatedUsers.map((user) => {
              const protection = getProtectionReason(user);
              const canEditRow = canModifyTargetUser(userProfile, user);
              const isPrimary = (user.email || '').toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL;
              const initials = (user.displayName || user.email || 'U')[0].toUpperCase();
              const presenceStatus = getUserPresenceStatus(user.id);
              const lastSeen = getUserLastSeenText(user.id);

              return (
                <div key={user.id} className="p-4 space-y-3 hover:bg-slate-50/70 transition-colors">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <input
                        type="checkbox"
                        disabled={Boolean(protection) || !actorCanDeleteUsers}
                        checked={selectedIds.has(user.id)}
                        onChange={() => {
                          const next = new Set(selectedIds);
                          if (next.has(user.id)) next.delete(user.id);
                          else next.add(user.id);
                          setSelectedIds(next);
                        }}
                        className="w-4 h-4 mt-1 rounded border-slate-300 text-[#083D91] disabled:opacity-30 flex-shrink-0"
                      />
                      <div className="relative shrink-0">
                        <div className="w-10 h-10 bg-[#083D91]/10 text-[#083D91] rounded-full flex items-center justify-center font-bold text-sm overflow-hidden border border-slate-200">
                          {user.avatarUrl ? (
                            <img
                              src={user.avatarUrl}
                              alt={user.displayName || user.email}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                            />
                          ) : (
                            <span>{initials}</span>
                          )}
                        </div>
                        <span className="absolute -bottom-0.5 -right-0.5 p-0.5 bg-white rounded-full shadow-sm">
                          <PresenceDot status={presenceStatus} />
                        </span>
                      </div>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setDetailUser(user)}
                          className="text-left text-sm font-bold text-[#102B4E] hover:text-[#083D91] inline-flex items-center gap-1.5 max-w-full cursor-pointer"
                        >
                          <PresenceDot status={presenceStatus} />
                          <span className="truncate">{user.displayName || t('common.notSpecified')}</span>
                        </button>
                        <p className="text-xs text-slate-600 break-all flex items-center gap-1 mt-0.5">
                          <Mail size={11} className="text-slate-400 shrink-0" />
                          {user.email}
                        </p>
                        <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                          <Phone size={11} className="text-slate-400 shrink-0" />
                          {user.phoneNumber || '—'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <PresenceBadge status={presenceStatus} onClick={() => setDetailUser(user)} />
                      {user.status !== 'active' && renderStatusBadge(user.status)}
                      {renderPasswordBadge(user)}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pl-7 text-xs">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">
                        {t('admin.users.colRole')}
                      </span>
                      <select
                        className="w-full min-h-[36px] bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-bold text-[#083D91] focus:outline-none disabled:opacity-60"
                        value={user.role}
                        disabled={isPrimary || !canEditRow}
                        onChange={(e) => updateRole(user.id, e.target.value as AdminUser['role'])}
                      >
                        {ALL_ROLES.map((r) => (
                          <option
                            key={r}
                            value={r}
                            disabled={!isSuperAdmin && r === 'super_admin'}
                          >
                            {translateRole(language, r)}
                          </option>
                        ))}
                      </select>
                      {renderPermissionsSummary(user)}
                    </div>

                    <div className="grid grid-cols-2 gap-2 bg-slate-50/80 rounded-xl p-2.5 border border-slate-100">
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                          {t('admin.users.presence.colLastSeen')}
                        </span>
                        <span className="text-xs font-semibold text-slate-800 block">
                          {lastSeen.label}
                        </span>
                        {lastSeen.exact && (
                          <span className="text-[10px] text-slate-400 block">{lastSeen.exact}</span>
                        )}
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                          {t('admin.users.colLastLogin')}
                        </span>
                        <span className="text-xs font-medium text-slate-700">
                          {user.lastLoginAt
                            ? formatDate(user.lastLoginAt, 'datetime')
                            : t('admin.users.neverLoggedIn')}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setDetailUser(user)}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
                    >
                      <Eye size={13} />
                    </button>

                    {!isPasswordSetupDone(user) && user.status === 'active' && canEditRow && (
                      <button
                        type="button"
                        disabled={invitingUserId === user.id}
                        onClick={() => handleSendSetupInvite(user)}
                        className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200/70 disabled:opacity-40 cursor-pointer"
                      >
                        <Send size={13} />
                        {invitingUserId === user.id ? t('common.saving') : t('admin.users.resendInviteBtn')}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!canEditRow}
                      onClick={() => openEditModal(user)}
                      className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-40 cursor-pointer"
                    >
                      <Edit size={13} /> {t('common.edit')}
                    </button>

                    {user.status !== 'active' ? (
                      <button
                        type="button"
                        disabled={!canEditRow}
                        onClick={() => handlePublishUser(user)}
                        className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40 cursor-pointer"
                      >
                        <CheckCircle2 size={13} /> {t('admin.users.publishBtn')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canEditRow}
                        onClick={() => openEditModal(user)}
                        className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 bg-[#083D91]/10 hover:bg-[#083D91]/20 text-[#083D91] disabled:opacity-40 cursor-pointer"
                      >
                        <RefreshCw size={13} /> {t('admin.users.updateBtn')}
                      </button>
                    )}

                    {user.status === 'active' && user.id !== auth.currentUser?.uid && canEditRow && !isPrimary && (
                      <button
                        type="button"
                        onClick={() => toggleStatus(user)}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 bg-amber-50 hover:bg-amber-100 text-amber-700 cursor-pointer"
                      >
                        <ShieldAlert size={13} /> {t('admin.users.suspend')}
                      </button>
                    )}

                    {protection || !actorCanDeleteUsers ? (
                      <span
                        className="min-h-[34px] px-2.5 py-1 bg-slate-50 text-slate-400 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-not-allowed"
                        title={protection || t('errors.permissionDenied')}
                      >
                        <Lock size={13} /> {t('admin.users.protected')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(user)}
                        className="min-h-[34px] px-3 py-1 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={13} /> {t('common.delete')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Desktop Table View */}
      <div className="hidden lg:block bg-white rounded-3xl border border-slate-200/70 shadow-sm overflow-x-auto">
        <table className="w-full text-left min-w-[1060px]">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200/70">
              <th className="w-10 px-4 py-4"></th>
              <th className="px-4 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                {t('admin.users.presence.colUser')}
              </th>
              <th className="px-4 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                {t('admin.users.colRole')}
              </th>
              <th className="px-4 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                {t('admin.users.colStatus')}
              </th>
              <th className="px-4 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                {t('admin.users.presence.colLastSeen')}
              </th>
              <th className="px-4 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                {t('admin.users.colPasswordStatus')}
              </th>
              <th className="px-4 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                {t('admin.users.colRegistered')}
              </th>
              <th className="px-4 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest text-right">
                {t('admin.users.colActions')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginatedUsers.map((user) => {
              const protection = getProtectionReason(user);
              const canEditRow = canModifyTargetUser(userProfile, user);
              const isPrimary = (user.email || '').toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL;
              const initials = (user.displayName || user.email || 'U')[0].toUpperCase();
              const presenceStatus = getUserPresenceStatus(user.id);
              const lastSeen = getUserLastSeenText(user.id);

              return (
                <tr key={user.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-4 py-3.5">
                    <input
                      type="checkbox"
                      disabled={Boolean(protection) || !actorCanDeleteUsers}
                      checked={selectedIds.has(user.id)}
                      onChange={() => {
                        const next = new Set(selectedIds);
                        if (next.has(user.id)) next.delete(user.id);
                        else next.add(user.id);
                        setSelectedIds(next);
                      }}
                      className="w-4 h-4 rounded border-slate-300 text-[#083D91] disabled:opacity-30"
                    />
                  </td>

                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-3">
                      <div className="relative shrink-0">
                        <div className="w-9 h-9 bg-[#083D91]/10 text-[#083D91] rounded-full flex items-center justify-center font-bold text-xs overflow-hidden border border-slate-200">
                          {user.avatarUrl ? (
                            <img
                              src={user.avatarUrl}
                              alt={user.displayName || user.email}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                            />
                          ) : (
                            <span>{initials}</span>
                          )}
                        </div>
                        <span className="absolute -bottom-0.5 -right-0.5 p-0.5 bg-white rounded-full shadow-sm">
                          <PresenceDot status={presenceStatus} />
                        </span>
                      </div>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setDetailUser(user)}
                          className="text-left text-sm font-bold text-[#102B4E] hover:text-[#083D91] inline-flex items-center gap-1.5 max-w-[240px] cursor-pointer"
                          title={t('admin.users.viewDetailsTooltip')}
                        >
                          <PresenceDot status={presenceStatus} />
                          <span className="truncate">{user.displayName || t('common.notSpecified')}</span>
                        </button>
                        <p className="text-xs text-slate-600 break-all max-w-[240px]">{user.email}</p>
                        {user.phoneNumber && (
                          <p className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                            <Phone size={10} className="text-slate-400" />
                            {user.phoneNumber}
                          </p>
                        )}
                        {renderPermissionsSummary(user)}
                      </div>
                    </div>
                  </td>

                  <td className="px-4 py-3.5">
                    <select
                      className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#083D91] focus:outline-none focus:border-[#083D91] disabled:opacity-60"
                      value={user.role}
                      disabled={isPrimary || !canEditRow}
                      onChange={(e) => updateRole(user.id, e.target.value as AdminUser['role'])}
                    >
                      {ALL_ROLES.map((r) => (
                        <option
                          key={r}
                          value={r}
                          disabled={!isSuperAdmin && r === 'super_admin'}
                        >
                          {translateRole(language, r)}
                        </option>
                      ))}
                    </select>
                  </td>

                  <td className="px-4 py-3.5">
                    <div className="flex flex-col items-start gap-1">
                      <PresenceBadge status={presenceStatus} onClick={() => setDetailUser(user)} />
                      {user.status !== 'active' && renderStatusBadge(user.status)}
                    </div>
                  </td>

                  <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setDetailUser(user)}
                      className="text-left group cursor-pointer"
                      title={lastSeen.exact || t('admin.users.viewActivityTooltip')}
                    >
                      <span
                        className={cn(
                          'font-semibold block',
                          presenceStatus === 'live' || presenceStatus === 'active'
                            ? 'text-emerald-700'
                            : presenceStatus === 'idle'
                              ? 'text-amber-700'
                              : 'text-slate-700'
                        )}
                      >
                        {lastSeen.label}
                      </span>
                      {lastSeen.exact && (
                        <span className="text-[11px] text-slate-400 group-hover:text-slate-600 block">
                          {lastSeen.exact}
                        </span>
                      )}
                    </button>
                  </td>

                  <td className="px-4 py-3.5">{renderPasswordBadge(user)}</td>

                  <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                    {formatDate(user.createdAt, 'short', '—')}
                  </td>

                  <td className="px-4 py-3.5 text-right whitespace-nowrap">
                    <div className="flex justify-end items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDetailUser(user)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-[#083D91] hover:bg-[#083D91]/10 transition-all cursor-pointer"
                        title={t('admin.users.viewDetailsTooltip')}
                        aria-label={t('admin.users.viewDetailsTooltip')}
                      >
                        <Eye size={15} />
                      </button>

                      {!isPasswordSetupDone(user) && user.status === 'active' && canEditRow && (
                        <button
                          type="button"
                          disabled={invitingUserId === user.id}
                          onClick={() => handleSendSetupInvite(user)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200/70 inline-flex items-center gap-1 transition-all disabled:opacity-40 cursor-pointer"
                          title={t('admin.users.resendInviteBtn')}
                        >
                          <Send size={13} />
                          {invitingUserId === user.id ? t('common.saving') : t('admin.users.resendInviteShort')}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={!canEditRow}
                        onClick={() => openEditModal(user)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center gap-1 transition-all disabled:opacity-40 cursor-pointer"
                        title={t('common.edit')}
                      >
                        <Edit size={13} />
                        {t('common.edit')}
                      </button>

                      {user.status !== 'active' ? (
                        <button
                          type="button"
                          disabled={!canEditRow}
                          onClick={() => handlePublishUser(user)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 transition-all disabled:opacity-40 cursor-pointer"
                          title={t('admin.users.activate')}
                        >
                          <CheckCircle2 size={13} />
                          {t('admin.users.activate')}
                        </button>
                      ) : (
                        user.id !== auth.currentUser?.uid &&
                        canEditRow &&
                        !isPrimary && (
                          <button
                            type="button"
                            onClick={() => toggleStatus(user)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/70 inline-flex items-center gap-1 transition-all cursor-pointer"
                            title={t('admin.users.suspend')}
                          >
                            <ShieldAlert size={13} />
                            {t('admin.users.suspend')}
                          </button>
                        )
                      )}

                      {protection || !actorCanDeleteUsers ? (
                        <span
                          className="px-2.5 py-1.5 bg-slate-50 text-slate-400 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-not-allowed"
                          title={protection || t('errors.permissionDenied')}
                        >
                          <Lock size={13} /> {t('admin.users.protected')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(user)}
                          className="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-all cursor-pointer"
                        >
                          <Trash2 size={13} /> {t('common.delete')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {paginatedUsers.length === 0 && (
          <div className="p-16 text-center space-y-2">
            <p className="text-slate-500 font-semibold">{t('admin.users.empty')}</p>
            {hasActiveFilters && (
              <>
                <p className="text-xs text-slate-400">{t('admin.users.noMatchesDesc')}</p>
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="mt-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#083D91] cursor-pointer"
                >
                  {t('admin.users.clearFiltersBtn')}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Pagination & Results Footer */}
      {filteredUsers.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
          <p className="text-xs font-medium text-slate-500">
            {t('common.showingResults', {
              start: formatNumber(showingStart),
              end: formatNumber(showingEnd),
              total: formatNumber(filteredUsers.length),
            })}
          </p>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="min-h-[38px] px-3 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              >
                {t('common.previous')}
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setCurrentPage(p)}
                  className={cn(
                    'min-w-[38px] min-h-[38px] px-2 rounded-xl text-xs font-bold transition-all',
                    p === safePage
                      ? 'bg-[#083D91] text-white shadow-sm'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  )}
                >
                  {formatNumber(p)}
                </button>
              ))}
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[38px] px-3 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              >
                {t('common.next')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Single Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title={t('admin.users.modalDeleteTitle')}
        itemName={deleteTarget?.displayName ? `${deleteTarget.displayName} (${deleteTarget.email})` : deleteTarget?.email}
        description={t('admin.users.modalDeleteDesc')}
        confirmLabel={t('admin.users.modalDeleteBtn')}
        requireTypeDelete
      />

      {/* Bulk Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        onConfirm={handleBulkDelete}
        title={t('admin.users.modalBulkDeleteTitle', { count: formatNumber(selectedIds.size) })}
        description={t('admin.users.modalBulkDeleteDesc')}
        confirmLabel={t('admin.users.modalBulkDeleteBtn')}
        requireTypeDelete
      />

      {/* Add / Edit User Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
        >
          <div className="bg-white w-full max-w-xl rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 max-h-[92vh] flex flex-col border border-slate-100">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div>
                <h3 className="text-lg font-bold text-[#102B4E]">
                  {editingUser ? t('admin.users.editUserModalTitle') : t('admin.users.addModalTitle')}
                </h3>
                {editingUser && (
                  <p className="text-xs text-slate-500 mt-0.5">{editingUser.email}</p>
                )}
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={savingUser}
                aria-label={t('common.close')}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveUserForm} className="p-6 space-y-5 overflow-y-auto">
              <ImageUploadField
                label={t('admin.users.photoLabel')}
                kind="avatar"
                aspectHint="1:1"
                cameraFacing="user"
                registerMedia={false}
                value={formState.avatarUrl}
                onChange={(url) => setFormState((prev) => ({ ...prev, avatarUrl: url }))}
                helperText={t('admin.users.photoHelper')}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block">
                    {t('admin.users.displayNameLabel')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formState.displayName}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, displayName: e.target.value }))
                    }
                    placeholder={t('admin.users.displayNamePlaceholder')}
                    className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-[#083D91]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block">
                    {t('admin.users.emailLabel')} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    disabled={
                      Boolean(editingUser) &&
                      (editingUser?.email || '').toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL
                    }
                    value={formState.email}
                    onChange={(e) => setFormState((prev) => ({ ...prev, email: e.target.value }))}
                    placeholder={t('admin.users.emailPlaceholder')}
                    className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-[#083D91] disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block">
                    {t('admin.users.phoneLabel')}
                  </label>
                  <input
                    type="tel"
                    value={formState.phoneNumber}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, phoneNumber: e.target.value }))
                    }
                    placeholder={t('admin.users.phonePlaceholder')}
                    className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-[#083D91]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block">
                    {t('admin.users.roleLabel')} <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={formState.role}
                    disabled={
                      Boolean(editingUser) &&
                      (editingUser?.email || '').toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL
                    }
                    onChange={(e) => {
                      const nextRole = e.target.value as AdminUser['role'];
                      setFormState((prev) => ({
                        ...prev,
                        role: nextRole,
                        canDelete:
                          nextRole === 'super_admin' || nextRole === 'admin'
                            ? true
                            : nextRole === 'user'
                              ? false
                              : prev.canDelete,
                        canManageUsers:
                          nextRole === 'super_admin'
                            ? true
                            : nextRole === 'admin'
                              ? prev.canManageUsers
                              : false,
                      }));
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-[#083D91] focus:outline-none focus:border-[#083D91] disabled:opacity-60"
                  >
                    {assignableRoles.map((r) => (
                      <option key={r} value={r}>
                        {translateRole(language, r)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block">
                    {t('admin.users.statusLabel')} <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={formState.status}
                    disabled={
                      Boolean(editingUser) &&
                      (editingUser?.id === auth.currentUser?.uid ||
                        (editingUser?.email || '').toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL)
                    }
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        status: e.target.value as AdminUser['status'],
                      }))
                    }
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-800 focus:outline-none focus:border-[#083D91] disabled:opacity-60"
                  >
                    {ALL_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {translateStatus(language, s)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Permissions Block */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                  {t('admin.users.permissionsLabel')}
                </p>

                {formState.role === 'super_admin' && (
                  <p className="text-xs font-medium text-slate-600">{t('admin.users.fullAccess')}</p>
                )}

                {formState.role === 'admin' && (
                  <div className="space-y-2.5">
                    <p className="text-xs font-medium text-slate-600">
                      {t('admin.users.softRestoreAccess')}
                    </p>
                    {isSuperAdmin ? (
                      <label className="inline-flex items-center gap-2.5 text-xs font-bold text-[#102B4E] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formState.canManageUsers}
                          onChange={(e) =>
                            setFormState((prev) => ({
                              ...prev,
                              canManageUsers: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 rounded border-slate-300 text-[#083D91]"
                        />
                        {t('admin.users.canManageUsersLabel')}
                      </label>
                    ) : (
                      <p className="text-[11px] text-slate-400">{t('admin.users.superAdminOnlyHint')}</p>
                    )}
                  </div>
                )}

                {(formState.role === 'editor' || formState.role === 'content_manager') && (
                  <div className="space-y-3">
                    <label className="inline-flex items-center gap-2.5 text-xs font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formState.canDelete}
                        onChange={(e) =>
                          setFormState((prev) => ({ ...prev, canDelete: e.target.checked }))
                        }
                        className="w-4 h-4 rounded border-slate-300 text-teal-600"
                      />
                      {formState.role === 'editor'
                        ? t('admin.users.softDeleteOwn')
                        : t('admin.users.softDeleteAssigned')}
                    </label>

                    {formState.role === 'content_manager' && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-end gap-3 text-[11px] font-bold">
                          <button
                            type="button"
                            onClick={() =>
                              setFormState((prev) => ({
                                ...prev,
                                assignedModules: [...MODULE_CHOICES],
                              }))
                            }
                            className="text-[#083D91] hover:underline cursor-pointer"
                          >
                            {t('admin.users.selectAllModules')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setFormState((prev) => ({ ...prev, assignedModules: [] }))
                            }
                            className="text-slate-500 hover:underline cursor-pointer"
                          >
                            {t('admin.users.clearModules')}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {MODULE_CHOICES.map((mod) => {
                            const active = formState.assignedModules.includes(mod);
                            return (
                              <button
                                key={mod}
                                type="button"
                                onClick={() => {
                                  setFormState((prev) => ({
                                    ...prev,
                                    assignedModules: prev.assignedModules.includes(mod)
                                      ? prev.assignedModules.filter((m) => m !== mod)
                                      : [...prev.assignedModules, mod],
                                  }));
                                }}
                                className={cn(
                                  'min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer',
                                  active
                                    ? 'bg-[#083D91] text-white shadow-sm'
                                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                                )}
                              >
                                {translateModuleLabel(language, mod)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {formState.role === 'user' && (
                  <p className="text-xs text-slate-500">{t('admin.users.noAdminAccess')}</p>
                )}
              </div>

                <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 flex items-start gap-2.5 text-xs text-emerald-900">
                  <KeyRound size={15} className="text-[#0D8A4E] shrink-0 mt-0.5" />
                  <p className="leading-relaxed">{t('admin.users.passwordPrivacyNotice')}</p>
                </div>

              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">
                  {formError}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={savingUser}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="min-h-[42px] px-6 py-2 bg-[#083D91] hover:bg-[#07366D] text-white text-xs font-bold rounded-xl shadow-md disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {savingUser ? (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <CheckCircle2 size={15} />
                  )}
                  {savingUser ? t('common.saving') : t('admin.users.publishUpdateBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Setup Invitation Link Modal */}
      {inviteDialog && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
        >
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-slate-100 animate-in zoom-in-95 duration-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-emerald-50/70">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                  <Send size={17} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#102B4E]">
                    {t('admin.users.inviteModalTitle')}
                  </h3>
                  <p className="text-xs text-slate-500">{inviteDialog.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInviteDialog(null)}
                aria-label={t('common.close')}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {t('admin.users.inviteModalDesc', { name: inviteDialog.name })}
              </p>

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block">
                  {t('admin.users.inviteLinkLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={inviteDialog.inviteUrl}
                    className="flex-1 min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(inviteDialog.inviteUrl).catch(() => {});
                      setCopiedInvite(true);
                    }}
                    className="min-h-[42px] px-4 py-2 bg-[#083D91] hover:bg-[#07366D] text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {copiedInvite ? <Check size={15} /> : <Copy size={15} />}
                    {copiedInvite ? t('admin.users.copiedBtn') : t('admin.users.copyLinkBtn')}
                  </button>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setInviteDialog(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  {t('common.close')}
                </button>
                <a
                  href={`mailto:${encodeURIComponent(inviteDialog.email)}?subject=${encodeURIComponent(
                    t('admin.users.inviteEmailSubject')
                  )}&body=${encodeURIComponent(
                    t('admin.users.inviteEmailBody', {
                      name: inviteDialog.name,
                      url: inviteDialog.inviteUrl,
                    })
                  )}`}
                  className="min-h-[40px] px-5 py-2 bg-[#0D8A4E] hover:bg-[#0A703F] text-white text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <Mail size={15} />
                  {t('admin.users.openEmailAppBtn')}
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
      <UserDetailDrawer
        user={detailUser}
        presence={detailUser ? presenceMap.get(detailUser.id) : null}
        canEdit={detailUser ? canModifyTargetUser(userProfile, detailUser) : false}
        canDelete={actorCanDeleteUsers}
        isSelf={Boolean(detailUser && detailUser.id === auth.currentUser?.uid)}
        protectionReason={detailUser ? getProtectionReason(detailUser) : null}
        inviting={Boolean(detailUser && invitingUserId === detailUser.id)}
        resettingPassword={Boolean(detailUser && resettingUserId === detailUser.id)}
        onClose={() => setDetailUser(null)}
        onEdit={(u) => {
          setDetailUser(null);
          openEditModal(u);
        }}
        onToggleStatus={toggleStatus}
        onSendInvite={handleSendSetupInvite}
        onSendPasswordReset={handleSendPasswordReset}
        onDelete={(u) => {
          setDetailUser(null);
          setDeleteTarget(u);
        }}
      />
    </div>
  );
}
