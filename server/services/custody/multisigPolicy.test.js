import test from 'node:test';
import assert from 'node:assert/strict';
import { MultisigPolicyError, recordSignerApproval } from './multisigPolicy.js';

test('records a distinct authorized approval below threshold', () => {
  const result = recordSignerApproval({
    approvals: ['10'],
    signerId: 11,
    threshold: 3,
    authorized: true
  });
  assert.deepEqual(result.approvals, ['10', '11']);
  assert.equal(result.approvalCount, 2);
  assert.equal(result.ready, false);
  assert.equal(result.status, 'pending');
});

test('marks a proposal ready when the threshold is reached', () => {
  const result = recordSignerApproval({
    approvals: ['10'],
    signerId: 11,
    threshold: 2,
    authorized: true
  });
  assert.equal(result.ready, true);
  assert.equal(result.status, 'ready');
});

test('rejects duplicate and unauthorized approvals', () => {
  assert.throws(
    () => recordSignerApproval({ approvals: ['10'], signerId: 10, threshold: 2, authorized: true }),
    MultisigPolicyError
  );
  assert.throws(
    () => recordSignerApproval({ approvals: [], signerId: 10, threshold: 2, authorized: false }),
    /not authorized/
  );
});

test('rejects invalid thresholds', () => {
  assert.throws(
    () => recordSignerApproval({ approvals: [], signerId: 10, threshold: 0, authorized: true }),
    /threshold is invalid/
  );
});
