import crypto from 'node:crypto';
import defaultPool from '../database/connections/database.js';

export const hashApiSecret = (secret) => crypto.createHash('sha256').update(String(secret)).digest('hex');

export const safeHashEquals = (storedHash, candidateHash) => {
  if (!/^[a-f0-9]{64}$/i.test(String(storedHash || '')) || !/^[a-f0-9]{64}$/i.test(String(candidateHash || ''))) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(storedHash, 'hex'), Buffer.from(candidateHash, 'hex'));
};

export const hasApiPermission = (permissions, required) => {
  const scopes = Array.isArray(permissions) ? permissions : [];
  return scopes.includes(required) || scopes.includes('*');
};

export const authenticateApiKeyCredentials = async ({
  pool = defaultPool,
  keyId,
  secret,
  ipAddress = ''
}) => {
  const normalizedKeyId = String(keyId || '').trim();
  const rawSecret = String(secret || '');
  if (!normalizedKeyId || !rawSecret) {
    const error = new Error('API key id and secret are required');
    error.statusCode = 401;
    throw error;
  }

  const { rows: [apiKey] } = await pool.query(
    `SELECT id, user_id, key_id, secret_key_hash, permissions, ip_whitelist,
            expires_at, rate_limit_per_minute, is_active, revoked_at
     FROM api_keys WHERE key_id = $1`,
    [normalizedKeyId]
  );
  if (!apiKey || !apiKey.is_active || apiKey.revoked_at || !apiKey.secret_key_hash) {
    const error = new Error('API key is invalid, revoked or requires rotation');
    error.statusCode = 401;
    throw error;
  }

  const candidateHash = hashApiSecret(rawSecret);
  if (!safeHashEquals(apiKey.secret_key_hash, candidateHash)) {
    const error = new Error('API key secret is invalid');
    error.statusCode = 401;
    throw error;
  }
  if (apiKey.expires_at && new Date(apiKey.expires_at) <= new Date()) {
    const error = new Error('API key has expired');
    error.statusCode = 401;
    throw error;
  }

  const allowedIps = Array.isArray(apiKey.ip_whitelist) ? apiKey.ip_whitelist : [];
  const requestIp = String(ipAddress || '').replace(/^::ffff:/, '');
  if (allowedIps.length && !allowedIps.some((ip) => String(ip).replace(/^::ffff:/, '') === requestIp)) {
    const error = new Error('Request IP is not allowlisted for this API key');
    error.statusCode = 403;
    throw error;
  }

  const now = Date.now();
  const windowStart = new Date(Math.floor(now / 60000) * 60000);
  const { rows: [usage] } = await pool.query(
    `INSERT INTO api_key_usage_windows (api_key_id, window_start, request_count, updated_at)
     VALUES ($1, $2, 1, NOW())
     ON CONFLICT (api_key_id, window_start)
     DO UPDATE SET request_count = api_key_usage_windows.request_count + 1, updated_at = NOW()
     RETURNING request_count`,
    [apiKey.id, windowStart]
  );
  if (Number(usage.request_count) > Number(apiKey.rate_limit_per_minute)) {
    const error = new Error('API key rate limit exceeded');
    error.statusCode = 429;
    error.retryAfter = 60 - Math.floor((now % 60000) / 1000);
    throw error;
  }

  await pool.query(
    'UPDATE api_keys SET last_used = NOW(), last_used_ip = $1 WHERE id = $2',
    [requestIp || null, apiKey.id]
  );

  return {
    id: apiKey.id,
    userId: apiKey.user_id,
    keyId: apiKey.key_id,
    permissions: apiKey.permissions || []
  };
};

export const createApiKeyAuth = (pool = defaultPool) => async (req, res, next) => {
  try {
    req.apiKey = await authenticateApiKeyCredentials({
      pool,
      keyId: req.get('X-API-Key'),
      secret: req.get('X-API-Secret'),
      ipAddress: req.ip
    });
    return next();
  } catch (err) {
    if (err.retryAfter) res.set('Retry-After', String(err.retryAfter));
    if ((err.statusCode || 500) === 500) console.error('API key authentication error:', err.message);
    return res.status(err.statusCode || 500).json({ status: 'error', message: { error: err.statusCode ? err.message : 'API key authentication failed' } });
  }
};

export const requireApiKeyPermission = (permission) => (req, res, next) => {
  if (!req.apiKey || !hasApiPermission(req.apiKey.permissions, permission)) {
    return res.status(403).json({ status: 'error', message: { error: `API key requires permission: ${permission}` } });
  }
  return next();
};
