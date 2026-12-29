export const extractSocketToken = (handshake = {}) => {
  const authToken = handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) return authToken.trim();

  const authorization = handshake.headers?.authorization;
  if (typeof authorization === 'string') {
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (match) return match[1].trim();
  }

  return null;
};

export const normalizeMarketPair = (value, supportedPairs) => {
  if (typeof value !== 'string') return null;
  const pair = value.trim().toUpperCase();
  return supportedPairs.includes(pair) ? pair : null;
};

export const createSubscriptionPolicy = ({ maxSubscriptions = 10, minIntervalMs = 100 } = {}) => (
  socket,
  pair,
  now = Date.now()
) => {
  if (!socket.data) socket.data = {};
  if (!socket.data.marketSubscriptions) socket.data.marketSubscriptions = new Set();

  const subscriptions = socket.data.marketSubscriptions;
  if (subscriptions.has(pair)) return { allowed: true };

  const previousAt = socket.data.lastMarketSubscriptionAt;
  if (previousAt !== undefined && now - previousAt < minIntervalMs) {
    return { allowed: false, reason: 'RATE_LIMITED' };
  }
  if (!subscriptions.has(pair) && subscriptions.size >= maxSubscriptions) {
    return { allowed: false, reason: 'SUBSCRIPTION_LIMIT' };
  }

  socket.data.lastMarketSubscriptionAt = now;
  subscriptions.add(pair);
  return { allowed: true };
};
