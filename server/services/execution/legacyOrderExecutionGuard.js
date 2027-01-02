/**
 * Prevent the legacy order path from accepting orders without durable
 * reservation and settlement. Even resting limit/iceberg orders are unsafe:
 * the legacy book is in-memory and does not reserve customer liabilities.
 */
export const assertLegacyOrderExecutionSupported = (type) => {
  const normalizedType = String(type || '').trim().toLowerCase();
  if (['limit', 'market', 'stop_limit', 'stop_market', 'trailing_stop', 'iceberg'].includes(normalizedType)) {
    throw new Error(
      'Orders are temporarily unavailable until durable matching, funds reservation, and ledger-backed settlement are integrated.'
    );
  }
};
