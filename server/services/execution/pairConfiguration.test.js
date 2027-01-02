import test from 'node:test';
import assert from 'node:assert/strict';
import { getSpotPairConfiguration, PairConfigurationError } from './pairConfiguration.js';

const configuredRow = {
  base_currency: 'BTC',
  quote_currency: 'USDT',
  status: 'ACTIVE',
  base_precision: 8,
  quote_precision: 2,
  price_precision: 4,
  maker_fee_rate: '0.001000000000',
  taker_fee_rate: '0.002500000000'
};

const createClient = (rows) => ({
  calls: [],
  async query(sql, params) {
    this.calls.push({ sql, params });
    return { rows };
  }
});

test('resolves explicitly configured active pair precision and fee rates', async () => {
  const client = createClient([configuredRow]);
  const config = await getSpotPairConfiguration(client, 'btc/usdt');
  assert.deepEqual(config, {
    pair: 'BTC/USDT',
    baseCurrency: 'BTC',
    quoteCurrency: 'USDT',
    basePrecision: 8,
    quotePrecision: 2,
    pricePrecision: 4,
    makerFeeRate: '0.001000000000',
    takerFeeRate: '0.002500000000'
  });
  assert.deepEqual(client.calls[0].params, ['BTC', 'USDT']);
  assert.match(client.calls[0].sql, /FOR SHARE\s*$/);
});

test('fails closed when a listed pair has no reviewed precision or fee settings', async () => {
  await assert.rejects(
    () => getSpotPairConfiguration(createClient([{ ...configuredRow, maker_fee_rate: null }]), 'BTC/USDT'),
    (error) => error instanceof PairConfigurationError && error.code === 'PAIR_NOT_CONFIGURED'
  );
});

test('rejects inactive or unknown pairs', async () => {
  await assert.rejects(
    () => getSpotPairConfiguration(createClient([{ ...configuredRow, status: 'INACTIVE' }]), 'BTC/USDT'),
    (error) => error.code === 'PAIR_NOT_ACTIVE'
  );
  await assert.rejects(
    () => getSpotPairConfiguration(createClient([]), 'BTC/USDT'),
    (error) => error.code === 'PAIR_NOT_ACTIVE'
  );
});

test('rejects duplicate pair rows instead of selecting an arbitrary configuration', async () => {
  await assert.rejects(
    () => getSpotPairConfiguration(createClient([configuredRow, configuredRow]), 'BTC/USDT'),
    (error) => error.code === 'PAIR_CONFIGURATION_AMBIGUOUS'
  );
});

test('rejects malformed pairs before querying the database', async () => {
  const client = createClient([]);
  await assert.rejects(
    () => getSpotPairConfiguration(client, 'BTC-USDT'),
    (error) => error.code === 'PAIR_INVALID'
  );
  assert.equal(client.calls.length, 0);
});

test('rejects precision outside the matching engine fixed-point scale', async () => {
  await assert.rejects(
    () => getSpotPairConfiguration(createClient([{ ...configuredRow, base_precision: 9 }]), 'BTC/USDT'),
    PairConfigurationError
  );
});

test('rejects price precision outside the matching engine fixed-point scale', async () => {
  await assert.rejects(
    () => getSpotPairConfiguration(createClient([{ ...configuredRow, price_precision: 9 }]), 'BTC/USDT'),
    PairConfigurationError
  );
});

test('rejects invalid fee rates instead of coercing them', async () => {
  await assert.rejects(
    () => getSpotPairConfiguration(createClient([{ ...configuredRow, taker_fee_rate: '1.0' }]), 'BTC/USDT'),
    PairConfigurationError
  );
  await assert.rejects(
    () => getSpotPairConfiguration(createClient([{ ...configuredRow, maker_fee_rate: 'NaN' }]), 'BTC/USDT'),
    PairConfigurationError
  );
});
