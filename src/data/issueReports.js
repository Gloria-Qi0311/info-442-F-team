// IR: report damaged, missing-part, or unreturned borrowed items, with a
// response from the reported user, admin review, and a 7-day dispute window.
import {
  collection, doc, getDoc, getDocs, onSnapshot, query, runTransaction, serverTimestamp, updateDoc, where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { prepareListingPhoto } from './photos';
import { COLLECTIONS, PHOTO_KINDS } from './schema';
import {
  allowedReportKinds, borrowerPointsWithheld, effectiveReportStatus, isReportExpired,
  MAX_REPORT_PHOTOS, MAX_REPORT_TEXT, REPORT_STATUS, reportPhotoId,
} from './issueReportRules';

export * from './issueReportRules';

const reportRef = requestId => doc(db, COLLECTIONS.issueReports, requestId);

export function watchReport(requestId, onChange, onError) {
  return onSnapshot(reportRef(requestId), snap => {
    onChange(snap.exists() ? { id: snap.id, ...snap.data() } : null);
  }, onError);
}

// Returns the photo data URLs saved for the report or the response.
export async function getReportPhotos(requestId, role, count) {
  const snaps = await Promise.all(Array.from({ length: count || 0 }, (_, i) =>
    getDoc(doc(db, COLLECTIONS.issueReportPhotos, reportPhotoId(requestId, role, i + 1)))));
  return snaps.filter(snap => snap.exists()).map(snap => snap.data().photoUrl);
}

function checkText(text, label) {
  const value = typeof text === 'string' ? text.trim() : '';
  if (!value) throw new Error(`Please describe the ${label}.`);
  if (value.length > MAX_REPORT_TEXT) throw new Error(`Please keep the ${label} under ${MAX_REPORT_TEXT} characters.`);
  return value;
}

async function preparePhotos(files, min) {
  const list = Array.from(files || []);
  if (list.length < min) throw new Error('Please add at least one photo.');
  if (list.length > MAX_REPORT_PHOTOS) throw new Error(`Please add at most ${MAX_REPORT_PHOTOS} photos.`);
  // prepareListingPhoto checks the type, size and blank photos, then compresses.
  return Promise.all(list.map(prepareListingPhoto));
}

function setPhotos(tx, requestId, uid, role, photoUrls) {
  photoUrls.forEach((photoUrl, i) => {
    tx.set(doc(db, COLLECTIONS.issueReportPhotos, reportPhotoId(requestId, role, i + 1)), {
      requestId, userId: uid, role, index: i + 1, photoUrl, createdAt: serverTimestamp(),
    });
  });
}

// When the lender confirmed the return (starts the 7-day window after Received).
export async function getReturnReceivedAt(request) {
  if (request?.stage !== 'Received') return null;
  const id = `${request.id}_${PHOTO_KINDS.return}_${request.ownerId}`;
  const snap = await getDoc(doc(db, COLLECTIONS.confirmationPhotos, id));
  return snap.exists() ? snap.data().createdAt || null : null;
}

export async function fileReport(request, uid, kind, description, files) {
  const text = checkText(description, 'problem');
  const returnReceivedAt = await getReturnReceivedAt(request);
  if (!allowedReportKinds(request, uid, returnReceivedAt).includes(kind)) {
    throw new Error('This report type is not available for this transaction.');
  }
  const photoUrls = await preparePhotos(files, 1);
  const requestId = request.id;
  await runTransaction(db, async tx => {
    const existing = await tx.get(reportRef(requestId));
    if (existing.exists()) throw new Error('A report has already been filed for this transaction.');
    setPhotos(tx, requestId, uid, 'report', photoUrls);
    tx.set(reportRef(requestId), {
      requestId,
      listingId: request.listingId,
      listingTitle: String(request.listingTitle || 'Item').slice(0, 200),
      reporterId: uid,
      reportedId: uid === request.ownerId ? request.requesterId : request.ownerId,
      kind,
      description: text,
      photoCount: photoUrls.length,
      status: REPORT_STATUS.open,
      createdAt: serverTimestamp(),
    });
  });
}

export async function respondToReport(requestId, uid, responseText, files) {
  const text = checkText(responseText, 'response');
  const photoUrls = await preparePhotos(files, 0);
  await runTransaction(db, async tx => {
    const snap = await tx.get(reportRef(requestId));
    if (!snap.exists()) throw new Error('Report not found.');
    const report = snap.data();
    if (report.reportedId !== uid) throw new Error('Only the reported user can respond.');
    if (report.respondedAt) throw new Error('You have already responded to this report.');
    if (effectiveReportStatus(report) !== REPORT_STATUS.open) throw new Error('This report is already closed.');
    setPhotos(tx, requestId, uid, 'response', photoUrls);
    tx.update(reportRef(requestId), {
      responseText: text, responsePhotoCount: photoUrls.length, respondedAt: serverTimestamp(),
    });
  });
}

// The reporter marks the report Resolved, or an admin marks it Resolved or Dismissed.
// If the borrower's points were held back at Received, they are awarded in the same transaction.
export async function closeReport(requestId, uid, status) {
  if (![REPORT_STATUS.resolved, REPORT_STATUS.dismissed].includes(status)) throw new Error('Unknown decision.');
  await runTransaction(db, async tx => {
    const [reportSnap, requestSnap] = await Promise.all([
      tx.get(reportRef(requestId)),
      tx.get(doc(db, COLLECTIONS.requests, requestId)),
    ]);
    if (!reportSnap.exists() || !requestSnap.exists()) throw new Error('Report not found.');
    const report = reportSnap.data();
    const request = requestSnap.data();
    const borrowerRef = doc(db, COLLECTIONS.users, request.requesterId);
    const recordRef = doc(db, COLLECTIONS.pointsRecords, `${requestId}_${request.requesterId}`);
    // While the report was open at Received, the borrower's record was not written,
    // so it does not exist yet (and only the borrower may read that missing record).
    const awardPoints = request.stage === 'Received' && borrowerPointsWithheld(report, request);
    const borrowerSnap = awardPoints ? await tx.get(borrowerRef) : null;
    tx.update(reportRef(requestId), { status, closedAt: serverTimestamp(), closedBy: uid });
    if (awardPoints) {
      const update = {
        totalPoints: (Number(borrowerSnap.data()?.totalPoints) || 0) + 5, lastPointsRequestId: requestId,
      };
      if (borrowerSnap.exists()) tx.update(borrowerRef, update);
      else tx.set(borrowerRef, update);
      tx.set(recordRef, {
        requestId, userId: request.requesterId, points: 5,
        reason: 'Completed borrowing transaction', createdAt: serverTimestamp(),
      });
    }
  });
}

// No scheduled functions on the free plan: whoever opens an expired report saves it as Disputed.
export async function markDisputedIfExpired(report) {
  if (!report || !isReportExpired(report)) return;
  try {
    await updateDoc(reportRef(report.requestId), { status: REPORT_STATUS.disputed, closedAt: serverTimestamp() });
  } catch (error) {
    console.error('Could not mark the report as Disputed:', error);
  }
}

export async function checkIsAdmin(uid) {
  if (!uid) return false;
  try {
    return (await getDoc(doc(db, COLLECTIONS.admins, uid))).exists();
  } catch {
    return false;
  }
}

// Admin page: every report that is Open or Disputed, oldest first.
export async function listReportsForReview() {
  const snap = await getDocs(query(collection(db, COLLECTIONS.issueReports),
    where('status', 'in', [REPORT_STATUS.open, REPORT_STATUS.disputed])));
  const rows = snap.docs.map(row => ({ id: row.id, ...row.data() }));
  return rows.sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
}

// My Account: how many of my reports (filed by me or against me) ended as Disputed.
export async function countDisputedReports(uid) {
  const [filed, received] = await Promise.all([
    getDocs(query(collection(db, COLLECTIONS.issueReports), where('reporterId', '==', uid))),
    getDocs(query(collection(db, COLLECTIONS.issueReports), where('reportedId', '==', uid))),
  ]);
  return [...filed.docs, ...received.docs]
    .filter(row => effectiveReportStatus(row.data()) === REPORT_STATUS.disputed).length;
}
