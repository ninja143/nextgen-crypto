import defaultPool from '../connections/database.js';

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  let client;
  try {
    client = await dbPool.connect();

    // Parent desk — one per institutional user
    await client.query(`
      CREATE TABLE IF NOT EXISTS institutional_desks (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
          CHECK (status IN ('ACTIVE','SUSPENDED')),
        total_sub_accounts INT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_inst_desk_user ON institutional_desks (user_id)
    `);

    // Child sub-accounts with segregated balances and RBAC roles
    await client.query(`
      CREATE TABLE IF NOT EXISTS institutional_sub_accounts (
        id SERIAL PRIMARY KEY,
        desk_id INTEGER NOT NULL REFERENCES institutional_desks(id) ON DELETE CASCADE,
        code VARCHAR(12) NOT NULL UNIQUE,
        label VARCHAR(120),
        role VARCHAR(20) NOT NULL DEFAULT 'TRADER'
          CHECK (role IN ('ADMIN','TREASURY','TRADER','VIEWER')),
        balances JSONB NOT NULL DEFAULT '{}'::jsonb,
        status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
          CHECK (status IN ('ACTIVE','FROZEN')),
        total_deposited NUMERIC(30, 8) NOT NULL DEFAULT 0,
        total_withdrawn NUMERIC(30, 8) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_inst_sub_desk ON institutional_sub_accounts (desk_id, created_at DESC)
    `);

    // Segregated transfer ledger — PARENT is the desk owner's main wallet
    await client.query(`
      CREATE TABLE IF NOT EXISTS institutional_transfers (
        id SERIAL PRIMARY KEY,
        desk_id INTEGER NOT NULL REFERENCES institutional_desks(id) ON DELETE CASCADE,
        from_account_id INTEGER REFERENCES institutional_sub_accounts(id) ON DELETE SET NULL,
        from_code VARCHAR(12),
        to_account_id INTEGER REFERENCES institutional_sub_accounts(id) ON DELETE SET NULL,
        to_code VARCHAR(12),
        desk_owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        acting_as_code VARCHAR(12),
        coin VARCHAR(10) NOT NULL,
        amount NUMERIC(30, 8) NOT NULL,
        note VARCHAR(300),
        status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED'
          CHECK (status IN ('COMPLETED','REJECTED')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_inst_xfer_desk ON institutional_transfers (desk_id, created_at DESC)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_inst_xfer_from ON institutional_transfers (from_account_id)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_inst_xfer_to ON institutional_transfers (to_account_id)
    `);

    console.log('Institutional sub-account tables initialized');
  } catch (err) {
    console.error('Institutional migration failed:', err);
    throw err;
  } finally {
    if (client) client.release();
  }
};
