import React, { useEffect, useMemo, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowRight,
  Bell,
  CheckCheck,
  LogIn,
  MailOpen,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { useUserAuth } from '@/src/lib/UserAuthContext';
import { UserNotification } from '@/src/types';
import { ActionFeedbackBanner, FeedbackState } from '@/src/components/admin/BulkActionBar';
import { safeFormatDate } from '@/src/lib/utils';

export function NotificationsPage() {
  const navigate = useNavigate();
  const { user, profile, authReady } = useUserAuth();
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  useEffect(() => {
    if (!authReady) return;
    if (!user || !user.emailVerified || profile?.status !== 'active') {
      setNotifications([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const unsub = onSnapshot(
      collection(db, 'users', user.uid, 'notifications'),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as UserNotification))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setNotifications(items);
        setLoading(false);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/notifications`);
        } catch {
          setFeedback({
            type: 'error',
            message: 'Unable to load notifications right now. Please try again.',
          });
        }
        setLoading(false);
      }
    );

    return () => unsub();
  }, [authReady, profile?.status, user]);

  const unreadItems = useMemo(() => notifications.filter((n) => !n.read), [notifications]);
  const visibleItems = useMemo(
    () => (showUnreadOnly ? unreadItems : notifications),
    [notifications, showUnreadOnly, unreadItems]
  );

  const handleMarkRead = async (notif: UserNotification) => {
    if (!user || notif.read) return;
    setBusyId(notif.id);
    try {
      await updateDoc(doc(db, 'users', user.uid, 'notifications', notif.id), {
        read: true,
      });
    } catch {
      setFeedback({ type: 'error', message: 'Could not mark notification as read.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (!user || unreadItems.length === 0) return;
    setMarkingAll(true);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      unreadItems.forEach((n) => {
        batch.update(doc(db, 'users', user.uid, 'notifications', n.id), { read: true });
      });
      await batch.commit();
      setFeedback({ type: 'success', message: 'All notifications marked as read.' });
    } catch {
      setFeedback({ type: 'error', message: 'Could not mark all notifications as read.' });
    } finally {
      setMarkingAll(false);
    }
  };

  const handleDelete = async (notif: UserNotification) => {
    if (!user) return;
    setBusyId(notif.id);
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'notifications', notif.id));
    } catch {
      setFeedback({ type: 'error', message: 'Could not delete notification.' });
    } finally {
      setBusyId(null);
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
            <Bell size={26} />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-extrabold text-[#0F2B5B]">Notifications</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sign in to receive application status updates and important alerts from Umwezi.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={() => navigate('/login?redirect=%2Fnotifications')}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-sm font-bold transition-colors cursor-pointer"
            >
              <LogIn size={16} />
              <span>Login</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/signup?redirect=%2Fnotifications')}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] text-sm font-bold border border-[#DCE5F2] transition-colors cursor-pointer"
            >
              <span>Sign Up</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#F4F7FC] min-h-screen py-10 sm:py-12 px-4 sm:px-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white rounded-2xl border border-[#DCE5F2] p-5 sm:p-6 shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center shrink-0">
              <Bell size={22} />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F2B5B]">Notifications</h1>
              <p className="text-xs sm:text-sm text-slate-500">
                {unreadItems.length} unread {unreadItems.length === 1 ? 'update' : 'updates'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {unreadItems.length > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <CheckCheck size={14} />
                <span>{markingAll ? 'Updating...' : 'Mark All Read'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowUnreadOnly((prev) => !prev)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                showUnreadOnly
                  ? 'bg-[#EAF2FF] border-[#083D91] text-[#083D91]'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {showUnreadOnly ? 'Showing Unread' : 'Unread Only'}
            </button>
          </div>
        </div>

        <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-24 rounded-2xl bg-white border border-[#DCE5F2] animate-pulse" />
            ))}
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#DCE5F2] p-12 text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center mx-auto">
              <Bell size={24} />
            </div>
            <h2 className="text-lg font-extrabold text-[#0F2B5B]">
              {showUnreadOnly ? 'All caught up' : 'No notifications yet'}
            </h2>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              {showUnreadOnly
                ? 'You have no unread notifications right now.'
                : 'Application updates and important announcements from Umwezi will appear here.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleItems.map((notif) => (
              <div
                key={notif.id}
                className={`bg-white rounded-2xl border p-5 shadow-xs transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                  notif.read ? 'border-[#DCE5F2]' : 'border-[#083D91]/40 bg-[#F8FBFF]'
                }`}
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2">
                    {!notif.read && (
                      <span className="w-2 h-2 rounded-full bg-[#083D91] shrink-0" aria-label="Unread" />
                    )}
                    <h2 className="text-sm sm:text-base font-extrabold text-[#0F2B5B]">
                      {notif.title}
                    </h2>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{notif.message}</p>
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-400">
                    <span>{safeFormatDate(notif.createdAt, 'MMM d, yyyy HH:mm', 'Recently')}</span>
                    {notif.link && notif.link.startsWith('/') && (
                      <NavLink
                        to={notif.link}
                        onClick={() => handleMarkRead(notif)}
                        className="inline-flex items-center gap-1 font-bold text-[#083D91] hover:underline"
                      >
                        <span>View details</span>
                        <ArrowRight size={12} />
                      </NavLink>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!notif.read && (
                    <button
                      type="button"
                      disabled={busyId === notif.id}
                      onClick={() => handleMarkRead(notif)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      <MailOpen size={13} />
                      <span>Mark Read</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === notif.id}
                    onClick={() => handleDelete(notif)}
                    aria-label="Delete notification"
                    className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
