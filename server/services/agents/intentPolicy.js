const SUPPORTED_AGENT_ASSETS = new Set(['BTC', 'ETH', 'BNB', 'SOL', 'USDT', 'USDC']);

const positiveNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

export class AgentPolicyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AgentPolicyError';
    this.statusCode = 400;
  }
}

export const parseAgentInstruction = (input = {}) => {
  if (input.instruction && typeof input.instruction === 'string') {
    const text = input.instruction.trim();
    const match = text.match(/\b(buy|sell)\s+([0-9]+(?:\.[0-9]+)?)\s+([A-Z]{2,10})(?:\/[A-Z]{2,10})?\s+(?:at|limit)\s+([0-9]+(?:\.[0-9]+)?)\s+(?:stop(?:-loss)?\s+at\s+([0-9]+(?:\.[0-9]+)?))?/i);
    if (!match) {
      throw new AgentPolicyError('Use a structured intent or a clear instruction such as: buy 0.01 BTC at 95000 stop-loss at 93000');
    }
    return {
      symbol: match[3].toUpperCase(),
      side: match[1].toUpperCase(),
      quantity: match[2],
      limitPrice: match[4],
      stopLossPrice: match[5] || null,
      source: 'RULE_BASED_PARSE'
    };
  }

  return {
    symbol: String(input.symbol || '').trim().toUpperCase(),
    side: String(input.side || '').trim().toUpperCase(),
    quantity: input.quantity,
    limitPrice: input.limitPrice,
    stopLossPrice: input.stopLossPrice,
    source: 'STRUCTURED_INTENT'
  };
};

export const evaluateAgentIntent = ({ input, policy, dailyUsage = { notional: 0, actions: 0 } }) => {
  const intent = parseAgentInstruction(input);
  const symbol = intent.symbol.replace(/\/(USDT|USDC)$/i, '');
  if (!SUPPORTED_AGENT_ASSETS.has(symbol)) throw new AgentPolicyError('Asset is not supported by the agent policy');
  if (!['BUY', 'SELL'].includes(intent.side)) throw new AgentPolicyError('Side must be BUY or SELL');

  const quantity = positiveNumber(intent.quantity);
  const limitPrice = positiveNumber(intent.limitPrice);
  const stopLossPrice = positiveNumber(intent.stopLossPrice);
  if (!quantity || !limitPrice || !stopLossPrice) {
    throw new AgentPolicyError('Quantity, limit price and stop-loss price must all be positive');
  }
  if (intent.side === 'BUY' && stopLossPrice >= limitPrice) {
    throw new AgentPolicyError('A BUY stop-loss must be below the limit price');
  }
  if (intent.side === 'SELL' && stopLossPrice <= limitPrice) {
    throw new AgentPolicyError('A SELL stop-loss must be above the limit price');
  }

  const allowedAssets = Array.isArray(policy.allowed_assets) ? policy.allowed_assets.map((asset) => String(asset).toUpperCase()) : [];
  if (!allowedAssets.includes(symbol)) throw new AgentPolicyError('Asset is not in this agent subaccount allowlist');

  const notional = quantity * limitPrice;
  const estimatedFee = notional * 0.001;
  const estimatedSlippage = notional * 0.002;
  const estimatedLoss = (Math.abs(limitPrice - stopLossPrice) * quantity) + estimatedFee + estimatedSlippage;
  const maxOrderNotional = Number(policy.max_order_notional);
  const dailyLimit = Number(policy.daily_notional_limit);
  const maxActions = Number(policy.max_actions_per_day);
  const maxLossBudget = Number(policy.max_loss_budget);

  if (!Number.isFinite(notional) || notional <= 0) throw new AgentPolicyError('Estimated notional is invalid');
  if (notional > maxOrderNotional) throw new AgentPolicyError('Intent exceeds the per-order notional limit');
  if (Number(dailyUsage.notional || 0) + notional > dailyLimit) throw new AgentPolicyError('Intent exceeds the daily notional limit');
  if (Number(dailyUsage.actions || 0) + 1 > maxActions) throw new AgentPolicyError('Intent exceeds the daily action limit');
  if (estimatedLoss > maxLossBudget) throw new AgentPolicyError('Estimated stop-loss amount exceeds the configured loss budget');

  return {
    intent: {
      symbol,
      side: intent.side,
      quantity,
      limitPrice,
      stopLossPrice,
      source: intent.source
    },
    preview: {
      estimatedNotional: Number(notional.toFixed(8)),
      estimatedFeeAt10Bps: Number(estimatedFee.toFixed(8)),
      estimatedSlippageAt20Bps: Number(estimatedSlippage.toFixed(8)),
      slippageAssumptionBps: 20,
      estimatedStopLossAmount: Number(estimatedLoss.toFixed(8)),
      maxOrderNotional,
      dailyNotionalRemaining: Number((dailyLimit - Number(dailyUsage.notional || 0) - notional).toFixed(8)),
      actionsRemaining: Math.max(0, maxActions - Number(dailyUsage.actions || 0) - 1),
      policyVersion: 1,
      requiresUserApproval: true,
      executionEnabled: false,
      note: 'This is a proposal only. No exchange order is created or submitted.'
    }
  };
};
