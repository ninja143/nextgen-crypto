import defaultPool from '../connections/database.js';

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();

  try {
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE multi_sig_proposals
      ADD COLUMN IF NOT EXISTS payload_hash CHAR(64),
      ADD COLUMN IF NOT EXISTS payload_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS ready_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS execution_adapter VARCHAR(40),
      ADD COLUMN IF NOT EXISTS execution_tx_hash VARCHAR(128)
    `);

    await client.query(`
      ALTER TABLE multi_sig_proposals
      DROP CONSTRAINT IF EXISTS multi_sig_proposals_status_check
    `);

    await client.query(`
      ALTER TABLE multi_sig_proposals
      ADD CONSTRAINT multi_sig_proposals_status_check
      CHECK (status IN ('pending', 'ready', 'executed', 'rejected', 'canceled', 'expired'))
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_multi_sig_proposals_ready
      ON multi_sig_proposals (vault_id, ready_at DESC)
      WHERE status = 'ready'
    `);

    await client.query('COMMIT');
    console.log('Multisig approval and execution boundary initialized');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Multisig safety migration failed:', err);
    throw err;
  } finally {
    client.release();
  }
};
