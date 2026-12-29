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
