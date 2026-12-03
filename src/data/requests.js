import {
  collection,
  doc,
  deleteField,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { requestStatus, withRequestStatus, requireRequestSchema } from './requestStatus.js';
import { db } from '../firebase';
import { isPastAvailability } from './listings.js';
import { COLLECTIONS, LISTING_STATUS, LISTING_TYPES, REQUEST_STATUS } from './schema.js';

// Issue #14: purchase requests (S5) and giveaway requests (G6).
//
// Each user can have one request per listing, so the request ID is built from
// the listing ID and the requester's ID. Sending twice (or retrying after a lost
// response) reuses the same document instead of creating a duplicate.
export function requestIdFor(listingId, requesterId) {
  return `${listingId}_${requesterId}`;
}

// Loads the current user's request for one listing, or null if there is none.
export async function getMyRequest(listingId, requesterId) {
  const snap = await getDoc(doc(db, COLLECTIONS.requests, requestIdFor(listingId, requesterId)));
  if (!snap.exists()) return null;
  return hydrateRequest({ id: snap.id, ...snap.data() });
}

// S5 / G6: "I want it". Creates a Pending request for a Sell or Give listing.
// Throws an Error with a message that can be shown to the user if the request
// can't be sent.
export async function sendItemRequest(listingId, requester) {
  const listingRef = doc(db, COLLECTIONS.listings, listingId);
  const requestRef = doc(db, COLLECTIONS.requests, requestIdFor(listingId, requester.uid));

  return runTransaction(db, async (transaction) => {
    const listingSnap = await transaction.get(listingRef);
    if (!listingSnap.exists()) {
      throw new Error('This item could not be found.');
    }
    const listing = listingSnap.data();
    requireRequestSchema(listing);

    if (listing.type !== LISTING_TYPES.sell && listing.type !== LISTING_TYPES.give) {
      throw new Error('Requests for this type of item are not available here.');
    }
    if (listing.ownerId === requester.uid) {
      throw new Error('You cannot request your own item.');
    }
    if (listing.status !== LISTING_STATUS.active || isPastAvailability(listing)) {
      throw new Error('This item is no longer available.');
    }

    const existingSnap = await transaction.get(requestRef);
    if (existingSnap.exists()) {
      const existing = withRequestStatus(existingSnap.data(), listing);
      if (existing.status === REQUEST_STATUS.pending || existing.status === REQUEST_STATUS.approved) {
        // Already sent: nothing new to save.
        return { id: existingSnap.id, ...existing };
      }
      if (existing.status === REQUEST_STATUS.declined) {
        throw new Error('The owner has declined your request for this item.');
      }
      // A canceled request can be sent again below.
    }

    // Increment a listing-level version in the same transaction as the request.
    // Rules pair this version change with the matching request creation.
    transaction.update(listingRef, {
      requestVersion: (Number(listing.requestVersion) || 0) + 1,
    });

    const request = {
      listingId,
      listingType: listing.type,
      listingTitle: listing.title || listing.itemName || '',
      ownerId: listing.ownerId,
      requesterId: requester.uid,
      requesterName: requester.displayName || 'UW Student',
      requestEpoch: listing.approvalEpoch,
      stage: null,
      viewedByOwner: false,
      createdAt: serverTimestamp(),
    };
    if (existingSnap.exists()) {
      transaction.update(requestRef, { ...request, status: deleteField(), cancelledAt: deleteField() });
    } else {
      transaction.set(requestRef, request);
    }
    return withRequestStatus({ id: requestRef.id, ...request }, listing);
  });
}

// Lets the requester cancel a request while it is still Pending.
export async function cancelItemRequest(requestId, requesterId) {
  const requestRef = doc(db, COLLECTIONS.requests, requestId);

  return runTransaction(db, async (transaction) => {
    const snap = await transaction.get(requestRef);
    if (!snap.exists()) {
      throw new Error('This request could not be found.');
    }
    const raw = snap.data();
    const listing = await transaction.get(doc(db, COLLECTIONS.listings, raw.listingId));
    requireRequestSchema(listing.data());
    const request = withRequestStatus(raw, listing.data());
    if (request.requesterId !== requesterId) {
      throw new Error('You can only cancel your own requests.');
    }
    if (request.status !== REQUEST_STATUS.pending) {
      throw new Error(`This request is already ${request.status.toLowerCase()} and can no longer be canceled.`);
    }
    transaction.update(requestRef, {
      status: REQUEST_STATUS.cancelled,
      cancelledAt: serverTimestamp(),
    });
    return { id: snap.id, ...request, status: REQUEST_STATUS.cancelled };
  });
}

// S3 / G3: all requests the owner has received for one listing, newest first.
export async function getRequestsForListing(listingId, ownerId) {
  const snap = await getDocs(query(
    collection(db, COLLECTIONS.requests),
    where('ownerId', '==', ownerId),
    where('listingId', '==', listingId),
  ));
  const requests = await Promise.all(snap.docs.map((entry) => hydrateRequest({ id: entry.id, ...entry.data() })));
  requests.sort((a, b) => timeOf(b.createdAt) - timeOf(a.createdAt));
  return requests;
}

// Live owner request list: cancellation and approval appear without a refresh.
export function watchRequestsForListing(listingId, ownerId, onChange, onError) {
  let rows;
  let listing;
  const emit = () => {
    if (!rows || !listing) return;
    try {
      const requests = rows.map(row => withRequestStatus(row, listing));
      requests.sort((a, b) => timeOf(b.createdAt) - timeOf(a.createdAt));
      onChange(requests);
    } catch (error) { onError?.(error); }
  };
  const stopListing = onSnapshot(doc(db, COLLECTIONS.listings, listingId), { includeMetadataChanges: true }, snapshot => {
    if (snapshot.metadata.hasPendingWrites) return;
    listing = snapshot.data(); emit();
  }, onError);
  const stopRequests = onSnapshot(query(collection(db, COLLECTIONS.requests),
    where('ownerId', '==', ownerId), where('listingId', '==', listingId)), { includeMetadataChanges: true }, snapshot => {
    if (snapshot.metadata.hasPendingWrites) return;
    rows = snapshot.docs.map(entry => ({ id: entry.id, ...entry.data() })); emit();
  }, onError);
  return () => { stopListing(); stopRequests(); };

}

// Marks the owner's unviewed requests as viewed once they open the request list,
// so the "new requests" badge on Manage can count only unviewed ones.
export async function markRequestsViewed(requests) {
  const unviewed = requests.filter((request) => request.viewedByOwner === false);
  await Promise.allSettled(
    unviewed.map((request) => updateDoc(doc(db, COLLECTIONS.requests, request.id), {
      viewedByOwner: true,
    })),
  );
}

// Issue #17 (H8–H10): every request the user has sent, newest first.
export async function getMySentRequests(requesterId) {
  const snap = await getDocs(query(
    collection(db, COLLECTIONS.requests),
    where('requesterId', '==', requesterId),
  ));
  const requests = await Promise.all(snap.docs.map((entry) => hydrateRequest({ id: entry.id, ...entry.data() })));
  requests.sort((a, b) => timeOf(b.createdAt) - timeOf(a.createdAt));
  return requests;
}

// Issue #17 (H4) / #88: live list of requests on the user's listings that the
// user has not viewed yet. Only requests that are still Pending count: a request
// the requester canceled, or one declined by an approval, needs no action.
export function watchUnviewedRequests(ownerId, onRequests) {
  let latest = 0;
  return onSnapshot(
    query(
      collection(db, COLLECTIONS.requests),
      where('ownerId', '==', ownerId),
      where('viewedByOwner', '==', false),
    ),
    async (snap) => {
      const call = ++latest;
      const rows = snap.docs
        .map((entry) => ({ id: entry.id, ...entry.data() }))
        .filter((row) => !row.status);
      const listings = {};
      await Promise.all([...new Set(rows.map((row) => row.listingId))].map(async (listingId) => {
        try {
          const listing = await getDoc(doc(db, COLLECTIONS.listings, listingId));
          if (listing.exists()) listings[listingId] = listing.data();
        } catch (cause) {
          console.error('Could not load listing for unviewed request:', cause);
        }
      }));
      if (call !== latest) return;
      onRequests(rows.filter((row) => {
        try {
          return listings[row.listingId]
            && requestStatus(row, listings[row.listingId]) === REQUEST_STATUS.pending;
        } catch {
          return false;
        }
      }));
    },
    (cause) => {
      console.error('Could not load unviewed requests:', cause);
      onRequests([]);
    },
  );
}

export function watchUnviewedRequestCount(ownerId, onCount) {
  return watchUnviewedRequests(ownerId, (requests) => onCount(requests.length));
}

function timeOf(value) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  return 0;
}

export async function hydrateRequest(request) {
  if (request.status) return request;
  const listing = await getDoc(doc(db, COLLECTIONS.listings, request.listingId));
  return withRequestStatus(request, listing.data());
}

export function watchRequest(requestId, onChange, onError) {
  let row;
  let listing;
  let stopListing = () => {};
  let listingId;
  const emit = () => {
    if (!row) return onChange(null);
    if (row.status || listing) {
      try { onChange(withRequestStatus(row, listing)); }
      catch (error) { onError?.(error); }
    }
  };
  const stopRequest = onSnapshot(doc(db, COLLECTIONS.requests, requestId),
    { includeMetadataChanges: true }, snapshot => {
      if (snapshot.metadata.hasPendingWrites) return;
      row = snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
      if (row && row.listingId !== listingId) {
        stopListing(); listing = undefined; listingId = row.listingId;
        stopListing = onSnapshot(doc(db, COLLECTIONS.listings, listingId), { includeMetadataChanges: true }, snap => {
          if (snap.metadata.hasPendingWrites) return;
          listing = snap.data(); emit();
        }, onError);
      }
      emit();
    }, onError);
  return () => { stopRequest(); stopListing(); };
}
