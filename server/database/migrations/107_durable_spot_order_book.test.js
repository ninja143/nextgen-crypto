import test from 'node:test';
import assert from 'node:assert/strict';
import { up } from './107_durable_spot_order_book.js';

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
    release() {
      released = true;
    }
  };
  return {
    statements,
    get released() { return released; },
    async connect() { return client; }
  };
};

test('creates durable order book schema in one transaction', async () => {
  const pool = createPool();
  await up(pool);

  assert.equal(pool.statements[0], 'BEGIN');
  assert.equal(pool.statements.at(-1), 'COMMIT');
  assert.equal(pool.released, true);
  assert.ok(pool.statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS exchange_order_books')));
  assert.ok(pool.statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS exchange_orders')));
  assert.ok(pool.statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS exchange_fills')));
  assert.ok(pool.statements.some((sql) => sql.includes('UNIQUE (user_id, client_order_id)')));
  assert.ok(pool.statements.some((sql) => sql.includes('CHECK (maker_order_id <> taker_order_id)')));
  assert.ok(pool.statements.some((sql) => sql.includes('CHECK (maker_user_id <> taker_user_id)')));
});

test('rolls back and releases the client when schema creation fails', async () => {
  const pool = createPool({ failOn: 'CREATE TABLE IF NOT EXISTS exchange_fills' });

  await assert.rejects(() => up(pool), /simulated migration failure/);

  assert.equal(pool.statements.at(-1), 'ROLLBACK');
  assert.equal(pool.released, true);
});
