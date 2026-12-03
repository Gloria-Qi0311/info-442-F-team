import { useEffect, useState } from 'react';
import {
  allowedReportKinds, closeReport, daysLeft, effectiveReportStatus, fileReport, getReportPhotos,
  getReturnReceivedAt, markDisputedIfExpired, MAX_REPORT_PHOTOS, MAX_REPORT_TEXT, REPORT_STATUS,
  respondToReport, watchReport,
} from '../data/issueReports';
import { checkPhotoFile, PHOTO_ACCEPT, PHOTO_HINT } from '../data/photos';
import { saveWithTimeout, userMessage } from '../data/saveWithTimeout';
import './IssueReportPanel.css';

// Lets the user pick 0–3 photos and shows previews.
function PhotoPicker({ id, files, onChange, onError }) {
  const [previews, setPreviews] = useState([]);
  useEffect(() => {
    const urls = files.map(file => URL.createObjectURL(file));
    setPreviews(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [files]);
  return (
    <>
      <label htmlFor={id}>Photos (up to {MAX_REPORT_PHOTOS})</label>
      <input id={id} type="file" multiple accept={PHOTO_ACCEPT} onChange={event => {
        const picked = Array.from(event.target.files || []);
        const problem = picked.length > MAX_REPORT_PHOTOS
          ? `Please choose at most ${MAX_REPORT_PHOTOS} photos.`
          : picked.map(checkPhotoFile).find(Boolean) || '';
        onError(problem);
        onChange(problem ? [] : picked);
      }} />
      <small>{PHOTO_HINT}</small>
      {previews.length > 0 && (
        <div className="issue-photos">
          {previews.map((url, i) => <img key={url} src={url} alt={`Selected photo ${i + 1}`} />)}
        </div>
      )}
    </>
  );
}

function SavedPhotos({ requestId, role, count, label }) {
  const [photos, setPhotos] = useState([]);
  useEffect(() => {
    let active = true;
    getReportPhotos(requestId, role, count)
      .then(urls => { if (active) setPhotos(urls); })
      .catch(() => { if (active) setPhotos([]); });
    return () => { active = false; };
  }, [requestId, role, count]);
  if (!photos.length) return null;
  return (
    <div className="issue-photos">
      {photos.map((url, i) => <img key={i} src={url} alt={`${label} photo ${i + 1}`} />)}
    </div>
  );
}

// Report details shared by the transaction page and the admin page.
export function IssueReportDetails({ report, viewerId, names = {} }) {
  const status = effectiveReportStatus(report);
  const who = uid => (uid === viewerId ? 'You' : names[uid] || 'The other user');
  return (
    <>
      <p>
        <span className={`issue-status issue-status-${status.toLowerCase()}`}>{status}</span>{' '}
        <strong>{report.kind}</strong> reported by {who(report.reporterId)}
      </p>
      {status === REPORT_STATUS.open && (
        <p>{daysLeft(report)} day(s) left to resolve. If it is not resolved, it closes as Disputed on both profiles.</p>
      )}
      <p className="issue-text">{report.description}</p>
      <SavedPhotos requestId={report.requestId} role="report" count={report.photoCount} label="Report" />
      {report.respondedAt ? (
        <>
          <h4>Response from {who(report.reportedId)}</h4>
          <p className="issue-text">{report.responseText}</p>
          <SavedPhotos requestId={report.requestId} role="response" count={report.responsePhotoCount} label="Response" />
        </>
      ) : <p>No response yet.</p>}
    </>
  );
}

// IR: report a problem with a borrowed item, respond to a report, or resolve it.
export default function IssueReportPanel({ request, uid }) {
  const [report, setReport] = useState(undefined);
  const [kinds, setKinds] = useState([]);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('');
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => watchReport(request.id, row => {
    setReport(row);
    markDisputedIfExpired(row);
  }, () => setReport(null)), [request.id]);

  useEffect(() => {
    let active = true;
    getReturnReceivedAt(request)
      .then(at => { if (active) setKinds(allowedReportKinds(request, uid, at)); })
      .catch(() => { if (active) setKinds([]); });
    return () => { active = false; };
  }, [request, uid]);

  async function run(save, failure) {
    setBusy(true);
    setError('');
    try {
      await saveWithTimeout(() => save());
      setOpen(false);
      setText('');
      setFiles([]);
    } catch (cause) {
      setError(`${failure} ${userMessage(cause, 'Please try again.')}`);
    } finally {
      setBusy(false);
    }
  }

  if (report === undefined) return null;
  const isBorrower = uid === request.requesterId;
  const names = { [request.ownerId]: 'The lender', [request.requesterId]: 'The borrower' };

  if (!report) {
    if (!kinds.length) return null;
    return (
      <section className="item-request issue-report">
        <h3>Problem with the item?</h3>
        {!open ? (
          <button type="button" className="issue-secondary" onClick={() => { setOpen(true); setKind(kinds[0]); }}>
            Report a problem
          </button>
        ) : (
          <form onSubmit={event => {
            event.preventDefault();
            if (!files.length) { setError('Please add at least one photo.'); return; }
            run(() => fileReport(request, uid, kind, text, files), 'The report could not be sent.');
          }}>
            <label htmlFor="issue-kind">What happened?</label>
            <select id="issue-kind" value={kind} onChange={event => setKind(event.target.value)}>
              {kinds.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
            <label htmlFor="issue-text">Describe the problem</label>
            <textarea id="issue-text" rows={4} maxLength={MAX_REPORT_TEXT} value={text}
              onChange={event => setText(event.target.value)} />
            <PhotoPicker id="issue-photos" files={files} onChange={setFiles} onError={setError} />
            <p>
              The other user can respond. If the report is not resolved within 7 days, it closes as Disputed on both
              profiles{isBorrower ? '.' : ', and the borrower does not get points for this borrowing.'}
            </p>
            <button type="submit" disabled={busy}>{busy ? 'Sending...' : 'Send report'}</button>{' '}
            <button type="button" className="issue-secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          </form>
        )}
        {error && <p role="alert" className="error">{error}</p>}
      </section>
    );
  }

  const status = effectiveReportStatus(report);
  const canRespond = status === REPORT_STATUS.open && report.reportedId === uid && !report.respondedAt;
  const canResolve = status === REPORT_STATUS.open && report.reporterId === uid;
  return (
    <section className="item-request issue-report">
      <h3>Problem report</h3>
      <IssueReportDetails report={report} viewerId={uid} names={names} />
      {canRespond && (!open ? (
        <button type="button" className="issue-secondary" onClick={() => setOpen(true)}>Respond to this report</button>
      ) : (
        <form onSubmit={event => {
          event.preventDefault();
          run(() => respondToReport(request.id, uid, text, files), 'Your response could not be sent.');
        }}>
          <label htmlFor="issue-response">Your side</label>
          <textarea id="issue-response" rows={4} maxLength={MAX_REPORT_TEXT} value={text}
            onChange={event => setText(event.target.value)} />
          <PhotoPicker id="issue-response-photos" files={files} onChange={setFiles} onError={setError} />
          <p>You can respond once.</p>
          <button type="submit" disabled={busy}>{busy ? 'Sending...' : 'Send response'}</button>{' '}
          <button type="button" className="issue-secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
        </form>
      ))}
      {canResolve && (
        <button type="button" disabled={busy}
          onClick={() => run(() => closeReport(request.id, uid, REPORT_STATUS.resolved), 'The report could not be resolved.')}>
          {busy ? 'Saving...' : 'Mark as resolved'}
        </button>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}
