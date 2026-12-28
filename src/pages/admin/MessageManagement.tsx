import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, deleteDoc, doc, getDocs, updateDoc } from 'firebase/firestore';
import {
  Archive,
  Mail,
  MailOpen,
  MessageSquare,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { logActivity } from '@/src/lib/services';
import { ContactMessage } from '@/src/types';
import { DeleteConfirmModal } from '@/src/components/admin/DeleteConfirmModal';
import { ActionFeedbackBanner, FeedbackState } from '@/src/components/admin/BulkActionBar';
import { useAdminAuth } from './AdminLayout';
import { safeFormatDate } from '@/src/lib/utils';

const STATUS_BADGE: Record<ContactMessage['status'], string> = {
  unread: 'bg-blue-50 text-[#083D91] border-blue-200',
  read: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  archived: 'bg-slate-100 text-slate-600 border-slate-200',
};

export function MessageManagement() {
  const { userProfile, userRole } = useAdminAuth();
  const canDelete =
    userRole === 'super_admin' || (userRole === 'admin' && userProfile?.canDelete === true);

  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ContactMessage['status']>('all');
  const [selectedMsg, setSelectedMsg] = useState<ContactMessage | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ContactMessage | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const fetchMessages = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDocs(collection(db, 'messages'));
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as ContactMessage))
        .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      setMessages(rows);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'messages');
      } catch {
        setFeedback({
          type: 'error',
          message: 'Unable to load contact messages right now. Please try again.',
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMessages();
  }, [fetchMessages]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return messages.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.subject.toLowerCase().includes(q) ||
        m.message.toLowerCase().includes(q)
      );
    });
  }, [messages, searchTerm, statusFilter]);

  const updateStatus = async (msg: ContactMessage, nextStatus: ContactMessage['status']) => {
    setUpdatingId(msg.id);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'messages', msg.id), {
        name: msg.name,
        email: msg.email,
        subject: msg.subject,
        message: msg.message,
        timestamp: msg.timestamp,
        status: nextStatus,
      });
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, status: nextStatus } : m))
      );
      setSelectedMsg((prev) => (prev && prev.id === msg.id ? { ...prev, status: nextStatus } : prev));
      await logActivity(
        'messages',
        'edit',
        `Marked inquiry from ${msg.name} as ${nextStatus}`,
        msg.id
      ).catch(() => {});
    } catch {
      setFeedback({ type: 'error', message: 'Failed to update message status.' });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleOpenMessage = async (msg: ContactMessage) => {
    setSelectedMsg(msg);
    if (msg.status === 'unread') {
      await updateStatus(msg, 'read');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    await deleteDoc(doc(db, 'messages', deleteTarget.id));
    await logActivity(
      'messages',
      'delete',
      `Deleted inquiry from ${deleteTarget.name}: ${deleteTarget.subject}`,
      deleteTarget.id
    ).catch(() => {});
    setMessages((prev) => prev.filter((m) => m.id !== deleteTarget.id));
    if (selectedMsg?.id === deleteTarget.id) setSelectedMsg(null);
    setFeedback({
      type: 'success',
      message: `Deleted message from "${deleteTarget.name}".`,
    });
  };

  const counts = useMemo(
    () => ({
      all: messages.length,
      unread: messages.filter((m) => m.status === 'unread').length,
      read: messages.filter((m) => m.status === 'read').length,
      archived: messages.filter((m) => m.status === 'archived').length,
    }),
    [messages]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#102B4E]">Contact Messages</h1>
          <p className="text-sm text-slate-500 mt-1">
            View, organize, and reply to inquiries submitted from the public Contact page.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchMessages}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {(['all', 'unread', 'read', 'archived'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer capitalize ${
              statusFilter === st
                ? 'bg-[#083D91] border-[#083D91] text-white shadow-sm'
                : 'bg-white border-slate-200 text-slate-700 hover:border-[#083D91]/40'
            }`}
          >
            <div className={`text-[11px] font-bold ${statusFilter === st ? 'text-white/80' : 'text-slate-500'}`}>
              {st === 'all' ? 'All Messages' : st}
            </div>
            <div className="text-xl font-extrabold mt-0.5 tabular-nums">{counts[st]}</div>
          </button>
        ))}
      </div>

      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div className="relative">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by sender, email, subject, or message content..."
            className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:bg-white focus:border-[#083D91]"
          />
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 flex items-center justify-center">
            <div className="animate-spin w-8 h-8 border-4 border-[#083D91] border-t-transparent rounded-full" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <MessageSquare size={28} className="mx-auto text-slate-300" />
            <h2 className="text-base font-bold text-[#102B4E]">No messages found</h2>
            <p className="text-xs text-slate-500">
              {messages.length === 0
                ? 'Inquiries sent through the Contact form will appear here.'
                : 'No messages match your current search or filter.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((msg) => (
              <div
                key={msg.id}
                onClick={() => handleOpenMessage(msg)}
                className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-slate-50 transition-colors ${
                  msg.status === 'unread' ? 'bg-[#F8FBFF]' : ''
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border capitalize ${STATUS_BADGE[msg.status]}`}
                    >
                      {msg.status}
                    </span>
                    <span className="text-sm font-extrabold text-[#102B4E] truncate">
                      {msg.subject}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-1">{msg.message}</p>
                  <div className="text-[11px] text-slate-400">
                    <strong className="text-slate-600">{msg.name}</strong> ({msg.email}) ·{' '}
                    {safeFormatDate(msg.timestamp, 'MMM d, yyyy HH:mm', '—')}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                  {msg.status !== 'read' && (
                    <button
                      type="button"
                      disabled={updatingId === msg.id}
                      onClick={() => updateStatus(msg, 'read')}
                      title="Mark Read"
                      className="p-2 rounded-lg text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                    >
                      <MailOpen size={15} />
                    </button>
                  )}
                  {msg.status !== 'archived' && (
                    <button
                      type="button"
                      disabled={updatingId === msg.id}
                      onClick={() => updateStatus(msg, 'archived')}
                      title="Archive"
                      className="p-2 rounded-lg text-slate-500 hover:text-[#083D91] hover:bg-[#EAF2FF] cursor-pointer"
                    >
                      <Archive size={15} />
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(msg)}
                      title="Delete"
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {selectedMsg && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedMsg(null)}
        >
          <div
            className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold text-[#102B4E]">{selectedMsg.subject}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  From {selectedMsg.name} ({selectedMsg.email}) ·{' '}
                  {safeFormatDate(selectedMsg.timestamp, 'MMM d, yyyy HH:mm', '—')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMsg(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                {selectedMsg.message}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <a
                  href={`mailto:${selectedMsg.email}?subject=${encodeURIComponent(`Re: ${selectedMsg.subject}`)}`}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-xs font-bold"
                >
                  <Mail size={14} />
                  <span>Reply via Email</span>
                </a>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedMsg.status !== 'unread' && (
                    <button
                      type="button"
                      onClick={() => updateStatus(selectedMsg, 'unread')}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold cursor-pointer"
                    >
                      Mark Unread
                    </button>
                  )}
                  {selectedMsg.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => updateStatus(selectedMsg, 'archived')}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold cursor-pointer"
                    >
                      Archive
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Contact Message?"
        itemName={deleteTarget?.subject}
        description="This will permanently delete this inquiry from your inbox. This action cannot be undone."
        confirmLabel="Delete Message"
        showReasonInput={false}
      />
    </div>
  );
}
