import defaultPool from '../connections/database.js';

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();

  try {
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS por_snapshots (
        id BIGSERIAL PRIMARY KEY,
        merkle_root CHAR(64),
        snapshot_checksum CHAR(64) NOT NULL,
        liability_totals JSONB NOT NULL DEFAULT '{}'::jsonb,
        reserve_totals JSONB NOT NULL DEFAULT '{}'::jsonb,
        reserve_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
        reserve_status VARCHAR(24) NOT NULL DEFAULT 'UNVERIFIED'
          CHECK (reserve_status IN ('UNVERIFIED', 'PARTIALLY_VERIFIED', 'VERIFIED')),
        solvency_status VARCHAR(24) NOT NULL DEFAULT 'INCOMPLETE'
          CHECK (solvency_status IN ('INCOMPLETE', 'SOLVENT', 'UNDERCOLLATERALIZED')),
        user_count INTEGER NOT NULL DEFAULT 0,
        asset_count INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_por_snapshots_created
      ON por_snapshots (created_at DESC)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS por_snapshot_leaves (
        id BIGSERIAL PRIMARY KEY,
        snapshot_id BIGINT NOT NULL REFERENCES por_snapshots(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        leaf_index INTEGER NOT NULL,
        balance_vector JSONB NOT NULL DEFAULT '{}'::jsonb,
        salt CHAR(64) NOT NULL,
        commitment CHAR(64) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (snapshot_id, user_id),
        UNIQUE (snapshot_id, leaf_index)
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_por_snapshot_leaves_user
      ON por_snapshot_leaves (user_id, snapshot_id DESC)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS por_reserve_observations (
        id BIGSERIAL PRIMARY KEY,
        asset_code VARCHAR(20) NOT NULL,
        chain_id VARCHAR(80) NOT NULL,
        wallet_address VARCHAR(160) NOT NULL,
        balance NUMERIC(38, 18) NOT NULL CHECK (balance >= 0),
        block_number VARCHAR(100),
        observed_at TIMESTAMPTZ NOT NULL,
        source VARCHAR(80) NOT NULL,
        evidence_uri TEXT,
        verification_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
          CHECK (verification_status IN ('PENDING', 'CONFIRMED', 'FAILED', 'STALE')),
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_por_reserve_observations_asset_time
      ON por_reserve_observations (asset_code, observed_at DESC)
    `);

    await client.query('COMMIT');
    console.log('Persisted proof-of-reserves snapshot tables initialized');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Proof-of-reserves migration failed:', err);
    throw err;
  } finally {
    client.release();
  }
};
