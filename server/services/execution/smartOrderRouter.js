const REFERENCE_PRICES = Object.freeze({
  BTC: 97000,
  ETH: 3400,
  BNB: 600
});

export class RouterValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RouterValidationError';
    this.statusCode = 400;
  }
}

export class StaticMockVenueAdapter {
  constructor({
    name,
    bidOffsetBps = 0,
    askOffsetBps = 0,
    feeRate = 0.001,
    depthUsd = 1000000,
    maxOrderUsd = 500000,
    latencyMs = 40,
    settlementCostUsd = 0,
    settlementType = 'INSTANT',
    isHealthy = true
  }) {
    this.name = name;
    this.bidOffsetBps = bidOffsetBps;
    this.askOffsetBps = askOffsetBps;
    this.feeRate = feeRate;
    this.depthUsd = depthUsd;
    this.maxOrderUsd = maxOrderUsd;
    this.latencyMs = latencyMs;
    this.settlementCostUsd = settlementCostUsd;
    this.settlementType = settlementType;
    this.isHealthy = isHealthy;
    this.mode = 'MOCK';
  }

  async getQuote({ symbol, side, quantity, referencePrice }) {
    const reference = Number(referencePrice) || REFERENCE_PRICES[symbol];
    if (!reference) throw new RouterValidationError('Unsupported routing symbol');

    const bid = reference * (1 + this.bidOffsetBps / 10000);
    const ask = reference * (1 + this.askOffsetBps / 10000);
    const notional = reference * quantity;
    const impactBps = Math.min(100, (notional / Math.max(this.depthUsd, 1)) * 12);
    const price = side === 'BUY'
      ? ask * (1 + impactBps / 10000)
      : bid * (1 - impactBps / 10000);
    const grossValue = price * quantity;
    const fee = grossValue * this.feeRate;

    return {
      venue: this.name,
      mode: this.mode,
      symbol,
      side,
      bid,
      ask,
      price,
      quantity,
      notional,
      feeRate: this.feeRate,
      fee,
      depthUsd: this.depthUsd,
      maxOrderUsd: this.maxOrderUsd,
      impactBps,
      latencyMs: this.latencyMs,
      settlementCostUsd: this.settlementCostUsd,
      settlementType: this.settlementType,
      timestamp: Date.now(),
      source: 'DETERMINISTIC_MOCK'
    };
  }

  async healthCheck() {
    return {
      venue: this.name,
      mode: this.mode,
      healthy: this.isHealthy,
      checkedAt: Date.now()
    };
  }
}

export class DisabledSandboxVenueAdapter {
  constructor(name = 'Exchange Sandbox') {
    this.name = name;
    this.mode = 'SANDBOX';
    this.isHealthy = false;
  }

  async getQuote() {
    throw new Error('Sandbox adapter is disabled until a venue-specific implementation and credentials are configured');
  }

  async healthCheck() {
    return {
      venue: this.name,
      mode: this.mode,
      healthy: false,
      reason: 'NOT_CONFIGURED',
      checkedAt: Date.now()
    };
  }
}

export const createDefaultVenueAdapters = () => [
  new StaticMockVenueAdapter({
    name: 'Atlas Mock',
    bidOffsetBps: -1.5,
    askOffsetBps: 1.5,
    feeRate: 0.0008,
    depthUsd: 2500000,
    maxOrderUsd: 1000000,
    latencyMs: 35,
    settlementCostUsd: 0.15,
    settlementType: 'INSTANT'
  }),
  new StaticMockVenueAdapter({
    name: 'Nova Mock',
    bidOffsetBps: -0.5,
    askOffsetBps: 0.5,
    feeRate: 0.001,
    depthUsd: 1800000,
    maxOrderUsd: 750000,
    latencyMs: 55,
    settlementCostUsd: 0.05,
    settlementType: 'BATCHED'
  }),
  new DisabledSandboxVenueAdapter()
];

export class SmartOrderRouter {
  constructor({ adapters = createDefaultVenueAdapters(), maxQuoteAgeMs = 3000, referencePrices = REFERENCE_PRICES } = {}) {
    this.adapters = adapters;
    this.maxQuoteAgeMs = maxQuoteAgeMs;
    this.referencePrices = { ...referencePrices };
  }

  setReferencePrice(symbol, price) {
    const normalizedSymbol = String(symbol || '').trim().toUpperCase();
    const parsedPrice = Number(price);
    if (Object.prototype.hasOwnProperty.call(REFERENCE_PRICES, normalizedSymbol) && Number.isFinite(parsedPrice) && parsedPrice > 0) {
      this.referencePrices[normalizedSymbol] = parsedPrice;
    }
  }

  async getVenueHealth() {
    const results = await Promise.all(this.adapters.map((adapter) => adapter.healthCheck()));
    return results;
  }

  async preview({ symbol, side, quantity }) {
    const normalizedSymbol = String(symbol || '').trim().toUpperCase();
    const normalizedSide = String(side || '').trim().toUpperCase();
    const parsedQuantity = Number(quantity);

    if (!Object.prototype.hasOwnProperty.call(REFERENCE_PRICES, normalizedSymbol)) {
      throw new RouterValidationError('Supported symbols are BTC, ETH and BNB');
    }
    if (!['BUY', 'SELL'].includes(normalizedSide)) {
      throw new RouterValidationError('Side must be BUY or SELL');
    }
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0 || parsedQuantity > 1000000) {
      throw new RouterValidationError('Quantity must be positive and no greater than 1,000,000');
    }

    const referencePrice = this.referencePrices[normalizedSymbol];
    const requestedNotional = referencePrice * parsedQuantity;
    const quoteResults = await Promise.all(this.adapters.map(async (adapter) => {
      try {
        const quote = await adapter.getQuote({
          symbol: normalizedSymbol,
          side: normalizedSide,
          quantity: parsedQuantity,
          referencePrice
        });
        const quoteAgeMs = Math.max(0, Date.now() - quote.timestamp);
        const eligible = adapter.isHealthy
          && quoteAgeMs <= this.maxQuoteAgeMs
          && requestedNotional <= quote.depthUsd
          && requestedNotional <= quote.maxOrderUsd;

        return {
          ...quote,
          quoteAgeMs,
          eligible,
          exclusionReason: !adapter.isHealthy
            ? 'VENUE_UNHEALTHY'
            : quoteAgeMs > this.maxQuoteAgeMs
              ? 'STALE_QUOTE'
              : requestedNotional > quote.depthUsd
                ? 'INSUFFICIENT_DEPTH'
                : requestedNotional > quote.maxOrderUsd
                  ? 'ORDER_EXCEEDS_VENUE_LIMIT'
                  : null
        };
      } catch (error) {
        return {
          venue: adapter.name,
          mode: adapter.mode,
          eligible: false,
          exclusionReason: 'QUOTE_UNAVAILABLE',
          error: error.message
        };
      }
    }));

    const eligibleQuotes = quoteResults.filter((quote) => quote.eligible);
    if (eligibleQuotes.length === 0) {
      throw new Error('No healthy venue has a fresh quote and sufficient capacity for this order');
    }

    const withEconomics = eligibleQuotes.map((quote) => {
      const gross = quote.price * parsedQuantity;
      const totalCost = normalizedSide === 'BUY' ? gross + quote.fee + quote.settlementCostUsd : null;
      const netProceeds = normalizedSide === 'SELL' ? gross - quote.fee - quote.settlementCostUsd : null;
      return { ...quote, gross, totalCost, netProceeds };
    });

    withEconomics.sort((a, b) => {
      const difference = normalizedSide === 'BUY'
        ? a.totalCost - b.totalCost
        : b.netProceeds - a.netProceeds;
      return difference || a.venue.localeCompare(b.venue);
    });

    const best = withEconomics[0];
    const bestValue = normalizedSide === 'BUY' ? best.totalCost : best.netProceeds;
    const rankedQuotes = withEconomics.map((quote, index) => {
      const value = normalizedSide === 'BUY' ? quote.totalCost : quote.netProceeds;
      const score = normalizedSide === 'BUY'
        ? (bestValue / value) * 100
        : (value / bestValue) * 100;
      return {
        ...quote,
        rank: index + 1,
        score: Number(score.toFixed(4)),
        selected: index === 0,
        reason: index === 0
          ? 'Best estimated all-in outcome among healthy, fresh and capacity-eligible venues'
          : 'Eligible venue with a less favourable estimated all-in outcome'
      };
    });

    return {
      symbol: normalizedSymbol,
      side: normalizedSide,
      quantity: parsedQuantity,
      referencePrice,
      requestedNotional,
      selectedVenue: best.venue,
      selectedQuote: rankedQuotes[0],
      alternatives: rankedQuotes.slice(1),
      excludedVenues: quoteResults.filter((quote) => !quote.eligible),
      executionMode: 'PREVIEW_ONLY',
      liveExecutionEnabled: false,
      generatedAt: new Date().toISOString(),
      quoteMaxAgeMs: this.maxQuoteAgeMs,
      methodology: normalizedSide === 'BUY'
        ? 'Lowest estimated purchase cost including venue fee, settlement cost and deterministic impact'
        : 'Highest estimated sale proceeds after venue fee, settlement cost and deterministic impact'
    };
  }
}
