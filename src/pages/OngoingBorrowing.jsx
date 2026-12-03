import { watchRequest } from '../data/requests.js';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { doc, onSnapshot } from 'firebase/firestore';
import { useAuth } from '../auth/AuthContext';
import TransactionTimeline from '../components/TransactionTimeline';
import IssueReportPanel from '../components/IssueReportPanel';
import { db } from '../firebase';
import { COLLECTIONS, LISTING_TYPES, PHOTO_KINDS, REQUEST_STATUS, TRANSACTION_STAGE } from '../data/schema';
import { confirmExchange, confirmSellGivePickup, confirmationId, isParticipant, STAGES } from '../data/transactionProgress';
import './ItemDetails.css';
import { checkPhotoFile, PHOTO_ACCEPT } from '../data/photos';
import { saveWithTimeout, userMessage } from '../data/saveWithTimeout';

// L5/B5 lending, S6 selling, G4 giving.
const ROLES = {
  lender: { type: LISTING_TYPES.lend, owner: true },
  borrower: { type: LISTING_TYPES.lend, owner: false },
  seller: { type: LISTING_TYPES.sell, owner: true },
  buyer: { type: LISTING_TYPES.sell, owner: false },
  giver: { type: LISTING_TYPES.give, owner: true },
  recipient: { type: LISTING_TYPES.give, owner: false },
};
const TITLES = {
  [LISTING_TYPES.lend]: 'Ongoing Borrowing',
  [LISTING_TYPES.sell]: 'Ongoing Purchase',
  [LISTING_TYPES.give]: 'Ongoing Giveaway',
};
const TIMELINES = {
  [LISTING_TYPES.lend]: STAGES,
  [LISTING_TYPES.sell]: [TRANSACTION_STAGE.approved, TRANSACTION_STAGE.pickup],
  [LISTING_TYPES.give]: [TRANSACTION_STAGE.approved, TRANSACTION_STAGE.pickup, TRANSACTION_STAGE.rate],
};

export default function OngoingBorrowing() {
  const { requestId, role, action } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [request, setRequest] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retryHint, setRetryHint] = useState('');
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState('');
  const [myPickupConfirmed, setMyPickupConfirmed] = useState(false);
  const [myReturnConfirmed, setMyReturnConfirmed] = useState(false);
  const roleInfo = ROLES[role];
  const isOwner = Boolean(roleInfo?.owner);
  const type = roleInfo?.type;
  const isLend = type === LISTING_TYPES.lend;
  const validRole = Boolean(roleInfo);
  const validAction = !action || action === 'pickup' || (isLend && action === 'return');

  useEffect(() => {
    if (!user || !requestId) return undefined;
    return watchRequest(requestId, row => {
      setRequest(row);
      setLoading(false);
    }, () => {
      setError('Could not load the transaction. Please try again.');
      setLoading(false);
    });
  }, [requestId, user]);

  useEffect(() => {
    if (!user || !requestId) return undefined;
    return onSnapshot(doc(db, COLLECTIONS.confirmationPhotos, confirmationId(requestId, PHOTO_KINDS.pickup, user.uid)), snap => {
      setMyPickupConfirmed(snap.exists());
    }, () => setMyPickupConfirmed(false));
  }, [requestId, user]);

  useEffect(() => {
    if (!user || !requestId) return undefined;
    return onSnapshot(doc(db, COLLECTIONS.confirmationPhotos, confirmationId(requestId, PHOTO_KINDS.return, user.uid)), snap => {
      setMyReturnConfirmed(snap.exists());
    }, () => setMyReturnConfirmed(false));
  }, [requestId, user]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  // B7.3 / L7.3: pickup and return reuse this page, so clear the pickup photo
  // when the action changes and require a new return photo.
  useEffect(() => {
    setPhoto(null);
    setPreview('');
  }, [action]);

  const permitted = validRole && validAction && request
    && request.listingType === type
    && request.status === REQUEST_STATUS.approved
    && isParticipant(request, user?.uid)
    && (isOwner ? request.ownerId === user?.uid : request.requesterId === user?.uid);
  const stage = request?.stage || TRANSACTION_STAGE.approved;
  const timeline = TIMELINES[type] || STAGES;
  const base = `/transactions/${role}/${requestId}`;
  // Sell: the buyer confirms pickup. Give: the giver confirms pickup.
  const canMarkPickup = type === LISTING_TYPES.sell ? !isOwner : isOwner;
  const expected = action === PHOTO_KINDS.pickup ? TRANSACTION_STAGE.approved
    : isOwner ? TRANSACTION_STAGE.return : TRANSACTION_STAGE.pickup;

  // G4.10 / S6.8 / L6.6 / B6.6 / L7.6 / B7.5: saveWithTimeout fails right away
  // when offline and stops waiting after 15 seconds.

  async function confirm() {
    setError('');
    setRetryHint('');
    if (!photo) {
      setError('Please upload a photo before confirming.');
      return;
    }
    setBusy(true);
    try {
      await saveWithTimeout((isExpired, deadline) => confirmExchange(requestId, user.uid, action, photo, isExpired, deadline));
      navigate(action === 'return' && isOwner ? `${base}/complete` : base, { replace: true });
    } catch (cause) {
      const step = action === PHOTO_KINDS.pickup ? 'Pickup' : 'Return';
      setError(`${step} could not be confirmed. ${userMessage(cause, 'Please try again.')}`);
      setRetryHint('Your confirmation was not completed. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function markPickedUp() {
    setBusy(true);
    setError('');
    try {
      await saveWithTimeout((isExpired, deadline) => confirmSellGivePickup(requestId, user.uid, isExpired, deadline));
      if (type === LISTING_TYPES.give) {
        navigate(`${base}/complete`, { replace: true });
      } else {
        navigate(base, { replace: true });
      }
    } catch (cause) {
      setError(`Pickup could not be confirmed. ${userMessage(cause, 'Please try again.')}`);
      setRetryHint('Pickup was not saved. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page item-details">
      <Link to="/manage">Back to Manage</Link>
      <h1>{action === 'pickup' ? 'Pickup Confirmation' : action === 'return' ? 'Return Confirmation' : TITLES[type] || 'Ongoing Transaction'}</h1>
      {loading ? <p role="status">Loading transaction...</p> : !permitted ? (
        <p role="alert">This transaction is not available to your account.</p>
      ) : (
        <>
          <h2>{request.listingTitle || 'Item'}</h2>
          {/* G4.4: the owner sees who is picking up the item. */}
          {isOwner && request.requesterName && (
            <p>
              <strong>{type === LISTING_TYPES.give ? 'Recipient' : type === LISTING_TYPES.sell ? 'Buyer' : 'Borrower'}:</strong>{' '}
              {request.requesterName}
            </p>
          )}
          <section className="item-request">
            <h3>Ready for pick up</h3>
            <p><strong>Pickup day:</strong> {request.pickupDate || 'Not set'}</p>
            <p><strong>Pickup time:</strong> {request.pickupTime || 'Not set'}</p>
            <p><strong>Pickup location:</strong> {request.pickupLocation || 'Not set'}</p>
          </section>
          <h3>Transaction progress</h3>
          <TransactionTimeline stages={timeline} currentStage={stage} />
          {action && !isLend ? (
            !canMarkPickup ? (
              <p>Only the {type === LISTING_TYPES.sell ? 'buyer' : 'giver'} can confirm this pickup.</p>
            ) : stage === TRANSACTION_STAGE.approved ? (
              <section className="item-request">
                <p>Please confirm that the item has been picked up.</p>
                <button type="button" disabled={busy} onClick={markPickedUp}>
                  {busy ? 'Saving...' : 'Confirm Pickup'}
                </button>
              </section>
            ) : <p>This item has already been picked up.</p>
          ) : !isLend ? (
            <>
              {/* S6.7 / G4.8: clicking "Mark as Picked Up" changes the status right away. */}
              {stage === TRANSACTION_STAGE.approved && (
                canMarkPickup
                  ? (
                    <button type="button" disabled={busy} onClick={markPickedUp}>
                      {busy ? 'Saving...' : 'Mark as Picked Up'}
                    </button>
                  )
                  : <p>Waiting for the {type === LISTING_TYPES.sell ? 'buyer' : 'giver'} to mark the item as picked up.</p>
              )}
              {stage === TRANSACTION_STAGE.pickup && (
                type === LISTING_TYPES.sell
                  ? <p>Pickup completed. The sale is complete.</p>
                  : <p>Pickup completed. <Link className="btn" to={`${base}/complete`}>Go to Points & Rating</Link></p>
              )}
            </>
          ) : action ? (
            ((action === PHOTO_KINDS.pickup && myPickupConfirmed) ||
              (action === PHOTO_KINDS.return && myReturnConfirmed)) ? (
              <p>{action === PHOTO_KINDS.pickup
                ? 'Your pickup is confirmed. Waiting for the other person to confirm.'
                : 'Your return is confirmed.'}</p>
            ) : stage === expected ? (
              <section className="item-request">
                <label htmlFor="confirmation-photo">Photo of the item</label>
                <input id="confirmation-photo" type="file" accept={PHOTO_ACCEPT} onChange={event => {
                  const file = event.target.files?.[0] || null;
                  const validationError = file ? checkPhotoFile(file) : '';
                  setError(validationError);
                  setRetryHint('');
                  setPhoto(validationError ? null : file);
                  setPreview(file && !validationError ? URL.createObjectURL(file) : '');
                }} />
                {preview && <img src={preview} alt="Confirmation preview" style={{ maxWidth: 240 }} />}
                <button type="button" disabled={busy} onClick={confirm}>
                  {busy ? 'Saving...' : action === 'pickup' ? 'Pick up confirmed' : 'Return confirmed'}
                </button>
              </section>
            ) : <p>This confirmation is not available at the current stage.</p>
          ) : (
            <>
              {stage === TRANSACTION_STAGE.approved && (
                myPickupConfirmed ? <p>Pickup confirmed. Waiting for the other person.</p>
                  : <Link className="btn btn-block" to={`${base}/pickup`}>Mark as picked up</Link>
              )}
              {stage === TRANSACTION_STAGE.pickup && (
                <>
                  <p><strong>Return due date:</strong> {request.endDate || 'Not set'}</p>
                  {!isOwner && <p><Link className="btn btn-block" to={`${base}/return`}>Mark as returned</Link></p>}
                </>
              )}
              {stage === TRANSACTION_STAGE.return && isOwner && (
                <Link className="btn btn-block" to={`${base}/return`}>Confirm return</Link>
              )}
              {stage === TRANSACTION_STAGE.return && !isOwner && <p>Waiting for the lender to confirm the return.</p>}
              {stage === TRANSACTION_STAGE.received && (
                <p>Return completed. <Link className="btn" to={`${base}/complete`}>Rate {isOwner ? 'borrower' : 'lender'}</Link></p>
              )}
              {stage !== TRANSACTION_STAGE.approved && <IssueReportPanel request={request} uid={user.uid} />}
            </>
          )}
        </>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      {retryHint && <p role="status">{retryHint}</p>}
    </main>
  );
}
