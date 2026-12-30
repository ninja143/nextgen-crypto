import defaultPool from '../connections/database.js';

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();

  try {
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS margin_health_snapshots (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        margin_account_id INTEGER NOT NULL REFERENCES margin_accounts(id) ON DELETE CASCADE,
        margin_level NUMERIC(18, 8),
        collateral_balances JSONB NOT NULL DEFAULT '{}'::jsonb,
        positions JSONB NOT NULL DEFAULT '[]'::jsonb,
        valuation_status VARCHAR(24) NOT NULL DEFAULT 'UNVALUED'
          CHECK (valuation_status IN ('UNVALUED', 'PARTIALLY_VALUED', 'VALUED')),
        source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_margin_health_user_created
      ON margin_health_snapshots (user_id, created_at DESC)
    `);

    await client.query('COMMIT');
    console.log('Margin health history table initialized');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Margin health history migration failed:', err);
    throw err;
  } finally {
    client.release();
  }
};
