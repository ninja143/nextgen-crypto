import defaultPool from '../connections/database.js';

// Initialize tables on import
export const initializeDatabase = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();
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
        kyc_level VARCHAR(20) DEFAULT 'pending' CHECK (kyc_level IN ('pending', 'verified', 'rejected')),
        kyc_status JSONB DEFAULT '{}'::jsonb,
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

    // Trades table — trade execution records
    await client.query(`
      CREATE TABLE IF NOT EXISTS trades (
        id SERIAL PRIMARY KEY,
        buy_order_id INTEGER REFERENCES orders(id),
        sell_order_id INTEGER REFERENCES orders(id),
        pair VARCHAR(20) NOT NULL,
        price DECIMAL(16,8) NOT NULL,
        amount DECIMAL(16,8) NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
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

    // Liquidity dbPools
    await client.query(`
      CREATE TABLE IF NOT EXISTS liquidity_dbPools (
        id SERIAL PRIMARY KEY,
        symbol VARCHAR(20) NOT NULL,
        total_value DECIMAL(18, 8) DEFAULT 0,
        fee_percentage DECIMAL(5, 2) DEFAULT 0.1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Wallets table
    await client.query(`
      CREATE TABLE IF NOT EXISTS wallets (
        id SERIAL PRIMARY KEY,
        user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        balances JSONB DEFAULT '{}'::jsonb NOT NULL,
        total_deposited NUMERIC(30, 8) DEFAULT 0,
        total_withdrawn NUMERIC(30, 8) DEFAULT 0,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    // Transactions table — for deposits, withdrawals, and internal transfers
    await client.query(`
      CREATE TABLE IF NOT EXISTS transactions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        type VARCHAR(20) NOT NULL CHECK (type IN ('DEPOSIT', 'WITHDRAWAL', 'TRANSFER')),
        coin VARCHAR(10) NOT NULL,
        amount NUMERIC(30, 8) NOT NULL,
        fee NUMERIC(30, 8) DEFAULT 0,
        address VARCHAR(255),
        txid VARCHAR(255),
        status VARCHAR(20) DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED', 'CANCELLED')),
        metadata JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    // Staking plans — flexible & locked staking products
    await client.query(`
      CREATE TABLE IF NOT EXISTS staking_plans (
        id SERIAL PRIMARY KEY,
        coin VARCHAR(10) NOT NULL,
        type VARCHAR(20) NOT NULL CHECK (type IN ('flexible', 'locked')),
        apy DECIMAL(5, 2) NOT NULL,
        min_amount DECIMAL(30, 8) NOT NULL DEFAULT 0,
        lock_period_days INTEGER,
        early_withdrawal_penalty_pct DECIMAL(5, 2) DEFAULT 0,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Seed default staking plans (idempotent)
    await client.query(`
      INSERT INTO staking_plans (coin, type, apy, min_amount, lock_period_days, early_withdrawal_penalty_pct, is_active)
      SELECT 'USDT', 'flexible', 5.00, 10, NULL, 0, TRUE
      WHERE NOT EXISTS (SELECT 1 FROM staking_plans WHERE coin = 'USDT' AND type = 'flexible')
    `);
    await client.query(`
      INSERT INTO staking_plans (coin, type, apy, min_amount, lock_period_days, early_withdrawal_penalty_pct, is_active)
      SELECT 'USDT', 'locked', 12.00, 100, 30, 2.00, TRUE
      WHERE NOT EXISTS (SELECT 1 FROM staking_plans WHERE coin = 'USDT' AND type = 'locked')
    `);
    await client.query(`
      INSERT INTO staking_plans (coin, type, apy, min_amount, lock_period_days, early_withdrawal_penalty_pct, is_active)
      SELECT 'BTC', 'locked', 8.00, 0.001, 90, 3.00, TRUE
      WHERE NOT EXISTS (SELECT 1 FROM staking_plans WHERE coin = 'BTC' AND type = 'locked')
    `);
    await client.query(`
      INSERT INTO staking_plans (coin, type, apy, min_amount, lock_period_days, early_withdrawal_penalty_pct, is_active)
      SELECT 'ETH', 'locked', 7.00, 0.01, 90, 3.00, TRUE
      WHERE NOT EXISTS (SELECT 1 FROM staking_plans WHERE coin = 'ETH' AND type = 'locked')
    `);

    // User stakes — active staking positions
    await client.query(`
      CREATE TABLE IF NOT EXISTS user_stakes (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        coin VARCHAR(10) NOT NULL,
        type VARCHAR(20) NOT NULL CHECK (type IN ('flexible', 'locked')),
        amount DECIMAL(30, 8) NOT NULL,
        apy DECIMAL(5, 2) NOT NULL,
        locked_until TIMESTAMP WITH TIME ZONE,
        reward_rate_per_hour DECIMAL(30, 8) DEFAULT 0,
        accumulated_reward DECIMAL(30, 8) DEFAULT 0,
        status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'completed', 'unstaked', 'cancelled')),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    // AI trading signals & sentiment records — generated by the AI Trading Copilot
    await client.query(`
      CREATE TABLE IF NOT EXISTS ai_signals (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        pair VARCHAR(20) NOT NULL,
        signal VARCHAR(20) NOT NULL CHECK (signal IN ('buy', 'sell', 'hold')),
        confidence DECIMAL(5, 2) NOT NULL,
        sentiment_score DECIMAL(5, 2),
        risk_warning TEXT,
        reasoning TEXT,
        metadata JSONB DEFAULT '{}'::jsonb,
        expires_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    // Merkle tree balance commitments for ZKP Proof of Reserves
    await client.query(`
      CREATE TABLE IF NOT EXISTS por_commitments (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        merkle_root VARCHAR(66) NOT NULL,
        balance_commitment VARCHAR(66) NOT NULL,
        salt VARCHAR(64) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        UNIQUE(user_id)
      )
    `);

    // API keys table — for programmatic trading access
    await client.query(`
      CREATE TABLE IF NOT EXISTS api_keys (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        key_id VARCHAR(64) UNIQUE NOT NULL,
        secret_key TEXT NOT NULL,
        name VARCHAR(100) NOT NULL,
        ip_whitelist TEXT[] DEFAULT '{}',
        permissions JSONB DEFAULT '["read"]'::jsonb,
        last_used TIMESTAMP WITH TIME ZONE,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    // Margin accounts — store margin state and equity
    await client.query(`
      CREATE TABLE IF NOT EXISTS margin_accounts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        collateral_balances JSONB DEFAULT '{}'::jsonb NOT NULL,
        max_leverage DECIMAL(5, 2) DEFAULT 10.00,
        margin_level DECIMAL(18, 2) DEFAULT 0,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    // Cross-collateral positions — tracks individual open positions
    await client.query(`
      CREATE TABLE IF NOT EXISTS cross_collateral_positions (
        id SERIAL PRIMARY KEY,
        margin_account_id INTEGER REFERENCES margin_accounts(id) ON DELETE CASCADE,
        symbol VARCHAR(20) NOT NULL,
        side VARCHAR(10) NOT NULL CHECK (side IN ('LONG', 'SHORT')),
        entry_price DECIMAL(18, 8) NOT NULL,
        quantity DECIMAL(18, 8) NOT NULL,
        maintenance_margin_req DECIMAL(5, 4) DEFAULT 0.05,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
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

export const up = initializeDatabase;
