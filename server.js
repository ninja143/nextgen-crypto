import dotenv from 'dotenv';
dotenv.config({ path: './config.env' });

import express from 'express';
import http from 'http';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { default as pool, initializeDatabase, query } from './src/database.js';
import Redis from 'ioredis';

// ── Redis ──────────────────────────────────────────────────────────
const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: Number(process.env.REDIS_PORT) || 6379,
  maxRetriesPerRequest: 3,
  lazyConnect: true,
});

let redisDown = false;
redis.on('connect', () => {
  if (redisDown) console.log('✅ Redis reconnected');
  redisDown = false;
});
redis.on('error', (err) => {
  if (redisDown) return; // already warned — skip the retry spam
  redisDown = true;
  console.warn('⚠️  Redis unavailable:', err.message || err.code || '(no message)', '— running without cache; ioredis will keep retrying');
});

// ── PostgreSQL init ────────────────────────────────────────────────
const app = express();

// CORS — allow the CRA dev origin (and any FRONTEND_URL) to call the API
app.use(
  cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:3000',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-bypass-2fa', 'x-2fa-verified'],
  })
);

app.use(express.json());

// ── Auth helpers ────────────────────────────────────────────────────
const signAccessToken = (user) =>
  jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: `${process.env.JWT_EXPIRES_IN || 48}h`,
  });

const toPublicUser = (row) => ({
  id: row.id,
  accountName: row.email,
  email: row.email,
  name: row.name,
  role: row.role,
  kycLevel: 0,
  userTier: 'basic',
  isTwofaEnabled: false,
  referralCode: row.referral_code || null,
  isActive: row.is_active,
  createdAt: row.created_at,
});

// POST /api/v1/users/login  ← matches frontend JWTContext.login
app.post('/api/v1/users/login', async (req, res) => {
  try {
    const { accountName, email, password } = req.body;
    const identifier = accountName || email;
    if (!identifier || !password) {
      return res.status(400).json({ status: 'error', message: { needLogin: 'Please provide account name and password' } });
    }

    const { rows } = await query('SELECT * FROM users WHERE lower(email) = lower($1)', [identifier]);
    if (rows.length === 0) {
      return res.status(404).json({ status: 'error', message: { accountName: 'No user found with this account name' } });
    }
    const row = rows[0];

    const ok = await bcrypt.compare(password, row.password);
    if (!ok) {
      return res.status(400).json({ status: 'error', message: { password: 'Incorrect password' } });
    }
    if (row.is_active === false) {
      return res.status(403).json({ status: 'error', message: { active: 'Your account has been blocked' } });
    }

    const user = toPublicUser(row);
    const token = signAccessToken(user);
    return res.status(200).json({ status: 'success', token, data: { user } });
  } catch (err) {
    console.error('login error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Internal server error' } });
  }
});

// GET /api/v1/users/logout  ← matches frontend JWTContext.logout
app.get('/api/v1/users/logout', (_req, res) => {
  res.status(200).json({ status: 'success' });
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

// ── Startup ────────────────────────────────────────────────────────
async function start() {
  try {
    await pool.query('SELECT 1');
    console.log('✅ PostgreSQL connected');
  } catch (err) {
    console.error('❌ PostgreSQL connection failed:', err.message);
    process.exit(1);
  }

  try {
    await initializeDatabase();
    console.log('✅ Database tables initialized');
  } catch (err) {
    console.error('⚠️  Table init skipped (already initialized):', err.message);
  }

  try {
    await redis.connect();
  } catch {
    // The 'error' handler above already warned; proceed without cache.
  }

  const port = Number(process.env.PORT) || 5001;
  const server = http.createServer(app);

  server.listen(port, () => {
    console.log(`🚀 NextGen server running on port ${port}`);
  });

  // ── Graceful shutdown ────────────────────────────────────────────
  const shutdown = async (signal) => {
    console.log(`\n${signal} received — shutting down…`);
    server.close(async () => {
      try {
        await redis.quit();
      } catch {
        redis.disconnect();
      }
      await pool.end();
      console.log('Bye 👋');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start();

export { app, redis };
