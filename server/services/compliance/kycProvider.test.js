import test from 'node:test';
import assert from 'node:assert/strict';
import { createKycProvider } from './kycProvider.js';

test('mock KYC provider never auto-verifies an applicant', async () => {
  const provider = createKycProvider('mock');
  const result = await provider.submitApplication({
    userId: 42,
    requestedTier: 'basic',
    documentTypes: ['id_document']
  });
  assert.equal(result.status, 'PENDING_REVIEW');
  assert.equal(result.result.automatedDecision, false);
  assert.equal(result.result.identityVerified, false);
  assert.equal(result.result.sanctionsScreened, false);
});

test('unconfigured external KYC providers fail closed', () => {
  assert.throws(() => createKycProvider('sumsub'), /not configured/);
});
