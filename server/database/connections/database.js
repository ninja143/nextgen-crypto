import { Pool } from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: new URL('../../../.env', import.meta.url) });
dotenv.config({ path: new URL('../../../config.env', import.meta.url) });

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  database: process.env.DB_NAME || 'nextgen_crypto',
  max: 20,
  idleTimeoutMillis: 30000,
});

// Query function for running SQL queries
export const query = (text, params) => pool.query(text, params);

// Connect to the admin database (postgres) and create the target database if it does not exist
export const ensureDatabase = async () => {
  const dbName = (process.env.DB_NAME || 'nextgen_crypto').replace(/[^a-zA-Z0-9_]/g, '');
  const adminPool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 5432,
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    database: process.env.DB_ADMIN_NAME || 'postgres',
  });
  const client = await adminPool.connect();
  try {
    const { rows } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (rows.length === 0) {
      await client.query(`CREATE DATABASE ${dbName}`);
      console.log(`Database "${dbName}" created successfully`);
    } else {
      console.log(`Database "${dbName}" already exists`);
    }
  } finally {
    client.release();
    await adminPool.end();
  }
};

// Connect and log
pool.on('connect', () => {
  console.log('PostgreSQL connected successfully!');
});

pool.on('error', (err) => {
  console.error('PostgreSQL error:', err);
  process.exit(1);
});

export default pool;
