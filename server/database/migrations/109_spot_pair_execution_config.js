import defaultPool from '../connections/database.js';

/**
 * Add explicit execution precision and fee configuration to listed spot pairs.
 * Existing rows remain unconfigured (NULL) and must fail closed until an
 * operator supplies reviewed values. No precision or fee defaults are inferred.
 */
export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      ALTER TABLE trading_pairs
        ADD COLUMN IF NOT EXISTS base_precision SMALLINT,
        ADD COLUMN IF NOT EXISTS quote_precision SMALLINT,
        ADD COLUMN IF NOT EXISTS price_precision SMALLINT,
        ADD COLUMN IF NOT EXISTS maker_fee_rate NUMERIC(18, 12),
        ADD COLUMN IF NOT EXISTS taker_fee_rate NUMERIC(18, 12)
    `);
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'trading_pairs_base_precision_range'
        ) THEN
          ALTER TABLE trading_pairs
            ADD CONSTRAINT trading_pairs_base_precision_range
            CHECK (base_precision IS NULL OR base_precision BETWEEN 0 AND 8);
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'trading_pairs_quote_precision_range'
        ) THEN
          ALTER TABLE trading_pairs
            ADD CONSTRAINT trading_pairs_quote_precision_range
            CHECK (quote_precision IS NULL OR quote_precision BETWEEN 0 AND 8);
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'trading_pairs_price_precision_range'
        ) THEN
          ALTER TABLE trading_pairs
            ADD CONSTRAINT trading_pairs_price_precision_range
            CHECK (price_precision IS NULL OR price_precision BETWEEN 0 AND 8);
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'trading_pairs_maker_fee_range'
        ) THEN
          ALTER TABLE trading_pairs
            ADD CONSTRAINT trading_pairs_maker_fee_range
            CHECK (maker_fee_rate IS NULL OR (maker_fee_rate >= 0 AND maker_fee_rate < 1));
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'trading_pairs_taker_fee_range'
        ) THEN
          ALTER TABLE trading_pairs
            ADD CONSTRAINT trading_pairs_taker_fee_range
            CHECK (taker_fee_rate IS NULL OR (taker_fee_rate >= 0 AND taker_fee_rate < 1));
        END IF;
      END $$;
    `);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};
