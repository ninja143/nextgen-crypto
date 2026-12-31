/**
 * Prevent the legacy order path from fabricating market fills. The durable
 * matching repository is not yet connected to reservation and settlement.
 */
export const assertLegacyOrderExecutionSupported = (type) => {
  const normalizedType = String(type || '').trim().toLowerCase();
  if (normalizedType === 'market' || normalizedType === 'stop_market') {
    throw new Error(
      'Market and stop-market orders are temporarily unavailable until durable matching, funds reservation, and ledger-backed settlement are integrated.'
    );
  }
};
