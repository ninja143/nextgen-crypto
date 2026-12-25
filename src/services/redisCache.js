//
// Server-side Redis caching utilities for <5ms hot-path reads.
// Pass an ioredis instance; all functions are key-namespaced and
// JSON-serialised. Nothing here mutates global state.

const NS = 'ngc'; // namespace prefix

const key = (sub, id) => `${NS}:${sub}:${id}`;

// ── Order book (30 s TTL) ─────────────────────────────────────────
export const cacheOrderBook = async (redis, symbol, book) =>
  redis.set(key('ob', symbol.toUpperCase()), JSON.stringify(book), 'EX', 30);

export const getCachedOrderBook = async (redis, symbol) => {
  const raw = await redis.get(key('ob', symbol.toUpperCase()));
  return raw ? JSON.parse(raw) : null;
};

// ── Rate limiting (sliding window via INCR + EXPIRE) ─────────────
export const checkRateLimit = async (redis, identifier, limit = 100, windowSec = 60) => {
  const k = key('rl', identifier);
  const current = await redis.incr(k);
  if (current === 1) await redis.expire(k, windowSec);
  return { allowed: current <= limit, remaining: Math.max(limit - current, 0) };
};

// ── Referral tier hot cache (5 min TTL) ──────────────────────────
export const cacheReferralTier = async (redis, userId, tierData) =>
  redis.set(key('rt', userId), JSON.stringify(tierData), 'EX', 300);

export const getCachedReferralTier = async (redis, userId) => {
  const raw = await redis.get(key('rt', userId));
  return raw ? JSON.parse(raw) : null;
};

// ── Wallet balance snapshot (60 s TTL) ──────────────────────────
export const cacheWalletSnapshot = async (redis, userId, balances) =>
  redis.set(key('wb', userId), JSON.stringify(balances), 'EX', 60);

export const getCachedWallet = async (redis, userId) => {
  const raw = await redis.get(key('wb', userId));
  return raw ? JSON.parse(raw) : null;
};

// ── Session / WS state ───────────────────────────────────────────
export const cacheSession = async (redis, sessionId, state, ttlSec = 3600) =>
  redis.set(key('sess', sessionId), JSON.stringify(state), 'EX', ttlSec);

export const getCachedSession = async (redis, sessionId) => {
  const raw = await redis.get(key('sess', sessionId));
  return raw ? JSON.parse(raw) : null;
};

// ── Clear cached keys (pattern scan) ─────────────────────────────
export const clearCacheByPrefix = async (redis, prefix = 'ngc') => {
  const pattern = `${prefix}:*`;
  let cursor = '0';
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
    cursor = next;
    if (keys.length) await redis.del(...keys);
  } while (cursor !== '0');
};
