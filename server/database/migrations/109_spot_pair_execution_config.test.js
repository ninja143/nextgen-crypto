import test from 'node:test';
import assert from 'node:assert/strict';
import { up } from './109_spot_pair_execution_config.js';

const createPool = ({ failOn = null } = {}) => {
  const statements = [];
  let released = false;
  const client = {
    async query(sql) {
      const statement = String(sql).trim();
      statements.push(statement);
      if (failOn && statement.includes(failOn)) throw new Error('simulated migration failure');
      return { rows: [] };
    },
    release() { released = true; }
  };
  return {
    statements,
    get released() { return released; },
    async connect() { return client; }
  };
};

test('adds nullable explicit spot execution configuration transactionally', async () => {
  const pool = createPool();
  await up(pool);

  assert.equal(pool.statements[0], 'BEGIN');
  assert.equal(pool.statements.at(-1), 'COMMIT');
  assert.equal(pool.released, true);
  const alter = pool.statements.find((sql) => sql.includes('ALTER TABLE trading_pairs'));
  assert.ok(alter);
  assert.ok(alter.includes('base_precision SMALLINT'));
  assert.ok(alter.includes('quote_precision SMALLINT'));
  assert.ok(alter.includes('price_precision SMALLINT'));
  assert.ok(alter.includes('maker_fee_rate NUMERIC(18, 12)'));
  assert.ok(alter.includes('taker_fee_rate NUMERIC(18, 12)'));
  const constraints = pool.statements.find((sql) => sql.includes('DO $$'));
  assert.ok(constraints);
  assert.ok(constraints.includes('trading_pairs_base_precision_range'));
  assert.ok(constraints.includes('trading_pairs_quote_precision_range'));
  assert.ok(constraints.includes('trading_pairs_price_precision_range'));
  assert.ok(constraints.includes('trading_pairs_maker_fee_range'));
  assert.ok(constraints.includes('trading_pairs_taker_fee_range'));
});

test('rolls back and releases the client when execution configuration migration fails', async () => {
  const pool = createPool({ failOn: 'ALTER TABLE trading_pairs' });
  await assert.rejects(() => up(pool), /simulated migration failure/);
  assert.equal(pool.statements.at(-1), 'ROLLBACK');
  assert.equal(pool.released, true);
});
