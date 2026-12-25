import dotenv from 'dotenv';
dotenv.config({ path: './config.env' });

import express from 'express';
import http from 'http';
import { default as pool, initializeDatabase, query } from './src/database.js';
import Redis from 'ioredis';

// ── Redis ──────────────────────────────────────────────────────────
const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: Number(process.env.REDIS_PORT) || 6379,
  maxRetriesPerRequest: 3,
  lazyConnect: true,
});

redis.on('connect', () => console.log('✅ Redis connected'));
redis.on('error', (err) => console.warn('⚠️  Redis error:', err.message));

// ── PostgreSQL init ────────────────────────────────────────────────
const app = express();
app.use(express.json());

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

  await redis.connect();

  const port = Number(process.env.PORT) || 5001;
  const server = http.createServer(app);

  server.listen(port, () => {
    console.log(`🚀 NextGen server running on port ${port}`);
  });

  // ── Graceful shutdown ────────────────────────────────────────────
  const shutdown = async (signal) => {
    console.log(`\n${signal} received — shutting down…`);
    server.close(async () => {
      await redis.quit();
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
