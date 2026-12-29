import crypto from 'node:crypto';

export class MockKycProvider {
  constructor() {
    this.name = 'mock';
  }

  async submitApplication({ userId, requestedTier, documentTypes = [] }) {
    return {
      provider: this.name,
      externalReference: `mock-${crypto.randomUUID()}`,
      status: 'PENDING_REVIEW',
      requestedTier,
      documentTypes,
      result: {
        automatedDecision: false,
        identityVerified: false,
        sanctionsScreened: false,
        message: 'Mock provider received the application; manual reviewer action is required.'
      },
      metadata: { userId, receivedAt: new Date().toISOString() }
    };
  }
}

export const createKycProvider = (providerName = process.env.KYC_PROVIDER || 'mock') => {
  if (providerName !== 'mock') {
    throw new Error(`KYC provider "${providerName}" is not configured. Configure an approved adapter before enabling it.`);
  }
  return new MockKycProvider();
};
