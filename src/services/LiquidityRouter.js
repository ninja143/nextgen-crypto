// Advanced Institutional Liquidity Router
// Smart order routing across centralized & decentralized exchanges
// Supports optimal fee discovery, slippage calculation, and batch execution
class LiquidityRouter {
  constructor() {
    this.providers = new Map(); // Exchange name -> provider config
    this.priceCache = new Map(); // Symbol -> price data with timestamps
    this.slippageCache = new Map(); // Symbol -> slippage curves
    this.fees = new Map(); // Symbol -> tier-based fee structures
    this.riskMetrics = new Map(); // Symbol -> institutional risk scores
  }

  // Register a liquidity provider (exchange)
  registerProvider(name, config) {
    this.providers.set(name, {
      ...config,
      id: name.toLowerCase(),
      lastHealthCheck: Date.now(),
      isActive: true
    });
  }

  // Get optimal route for a given order
  async findOptimalRoute(symbol, side, quantity) {
    const startTime = Date.now();
    const priceInfo = await this.getCurrentPrice(symbol);
    const quantityUsd = quantity * priceInfo.midPrice;

    // Collect quotes from all active providers
    const quotes = await Promise.all(
      Array.from(this.providers.values())
        .filter((p) => p.isActive)
        .map(async (provider) => {
          try {
            const quote = await this.getQuote(provider, symbol, side, quantity, priceInfo.midPrice);
            return { ...quote, provider: provider.name };
          } catch (err) {
            console.warn(`Provider ${provider.name} quote failed:`, err.message);
            return null;
          }
        })
    );

    const validQuotes = quotes.filter((q) => q !== null);
    if (validQuotes.length === 0) {
      throw new Error(`No liquidity available for ${symbol}`);
    }

    // Score routes based on institutional criteria
    const scoredRoutes = validQuotes.map((quote) => {
      const score = LiquidityRouter.scoreRoute(quote, quantityUsd);
      return { ...quote, score };
    });

    // Select best route
    scoredRoutes.sort((a, b) => b.score - a.score);
    const bestRoute = scoredRoutes[0];

    // Calculate execution details
    const execution = LiquidityRouter.calculateExecution(bestRoute, quantity);

    return {
      symbol,
      side,
      quantity,
      originalQuantity: quantity,
      route: bestRoute,
      execution,
      metadata: {
        analysisTimeMs: Date.now() - startTime,
        providerCount: validQuotes.length,
        bestRouteScore: bestRoute.score,
        slippageBps: bestRoute.slippage * 100,
        feeCostUsd: bestRoute.feeCost
      }
    };
  }

  // Get quote from a specific provider
  async getQuote(provider, symbol, side, quantity, referencePrice) {
    // Simulate API call to exchange
    const baseFee = LiquidityRouter.calculateBaseFee(provider, quantity, referencePrice);
    const impact = this.calculateMarketImpact(symbol, quantity);
    const slippage = LiquidityRouter.calculateSlippage(impact);

    const effectivePrice = side === 'BUY' ? referencePrice * (1 + slippage) : referencePrice * (1 - slippage);

    const filledQuantity = quantity * (1 - impact);
    const feeCost =
      baseFee +
      filledQuantity *
        effectivePrice *
        LiquidityRouter.getTieredFeeRate(provider, filledQuantity * effectivePrice);

    return {
      provider: provider.name,
      price: effectivePrice,
      quantity: filledQuantity,
      feeCost,
      slippage,
      impact,
      liquidityDepth: provider.liquidityDepth,
      maxOrderSize: provider.maxOrderSize,
      feeTier: LiquidityRouter.getFeeTier(provider, filledQuantity * effectivePrice),
      makerRebate: provider.makerRebate || 0
    };
  }

  // Score a route based on institutional criteria
  static scoreRoute(route, quantityUsd) {
    let score = 0;

    // Fee optimization (40% weight)
    const feeScore = Math.max(0, 1 - route.feeCost / (quantityUsd * 0.003)); // Compare to 0.3% standard
    score += feeScore * 0.4;

    // Liquidity reliability (25% weight)
    const liquidityScore = route.liquidityDepth ? Math.min(1, route.liquidityDepth / quantityUsd) : 0;
    score += liquidityScore * 0.25;

    // Speed of execution (20% weight)
    const speedScore = route.speedScore || 0.8;
    score += speedScore * 0.2;

    // Risk management (15% weight)
    const riskScore = 1 - (route.riskScore || 0);
    score += riskScore * 0.15;

    return score;
  }

  // Calculate actual execution details
  static calculateExecution(route, originalQuantity) {
    // Simulate execution with slippage
    const slippageMultiplier = 1 + route.slippage * 1.2; // 20% buffer for execution risk
    const executedQuantity = originalQuantity * (1 - route.impact) * slippageMultiplier;

    // Calculate fee breakdown
    const feeBreakdown = {
      baseFee: route.feeCost * 0.7,
      volumeFee: route.feeCost * 0.3,
      makerRebate: route.makerRebate || 0,
      netFee: route.feeCost - (route.makerRebate || 0)
    };

    return {
      executedQuantity,
      averagePrice: route.price,
      totalCost: executedQuantity * route.price + feeBreakdown.netFee,
      slippage: route.slippage * 100, // in bps
      feeBreakdown,
      executionTimeMs: 100 + Math.random() * 400, // simulated
      exchange: route.provider,
      orderId: `INST_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
    };
  }

  // Get current market price with caching
  async getCurrentPrice(symbol) {
    const cached = this.priceCache.get(symbol);
    if (cached && Date.now() - cached.timestamp < 1000) {
      return cached;
    }

    // Simulate price aggregation from multiple sources
    const basePrice = 97250;
    const bidPrice = basePrice + (Math.random() - 0.5) * 100;
    const askPrice = bidPrice + 50 + Math.random() * 100;
    const midPrice = (bidPrice + askPrice) / 2;

    const priceData = {
      bid: bidPrice,
      ask: askPrice,
      midPrice,
      timestamp: Date.now(),
      volume24h: 1000000 + Math.random() * 2000000,
      priceChange24h: (Math.random() - 0.5) * 2
    };

    this.priceCache.set(symbol, priceData);

    // Trigger real-time updates for WebSocket integration
    this.emitPriceUpdate(symbol, priceData);

    return priceData;
  }

  // Emit price updates for WebSocket streaming
  emitPriceUpdate(symbol, priceData) {
    // This method is designed to be overridden by WebSocket implementation
    // For backward compatibility, it's a no-op unless extended
    if (typeof this.onPriceUpdate === 'function') {
      this.onPriceUpdate(symbol, priceData);
    }
  }

  // Calculate market impact
  calculateMarketImpact(symbol, quantity) {
    const priceInfo = this.priceCache.get(symbol);
    if (!priceInfo) return 0.01; // default 1% impact

    const { volume24h } = priceInfo;
    const impact = Math.sqrt((quantity * priceInfo.midPrice) / volume24h) * 0.5;
    return Math.min(impact, 0.1); // cap at 10%
  }

  // Calculate slippage based on impact
  static calculateSlippage(impact) {
    const baseSlippage = impact * 2;
    const timeSlippage = Math.random() * 0.001; // random market movement
    return baseSlippage + timeSlippage;
  }

  // Calculate base fee for provider
  static calculateBaseFee(provider, quantity, price) {
    const volume = quantity * price;
    const feeRate = provider.baseFeeRate || 0.001; // default 0.1%
    return volume * feeRate;
  }

  // Get tiered fee rate based on volume
  static getTieredFeeRate(provider, volume) {
    const tiers = provider.feeTiers || [
      { volume: 0, rate: 0.003 }, // 0.3%
      { volume: 10000, rate: 0.002 }, // 0.2%
      { volume: 50000, rate: 0.0015 }, // 0.15%
      { volume: 100000, rate: 0.001 } // 0.1%
    ];

    const matchingTier = [...tiers].reverse().find((tier) => volume >= tier.volume);
    return (matchingTier || tiers[0]).rate;
  }

  // Get fee tier label
  static getFeeTier(provider, volume) {
    const rate = LiquidityRouter.getTieredFeeRate(provider, volume);
    if (rate >= 0.003) return 'Standard';
    if (rate >= 0.002) return 'Premium';
    if (rate >= 0.0015) return 'VIP';
    return 'Institutional';
  }

  // Health check for all providers
  async healthCheck() {
    const healthEntries = await Promise.all(
      Array.from(this.providers.entries()).map(async ([name, provider]) => {
        try {
          const start = Date.now();
          const quote = await this.getQuote(provider, 'BTC', 'BUY', 0.001, 50000);
          const uptime = Date.now() - provider.lastHealthCheck;
          provider.lastHealthCheck = Date.now();
          return [
            name,
            {
              status: 'healthy',
              latencyMs: Date.now() - start,
              lastQuote: quote,
              uptime
            }
          ];
        } catch (err) {
          provider.isActive = false;
          return [
            name,
            {
              status: 'unhealthy',
              error: err.message,
              lastHealthCheck: Date.now()
            }
          ];
        }
      })
    );
    return Object.fromEntries(healthEntries);
  }

  // Batch execute multiple orders (institutional feature)
  async batchExecute(orders) {
    const batchId = `BATCH_${Date.now()}`;
    const startTime = Date.now();

    // Group orders by symbol for optimal routing
    const bySymbol = {};
    orders.forEach((order) => {
      if (!bySymbol[order.symbol]) bySymbol[order.symbol] = [];
      bySymbol[order.symbol].push(order);
    });

    // Route symbol batches concurrently while preserving per-symbol order aggregation.
    const resultEntries = await Promise.all(
      Object.entries(bySymbol).map(async ([symbol, symbolOrders]) => {
        const totalQuantity = symbolOrders.reduce((sum, order) => sum + order.quantity, 0);
        const hasBuy = symbolOrders.some((order) => order.side === 'BUY');
        const hasSell = symbolOrders.some((order) => order.side === 'SELL');
        const avgSide = hasBuy && hasSell ? 'BUY' : symbolOrders[0].side;
        const route = await this.findOptimalRoute(symbol, avgSide, totalQuantity);
        return [
          symbol,
          {
            route,
            individualOrders: symbolOrders.map((order) => ({
              ...order,
              status: 'pending',
              executedQuantity: 0,
              averagePrice: route.execution.averagePrice,
              fee: order.quantity * route.execution.averagePrice * 0.0002
            }))
          }
        ];
      })
    );
    const results = Object.fromEntries(resultEntries);

    return {
      batchId,
      symbols: Object.keys(bySymbol),
      totalOrders: orders.length,
      results,
      metadata: {
        executionTimeMs: Date.now() - startTime,
        averageSlippage:
          Object.values(results).reduce((sum, r) => sum + r.route.execution.slippage, 0) / Object.keys(results).length,
        totalFee: Object.values(results).reduce((sum, r) => sum + r.route.execution.feeBreakdown.netFee, 0)
      }
    };
  }

  static getRiskRecommendation(var99, exposure) {
    if (var99 > exposure * 0.3) return 'RED';
    if (var99 > exposure * 0.2) return 'YELLOW';
    return 'GREEN';
  }

  // Institutional risk analysis
  async riskAnalysis(symbol, quantity, side, leverage = 1) {
    const priceInfo = await this.getCurrentPrice(symbol);
    const notional = quantity * priceInfo.midPrice;
    const exposure = notional * leverage;

    // Calculate VaR (Value at Risk)
    const var95 = exposure * 0.15; // 15% 95% VaR
    const var99 = exposure * 0.25; // 25% 99% VaR

    // Calculate liquidation risk based on margin requirements
    const maintenanceMargin = side === 'BUY' ? 0.05 : 0.06; // simplified
    const marginRequired = notional * maintenanceMargin * leverage;

    // Market risk based on volatility
    const volatility = 0.02 + Math.random() * 0.03; // 2-5%
    const marketRisk = exposure * volatility * Math.sqrt(252); // annualized

    return {
      symbol,
      quantity,
      side,
      leverage,
      notional,
      exposure,
      marginRequired,
      var95,
      var99,
      marketRisk,
      riskScore: (var99 / exposure) * 100, // percentage
      recommendation: LiquidityRouter.getRiskRecommendation(var99, exposure),
      lastUpdated: Date.now()
    };
  }
}

export default LiquidityRouter;
