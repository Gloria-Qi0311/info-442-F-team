import { test } from 'node:test';
import { deepEqual, equal } from 'node:assert/strict';
import {
  allowedReportKinds, borrowerPointsWithheld, daysLeft, effectiveReportStatus, isReturnOverdue,
} from '../src/data/issueReportRules.js';

const request = {
  listingType: 'lend', status: 'Approved', stage: 'Pickup',
  ownerId: 'owner', requesterId: 'borrower', endDate: '2026-12-01',
};
const DAY = 24 * 60 * 60 * 1000;

test('IR report types depend on the stage, the role and the return date', () => {
  const beforeDue = Date.parse('2026-12-01T20:00:00Z');
  const afterDue = Date.parse('2026-12-02T08:00:00Z');
  deepEqual(allowedReportKinds(request, 'borrower', null, afterDue), ['Damaged', 'Missing Parts']);
  deepEqual(allowedReportKinds(request, 'owner', null, beforeDue), ['Damaged', 'Missing Parts']);
  deepEqual(allowedReportKinds(request, 'owner', null, afterDue), ['Damaged', 'Missing Parts', 'Not Returned']);
  deepEqual(allowedReportKinds({ ...request, stage: 'Approved' }, 'owner', null, afterDue), []);
  deepEqual(allowedReportKinds(request, 'stranger', null, afterDue), []);
  deepEqual(allowedReportKinds({ ...request, listingType: 'sell' }, 'owner', null, afterDue), []);
});

test('IR reports stay open for 7 days after the return is received', () => {
  const received = { ...request, stage: 'Received' };
  const at = Date.parse('2026-12-03T00:00:00Z');
  deepEqual(allowedReportKinds(received, 'owner', at, at + 7 * DAY - 1), ['Damaged', 'Missing Parts']);
  deepEqual(allowedReportKinds(received, 'owner', at, at + 7 * DAY), []);
  deepEqual(allowedReportKinds(received, 'owner', null, at), []);
});

test('IR an open report becomes Disputed after 7 days', () => {
  const report = { status: 'Open', createdAt: Date.parse('2026-12-01T00:00:00Z') };
  equal(effectiveReportStatus(report, report.createdAt + 7 * DAY - 1), 'Open');
  equal(effectiveReportStatus(report, report.createdAt + 7 * DAY), 'Disputed');
  equal(effectiveReportStatus({ ...report, status: 'Resolved' }, report.createdAt + 30 * DAY), 'Resolved');
  equal(daysLeft(report, report.createdAt + DAY / 2), 7);
  equal(daysLeft(report, report.createdAt + 8 * DAY), 0);
});

test('IR borrower points wait only for an unresolved report against the borrower', () => {
  const against = { reportedId: 'borrower', status: 'Open' };
  equal(borrowerPointsWithheld(against, request), true);
  equal(borrowerPointsWithheld({ ...against, status: 'Disputed' }, request), true);
  equal(borrowerPointsWithheld({ ...against, status: 'Resolved' }, request), false);
  equal(borrowerPointsWithheld({ ...against, status: 'Dismissed' }, request), false);
  equal(borrowerPointsWithheld({ reportedId: 'owner', status: 'Open' }, request), false);
  equal(borrowerPointsWithheld(null, request), false);
});

test('IR return is overdue from the day after the return date', () => {
  equal(isReturnOverdue('2026-12-01', Date.parse('2026-12-02T07:59:59Z')), false);
  equal(isReturnOverdue('2026-12-01', Date.parse('2026-12-02T08:00:00Z')), true);
  equal(isReturnOverdue(undefined), false);
});
