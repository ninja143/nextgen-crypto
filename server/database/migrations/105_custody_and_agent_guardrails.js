import defaultPool from '../connections/database.js';

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();

  try {
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE transactions
      ADD COLUMN IF NOT EXISTS available_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS withdrawal_policy_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb
    `);

    await client.query(`
      ALTER TABLE transactions
      DROP CONSTRAINT IF EXISTS transactions_status_check
    `);
    await client.query(`
      ALTER TABLE transactions
      ADD CONSTRAINT transactions_status_check
      CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED', 'CANCELLED', 'REJECTED'))
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS custody_profiles (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        stage VARCHAR(30) NOT NULL DEFAULT 'PLATFORM_MANAGED'
          CHECK (stage IN ('PLATFORM_MANAGED', 'SELF_CUSTODY_READY', 'INSTITUTIONAL')),
        passkey_verified BOOLEAN NOT NULL DEFAULT FALSE,
        smart_wallet_address VARCHAR(160),
        recovery_contacts JSONB NOT NULL DEFAULT '[]'::jsonb,
        recovery_threshold INTEGER NOT NULL DEFAULT 0 CHECK (recovery_threshold >= 0),
        hardware_signer_registered BOOLEAN NOT NULL DEFAULT FALSE,
        withdrawal_allowlist JSONB NOT NULL DEFAULT '[]'::jsonb,
        timelock_seconds INTEGER NOT NULL DEFAULT 0 CHECK (timelock_seconds BETWEEN 0 AND 2592000),
        policy_version INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS custody_events (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        event_type VARCHAR(80) NOT NULL,
        from_stage VARCHAR(30),
        to_stage VARCHAR(30),
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_custody_events_user_created
      ON custody_events (user_id, created_at DESC)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS agent_subaccounts (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        label VARCHAR(80) NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'REVOKED')),
        allowed_assets TEXT[] NOT NULL DEFAULT '{}',
        max_order_notional NUMERIC(30, 8) NOT NULL DEFAULT 1000 CHECK (max_order_notional > 0),
        daily_notional_limit NUMERIC(30, 8) NOT NULL DEFAULT 5000 CHECK (daily_notional_limit > 0),
        max_actions_per_day INTEGER NOT NULL DEFAULT 5 CHECK (max_actions_per_day BETWEEN 1 AND 1000),
        max_loss_budget NUMERIC(30, 8) NOT NULL DEFAULT 100 CHECK (max_loss_budget >= 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, label)
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_agent_subaccounts_user
      ON agent_subaccounts (user_id, created_at DESC)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS agent_intents (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        subaccount_id BIGINT NOT NULL REFERENCES agent_subaccounts(id) ON DELETE RESTRICT,
        client_request_id VARCHAR(128) NOT NULL,
        request_hash CHAR(64) NOT NULL,
        intent JSONB NOT NULL,
        preview JSONB NOT NULL,
        policy_version INTEGER NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'PREVIEWED'
          CHECK (status IN ('PREVIEWED', 'APPROVED', 'REJECTED', 'EXPIRED', 'KILLED')),
        expires_at TIMESTAMPTZ NOT NULL,
        approved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, client_request_id)
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_agent_intents_user_created
      ON agent_intents (user_id, created_at DESC)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS agent_kill_switches (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        enabled BOOLEAN NOT NULL DEFAULT FALSE,
        reason VARCHAR(255),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS strategy_allocations (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        strategy_id VARCHAR(100) NOT NULL,
        allocation_amount NUMERIC(30, 8) NOT NULL CHECK (allocation_amount > 0),
        max_exposure NUMERIC(30, 8) NOT NULL CHECK (max_exposure > 0),
        max_drawdown_pct NUMERIC(7, 4) NOT NULL CHECK (max_drawdown_pct BETWEEN 0 AND 100),
        max_correlation NUMERIC(7, 4) NOT NULL CHECK (max_correlation BETWEEN -1 AND 1),
        status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'REVOKED')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, strategy_id)
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_strategy_allocations_user
      ON strategy_allocations (user_id, created_at DESC)
    `);

    await client.query('COMMIT');
    console.log('Progressive custody and guarded agent tables initialized');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Phase 3 custody/agent migration failed:', err);
    throw err;
  } finally {
    client.release();
  }
};
