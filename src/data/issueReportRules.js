// IR: report damaged, missing-part, or unreturned borrowed items.
// Plain helpers with no Firebase imports, so they can be unit tested.
// firestore.rules enforces the same checks.

export const REPORT_KINDS = {
  damaged: 'Damaged',
  missingParts: 'Missing Parts',
  notReturned: 'Not Returned',
};

export const REPORT_STATUS = {
  open: 'Open',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
  disputed: 'Disputed',
};

export const REPORT_WINDOW_DAYS = 7;
export const MAX_REPORT_PHOTOS = 3;
export const MAX_REPORT_TEXT = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function toMillis(value) {
  if (!value) return null;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return typeof value === 'number' ? value : null;
}

// The report closes as Disputed if nobody resolves it within 7 days.
export function reportDeadline(report) {
  const created = toMillis(report?.createdAt);
  return created === null ? null : created + REPORT_WINDOW_DAYS * DAY_MS;
}

export function isReportExpired(report, now = Date.now()) {
  const deadline = reportDeadline(report);
  return report?.status === REPORT_STATUS.open && deadline !== null && now >= deadline;
}

// An Open report past its deadline counts as Disputed even before it is saved that way.
export function effectiveReportStatus(report, now = Date.now()) {
  if (!report) return null;
  return isReportExpired(report, now) ? REPORT_STATUS.disputed : report.status;
}

export function daysLeft(report, now = Date.now()) {
  const deadline = reportDeadline(report);
  if (deadline === null) return REPORT_WINDOW_DAYS;
  return Math.max(0, Math.ceil((deadline - now) / DAY_MS));
}

// Same cut-off as the rules: the day after the return date, 08:00 UTC.
export function isReturnOverdue(endDate, now = Date.now()) {
  if (typeof endDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return false;
  const [year, month, day] = endDate.split('-').map(Number);
  return now >= Date.UTC(year, month - 1, day + 1, 8);
}

// Which report types this user may file now. returnReceivedAt is when the
// lender confirmed the return (only needed at the Received stage).
export function allowedReportKinds(request, uid, returnReceivedAt = null, now = Date.now()) {
  if (!request || request.listingType !== 'lend' || request.status !== 'Approved') return [];
  const isOwner = request.ownerId === uid;
  if (!isOwner && request.requesterId !== uid) return [];
  const stage = request.stage || 'Approved';
  const kinds = [];
  const received = toMillis(returnReceivedAt);
  const inWindow = ['Pickup', 'Return'].includes(stage)
    || (stage === 'Received' && received !== null && now < received + REPORT_WINDOW_DAYS * DAY_MS);
  if (inWindow) kinds.push(REPORT_KINDS.damaged, REPORT_KINDS.missingParts);
  if (isOwner && ['Pickup', 'Return'].includes(stage) && isReturnOverdue(request.endDate, now)) {
    kinds.push(REPORT_KINDS.notReturned);
  }
  return kinds;
}

// The borrower's +5 points wait while a report against them is not Resolved or Dismissed.
export function borrowerPointsWithheld(report, request) {
  return Boolean(report && request && report.reportedId === request.requesterId
    && ![REPORT_STATUS.resolved, REPORT_STATUS.dismissed].includes(report.status));
}

export function reportPhotoId(requestId, role, index) {
  return `${requestId}_${role}_${index}`;
}
