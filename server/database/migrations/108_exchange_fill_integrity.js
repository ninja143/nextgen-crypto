import defaultPool from '../connections/database.js';

/**
 * Add database-level validation for durable spot fills. Repository locking
 * remains responsible for concurrency; this trigger independently rejects
 * inconsistent order ownership, pair/side mismatches, invalid limit prices,
 * and aggregate overfills.
 */
export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      CREATE OR REPLACE FUNCTION validate_exchange_fill_insert()
      RETURNS TRIGGER AS $$
      DECLARE
        maker_pair VARCHAR(30);
        taker_pair VARCHAR(30);
        maker_side VARCHAR(4);
        taker_side VARCHAR(4);
        maker_user INTEGER;
        taker_user INTEGER;
        maker_type VARCHAR(8);
        taker_type VARCHAR(8);
        maker_price NUMERIC(30, 8);
        taker_price NUMERIC(30, 8);
        maker_original NUMERIC(30, 8);
        taker_original NUMERIC(30, 8);
        maker_filled NUMERIC(30, 8);
        taker_filled NUMERIC(30, 8);
      BEGIN
        -- Serialize all fill inserts for this pair. The repository takes this same
        -- transaction-scoped lock before matching; the trigger also protects direct
        -- database writers from concurrent aggregate-overfill races.
        PERFORM pg_advisory_xact_lock(hashtextextended('spot-book:' || NEW.pair, 0));

        SELECT pair, side, user_id, order_type, price, original_quantity
        INTO maker_pair, maker_side, maker_user, maker_type, maker_price, maker_original
        FROM exchange_orders WHERE id = NEW.maker_order_id FOR SHARE;

        SELECT pair, side, user_id, order_type, price, original_quantity
        INTO taker_pair, taker_side, taker_user, taker_type, taker_price, taker_original
        FROM exchange_orders WHERE id = NEW.taker_order_id FOR SHARE;

        IF maker_pair IS NULL OR taker_pair IS NULL THEN
          RAISE EXCEPTION 'exchange fill references a missing order';
        END IF;
        IF NEW.pair <> maker_pair OR NEW.pair <> taker_pair THEN
          RAISE EXCEPTION 'exchange fill pair must match both orders';
        END IF;
        IF NEW.maker_user_id <> maker_user OR NEW.taker_user_id <> taker_user THEN
          RAISE EXCEPTION 'exchange fill users must match their orders';
        END IF;
        IF maker_side = taker_side THEN
          RAISE EXCEPTION 'exchange fill orders must have opposite sides';
        END IF;

        IF maker_type = 'LIMIT' AND (
          (maker_side = 'BUY' AND NEW.price > maker_price) OR
          (maker_side = 'SELL' AND NEW.price < maker_price)
        ) THEN
          RAISE EXCEPTION 'exchange fill price violates maker limit';
        END IF;
        IF taker_type = 'LIMIT' AND (
          (taker_side = 'BUY' AND NEW.price > taker_price) OR
          (taker_side = 'SELL' AND NEW.price < taker_price)
        ) THEN
          RAISE EXCEPTION 'exchange fill price violates taker limit';
        END IF;

        SELECT COALESCE(SUM(quantity), 0) INTO maker_filled
        FROM exchange_fills
        WHERE maker_order_id = NEW.maker_order_id OR taker_order_id = NEW.maker_order_id;
        SELECT COALESCE(SUM(quantity), 0) INTO taker_filled
        FROM exchange_fills
        WHERE maker_order_id = NEW.taker_order_id OR taker_order_id = NEW.taker_order_id;

        IF maker_filled + NEW.quantity > maker_original OR
           taker_filled + NEW.quantity > taker_original THEN
          RAISE EXCEPTION 'exchange fill would overfill an order';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await client.query('DROP TRIGGER IF EXISTS trg_validate_exchange_fill_insert ON exchange_fills');
    await client.query(`
      CREATE TRIGGER trg_validate_exchange_fill_insert
      BEFORE INSERT ON exchange_fills
      FOR EACH ROW EXECUTE FUNCTION validate_exchange_fill_insert()
    `);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};
