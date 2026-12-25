import { Pool } from 'pg';
import { createHmac } from 'crypto';

// PostgreSQL connection pool for core transactional data
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  database: process.env.DB_NAME || 'nextgen_crypto',
  max: 20,
  connectionTimeoutMillis: 30000,
});

// Query helper for async/await
const query = (text, params) => pool.query(text, params);

// Health check
pool.on('connect', () => {
  console.log('PostgreSQL connected successfully!');
});

pool.on('error', (err) => {
  console.error('PostgreSQL error:', err);
});

// Export connection and query
export { pool, query };

// Close pool on process exit
process.on('SIGTERM', () => {
  pool.end();
});

process.on('SIGINT', () => {
  pool.end();
});
