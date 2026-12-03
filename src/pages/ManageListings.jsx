import { requestStatus } from '../data/requestStatus.js';

import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  collection,
  getDocs,
  query,
  where,
  doc,
  updateDoc
} from 'firebase/firestore';

import { useAuth } from '../auth/AuthContext';
import { db } from '../firebase';
import {
  COLLECTIONS,
  LISTING_TYPES,
  LISTING_STATUS,
  REQUEST_STATUS
} from '../data/schema';

import { LISTING_SWITCH_ERRORS, setListingActive } from '../data/listings';

import './ManageListings.css';

const titles = {
  lend: 'My Lending Listings',
  sell: 'My Selling Listings',
  give: 'My Giveaway Listings'
};

// Check whether a listing has expired
function expired(item) {
  if (
    item.status !== LISTING_STATUS.active ||
    !item.availableUntil
  ) {
    return false;
  }

  const raw = item.availableUntil;

  const end =
    raw && typeof raw.toDate === 'function'
      ? raw.toDate()
      : new Date(
          typeof raw === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(raw)
            ? raw + 'T23:59:59'
            : raw
        );

  return (
    !Number.isNaN(end.getTime()) &&
    end.getTime() < Date.now()
  );
}

// Display dates from Firestore
function formatDate(value) {
  if (!value) return '';

  if (typeof value.toDate === 'function') {
    return value.toDate().toLocaleDateString();
  }

  return String(value);
}

// Display an image or a fallback
function ListingPhoto({ photoUrl, title }) {
  const [imageError, setImageError] = useState(false);

  const validUrl =
    typeof photoUrl === 'string' &&
    photoUrl.trim() !== '';

  if (!validUrl || imageError) {
    return (
      <div className="manage-no-photo">
        No photo
      </div>
    );
  }

  return (
    <img
      src={photoUrl}
      alt={title || 'Item'}
      onError={() => setImageError(true)}
    />
  );
}

export default function ManageListings() {
  const { type } = useParams();
  const { user } = useAuth();

  const [items, setItems] = useState([]);
  const [pendingCounts, setPendingCounts] = useState({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [switchingId, setSwitchingId] = useState('');
  const [switchErrors, setSwitchErrors] = useState({});

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setError('');
      setItems([]);
      setPendingCounts({});
      setSearch('');

      if (!user || !titles[type]) {
        setLoading(false);
        return;
      }

      try {
        // Load listings owned by the current user
        const listingsQuery = query(
          collection(db, COLLECTIONS.listings),
          where('ownerId', '==', user.uid),
          where('type', '==', LISTING_TYPES[type])
        );

        const snapshot = await getDocs(listingsQuery);

        const records = snapshot.docs.map((entry) => ({
          id: entry.id,
          ...entry.data()
        }));

        if (!active) return;

        setItems(records);

        // L3.6 / S3.7 / G3.6: count pending requests for each listing
        try {
          const requestsSnapshot = await getDocs(
            query(
              collection(db, COLLECTIONS.requests),
              where('ownerId', '==', user.uid)
            )
          );
          const counts = {};
          requestsSnapshot.forEach((entry) => {
            const listingId = entry.data().listingId;
            const listing = records.find(item => item.id === listingId);
            if (!listing || requestStatus(entry.data(), listing) !== REQUEST_STATUS.pending) return;
            counts[listingId] = (counts[listingId] || 0) + 1;
          });
          if (active) setPendingCounts(counts);
        } catch (cause) {
          console.error(cause);
        }

        // Find expired active listings
        const expiredItems = records.filter(expired);

        // Update expired listings in Firestore
        const updates = await Promise.allSettled(
          expiredItems.map((item) =>
            updateDoc(
              doc(db, COLLECTIONS.listings, item.id),
              {
                status: LISTING_STATUS.inactive
              }
            )
          )
        );

        if (!active) return;

        // Only mark successfully updated listings inactive
        const updatedIds = new Set(
          expiredItems
            .filter(
              (item, index) =>
                updates[index].status === 'fulfilled'
            )
            .map((item) => item.id)
        );

        if (
          updates.some(
            (result) => result.status === 'rejected'
          )
        ) {
          setError(
            'Some expired statuses could not be saved.'
          );
        }

        setItems(
          records.map((item) =>
            updatedIds.has(item.id)
              ? {
                  ...item,
                  status: LISTING_STATUS.inactive
                }
              : item
          )
        );
      } catch (cause) {
        console.error(cause);

        if (active) {
          setError(
            'Could not load listings. Please try again.'
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      active = false;
    };
  }, [user, type]);

  // AT1–AT11 (#87): deactivate an Active listing or reactivate an Inactive one.
  async function handleSwitch(item) {
    const makeActive = item.status === LISTING_STATUS.inactive;
    setSwitchingId(item.id);
    setSwitchErrors((current) => ({ ...current, [item.id]: '' }));
    try {
      const status = await setListingActive(item.id, user.uid, makeActive);
      setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, status } : entry)));
      // AT8: deactivating declines every pending request.
      if (!makeActive) setPendingCounts((current) => ({ ...current, [item.id]: 0 }));
    } catch (cause) {
      console.error('Could not change listing status:', cause);
      const message = cause.message === LISTING_SWITCH_ERRORS.ended
        ? LISTING_SWITCH_ERRORS.ended
        : LISTING_SWITCH_ERRORS.failed;
      setSwitchErrors((current) => ({ ...current, [item.id]: message }));
    } finally {
      setSwitchingId('');
    }
  }

  // Search listings by item name
  const visible = items.filter((item) =>
    (item.title || item.itemName || '')
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  );

  if (!titles[type]) {
    return (
      <main className="page">
        <p>Unknown listing type.</p>
        <Link to="/manage">Back</Link>
      </main>
    );
  }

  return (
    <main className="page manage-listings">
      <Link
        className="manage-back"
        to="/manage"
      >
        Back to Manage
      </Link>

      <h1>{titles[type]}</h1>

      <label htmlFor="listing-search">
        Search by item name
      </label>

      <input
        id="listing-search"
        type="search"
        value={search}
        onChange={(event) =>
          setSearch(event.target.value)
        }
        placeholder="Search my listings"
      />

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {loading ? (
        <p role="status">
          Loading listings...
        </p>
      ) : visible.length === 0 ? (
        <p
          role="status"
          className="manage-empty"
        >
          {search.trim()
            ? 'No items found'
            : 'You have no listings of this type yet.'}
        </p>
      ) : (
        <ul className="manage-cards">
          {visible.map((item) => (
            <li
              key={item.id}
              className="manage-card"
            >
              <ListingPhoto
                photoUrl={item.photoUrl}
                title={item.title || item.itemName}
              />

              <div className="manage-card-info">
                <h2>
                  {item.title ||
                    item.itemName ||
                    'Untitled item'}
                </h2>

                <p>
                  <strong>Status:</strong>{' '}
                  <span className="manage-status">
                    {item.status ||
                      LISTING_STATUS.active}
                  </span>
                </p>

                <p>
                  <strong>Pending requests:</strong>{' '}
                  {pendingCounts[item.id] || 0}
                </p>

                {/* Issue #14: S3 / G3 view requests for this listing. Always
                    shown: L4.8, S3.16 and G3.15 require the request page to open
                    with a "No pending requests" message when there are none. */}
                <p>
                  <Link to={`/manage/${type}/${item.id}/requests`}>
                    View requests
                  </Link>
                </p>

                {/* AT1–AT3: only Active and Inactive listings can be switched. */}
                {[LISTING_STATUS.active, LISTING_STATUS.inactive].includes(item.status || LISTING_STATUS.active) && (
                  <div className="manage-switch">
                    <button
                      type="button"
                      onClick={() => handleSwitch({ ...item, status: item.status || LISTING_STATUS.active })}
                      disabled={switchingId === item.id}
                    >
                      {switchingId === item.id
                        ? 'Saving…'
                        : item.status === LISTING_STATUS.inactive ? 'Reactivate' : 'Deactivate'}
                    </button>
                    {(item.status || LISTING_STATUS.active) === LISTING_STATUS.active && (pendingCounts[item.id] || 0) > 0 && (
                      <p className="manage-switch-note">
                        Deactivating declines all pending requests.
                      </p>
                    )}
                    {switchErrors[item.id] && (
                      <p role="alert" className="error">{switchErrors[item.id]}</p>
                    )}
                  </div>
                )}

                {item.category && (
                  <p>
                    <strong>Category:</strong>{' '}
                    {item.category}
                  </p>
                )}

                {item.condition && (
                  <p>
                    <strong>Condition:</strong>{' '}
                    {item.condition}
                  </p>
                )}

                {type === 'sell' &&
                  item.price != null && (
                    <p>
                      <strong>Price:</strong>{' '}
                      ${Number(item.price).toFixed(2)}
                    </p>
                  )}

                {item.availableUntil && (
                  <p>
                    <strong>
                      Available until:
                    </strong>{' '}
                    {formatDate(
                      item.availableUntil
                    )}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
