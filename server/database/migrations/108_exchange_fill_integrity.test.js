import test from 'node:test';
import assert from 'node:assert/strict';
import { up } from './108_exchange_fill_integrity.js';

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

test('installs database-level exchange fill integrity validation transactionally', async () => {
  const pool = createPool();
  await up(pool);
  assert.equal(pool.statements[0], 'BEGIN');
  assert.equal(pool.statements.at(-1), 'COMMIT');
  assert.equal(pool.released, true);
  const functionSql = pool.statements.find((sql) => sql.includes('CREATE OR REPLACE FUNCTION validate_exchange_fill_insert'));
  assert.ok(functionSql);
  assert.ok(functionSql.includes('exchange fill pair must match both orders'));
  assert.ok(functionSql.includes('exchange fill users must match their orders'));
  assert.ok(functionSql.includes('exchange fill orders must have opposite sides'));
  assert.ok(functionSql.includes('exchange fill price violates maker limit'));
  assert.ok(functionSql.includes('exchange fill price violates taker limit'));
  assert.ok(functionSql.includes('exchange fill would overfill an order'));
  assert.ok(functionSql.includes("pg_advisory_xact_lock(hashtextextended('spot-book:' || NEW.pair, 0))"));
  assert.ok(pool.statements.some((sql) => sql.includes('CREATE TRIGGER trg_validate_exchange_fill_insert')));
});

test('rolls back and releases the client if trigger installation fails', async () => {
  const pool = createPool({ failOn: 'CREATE TRIGGER trg_validate_exchange_fill_insert' });
  await assert.rejects(() => up(pool), /simulated migration failure/);
  assert.equal(pool.statements.at(-1), 'ROLLBACK');
  assert.equal(pool.released, true);
});
