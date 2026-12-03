import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { useAuth } from '../auth/AuthContext';
import { db } from '../firebase';
import { COLLECTIONS, PHOTO_KINDS } from '../data/schema';
import { confirmationId } from '../data/transactionProgress';
import { checkIsAdmin, closeReport, listReportsForReview, REPORT_STATUS } from '../data/issueReports';
import { IssueReportDetails } from '../components/IssueReportPanel';
import { saveWithTimeout, userMessage } from '../data/saveWithTimeout';
import '../components/IssueReportPanel.css';
import './ItemDetails.css';

// Pickup and return photos from both users, shown next to the report as evidence.
function ExchangePhotos({ request }) {
  const [photos, setPhotos] = useState([]);
  useEffect(() => {
    let active = true;
    const slots = [
      [PHOTO_KINDS.pickup, request.ownerId, 'Lender pickup'],
      [PHOTO_KINDS.pickup, request.requesterId, 'Borrower pickup'],
      [PHOTO_KINDS.return, request.requesterId, 'Borrower return'],
      [PHOTO_KINDS.return, request.ownerId, 'Lender return'],
    ];
    Promise.all(slots.map(([kind, uid]) =>
      getDoc(doc(db, COLLECTIONS.confirmationPhotos, confirmationId(request.id, kind, uid))).catch(() => null)))
      .then(snaps => {
        if (!active) return;
        setPhotos(snaps.map((snap, i) => (snap?.exists() ? { label: slots[i][2], url: snap.data().photoUrl } : null))
          .filter(Boolean));
      });
    return () => { active = false; };
  }, [request]);
  if (!photos.length) return <p>No pickup or return photos.</p>;
  return (
    <div className="issue-photos">
      {photos.map(photo => (
        <figure key={photo.label} style={{ margin: 0 }}>
          <img src={photo.url} alt={photo.label} />
          <figcaption><small>{photo.label}</small></figcaption>
        </figure>
      ))}
    </div>
  );
}

// IR: admins review Open and Disputed reports and mark them Resolved or Dismissed.
export default function AdminReports() {
  const { user } = useAuth();
  const [isAdmin, setIsAdmin] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const reports = await listReportsForReview();
      const withRequests = await Promise.all(reports.map(async report => {
        const snap = await getDoc(doc(db, COLLECTIONS.requests, report.requestId));
        return { report, request: snap.exists() ? { id: snap.id, ...snap.data() } : null };
      }));
      setRows(withRequests);
    } catch (cause) {
      setError(userMessage(cause, 'Could not load reports. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    checkIsAdmin(user.uid).then(admin => {
      setIsAdmin(admin);
      if (admin) load();
      else setLoading(false);
    });
  }, [user, load]);

  async function decide(requestId, status) {
    setBusyId(requestId);
    setError('');
    try {
      await saveWithTimeout(() => closeReport(requestId, user.uid, status));
      await load();
    } catch (cause) {
      setError(`The decision could not be saved. ${userMessage(cause, 'Please try again.')}`);
    } finally {
      setBusyId('');
    }
  }

  return (
    <main className="page item-details">
      <Link to="/account">Back to My Account</Link>
      <h1>Problem Reports</h1>
      {loading || isAdmin === null ? <p role="status">Loading...</p> : !isAdmin ? (
        <p role="alert">This page is only available to admins.</p>
      ) : rows.length === 0 ? <p>No open or disputed reports.</p> : rows.map(({ report, request }) => {
        const names = request
          ? { [request.ownerId]: 'The lender', [request.requesterId]: `The borrower${request.requesterName ? ` (${request.requesterName})` : ''}` }
          : {};
        return (
          <article key={report.id} className="issue-admin-card">
            <h2>{report.listingTitle || 'Item'}</h2>
            <IssueReportDetails report={report} viewerId={user.uid} names={names} />
            <h4>Pickup and return photos</h4>
            {request ? <ExchangePhotos request={request} /> : <p>Transaction not found.</p>}
            <div className="issue-admin-actions">
              <button type="button" disabled={busyId === report.id}
                onClick={() => decide(report.id, REPORT_STATUS.resolved)}>Mark resolved</button>
              <button type="button" className="issue-secondary" disabled={busyId === report.id}
                onClick={() => decide(report.id, REPORT_STATUS.dismissed)}>Dismiss report</button>
            </div>
          </article>
        );
      })}
      {error && <p role="alert" className="error">{error}</p>}
    </main>
  );
}
