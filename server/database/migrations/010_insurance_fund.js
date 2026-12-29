import defaultPool from '../connections/database.js';

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  let client;
  try {
    client = await dbPool.connect();

    // Single-row insurance fund
    await client.query(`
      CREATE TABLE IF NOT EXISTS insurance_fund (
        id SERIAL PRIMARY KEY,
        balance_usdt NUMERIC(24, 2) NOT NULL DEFAULT 0,
        total_adl_transfers_usdt NUMERIC(24, 2) NOT NULL DEFAULT 0,
        total_fund_shortfalls_usdt NUMERIC(24, 2) NOT NULL DEFAULT 0,
        total_liquidations INT NOT NULL DEFAULT 0,
        total_deposits_usdt NUMERIC(24, 2) NOT NULL DEFAULT 0,
        total_withdrawals_usdt NUMERIC(24, 2) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // Ledger — every fund movement
    await client.query(`
      CREATE TABLE IF NOT EXISTS insurance_fund_ledger (
        id SERIAL PRIMARY KEY,
        fund_id INTEGER NOT NULL REFERENCES insurance_fund(id) ON DELETE CASCADE,
        entry_type VARCHAR(30) NOT NULL
          CHECK (entry_type IN ('SEED','ADL_SHORTFALL_COVERED','FUND_COVERED','ADMIN_DEPOSIT','ADMIN_WITHDRAWAL')),
        amount_usdt NUMERIC(24, 2) NOT NULL,
        position_id INTEGER REFERENCES derivatives_positions(id) ON DELETE SET NULL,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        note VARCHAR(300),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // Seed the fund row (idempotent)
    await client.query(`
      INSERT INTO insurance_fund (id, balance_usdt, updated_at)
      VALUES (1, 100000, NOW())
      ON CONFLICT (id) DO NOTHING
    `);

    // Seed a ledger entry
    await client.query(`
      INSERT INTO insurance_fund_ledger (fund_id, entry_type, amount_usdt, note, created_at)
      SELECT 1, 'SEED', 100000, 'Initial insurance fund seed', NOW()
      WHERE NOT EXISTS (
        SELECT 1 FROM insurance_fund_ledger WHERE fund_id = 1 AND entry_type = 'SEED'
      )
    `);

    // Indexes
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_ifl_fund ON insurance_fund_ledger (fund_id, created_at DESC)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_ifl_user ON insurance_fund_ledger (user_id, created_at DESC)
    `);

    console.log('Insurance fund tables initialized');
  } catch (err) {
    console.error('Insurance fund migration failed:', err);
    throw err;
  } finally {
    if (client) client.release();
  }
};
