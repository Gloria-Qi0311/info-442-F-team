import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, doc, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../auth/AuthContext';
import { db } from '../firebase';
import { getMySentRequests, watchUnviewedRequests } from '../data/requests';
import { requestStatus } from '../data/requestStatus.js';
import { COLLECTIONS, LISTING_STATUS, LISTING_TYPES, REQUEST_STATUS } from '../data/schema';
import { TYPE_ICONS } from '../components/Icons';
import './ItemDetails.css';
import './Manage.css';
import RequestStatusBadge from '../components/RequestStatusBadge';

const LISTING_LINKS = [
  { to: '/manage/lend', label: 'My lending listings', type: LISTING_TYPES.lend },
  { to: '/manage/sell', label: 'My selling listings', type: LISTING_TYPES.sell },
  { to: '/manage/give', label: 'My giveaway listings', type: LISTING_TYPES.give },
];

const TYPE_LABELS = {
  [LISTING_TYPES.lend]: 'Borrow',
  [LISTING_TYPES.sell]: 'Buy',
  [LISTING_TYPES.give]: 'Free',
};

function sentDate(value) {
  if (value && typeof value.toDate === 'function') return value.toDate().toLocaleDateString();
  return '';
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Overview for the top of Manage: the user's points, their listings by type,
// and requests on their listings still waiting for a decision. Read-only.
function useManageOverview(user) {
  const [points, setPoints] = useState(null);
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return undefined;
    return onSnapshot(
      doc(db, COLLECTIONS.users, user.uid),
      (snap) => setPoints(snap.exists() ? Number(snap.data().totalPoints) || 0 : 0),
      () => setPoints(null),
    );
  }, [user]);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    async function load() {
      const listingSnap = await getDocs(
        query(collection(db, COLLECTIONS.listings), where('ownerId', '==', user.uid)),
      );
      const listings = listingSnap.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
      const byId = {};
      listings.forEach((listing) => { byId[listing.id] = listing; });

      const requestSnap = await getDocs(
        query(collection(db, COLLECTIONS.requests), where('ownerId', '==', user.uid)),
      );
      const pending = [];
      requestSnap.forEach((entry) => {
        const request = entry.data();
        const listing = byId[request.listingId];
        if (!listing) return;
        try {
          if (requestStatus(request, listing) === REQUEST_STATUS.pending) {
            pending.push({ id: entry.id, ...request, listing });
          }
        } catch {
          // Requests that still need a data migration are left out of the overview.
        }
      });
      return { listings, pending };
    }
    load()
      .then((result) => { if (active) setOverview(result); })
      .catch((cause) => {
        console.error('Could not load the Manage overview:', cause);
        if (active) setError('Could not load your overview. Please refresh the page.');
      });
    return () => { active = false; };
  }, [user]);

  return { points, overview, error };
}

// H8–H10: the requests the user has sent, each linking to its request page
// (B4 / S5 / G6 are shown on the item's page).
function SentRequests() {
  const { user } = useAuth();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    if (!user) return () => { active = false; };
    setLoading(true);
    setError('');
    getMySentRequests(user.uid)
      .then((result) => {
        if (active) setRequests(result);
      })
      .catch((cause) => {
        console.error('Could not load sent requests:', cause);
        if (active) setError('Could not load your requests. Please refresh the page.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [user]);

  if (loading) return <p role="status" className="manage-muted">Loading your requests...</p>;
  if (error) return <p role="alert" className="error">{error}</p>;
  if (requests.length === 0) return <p role="status" className="manage-empty-note">You have not sent any requests yet.</p>;

  return (
    <ul className="item-details-fields listing-requests">
      {requests.map((request) => (
        <li key={request.id} className="item-details-field">
          <div>
            <Link className="item-request-link" to={request.listingType === LISTING_TYPES.lend ? `/listings/${request.listingId}/borrow/status` : `/listings/${request.listingId}`}>
              {request.listingTitle || 'Untitled item'}
            </Link>
            <div className="listing-request-date">
              {TYPE_LABELS[request.listingType] || 'Request'}
              {sentDate(request.createdAt) && ` · Sent ${sentDate(request.createdAt)}`}
            </div>
          </div>
          <div>
            <RequestStatusBadge status={request.status} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function Manage() {
  const { user } = useAuth();
  const { points, overview, error } = useManageOverview(user);
  const [unviewed, setUnviewed] = useState([]);

  // #88: show which listing type the "Manage" badge refers to.
  useEffect(() => {
    if (!user) {
      setUnviewed([]);
      return undefined;
    }
    return watchUnviewedRequests(user.uid, setUnviewed);
  }, [user]);

  const listings = overview ? overview.listings : [];
  const pending = overview ? overview.pending : [];
  const activeCount = listings.filter((listing) => (listing.status || LISTING_STATUS.active) === LISTING_STATUS.active).length;
  const show = (value) => (overview ? value : '–');

  return (
    <main className="page manage-page">
      <h1>Manage</h1>

      <section className="manage-stats" aria-label="Overview">
        <div className="manage-stat">
          <span className="manage-stat-value">{points === null ? '–' : points}</span>
          <span className="manage-stat-label">Total points</span>
        </div>
        <div className="manage-stat">
          <span className="manage-stat-value">{show(activeCount)}</span>
          <span className="manage-stat-label">Active listings</span>
        </div>
        <div className={pending.length > 0 ? 'manage-stat attention' : 'manage-stat'}>
          <span className="manage-stat-value">{show(pending.length)}</span>
          <span className="manage-stat-label">Requests to review</span>
        </div>
      </section>
      {error && <p role="alert" className="error">{error}</p>}

      <div className="manage-columns">
        <div className="manage-column">
          {/* H5–H7: links to the user's lending, selling and giveaway listings */}
          <h2>My listings</h2>
          <ul className="manage-tiles">
            {LISTING_LINKS.map((link) => {
              const Icon = TYPE_ICONS[link.type];
              const ofType = listings.filter((listing) => listing.type === link.type);
              const newOfType = unviewed.filter((request) => request.listingType === link.type).length;
              return (
                <li key={link.to}>
                  <Link to={link.to} className={`manage-tile manage-tile-${link.type}`}>
                    <span className="manage-tile-icon"><Icon /></span>
                    <span className="manage-tile-text">
                      <span className="manage-tile-label">{link.label}</span>
                      <span className="manage-tile-meta">
                        {overview ? plural(ofType.length, 'listing') : 'Loading…'}
                      </span>
                    </span>
                    {newOfType > 0 && (
                      <span className="manage-tile-badge" aria-label={`${newOfType} new ${newOfType === 1 ? 'request' : 'requests'}`}>{newOfType} new</span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>

          <h2>Requests to review</h2>
          {!overview && !error ? (
            <p role="status" className="manage-muted">Loading…</p>
          ) : pending.length === 0 ? (
            <p className="manage-empty-note">No one is waiting on you right now.</p>
          ) : (
            <ul className="manage-review">
              {pending.map((request) => (
                <li key={request.id}>
                  <div className="manage-review-text">
                    <span className="manage-review-title">{request.listing.title || request.listingTitle || 'Untitled item'}</span>
                    <span className="manage-review-meta">
                      {TYPE_LABELS[request.listing.type]} · from {request.requesterName || 'UW Student'}
                    </span>
                  </div>
                  <Link className="btn btn-secondary" to={`/manage/${request.listing.type}/${request.listingId}/requests`}>
                    Review
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="manage-column">
          {/* H8–H10 */}
          <h2>My requests</h2>
          <SentRequests />
        </div>
      </div>
    </main>
  );
}
