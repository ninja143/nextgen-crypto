/**
 * Prevent the legacy order path from fabricating market fills. The durable
 * matching repository is not yet connected to reservation and settlement.
 */
export const assertLegacyOrderExecutionSupported = (type) => {
  const normalizedType = String(type || '').trim().toLowerCase();
  if (['market', 'stop_market', 'stop_limit', 'trailing_stop'].includes(normalizedType)) {
    throw new Error(
      'Market and stop orders are temporarily unavailable until durable matching, funds reservation, and ledger-backed settlement are integrated.'
    );
  }
};
