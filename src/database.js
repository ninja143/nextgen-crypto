import { Pool } from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: ['./config.env', '.env'] });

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

// Connect and log
pool.on('connect', () => {
  console.log('PostgreSQL connected successfully!');
});

pool.on('error', (err) => {
  console.error('PostgreSQL error:', err);
  process.exit(1);
});

// Initialize tables on import
export const initializeDatabase = async () => {
  const client = await pool.connect();
  try {
    // Users table
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        role VARCHAR(50) DEFAULT 'user',
        referral_code VARCHAR(20) UNIQUE,
        referred_by INTEGER REFERENCES users(id),
        balance DECIMAL(18, 2) DEFAULT 0,
        is_active BOOLEAN DEFAULT TRUE,
        referral_stats JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Orders table
    await client.query(`
      CREATE TABLE IF NOT EXISTS orders (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        symbol VARCHAR(50) NOT NULL,
        side VARCHAR(10) NOT NULL CHECK (side IN ('BUY', 'SELL')),
        order_type VARCHAR(20) NOT NULL CHECK (order_type IN ('LIMIT', 'MARKET', 'STOP', 'STOP_LIMIT', 'OCO', 'TRAILING_STOP')),
        price DECIMAL(18, 8),
        original_quantity DECIMAL(18, 8) NOT NULL,
        remaining_quantity DECIMAL(18, 8) DEFAULT 0,
        filled_quantity DECIMAL(18, 8) DEFAULT 0,
        average_price DECIMAL(18, 8) DEFAULT 0,
        time_in_force VARCHAR(10) CHECK (time_in_force IN ('GTC', 'IOC', 'FOK', 'DAY')),
        status VARCHAR(20) DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'NEW', 'PARTIALLY_FILLED', 'FULLY_FILLED', 'CANCELLED', 'REJECTED', 'EXPIRED')),
        post_only BOOLEAN DEFAULT FALSE,
        oco_partner_order_id INTEGER REFERENCES orders(id),
        trigger_price DECIMAL(18, 8),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Referrals table
    await client.query(`
      CREATE TABLE IF NOT EXISTS referrals (
        id SERIAL PRIMARY KEY,
        referrer_id INTEGER REFERENCES users(id),
        referee_id INTEGER REFERENCES users(id),
        referral_code VARCHAR(20) UNIQUE NOT NULL,
        status VARCHAR(20) DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'EXPIRED')),
        taker_commission_pct DECIMAL(5, 2) DEFAULT 0,
        maker_commission_pct DECIMAL(5, 2) DEFAULT 0,
        commission_type VARCHAR(20) DEFAULT 'PERCENTAGE' CHECK (commission_type IN ('PERCENTAGE', 'FIXED')),
        tier_levels JSON DEFAULT '[]',
        lifetime_trades INTEGER DEFAULT 0,
        lifetime_volume DECIMAL(18, 8) DEFAULT 0,
        monthly_trades INTEGER DEFAULT 0,
        monthly_volume DECIMAL(18, 8) DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Trading pairs
    await client.query(`
      CREATE TABLE IF NOT EXISTS trading_pairs (
        id SERIAL PRIMARY KEY,
        base_currency VARCHAR(10) NOT NULL,
        quote_currency VARCHAR(10) NOT NULL,
        status VARCHAR(20) DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Liquidity pools
    await client.query(`
      CREATE TABLE IF NOT EXISTS liquidity_pools (
        id SERIAL PRIMARY KEY,
        symbol VARCHAR(20) NOT NULL,
        total_value DECIMAL(18, 8) DEFAULT 0,
        fee_percentage DECIMAL(5, 2) DEFAULT 0.1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Audit logs
    await client.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        action VARCHAR(100) NOT NULL,
        details JSON,
        ip_address VARCHAR(45),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    console.log('Database tables initialized successfully');
  } catch (err) {
    console.error('Error initializing database:', err);
    throw err;
  } finally {
    client.release();
  }
};

export default pool;
