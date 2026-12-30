export class LiquidationScenarioError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LiquidationScenarioError';
    this.statusCode = 400;
  }
}

export const simulateLiquidation = ({
  symbol,
  side,
  entryPrice,
  quantity,
  leverage,
  maintenanceMarginRate = 0.005
}) => {
  const normalizedSymbol = String(symbol || '').trim().toUpperCase();
  const normalizedSide = String(side || '').trim().toUpperCase();
  const entry = Number(entryPrice);
  const size = Number(quantity);
  const lev = Number(leverage);
  const maintenanceRate = Number(maintenanceMarginRate);

  if (!/^[A-Z0-9._-]{2,20}$/.test(normalizedSymbol)) {
    throw new LiquidationScenarioError('A valid symbol is required');
  }
  if (!['LONG', 'SHORT'].includes(normalizedSide)) {
    throw new LiquidationScenarioError('Side must be LONG or SHORT');
  }
  if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(size) || size <= 0) {
    throw new LiquidationScenarioError('Entry price and quantity must be positive numbers');
  }
  if (!Number.isFinite(lev) || lev < 1 || lev > 100) {
    throw new LiquidationScenarioError('Leverage must be between 1x and 100x');
  }
  if (!Number.isFinite(maintenanceRate) || maintenanceRate <= 0 || maintenanceRate >= 1 / lev) {
    throw new LiquidationScenarioError('Maintenance margin rate must be positive and below the inverse leverage');
  }

  const notional = entry * size;
  const initialMargin = notional / lev;
  const maintenanceMargin = notional * maintenanceRate;
  const liquidationPrice = normalizedSide === 'LONG'
    ? entry * (1 - (1 / lev) + maintenanceRate)
    : entry * (1 + (1 / lev) - maintenanceRate);
  const priceDistance = Math.abs(entry - liquidationPrice);
  const distancePercent = (priceDistance / entry) * 100;
  const estimatedLossAtLiquidation = priceDistance * size;

  return {
    symbol: normalizedSymbol,
    side: normalizedSide,
    entryPrice: Number(entry.toFixed(8)),
    quantity: Number(size.toFixed(8)),
    leverage: lev,
    maintenanceMarginRate: maintenanceRate,
    notional: Number(notional.toFixed(8)),
    estimatedInitialMargin: Number(initialMargin.toFixed(8)),
    estimatedMaintenanceMargin: Number(maintenanceMargin.toFixed(8)),
    estimatedLiquidationPrice: Number(liquidationPrice.toFixed(8)),
    distanceToLiquidationPercent: Number(distancePercent.toFixed(4)),
    estimatedLossAtLiquidation: Number(estimatedLossAtLiquidation.toFixed(8)),
    valuation: 'SIMPLIFIED_SCENARIO',
    executionEnabled: false,
    limitations: [
      'This is an educational estimate, not an exchange liquidation price.',
      'Funding, fees, tiered maintenance brackets, cross-collateral offsets and mark-price methodology are not included.',
      'No order is submitted and no position or wallet balance is changed.'
    ]
  };
};
