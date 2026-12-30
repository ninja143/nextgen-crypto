import defaultPool from '../connections/database.js';

/**
 * Align transaction states with the reviewed deposit/withdrawal workflows and
 * add optional per-user idempotency metadata for request creation.
 */
export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();

  try {
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE transactions
      ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128),
      ADD COLUMN IF NOT EXISTS request_hash CHAR(64)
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
      CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_user_type_idempotency
      ON transactions (user_id, type, idempotency_key)
      WHERE idempotency_key IS NOT NULL
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_transactions_pending_type_created
      ON transactions (type, created_at DESC)
      WHERE status = 'PENDING'
    `);

    await client.query('COMMIT');
    console.log('Transaction lifecycle constraints updated');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Transaction lifecycle migration failed:', err);
    throw err;
  } finally {
    client.release();
  }
};
