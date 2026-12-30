import defaultPool from '../connections/database.js';

/**
 * Additive ledger foundation.
 *
 * This migration deliberately does not backfill or move existing wallet balances.
 * Existing wallet flows must be migrated through separately reviewed, balanced
 * posting services before the ledger becomes the source of truth.
 */
export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();

  try {
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS ledger_accounts (
        id BIGSERIAL PRIMARY KEY,
        account_code VARCHAR(80) NOT NULL,
        asset_code VARCHAR(20) NOT NULL,
        account_type VARCHAR(30) NOT NULL
          CHECK (account_type IN ('USER_LIABILITY', 'PLATFORM_ASSET', 'FEE_REVENUE', 'CLEARING', 'SUSPENSE')),
        user_id INTEGER REFERENCES users(id) ON DELETE RESTRICT,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (account_code, asset_code),
        CHECK (
          (account_type = 'USER_LIABILITY' AND user_id IS NOT NULL)
          OR (account_type <> 'USER_LIABILITY' AND user_id IS NULL)
        )
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_ledger_accounts_user_asset
      ON ledger_accounts (user_id, asset_code)
      WHERE user_id IS NOT NULL
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS ledger_transactions (
        id BIGSERIAL PRIMARY KEY,
        transaction_ref VARCHAR(100) NOT NULL UNIQUE,
        transaction_type VARCHAR(40) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
          CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED', 'VOID')),
        idempotency_key VARCHAR(128),
        description TEXT,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        posted_at TIMESTAMPTZ,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CHECK ((status = 'POSTED' AND posted_at IS NOT NULL) OR status <> 'POSTED')
      )
    `);

    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_transactions_idempotency
      ON ledger_transactions (idempotency_key)
      WHERE idempotency_key IS NOT NULL
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS ledger_entries (
        id BIGSERIAL PRIMARY KEY,
        ledger_transaction_id BIGINT NOT NULL
          REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
        ledger_account_id BIGINT NOT NULL
          REFERENCES ledger_accounts(id) ON DELETE RESTRICT,
        entry_side VARCHAR(6) NOT NULL CHECK (entry_side IN ('DEBIT', 'CREDIT')),
        amount NUMERIC(38, 18) NOT NULL CHECK (amount > 0),
        asset_code VARCHAR(20) NOT NULL,
        memo TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_ledger_entries_transaction
      ON ledger_entries (ledger_transaction_id, id)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_ledger_entries_account_asset
      ON ledger_entries (ledger_account_id, asset_code, created_at DESC)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS idempotency_keys (
        id BIGSERIAL PRIMARY KEY,
        scope VARCHAR(100) NOT NULL,
        idempotency_key VARCHAR(128) NOT NULL,
        request_hash CHAR(64) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'PROCESSING'
          CHECK (status IN ('PROCESSING', 'SUCCEEDED', 'FAILED')),
        response_status INTEGER,
        response_body JSONB,
        resource_type VARCHAR(60),
        resource_id VARCHAR(100),
        expires_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (scope, idempotency_key)
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expiry
      ON idempotency_keys (expires_at)
      WHERE expires_at IS NOT NULL
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS audit_events (
        id BIGSERIAL PRIMARY KEY,
        actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        actor_type VARCHAR(20) NOT NULL DEFAULT 'USER'
          CHECK (actor_type IN ('USER', 'SYSTEM', 'ADMIN', 'SERVICE')),
        event_type VARCHAR(100) NOT NULL,
        resource_type VARCHAR(60),
        resource_id VARCHAR(100),
        request_id VARCHAR(100),
        ip_address INET,
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_audit_events_resource
      ON audit_events (resource_type, resource_id, occurred_at DESC)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_audit_events_actor
      ON audit_events (actor_user_id, occurred_at DESC)
    `);

    // Ledger entries are append-only. Corrections must use compensating entries.
    await client.query(`
      CREATE OR REPLACE FUNCTION prevent_ledger_entry_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        RAISE EXCEPTION 'ledger entries are immutable; use a compensating entry';
      END;
      $$ LANGUAGE plpgsql
    `);

    await client.query(`
      DROP TRIGGER IF EXISTS trg_ledger_entries_immutable ON ledger_entries
    `);
    await client.query(`
      CREATE TRIGGER trg_ledger_entries_immutable
      BEFORE UPDATE OR DELETE ON ledger_entries
      FOR EACH ROW EXECUTE FUNCTION prevent_ledger_entry_mutation()
    `);

    await client.query(`
      CREATE OR REPLACE FUNCTION prevent_posted_ledger_transaction_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        IF OLD.status = 'POSTED' THEN
          RAISE EXCEPTION 'posted ledger transaction headers are immutable; use a compensating transaction';
        END IF;
        IF TG_OP = 'DELETE' THEN
          RETURN OLD;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await client.query(`
      DROP TRIGGER IF EXISTS trg_posted_ledger_transaction_immutable ON ledger_transactions
    `);
    await client.query(`
      CREATE TRIGGER trg_posted_ledger_transaction_immutable
      BEFORE UPDATE OR DELETE ON ledger_transactions
      FOR EACH ROW EXECUTE FUNCTION prevent_posted_ledger_transaction_mutation()
    `);

    await client.query(`
      CREATE OR REPLACE FUNCTION prevent_audit_event_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        RAISE EXCEPTION 'audit events are immutable';
      END;
      $$ LANGUAGE plpgsql
    `);
    await client.query(`
      DROP TRIGGER IF EXISTS trg_audit_events_immutable ON audit_events
    `);
    await client.query(`
      CREATE TRIGGER trg_audit_events_immutable
      BEFORE UPDATE OR DELETE ON audit_events
      FOR EACH ROW EXECUTE FUNCTION prevent_audit_event_mutation()
    `);

    await client.query(`
      CREATE OR REPLACE FUNCTION prevent_ledger_account_identity_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'ledger accounts cannot be deleted';
        END IF;
        IF NEW.account_code IS DISTINCT FROM OLD.account_code
          OR NEW.asset_code IS DISTINCT FROM OLD.asset_code
          OR NEW.account_type IS DISTINCT FROM OLD.account_type
          OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
          RAISE EXCEPTION 'ledger account identity is immutable';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await client.query(`
      DROP TRIGGER IF EXISTS trg_ledger_account_identity_immutable ON ledger_accounts
    `);
    await client.query(`
      CREATE TRIGGER trg_ledger_account_identity_immutable
      BEFORE UPDATE OR DELETE ON ledger_accounts
      FOR EACH ROW EXECUTE FUNCTION prevent_ledger_account_identity_mutation()
    `);

    // Validate account/asset ownership and prevent entries being added after posting.
    await client.query(`
      CREATE OR REPLACE FUNCTION validate_ledger_entry_insert()
      RETURNS TRIGGER AS $$
      DECLARE
        account_asset VARCHAR(20);
        transaction_status VARCHAR(20);
      BEGIN
        SELECT asset_code INTO account_asset
        FROM ledger_accounts
        WHERE id = NEW.ledger_account_id AND is_active = TRUE;

        IF account_asset IS NULL OR account_asset <> NEW.asset_code THEN
          RAISE EXCEPTION 'ledger entry account is missing, inactive or uses a different asset';
        END IF;

        SELECT status INTO transaction_status
        FROM ledger_transactions
        WHERE id = NEW.ledger_transaction_id
        FOR SHARE;

        IF transaction_status IS DISTINCT FROM 'DRAFT' THEN
          RAISE EXCEPTION 'ledger entries can only be added to draft transactions';
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);

    await client.query(`
      DROP TRIGGER IF EXISTS trg_validate_ledger_entry_insert ON ledger_entries
    `);
    await client.query(`
      CREATE TRIGGER trg_validate_ledger_entry_insert
      BEFORE INSERT ON ledger_entries
      FOR EACH ROW EXECUTE FUNCTION validate_ledger_entry_insert()
    `);

    // The database independently enforces balance when a transaction is posted.
    await client.query(`
      CREATE OR REPLACE FUNCTION assert_posted_ledger_transaction_balanced()
      RETURNS TRIGGER AS $$
      DECLARE
        entry_count BIGINT;
      BEGIN
        IF NEW.status = 'POSTED' THEN
          SELECT COUNT(*) INTO entry_count
          FROM ledger_entries
          WHERE ledger_transaction_id = NEW.id;

          IF entry_count < 2 THEN
            RAISE EXCEPTION 'a posted ledger transaction requires at least two entries';
          END IF;

          IF EXISTS (
            SELECT asset_code
            FROM ledger_entries
            WHERE ledger_transaction_id = NEW.id
            GROUP BY asset_code
            HAVING SUM(
              CASE WHEN entry_side = 'DEBIT' THEN amount ELSE -amount END
            ) <> 0
          ) THEN
            RAISE EXCEPTION 'posted ledger transaction is not balanced for every asset';
          END IF;
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);

    await client.query(`
      DROP TRIGGER IF EXISTS trg_assert_ledger_transaction_balanced ON ledger_transactions
    `);
    await client.query(`
      CREATE TRIGGER trg_assert_ledger_transaction_balanced
      AFTER INSERT OR UPDATE OF status ON ledger_transactions
      FOR EACH ROW EXECUTE FUNCTION assert_posted_ledger_transaction_balanced()
    `);

    await client.query('COMMIT');
    console.log('Ledger foundation tables initialized');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Ledger foundation migration failed:', err);
    throw err;
  } finally {
    client.release();
  }
};
