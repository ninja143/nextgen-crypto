export class MultisigPolicyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MultisigPolicyError';
    this.statusCode = 400;
  }
}

export const recordSignerApproval = ({ approvals = [], signerId, threshold, authorized }) => {
  if (!authorized) {
    throw new MultisigPolicyError('Signer is not authorized for this vault');
  }

  const normalizedApprovals = Array.isArray(approvals) ? approvals.map(String) : [];
  const signer = String(signerId);
  if (normalizedApprovals.includes(signer)) {
    throw new MultisigPolicyError('Signer has already approved this proposal');
  }

  const parsedThreshold = Number(threshold);
  if (!Number.isSafeInteger(parsedThreshold) || parsedThreshold < 1 || parsedThreshold > 10) {
    throw new MultisigPolicyError('Vault threshold is invalid');
  }

  const nextApprovals = [...normalizedApprovals, signer];
  return {
    approvals: nextApprovals,
    approvalCount: nextApprovals.length,
    threshold: parsedThreshold,
    ready: nextApprovals.length >= parsedThreshold,
    status: nextApprovals.length >= parsedThreshold ? 'ready' : 'pending'
  };
};
