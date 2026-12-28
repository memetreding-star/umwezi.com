import {
  collection,
  addDoc,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  updateDoc,
  deleteDoc,
  increment,
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from './firebase';
import { extractErrorMessage } from './utils';
import { invalidatePublicCache } from './publicData';
import { getStoredLanguage, translate } from './i18n';
import { deleteAssetByUrlDetailed } from './mediaUpload';
import { removeAccountStatusIndex, removePhoneLookupEntry } from './phoneAuth';
import { deleteUserPresenceData } from './presenceService';
import type { CategoryItem, NewsItem, Opportunity, WebPage } from '../types';

export type ActivityModule =
  | 'news'
  | 'jobs'
  | 'scholarships'
  | 'tenders'
  | 'opportunities'
  | 'pages'
  | 'categories'
  | 'media'
  | 'users'
  | 'newsletter'
  | 'reports'
  | 'settings'
  | 'applications'
  | 'messages'
  | 'auth';

export type ActivityAction =
  | 'create'
  | 'edit'
  | 'delete'
  | 'permanent_delete'
  | 'bulk_delete'
  | 'purge'
  | 'publish'
  | 'login'
  | 'logout'
  | 'export'
  | 'invite'
  | 'first_time_setup';

export interface ActivityAuditMeta {
  recordType?: string;
  recordTitle?: string;
  deletionType?: 'permanent_delete' | 'bulk_delete' | 'purge';
  reason?: string;
}

export const DATA_CHANGED_EVENT = 'umwezi-data-changed';

export function notifyDataChanged() {
  invalidatePublicCache();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT));
  }
}

export async function logActivity(
  module: ActivityModule,
  action: ActivityAction,
  details: string,
  targetId?: string | null,
  meta?: ActivityAuditMeta
) {
  const user = auth.currentUser;
  if (!user) return;

  try {
    const payload: Record<string, any> = {
      adminId: user.uid,
      adminName: (user.displayName || user.email || 'Admin').slice(0, 150),
      action: action.slice(0, 50),
      module: module.slice(0, 50),
      targetId: targetId ? targetId.slice(0, 128) : null,
      details: details.slice(0, 1000),
      timestamp: new Date().toISOString(),
    };
    if (meta?.recordType) payload.recordType = meta.recordType.slice(0, 50);
    if (meta?.recordTitle) payload.recordTitle = meta.recordTitle.slice(0, 200);
    if (meta?.deletionType) payload.deletionType = meta.deletionType;
    if (meta?.reason) payload.reason = meta.reason.slice(0, 500);

    await addDoc(collection(db, 'activityLogs'), payload);
  } catch {
    // Non-fatal background audit log failure (e.g., transient offline state)
  }
}

const MEDIA_ASSET_REGEX = /\/api\/media\/([a-zA-Z0-9_-]{4,128})(?:\/thumb)?(?:\?|"|'|<|\s|$)/g;

export function extractMediaAssetIdsFromStrings(values: Array<string | undefined | null>): string[] {
  const ids = new Set<string>();
  for (const val of values) {
    if (!val || typeof val !== 'string') continue;
    MEDIA_ASSET_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = MEDIA_ASSET_REGEX.exec(val)) !== null) {
      if (match[1]) ids.add(match[1]);
    }
  }
  return Array.from(ids);
}

function collectStringsDeep(value: unknown, out: string[]): void {
  if (!value) return;
  if (typeof value === 'string') {
    if (value.includes('/api/media/')) {
      out.push(value);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectStringsDeep(item, out);
    }
    return;
  }
  if (typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) {
      collectStringsDeep(v, out);
    }
  }
}

async function collectAllReferencedMediaAssetIds(): Promise<Set<string>> {
  const allStrings: string[] = [];

  const scanCollection = async (colName: string) => {
    try {
      const snap = await getDocs(collection(db, colName));
      snap.docs.forEach((d) => collectStringsDeep(d.data(), allStrings));
    } catch {
      // Non-fatal if caller role doesn't have list access to a collection (e.g., users)
    }
  };

  await Promise.all([
    scanCollection('news'),
    scanCollection('opportunities'),
    scanCollection('pages'),
    scanCollection('categories'),
    scanCollection('users'),
    (async () => {
      try {
        const settingsSnap = await getDoc(doc(db, 'settings', 'global'));
        if (settingsSnap.exists()) {
          collectStringsDeep(settingsSnap.data(), allStrings);
        }
      } catch {
        // Ignore transient settings read failure
      }
    })(),
  ]);

  return new Set(extractMediaAssetIdsFromStrings(allStrings));
}

export async function deleteUnreferencedMediaAssets(
  candidateUrlsOrHtml: Array<string | undefined | null>
): Promise<{ deleted: number; errors: string[] }> {
  const candidates = extractMediaAssetIdsFromStrings(candidateUrlsOrHtml);
  if (candidates.length === 0) return { deleted: 0, errors: [] };

  const stillReferenced = await collectAllReferencedMediaAssetIds();
  const toDelete = candidates.filter((assetId) => !stillReferenced.has(assetId));
  if (toDelete.length === 0) return { deleted: 0, errors: [] };

  let deleted = 0;
  const errors: string[] = [];

  for (const assetId of toDelete) {
    const res = await deleteAssetByUrlDetailed(`/api/media/${assetId}`);
    if (!res.ok) {
      errors.push(res.error || `Failed to delete media asset ${assetId}`);
      continue;
    }
    deleted++;

    // Remove corresponding Media Library document if one exists
    try {
      const mediaSnap = await getDocs(
        query(collection(db, 'media'), where('assetId', '==', assetId))
      );
      await Promise.all(mediaSnap.docs.map((mDoc) => deleteDoc(mDoc.ref).catch(() => {})));
    } catch {
      // Non-fatal if media doc query isn't accessible or already removed
    }
  }

  return { deleted, errors };
}

async function deleteCommentsForArticles(articleIds: string[]): Promise<void> {
  if (articleIds.length === 0) return;
  for (let i = 0; i < articleIds.length; i += 10) {
    const chunk = articleIds.slice(i, i + 10);
    try {
      const snap = await getDocs(
        query(collection(db, 'comments'), where('articleId', 'in', chunk))
      );
      await Promise.all(snap.docs.map((cDoc) => deleteDoc(cDoc.ref).catch(() => {})));
    } catch {
      // Non-fatal if comments read fails or none exist
    }
  }
}

async function stripRelatedIdsFromCollection(
  collectionName: 'news' | 'opportunities',
  fieldName: 'relatedArticleIds' | 'relatedOpportunityIds',
  deletedIds: Set<string>
): Promise<void> {
  if (deletedIds.size === 0) return;
  try {
    const snap = await getDocs(collection(db, collectionName));
    const updates: Promise<void>[] = [];
    for (const d of snap.docs) {
      if (deletedIds.has(d.id)) continue;
      const raw = d.data()?.[fieldName];
      if (!Array.isArray(raw) || raw.length === 0) continue;
      const filtered = raw.filter((refId) => typeof refId === 'string' && !deletedIds.has(refId));
      if (filtered.length !== raw.length) {
        updates.push(updateDoc(d.ref, { [fieldName]: filtered }).catch(() => {}));
      }
    }
    if (updates.length > 0) {
      await Promise.all(updates);
    }
  } catch {
    // Non-fatal sibling reference cleanup
  }
}

async function stripDeletedIdsFromSettings(
  deletedIds: Set<string>,
  kind: 'news' | 'opportunity'
): Promise<void> {
  if (deletedIds.size === 0) return;
  try {
    const settingsRef = doc(db, 'settings', 'global');
    const snap = await getDoc(settingsRef);
    if (!snap.exists()) return;

    const data = snap.data() || {};
    let changed = false;
    const nextData: Record<string, any> = {};

    const homepage = data.homepage && typeof data.homepage === 'object' ? { ...data.homepage } : null;
    if (homepage) {
      const listKey = kind === 'news' ? 'featuredNewsIds' : 'featuredOpportunityIds';
      const currentList = homepage[listKey];
      if (Array.isArray(currentList)) {
        const filtered = currentList.filter((id: unknown) => typeof id === 'string' && !deletedIds.has(id));
        if (filtered.length !== currentList.length) {
          homepage[listKey] = filtered;
          nextData.homepage = homepage;
          changed = true;
        }
      }
    }

    if (Array.isArray(data.heroSlides)) {
      const filteredSlides = data.heroSlides.filter(
        (slide: any) =>
          !(slide && slide.featuredType === kind && slide.featuredId && deletedIds.has(slide.featuredId))
      );
      if (filteredSlides.length !== data.heroSlides.length) {
        nextData.heroSlides = filteredSlides;
        changed = true;
      }
    }

    if (changed) {
      await updateDoc(settingsRef, nextData).catch(() => {});
    }
  } catch {
    // Non-fatal if caller cannot update global settings (e.g., editor role)
  }
}

async function stripCategoryNamesFromSettings(deletedCategoryNames: string[]): Promise<void> {
  const lowered = new Set(deletedCategoryNames.map((n) => n.trim().toLowerCase()).filter(Boolean));
  if (lowered.size === 0) return;

  try {
    const settingsRef = doc(db, 'settings', 'global');
    const snap = await getDoc(settingsRef);
    if (!snap.exists()) return;
    const data = snap.data() || {};
    const sections = data.homepage?.sections;
    if (!Array.isArray(sections)) return;

    let changed = false;
    const nextSections = sections.map((section: any) => {
      if (!Array.isArray(section?.featuredCategories) || section.featuredCategories.length === 0) {
        return section;
      }
      const filtered = section.featuredCategories.filter(
        (catName: unknown) =>
          typeof catName === 'string' && !lowered.has(catName.trim().toLowerCase())
      );
      if (filtered.length !== section.featuredCategories.length) {
        changed = true;
        return { ...section, featuredCategories: filtered };
      }
      return section;
    });

    if (changed) {
      await updateDoc(settingsRef, {
        homepage: {
          ...data.homepage,
          sections: nextSections,
        },
      }).catch(() => {});
    }
  } catch {
    // Non-fatal
  }
}

export async function cleanupDeletedNewsAssetsAndRefs(deletedArticles: NewsItem[]): Promise<void> {
  if (deletedArticles.length === 0) return;
  const ids = deletedArticles.map((a) => a.id);
  const idSet = new Set(ids);
  const candidateStrings: Array<string | undefined | null> = [];
  for (const article of deletedArticles) {
    candidateStrings.push(article.imageUrl, article.authorAvatar, article.content);
  }

  await Promise.all([
    deleteCommentsForArticles(ids),
    stripRelatedIdsFromCollection('news', 'relatedArticleIds', idSet),
    stripDeletedIdsFromSettings(idSet, 'news'),
  ]);
  await deleteUnreferencedMediaAssets(candidateStrings);
}

export async function cleanupDeletedOpportunityAssetsAndRefs(
  deletedOpps: Opportunity[]
): Promise<void> {
  if (deletedOpps.length === 0) return;
  const ids = deletedOpps.map((o) => o.id);
  const idSet = new Set(ids);
  const candidateStrings: string[] = [];
  for (const opp of deletedOpps) {
    collectStringsDeep(opp, candidateStrings);
  }

  await Promise.all([
    stripRelatedIdsFromCollection('opportunities', 'relatedOpportunityIds', idSet),
    stripDeletedIdsFromSettings(idSet, 'opportunity'),
  ]);
  await deleteUnreferencedMediaAssets(candidateStrings);
}

export async function cleanupDeletedPageAssets(deletedPages: WebPage[]): Promise<void> {
  if (deletedPages.length === 0) return;
  const candidateStrings: Array<string | undefined | null> = [];
  for (const page of deletedPages) {
    candidateStrings.push(page.imageUrl, page.content);
  }
  await deleteUnreferencedMediaAssets(candidateStrings);
}

export async function cleanupDeletedCategoryAssetsAndRefs(
  deletedCategories: CategoryItem[]
): Promise<void> {
  if (deletedCategories.length === 0) return;
  const candidateStrings: Array<string | undefined | null> = [];
  const names: string[] = [];
  for (const cat of deletedCategories) {
    names.push(cat.name);
    candidateStrings.push(cat.imageUrl, cat.thumbnailUrl);
  }
  await stripCategoryNamesFromSettings(names);
  await deleteUnreferencedMediaAssets(candidateStrings);
}

export async function cleanupDeletedUsersRelatedData(
  deletedUsers: Array<{
    id: string;
    email?: string;
    phoneNumber?: string;
    avatarUrl?: string;
  }>
): Promise<void> {
  if (deletedUsers.length === 0) return;
  const avatarUrls: Array<string | undefined | null> = [];

  for (const u of deletedUsers) {
    avatarUrls.push(u.avatarUrl);

    try {
      const secSnap = await getDocs(collection(db, 'users', u.id, 'security'));
      await Promise.all(secSnap.docs.map((sDoc) => deleteDoc(sDoc.ref).catch(() => {})));
    } catch {
      // Best-effort subcollection cleanup
    }

    try {
      const savedSnap = await getDocs(collection(db, 'users', u.id, 'savedOpportunities'));
      await Promise.all(savedSnap.docs.map((sDoc) => deleteDoc(sDoc.ref).catch(() => {})));
    } catch {
      // Best-effort subcollection cleanup
    }

    await removePhoneLookupEntry(u.phoneNumber).catch(() => {});
    await removeAccountStatusIndex(u.email, u.phoneNumber).catch(() => {});
    await deleteUserPresenceData(u.id).catch(() => {});
  }

  await deleteUnreferencedMediaAssets(avatarUrls);
}

export async function permanentDeleteRecord(
  collectionName: string,
  id: string,
  title: string,
  logModule: ActivityModule,
  reason?: string,
  onAfterDelete?: () => Promise<void> | void
) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error(translate(getStoredLanguage(), 'errors.adminDeleteAuth'));
  }

  const path = `${collectionName}/${id}`;
  try {
    await deleteDoc(doc(db, collectionName, id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }

  if (onAfterDelete) {
    await onAfterDelete();
  }

  notifyDataChanged();

  await logActivity(logModule, 'permanent_delete', `Permanently deleted ${logModule}: ${title}`, id, {
    recordType: logModule,
    recordTitle: title,
    deletionType: 'permanent_delete',
    reason: reason?.trim().slice(0, 500) || undefined,
  });
}

export interface BulkOperationResult {
  succeeded: number;
  failed: number;
  errors: string[];
  succeededIds: string[];
}

export async function bulkPermanentDeleteRecords(
  collectionName: string,
  items: Array<{ id: string; title: string }>,
  logModule: ActivityModule,
  reason?: string,
  onAfterDelete?: (succeededIds: string[]) => Promise<void> | void
): Promise<BulkOperationResult> {
  const user = auth.currentUser;
  if (!user) {
    return {
      succeeded: 0,
      failed: items.length,
      errors: [translate(getStoredLanguage(), 'errors.adminDeleteAuth')],
      succeededIds: [],
    };
  }

  let succeeded = 0;
  let failed = 0;
  const errors: string[] = [];
  const succeededIds: string[] = [];

  for (const item of items) {
    const path = `${collectionName}/${item.id}`;
    try {
      await deleteDoc(doc(db, collectionName, item.id));
      succeeded++;
      succeededIds.push(item.id);
    } catch (err: any) {
      failed++;
      try {
        handleFirestoreError(err, OperationType.DELETE, path);
      } catch (wrappedErr) {
        errors.push(
          `${item.title}: ${extractErrorMessage(wrappedErr, translate(getStoredLanguage(), 'errors.permissionDenied'))}`
        );
      }
    }
  }

  if (succeeded > 0) {
    if (onAfterDelete) {
      await onAfterDelete(succeededIds);
    }
    notifyDataChanged();
    await logActivity(
      logModule,
      'bulk_delete',
      `Permanently deleted ${succeeded} ${logModule} record(s) (${failed} failed)`,
      null,
      {
        recordType: logModule,
        recordTitle: `${succeeded} ${logModule} items`,
        deletionType: 'bulk_delete',
        reason: reason?.trim().slice(0, 500) || undefined,
      }
    );
  }

  return { succeeded, failed, errors, succeededIds };
}

export async function trackPageView(path: string) {
  const visitorId = localStorage.getItem('visitor_id') || Math.random().toString(36).substring(7);
  localStorage.setItem('visitor_id', visitorId);

  try {
    await addDoc(collection(db, 'analytics'), {
      type: 'page_view',
      path: path.slice(0, 500),
      visitorId: visitorId.slice(0, 100),
      device: window.innerWidth < 768 ? 'mobile' : window.innerWidth < 1024 ? 'tablet' : 'desktop',
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Non-fatal background page view tracking
  }
}

export async function incrementCounter(collectionName: string, id: string, field: 'views' | 'clicks') {
  if (!collectionName || !id || id.startsWith('demo-')) return;
  try {
    const docRef = doc(db, collectionName, id);
    await updateDoc(docRef, {
      [field]: increment(1),
    });
  } catch {
    // Non-fatal analytics counter update (e.g., stale/expired record or offline)
  }
}
