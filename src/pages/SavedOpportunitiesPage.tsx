import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { collection, doc, getDoc, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowRight, Bookmark, LogIn, Trash2 } from 'lucide-react';
import { db } from '@/src/lib/firebase';
import { useUserAuth } from '@/src/lib/UserAuthContext';
import { Opportunity, SavedOpportunity } from '@/src/types';
import { OpportunityCard, OpportunityCardSkeleton } from '@/src/components/opportunities/OpportunityCard';
import { DeleteConfirmModal } from '@/src/components/admin/DeleteConfirmModal';
import { ActionFeedbackBanner, FeedbackState } from '@/src/components/admin/BulkActionBar';

type VerifiedOppState =
  | { kind: 'exists'; opp: Opportunity }
  | { kind: 'deleted' }
  | { kind: 'hidden' };

export function SavedOpportunitiesPage() {
  const navigate = useNavigate();
  const { user, authReady, savedList, removeSaved } = useUserAuth();
  const [liveOppsMap, setLiveOppsMap] = useState<Map<string, Opportunity>>(new Map());
  const [oppsLoading, setOppsLoading] = useState(true);
  const [verifiedMap, setVerifiedMap] = useState<Map<string, VerifiedOppState>>(new Map());
  const checkingIdsRef = useRef<Set<string>>(new Set());
  const orphanCleanupStartedRef = useRef<Set<string>>(new Set());

  const [deleteTarget, setDeleteTarget] = useState<{
    mode: 'single' | 'all';
    saved?: SavedOpportunity;
  } | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'opportunities'), where('status', '==', 'active'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const nextMap = new Map<string, Opportunity>();
        snap.docs.forEach((d) => {
          nextMap.set(d.id, { id: d.id, ...d.data() } as Opportunity);
        });
        setLiveOppsMap(nextMap);
        setOppsLoading(false);
      },
      () => {
        setOppsLoading(false);
      }
    );
    return () => unsub();
  }, []);

  // Verify any saved items missing from active listings against Firestore;
  // permanently deleted opportunities are auto-purged from savedOpportunities so zero orphans remain.
  useEffect(() => {
    if (!user || oppsLoading) return;

    const missingIds = savedList
      .map((s) => s.opportunityId)
      .filter(
        (id) =>
          Boolean(id) &&
          !liveOppsMap.has(id) &&
          !verifiedMap.has(id) &&
          !checkingIdsRef.current.has(id)
      );

    if (missingIds.length === 0) return;

    let cancelled = false;
    missingIds.forEach((id) => checkingIdsRef.current.add(id));

    Promise.all(
      missingIds.map(async (id): Promise<[string, VerifiedOppState]> => {
        try {
          const snap = await getDoc(doc(db, 'opportunities', id));
          if (!snap.exists()) {
            return [id, { kind: 'deleted' }];
          }
          const opp = { id: snap.id, ...snap.data() } as Opportunity;
          if (opp.status === 'expired') {
            return [id, { kind: 'exists', opp }];
          }
          return [id, { kind: 'hidden' }];
        } catch {
          // Draft/non-public listing hidden by Firestore rules
          return [id, { kind: 'hidden' }];
        }
      })
    ).then((results) => {
      missingIds.forEach((id) => checkingIdsRef.current.delete(id));
      if (cancelled) return;

      setVerifiedMap((prev) => {
        const next = new Map(prev);
        for (const [id, state] of results) {
          next.set(id, state);
        }
        return next;
      });

      for (const [id, state] of results) {
        if (state.kind === 'deleted' && !orphanCleanupStartedRef.current.has(id)) {
          orphanCleanupStartedRef.current.add(id);
          removeSaved(id, { silent: true }).catch(() => {});
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [user, oppsLoading, savedList, liveOppsMap, verifiedMap, removeSaved]);

  const hydratedSaved = useMemo(() => {
    const items: Array<{ saved: SavedOpportunity; opp: Opportunity; isExpiredRecord: boolean }> = [];
    for (const saved of savedList) {
      const live = liveOppsMap.get(saved.opportunityId);
      if (live) {
        items.push({ saved, opp: live, isExpiredRecord: false });
        continue;
      }
      const verified = verifiedMap.get(saved.opportunityId);
      if (verified?.kind === 'exists') {
        items.push({ saved, opp: verified.opp, isExpiredRecord: true });
      }
    }
    return items;
  }, [savedList, liveOppsMap, verifiedMap]);

  const resolvingMissing =
    !oppsLoading &&
    savedList.some((s) => !liveOppsMap.has(s.opportunityId) && !verifiedMap.has(s.opportunityId));

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    if (deleteTarget.mode === 'single' && deleteTarget.saved) {
      const target = deleteTarget.saved;
      await removeSaved(target.opportunityId, { silent: true, throwOnError: true });
      setFeedback({
        type: 'success',
        message: `Permanently removed "${target.title}" from your saved opportunities.`,
      });
      return;
    }

    if (deleteTarget.mode === 'all') {
      const idsToDelete = hydratedSaved.map((item) => item.saved.opportunityId);
      let succeeded = 0;
      let failed = 0;
      for (const id of idsToDelete) {
        const ok = await removeSaved(id, { silent: true });
        if (ok) succeeded++;
        else failed++;
      }
      if (failed > 0) {
        setFeedback({
          type: succeeded > 0 ? 'warning' : 'error',
          message: `Removed ${succeeded} saved opportunity(ies), while ${failed} failed to remove.`,
        });
      } else {
        setFeedback({
          type: 'success',
          message: `Permanently removed all ${succeeded} saved opportunity(ies).`,
        });
      }
    }
  };

  if (!authReady) {
    return (
      <div className="bg-[#F4F7FC] min-h-screen py-12 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <OpportunityCardSkeleton key={n} variant="grid" />
          ))}
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="bg-[#F4F7FC] min-h-[75vh] flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full bg-white rounded-2xl border border-[#DCE5F2] shadow-sm p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center mx-auto">
            <Bookmark size={26} />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-extrabold text-[#0F2B5B]">Saved Opportunities</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sign in or create an account to view your bookmarked jobs, scholarships, tenders, and grants across devices.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={() => navigate('/login?redirect=%2Fsaved')}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-sm font-bold transition-colors cursor-pointer"
            >
              <LogIn size={16} />
              <span>Login</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/signup?redirect=%2Fsaved')}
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
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white rounded-2xl border border-[#DCE5F2] p-5 sm:p-6 shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center shrink-0">
              <Bookmark size={22} className="fill-[#083D91]" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F2B5B]">
                Saved Opportunities
              </h1>
              <p className="text-xs sm:text-sm text-slate-500">
                {hydratedSaved.length} {hydratedSaved.length === 1 ? 'opportunity' : 'opportunities'} saved to your account
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
            {hydratedSaved.length > 0 && (
              <button
                type="button"
                onClick={() => setDeleteTarget({ mode: 'all' })}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
              >
                <Trash2 size={15} />
                <span>Clear All Saved</span>
              </button>
            )}

            <NavLink
              to="/opportunities"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-xs sm:text-sm font-bold transition-colors"
            >
              <span>Browse All Opportunities</span>
              <ArrowRight size={15} />
            </NavLink>
          </div>
        </div>

        <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

        {oppsLoading || resolvingMissing ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {[1, 2, 3].map((n) => (
              <OpportunityCardSkeleton key={n} variant="grid" />
            ))}
          </div>
        ) : hydratedSaved.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#DCE5F2] p-12 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center mx-auto">
              <Bookmark size={24} />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="text-lg font-extrabold text-[#0F2B5B]">No saved opportunities yet.</h2>
              <p className="text-sm text-slate-500">
                Click the bookmark icon on any job, scholarship, tender, or grant to keep track of deadlines here.
              </p>
            </div>
            <NavLink
              to="/opportunities"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-sm font-bold transition-colors"
            >
              <span>Explore Opportunities</span>
              <ArrowRight size={15} />
            </NavLink>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {hydratedSaved.map(({ saved, opp, isExpiredRecord }) => (
              <div key={saved.opportunityId} className="flex flex-col gap-2">
                <OpportunityCard
                  opportunity={opp}
                  variant="grid"
                  source="saved_dashboard"
                  className="flex-1"
                />
                <button
                  type="button"
                  onClick={() => setDeleteTarget({ mode: 'single', saved })}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Trash2 size={13} />
                  <span>{isExpiredRecord ? 'Remove Expired Bookmark' : 'Remove Saved Opportunity'}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title={
          deleteTarget?.mode === 'all'
            ? `Permanently Remove All ${hydratedSaved.length} Saved Opportunities?`
            : 'Remove Saved Opportunity?'
        }
        itemName={deleteTarget?.saved?.title}
        description={
          deleteTarget?.mode === 'all'
            ? 'All saved bookmarks will be permanently removed from your account. This action cannot be undone.'
            : 'This bookmark will be permanently removed from your saved opportunities list. This action cannot be undone.'
        }
        confirmLabel={
          deleteTarget?.mode === 'all' ? 'Remove All Bookmarks' : 'Remove Bookmark'
        }
        showReasonInput={false}
      />
    </div>
  );
}
