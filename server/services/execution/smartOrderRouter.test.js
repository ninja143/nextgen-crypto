import test from 'node:test';
import assert from 'node:assert/strict';
import { SmartOrderRouter, StaticMockVenueAdapter } from './smartOrderRouter.js';

test('selects the lowest all-in cost venue for a buy', async () => {
  const router = new SmartOrderRouter({
    adapters: [
      new StaticMockVenueAdapter({ name: 'Venue B', askOffsetBps: 3, feeRate: 0.001 }),
      new StaticMockVenueAdapter({ name: 'Venue A', askOffsetBps: 1, feeRate: 0.0005 })
    ]
  });
  const result = await router.preview({ symbol: 'BTC', side: 'BUY', quantity: '0.1' });
  assert.equal(result.selectedVenue, 'Venue A');
  assert.equal(result.executionMode, 'PREVIEW_ONLY');
  assert.equal(result.liveExecutionEnabled, false);
});

test('selects the highest net proceeds venue for a sell', async () => {
  const router = new SmartOrderRouter({
    adapters: [
      new StaticMockVenueAdapter({ name: 'Venue A', bidOffsetBps: 1, feeRate: 0.001 }),
      new StaticMockVenueAdapter({ name: 'Venue B', bidOffsetBps: 3, feeRate: 0.0005 })
    ]
  });
  const result = await router.preview({ symbol: 'ETH', side: 'SELL', quantity: '2' });
  assert.equal(result.selectedVenue, 'Venue B');
});

test('excludes unhealthy venues and insufficient capacity', async () => {
  const router = new SmartOrderRouter({
    adapters: [
      new StaticMockVenueAdapter({ name: 'Unhealthy', isHealthy: false }),
      new StaticMockVenueAdapter({ name: 'Too Small', depthUsd: 10, maxOrderUsd: 10 })
    ]
  });
  await assert.rejects(
    () => router.preview({ symbol: 'BTC', side: 'BUY', quantity: '1' }),
    /No healthy venue/
  );
});

test('rejects invalid symbols, sides and quantities', async () => {
  const router = new SmartOrderRouter();
  await assert.rejects(() => router.preview({ symbol: 'DOGE', side: 'BUY', quantity: '1' }), /Supported symbols/);
  await assert.rejects(() => router.preview({ symbol: 'BTC', side: 'HOLD', quantity: '1' }), /Side must/);
  await assert.rejects(() => router.preview({ symbol: 'BTC', side: 'BUY', quantity: '0' }), /Quantity must/);
});

test('uses settlement cost when comparing otherwise similar sell venues', async () => {
  const router = new SmartOrderRouter({
    adapters: [
      new StaticMockVenueAdapter({ name: 'Higher Settlement', bidOffsetBps: 2, feeRate: 0.001, settlementCostUsd: 15 }),
      new StaticMockVenueAdapter({ name: 'Lower Settlement', bidOffsetBps: 2, feeRate: 0.001, settlementCostUsd: 1 })
    ]
  });
  const result = await router.preview({ symbol: 'BTC', side: 'SELL', quantity: '0.1' });
  assert.equal(result.selectedVenue, 'Lower Settlement');
});

test('excludes stale quotes from route selection', async () => {
  const staleAdapter = {
    name: 'Stale Venue',
    mode: 'MOCK',
    isHealthy: true,
    async healthCheck() {
      return { venue: this.name, mode: this.mode, healthy: true };
    },
    async getQuote() {
      return {
        venue: this.name,
        mode: this.mode,
        symbol: 'BTC',
        side: 'BUY',
        price: 97000,
        quantity: 0.1,
        fee: 1,
        depthUsd: 1000000,
        maxOrderUsd: 1000000,
        timestamp: Date.now() - 10000
      };
    }
  };
  const router = new SmartOrderRouter({ adapters: [staleAdapter], maxQuoteAgeMs: 100 });
  await assert.rejects(
    () => router.preview({ symbol: 'BTC', side: 'BUY', quantity: '0.1' }),
    /No healthy venue/
  );
});

test('uses the latest supplied market reference price', async () => {
  const router = new SmartOrderRouter();
  router.setReferencePrice('BTC', 101250);
  const result = await router.preview({ symbol: 'BTC', side: 'BUY', quantity: '0.1' });
  assert.equal(result.referencePrice, 101250);
});
