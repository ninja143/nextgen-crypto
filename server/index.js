import dotenv from 'dotenv';
dotenv.config({ path: './config.env' });

import * as Sentry from '@sentry/node';
import express from 'express';
import http from 'http';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import { createSubscriptionPolicy, extractSocketToken, normalizeMarketPair } from './realtime/socketSecurity.js';
import LiquidityRouter from '../src/services/LiquidityRouter.js';
import jwt from 'jsonwebtoken';
import net from 'node:net';
import { authenticateApiKeyCredentials, createApiKeyAuth, hasApiPermission, requireApiKeyPermission } from './middleware/apiKeyAuth.js';
import { createKycProvider } from './services/compliance/kycProvider.js';
import { runInternalTransactionMonitoring } from './services/compliance/transactionMonitoring.js';
import bcrypt from 'bcryptjs';
import { evaluateAgentIntent } from './services/agents/intentPolicy.js';
import { buildAndPersistPorSnapshot, getLatestPorSnapshot, getUserPorProof, getPorHistoryForUser, getPorPublicArtifact } from './services/proofOfReserves/proofOfReservesService.js';
import { simulateLiquidation } from './services/transparency/liquidationSimulator.js';
import crypto from 'crypto';
import pool, { query } from './database/connections/database.js';
import { SmartOrderRouter } from './services/execution/smartOrderRouter.js';
import { recordSignerApproval } from './services/custody/multisigPolicy.js';
import { initializeDatabase } from './database/migrations/001_init.js';
import { up as initializeMultiSigCustody } from './database/migrations/002_multi_sig_custody.js';
import { up as initializeKycCompliance } from './database/migrations/003_kyc_compliance.js';
import { up as initializeDerivativesDesk } from './database/migrations/004_derivatives_desk.js';
import { up as initializeCopyTrading } from './database/migrations/005_copy_trading.js';
import { up as initializeReferralAffiliate } from './database/migrations/006_referral_affiliate.js';
import { up as initializeOtcDesk } from './database/migrations/007_otc_desk.js';
import { up as initializeDexAggregator } from './database/migrations/008_dex_aggregator.js';
import { up as initializeGamification } from './database/migrations/009_gamification.js';
import { up as initializeInsuranceFund } from './database/migrations/010_insurance_fund.js';
import { up as initializeInstitutional } from './database/migrations/011_institutional.js';
import { up as initializePhase4Compliance } from './database/migrations/106_compliance_and_api_keys.js';
import { up as initializeCustodyAgentGuardrails } from './database/migrations/105_custody_and_agent_guardrails.js';
import { up as initializeProofOfReserves } from './database/migrations/103_proof_of_reserves_snapshots.js';
import { up as initializeMarginHealthSnapshots } from './database/migrations/104_margin_health_snapshots.js';
import { up as initializeSmartOrderRouter } from './database/migrations/101_smart_order_router.js';
import { up as initializeMultisigExecutionBoundary } from './database/migrations/102_multisig_execution_boundary.js';
import { up as initializeAlgo } from './database/migrations/012_algo.js';
import { up as initializeMobile } from './database/migrations/013_mobile.js';
import { ensureLedgerAccount, ensureUserLedgerAccount, ensureInstitutionalSubAccountLedgerAccount, postLedgerTransactionInTransaction, postWalletBalanceDeltaInTransaction } from './services/ledger/ledgerService.js';
import { ledgerInternals } from './services/ledger/ledgerValidation.js';
import { up as initializeLedgerFoundation } from './database/migrations/014_ledger_foundation.js';
import { up as initializeTransactionLifecycle } from './database/migrations/015_transaction_lifecycle_hardening.js';
import { up as initializeDurableSpotOrderBook } from './database/migrations/107_durable_spot_order_book.js';
import { up as initializeExchangeFillIntegrity } from './database/migrations/108_exchange_fill_integrity.js';
import { up as initializeSpotPairExecutionConfig } from './database/migrations/109_spot_pair_execution_config.js';
import { assertLegacyOrderExecutionSupported } from './services/execution/legacyOrderExecutionGuard.js';
import Redis from 'ioredis';

// ── Sentry error tracking & telemetry ─────────────────────────────────
Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.NODE_ENV || 'development',
  tracesSampleRate: process.env.SENTRY_TRACES_SAMPLE_RATE
    ? Number(process.env.SENTRY_TRACES_SAMPLE_RATE)
    : 1.0,
  integrations: [
    Sentry.expressIntegration(),
    Sentry.httpServerIntegration(),
    Sentry.redisIntegration(),
  ],
});

// ── Redis ──────────────────────────────────────────────────────────
const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: Number(process.env.REDIS_PORT) || 6379,
  maxRetriesPerRequest: 3,
  lazyConnect: true,
});

let redisDown = false;
redis.on('connect', () => {
  if (redisDown) console.log('✅ Redis reconnected');
  redisDown = false;
});
redis.on('error', (err) => {
  if (redisDown) return; // already warned — skip the retry spam
  redisDown = true;
  console.warn('⚠️  Redis unavailable:', err.message || err.code || '(no message)', '— running without cache; ioredis will keep retrying');
});

// ── PostgreSQL init ────────────────────────────────────────────────
const apiKeyAuth = createApiKeyAuth(pool);
const kycProvider = createKycProvider();
let executionNamespace = null;
const app = express();

const isPositiveDecimalAmount = (value) => {
  try {
    return ledgerInternals.toAtomicUnits(String(value)) > 0n;
  } catch {
    return false;
  }
};

const isPositiveWalletAmount = (value) => {
  const raw = String(value ?? '').trim();
  return /^(0|[1-9]\d{0,19})(\.\d{1,8})?$/.test(raw) && isPositiveDecimalAmount(raw);
};



// CORS — allow the CRA dev origin (and any FRONTEND_URL) to call the API
app.use(
  cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:3000',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'x-bypass-2fa', 'x-2fa-verified'],
  })
);

app.use(express.json());

// ── Auth helpers ────────────────────────────────────────────────────
const signAccessToken = (user) =>
  jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: `${process.env.JWT_EXPIRES_IN || 48}h`,
  });

const toPublicUser = (row) => ({
  id: row.id,
  accountName: row.email,
  email: row.email,
  name: row.name,
  role: row.role,
  kycLevel: 0,
  userTier: 'basic',
  isTwofaEnabled: false,
  referralCode: row.referral_code || null,
  isActive: row.is_active,
  createdAt: row.created_at,
});

// POST /api/v1/users/login  ← matches frontend JWTContext.login
app.post('/api/v1/users/login', async (req, res) => {
  try {
    const { accountName, email, password } = req.body;
    const identifier = accountName || email;
    if (!identifier || !password) {
      return res.status(400).json({ status: 'error', message: { needLogin: 'Please provide account name and password' } });
    }

    const { rows } = await query('SELECT * FROM users WHERE lower(email) = lower($1)', [identifier]);
    if (rows.length === 0) {
      return res.status(404).json({ status: 'error', message: { accountName: 'No user found with this account name' } });
    }
    const row = rows[0];

    const ok = await bcrypt.compare(password, row.password);
    if (!ok) {
      return res.status(400).json({ status: 'error', message: { password: 'Incorrect password' } });
    }
    if (row.is_active === false) {
      return res.status(403).json({ status: 'error', message: { active: 'Your account has been blocked' } });
    }

    const user = toPublicUser(row);
    const token = signAccessToken(user);
    return res.status(200).json({ status: 'success', token, data: { user } });
  } catch (err) {
    console.error('login error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Internal server error' } });
  }
});

// GET /api/v1/users/logout  ← matches frontend JWTContext.logout
app.get('/api/v1/users/logout', (_req, res) => {
  res.status(200).json({ status: 'success' });
});

// Generate a unique referral code from a name
const generateReferralCode = (name) => {
  const base = (name || 'USER').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4);
  const rand = Math.random().toString(36).toUpperCase().slice(2, 6);
  return `${base}${rand}`;
};

// POST /api/v1/users/register — sign up with optional referrer code
app.post('/api/v1/users/register', async (req, res) => {
  try {
    const { name, email, password, referral_code: referrerCode } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ status: 'error', message: { error: 'Name, email and password are required' } });
    }
    if (password.length < 6) {
      return res.status(400).json({ status: 'error', message: { error: 'Password must be at least 6 characters' } });
    }

    const { rows: existing } = await query('SELECT id FROM users WHERE lower(email) = lower($1)', [email]);
    if (existing.length > 0) {
      return res.status(409).json({ status: 'error', message: { error: 'Email already registered' } });
    }

    let referralCode;
    let isUnique = false;
    while (!isUnique) {
      referralCode = generateReferralCode(name);
      const { rows: dupe } = await query('SELECT id FROM users WHERE referral_code = $1', [referralCode]);
      if (dupe.length === 0) isUnique = true;
    }

    const passwordHash = await bcrypt.hash(password, 10);

    let referredBy = null;
    let referrerCommission = { taker: 10, maker: 5 }; // default tier-1 commission %

    if (referrerCode) {
      const { rows: [referrer] } = await query('SELECT id FROM users WHERE referral_code = $1 AND is_active = TRUE', [referrerCode]);
      if (referrer) {
        referredBy = referrer.id;
      }
    }

    const { rows } = await query(
      `INSERT INTO users (name, email, password, referral_code, referred_by, referral_stats)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, name, email, referral_code, referred_by, created_at`,
      [name, email, passwordHash, referralCode, referredBy, JSON.stringify({ total_commission_earned: 0, commission_count: 0 })]
    );
    const user = rows[0];

    // Create referral link if referred
    if (referredBy) {
      await query(
        `INSERT INTO referrals (referrer_id, referee_id, referral_code, taker_commission_pct, maker_commission_pct, tier_levels)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [referredBy, user.id, referralCode, referrerCommission.taker, referrerCommission.maker, JSON.stringify([1])]
      );
    }

    const token = signAccessToken(toPublicUser({ ...user, referral_code: referralCode }));
    return res.status(201).json({ status: 'success', token, data: { user: toPublicUser({ ...user, referral_code: referralCode }) } });
  } catch (err) {
    console.error('register error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Internal server error' } });
  }
});

// ── Referral & affiliate commission engine (roadmap #8) ─────────────
// 3-tier chain commissions with volume-based tier promotion.
// Rates arrays are indexed by chain level [1, 2, 3]; index 0 = direct referrer.

const AFFILIATE_TIER_RATES = [
  { tier: 'BRONZE', minVolumeUsdt: 0, takerPct: [10, 2, 0], makerPct: [5, 1, 0] },
  { tier: 'SILVER', minVolumeUsdt: 100000, takerPct: [12, 3, 1], makerPct: [6, 1.5, 0.5] },
  { tier: 'GOLD', minVolumeUsdt: 1000000, takerPct: [15, 4, 2], makerPct: [7.5, 2, 1] },
  { tier: 'PLATINUM', minVolumeUsdt: 10000000, takerPct: [20, 5, 3], makerPct: [10, 2.5, 1.5] }
];
const AFFILIATE_PAYOUT_MIN_USDT = 10;

const affiliateTierForVolume = (volumeUsdt) => {
  let tier = AFFILIATE_TIER_RATES[0];
  for (const t of AFFILIATE_TIER_RATES) {
    if (Number(volumeUsdt) >= t.minVolumeUsdt) tier = t;
  }
  return tier;
};

const getAffiliateProfile = async (userId) => {
  const { rows: [prof] } = await query('SELECT * FROM referral_profiles WHERE user_id = $1', [userId]);
  return prof || {
    tier: 'BRONZE',
    total_referral_volume_usdt: 0,
    pending_earnings_usdt: 0,
    lifetime_earnings_usdt: 0,
    direct_referrals: 0
  };
};

async function upsertAffiliateProfile(userId, { volume, earnings, directReferral, tierName }) {
  const base = await getAffiliateProfile(userId);
  const newVolume = Number((Number(base.total_referral_volume_usdt || 0) + volume).toFixed(8));
  const newPending = Number((Number(base.pending_earnings_usdt || 0) + earnings).toFixed(8));
  const tier = tierName || affiliateTierForVolume(newVolume).tier;
  await query(
    `INSERT INTO referral_profiles (user_id, tier, total_referral_volume_usdt, pending_earnings_usdt, lifetime_earnings_usdt, direct_referrals, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       tier = EXCLUDED.tier,
       total_referral_volume_usdt = EXCLUDED.total_referral_volume_usdt,
       pending_earnings_usdt = EXCLUDED.pending_earnings_usdt,
       lifetime_earnings_usdt = EXCLUDED.lifetime_earnings_usdt,
       direct_referrals = EXCLUDED.direct_referrals,
       updated_at = NOW()`,
    [userId, tier, newVolume, newPending, Number(base.lifetime_earnings_usdt || 0), Number(base.direct_referrals || 0) + directReferral]
  );
}

// Credit affiliate commission across up to 3 tiers of the referral chain when a trade fills
async function creditReferralCommission(userId, pair, price, amount, isTaker) {
  try {
    const volume = Number((Number(price) * Number(amount)).toFixed(8));
    if (!(volume > 0)) return;

    const { rows: [trader] } = await query('SELECT referred_by FROM users WHERE id = $1', [userId]);
    if (!trader?.referred_by) return;

    const chain = [];
    let cur = trader.referred_by;
    for (let level = 1; level <= 3 && cur; level += 1) {
      chain.push({ level, referrerId: cur });
      const { rows: [u] } = await query('SELECT referred_by FROM users WHERE id = $1', [cur]);
      cur = u?.referred_by;
    }

    for (const { level, referrerId } of chain) {
      const profile = await getAffiliateProfile(referrerId);
      const tier = AFFILIATE_TIER_RATES.find((t) => t.tier === profile.tier) || AFFILIATE_TIER_RATES[0];
      const pct = (isTaker ? tier.takerPct : tier.makerPct)[level - 1];
      const commission = Number((volume * (pct / 100)).toFixed(8));

      await upsertAffiliateProfile(referrerId, { volume, earnings: commission, directReferral: level === 1 ? 1 : 0, tierName: tier.tier });

      if (commission > 0) {
        await query(
          `INSERT INTO affiliate_commissions (referrer_id, trader_id, tier_level, symbol, trade_volume_usdt, commission_pct, commission_usdt)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [referrerId, userId, level, pair, volume, pct, commission]
        );
      }
    }
  } catch (err) {
    console.error('credit referral commission error:', err.message);
  }
}

// Sweep pending affiliate earnings into the referrer's USDT wallet (payout pipeline)
async function processAffiliatePayouts(userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [profile] } = await client.query(
      'SELECT * FROM referral_profiles WHERE user_id = $1 FOR UPDATE',
      [userId]
    );
    const pending = Number(profile?.pending_earnings_usdt || 0);
    if (pending < AFFILIATE_PAYOUT_MIN_USDT) {
      await client.query('ROLLBACK');
      return { paidUsdt: 0, creditedToWallet: false, reason: `Below the ${AFFILIATE_PAYOUT_MIN_USDT} USDT minimum payout threshold` };
    }

    const { rows: [wallet] } = await client.query(
      'SELECT balances FROM wallets WHERE user_id = $1 FOR UPDATE',
      [userId]
    );
    if (!wallet) {
      await client.query('ROLLBACK');
      return { paidUsdt: 0, creditedToWallet: false, reason: 'Wallet not found; payout remains pending' };
    }

    const balances = typeof wallet.balances === 'object' ? wallet.balances : JSON.parse(wallet.balances || '{}');
    const currentUsdt = String(balances.USDT || '0');
    const userLedgerAccount = await ensureUserLedgerAccount(client, {
      userId,
      assetCode: 'USDT',
      openingBalance: currentUsdt
    });
    const clearingAccount = await ensureLedgerAccount(client, {
      accountCode: 'platform:affiliate-clearing',
      assetCode: 'USDT',
      accountType: 'CLEARING',
      metadata: { accountPurpose: 'affiliate-payout-clearing' }
    });
    const payoutRef = `affiliate-payout:${userId}:${crypto.randomUUID()}`;

    await client.query(
      `UPDATE wallets
       SET balances = jsonb_set(COALESCE(balances, '{}'::jsonb), '{USDT}',
         to_jsonb(COALESCE(NULLIF(balances->>'USDT', '')::numeric, 0) + $1::numeric), TRUE),
         updated_at = NOW()
       WHERE user_id = $2`,
      [String(pending), userId]
    );
    await postLedgerTransactionInTransaction(client, {
      transactionRef: payoutRef,
      transactionType: 'AFFILIATE_PAYOUT',
      scope: 'ledger:affiliate-payout',
      idempotencyKey: payoutRef,
      description: 'Affiliate commission wallet payout',
      metadata: { userId, amount: String(pending) },
      entries: [
        { accountId: clearingAccount.id, side: 'DEBIT', assetCode: 'USDT', amount: String(pending) },
        { accountId: userLedgerAccount.id, side: 'CREDIT', assetCode: 'USDT', amount: String(pending) }
      ]
    });

    await client.query(
      `UPDATE referral_profiles
       SET pending_earnings_usdt = pending_earnings_usdt - $1,
           lifetime_earnings_usdt = lifetime_earnings_usdt + $1, updated_at = NOW()
       WHERE user_id = $2`,
      [pending, userId]
    );
    await client.query(
      `UPDATE affiliate_commissions SET status = 'PAID'
       WHERE referrer_id = $1 AND status = 'PENDING'`,
      [userId]
    );
    await client.query(
      `INSERT INTO affiliate_payouts (user_id, amount_usdt, status, note)
       VALUES ($1, $2, 'COMPLETED', $3)`,
      [userId, pending, `Ledger transaction ${payoutRef}`]
    );
    await client.query('COMMIT');
    return { paidUsdt: pending, creditedToWallet: true, ledgerTransactionRef: payoutRef };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    throw err;
  } finally {
    client.release();
  }
}

// ── JWT auth middleware ────────────────────────────────────────────
const SUPPORTED_COINS = ['btc', 'eth', 'bnb', 'sol', 'usdt', 'usdc', 'busd', 'algo', 'ada', 'matic', 'shib', 'avax', 'near', 'trx', 'uni', 'cake'];

// ── Order book & supported pairs ────────────────────────────────────
const ORDER_BOOK = {};
const STOP_BOOK = {};   // pending stop/trailing orders keyed by pair → { buy: [], sell: [] }

const INITIAL_PAIRS = ['BTC/USDT', 'ETH/USDT', 'BNB/USDT'];
INITIAL_PAIRS.forEach(pair => {
  if (!ORDER_BOOK[pair]) {
    ORDER_BOOK[pair] = { bids: [], asks: [] };
  }
  if (!STOP_BOOK[pair]) {
    STOP_BOOK[pair] = { buy: [], sell: [] };
  }
});

const SUPPORTED_PAIRS = ['BTC/USDT', 'ETH/USDT', 'BNB/USDT'];

const VALID_TYPES = ['limit', 'market', 'stop_limit', 'stop_market', 'trailing_stop', 'iceberg'];
const VALID_TIF = ['GTC', 'IOC', 'FOK', 'DAY'];

function isValidPair(pair) {
  return SUPPORTED_PAIRS.includes(pair);
}

// ── Advanced-order helpers ────────────────────────────────────────

// Cancel an OCO partner order when one side fills
async function cancelOcoPartner(orderId) {
  const { rows: [order] } = await query(
    `SELECT oco_partner_order_id FROM orders WHERE id = $1`,
    [orderId]
  );
  if (!order || !order.oco_partner_order_id) return;
  await query(
    `UPDATE orders SET status = 'CANCELLED' WHERE id = $1 AND status = 'PENDING'`,
    [order.oco_partner_order_id]
  );
}

// Evaluate stop/trailing triggers against a current mark price for a pair
function evaluateStopTriggers(pair, markPrice) {
  const book = STOP_BOOK[pair];
  if (!book) return [];

  const triggered = [];
  for (const side of ['buy', 'sell']) {
    for (let i = book[side].length - 1; i >= 0; i--) {
      const o = book[side][i];
      let hit = false;
      if (side === 'buy') {
        // Buy stop triggers when price rises to trigger_price
        hit = markPrice >= o.trigger_price;
      } else {
        // Sell stop triggers when price falls to trigger_price
        hit = markPrice <= o.trigger_price;
      }
      if (hit) triggered.push(o);
    }
  }
  return triggered;
}

// ── Order creation (persisted to DB, with simple matching) ────────
async function createOrder(userId, { pair, side, type, price, amount, time_in_force = 'GTC', trigger_price, oco_partner_order_id, trailing_amount, display_quantity }) {
  if (!isValidPair(pair)) {
    throw new Error(`Unsupported pair: ${pair}`);
  }
  if (!['buy','sell'].includes(side)) {
    throw new Error('Invalid side');
  }
  if (!VALID_TYPES.includes(type)) {
    throw new Error('Invalid order type');
  }
  if (!VALID_TIF.includes(time_in_force)) {
    throw new Error('Invalid time_in_force');
  }
  assertLegacyOrderExecutionSupported(type);
  if (!amount || amount <= 0) {
    throw new Error('Amount required and must be > 0');
  }
  if (type === 'limit' && !price) {
    throw new Error('Price required for limit orders');
  }
  if ((type === 'stop_limit' || type === 'stop_market' || type === 'trailing_stop') && trigger_price == null) {
    throw new Error('trigger_price required for stop orders');
  }

  let filled = 0;
  let status = 'PENDING';
  let resolvedPrice = price;
  let resolvedTrigger = trigger_price ? Number(trigger_price) : null;

  // Market order: take liquidity — record as fully filled at price
  if (type === 'market' || type === 'stop_market') {
    filled = Number(amount);
    status = 'FILLED';
  }

  // Persist to DB
  const { rows } = await query(
    `INSERT INTO orders (user_id, pair, side, type, price, amount, filled, status, time_in_force, trigger_price, oco_partner_order_id, trailing_amount, display_quantity)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING id, user_id, pair, side, type, price, amount, filled, status, time_in_force, trigger_price, oco_partner_order_id, trailing_amount, display_quantity, created_at`,
    [userId, pair, side, type, price, amount, filled, status, time_in_force, resolvedTrigger, oco_partner_order_id || null, trailing_amount ? Number(trailing_amount) : null, display_quantity ? Number(display_quantity) : null]
  );
  const order = rows[0];

  // Iceberg: only display_quantity is visible; rest stays hidden
  const visibleQty = (type === 'iceberg' && display_quantity) ? Math.min(Number(display_quantity), Number(amount)) : Number(amount);

  // Resting limit / iceberg order → add to ORDER_BOOK and broadcast
  if ((type === 'limit' || type === 'iceberg') && status === 'PENDING') {
    const level = [Number(resolvedPrice), visibleQty];
    const book = ORDER_BOOK[pair];
    if (side === 'buy') {
      book.bids.push(level);
    } else {
      book.asks.push(level);
    }
    broadcastOrderBook(pair);
  }

  // Stop / trailing-stop orders rest in STOP_BOOK until triggered
  if ((type === 'stop_limit' || type === 'stop_market' || type === 'trailing_stop') && status === 'PENDING') {
    const entry = {
      id: order.id,
      userId,
      side,
      type,
      price: resolvedPrice,
      amount: Number(amount),
      trigger_price: resolvedTrigger,
      trailing_amount: trailing_amount ? Number(trailing_amount) : null,
      high_water_mark: side === 'buy' ? resolvedTrigger : null,
      low_water_mark: side === 'sell' ? resolvedTrigger : null,
      ocoPartnerId: oco_partner_order_id || null,
    };
    STOP_BOOK[pair][side].push(entry);
  }

  // If fully filled, create a trade record and cancel OCO partner
  if (status === 'FILLED' && filled > 0) {
    const tradePrice = price || (PRICE_FEED[pair] || 0);
    await query(
      `INSERT INTO trades (buy_order_id, sell_order_id, pair, price, amount)
       VALUES (
         CASE WHEN $3 = 'buy' THEN $1 ELSE NULL END,
         CASE WHEN $3 = 'sell' THEN $1 ELSE NULL END,
         $2,
         (CASE WHEN $5 IS NOT NULL THEN $5 ELSE (SELECT price FROM orders WHERE id = $1 END)),
         $6
       )`,
      [order.id, pair, side, tradePrice, amount]
    );
    await creditReferralCommission(userId, pair, tradePrice, amount, type === 'market' || type === 'stop_market');
    if (oco_partner_order_id) {
      await cancelOcoPartner(order.id);
    }
  }

  return order;
}

// ── Redis rate limiting ──────────────────────────────────────────────
// 60 requests per minute per IP (auth endpoints), 120 per minute otherwise
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_AUTH = 60;
const RATE_LIMIT_DEFAULT = 120;

const rateLimit = async (req, res, next) => {
  if (redisDown) return next(); // fail open when Redis is unavailable
  try {
    const key = `rl:${req.ip}:${req.route ? req.route.path : req.path}`;
    const limit = req.path.includes('/auth') || req.path.includes('/login') ? RATE_LIMIT_AUTH : RATE_LIMIT_DEFAULT;
    const current = await redis.incr(key);
    if (current === 1) {
      await redis.expire(key, Math.ceil(RATE_LIMIT_WINDOW_MS / 1000));
    }
    const remaining = Math.max(0, limit - current);
    res.set('RateLimit-Limit', String(limit));
    res.set('RateLimit-Remaining', String(remaining));
    res.set('RateLimit-Reset', String(Math.ceil(Date.now() / 1000) + RATE_LIMIT_WINDOW_MS / 1000));
    if (current > limit) {
      return res.status(429).json({ status: 'error', message: { error: 'Too many requests, please try again later' } });
    }
    next();
  } catch {
    next(); // fail open
  }
};

app.use(rateLimit);

const auth = (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ status: 'error', message: { error: 'Unauthorized' } });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ status: 'error', message: { error: 'Invalid or expired token' } });
  }
};

// Role gate: only users with role 'admin' may access admin routes
const isAdmin = (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ status: 'error', message: { error: 'Admin access required' } });
  }
  next();
};

// API Key authentication middleware
const apiAuth = async (req, res, next) => {
  try {
    const apiKey = req.headers['x-api-key'] || '';
    const apiSignature = req.headers['x-api-signature'] || '';
    const apiTimestamp = req.headers['x-api-timestamp'] || '';

    if (!apiKey || !apiSignature || !apiTimestamp) {
      return res.status(401).json({ status: 'error', message: { error: 'Missing API headers' } });
    }

    // Verify timestamp (within 5 minutes)
    const timestamp = parseInt(apiTimestamp);
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - timestamp) > 300) {
      return res.status(401).json({ status: 'error', message: { error: 'Invalid timestamp' } });
    }

    // Find API key
    const { rows: [apiKeyRow] } = await query(
      `SELECT * FROM api_keys WHERE key_id = $1 AND is_active = true`,
      [apiKey]
    );

    if (!apiKeyRow) {
      return res.status(401).json({ status: 'error', message: { error: 'Invalid API key' } });
    }

    // Update last_used
    await query(
      `UPDATE api_keys SET last_used = NOW() WHERE id = $1`,
      [apiKeyRow.id]
    );

    // Verify IP whitelist
    const clientIP = req.ip || req.connection.remoteAddress;
    if (apiKeyRow.ip_whitelist.length > 0 && !apiKeyRow.ip_whitelist.includes(clientIP)) {
      return res.status(401).json({ status: 'error', message: { error: 'IP not whitelisted' } });
    }

    // Generate expected signature
    const method = req.method;
    const path = req.path;
    const body = JSON.stringify(req.body || {});
    const message = `${method}\n${path}\n${apiTimestamp}\n${body}`;
    const expectedSignature = crypto
      .createHmac('sha256', apiKeyRow.secret_key)
      .update(message)
      .digest('hex');

    // Verify signature
    if (apiSignature !== expectedSignature) {
      return res.status(401).json({ status: 'error', message: { error: 'Invalid signature' } });
    }

    // Attach API key user to request
    req.user = { id: apiKeyRow.user_id };
    next();
  } catch (err) {
    console.error('API auth error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Authentication failed' } });
  }
};

// GET /api/v1/referrals — current user's referral stats & tree
app.get('/api/v1/referrals', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { rows: [user] } = await query('SELECT referral_code, referred_by, referral_stats FROM users WHERE id = $1', [userId]);
    if (!user) {
      return res.status(404).json({ status: 'error', message: { error: 'User not found' } });
    }

    const { rows: referees } = await query(
      `SELECT r.id, r.name, r.email, r.created_at, f.taker_commission_pct, f.maker_commission_pct
       FROM users r
       JOIN referrals f ON f.referee_id = r.id
       WHERE f.referrer_id = $1 AND f.status = 'ACTIVE'`,
      [userId]
    );

    const stats = typeof user.referral_stats === 'object' ? user.referral_stats : JSON.parse(user.referral_stats || '{}');

    return res.status(200).json({
      status: 'success',
      data: {
        referral_code: user.referral_code,
        referred_by: user.referred_by,
        total_commission_earned: stats.total_commission_earned || 0,
        commission_count: stats.commission_count || 0,
        referees,
      },
    });
  } catch (err) {
    console.error('referrals error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch referrals' } });
  }
});

// ── Referral & Affiliate Commission Engine (roadmap #8) ───────────────
// Multi-tier affiliate tracking, real-time commission ledger and automated payout pipeline.

const AFFILIATE_TIER_THRESHOLDS = AFFILIATE_TIER_RATES.map((t) => ({
  tier: t.tier,
  minVolumeUsdt: t.minVolumeUsdt,
  takerPct: t.takerPct,
  makerPct: t.makerPct
}));

// GET /api/v1/affiliate/dashboard — profile, tier table, ledger & payout history
app.get('/api/v1/affiliate/dashboard', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const profile = await getAffiliateProfile(userId);
    const currentVolume = Number(profile.total_referral_volume_usdt || 0);
    const tierIndex = AFFILIATE_TIER_RATES.findIndex((t) => t.tier === profile.tier);
    const nextTier = tierIndex >= 0 ? AFFILIATE_TIER_RATES[tierIndex + 1] : null;

    const { rows: commissions } = await query(
      `SELECT c.*, u.name AS trader_name, u.email AS trader_email
       FROM affiliate_commissions c
       JOIN users u ON u.id = c.trader_id
       WHERE c.referrer_id = $1
       ORDER BY c.created_at DESC LIMIT 100`,
      [userId]
    );

    const { rows: payouts } = await query(
      `SELECT id, amount_usdt, status, note, created_at FROM affiliate_payouts
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [userId]
    );

    const { rows: referees } = await query(
      `SELECT r.id, r.name, r.email, r.created_at FROM users r WHERE r.referred_by = $1 ORDER BY r.created_at DESC`,
      [userId]
    );

    res.status(200).json({
      status: 'success',
      data: {
        profile: {
          tier: profile.tier,
          total_referral_volume_usdt: currentVolume,
          pending_earnings_usdt: Number(profile.pending_earnings_usdt || 0),
          lifetime_earnings_usdt: Number(profile.lifetime_earnings_usdt || 0),
          direct_referrals: Number(profile.direct_referrals || 0),
          next_tier: nextTier ? {
            tier: nextTier.tier,
            minVolumeUsdt: nextTier.minVolumeUsdt,
            volumeToGoUsdt: Number(Math.max(0, nextTier.minVolumeUsdt - currentVolume).toFixed(2))
          } : null,
          tiers: AFFILIATE_TIER_THRESHOLDS
        },
        commissions,
        payouts,
        referees
      }
    });
  } catch (err) {
    console.error('affiliate dashboard error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to load affiliate dashboard' } });
  }
});

// POST /api/v1/affiliate/payouts — sweep pending earnings to the user's USDT wallet
app.post('/api/v1/affiliate/payouts', auth, async (req, res) => {
  try {
    const result = await processAffiliatePayouts(req.user.id);
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'AFFILIATE_PAYOUT', JSON.stringify(result), req.ip]
    );
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    console.error('affiliate payout error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Payout failed' } });
  }
});

// GET /api/v1/affiliate/payouts — payout history
app.get('/api/v1/affiliate/payouts', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, amount_usdt, status, note, created_at FROM affiliate_payouts
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [req.user.id]
    );
    res.status(200).json({ status: 'success', data: { payouts: rows } });
  } catch (err) {
    console.error('affiliate payout history error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch payouts' } });
  }
});

// ── OTC Trading Desk & Block Trades (#19) ──────────────────────────
// Zero-slippage over-the-counter settlement for large orders. Orders
// capture a reference mid price at creation; execution settles exactly
// at the limit price (or reference price) with no market slippage.
const OTC_SYMBOLS = ['BTC', 'ETH', 'BNB'];
const OTC_FEE_RATE = 0.001;

async function executeOtcOrder(order) {
  const execPrice = Number(order.limit_price ?? order.reference_price);
  const notionalUsdt = Number((Number(order.quantity) * execPrice).toFixed(2));
  const feeUsdt = Number((notionalUsdt * OTC_FEE_RATE).toFixed(2));
  const coin = String(order.symbol || '').toUpperCase();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const { rows: [lockedOrder] } = await client.query(
      'SELECT id, status FROM otc_orders WHERE id = $1 FOR UPDATE',
      [order.id]
    );
    if (!lockedOrder) throw new Error('OTC order not found');
    if (lockedOrder.status !== 'PENDING') {
      const { rows: [existing] } = await client.query(
        "SELECT * FROM otc_executions WHERE order_id = $1 AND status = 'COMPLETED' ORDER BY created_at DESC LIMIT 1",
        [order.id]
      );
      await client.query('ROLLBACK');
      if (existing) return existing;
      throw new Error(`OTC order cannot be settled from status ${lockedOrder.status}`);
    }

    const settlementRef = `otc-order:${order.id}`;
    if (order.side === 'BUY') {
      await postWalletBalanceDeltaInTransaction(client, {
        userId: order.user_id,
        assetCode: 'USDT',
        delta: `-${(notionalUsdt + feeUsdt).toFixed(8)}`,
        transactionRef: `${settlementRef}:USDT`,
        transactionType: 'OTC_SETTLEMENT',
        description: 'OTC buy quote-asset debit',
        metadata: { orderId: order.id, symbol: coin }
      });
      await postWalletBalanceDeltaInTransaction(client, {
        userId: order.user_id,
        assetCode: coin,
        delta: Number(order.quantity).toFixed(8),
        transactionRef: `${settlementRef}:${coin}`,
        transactionType: 'OTC_SETTLEMENT',
        description: 'OTC buy base-asset credit',
        metadata: { orderId: order.id, symbol: coin }
      });
    } else {
      const netProceeds = (notionalUsdt - feeUsdt).toFixed(8);
      if (Number(netProceeds) <= 0) throw new Error('OTC fee must be lower than execution notional');
      await postWalletBalanceDeltaInTransaction(client, {
        userId: order.user_id,
        assetCode: coin,
        delta: `-${Number(order.quantity).toFixed(8)}`,
        transactionRef: `${settlementRef}:${coin}`,
        transactionType: 'OTC_SETTLEMENT',
        description: 'OTC sell base-asset debit',
        metadata: { orderId: order.id, symbol: coin }
      });
      await postWalletBalanceDeltaInTransaction(client, {
        userId: order.user_id,
        assetCode: 'USDT',
        delta: netProceeds,
        transactionRef: `${settlementRef}:USDT`,
        transactionType: 'OTC_SETTLEMENT',
        description: 'OTC sell quote-asset credit',
        metadata: { orderId: order.id, symbol: coin }
      });
    }

    if (feeUsdt > 0) {
      const clearingAccount = await ensureLedgerAccount(client, {
        accountCode: 'platform:wallet-clearing',
        assetCode: 'USDT',
        accountType: 'CLEARING',
        metadata: { accountPurpose: 'wallet-balance-adjustment' }
      });
      const feeRevenueAccount = await ensureLedgerAccount(client, {
        accountCode: 'platform:otc-fee-revenue',
        assetCode: 'USDT',
        accountType: 'FEE_REVENUE',
        metadata: { accountPurpose: 'otc-fees' }
      });
      await postLedgerTransactionInTransaction(client, {
        transactionRef: `${settlementRef}:fee`,
        transactionType: 'OTC_SETTLEMENT_FEE',
        scope: `ledger:otc-fee:${order.user_id}`,
        idempotencyKey: `${settlementRef}:fee`,
        description: 'OTC settlement fee recognition',
        metadata: { orderId: order.id, feeUsdt: feeUsdt.toFixed(8) },
        entries: [
          { accountId: clearingAccount.id, side: 'DEBIT', assetCode: 'USDT', amount: feeUsdt.toFixed(8) },
          { accountId: feeRevenueAccount.id, side: 'CREDIT', assetCode: 'USDT', amount: feeUsdt.toFixed(8) }
        ]
      });
    }

    await client.query(
      "UPDATE otc_orders SET status = 'FILLED', updated_at = NOW() WHERE id = $1",
      [order.id]
    );
    const { rows: [execution] } = await client.query(
      `INSERT INTO otc_executions
       (order_id, user_id, symbol, side, quantity, execution_price, notional_usdt, fee_usdt, status, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'COMPLETED', 'Atomic ledger-backed OTC settlement')
       RETURNING *`,
      [order.id, order.user_id, coin, order.side, order.quantity, execPrice, notionalUsdt, feeUsdt]
    );
    await client.query('COMMIT');
    return execution;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    await query(
      `INSERT INTO otc_executions
       (order_id, user_id, symbol, side, quantity, execution_price, notional_usdt, fee_usdt, status, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'FAILED', $9)`,
      [order.id, order.user_id, coin, order.side, order.quantity, execPrice, notionalUsdt, feeUsdt, err.message]
    );
    throw err;
  } finally {
    client.release();
  }
}

// POST /api/v1/otc/orders — place a block-trade order (reference price captured live)
app.post('/api/v1/otc/orders', auth, async (req, res) => {
  try {
    const { side, symbol, quantity, limitPrice } = req.body || {};
    const sSide = String(side || '').toUpperCase();
    const sSymbol = String(symbol || '').toUpperCase();
    if (!OTC_SYMBOLS.includes(sSymbol)) {
      return res.status(400).json({ status: 'error', message: { error: `Unsupported OTC symbol. Supported: ${OTC_SYMBOLS.join(', ')}` } });
    }
    if (!['BUY', 'SELL'].includes(sSide)) {
      return res.status(400).json({ status: 'error', message: { error: "Side must be 'BUY' or 'SELL'" } });
    }
    const q = Number(quantity);
    if (!Number.isFinite(q) || q <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Quantity must be a positive number' } });
    }
    const limit = limitPrice === undefined || limitPrice === null ? null : Number(limitPrice);
    if (limit !== null && (!Number.isFinite(limit) || limit <= 0)) {
      return res.status(400).json({ status: 'error', message: { error: 'Limit price must be a positive number' } });
    }

    const ref = await liquidityRouter.getCurrentPrice(sSymbol);
    const notionalUsdt = Number((q * ref.midPrice).toFixed(2));
    const { rows: [order] } = await query(
      `INSERT INTO otc_orders (user_id, side, symbol, quantity, limit_price, reference_price, notional_usdt)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [req.user.id, sSide, sSymbol, q, limit, ref.midPrice, notionalUsdt]
    );
    res.status(201).json({ status: 'success', data: { order, referencePrice: ref.midPrice } });
  } catch (err) {
    console.error('otc order error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to place OTC order' } });
  }
});

// GET /api/v1/otc/orders — user's block-trade orders
app.get('/api/v1/otc/orders', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT * FROM otc_orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [req.user.id]
    );
    res.status(200).json({ status: 'success', data: { orders: rows } });
  } catch (err) {
    console.error('otc orders error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch OTC orders' } });
  }
});

// POST /api/v1/otc/orders/:id/cancel — cancel a pending block-trade order
app.post('/api/v1/otc/orders/:id/cancel', auth, async (req, res) => {
  try {
    const { rows: [order] } = await query(
      `UPDATE otc_orders SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1 AND user_id = $2 AND status = 'PENDING' RETURNING *`,
      [req.params.id, req.user.id]
    );
    if (!order) {
      return res.status(404).json({ status: 'error', message: { error: 'Pending OTC order not found' } });
    }
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'OTC_ORDER_CANCELLED', JSON.stringify({ orderId: order.id, symbol: order.symbol, quantity: String(order.quantity) }), req.ip]
    );
    res.status(200).json({ status: 'success', data: { order } });
  } catch (err) {
    console.error('otc cancel error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to cancel OTC order' } });
  }
});

// POST /api/v1/otc/orders/:id/execute — zero-slippage settlement of a pending order
app.post('/api/v1/otc/orders/:id/execute', auth, async (req, res) => {
  try {
    const { rows: [order] } = await query(
      `SELECT * FROM otc_orders WHERE id = $1 AND user_id = $2 AND status = 'PENDING' FOR UPDATE`,
      [req.params.id, req.user.id]
    );
    if (!order) {
      return res.status(404).json({ status: 'error', message: { error: 'Pending OTC order not found' } });
    }
    const execution = await executeOtcOrder(order);
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'OTC_EXECUTION', JSON.stringify({ orderId: order.id, executionId: execution.id, symbol: order.symbol, side: order.side, quantity: String(order.quantity), executionPrice: String(execution.execution_price), feeUsdt: String(execution.fee_usdt) }), req.ip]
    );
    res.status(200).json({ status: 'success', data: { execution } });
  } catch (err) {
    console.error('otc execute error:', err.message);
    if (err.message === 'Wallet not found' || err.message.startsWith('Insufficient')) {
      return res.status(400).json({ status: 'error', message: { error: err.message } });
    }
    res.status(500).json({ status: 'error', message: { error: 'OTC execution failed' } });
  }
});

// GET /api/v1/otc/executions — user's settlement history
app.get('/api/v1/otc/executions', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT * FROM otc_executions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [req.user.id]
    );
    res.status(200).json({ status: 'success', data: { executions: rows } });
  } catch (err) {
    console.error('otc executions error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch OTC executions' } });
  }
});

// GET /api/v1/wallets/getBalance  ← dashboard balance cards
app.get('/api/v1/wallets/getBalance', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    let { rows } = await query('SELECT * FROM wallets WHERE user_id = $1', [userId]);
    if (rows.length === 0) {
      rows = [{
        id: 0,
        user_id: userId,
        balances: Object.fromEntries(SUPPORTED_COINS.map((c) => [c, 0])),
        total_deposited: 0,
        total_withdrawn: 0,
      }];
    }
    res.status(200).json({ status: 'success', data: { balance: rows[0] } });
  } catch (err) {
    console.error('getBalance error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch balance' } });
  }
});

// ── Internal Friendly Transfers ────────────────────────────────────
// Atomic peer-to-peer wallet transfer with deterministic locking and retry safety.
app.post('/api/v1/wallets/transfer', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const senderId = Number(req.user.id);
    const { recipient, coin, amount } = req.body;
    const normalizedCoin = String(coin || '').trim().toUpperCase();
    const amountValue = String(amount ?? '').trim();
    const idempotencyKey = String(req.get('Idempotency-Key') || '').trim() || null;
    if (
      typeof recipient !== 'string'
      || !recipient.trim()
      || !/^[A-Z0-9]{2,10}$/.test(normalizedCoin)
      || !/^(0|[1-9]\d{0,19})(\.\d{1,8})?$/.test(amountValue)
      || !isPositiveDecimalAmount(amountValue)
    ) {
      return res.status(400).json({
        status: 'error',
        message: { error: 'A valid recipient, coin and positive amount with up to 8 decimal places are required' },
      });
    }
    if (idempotencyKey && idempotencyKey.length > 128) {
      return res.status(400).json({ status: 'error', message: { error: 'Idempotency-Key must be at most 128 characters' } });
    }

    const { rows: [recipientUser] } = await query(
      `SELECT id, name, email FROM users
       WHERE lower(email) = lower($1) OR lower(name) = lower($1)
       LIMIT 1`,
      [recipient.trim()]
    );
    if (!recipientUser) {
      return res.status(404).json({ status: 'error', message: { error: 'Recipient not found' } });
    }
    if (recipientUser.id === senderId) {
      return res.status(400).json({ status: 'error', message: { error: 'Cannot transfer to yourself' } });
    }

    const requestHash = crypto.createHash('sha256')
      .update(JSON.stringify({ recipientId: recipientUser.id, coin: normalizedCoin, amount: amountValue }))
      .digest('hex');

    await client.query('BEGIN');

    if (idempotencyKey) {
      await client.query(
        `INSERT INTO idempotency_keys (scope, idempotency_key, request_hash)
         VALUES ($1, $2, $3)
         ON CONFLICT (scope, idempotency_key) DO NOTHING`,
        [`wallet-transfer:${senderId}`, idempotencyKey, requestHash]
      );

      const { rows: [idempotency] } = await client.query(
        `SELECT request_hash, status, response_status, response_body
         FROM idempotency_keys
         WHERE scope = $1 AND idempotency_key = $2
         FOR UPDATE`,
        [`wallet-transfer:${senderId}`, idempotencyKey]
      );

      if (!idempotency) throw new Error('Unable to reserve transfer idempotency key');
      if (idempotency.request_hash !== requestHash) {
        await client.query('ROLLBACK');
        return res.status(409).json({ status: 'error', message: { error: 'Idempotency-Key was already used for a different transfer' } });
      }
      if (idempotency.status === 'SUCCEEDED') {
        await client.query('COMMIT');
        return res.status(idempotency.response_status || 200).json(idempotency.response_body);
      }
    }

    // Lock both wallets in ascending user-id order to avoid opposite-transfer deadlocks.
    const { rows: wallets } = await client.query(
      `SELECT user_id, COALESCE((balances->>$1)::numeric, 0)::text AS asset_balance FROM wallets
       WHERE user_id = ANY($2::int[])
       ORDER BY user_id
       FOR UPDATE`,
      [normalizedCoin, [senderId, recipientUser.id]]
    );
    const walletIds = new Set(wallets.map((wallet) => Number(wallet.user_id)));
    if (!walletIds.has(senderId)) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Sender wallet not found' } });
    }
    if (!walletIds.has(recipientUser.id)) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Recipient wallet not found' } });
    }

    const walletByUser = new Map(wallets.map((wallet) => [Number(wallet.user_id), wallet]));
    const getOpeningBalance = (wallet) => String(wallet.asset_balance ?? '0');
    const senderLedgerAccount = await ensureUserLedgerAccount(client, {
      userId: senderId,
      assetCode: normalizedCoin,
      openingBalance: getOpeningBalance(walletByUser.get(senderId)),
      createdBy: senderId
    });
    const recipientLedgerAccount = await ensureUserLedgerAccount(client, {
      userId: recipientUser.id,
      assetCode: normalizedCoin,
      openingBalance: getOpeningBalance(walletByUser.get(recipientUser.id)),
      createdBy: senderId
    });

    const { rows: debited } = await client.query(
      `UPDATE wallets
       SET balances = jsonb_set(
         COALESCE(balances, '{}'::jsonb),
         ARRAY[$1],
         to_jsonb(COALESCE(NULLIF(balances->>$1, '')::numeric, 0) - $2::numeric),
         TRUE
       ),
       updated_at = NOW()
       WHERE user_id = $3
         AND COALESCE(NULLIF(balances->>$1, '')::numeric, 0) >= $2::numeric
       RETURNING id`,
      [normalizedCoin, amountValue, senderId]
    );
    if (!debited.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: 'Insufficient available balance' } });
    }

    await client.query(
      `UPDATE wallets
       SET balances = jsonb_set(
         COALESCE(balances, '{}'::jsonb),
         ARRAY[$1],
         to_jsonb(COALESCE(NULLIF(balances->>$1, '')::numeric, 0) + $2::numeric),
         TRUE
       ),
       updated_at = NOW()
       WHERE user_id = $3`,
      [normalizedCoin, amountValue, recipientUser.id]
    );

    const transferRef = crypto.randomUUID();
    const now = new Date();
    const { rows: [senderTransaction] } = await client.query(
      `INSERT INTO transactions (user_id, type, coin, amount, status, metadata, created_at, updated_at)
       VALUES ($1, 'TRANSFER', $2, $3, 'COMPLETED', $4::jsonb, $5, $5)
       RETURNING id`,
      [senderId, normalizedCoin, amountValue, JSON.stringify({
        transfer_ref: transferRef,
        direction: 'sent',
        counterparty_id: recipientUser.id,
        counterparty: recipientUser.email
      }), now]
    );
    await client.query(
      `INSERT INTO transactions (user_id, type, coin, amount, status, metadata, created_at, updated_at)
       VALUES ($1, 'TRANSFER', $2, $3, 'COMPLETED', $4::jsonb, $5, $5)`,
      [recipientUser.id, normalizedCoin, amountValue, JSON.stringify({
        transfer_ref: transferRef,
        direction: 'received',
        counterparty_id: senderId,
        counterparty: req.user.email
      }), now]
    );

    await postLedgerTransactionInTransaction(client, {
      transactionRef: `transfer:${transferRef}`,
      transactionType: 'WALLET_TRANSFER',
      scope: `ledger:wallet-transfer:${senderId}`,
      idempotencyKey: `transfer:${idempotencyKey || transferRef}`,
      description: 'Internal wallet transfer',
      createdBy: senderId,
      metadata: {
        transferRef,
        senderId,
        recipientId: recipientUser.id,
        assetCode: normalizedCoin
      },
      entries: [
        { accountId: senderLedgerAccount.id, side: 'DEBIT', assetCode: normalizedCoin, amount: amountValue },
        { accountId: recipientLedgerAccount.id, side: 'CREDIT', assetCode: normalizedCoin, amount: amountValue }
      ]
    });

    const responseBody = {
      status: 'success',
      data: {
        id: senderTransaction.id,
        transfer_ref: transferRef,
        coin: normalizedCoin,
        amount: amountValue,
        status: 'COMPLETED',
        to: recipientUser.email,
        created_at: now.toISOString()
      }
    };

    if (idempotencyKey) {
      await client.query(
        `UPDATE idempotency_keys
         SET status = 'SUCCEEDED', response_status = 200, response_body = $3::jsonb,
             resource_type = 'WALLET_TRANSFER', resource_id = $4, updated_at = NOW()
         WHERE scope = $1 AND idempotency_key = $2`,
        [`wallet-transfer:${senderId}`, idempotencyKey, JSON.stringify(responseBody), transferRef]
      );
    }

    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, created_at)
       VALUES ($1, 'WALLET_TRANSFER_COMPLETED', $2, NOW())`,
      [senderId, JSON.stringify({ transfer_ref: transferRef, recipient_id: recipientUser.id, coin: normalizedCoin, amount: amountValue })]
    );

    await client.query('COMMIT');
    return res.status(200).json(responseBody);
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore rollback errors */ }
    console.error('transfer error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to process transfer' } });
  } finally {
    client.release();
  }
});

// ── Progressive custody profile and policy ────────────────────────
const ensureCustodyProfile = async (userId) => {
  const { rows: [profile] } = await query(
    `INSERT INTO custody_profiles (user_id)
     VALUES ($1)
     ON CONFLICT (user_id) DO UPDATE SET updated_at = custody_profiles.updated_at
     RETURNING *`,
    [userId]
  );
  return profile;
};

app.get('/api/v1/custody/profile', auth, async (req, res) => {
  try {
    const profile = await ensureCustodyProfile(req.user.id);
    return res.status(200).json({
      status: 'success',
      data: {
        ...profile,
        passkey_integration: 'NOT_CONFIGURED',
        hardware_signer_integration: 'NOT_CONFIGURED',
        stage_advance_available: false,
        note: 'Passkey attestation and hardware signer verification are not configured; the backend will not accept client-supplied verification flags.'
      }
    });
  } catch (err) {
    console.error('custody profile fetch error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch custody profile' } });
  }
});

app.patch('/api/v1/custody/profile', auth, async (req, res) => {
  try {
    const current = await ensureCustodyProfile(req.user.id);
    const body = req.body || {};
    const allowlist = body.withdrawalAllowlist === undefined
      ? current.withdrawal_allowlist
      : body.withdrawalAllowlist;
    const recoveryContacts = body.recoveryContacts === undefined
      ? current.recovery_contacts
      : body.recoveryContacts;
    const recoveryThreshold = body.recoveryThreshold === undefined
      ? Number(current.recovery_threshold)
      : Number(body.recoveryThreshold);
    const timelockSeconds = body.timelockSeconds === undefined
      ? Number(current.timelock_seconds)
      : Number(body.timelockSeconds);
    const smartWalletAddress = body.smartWalletAddress === undefined
      ? current.smart_wallet_address
      : String(body.smartWalletAddress || '').trim() || null;

    if (!Array.isArray(allowlist) || allowlist.length > 20
      || allowlist.some((address) => typeof address !== 'string' || address.trim().length < 3 || address.trim().length > 160 || /\s/.test(address))) {
      return res.status(400).json({ status: 'error', message: { error: 'Withdrawal allowlist must contain at most 20 valid address strings' } });
    }
    if (!Array.isArray(recoveryContacts) || recoveryContacts.length > 5
      || recoveryContacts.some((contact) => typeof contact !== 'string' || !/^[^\s@]+@[^\s@]+\\.[^\s@]+$/.test(contact))) {
      return res.status(400).json({ status: 'error', message: { error: 'Recovery contacts must contain at most 5 valid email addresses' } });
    }
    if (!Number.isSafeInteger(recoveryThreshold) || recoveryThreshold < 0 || recoveryThreshold > recoveryContacts.length) {
      return res.status(400).json({ status: 'error', message: { error: 'Recovery threshold must be between zero and the number of configured contacts' } });
    }
    if (!Number.isSafeInteger(timelockSeconds) || timelockSeconds < 0 || timelockSeconds > 2592000) {
      return res.status(400).json({ status: 'error', message: { error: 'Timelock must be between 0 and 30 days' } });
    }
    if (smartWalletAddress && (smartWalletAddress.length > 160 || /\s/.test(smartWalletAddress))) {
      return res.status(400).json({ status: 'error', message: { error: 'Smart wallet address is invalid' } });
    }

    const { rows: [profile] } = await query(
      `UPDATE custody_profiles
       SET smart_wallet_address = $1,
           recovery_contacts = $2::jsonb,
           recovery_threshold = $3,
           withdrawal_allowlist = $4::jsonb,
           timelock_seconds = $5,
           policy_version = policy_version + 1,
           updated_at = NOW()
       WHERE user_id = $6
       RETURNING *`,
      [
        smartWalletAddress,
        JSON.stringify(recoveryContacts),
        recoveryThreshold,
        JSON.stringify(allowlist.map((address) => address.trim())),
        timelockSeconds,
        req.user.id
      ]
    );

    await query(
      `INSERT INTO custody_events (user_id, actor_user_id, event_type, details)
       VALUES ($1, $1, 'CUSTODY_POLICY_UPDATED', $2::jsonb)`,
      [req.user.id, JSON.stringify({
        policy_version: profile.policy_version,
        recovery_contact_count: recoveryContacts.length,
        recovery_threshold: recoveryThreshold,
        allowlist_count: allowlist.length,
        timelock_seconds: timelockSeconds
      })]
    );
    return res.status(200).json({ status: 'success', data: profile });
  } catch (err) {
    console.error('custody profile update error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to update custody profile' } });
  }
});

app.post('/api/v1/custody/stage', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const requestedStage = String(req.body?.stage || '').trim().toUpperCase();
    if (req.body?.confirm !== true || !['SELF_CUSTODY_READY', 'INSTITUTIONAL'].includes(requestedStage)) {
      return res.status(400).json({ status: 'error', message: { error: 'A supported stage and explicit confirm=true are required' } });
    }

    await client.query('BEGIN');
    const { rows: [profile] } = await client.query(
      'SELECT * FROM custody_profiles WHERE user_id = $1 FOR UPDATE',
      [req.user.id]
    );
    if (!profile) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Custody profile not found; load the profile first' } });
    }

    const missing = [];
    if (requestedStage === 'SELF_CUSTODY_READY') {
      if (profile.stage !== 'PLATFORM_MANAGED') missing.push('Current stage must be PLATFORM_MANAGED');
      if (!profile.passkey_verified) missing.push('Verified passkey enrollment is required');
      if (!profile.smart_wallet_address) missing.push('Smart wallet address is required');
      if (!Array.isArray(profile.recovery_contacts) || profile.recovery_contacts.length < 2) missing.push('At least two recovery contacts are required');
      if (Number(profile.recovery_threshold) < 2) missing.push('Recovery threshold must be at least 2');
    } else {
      if (profile.stage !== 'SELF_CUSTODY_READY') missing.push('Current stage must be SELF_CUSTODY_READY');
      if (!profile.hardware_signer_registered) missing.push('Verified hardware signer registration is required');
      if (Number(profile.recovery_threshold) < 2) missing.push('Recovery threshold must be at least 2');
      if (Number(profile.timelock_seconds) <= 0) missing.push('A withdrawal timelock is required');
      if (!Array.isArray(profile.withdrawal_allowlist) || profile.withdrawal_allowlist.length === 0) missing.push('Withdrawal allowlist is required');
    }

    if (missing.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        status: 'error',
        message: { error: 'Custody stage requirements are not met', missing }
      });
    }

    const { rows: [updated] } = await client.query(
      'UPDATE custody_profiles SET stage = $1, updated_at = NOW() WHERE user_id = $2 RETURNING *',
      [requestedStage, req.user.id]
    );
    await client.query(
      `INSERT INTO custody_events (user_id, actor_user_id, event_type, from_stage, to_stage, details)
       VALUES ($1, $1, 'CUSTODY_STAGE_CHANGED', $2, $3, $4::jsonb)`,
      [req.user.id, profile.stage, requestedStage, JSON.stringify({ policy_version: profile.policy_version })]
    );
    await client.query('COMMIT');
    return res.status(200).json({ status: 'success', data: updated });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    console.error('custody stage transition error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to update custody stage' } });
  } finally {
    client.release();
  }
});

app.get('/api/v1/custody/events', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, event_type, from_stage, to_stage, details, created_at
       FROM custody_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [req.user.id]
    );
    return res.status(200).json({ status: 'success', data: { events: rows } });
  } catch (err) {
    console.error('custody events fetch error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch custody events' } });
  }
});

// ── Guarded AI execution agent ─────────────────────────────────────
const AGENT_ASSETS = ['BTC', 'ETH', 'BNB', 'SOL', 'USDT', 'USDC'];

app.get('/api/v1/agent/subaccounts', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, label, status, allowed_assets, max_order_notional, daily_notional_limit,
              max_actions_per_day, max_loss_budget, created_at, updated_at
       FROM agent_subaccounts WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.user.id]
    );
    return res.status(200).json({ status: 'success', data: { subaccounts: rows } });
  } catch (err) {
    console.error('agent subaccounts error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch agent subaccounts' } });
  }
});

app.post('/api/v1/agent/subaccounts', auth, async (req, res) => {
  try {
    const {
      label,
      allowedAssets = ['BTC', 'ETH'],
      maxOrderNotional = 1000,
      dailyNotionalLimit = 5000,
      maxActionsPerDay = 5,
      maxLossBudget = 100
    } = req.body || {};
    const normalizedLabel = String(label || '').trim();
    const assets = Array.isArray(allowedAssets) ? [...new Set(allowedAssets.map((asset) => String(asset).trim().toUpperCase()))] : [];
    const orderLimit = Number(maxOrderNotional);
    const dailyLimit = Number(dailyNotionalLimit);
    const actionLimit = Number(maxActionsPerDay);
    const lossBudget = Number(maxLossBudget);

    if (!normalizedLabel || normalizedLabel.length > 80) {
      return res.status(400).json({ status: 'error', message: { error: 'Label must contain 1-80 characters' } });
    }
    if (!assets.length || assets.length > 6 || assets.some((asset) => !AGENT_ASSETS.includes(asset))) {
      return res.status(400).json({ status: 'error', message: { error: `Choose 1-6 supported assets: ${AGENT_ASSETS.join(', ')}` } });
    }
    if (!Number.isFinite(orderLimit) || orderLimit <= 0 || !Number.isFinite(dailyLimit) || dailyLimit < orderLimit) {
      return res.status(400).json({ status: 'error', message: { error: 'Daily notional limit must be at least the positive per-order limit' } });
    }
    if (!Number.isSafeInteger(actionLimit) || actionLimit < 1 || actionLimit > 100 || !Number.isFinite(lossBudget) || lossBudget < 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Action limit must be 1-100 and loss budget cannot be negative' } });
    }

    const { rows: [subaccount] } = await query(
      `INSERT INTO agent_subaccounts
         (user_id, label, allowed_assets, max_order_notional, daily_notional_limit, max_actions_per_day, max_loss_budget)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, label, status, allowed_assets, max_order_notional, daily_notional_limit,
                 max_actions_per_day, max_loss_budget, created_at`,
      [req.user.id, normalizedLabel, assets, orderLimit, dailyLimit, actionLimit, lossBudget]
    );
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'AGENT_SUBACCOUNT_CREATED', $2, $3)`,
      [req.user.id, JSON.stringify({ subaccount_id: subaccount.id, policy: subaccount }), req.ip]
    );
    return res.status(201).json({ status: 'success', data: subaccount });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ status: 'error', message: { error: 'A subaccount with this label already exists' } });
    console.error('create agent subaccount error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to create agent subaccount' } });
  }
});

app.get('/api/v1/agent/kill-switch', auth, async (req, res) => {
  try {
    const { rows: [state] } = await query(
      'SELECT enabled, reason, updated_at FROM agent_kill_switches WHERE user_id = $1',
      [req.user.id]
    );
    return res.status(200).json({ status: 'success', data: state || { enabled: false, reason: null } });
  } catch (err) {
    console.error('agent kill switch fetch error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch agent kill switch' } });
  }
});

app.post('/api/v1/agent/kill-switch', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const { enabled, reason, confirm } = req.body || {};
    if (typeof enabled !== 'boolean' || confirm !== true) {
      return res.status(400).json({ status: 'error', message: { error: 'enabled and explicit confirm=true are required' } });
    }
    await client.query('BEGIN');
    const { rows: [state] } = await client.query(
      `INSERT INTO agent_kill_switches (user_id, enabled, reason, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (user_id) DO UPDATE
       SET enabled = EXCLUDED.enabled, reason = EXCLUDED.reason, updated_at = NOW()
       RETURNING enabled, reason, updated_at`,
      [req.user.id, enabled, String(reason || (enabled ? 'User activated kill switch' : 'User re-enabled agent proposals')).slice(0, 255)]
    );

    let killedCount = 0;
    if (enabled) {
      const result = await client.query(
        `UPDATE agent_intents SET status = 'KILLED', updated_at = NOW()
         WHERE user_id = $1 AND status IN ('PREVIEWED', 'APPROVED')`,
        [req.user.id]
      );
      killedCount = result.rowCount || 0;
    }
    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'AGENT_KILL_SWITCH_CHANGED', $2, $3)`,
      [req.user.id, JSON.stringify({ enabled, reason: state.reason, killed_intents: killedCount }), req.ip]
    );
    await client.query('COMMIT');
    return res.status(200).json({ status: 'success', data: { ...state, killed_intents: killedCount } });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    console.error('agent kill switch update error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to update agent kill switch' } });
  } finally {
    client.release();
  }
});

app.post('/api/v1/agent/intents/preview', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const subaccountId = Number(req.body?.subaccountId);
    const clientRequestId = String(req.get('Idempotency-Key') || req.body?.clientRequestId || '').trim();
    if (!Number.isSafeInteger(subaccountId) || subaccountId <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'A valid subaccountId is required' } });
    }
    if (!clientRequestId || clientRequestId.length > 128) {
      return res.status(400).json({ status: 'error', message: { error: 'Idempotency-Key or clientRequestId (max 128 characters) is required' } });
    }

    await client.query('BEGIN');
    const { rows: [subaccount] } = await client.query(
      'SELECT * FROM agent_subaccounts WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [subaccountId, req.user.id]
    );
    if (!subaccount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Agent subaccount not found' } });
    }
    if (subaccount.status !== 'ACTIVE') {
      await client.query('ROLLBACK');
      return res.status(409).json({ status: 'error', message: { error: 'Agent subaccount is not active' } });
    }

    const { rows: [killSwitch] } = await client.query(
      'SELECT enabled FROM agent_kill_switches WHERE user_id = $1 FOR UPDATE',
      [req.user.id]
    );
    if (killSwitch?.enabled) {
      await client.query('ROLLBACK');
      return res.status(423).json({ status: 'error', message: { error: 'Agent kill switch is enabled' } });
    }

    const evaluated = evaluateAgentIntent({ input: req.body, policy: subaccount });
    const requestHash = crypto.createHash('sha256')
      .update(JSON.stringify({ subaccountId, intent: evaluated.intent }))
      .digest('hex');

    const { rows: [existing] } = await client.query(
      'SELECT * FROM agent_intents WHERE user_id = $1 AND client_request_id = $2 FOR UPDATE',
      [req.user.id, clientRequestId]
    );
    if (existing) {
      if (existing.request_hash !== requestHash) {
        await client.query('ROLLBACK');
        return res.status(409).json({ status: 'error', message: { error: 'Idempotency key was used for a different agent intent' } });
      }
      await client.query('COMMIT');
      return res.status(200).json({ status: 'success', data: existing });
    }

    const { rows: [usage] } = await client.query(
      `SELECT COUNT(*)::int AS actions,
              COALESCE(SUM((preview->>'estimatedNotional')::numeric), 0)::text AS notional
       FROM agent_intents
       WHERE user_id = $1 AND subaccount_id = $2
         AND created_at >= date_trunc('day', NOW())
         AND status IN ('PREVIEWED', 'APPROVED')`,
      [req.user.id, subaccountId]
    );
    const result = evaluateAgentIntent({
      input: evaluated.intent,
      policy: subaccount,
      dailyUsage: { actions: usage.actions, notional: usage.notional }
    });

    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const { rows: [intent] } = await client.query(
      `INSERT INTO agent_intents
         (user_id, subaccount_id, client_request_id, request_hash, intent, preview, policy_version, status, expires_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, 1, 'PREVIEWED', $7)
       RETURNING *`,
      [
        req.user.id,
        subaccountId,
        clientRequestId,
        requestHash,
        JSON.stringify(result.intent),
        JSON.stringify({ ...result.preview, expiresAt: expiresAt.toISOString() }),
        expiresAt
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'AGENT_INTENT_PREVIEWED', $2, $3)`,
      [req.user.id, JSON.stringify({ intent_id: intent.id, subaccount_id: subaccountId, intent: result.intent, preview: result.preview }), req.ip]
    );
    await client.query('COMMIT');
    return res.status(201).json({ status: 'success', data: intent });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    const status = err.statusCode || 500;
    if (status === 500) console.error('agent intent preview error:', err.message);
    return res.status(status).json({ status: 'error', message: { error: status === 500 ? 'Failed to preview agent intent' : err.message } });
  } finally {
    client.release();
  }
});

app.post('/api/v1/agent/intents/:id/approve', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const intentId = Number(req.params.id);
    if (!Number.isSafeInteger(intentId) || intentId <= 0 || req.body?.confirm !== true) {
      return res.status(400).json({ status: 'error', message: { error: 'Valid intent id and explicit confirm=true are required' } });
    }
    await client.query('BEGIN');
    const { rows: [intent] } = await client.query(
      'SELECT * FROM agent_intents WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [intentId, req.user.id]
    );
    if (!intent) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Agent intent not found' } });
    }
    if (intent.status !== 'PREVIEWED' || new Date(intent.expires_at) <= new Date()) {
      await client.query('ROLLBACK');
      return res.status(409).json({ status: 'error', message: { error: 'Agent intent is not previewable or has expired' } });
    }

    const { rows: [subaccount] } = await client.query(
      'SELECT * FROM agent_subaccounts WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [intent.subaccount_id, req.user.id]
    );
    const { rows: [killSwitch] } = await client.query(
      'SELECT enabled FROM agent_kill_switches WHERE user_id = $1 FOR UPDATE',
      [req.user.id]
    );
    if (!subaccount || subaccount.status !== 'ACTIVE' || killSwitch?.enabled) {
      await client.query('ROLLBACK');
      return res.status(423).json({ status: 'error', message: { error: 'Subaccount is inactive or agent kill switch is enabled' } });
    }

    const { rows: [usage] } = await client.query(
      `SELECT COUNT(*)::int AS actions,
              COALESCE(SUM((preview->>'estimatedNotional')::numeric), 0)::text AS notional
       FROM agent_intents
       WHERE user_id = $1 AND subaccount_id = $2 AND id <> $3
         AND created_at >= date_trunc('day', NOW())
         AND status IN ('PREVIEWED', 'APPROVED')`,
      [req.user.id, intent.subaccount_id, intentId]
    );
    const result = evaluateAgentIntent({
      input: intent.intent,
      policy: subaccount,
      dailyUsage: { actions: usage.actions, notional: usage.notional }
    });

    const { rows: [updated] } = await client.query(
      `UPDATE agent_intents
       SET status = 'APPROVED', preview = $1::jsonb, approved_at = NOW(), updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [JSON.stringify({ ...result.preview, expiresAt: intent.expires_at, requiresUserApproval: false, executionEnabled: false }), intentId]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'AGENT_INTENT_APPROVED', $2, $3)`,
      [req.user.id, JSON.stringify({ intent_id: intentId, subaccount_id: intent.subaccount_id, executed: false }), req.ip]
    );
    await client.query('COMMIT');
    return res.status(200).json({
      status: 'success',
      data: { intent: updated, executed: false, executionEnabled: false, message: 'Approved proposal only; no order was submitted.' }
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    const status = err.statusCode || 500;
    if (status === 500) console.error('agent intent approval error:', err.message);
    return res.status(status).json({ status: 'error', message: { error: status === 500 ? 'Failed to approve agent intent' : err.message } });
  } finally {
    client.release();
  }
});

app.post('/api/v1/agent/intents/:id/reject', auth, async (req, res) => {
  try {
    const intentId = Number(req.params.id);
    const { rows: [intent] } = await query(
      `UPDATE agent_intents SET status = 'REJECTED', updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND status IN ('PREVIEWED', 'APPROVED')
       RETURNING id, status`,
      [intentId, req.user.id]
    );
    if (!intent) return res.status(404).json({ status: 'error', message: { error: 'Active agent intent not found' } });
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'AGENT_INTENT_REJECTED', $2, $3)`,
      [req.user.id, JSON.stringify({ intent_id: intentId }), req.ip]
    );
    return res.status(200).json({ status: 'success', data: intent });
  } catch (err) {
    console.error('agent intent rejection error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to reject agent intent' } });
  }
});

app.get('/api/v1/agent/intents', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, subaccount_id, client_request_id, intent, preview, policy_version, status, expires_at, approved_at, created_at, updated_at
       FROM agent_intents WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [req.user.id]
    );
    return res.status(200).json({ status: 'success', data: { intents: rows } });
  } catch (err) {
    console.error('agent intents fetch error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch agent intents' } });
  }
});

// ── Institutional strategy allocation controls ────────────────────
app.get('/api/v1/institutional/allocations', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, strategy_id, allocation_amount, max_exposure, max_drawdown_pct,
              max_correlation, status, created_at, updated_at
       FROM strategy_allocations WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.user.id]
    );
    return res.status(200).json({ status: 'success', data: { allocations: rows } });
  } catch (err) {
    console.error('strategy allocation fetch error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch strategy allocations' } });
  }
});

app.post('/api/v1/institutional/allocations', auth, async (req, res) => {
  try {
    const strategyId = String(req.body?.strategyId || '').trim();
    const allocationAmount = Number(req.body?.allocationAmount);
    const maxExposure = Number(req.body?.maxExposure);
    const maxDrawdownPct = Number(req.body?.maxDrawdownPct);
    const maxCorrelation = Number(req.body?.maxCorrelation);

    if (!strategyId || strategyId.length > 100
      || !Number.isFinite(allocationAmount) || allocationAmount <= 0
      || !Number.isFinite(maxExposure) || maxExposure <= 0 || allocationAmount > maxExposure
      || !Number.isFinite(maxDrawdownPct) || maxDrawdownPct < 0 || maxDrawdownPct > 100
      || !Number.isFinite(maxCorrelation) || maxCorrelation < -1 || maxCorrelation > 1) {
      return res.status(400).json({ status: 'error', message: { error: 'Strategy id, allocation, exposure and risk limits are invalid' } });
    }

    const { rows: [allocation] } = await query(
      `INSERT INTO strategy_allocations
         (user_id, strategy_id, allocation_amount, max_exposure, max_drawdown_pct, max_correlation)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, strategy_id) DO NOTHING
       RETURNING *`,
      [req.user.id, strategyId, allocationAmount, maxExposure, maxDrawdownPct, maxCorrelation]
    );
    if (!allocation) {
      return res.status(409).json({ status: 'error', message: { error: 'An allocation for this strategy already exists' } });
    }
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'STRATEGY_ALLOCATION_CREATED', $2, $3)`,
      [req.user.id, JSON.stringify({ allocation_id: allocation.id, strategy_id: strategyId, allocation_amount: allocationAmount, max_exposure: maxExposure }), req.ip]
    );
    return res.status(201).json({ status: 'success', data: allocation });
  } catch (err) {
    console.error('strategy allocation create error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to create strategy allocation' } });
  }
});

app.patch('/api/v1/institutional/allocations/:id/status', auth, async (req, res) => {
  try {
    const allocationId = Number(req.params.id);
    const status = String(req.body?.status || '').trim().toUpperCase();
    if (!Number.isSafeInteger(allocationId) || allocationId <= 0 || !['ACTIVE', 'PAUSED', 'REVOKED'].includes(status)) {
      return res.status(400).json({ status: 'error', message: { error: 'Valid allocation id and status are required' } });
    }

    const { rows: [allocation] } = await query(
      `UPDATE strategy_allocations
       SET status = $1, updated_at = NOW()
       WHERE id = $2 AND user_id = $3 AND status <> 'REVOKED'
       RETURNING *`,
      [status, allocationId, req.user.id]
    );
    if (!allocation) return res.status(404).json({ status: 'error', message: { error: 'Active allocation not found' } });
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'STRATEGY_ALLOCATION_STATUS_CHANGED', $2, $3)`,
      [req.user.id, JSON.stringify({ allocation_id: allocationId, status }), req.ip]
    );
    return res.status(200).json({ status: 'success', data: allocation });
  } catch (err) {
    console.error('strategy allocation update error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to update strategy allocation' } });
  }
});

// ── Staking endpoints (#13) ───────────────────────────────────────
// GET /api/v1/staking/plans — list available staking plans
app.get('/api/v1/staking/plans', auth, async (_req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, coin, type, apy, min_amount, lock_period_days, early_withdrawal_penalty_pct, is_active
       FROM staking_plans
       WHERE is_active = TRUE
       ORDER BY coin, type`
    );
    return res.status(200).json({ status: 'success', data: { plans: rows } });
  } catch (err) {
    console.error('staking plans error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch staking plans' } });
  }
});

// POST /api/v1/staking/stake — stake funds from wallet into a plan
app.post('/api/v1/staking/stake', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const userId = Number(req.user.id);
    const { coin, amount, plan_id: planId } = req.body || {};
    const normalizedCoin = String(coin || '').trim().toUpperCase();
    const amountValue = String(amount ?? '').trim();

    if (!/^[A-Z0-9]{2,10}$/.test(normalizedCoin) || !isPositiveWalletAmount(amountValue) || !planId) {
      return res.status(400).json({ status: 'error', message: { error: 'A valid coin, positive amount and plan_id are required' } });
    }

    const { rows: [plan] } = await query(
      `SELECT id, coin, type, apy, min_amount, lock_period_days, early_withdrawal_penalty_pct
       FROM staking_plans WHERE id = $1 AND is_active = TRUE`,
      [planId]
    );
    if (!plan) return res.status(404).json({ status: 'error', message: { error: 'Staking plan not found or inactive' } });
    if (plan.coin !== normalizedCoin) {
      return res.status(400).json({ status: 'error', message: { error: `Coin mismatch: plan is for ${plan.coin}` } });
    }
    if (ledgerInternals.toAtomicUnits(amountValue) < ledgerInternals.toAtomicUnits(String(plan.min_amount))) {
      return res.status(400).json({ status: 'error', message: { error: `Minimum stake amount is ${plan.min_amount} ${normalizedCoin}` } });
    }

    await client.query('BEGIN');
    const { rows: [wallet] } = await client.query(
      `SELECT *, COALESCE((balances->>$2)::numeric, 0)::text AS asset_balance
       FROM wallets WHERE user_id = $1 FOR UPDATE`,
      [userId, normalizedCoin]
    );
    if (!wallet) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Wallet not found' } });
    }
    if (ledgerInternals.toAtomicUnits(String(wallet.asset_balance || '0')) < ledgerInternals.toAtomicUnits(amountValue)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: 'Insufficient balance' } });
    }

    const userLedgerAccount = await ensureUserLedgerAccount(client, {
      userId,
      assetCode: normalizedCoin,
      openingBalance: String(wallet.asset_balance || '0'),
      createdBy: userId
    });
    const stakingClearingAccount = await ensureLedgerAccount(client, {
      accountCode: 'platform:staking-clearing',
      assetCode: normalizedCoin,
      accountType: 'CLEARING',
      metadata: { accountPurpose: 'active-staking-principal' }
    });

    const rewardRatePerHour = Number((Number(plan.apy) / 100 / 365 / 24).toFixed(10));
    const lockedUntil = plan.type === 'locked'
      ? new Date(Date.now() + Number(plan.lock_period_days) * 24 * 60 * 60 * 1000)
      : null;

    const { rows: [updatedWallet] } = await client.query(
      `UPDATE wallets
       SET balances = jsonb_set(
         COALESCE(balances, '{}'::jsonb),
         ARRAY[$1],
         to_jsonb(COALESCE((balances->>$1)::numeric, 0) - $2::numeric),
         TRUE
       ),
       updated_at = NOW()
       WHERE user_id = $3 AND COALESCE((balances->>$1)::numeric, 0) >= $2::numeric
       RETURNING id`,
      [normalizedCoin, amountValue, userId]
    );
    if (!updatedWallet) {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: 'Insufficient balance' } });
    }

    const { rows: [stake] } = await client.query(
      `INSERT INTO user_stakes
         (user_id, coin, type, amount, apy, locked_until, reward_rate_per_hour, accumulated_reward, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,0,'active',NOW(),NOW())
       RETURNING id, user_id, coin, type, amount, apy, locked_until, reward_rate_per_hour, accumulated_reward, status, created_at`,
      [userId, normalizedCoin, plan.type, amountValue, plan.apy, lockedUntil, rewardRatePerHour]
    );

    await client.query(
      `INSERT INTO transactions (user_id, type, coin, amount, status, metadata, created_at, updated_at)
       VALUES ($1, 'TRANSFER', $2, $3, 'COMPLETED', $4, NOW(), NOW())`,
      [userId, normalizedCoin, amountValue, JSON.stringify({ direction: 'staked', stake_id: stake.id, plan_id: plan.id, plan_type: plan.type, apy: plan.apy })]
    );

    await postLedgerTransactionInTransaction(client, {
      transactionRef: `stake-reserve:${stake.id}`,
      transactionType: 'STAKE_RESERVE',
      scope: 'ledger:stake-reserve',
      idempotencyKey: `stake-reserve:${stake.id}`,
      description: 'Move wallet liability into staking principal clearing',
      createdBy: userId,
      metadata: { stakeId: stake.id, userId, assetCode: normalizedCoin },
      entries: [
        { accountId: userLedgerAccount.id, side: 'DEBIT', assetCode: normalizedCoin, amount: amountValue },
        { accountId: stakingClearingAccount.id, side: 'CREDIT', assetCode: normalizedCoin, amount: amountValue }
      ]
    });

    await client.query('COMMIT');
    return res.status(200).json({
      status: 'success',
      data: {
        id: stake.id,
        coin: stake.coin,
        type: stake.type,
        amount: stake.amount,
        apy: stake.apy,
        locked_until: stake.locked_until,
        status: stake.status,
        created_at: stake.created_at
      }
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    console.error('stake error:', err.message);
    return res.status(err.statusCode || 500).json({
      status: 'error',
      message: { error: err.statusCode ? err.message : 'Failed to stake funds' }
    });
  } finally {
    client.release();
  }
});

// GET /api/v1/staking/positions — list user's active staking positions
app.get('/api/v1/staking/positions', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { rows } = await query(
      `SELECT id, coin, type, amount, apy, locked_until, reward_rate_per_hour, accumulated_reward, status, created_at, updated_at
       FROM user_stakes
       WHERE user_id = $1 AND status = 'active'
       ORDER BY created_at DESC`,
      [userId]
    );
    return res.status(200).json({ status: 'success', data: { positions: rows } });
  } catch (err) {
    console.error('staking positions error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch staking positions' } });
  }
});

// POST /api/v1/staking/unstake — unstake funds back to wallet
app.post('/api/v1/staking/unstake', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const userId = Number(req.user.id);
    const stakeId = Number(req.body?.stake_id);
    if (!Number.isSafeInteger(stakeId) || stakeId <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'A valid stake_id is required' } });
    }

    await client.query('BEGIN');
    const { rows: [stake] } = await client.query(
      `SELECT * FROM user_stakes WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [stakeId, userId]
    );
    if (!stake || stake.status !== 'active') {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Active stake not found' } });
    }

    const normalizedCoin = stake.coin;
    const stakeAmount = String(stake.amount);
    const rewardAmount = String(stake.accumulated_reward || '0');
    const stakeUnits = ledgerInternals.toAtomicUnits(stakeAmount);
    const rewardUnits = ledgerInternals.toAtomicUnits(rewardAmount);
    let penaltyPct = '0';
    let penaltyUnits = 0n;

    if (stake.type === 'locked' && stake.locked_until && new Date() < new Date(stake.locked_until)) {
      const { rows: [plan] } = await client.query(
        `SELECT early_withdrawal_penalty_pct FROM staking_plans
         WHERE coin = $1 AND type = 'locked' LIMIT 1`,
        [normalizedCoin]
      );
      if (plan) {
        penaltyPct = String(plan.early_withdrawal_penalty_pct || '0');
        const penaltyPercentUnits = ledgerInternals.toAtomicUnits(penaltyPct);
        const rawPenaltyUnits = (stakeUnits * penaltyPercentUnits) / (100n * (10n ** 18n));
        const eightDecimalScale = 10n ** 10n;
        penaltyUnits = (rawPenaltyUnits / eightDecimalScale) * eightDecimalScale;
      }
    }

    const payoutUnits = stakeUnits + rewardUnits - penaltyUnits;
    if (payoutUnits <= 0n) {
      await client.query('ROLLBACK');
      return res.status(409).json({ status: 'error', message: { error: 'Calculated payout is not positive' } });
    }
    const payoutAmount = ledgerInternals.fromAtomicUnits(payoutUnits);
    const penaltyAmount = ledgerInternals.fromAtomicUnits(penaltyUnits);

    const { rows: [wallet] } = await client.query(
      `SELECT *, COALESCE((balances->>$2)::numeric, 0)::text AS asset_balance
       FROM wallets WHERE user_id = $1 FOR UPDATE`,
      [userId, normalizedCoin]
    );
    if (!wallet) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Wallet not found' } });
    }

    const userLedgerAccount = await ensureUserLedgerAccount(client, {
      userId,
      assetCode: normalizedCoin,
      openingBalance: String(wallet.asset_balance || '0'),
      createdBy: userId
    });
    const stakingClearingAccount = await ensureLedgerAccount(client, {
      accountCode: 'platform:staking-clearing',
      assetCode: normalizedCoin,
      accountType: 'CLEARING',
      metadata: { accountPurpose: 'active-staking-principal' }
    });

    const { rows: [existingStakeLedger] } = await client.query(
      `SELECT id FROM ledger_transactions
       WHERE transaction_type = 'STAKE_RESERVE'
         AND status = 'POSTED'
         AND metadata->>'stakeId' = $1
       LIMIT 1`,
      [String(stakeId)]
    );
    if (!existingStakeLedger) {
      const stakingOpeningSuspense = await ensureLedgerAccount(client, {
        accountCode: 'platform:staking-opening-suspense',
        assetCode: normalizedCoin,
        accountType: 'SUSPENSE',
        metadata: { accountPurpose: 'unverified-legacy-active-stakes' }
      });
      await postLedgerTransactionInTransaction(client, {
        transactionRef: `stake-opening:${stakeId}`,
        transactionType: 'STAKE_OPENING_BALANCE',
        scope: 'ledger:stake-opening',
        idempotencyKey: `stake-opening:${stakeId}`,
        description: 'Seed a legacy active stake into staking clearing pending reconciliation',
        createdBy: userId,
        actorType: 'SERVICE',
        metadata: { stakeId, userId, assetCode: normalizedCoin, reconciliationStatus: 'UNVERIFIED' },
        entries: [
          { accountId: stakingOpeningSuspense.id, side: 'DEBIT', assetCode: normalizedCoin, amount: stakeAmount },
          { accountId: stakingClearingAccount.id, side: 'CREDIT', assetCode: normalizedCoin, amount: stakeAmount }
        ]
      });
    }

    const ledgerEntries = [
      { accountId: stakingClearingAccount.id, side: 'DEBIT', assetCode: normalizedCoin, amount: stakeAmount },
      { accountId: userLedgerAccount.id, side: 'CREDIT', assetCode: normalizedCoin, amount: payoutAmount }
    ];

    if (rewardUnits > 0n) {
      const rewardSuspenseAccount = await ensureLedgerAccount(client, {
        accountCode: 'platform:staking-reward-suspense',
        assetCode: normalizedCoin,
        accountType: 'SUSPENSE',
        metadata: { accountPurpose: 'unverified-staking-reward-funding' }
      });
      ledgerEntries.push({ accountId: rewardSuspenseAccount.id, side: 'DEBIT', assetCode: normalizedCoin, amount: rewardAmount });
    }
    if (penaltyUnits > 0n) {
      const penaltyRevenueAccount = await ensureLedgerAccount(client, {
        accountCode: 'platform:staking-penalty-revenue',
        assetCode: normalizedCoin,
        accountType: 'FEE_REVENUE',
        metadata: { accountPurpose: 'early-staking-withdrawal-penalty' }
      });
      ledgerEntries.push({ accountId: penaltyRevenueAccount.id, side: 'CREDIT', assetCode: normalizedCoin, amount: penaltyAmount });
    }

    await client.query(
      `UPDATE wallets
       SET balances = jsonb_set(
         COALESCE(balances, '{}'::jsonb),
         ARRAY[$1],
         to_jsonb(COALESCE((balances->>$1)::numeric, 0) + $2::numeric),
         TRUE
       ),
       updated_at = NOW()
       WHERE user_id = $3`,
      [normalizedCoin, payoutAmount, userId]
    );
    await client.query(
      `UPDATE user_stakes SET status = 'unstaked', updated_at = NOW() WHERE id = $1`,
      [stakeId]
    );
    await client.query(
      `INSERT INTO transactions (user_id, type, coin, amount, status, metadata, created_at, updated_at)
       VALUES ($1, 'TRANSFER', $2, $3, 'COMPLETED', $4, NOW(), NOW())`,
      [userId, normalizedCoin, payoutAmount, JSON.stringify({
        direction: 'unstaked',
        stake_id: stakeId,
        principal: stakeAmount,
        reward: rewardAmount,
        penalty_pct: penaltyPct,
        penalty_amount: penaltyAmount
      })]
    );

    await postLedgerTransactionInTransaction(client, {
      transactionRef: `stake-release:${stakeId}`,
      transactionType: 'STAKE_RELEASE',
      scope: 'ledger:stake-release',
      idempotencyKey: `stake-release:${stakeId}`,
      description: 'Release staking principal and settle reward/penalty amounts',
      createdBy: userId,
      metadata: { stakeId, userId, assetCode: normalizedCoin, penaltyPct },
      entries: ledgerEntries
    });

    await client.query('COMMIT');
    return res.status(200).json({
      status: 'success',
      data: {
        id: stakeId,
        coin: normalizedCoin,
        amount: stakeAmount,
        reward: rewardAmount,
        penalty_pct: Number(penaltyPct),
        penalty_amount: penaltyAmount,
        payout: payoutAmount,
        status: 'unstaked'
      }
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    console.error('unstake error:', err.message);
    return res.status(err.statusCode || 500).json({
      status: 'error',
      message: { error: err.statusCode ? err.message : 'Failed to unstake funds' }
    });
  } finally {
    client.release();
  }
});

// ── AI Trading Copilot & Sentiment Analyzer (#9) ─────────────────────
const MARKET_TRENDS = {
  'BTC/USDT': { trend: 'bullish', strength: 0.72 },
  'ETH/USDT': { trend: 'bullish', strength: 0.58 },
  'BNB/USDT': { trend: 'neutral', strength: 0.45 },
};

const SOCIAL_SENTIMENT = {
  'BTC/USDT': { score: 0.65, volume: 12400, sources: ['twitter', 'reddit', 'telegram'] },
  'ETH/USDT': { score: 0.48, volume: 8900, sources: ['twitter', 'reddit', 'telegram'] },
  'BNB/USDT': { score: 0.30, volume: 4200, sources: ['twitter', 'reddit', 'telegram'] },
};

const riskWarnings = {
  bullish: 'Market shows upward momentum — consider position sizing and stop-loss to protect capital.',
  neutral: 'Market is ranging — avoid over-leveraging; wait for a clear directional breakout.',
  bearish: 'Market shows downward pressure — reduce exposure and tighten stop-losses.',
};

const signalFor = (pair) => {
  const trend = MARKET_TRENDS[pair] || MARKET_TRENDS['BTC/USDT'];
  const sentiment = SOCIAL_SENTIMENT[pair] || SOCIAL_SENTIMENT['BTC/USDT'];
  const combined = (trend.strength + sentiment.score) / 2;
  let signal = 'hold';
  let confidence = 50;
  if (combined >= 0.65) {
    signal = 'buy';
    confidence = Math.round(60 + combined * 35);
  } else if (combined <= 0.35) {
    signal = 'sell';
    confidence = Math.round(60 + (1 - combined) * 35);
  }
  return { signal, confidence, trend, sentiment };
};

// GET /api/v1/ai/signal — AI trading signal & sentiment for a pair
app.get('/api/v1/ai/signal', auth, async (req, res) => {
  try {
    const { pair } = req.query;
    if (!pair || !SUPPORTED_PAIRS.includes(pair)) {
      return res.status(400).json({
        status: 'error',
        message: { error: `Supported pairs: ${SUPPORTED_PAIRS.join(', ')}` },
      });
    }

    const { signal, confidence, trend, sentiment } = signalFor(pair);
    const riskWarning = riskWarnings[trend.trend] || riskWarnings.neutral;
    const reasoning = [
      `Trend: ${trend.trend} (strength ${(trend.strength * 100).toFixed(0)}%)`,
      `Social sentiment: ${(sentiment.score * 100).toFixed(0)}% positive across ${sentiment.sources.join(', ')}`,
      `Combined confidence: ${confidence}%`,
    ].join(' — ');

    const signalRow = {
      user_id: req.user.id,
      pair,
      signal,
      confidence,
      sentiment_score: Number((sentiment.score * 100).toFixed(2)),
      risk_warning: riskWarning,
      reasoning,
      metadata: JSON.stringify({ trend, sentiment, volume: sentiment.volume }),
      expires_at: new Date(Date.now() + 15 * 60 * 1000),
    };

    await query(
      `INSERT INTO ai_signals (user_id, pair, signal, confidence, sentiment_score, risk_warning, reasoning, metadata, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [signalRow.user_id, signalRow.pair, signalRow.signal, signalRow.confidence, signalRow.sentiment_score,
        signalRow.risk_warning, signalRow.reasoning, signalRow.metadata, signalRow.expires_at]
    );

    return res.status(200).json({
      status: 'success',
      data: {
        pair,
        signal,
        confidence,
        sentiment: {
          score: sentiment.score,
          volume: sentiment.volume,
          sources: sentiment.sources,
        },
        risk_warning: riskWarning,
        reasoning,
        generated_at: new Date(),
        expires_at: signalRow.expires_at,
      },
    });
  } catch (err) {
    console.error('ai signal error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to generate AI signal' } });
  }
});

// POST /api/v1/ai/query — natural language trading query
app.post('/api/v1/ai/query', auth, async (req, res) => {
  try {
    const { query_text, pair } = req.body;
    if (!query_text) {
      return res.status(400).json({
        status: 'error',
        message: { error: 'query_text is required' },
      });
    }

    const targetPair = pair && SUPPORTED_PAIRS.includes(pair) ? pair : 'BTC/USDT';
    const { signal, confidence, trend, sentiment } = signalFor(targetPair);
    const riskWarning = riskWarnings[trend.trend] || riskWarnings.neutral;

    const lowered = query_text.toLowerCase();
    let answer;
    if (lowered.includes('buy') || lowered.includes('long')) {
      answer = `Based on ${targetPair} trend (${trend.trend}) and social sentiment (${(sentiment.score * 100).toFixed(0)}% positive), the AI suggests a ${signal} signal with ${confidence}% confidence. ${riskWarning}`;
    } else if (lowered.includes('sell') || lowered.includes('short')) {
      answer = `For ${targetPair}, the current signal is ${signal} (${confidence}% confidence). Trend is ${trend.trend} with ${(sentiment.score * 100).toFixed(0)}% positive social sentiment. ${riskWarning}`;
    } else if (lowered.includes('risk') || lowered.includes('warning')) {
      answer = riskWarning;
    } else {
      answer = `${targetPair} AI signal: ${signal} at ${confidence}% confidence. Trend: ${trend.trend}. Social sentiment: ${(sentiment.score * 100).toFixed(0)}% positive. ${riskWarning}`;
    }

    await query(
      `INSERT INTO ai_signals (user_id, pair, signal, confidence, sentiment_score, risk_warning, reasoning, metadata, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [req.user.id, targetPair, signal, confidence, Number((sentiment.score * 100).toFixed(2)), riskWarning, answer,
        JSON.stringify({ query_text, trend, sentiment }), new Date(Date.now() + 15 * 60 * 1000)]
    );

    return res.status(200).json({
      status: 'success',
      data: {
        pair: targetPair,
        query: query_text,
        answer,
        signal,
        confidence,
        sentiment: { score: sentiment.score, volume: sentiment.volume, sources: sentiment.sources },
        risk_warning: riskWarning,
        generated_at: new Date(),
      },
    });
  } catch (err) {
    console.error('ai query error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to process AI query' } });
  }
});

// GET /api/v1/ai/history — user's AI signal history
app.get('/api/v1/ai/history', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, pair, signal, confidence, sentiment_score, risk_warning, reasoning, metadata, expires_at, created_at
       FROM ai_signals
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [req.user.id]
    );
    return res.status(200).json({ status: 'success', data: { history: rows } });
  } catch (err) {
    console.error('ai history error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch AI signal history' } });
  }
});

// ── Execution transparency and margin scenarios ────────────────────
const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

const fetchExecutionHistory = async ({ userId, symbol, status, from, to, limit, offset }) => {
  const params = [userId];
  const conditions = ['o.user_id = $1'];
  const addFilter = (sql, value) => {
    params.push(value);
    conditions.push(sql.replace('?', `${params.length}`));
  };

  if (symbol) addFilter('o.symbol = ?', symbol);
  if (status) addFilter('o.status = ?', status);
  if (from) addFilter('o.created_at >= ?::timestamptz', from);
  if (to) addFilter('o.created_at <= ?::timestamptz', to);

  const where = conditions.join(' AND ');
  const countResult = await query(
    `SELECT COUNT(*)::int AS total FROM orders o WHERE ${where}`,
    params
  );

  const pageParams = [...params, limit, offset];
  const { rows } = await query(
    `SELECT o.id, o.symbol, o.side, o.order_type, o.price, o.original_quantity,
            o.remaining_quantity, o.filled_quantity, o.average_price, o.status,
            o.created_at, o.updated_at,
            COALESCE(
              json_agg(json_build_object(
                'trade_id', t.id,
                'price', t.price,
                'amount', t.amount,
                'created_at', t.created_at
              )) FILTER (WHERE t.id IS NOT NULL),
              '[]'::json
            ) AS fills,
            (
              SELECT a.details FROM audit_logs a
              WHERE a.user_id = o.user_id
                AND a.action = 'ORDER_ROUTING_DECISION'
                AND a.details->>'order_id' = o.id::text
              ORDER BY a.created_at DESC
              LIMIT 1
            ) AS routing_decision
     FROM orders o
     LEFT JOIN trades t ON t.buy_order_id = o.id OR t.sell_order_id = o.id
     WHERE ${where}
     GROUP BY o.id
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT ${pageParams.length - 1} OFFSET ${pageParams.length}`,
    pageParams
  );

  return { rows, total: countResult.rows[0]?.total || 0 };
};

// GET /api/v1/transparency/executions — user-scoped execution history
app.get('/api/v1/transparency/executions', auth, async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const symbol = req.query.symbol ? String(req.query.symbol).trim().toUpperCase() : null;
    const status = req.query.status ? String(req.query.status).trim().toUpperCase() : null;
    const from = req.query.from ? new Date(req.query.from) : null;
    const to = req.query.to ? new Date(req.query.to) : null;
    const allowedStatuses = ['PENDING', 'NEW', 'PARTIALLY_FILLED', 'FULLY_FILLED', 'CANCELLED', 'REJECTED', 'EXPIRED'];

    if (symbol && !/^[A-Z0-9._/-]{2,20}$/.test(symbol)) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid symbol filter' } });
    }
    if (status && !allowedStatuses.includes(status)) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid order status filter' } });
    }
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid date range' } });
    }

    const result = await fetchExecutionHistory({
      userId: req.user.id,
      symbol,
      status,
      from: from?.toISOString() || null,
      to: to?.toISOString() || null,
      limit,
      offset: (page - 1) * limit
    });
    return res.status(200).json({
      status: 'success',
      data: {
        executions: result.rows,
        pagination: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) }
      }
    });
  } catch (err) {
    console.error('execution transparency history error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch execution history' } });
  }
});

// GET /api/v1/transparency/executions/export — CSV export of filtered history
app.get('/api/v1/transparency/executions/export', auth, async (req, res) => {
  try {
    const symbol = req.query.symbol ? String(req.query.symbol).trim().toUpperCase() : null;
    const status = req.query.status ? String(req.query.status).trim().toUpperCase() : null;
    const from = req.query.from ? new Date(req.query.from) : null;
    const to = req.query.to ? new Date(req.query.to) : null;
    const allowedStatuses = ['PENDING', 'NEW', 'PARTIALLY_FILLED', 'FULLY_FILLED', 'CANCELLED', 'REJECTED', 'EXPIRED'];

    if (symbol && !/^[A-Z0-9._/-]{2,20}$/.test(symbol)) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid symbol filter' } });
    }
    if (status && !allowedStatuses.includes(status)) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid order status filter' } });
    }
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid date range' } });
    }

    const result = await fetchExecutionHistory({
      userId: req.user.id,
      symbol,
      status,
      from: from?.toISOString() || null,
      to: to?.toISOString() || null,
      limit: 5000,
      offset: 0
    });
    const headers = ['order_id', 'symbol', 'side', 'order_type', 'price', 'quantity', 'filled_quantity', 'average_price', 'status', 'created_at'];
    const lines = result.rows.map((order) => [
      order.id, order.symbol, order.side, order.order_type, order.price,
      order.original_quantity, order.filled_quantity, order.average_price,
      order.status, order.created_at
    ].map(csvCell).join(','));
    return res
      .set('Content-Type', 'text/csv; charset=utf-8')
      .set('Content-Disposition', 'attachment; filename="execution-history.csv"')
      .status(200)
      .send([headers.join(','), ...lines].join('\n'));
  } catch (err) {
    console.error('execution transparency export error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to export execution history' } });
  }
});

// POST /api/v1/transparency/liquidation-simulator — scenario only; no orders or positions are changed
app.post('/api/v1/transparency/liquidation-simulator', auth, async (req, res) => {
  try {
    const result = simulateLiquidation(req.body || {});
    return res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({ status: 'error', message: { error: err.message } });
  }
});

// GET /api/v1/transparency/margin-health — current stored margin account state (not a live valuation)
app.get('/api/v1/transparency/margin-health', auth, async (req, res) => {
  try {
    const { rows: [account] } = await query(
      'SELECT id, collateral_balances, max_leverage, margin_level, is_active, updated_at FROM margin_accounts WHERE user_id = $1',
      [req.user.id]
    );
    if (!account) return res.status(200).json({ status: 'success', data: { available: false, valuation_status: 'UNVALUED' } });
    const { rows: positions } = await query(
      `SELECT id, symbol, side, entry_price, quantity, maintenance_margin_req, created_at, updated_at
       FROM cross_collateral_positions
       WHERE margin_account_id = $1
       ORDER BY created_at DESC`,
      [account.id]
    );
    return res.status(200).json({
      status: 'success',
      data: {
        available: true,
        account,
        positions,
        valuation_status: 'UNVALUED',
        note: 'Stored collateral and entry data are shown without a live mark-price valuation.'
      }
    });
  } catch (err) {
    console.error('margin health fetch error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch margin health' } });
  }
});

// POST /api/v1/transparency/margin-health/snapshots — persist the current unvalued margin state
app.post('/api/v1/transparency/margin-health/snapshots', auth, async (req, res) => {
  try {
    const { rows: [account] } = await query(
      'SELECT id, collateral_balances, margin_level FROM margin_accounts WHERE user_id = $1',
      [req.user.id]
    );
    if (!account) return res.status(404).json({ status: 'error', message: { error: 'Margin account not found' } });
    const { rows: positions } = await query(
      `SELECT id, symbol, side, entry_price, quantity, maintenance_margin_req, created_at
       FROM cross_collateral_positions WHERE margin_account_id = $1 ORDER BY id`,
      [account.id]
    );
    const { rows: [snapshot] } = await query(
      `INSERT INTO margin_health_snapshots
         (user_id, margin_account_id, margin_level, collateral_balances, positions, valuation_status, source_metadata)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, 'UNVALUED', $6::jsonb)
       RETURNING id, margin_level, collateral_balances, positions, valuation_status, created_at`,
      [
        req.user.id,
        account.id,
        account.margin_level,
        JSON.stringify(account.collateral_balances || {}),
        JSON.stringify(positions),
        JSON.stringify({ source: 'stored_margin_account', valuation: 'not_marked_to_market' })
      ]
    );
    return res.status(201).json({ status: 'success', data: snapshot });
  } catch (err) {
    console.error('margin health snapshot error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to save margin health snapshot' } });
  }
});

// GET /api/v1/transparency/margin-health/history — user-scoped stored snapshots
app.get('/api/v1/transparency/margin-health/history', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, margin_level, collateral_balances, positions, valuation_status, created_at
       FROM margin_health_snapshots WHERE user_id = $1
       ORDER BY created_at DESC LIMIT 50`,
      [req.user.id]
    );
    return res.status(200).json({ status: 'success', data: { history: rows } });
  } catch (err) {
    console.error('margin health history error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch margin health history' } });
  }
});

// ── Persisted Proof of Reserves and Liabilities ─────────────────────
// Merkle inclusion proves a liability leaf is included in a snapshot.
// It does not, by itself, prove control of sufficient external reserves.

// POST /api/v1/admin/por/snapshots — publish a new internal liability snapshot
app.post('/api/v1/admin/por/snapshots', auth, isAdmin, async (req, res) => {
  try {
    const snapshot = await buildAndPersistPorSnapshot(pool, Number(req.user.id));
    return res.status(201).json({
      status: 'success',
      data: getPorPublicArtifact(snapshot)
    });
  } catch (err) {
    console.error('create PoR snapshot error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to create proof snapshot' } });
  }
});

// GET /api/v1/por/proof — latest public snapshot summary
app.get('/api/v1/por/proof', async (_req, res) => {
  try {
    const snapshot = await getLatestPorSnapshot(pool);
    if (!snapshot) {
      return res.status(200).json({
        status: 'success',
        data: {
          available: false,
          reserve_status: 'UNVERIFIED',
          solvency_status: 'INCOMPLETE',
          coverage_note: 'No proof snapshot has been published yet.'
        }
      });
    }
    return res.status(200).json({
      status: 'success',
      data: { available: true, ...getPorPublicArtifact(snapshot) }
    });
  } catch (err) {
    console.error('public PoR snapshot error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch proof snapshot' } });
  }
});

// GET /api/v1/por/snapshots/:id/artifact — public, reproducible JSON artifact
app.get('/api/v1/por/snapshots/:id/artifact', async (req, res) => {
  try {
    const snapshotId = Number(req.params.id);
    if (!Number.isSafeInteger(snapshotId) || snapshotId <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid snapshot id' } });
    }
    const snapshot = await getLatestPorSnapshot(pool, snapshotId);
    if (!snapshot) return res.status(404).json({ status: 'error', message: { error: 'Snapshot not found' } });
    return res.status(200).json(getPorPublicArtifact(snapshot));
  } catch (err) {
    console.error('PoR artifact error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch proof artifact' } });
  }
});

// GET /api/v1/por/my-proof — authenticated user's persisted balance vector and inclusion proof
const sendMyPorProof = async (req, res) => {
  try {
    const snapshotId = req.query.snapshot_id ? Number(req.query.snapshot_id) : null;
    if (snapshotId !== null && (!Number.isSafeInteger(snapshotId) || snapshotId <= 0)) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid snapshot id' } });
    }
    const proof = await getUserPorProof(Number(req.user.id), pool, snapshotId);
    if (!proof) return res.status(404).json({ status: 'error', message: { error: 'No proof is available for this user and snapshot' } });
    return res.status(200).json({ status: 'success', data: proof });
  } catch (err) {
    console.error('user PoR proof error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch user proof' } });
  }
};
app.get('/api/v1/por/my-proof', auth, sendMyPorProof);
// Compatibility alias for the previous frontend route.
app.get('/api/v1/por/my-commitment', auth, sendMyPorProof);

// POST /api/v1/por/verify — verify the persisted proof for the authenticated user
app.post('/api/v1/por/verify', auth, async (req, res) => {
  try {
    const snapshotId = req.body?.snapshot_id ? Number(req.body.snapshot_id) : null;
    if (snapshotId !== null && (!Number.isSafeInteger(snapshotId) || snapshotId <= 0)) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid snapshot id' } });
    }
    const proof = await getUserPorProof(Number(req.user.id), pool, snapshotId);
    if (!proof) return res.status(404).json({ status: 'error', message: { error: 'No proof is available for this user and snapshot' } });
    return res.status(200).json({
      status: 'success',
      data: {
        valid: proof.valid,
        snapshot_id: proof.snapshot_id,
        commitment: proof.commitment,
        merkle_root: proof.merkle_root,
        snapshot_checksum: proof.snapshot_checksum,
        proof: proof.proof,
        reserve_status: proof.reserve_status,
        solvency_status: proof.solvency_status
      }
    });
  } catch (err) {
    console.error('PoR verification error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to verify proof' } });
  }
});

// GET /api/v1/por/history — persisted snapshots containing this user's leaf
app.get('/api/v1/por/history', auth, async (req, res) => {
  try {
    const history = await getPorHistoryForUser(Number(req.user.id), pool);
    return res.status(200).json({ status: 'success', data: { history } });
  } catch (err) {
    console.error('PoR history error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch PoR history' } });
  }
});

// ── DEX Liquidity Aggregator (#20) ───────────────────────────────────
// One-click cross-chain swap routing across Uniswap, Curve, and
// PancakeSwap pools. Quotes are constant-product AMM math over the
// dex_pools registry; swaps settle against the user's wallet balances.
const DEX_NAMES = ['UNISWAP', 'CURVE', 'PANCAKESWAP'];
const DEX_PAIRS = [
  ['USDT', 'ETH'],
  ['USDT', 'BTC'],
  ['ETH', 'BTC'],
];
const DEX_FEE_RATE = 0.002;

function ammAmmQuote(pool, fromSymbol, toSymbol, amountIn) {
  const forward = pool.symbol_a === fromSymbol;
  const reserveIn = Number(forward ? pool.reserve_a : pool.reserve_b);
  const reserveOut = Number(forward ? pool.reserve_b : pool.reserve_a);
  const fee = Number(pool.fee_bps || 30) / 10000;
  const spot = reserveOut / reserveIn;
  const amountAfterFee = amountIn * (1 - fee);
  const amountOut = (reserveOut * amountAfterFee) / (reserveIn + amountAfterFee);
  const rate = amountOut / amountIn;
  const impactBps = spot > 0 ? Math.max(0, ((spot - rate) / spot) * 10000) : 0;
  return {
    dex: pool.dex,
    chain: pool.chain,
    poolKey: pool.pool_key,
    reserveIn,
    reserveOut,
    spotRate: Number(spot.toFixed(8)),
    amountOut: Number(amountOut.toFixed(8)),
    rate: Number(rate.toFixed(8)),
    priceImpactBps: Number(impactBps.toFixed(4)),
  };
}

async function dexQuote(fromSymbol, toSymbol, amountIn, dex) {
  const params = [fromSymbol, toSymbol, fromSymbol, toSymbol];
  let sql = `SELECT * FROM dex_pools WHERE enabled = TRUE AND
    ((symbol_a = $1 AND symbol_b = $2) OR (symbol_a = $3 AND symbol_b = $4))`;
  if (dex) {
    sql += ' AND dex = $5';
    params.push(dex);
  }
  const { rows: pools } = await query(sql, params);
  const quotes = pools
    .map((p) => ammAmmQuote(p, fromSymbol, toSymbol, amountIn))
    .filter((q) => q.amountOut > 0);
  if (quotes.length === 0) return null;
  quotes.sort((a, b) => b.amountOut - a.amountOut);
  return quotes;
}

async function settleDexSwap(userId, fromSymbol, toSymbol, amountIn, quote) {
  const amountOutNet = Number((quote.amountOut * (1 - DEX_FEE_RATE)).toFixed(8));
  const feeOut = Number((quote.amountOut * DEX_FEE_RATE).toFixed(8));
  const client = await pool.connect();
  const swapRef = `dex-swap:${crypto.randomUUID()}`;
  try {
    await client.query('BEGIN');
    await postWalletBalanceDeltaInTransaction(client, {
      userId,
      assetCode: fromSymbol,
      delta: `-${Number(amountIn).toFixed(8)}`,
      transactionRef: `${swapRef}:${fromSymbol}`,
      transactionType: 'DEX_SWAP_SETTLEMENT',
      description: 'DEX swap input asset debit',
      metadata: { fromSymbol, toSymbol, dex: quote.dex, chain: quote.chain }
    });
    await postWalletBalanceDeltaInTransaction(client, {
      userId,
      assetCode: toSymbol,
      delta: amountOutNet.toFixed(8),
      transactionRef: `${swapRef}:${toSymbol}`,
      transactionType: 'DEX_SWAP_SETTLEMENT',
      description: 'DEX swap output asset credit',
      metadata: { fromSymbol, toSymbol, dex: quote.dex, chain: quote.chain }
    });

    if (feeOut > 0) {
      const clearingAccount = await ensureLedgerAccount(client, {
        accountCode: 'platform:wallet-clearing',
        assetCode: toSymbol,
        accountType: 'CLEARING',
        metadata: { accountPurpose: 'wallet-balance-adjustment' }
      });
      const feeRevenueAccount = await ensureLedgerAccount(client, {
        accountCode: 'platform:dex-fee-revenue',
        assetCode: toSymbol,
        accountType: 'FEE_REVENUE',
        metadata: { accountPurpose: 'dex-swap-fees' }
      });
      await postLedgerTransactionInTransaction(client, {
        transactionRef: `${swapRef}:fee`,
        transactionType: 'DEX_SWAP_FEE',
        scope: `ledger:dex-fee:${userId}`,
        idempotencyKey: `${swapRef}:fee`,
        description: 'DEX swap fee recognition',
        metadata: { userId, fromSymbol, toSymbol, feeOut: feeOut.toFixed(8) },
        entries: [
          { accountId: clearingAccount.id, side: 'DEBIT', assetCode: toSymbol, amount: feeOut.toFixed(8) },
          { accountId: feeRevenueAccount.id, side: 'CREDIT', assetCode: toSymbol, amount: feeOut.toFixed(8) }
        ]
      });
    }

    const feeUsdt = toSymbol === 'USDT'
      ? Number(feeOut.toFixed(2))
      : Number((feeOut * quote.spotRate).toFixed(2));
    const { rows: [swap] } = await client.query(
      `INSERT INTO dex_swaps
       (user_id, dex, chain, from_symbol, to_symbol, amount_in, amount_out, price, price_impact_bps, fee_usdt, status, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'COMPLETED', 'Cross-chain DEX settlement with ledger posting')
       RETURNING *`,
      [userId, quote.dex, quote.chain, fromSymbol, toSymbol, amountIn, amountOutNet, quote.rate, quote.priceImpactBps, feeUsdt]
    );
    await client.query('COMMIT');
    return swap;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    const { rows: [failedSwap] } = await query(
      `INSERT INTO dex_swaps (user_id, dex, chain, from_symbol, to_symbol, amount_in, amount_out, price, price_impact_bps, status, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'FAILED', $10) RETURNING *`,
      [userId, quote.dex, quote.chain, fromSymbol, toSymbol, amountIn, quote.amountOut, quote.rate, quote.priceImpactBps, err.message]
    );
    if (err.message.startsWith('Insufficient ') || err.message.includes('Wallet/ledger mismatch')) {
      return failedSwap;
    }
    throw err;
  } finally {
    client.release();
  }
}

// GET /api/v1/dex/rates — best quote per pair, one example amount, all DEXs
app.get('/api/v1/dex/rates', auth, async (req, res) => {
  try {
    const exampleAmount = Number(req.query.example) || 1;
    const all = await Promise.all(
      DEX_PAIRS.map(async ([fromSymbol, toSymbol]) => {
        const candidates = await dexQuote(fromSymbol, toSymbol, exampleAmount, null);
        return {
          pair: `${fromSymbol}/${toSymbol}`,
          from: fromSymbol,
          to: toSymbol,
          amountIn: exampleAmount,
          amountOut: candidates?.[0]?.amountOut || 0,
          bestDex: candidates?.[0]?.dex || null,
          chain: candidates?.[0]?.chain || null,
          priceImpactBps: candidates?.[0]?.priceImpactBps || 0,
          options: candidates || [],
        };
      })
    );
    res.json({ status: 'success', data: { quotes: all } });
  } catch (err) {
    console.error('dex rates error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch DEX rates' } });
  }
});

// GET /api/v1/dex/pools — aggregated pool registry with depth
app.get('/api/v1/dex/pools', auth, async (req, res) => {
  try {
    const { rows: pools } = await query(
      `SELECT * FROM dex_pools ORDER BY dex, chain, symbol_a, symbol_b`
    );
    res.json({ status: 'success', data: { pools } });
  } catch (err) {
    console.error('dex pools error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch DEX pools' } });
  }
});

// POST /api/v1/dex/swap — one-click swap: quote, route, and settle in wallet
app.post('/api/v1/dex/swap', auth, async (req, res) => {
  try {
    const { from, to, amount, dex } = req.body || {};
    const fromSymbol = String(from || '').toUpperCase();
    const toSymbol = String(to || '').toUpperCase();
    const amountIn = Number(amount);
    if (!DEX_PAIRS.some(([a, b]) => (a === fromSymbol && b === toSymbol) || (b === fromSymbol && a === toSymbol))) {
      return res.status(400).json({
        status: 'error',
        message: { error: `Unsupported pair. Supported: ${DEX_PAIRS.map(([a, b]) => `${a}/${b}`).join(', ')}` },
      });
    }
    if (!Number.isFinite(amountIn) || amountIn <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Amount must be a positive number' } });
    }
    const dexFilter = dex ? String(dex).toUpperCase() : null;
    if (dexFilter && !DEX_NAMES.includes(dexFilter)) {
      return res.status(400).json({ status: 'error', message: { error: `Unsupported DEX. Supported: ${DEX_NAMES.join(', ')}` } });
    }
    const candidates = await dexQuote(fromSymbol, toSymbol, amountIn, dexFilter);
    if (!candidates || candidates.length === 0) {
      return res.status(404).json({ status: 'error', message: { error: 'No active liquidity pool for this pair' } });
    }
    const quote = candidates[0];
    const swap = await settleDexSwap(req.user.id, fromSymbol, toSymbol, amountIn, quote);
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [
        req.user.id,
        'DEX_SWAP',
        JSON.stringify({ swapId: swap.id, dex: quote.dex, chain: quote.chain, from: fromSymbol, to: toSymbol, amountIn: String(amountIn), amountOut: String(swap.amount_out), priceImpactBps: String(swap.price_impact_bps) }),
        req.ip,
      ]
    );
    res.status(201).json({ status: 'success', data: { swap, quote } });
  } catch (err) {
    console.error('dex swap error:', err.message);
    if (err.message === 'Wallet not found' || err.message.startsWith('Insufficient')) {
      return res.status(400).json({ status: 'error', message: { error: err.message } });
    }
    res.status(500).json({ status: 'error', message: { error: 'DEX swap failed' } });
  }
});

// GET /api/v1/dex/swaps — user swap history
app.get('/api/v1/dex/swaps', auth, async (req, res) => {
  try {
    const { rows: swaps } = await query(
      `SELECT * FROM dex_swaps WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [req.user.id]
    );
    res.json({ status: 'success', data: { swaps } });
  } catch (err) {
    console.error('dex swaps error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch DEX swaps' } });
  }
});

// GET /api/v1/admin/dex/swaps — admin: cross-user swap ledger
app.get('/api/v1/admin/dex/swaps', auth, isAdmin, async (req, res) => {
  try {
    const status = String(req.query.status || '').toUpperCase();
    const params = [];
    let where = '';
    if (['COMPLETED', 'FAILED'].includes(status)) {
      where = ' WHERE s.status = $1';
      params.push(status);
    }
    const { rows } = await query(
      `SELECT s.*, u.name, u.email FROM dex_swaps s JOIN users u ON u.id = s.user_id${where}
       ORDER BY s.created_at DESC LIMIT 200`,
      params
    );
    res.json({ status: 'success', data: { swaps: rows } });
  } catch (err) {
    console.error('admin dex swaps error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch DEX swap ledger' } });
  }
});

// PUT /api/v1/admin/dex/pools/:id — admin: enable/disable a pool route
app.put('/api/v1/admin/dex/pools/:id', auth, isAdmin, async (req, res) => {
  try {
    const { enabled } = req.body || {};
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ status: 'error', message: { error: 'enabled must be a boolean' } });
    }
    const { rows: [poolRow] } = await query(
      `UPDATE dex_pools SET enabled = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [enabled, Number(req.params.id)]
    );
    if (!poolRow) {
      return res.status(404).json({ status: 'error', message: { error: 'Pool not found' } });
    }
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'DEX_POOL_TOGGLE', JSON.stringify({ poolId: poolRow.id, poolKey: poolRow.pool_key, dex: poolRow.dex, enabled }), req.ip]
    );
    res.json({ status: 'success', data: { pool: poolRow } });
  } catch (err) {
    console.error('admin dex pool toggle error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Pool toggle failed' } });
  }
});

// ── Gamified Trading Competitions & Badges (#21) ─────────────────────
const BADGE_DEFS = [
  { key: 'FIRST_TRADE', label: 'First Trade', description: 'Executed your first order', type: 'activity', test: (s) => s.orderCount >= 1 },
  { key: 'VOLUME_1K', label: 'Kilo Trader', description: 'Reached 1,000 USDT lifetime volume', type: 'volume', test: (s) => s.volumeUsdt >= 1000 },
  { key: 'VOLUME_10K', label: 'Volume Pro', description: 'Reached 10,000 USDT lifetime volume', type: 'volume', test: (s) => s.volumeUsdt >= 10000 },
  { key: 'VOLUME_100K', label: 'Whale Hunter', description: 'Reached 100,000 USDT lifetime volume', type: 'volume', test: (s) => s.volumeUsdt >= 100000 },
  { key: 'HIGH_FREQ', label: 'High Frequency', description: 'Executed 50+ orders', type: 'activity', test: (s) => s.orderCount >= 50 },
  { key: 'COMPETITION_WINNER', label: 'Tournament Champion', description: 'Won a trading competition', type: 'achievement' }
];

async function userTradingStats(userId) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS order_count,
            COALESCE(SUM(CASE WHEN status = 'FULLY_FILLED' THEN GREATEST(average_price,0) * filled_quantity ELSE 0 END), 0)::numeric(24,2) AS volume
     FROM orders WHERE user_id = $1`,
    [userId]
  );
  return { orderCount: Number(rows[0].order_count || 0), volumeUsdt: Number(rows[0].volume || 0) };
}

async function competitionVolume(userId, startAt, endAt) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(GREATEST(average_price,0) * filled_quantity), 0)::numeric(24,2) AS volume
     FROM orders
     WHERE user_id = $1 AND status = 'FULLY_FILLED' AND created_at BETWEEN $2::timestamptz AND $3::timestamptz`,
    [userId, startAt, endAt]
  );
  return Number(rows[0].volume || 0);
}

// GET /api/v1/gamification/competitions — list competitions + caller's live participation
app.get('/api/v1/gamification/competitions', auth, async (req, res) => {
  try {
    const { rows: comps } = await query(
      `SELECT * FROM competitions ORDER BY end_at DESC LIMIT 50`
    );
    const { rows: myEntries } = await query(
      `SELECT ce.*, c.name AS competition_name FROM competition_entries ce
       JOIN competitions c ON c.id = ce.competition_id WHERE ce.user_id = $1`,
      [req.user.id]
    );
    const entryByComp = new Map(myEntries.map((e) => [e.competition_id, e]));
    const competitions = await Promise.all(
      comps.map(async (c) => {
        let volume = 0;
        if (c.status === 'OPEN') volume = await competitionVolume(req.user.id, c.start_at, c.end_at);
        const entry = entryByComp.get(c.id);
        return {
          id: c.id,
          name: c.name,
          volumeTargetUsdt: Number(c.volume_target_usdt),
          prizePoolUsdt: Number(c.prize_pool_usdt),
          startAt: c.start_at,
          endAt: c.end_at,
          status: c.status,
          myVolumeUsdt: entry ? Number(entry.volume_usdt) : volume,
          joined: !!entry,
          entryPoints: entry ? entry.points : 0
        };
      })
    );
    res.json({ status: 'success', data: { competitions } });
  } catch (err) {
    console.error('gamification competitions list error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to load competitions' } });
  }
});

// POST /api/v1/gamification/competitions/:id/join — enter a competition
app.post('/api/v1/gamification/competitions/:id/join', auth, async (req, res) => {
  try {
    const compId = Number(req.params.id);
    const { rows: crows } = await query(`SELECT * FROM competitions WHERE id = $1`, [compId]);
    const comp = crows[0];
    if (!comp) return res.status(404).json({ status: 'error', message: { error: 'Competition not found' } });
    if (comp.status !== 'OPEN') return res.status(400).json({ status: 'error', message: { error: 'Competition is not open' } });
    const volume = await competitionVolume(req.user.id, comp.start_at, comp.end_at);
    const { rows: entryRows } = await query(
      `INSERT INTO competition_entries (competition_id, user_id, volume_usdt)
       VALUES ($1, $2, $3)
       ON CONFLICT (competition_id, user_id) DO UPDATE SET volume_usdt = $3, updated_at = NOW()
       RETURNING *`,
      [compId, req.user.id, volume]
    );
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'COMPETITION_JOIN', JSON.stringify({ competitionId: compId, name: comp.name, volume }), req.ip]
    );
    res.status(201).json({ status: 'success', data: { entry: entryRows[0] } });
  } catch (err) {
    console.error('competition join error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to join competition' } });
  }
});

// GET /api/v1/gamification/competitions/:id/leaderboard — live ranking by window volume
app.get('/api/v1/gamification/competitions/:id/leaderboard', auth, async (req, res) => {
  try {
    const compId = Number(req.params.id);
    const { rows: crows } = await query(`SELECT * FROM competitions WHERE id = $1`, [compId]);
    const comp = crows[0];
    if (!comp) return res.status(404).json({ status: 'error', message: { error: 'Competition not found' } });
    const { rows: board } = await query(
      `SELECT o.user_id, u.name, u.email,
              COALESCE(SUM(GREATEST(o.average_price,0) * o.filled_quantity),0)::numeric(24,2) AS volume,
              COUNT(*)::int AS fills
       FROM orders o JOIN users u ON u.id = o.user_id
       WHERE o.status = 'FULLY_FILLED'
         AND o.created_at BETWEEN $1::timestamptz AND $2::timestamptz
       GROUP BY o.user_id, u.name, u.email
       ORDER BY volume DESC
       LIMIT 50`,
      [comp.start_at, comp.end_at]
    );
    const leaderboard = board.map((r, i) => ({
      rank: i + 1,
      userId: r.user_id,
      name: r.name,
      email: r.email,
      volumeUsdt: Number(r.volume || 0),
      fills: Number(r.fills || 0)
    }));
    res.json({ status: 'success', data: { competition: { id: comp.id, name: comp.name, status: comp.status, volumeTargetUsdt: Number(comp.volume_target_usdt), prizePoolUsdt: Number(comp.prize_pool_usdt), endAt: comp.end_at }, leaderboard } });
  } catch (err) {
    console.error('competition leaderboard error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to load leaderboard' } });
  }
});

// GET /api/v1/gamification/badges — user's earned badges
app.get('/api/v1/gamification/badges', auth, async (req, res) => {
  try {
    const { rows } = await query(`SELECT badge_key, earned_at FROM user_badges WHERE user_id = $1 ORDER BY earned_at DESC`, [req.user.id]);
    const badges = rows.map((r) => {
      const def = BADGE_DEFS.find((d) => d.key === r.badge_key) || { key: r.badge_key, label: r.badge_key, description: '' };
      return { key: def.key, label: def.label, description: def.description, earnedAt: r.earned_at };
    });
    res.json({ status: 'success', data: { badges } });
  } catch (err) {
    console.error('gamification badges error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to load badges' } });
  }
});

// POST /api/v1/gamification/badges/evaluate — recompute auto badges & award any new ones
app.post('/api/v1/gamification/badges/evaluate', auth, async (req, res) => {
  try {
    const stats = await userTradingStats(req.user.id);
    const { rows: existing } = await query(`SELECT badge_key FROM user_badges WHERE user_id = $1`, [req.user.id]);
    const owned = new Set(existing.map((r) => r.badge_key));
    const newly = BADGE_DEFS.filter((d) => d.test && d.test(stats) && !owned.has(d.key)).map((d) => d.key);
    for (const key of newly) {
      await query(`INSERT INTO user_badges (user_id, badge_key) VALUES ($1, $2) ON CONFLICT (user_id, badge_key) DO NOTHING`, [req.user.id, key]);
    }
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'BADGES_EVALUATE', JSON.stringify({ stats, newly }), req.ip]
    );
    res.json({ status: 'success', data: { stats, newlyEarned: newly } });
  } catch (err) {
    console.error('badge evaluate error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to evaluate badges' } });
  }
});

// POST /api/v1/admin/gamification/competitions — admin: create a tournament
app.post('/api/v1/admin/gamification/competitions', auth, isAdmin, async (req, res) => {
  try {
    const { name, volumeTargetUsdt, prizePoolUsdt, startAt, endAt } = req.body;
    if (!name || !startAt || !endAt) return res.status(400).json({ status: 'error', message: { error: 'name, startAt and endAt are required' } });
    const { rows } = await query(
      `INSERT INTO competitions (name, volume_target_usdt, prize_pool_usdt, start_at, end_at, status, created_by, created_at, updated_at)
       VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, 'OPEN', $6, NOW(), NOW())
       ON CONFLICT (name) DO NOTHING RETURNING *`,
      [name, Number(volumeTargetUsdt || 0), Number(prizePoolUsdt || 0), startAt, endAt, req.user.id]
    );
    if (!rows[0]) return res.status(409).json({ status: 'error', message: { error: 'A competition with this name already exists' } });
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'COMPETITION_CREATE', JSON.stringify({ id: rows[0].id, name }), req.ip]
    );
    res.status(201).json({ status: 'success', data: { competition: rows[0] } });
  } catch (err) {
    console.error('admin competition create error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to create competition' } });
  }
});

// POST /api/v1/admin/gamification/competitions/:id/settle — admin: rank, award points/prizes, mark settled
app.post('/api/v1/admin/gamification/competitions/:id/settle', auth, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    const compId = Number(req.params.id);
    await client.query('BEGIN');
    const { rows: [comp] } = await client.query(
      'SELECT * FROM competitions WHERE id = $1 FOR UPDATE',
      [compId]
    );
    if (!comp) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Competition not found' } });
    }
    if (comp.status === 'SETTLED') {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: 'Competition is already settled' } });
    }

    const { rows: winners } = await client.query(
      `SELECT o.user_id, COALESCE(SUM(GREATEST(o.average_price,0)*o.filled_quantity),0)::numeric(24,2) AS volume
       FROM orders o
       WHERE o.status = 'FULLY_FILLED'
         AND o.created_at BETWEEN $1::timestamptz AND $2::timestamptz
       GROUP BY o.user_id
       ORDER BY volume DESC
       LIMIT 3`,
      [comp.start_at, comp.end_at]
    );
    const split = [0.5, 0.3, 0.2];
    const points = [100, 60, 40];
    const prizePool = Number(comp.prize_pool_usdt || 0);
    const awarded = [];
    for (let i = 0; i < winners.length; i++) {
      const win = winners[i];
      const prize = Number((prizePool * split[i]).toFixed(2));
      const rank = i + 1;
      await client.query(
        `INSERT INTO competition_entries (competition_id, user_id, volume_usdt, rank, points, status)
         VALUES ($1, $2, $3, $4, $5, 'AWARDED')
         ON CONFLICT (competition_id, user_id) DO UPDATE SET rank = $4, points = $5, status = 'AWARDED', volume_usdt = $3, updated_at = NOW()`,
        [compId, win.user_id, win.volume, rank, points[i]]
      );
      if (prize > 0) {
        await postWalletBalanceDeltaInTransaction(client, {
          userId: Number(win.user_id),
          assetCode: 'USDT',
          delta: String(prize),
          transactionRef: `competition-prize:${compId}:${win.user_id}`,
          transactionType: 'COMPETITION_PRIZE',
          description: 'Competition prize payout',
          createdBy: req.user.id,
          metadata: { competitionId: compId, rank, volumeUsdt: String(win.volume) }
        });
      }
      if (rank === 1) {
        await client.query(
          `INSERT INTO user_badges (user_id, badge_key) VALUES ($1, 'COMPETITION_WINNER') ON CONFLICT (user_id, badge_key) DO NOTHING`,
          [win.user_id]
        );
      }
      awarded.push({ rank, userId: win.user_id, volumeUsdt: Number(win.volume), prizeUsdt: prize, points: points[i] });
    }

    await client.query("UPDATE competitions SET status = 'SETTLED', updated_at = NOW() WHERE id = $1", [compId]);
    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'COMPETITION_SETTLE', JSON.stringify({ competitionId: compId, name: comp.name, awarded }), req.ip]
    );
    await client.query('COMMIT');
    return res.json({ status: 'success', data: { competition: { id: comp.id, name: comp.name, status: 'SETTLED' }, awarded } });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* preserve settlement error */ }
    console.error('admin competition settle error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to settle competition' } });
  } finally {
    client.release();
  }
});

// ── Insurance Fund & Auto-Deleveraging (Roadmap #24) ───────────────
// The insurance fund backstops perpetual-liquidation shortfalls so a
// defaulting trader's creditors are always paid in full. Admin triggers
// ADL on a specific position; any shortfall is credited to the fund, any
// surplus is returned to the user.
const INSURANCE_FUND_ID = 1;

const getFundRow = async (client) => {
  const { rows: [fund] } = await client.query(
    `SELECT * FROM insurance_fund WHERE id = $1`,
    [INSURANCE_FUND_ID]
  );
  return fund;
};

// GET /api/v1/insurance-fund — public fund snapshot
app.get('/api/v1/insurance-fund', auth, async (req, res) => {
  try {
    const { rows: [fund] } = await query(`SELECT * FROM insurance_fund WHERE id = $1`, [INSURANCE_FUND_ID]);
    if (!fund) return res.status(500).json({ status: 'error', message: { error: 'Fund not initialised' } });
    const { rows: ledger } = await query(
      `SELECT l.id, l.entry_type AS entryType, l.amount_usdt AS amountUsdt,
              l.position_id AS positionId, l.user_id AS userId,
              u.name AS userName, l.note, l.created_at AS createdAt
       FROM insurance_fund_ledger l LEFT JOIN users u ON u.id = l.user_id
       WHERE l.fund_id = $1
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT 50`,
      [INSURANCE_FUND_ID]
    );
    const { rows: liquidations } = await query(
      `SELECT p.id AS positionId, p.symbol, p.side, p.user_id AS userId, u.name AS userName,
        p.entry_price AS entryPrice, p.quantity, p.open_margin AS openMargin,
        p.realized_pnl AS realizedPnl, p.closed_at AS closedAt,
        (SELECT s.pnl FROM derivatives_settlements s
         WHERE s.position_id = p.id AND s.action IN ('liquidate','close')
         ORDER BY s.created_at DESC LIMIT 1) AS settlementPnl
       FROM derivatives_positions p
       JOIN users u ON u.id = p.user_id
       WHERE p.status = 'liquidated'
       ORDER BY p.closed_at DESC NULLS LAST, p.created_at DESC
       LIMIT 50`
    );
    res.json({
      status: 'success',
      data: {
        fund: {
          balanceUsdt: Number(fund.balance_usdt),
          totalAdlTransfersUsdt: Number(fund.total_adl_transfers_usdt),
          totalFundShortfallsUsdt: Number(fund.total_fund_shortfalls_usdt),
          totalLiquidations: Number(fund.total_liquidations),
          totalDepositsUsdt: Number(fund.total_deposits_usdt),
          totalWithdrawalsUsdt: Number(fund.total_withdrawals_usdt),
          updatedAt: fund.updated_at
        },
        ledger,
        recentLiquidations: liquidations
      }
    });
  } catch (err) {
    console.error('insurance fund snapshot error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch insurance fund' } });
  }
});

// POST /api/v1/insurance-fund/adl — admin: run ADL on a specific position
app.post('/api/v1/insurance-fund/adl', auth, isAdmin, async (req, res) => {
  const { positionId, markPrice } = req.body || {};
  const pid = Number(positionId);
  if (!Number.isInteger(pid) || pid <= 0) {
    return res.status(400).json({ status: 'error', message: { error: 'positionId (int) required' } });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [pos] } = await client.query(
      `SELECT * FROM derivatives_positions WHERE id = $1 FOR UPDATE`,
      [pid]
    );
    if (!pos) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Position not found' } });
    }
    if (pos.status !== 'open') {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: 'Position already closed' } });
    }
    const mark = Number(markPrice) || DERIV_MARK_PRICES[pos.symbol] || Number(pos.entry_price);
    const pnl = derivUnrealizedPnl(pos, mark);
    const total = Number(pos.realized_pnl) + pnl;
    const fund = await getFundRow(client);
    if (!fund) {
      await client.query('ROLLBACK');
      return res.status(500).json({ status: 'error', message: { error: 'Fund row missing — re-run migration 010' } });
    }

    let funded = 0;
    let userReceives = total + Number(pos.open_margin);
    if (userReceives < 0) {
      // ADL shortfall — cover from fund, capping at available balance
      funded = Math.min(Math.abs(userReceives), Number(fund.balance_usdt));
      const shortfallCovered = Number(funded.toFixed(4));
      userReceives = 0;
      // Record shortfall entry
      await client.query(
        `INSERT INTO insurance_fund_ledger (fund_id, entry_type, amount_usdt, position_id, user_id, admin_id, note, created_at)
         VALUES ($1,'FUND_COVERED',$2,$3,$4,$5,$6,NOW())`,
        [INSURANCE_FUND_ID, -shortfallCovered, pos.id, pos.user_id, req.user.id,
         `ADL on ${pos.symbol} position ${pos.id} @ ${mark}`]
      );
      await client.query(
        `UPDATE insurance_fund
         SET balance_usdt = $1, total_fund_shortfalls_usdt = $2, total_liquidations = $3, updated_at = NOW()
         WHERE id = $4`,
        [Number(fund.balance_usdt) - shortfallCovered,
         Number(fund.total_fund_shortfalls_usdt) + shortfallCovered,
         Number(fund.total_liquidations) + 1,
         INSURANCE_FUND_ID]
      );
    } else {
      // Surplus goes back to user account
      const { rows: [acct] } = await client.query(
        `SELECT * FROM derivatives_accounts WHERE user_id = $1 FOR UPDATE`,
        [pos.user_id]
      );
      if (acct) {
        const balances = JSON.parse(JSON.stringify(acct.balances));
        balances.USDT = Number((Number(balances.USDT || 0) + userReceives).toFixed(4));
        await client.query(
          `UPDATE derivatives_accounts SET balances = $1, updated_at = NOW() WHERE id = $2`,
          [JSON.stringify(balances), acct.id]
        );
      }
    }

    // Close position as liquidated
    await client.query(
      `UPDATE derivatives_positions SET status = 'liquidated', realized_pnl = $1, closed_at = NOW() WHERE id = $2`,
      [total, pos.id]
    );
    await client.query(
      `INSERT INTO derivatives_settlements (position_id, user_id, action, price, pnl, details)
       VALUES ($1,$2,'liquidate',$3,$4,$5)`,
      [pos.id, pos.user_id, mark, total, JSON.stringify({ adl: true, fundedByFund: funded, markPrice: mark })]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1,$2,$3,$4)`,
      [req.user.id, 'INSURANCE_FUND_ADL', JSON.stringify({ positionId: pos.id, symbol: pos.symbol, mark, pnl: total, funded }), req.ip]
    );
    await client.query('COMMIT');
    res.json({
      status: 'success',
      data: { positionId: pos.id, symbol: pos.symbol, mark, positionPnl: Number(total.toFixed(4)), fundedByInsuranceFund: funded, userReceives }
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('insurance fund ADL error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'ADL run failed' } });
  } finally {
    client.release();
  }
});

// POST /api/v1/insurance-fund/deposit — admin: top up fund from treasury
app.post('/api/v1/insurance-fund/deposit', auth, isAdmin, async (req, res) => {
  const amount = Number(req.body?.amountUsdt);
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ status: 'error', message: { error: 'Positive amountUsdt required' } });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const fund = await getFundRow(client);
    if (!fund) {
      await client.query('ROLLBACK');
      return res.status(500).json({ status: 'error', message: { error: 'Fund row missing — re-run migration 010' } });
    }
    await client.query(
      `INSERT INTO insurance_fund_ledger (fund_id, entry_type, amount_usdt, admin_id, note, created_at)
       VALUES ($1,'ADMIN_DEPOSIT',$2,$3,$4,NOW())`,
      [INSURANCE_FUND_ID, amount, req.user.id, `Admin deposit via ${req.ip ? 'api' : 'console'}`]
    );
    await client.query(
      `UPDATE insurance_fund
       SET balance_usdt = $1, total_deposits_usdt = $2, updated_at = NOW()
       WHERE id = $3`,
      [Number(fund.balance_usdt) + amount, Number(fund.total_deposits_usdt) + amount, INSURANCE_FUND_ID]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1,$2,$3,$4)`,
      [req.user.id, 'INSURANCE_FUND_DEPOSIT', JSON.stringify({ amountUsdt: amount }), req.ip]
    );
    await client.query('COMMIT');
    res.json({ status: 'success', data: { newBalance: Number((Number(fund.balance_usdt) + amount).toFixed(4)) } });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('insurance fund deposit error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Deposit failed' } });
  } finally {
    client.release();
  }
});

// POST /api/v1/insurance-fund/withdraw — admin: sweep excess back to treasury
app.post('/api/v1/insurance-fund/withdraw', auth, isAdmin, async (req, res) => {
  const amount = Number(req.body?.amountUsdt);
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ status: 'error', message: { error: 'Positive amountUsdt required' } });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const fund = await getFundRow(client);
    if (!fund) {
      await client.query('ROLLBACK');
      return res.status(500).json({ status: 'error', message: { error: 'Fund row missing — re-run migration 010' } });
    }
    if (Number(fund.balance_usdt) < amount) {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: 'Insufficient fund balance for withdrawal' } });
    }
    await client.query(
      `INSERT INTO insurance_fund_ledger (fund_id, entry_type, amount_usdt, admin_id, note, created_at)
       VALUES ($1,'ADMIN_WITHDRAWAL',$2,$3,$4,NOW())`,
      [INSURANCE_FUND_ID, -amount, req.user.id, `Admin withdrawal via ${req.ip ? 'api' : 'console'}`]
    );
    await client.query(
      `UPDATE insurance_fund
       SET balance_usdt = $1, total_withdrawals_usdt = $2, updated_at = NOW()
       WHERE id = $3`,
      [Number(fund.balance_usdt) - amount, Number(fund.total_withdrawals_usdt) + amount, INSURANCE_FUND_ID]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1,$2,$3,$4)`,
      [req.user.id, 'INSURANCE_FUND_WITHDRAW', JSON.stringify({ amountUsdt: amount }), req.ip]
    );
    await client.query('COMMIT');
    res.json({ status: 'success', data: { newBalance: Number((Number(fund.balance_usdt) - amount).toFixed(4)) } });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('insurance fund withdrawal error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Withdrawal failed' } });
  } finally {
    client.release();
  }
});

// ── Institutional Sub-Accounts (Roadmap #25) ──────────────────────
// Parent desk owned by a user + segregated child sub-accounts with RBAC roles.
// ADMIN / TREASURY roles may move funds between sub-accounts; TRADER / VIEWER may not.
// The desk owner's main wallet acts as PARENT for deposits and withdrawals.
const INST_ROLES = ['ADMIN', 'TREASURY', 'TRADER', 'VIEWER'];
const INST_MOVE_ROLES = ['ADMIN', 'TREASURY'];
const INST_MAX_SUB_ACCOUNTS = 50;

const parseJsonBalances = (raw) => {
  if (raw == null) return {};
  return typeof raw === 'object' ? raw : JSON.parse(raw || '{}');
};

const getOrCreateInstitutionalDesk = async (userId) => {
  let { rows } = await query('SELECT * FROM institutional_desks WHERE user_id = $1', [userId]);
  if (rows.length === 0) {
    const { rows: userRows } = await query('SELECT name FROM users WHERE id = $1', [userId]);
    const base = (userRows[0]?.name || 'INSTITUTIONAL').replace(/[^a-z0-9]/gi, '').slice(0, 10).toUpperCase() || 'INST';
    await query(
      'INSERT INTO institutional_desks (user_id, name, updated_at) VALUES ($1, $2, NOW())',
      [userId, `${base} DESK`]
    );
    ({ rows } = await query('SELECT * FROM institutional_desks WHERE user_id = $1', [userId]));
  }
  return rows[0];
};

const generateSubAccountCode = async () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < 10; i++) {
    let suffix = '';
    for (let j = 0; j < 6; j++) suffix += chars[Math.floor(Math.random() * chars.length)];
    const code = `SA-${suffix}`;
    const { rows } = await query('SELECT 1 FROM institutional_sub_accounts WHERE code = $1', [code]);
    if (rows.length === 0) return code;
  }
  throw new Error('Failed to generate a unique sub-account code');
};

// GET /api/v1/institutional — desk snapshot: sub-accounts, recent transfers, parent balances
app.get('/api/v1/institutional', auth, async (req, res) => {
  try {
    const desk = await getOrCreateInstitutionalDesk(req.user.id);
    const { rows: subs } = await query(
      `SELECT s.*,
              (SELECT COUNT(*) FROM institutional_transfers t
               WHERE t.from_account_id = s.id OR t.to_account_id = s.id) AS transfer_count
       FROM institutional_sub_accounts s
       WHERE s.desk_id = $1
       ORDER BY s.created_at DESC, s.id DESC`,
      [desk.id]
    );
    const { rows: transfers } = await query(
      'SELECT * FROM institutional_transfers WHERE desk_id = $1 ORDER BY created_at DESC LIMIT 50',
      [desk.id]
    );
    const { rows: walletRows } = await query('SELECT balances FROM wallets WHERE user_id = $1', [req.user.id]);
    const parentBalances = walletRows.length ? parseJsonBalances(walletRows[0].balances) : {};
    res.json({
      status: 'success',
      data: {
        desk: {
          id: desk.id,
          name: desk.name,
          status: desk.status,
          totalSubAccounts: Number(desk.total_sub_accounts),
          createdAt: desk.created_at,
          updatedAt: desk.updated_at
        },
        subAccounts: subs.map((s) => ({
          id: s.id,
          code: s.code,
          label: s.label,
          role: s.role,
          balances: parseJsonBalances(s.balances),
          status: s.status,
          totalDeposited: s.total_deposited,
          totalWithdrawn: s.total_withdrawn,
          transferCount: s.transfer_count,
          createdAt: s.created_at
        })),
        transfers: transfers.map((t) => ({
          id: t.id,
          action: t.from_code === 'PARENT' ? 'DEPOSIT' : t.to_code === 'PARENT' ? 'WITHDRAWAL' : 'BETWEEN',
          fromCode: t.from_code,
          toCode: t.to_code,
          coin: t.coin,
          amount: t.amount,
          note: t.note,
          actingAs: t.acting_as_code,
          status: t.status,
          createdAt: t.created_at
        })),
        parentBalances
      }
    });
  } catch (err) {
    console.error('institutional snapshot error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to load institutional desk' } });
  }
});

// POST /api/v1/institutional/sub-accounts — create a segregated child account
app.post('/api/v1/institutional/sub-accounts', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const { label, role } = req.body;
    if (!INST_ROLES.includes(role)) {
      return res.status(400).json({
        status: 'error',
        message: { error: `role must be one of ${INST_ROLES.join(', ')}` }
      });
    }
    const desk = await getOrCreateInstitutionalDesk(req.user.id);
    await client.query('BEGIN');
    const { rows: deskRows } = await client.query(
      'SELECT * FROM institutional_desks WHERE id = $1 FOR UPDATE',
      [desk.id]
    );
    const deskRow = deskRows[0];
    if (!deskRow) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Institutional desk not found' } });
    }
    if (deskRow.status === 'SUSPENDED') {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: 'Desk is suspended' } });
    }
    const { rows: countRows } = await client.query(
      'SELECT COUNT(*) AS n FROM institutional_sub_accounts WHERE desk_id = $1',
      [desk.id]
    );
    if (Number(countRows[0].n) >= INST_MAX_SUB_ACCOUNTS) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        status: 'error',
        message: { error: `Desk limit reached (${INST_MAX_SUB_ACCOUNTS} sub-accounts)` }
      });
    }
    const code = await generateSubAccountCode();
    const cleanLabel = String(label || '').trim().slice(0, 120) || code;
    const { rows: [created] } = await client.query(
      `INSERT INTO institutional_sub_accounts (desk_id, code, label, role, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       RETURNING *`,
      [desk.id, code, cleanLabel, role]
    );
    await client.query(
      'UPDATE institutional_desks SET total_sub_accounts = $1, updated_at = NOW() WHERE id = $2',
      [Number(deskRow.total_sub_accounts) + 1, desk.id]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'INSTITUTIONAL_SUB_ACCOUNT_CREATE', JSON.stringify({ subAccountId: created.id, code, role }), req.ip]
    );
    await client.query('COMMIT');
    res.status(201).json({
      status: 'success',
      data: { subAccount: { id: created.id, code: created.code, label: created.label, role: created.role, status: created.status } }
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('institutional sub-account create error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to create sub-account' } });
  } finally {
    client.release();
  }
});

// POST /api/v1/institutional/sub-accounts/:id/status — desk owner freezes / unfreezes
app.post('/api/v1/institutional/sub-accounts/:id/status', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const { status: newStatus } = req.body;
    if (!['ACTIVE', 'FROZEN'].includes(newStatus)) {
      return res.status(400).json({ status: 'error', message: { error: "status must be 'ACTIVE' or 'FROZEN'" } });
    }
    const desk = await getOrCreateInstitutionalDesk(req.user.id);
    await client.query('BEGIN');
    const { rows: [sub] } = await client.query(
      `SELECT * FROM institutional_sub_accounts
       WHERE id = $1 AND desk_id = $2 FOR UPDATE`,
      [req.params.id, desk.id]
    );
    if (!sub) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Sub-account not found' } });
    }
    await client.query(
      'UPDATE institutional_sub_accounts SET status = $1, updated_at = NOW() WHERE id = $2',
      [newStatus, sub.id]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'INSTITUTIONAL_SUB_ACCOUNT_STATUS', JSON.stringify({ subAccountId: sub.id, code: sub.code, status: newStatus }), req.ip]
    );
    await client.query('COMMIT');
    res.json({ status: 'success', data: { subAccount: { id: sub.id, code: sub.code, status: newStatus } } });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('institutional sub-account status error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to update sub-account status' } });
  } finally {
    client.release();
  }
});

// POST /api/v1/institutional/transfer — move funds PARENT <-> sub-account or between sub-accounts
app.post('/api/v1/institutional/transfer', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const { action, coin, amount, fromId, toId, note } = req.body;
    if (!['DEPOSIT', 'WITHDRAWAL', 'BETWEEN'].includes(action)) {
      return res.status(400).json({
        status: 'error',
        message: { error: "action must be 'DEPOSIT', 'WITHDRAWAL' or 'BETWEEN'" }
      });
    }
    const normalizedCoin = String(coin || '').toUpperCase();
    if (!normalizedCoin || !amount || Number(amount) <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'coin and a positive amount are required' } });
    }
    const amt = Number(amount).toFixed(8);
    const desk = await getOrCreateInstitutionalDesk(req.user.id);
    await client.query('BEGIN');
    const { rows: deskRows } = await client.query(
      'SELECT * FROM institutional_desks WHERE id = $1 FOR UPDATE',
      [desk.id]
    );
    const deskRow = deskRows[0];
    if (!deskRow || deskRow.status === 'SUSPENDED') {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: 'Institutional desk is suspended' } });
    }

    const lockSub = async (id) => {
      const { rows: [row] } = await client.query(
        `SELECT * FROM institutional_sub_accounts WHERE id = $1 AND desk_id = $2 FOR UPDATE`,
        [id, desk.id]
      );
      return row;
    };
    const lockParentWallet = async () => {
      let { rows: [wallet] } = await client.query(
        'SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE',
        [req.user.id]
      );
      if (!wallet) {
        await client.query(
          "INSERT INTO wallets (user_id, balances, updated_at) VALUES ($1, '{}'::jsonb, NOW()) ON CONFLICT (user_id) DO NOTHING",
          [req.user.id]
        );
        ({ rows: [wallet] } = await client.query(
          'SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE',
          [req.user.id]
        ));
      }
      return wallet;
    };

    let fromCode = null;
    let toCode = null;
    let actingAs = null;
    let parentWalletOpeningBalance = null;
    let ledgerSourceSub = null;
    let ledgerTargetSub = null;

    if (action === 'DEPOSIT') {
      const sub = await lockSub(toId);
      if (!sub) {
        await client.query('ROLLBACK');
        return res.status(404).json({ status: 'error', message: { error: 'Target sub-account not found' } });
      }
      if (sub.status === 'FROZEN') {
        await client.query('ROLLBACK');
        return res.status(400).json({ status: 'error', message: { error: 'Cannot deposit into a frozen sub-account' } });
      }
      const wallet = await lockParentWallet();
      const walletBalances = parseJsonBalances(wallet.balances);
      const parentHave = Number(walletBalances[normalizedCoin] || 0);
      parentWalletOpeningBalance = String(walletBalances[normalizedCoin] || '0');
      const subBalances = parseJsonBalances(sub.balances);
      ledgerTargetSub = { id: sub.id, openingBalance: String(subBalances[normalizedCoin] || '0') };
      if (parentHave < Number(amt)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ status: 'error', message: { error: 'Insufficient parent wallet balance' } });
      }
      await client.query('UPDATE wallets SET balances = $1, updated_at = NOW() WHERE user_id = $2', [
        JSON.stringify({ ...walletBalances, [normalizedCoin]: Number((parentHave - Number(amt)).toFixed(8)) }),
        req.user.id
      ]);
      await client.query(
        `UPDATE institutional_sub_accounts
         SET balances = $1, total_deposited = total_deposited + $2, updated_at = NOW()
         WHERE id = $3`,
        [JSON.stringify({ ...subBalances, [normalizedCoin]: Number((Number(subBalances[normalizedCoin] || 0) + Number(amt)).toFixed(8)) }), amt, sub.id]
      );
      fromCode = 'PARENT';
      toCode = sub.code;
    } else if (action === 'WITHDRAWAL') {
      const sub = await lockSub(fromId);
      if (!sub) {
        await client.query('ROLLBACK');
        return res.status(404).json({ status: 'error', message: { error: 'Source sub-account not found' } });
      }
      if (sub.status === 'FROZEN') {
        await client.query('ROLLBACK');
        return res.status(400).json({ status: 'error', message: { error: 'Cannot withdraw from a frozen sub-account' } });
      }
      const subBalances = parseJsonBalances(sub.balances);
      const subHas = Number(subBalances[normalizedCoin] || 0);
      ledgerSourceSub = { id: sub.id, openingBalance: String(subBalances[normalizedCoin] || '0') };
      if (subHas < Number(amt)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ status: 'error', message: { error: 'Insufficient sub-account balance' } });
      }
      const wallet = await lockParentWallet();
      const walletBalances = parseJsonBalances(wallet.balances);
      parentWalletOpeningBalance = String(walletBalances[normalizedCoin] || '0');
      await client.query('UPDATE wallets SET balances = $1, updated_at = NOW() WHERE user_id = $2', [
        JSON.stringify({ ...walletBalances, [normalizedCoin]: Number((Number(walletBalances[normalizedCoin] || 0) + Number(amt)).toFixed(8)) }),
        req.user.id
      ]);
      await client.query(
        `UPDATE institutional_sub_accounts
         SET balances = $1, total_withdrawn = total_withdrawn + $2, updated_at = NOW()
         WHERE id = $3`,
        [JSON.stringify({ ...subBalances, [normalizedCoin]: Number((subHas - Number(amt)).toFixed(8)) }), amt, sub.id]
      );
      fromCode = sub.code;
      toCode = 'PARENT';
    } else {
      // BETWEEN sub-accounts
      if (!fromId || !toId || Number(fromId) === Number(toId)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ status: 'error', message: { error: 'BETWEEN transfers need two different sub-accounts' } });
      }
      const [src, dst] = await Promise.all([lockSub(fromId), lockSub(toId)]);
      if (!src || !dst) {
        await client.query('ROLLBACK');
        return res.status(404).json({ status: 'error', message: { error: 'Sub-account not found' } });
      }
      if (!INST_MOVE_ROLES.includes(src.role)) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          status: 'error',
          message: { error: `Sub-account role ${src.role} cannot move funds (requires ADMIN or TREASURY)` }
        });
      }
      if (src.status === 'FROZEN') {
        await client.query('ROLLBACK');
        return res.status(400).json({ status: 'error', message: { error: 'Source sub-account is frozen' } });
      }
      if (dst.status === 'FROZEN') {
        await client.query('ROLLBACK');
        return res.status(400).json({ status: 'error', message: { error: 'Target sub-account is frozen' } });
      }
      const srcBalances = parseJsonBalances(src.balances);
      ledgerSourceSub = { id: src.id, openingBalance: String(srcBalances[normalizedCoin] || '0') };
      ledgerTargetSub = { id: dst.id, openingBalance: String(parseJsonBalances(dst.balances)[normalizedCoin] || '0') };
      const srcHas = Number(srcBalances[normalizedCoin] || 0);
      if (srcHas < Number(amt)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ status: 'error', message: { error: 'Insufficient sub-account balance' } });
      }
      const dstBalances = parseJsonBalances(dst.balances);
      await client.query(
        'UPDATE institutional_sub_accounts SET balances = $1, updated_at = NOW() WHERE id = $2',
        [JSON.stringify({ ...srcBalances, [normalizedCoin]: Number((srcHas - Number(amt)).toFixed(8)) }), src.id]
      );
      await client.query(
        'UPDATE institutional_sub_accounts SET balances = $1, updated_at = NOW() WHERE id = $2',
        [JSON.stringify({ ...dstBalances, [normalizedCoin]: Number((Number(dstBalances[normalizedCoin] || 0) + Number(amt)).toFixed(8)) }), dst.id]
      );
      fromCode = src.code;
      toCode = dst.code;
      actingAs = src.code;
    }


    // Post one balanced ledger transaction for the institutional movement.
    const ledgerEntries = [];
    if (action === 'DEPOSIT' || action === 'WITHDRAWAL') {
      const parentAccount = await ensureUserLedgerAccount(client, {
        userId: req.user.id,
        assetCode: normalizedCoin,
        openingBalance: parentWalletOpeningBalance,
        createdBy: req.user.id
      });
      const { rows: [parentLedgerBalance] } = await client.query(
        `SELECT COALESCE(SUM(CASE WHEN e.entry_side = 'CREDIT' THEN e.amount ELSE -e.amount END), 0)::text AS balance
         FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.ledger_account_id
         WHERE a.id = $1 AND e.asset_code = $2`,
        [parentAccount.id, normalizedCoin]
      );
      if (ledgerInternals.toAtomicUnits(String(parentLedgerBalance.balance)) !== ledgerInternals.toAtomicUnits(parentWalletOpeningBalance)) {
        throw new Error('Parent wallet/ledger mismatch; reconcile before institutional transfer');
      }
      const sub = action === 'DEPOSIT' ? ledgerTargetSub : ledgerSourceSub;
      const subAccount = await ensureInstitutionalSubAccountLedgerAccount(client, {
        deskId: desk.id,
        subAccountId: sub.id,
        assetCode: normalizedCoin,
        openingBalance: sub.openingBalance,
        createdBy: req.user.id
      });
      ledgerEntries.push(
        action === 'DEPOSIT'
          ? { accountId: parentAccount.id, side: 'DEBIT', assetCode: normalizedCoin, amount: amt }
          : { accountId: subAccount.id, side: 'DEBIT', assetCode: normalizedCoin, amount: amt },
        action === 'DEPOSIT'
          ? { accountId: subAccount.id, side: 'CREDIT', assetCode: normalizedCoin, amount: amt }
          : { accountId: parentAccount.id, side: 'CREDIT', assetCode: normalizedCoin, amount: amt }
      );
    } else {
      const srcAccount = await ensureInstitutionalSubAccountLedgerAccount(client, {
        deskId: desk.id, subAccountId: ledgerSourceSub.id, assetCode: normalizedCoin,
        openingBalance: ledgerSourceSub.openingBalance, createdBy: req.user.id
      });
      const dstAccount = await ensureInstitutionalSubAccountLedgerAccount(client, {
        deskId: desk.id, subAccountId: ledgerTargetSub.id, assetCode: normalizedCoin,
        openingBalance: ledgerTargetSub.openingBalance, createdBy: req.user.id
      });
      ledgerEntries.push(
        { accountId: srcAccount.id, side: 'DEBIT', assetCode: normalizedCoin, amount: amt },
        { accountId: dstAccount.id, side: 'CREDIT', assetCode: normalizedCoin, amount: amt }
      );
    }
    await postLedgerTransactionInTransaction(client, {
      transactionRef: `institutional-transfer:${desk.id}:${crypto.randomUUID()}`,
      transactionType: 'INSTITUTIONAL_TRANSFER',
      scope: `ledger:institutional-transfer:${desk.id}`,
      idempotencyKey: `institutional-transfer:${desk.id}:${crypto.randomUUID()}`,
      description: `Institutional ${action.toLowerCase()} transfer`,
      createdBy: req.user.id,
      metadata: { deskId: desk.id, action, coin: normalizedCoin, amount: amt, fromCode, toCode },
      entries: ledgerEntries
    });

    const { rows: [xfer] } = await client.query(
      `INSERT INTO institutional_transfers
       (desk_id, from_account_id, from_code, to_account_id, to_code, desk_owner_id, acting_as_code, coin, amount, note, status, created_at)
       VALUES
       ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'COMPLETED', NOW())
       RETURNING id`,
      [
        desk.id,
        action === 'DEPOSIT' ? null : fromId,
        fromCode,
        action === 'WITHDRAWAL' ? null : toId,
        toCode,
        req.user.id,
        actingAs,
        normalizedCoin,
        amt,
        String(note || '').trim().slice(0, 300) || null
      ]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [
        req.user.id,
        'INSTITUTIONAL_TRANSFER',
        JSON.stringify({ action, coin: normalizedCoin, amount: amt, fromCode, toCode, transferId: xfer.id }),
        req.ip
      ]
    );
    await client.query('COMMIT');
    res.json({
      status: 'success',
      data: { transferId: xfer.id, action, coin: normalizedCoin, amount: amt, fromCode, toCode }
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('institutional transfer error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Transfer failed' } });
  } finally {
    client.release();
  }
});

// POST /api/v1/admin/affiliate/payouts/sweep — admin: automated payout pipeline for all eligible affiliates
app.post('/api/v1/admin/affiliate/payouts/sweep', auth, isAdmin, async (req, res) => {
  try {
    const { rows: candidates } = await query(
      `SELECT user_id, pending_earnings_usdt FROM referral_profiles WHERE pending_earnings_usdt >= $1`,
      [AFFILIATE_PAYOUT_MIN_USDT]
    );
    let swept = 0;
    for (const c of candidates) {
      const result = await processAffiliatePayouts(Number(c.user_id));
      if (result.paidUsdt > 0) swept += 1;
    }
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'AFFILIATE_PAYOUT_SWEEP', JSON.stringify({ candidates: candidates.length, swept }), req.ip]
    );
    res.status(200).json({
      status: 'success',
      data: { eligible: candidates.length, swept, minPayoutUsdt: AFFILIATE_PAYOUT_MIN_USDT }
    });
  } catch (err) {
    console.error('affiliate payout sweep error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Payout sweep failed' } });
  }
});

// GET /api/v1/admin/affiliate/ledger — admin: cross-user commission ledger
app.get('/api/v1/admin/affiliate/ledger', auth, isAdmin, async (req, res) => {
  try {
    const { limit = 200, status } = req.query;
    const safeLimit = Math.min(Math.max(1, Number(limit) || 200), 1000);
    const where = status ? `AND c.status = $2` : '';
    const params = [safeLimit];
    if (where) params.push(status);
    const { rows } = await query(
      `SELECT c.*, u.name AS referrer_name, t.name AS trader_name
       FROM affiliate_commissions c
       JOIN users u ON u.id = c.referrer_id
       JOIN users t ON t.id = c.trader_id
       WHERE 1 = 1 ${where}
       ORDER BY c.created_at DESC LIMIT $1`,
      params
    );
    const { rows: profiles } = await query(
      `SELECT p.*, u.name, u.email, (SELECT COUNT(*) FROM users r WHERE r.referred_by = p.user_id) AS active_referees
       FROM referral_profiles p JOIN users u ON u.id = p.user_id
       ORDER BY p.total_referral_volume_usdt DESC LIMIT 200`
    );
    res.status(200).json({ status: 'success', data: { commissions: rows, profiles } });
  } catch (err) {
    console.error('affiliate ledger error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch affiliate ledger' } });
  }
});

// GET /api/v1/admin/users — list all users (paginated, filterable)
app.get('/api/v1/admin/users', auth, isAdmin, async (req, res) => {
  try {
    const { page = 1, limit = 20, role, kyc_level, is_active } = req.query;
    const offset = (Number(page) - 1) * Number(limit);
    const params = [];
    let q = `SELECT id, name, email, role, kyc_level, kyc_status, referral_code, referred_by, is_active, created_at FROM users WHERE 1=1`;

    if (role) {
      params.push(role);
      q += ` AND role = $${params.length}`;
    }
    if (kyc_level) {
      params.push(kyc_level);
      q += ` AND kyc_level = $${params.length}`;
    }
    if (is_active !== undefined) {
      params.push(is_active === 'true');
      q += ` AND is_active = $${params.length}`;
    }

    q += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(Number(limit), offset);

    const { rows, rowCount } = await query(q, params);

    const countParams = [];
    let countQ = `SELECT COUNT(*)::int AS total FROM users WHERE 1=1`;
    if (role) {
      countParams.push(role);
      countQ += ` AND role = $${countParams.length}`;
    }
    if (kyc_level) {
      countParams.push(kyc_level);
      countQ += ` AND kyc_level = $${countParams.length}`;
    }
    if (is_active !== undefined) {
      countParams.push(is_active === 'true');
      countQ += ` AND is_active = $${countParams.length}`;
    }

    const { rows: [countRow] } = await query(countQ, countParams);

    return res.status(200).json({
      status: 'success',
      data: { users: rows, total: countRow.total, page: Number(page), limit: Number(limit) },
    });
  } catch (err) {
    console.error('admin users error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch users' } });
  }
});

// GET /api/v1/admin/users/:id — get a single user with wallet & stakes
app.get('/api/v1/admin/users/:id', auth, isAdmin, async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const { rows: [user] } = await query(
      `SELECT id, name, email, role, kyc_level, kyc_status, referral_code, referred_by, is_active, created_at, updated_at
       FROM users WHERE id = $1`,
      [userId]
    );
    if (!user) {
      return res.status(404).json({ status: 'error', message: { error: 'User not found' } });
    }

    const { rows: [wallet] } = await query(
      `SELECT id, balances, total_deposited, total_withdrawn, updated_at FROM wallets WHERE user_id = $1`,
      [userId]
    );

    const { rows: stakes } = await query(
      `SELECT id, coin, type, amount, apy, locked_until, accumulated_reward, status, created_at FROM user_stakes WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );

    return res.status(200).json({
      status: 'success',
      data: { user, wallet, stakes },
    });
  } catch (err) {
    console.error('admin user detail error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch user' } });
  }
});

// GET /api/v1/admin/kyc — list KYC submissions for review
app.get('/api/v1/admin/kyc', auth, isAdmin, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, name, email, kyc_level, kyc_status, created_at, updated_at
       FROM users WHERE kyc_level IN ('pending', 'verified', 'rejected')
       ORDER BY updated_at DESC`
    );
    return res.status(200).json({ status: 'success', data: { kyc: rows } });
  } catch (err) {
    console.error('admin kyc error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch KYC submissions' } });
  }
});

// PUT /api/v1/admin/kyc/:id/approve — approve a user's KYC
app.put('/api/v1/admin/kyc/:id/approve', auth, isAdmin, async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const { rows: [user] } = await query(`SELECT id FROM users WHERE id = $1`, [userId]);
    if (!user) {
      return res.status(404).json({ status: 'error', message: { error: 'User not found' } });
    }

    await query(
      `UPDATE users SET kyc_level = 'verified', kyc_status = jsonb_build_object('reviewed_by', $1, 'reviewed_at', NOW(), 'decision', 'approved') WHERE id = $2`,
      [req.user.id, userId]
    );

    await query(
      `INSERT INTO audit_logs (user_id, action, details, created_at) VALUES ($1, 'KYC_APPROVED', $2, NOW())`,
      [userId, JSON.stringify({ reviewed_by: req.user.id })]
    );

    return res.status(200).json({ status: 'success', message: { message: 'KYC approved' } });
  } catch (err) {
    console.error('admin kyc approve error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to approve KYC' } });
  }
});

// PUT /api/v1/admin/kyc/:id/reject — reject a user's KYC
app.put('/api/v1/admin/kyc/:id/reject', auth, isAdmin, async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const { rows: [user] } = await query(`SELECT id FROM users WHERE id = $1`, [userId]);
    if (!user) {
      return res.status(404).json({ status: 'error', message: { error: 'User not found' } });
    }

    await query(
      `UPDATE users SET kyc_level = 'rejected', kyc_status = jsonb_build_object('reviewed_by', $1, 'reviewed_at', NOW(), 'decision', 'rejected') WHERE id = $2`,
      [req.user.id, userId]
    );

    await query(
      `INSERT INTO audit_logs (user_id, action, details, created_at) VALUES ($1, 'KYC_REJECTED', $2, NOW())`,
      [userId, JSON.stringify({ reviewed_by: req.user.id })]
    );

    return res.status(200).json({ status: 'success', message: { message: 'KYC rejected' } });
  } catch (err) {
    console.error('admin kyc reject error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to reject KYC' } });
  }
});

// GET /api/v1/admin/deposits — list all deposits (admin view)
app.get('/api/v1/admin/deposits', auth, isAdmin, async (req, res) => {
  try {
    const { status: statusQuery } = req.query;
    let q = `SELECT t.id, t.user_id, u.email, t.coin, t.amount, t.fee, t.address, t.txid, t.status, t.created_at
             FROM transactions t JOIN users u ON u.id = t.user_id WHERE t.type = 'DEPOSIT'`;
    const params = [];
    if (statusQuery) {
      params.push(statusQuery);
      q += ` AND t.status = $${params.length}`;
    }
    q += ` ORDER BY t.created_at DESC`;
    const { rows } = await query(q, params);
    return res.status(200).json({ status: 'success', data: { deposits: rows } });
  } catch (err) {
    console.error('admin deposits error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch deposits' } });
  }
});

// PUT /api/v1/admin/deposits/:id — approve or reject a deposit
app.put('/api/v1/admin/deposits/:id', auth, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    const depositId = Number(req.params.id);
    const { status: newStatus } = req.body;
    if (!newStatus || !['COMPLETED', 'REJECTED'].includes(newStatus)) {
      return res.status(400).json({ status: 'error', message: { error: "status must be 'COMPLETED' or 'REJECTED'" } });
    }

    await client.query('BEGIN');

    const { rows: [deposit] } = await client.query(
      `SELECT * FROM transactions WHERE id = $1 AND type = 'DEPOSIT' FOR UPDATE`,
      [depositId]
    );
    if (!deposit) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Deposit not found' } });
    }
    if (deposit.status !== 'PENDING') {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: 'Deposit already processed' } });
    }

    let depositAssetLimit = 0;
    if (newStatus === 'COMPLETED') {
      const { rows: [tierPolicy] } = await client.query(
        `SELECT u.compliance_tier, p.max_asset_values, p.is_enabled, p.policy_version
         FROM users u
         LEFT JOIN kyc_tier_policies p ON p.tier = u.compliance_tier
         WHERE u.id = $1 FOR UPDATE OF u`,
        [deposit.user_id]
      );
      depositAssetLimit = Number(tierPolicy?.max_asset_values?.[deposit.coin] || 0);
      if (!tierPolicy?.is_enabled || !Number.isFinite(depositAssetLimit) || depositAssetLimit <= 0) {
        await client.query('ROLLBACK');
        return res.status(403).json({ status: 'error', message: { error: `Deposits for ${deposit.coin} are not enabled by the user's compliance tier policy` } });
      }
    }

    await client.query(
      `UPDATE transactions SET status = $1, updated_at = NOW() WHERE id = $2`,
      [newStatus, depositId]
    );

    if (newStatus === 'COMPLETED') {
      const { rows: [wallet] } = await client.query(
        `SELECT *,
                COALESCE((balances->>$2)::numeric, 0)::text AS asset_balance,
                COALESCE((balances->>$2)::numeric, 0) + $3::numeric > $4::numeric AS exceeds_asset_limit
         FROM wallets WHERE user_id = $1 FOR UPDATE`,
        [deposit.user_id, deposit.coin, String(deposit.amount), depositAssetLimit]
      );
      if (!wallet) {
        await client.query('ROLLBACK');
        return res.status(404).json({ status: 'error', message: { error: 'Wallet not found' } });
      }
      if (wallet.exceeds_asset_limit) {
        await client.query('ROLLBACK');
        return res.status(403).json({ status: 'error', message: { error: `Deposit would exceed the configured ${deposit.coin} asset limit` } });
      }
      const userLedgerAccount = await ensureUserLedgerAccount(client, {
        userId: deposit.user_id,
        assetCode: deposit.coin,
        openingBalance: String(wallet.asset_balance ?? '0'),
        createdBy: req.user.id
      });
      const platformAssetAccount = await ensureLedgerAccount(client, {
        accountCode: 'platform:asset',
        assetCode: deposit.coin,
        accountType: 'PLATFORM_ASSET',
        metadata: { accountPurpose: 'platform-asset-balance' }
      });

      await client.query(
        `UPDATE wallets
         SET balances = jsonb_set(
           COALESCE(balances, '{}'::jsonb),
           ARRAY[$1],
           to_jsonb(COALESCE(NULLIF(balances->>$1, '')::numeric, 0) + $2::numeric),
           TRUE
         ),
         total_deposited = total_deposited + $2::numeric,
         updated_at = NOW()
         WHERE user_id = $3`,
        [deposit.coin, String(deposit.amount), deposit.user_id]
      );

      await postLedgerTransactionInTransaction(client, {
        transactionRef: `deposit:${depositId}`,
        transactionType: 'DEPOSIT_CREDIT',
        scope: 'ledger:deposit',
        idempotencyKey: `deposit:${depositId}`,
        description: 'Admin-approved external deposit',
        createdBy: req.user.id,
        actorType: 'ADMIN',
        metadata: { depositId, userId: deposit.user_id, assetCode: deposit.coin },
        entries: [
          { accountId: platformAssetAccount.id, side: 'DEBIT', assetCode: deposit.coin, amount: String(deposit.amount) },
          { accountId: userLedgerAccount.id, side: 'CREDIT', assetCode: deposit.coin, amount: String(deposit.amount) }
        ]
      });
    }

    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, created_at) VALUES ($1, 'DEPOSIT_REVIEWED', $2, NOW())`,
      [deposit.user_id, JSON.stringify({ deposit_id: depositId, decision: newStatus, reviewed_by: req.user.id })]
    );

    await client.query('COMMIT');
    return res.status(200).json({ status: 'success', message: { message: `Deposit ${newStatus.toLowerCase()}` } });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    console.error('admin deposit review error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to review deposit' } });
  } finally {
    client.release();
  }
});

// GET /api/v1/admin/withdrawals — list all withdrawals (admin view)
app.get('/api/v1/admin/withdrawals', auth, isAdmin, async (req, res) => {
  try {
    const { status: statusQuery } = req.query;
    let q = `SELECT t.id, t.user_id, u.email, t.coin, t.amount, t.fee, t.address, t.txid, t.status, t.created_at
             FROM transactions t JOIN users u ON u.id = t.user_id WHERE t.type = 'WITHDRAWAL'`;
    const params = [];
    if (statusQuery) {
      params.push(statusQuery);
      q += ` AND t.status = $${params.length}`;
    }
    q += ` ORDER BY t.created_at DESC`;
    const { rows } = await query(q, params);
    return res.status(200).json({ status: 'success', data: { withdrawals: rows } });
  } catch (err) {
    console.error('admin withdrawals error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch withdrawals' } });
  }
});

// PUT /api/v1/admin/withdrawals/:id — approve or reject a withdrawal
app.put('/api/v1/admin/withdrawals/:id', auth, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    const withdrawalId = Number(req.params.id);
    const { status: newStatus, txid } = req.body || {};
    if (!Number.isSafeInteger(withdrawalId) || withdrawalId <= 0
      || !['COMPLETED', 'REJECTED'].includes(newStatus)) {
      return res.status(400).json({ status: 'error', message: { error: "A valid withdrawal id and status 'COMPLETED' or 'REJECTED' are required" } });
    }
    if (newStatus === 'COMPLETED' && (!txid || typeof txid !== 'string' || txid.trim().length < 10 || txid.trim().length > 255)) {
      return res.status(400).json({ status: 'error', message: { error: 'A valid external transaction id is required to complete a withdrawal' } });
    }

    await client.query('BEGIN');
    const { rows: [withdrawal] } = await client.query(
      `SELECT * FROM transactions WHERE id = $1 AND type = 'WITHDRAWAL' FOR UPDATE`,
      [withdrawalId]
    );
    if (!withdrawal || withdrawal.status !== 'PENDING') {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Pending withdrawal not found' } });
    }
    if (withdrawal.available_at && new Date(withdrawal.available_at) > new Date()) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        status: 'error',
        message: { error: 'Withdrawal timelock has not elapsed', available_at: withdrawal.available_at }
      });
    }

    const fundsReserved = withdrawal.metadata?.funds_reserved === true;
    if (!fundsReserved) {
      await client.query('ROLLBACK');
      return res.status(409).json({ status: 'error', message: { error: 'Withdrawal has no recorded funds reservation and cannot be settled or refunded automatically' } });
    }

    const { rows: [wallet] } = await client.query(
      `SELECT *, COALESCE((balances->>$2)::numeric, 0)::text AS asset_balance FROM wallets WHERE user_id = $1 FOR UPDATE`,
      [withdrawal.user_id, withdrawal.coin]
    );
    if (!wallet) {
      await client.query('ROLLBACK');
      return res.status(409).json({ status: 'error', message: { error: 'Wallet not found for reserved withdrawal' } });
    }
    const userLedgerAccount = await ensureUserLedgerAccount(client, {
      userId: withdrawal.user_id,
      assetCode: withdrawal.coin,
      openingBalance: String(wallet.asset_balance ?? '0'),
      createdBy: req.user.id
    });
    const withdrawalClearingAccount = await ensureLedgerAccount(client, {
      accountCode: 'platform:withdrawal-clearing',
      assetCode: withdrawal.coin,
      accountType: 'CLEARING',
      metadata: { accountPurpose: 'pending-withdrawal-reservations' }
    });

    const { rows: [clearingBalance] } = await client.query(
      `SELECT COALESCE(SUM(CASE WHEN e.entry_side = 'CREDIT' THEN e.amount ELSE -e.amount END), 0) >= $3::numeric AS sufficient
       FROM ledger_entries e
       JOIN ledger_transactions t ON t.id = e.ledger_transaction_id
       WHERE e.ledger_account_id = $1
         AND t.transaction_type = 'WITHDRAWAL_RESERVE'
         AND t.status = 'POSTED'
         AND t.metadata->>'withdrawalId' = $2`,
      [withdrawalClearingAccount.id, String(withdrawalId), String(withdrawal.amount)]
    );
    if (!clearingBalance?.sufficient) {
      await client.query('ROLLBACK');
      return res.status(409).json({ status: 'error', message: { error: 'Ledger clearing balance does not cover this withdrawal reservation' } });
    }

    if (newStatus === 'COMPLETED') {
      const platformAssetAccount = await ensureLedgerAccount(client, {
        accountCode: 'platform:asset',
        assetCode: withdrawal.coin,
        accountType: 'PLATFORM_ASSET',
        metadata: { accountPurpose: 'platform-asset-balance' }
      });
      const { rows: [assetBalance] } = await client.query(
        `SELECT COALESCE(SUM(CASE WHEN entry_side = 'DEBIT' THEN amount ELSE -amount END), 0) >= $2::numeric AS sufficient
         FROM ledger_entries WHERE ledger_account_id = $1`,
        [platformAssetAccount.id, String(withdrawal.amount)]
      );
      if (!assetBalance?.sufficient) {
        await client.query('ROLLBACK');
        return res.status(409).json({ status: 'error', message: { error: 'Platform asset ledger balance does not cover this withdrawal settlement' } });
      }

      await postLedgerTransactionInTransaction(client, {
        transactionRef: `withdrawal-complete:${withdrawalId}`,
        transactionType: 'WITHDRAWAL_SETTLEMENT',
        scope: 'ledger:withdrawal-settlement',
        idempotencyKey: `withdrawal-complete:${withdrawalId}`,
        description: 'Settle a reserved external withdrawal',
        createdBy: req.user.id,
        actorType: 'ADMIN',
        metadata: { withdrawalId, userId: withdrawal.user_id, txid: txid.trim() },
        entries: [
          { accountId: withdrawalClearingAccount.id, side: 'DEBIT', assetCode: withdrawal.coin, amount: String(withdrawal.amount) },
          { accountId: platformAssetAccount.id, side: 'CREDIT', assetCode: withdrawal.coin, amount: String(withdrawal.amount) }
        ]
      });
    } else {
      await client.query(
        `UPDATE wallets
         SET balances = jsonb_set(
           COALESCE(balances, '{}'::jsonb),
           ARRAY[$1],
           to_jsonb(COALESCE(NULLIF(balances->>$1, '')::numeric, 0) + $2::numeric),
           TRUE
         ),
         updated_at = NOW()
         WHERE user_id = $3`,
        [withdrawal.coin, String(withdrawal.amount), withdrawal.user_id]
      );

      await postLedgerTransactionInTransaction(client, {
        transactionRef: `withdrawal-reject:${withdrawalId}`,
        transactionType: 'WITHDRAWAL_REFUND',
        scope: 'ledger:withdrawal-refund',
        idempotencyKey: `withdrawal-reject:${withdrawalId}`,
        description: 'Release a rejected withdrawal reservation back to the customer',
        createdBy: req.user.id,
        actorType: 'ADMIN',
        metadata: { withdrawalId, userId: withdrawal.user_id },
        entries: [
          { accountId: withdrawalClearingAccount.id, side: 'DEBIT', assetCode: withdrawal.coin, amount: String(withdrawal.amount) },
          { accountId: userLedgerAccount.id, side: 'CREDIT', assetCode: withdrawal.coin, amount: String(withdrawal.amount) }
        ]
      });
    }

    await client.query(
      `UPDATE transactions
       SET status = $1,
           txid = CASE WHEN $1 = 'COMPLETED' THEN $2 ELSE txid END,
           updated_at = NOW()
       WHERE id = $3`,
      [newStatus, newStatus === 'COMPLETED' ? txid.trim() : null, withdrawalId]
    );
    if (newStatus === 'COMPLETED') {
      await client.query(
        `UPDATE wallets
         SET total_withdrawn = total_withdrawn + $1::numeric, updated_at = NOW()
         WHERE user_id = $2`,
        [String(withdrawal.amount), withdrawal.user_id]
      );
    }

    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, created_at)
       VALUES ($1, 'WITHDRAWAL_REVIEWED', $2, NOW())`,
      [withdrawal.user_id, JSON.stringify({
        withdrawal_id: withdrawalId,
        decision: newStatus,
        reviewed_by: req.user.id,
        funds_reserved: true,
        txid: newStatus === 'COMPLETED' ? txid.trim() : null
      })]
    );

    await client.query('COMMIT');
    return res.status(200).json({ status: 'success', message: { message: `Withdrawal ${newStatus.toLowerCase()}` } });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore rollback errors */ }
    console.error('admin withdrawal review error:', err.message);
    return res.status(err.statusCode || 500).json({ status: 'error', message: { error: err.statusCode ? err.message : 'Failed to review withdrawal' } });
  } finally {
    client.release();
  }
});

// GET /api/v1/admin/audit-logs — list audit logs
app.get('/api/v1/admin/audit-logs', auth, isAdmin, async (req, res) => {
  try {
    const { limit = 100 } = req.query;
    const { rows } = await query(
      `SELECT al.id, al.user_id, u.email, al.action, al.details, al.ip_address, al.created_at
       FROM audit_logs al LEFT JOIN users u ON u.id = al.user_id
       ORDER BY al.created_at DESC LIMIT $1`,
      [Number(limit)]
    );
    return res.status(200).json({ status: 'success', data: { audit_logs: rows } });
  } catch (err) {
    console.error('admin audit logs error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch audit logs' } });
  }
});

// GET /api/v1/admin/stats — platform overview stats
app.get('/api/v1/admin/stats', auth, isAdmin, async (req, res) => {
  try {
    const { rows: [totalUsers] } = await query(`SELECT COUNT(*)::int AS total FROM users`);
    const { rows: [totalDeposits] } = await query(`SELECT COALESCE(SUM(amount),0)::numeric AS total FROM transactions WHERE type = 'DEPOSIT' AND status = 'COMPLETED'`);
    const { rows: [totalWithdrawals] } = await query(`SELECT COALESCE(SUM(amount),0)::numeric AS total FROM transactions WHERE type = 'WITHDRAWAL' AND status = 'COMPLETED'`);
    const { rows: [pendingKyc] } = await query(`SELECT COUNT(*)::int AS total FROM users WHERE kyc_level = 'pending'`);
    const { rows: [pendingDeposits] } = await query(`SELECT COUNT(*)::int AS total FROM transactions WHERE type = 'DEPOSIT' AND status = 'PENDING'`);
    const { rows: [pendingWithdrawals] } = await query(`SELECT COUNT(*)::int AS total FROM transactions WHERE type = 'WITHDRAWAL' AND status = 'PENDING'`);
    const { rows: [totalStaked] } = await query(`SELECT COALESCE(SUM(amount),0)::numeric AS total FROM user_stakes WHERE status = 'active'`);

    return res.status(200).json({
      status: 'success',
      data: {
        total_users: totalUsers.total,
        total_deposited: Number(totalDeposits.total),
        total_withdrawn: Number(totalWithdrawals.total),
        pending_kyc: pendingKyc.total,
        pending_deposits: pendingDeposits.total,
        pending_withdrawals: pendingWithdrawals.total,
        total_staked: Number(totalStaked.total),
      },
    });
  } catch (err) {
    console.error('admin stats error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch stats' } });
  }
});

// ── Order endpoints ───────────────────────────────────────────────

// POST /api/v1/orders — submit a new limit or market order
app.post('/api/v1/orders', auth, async (req, res) => {
  try {
    const { pair, side, type, price, amount } = req.body;
    const userId = req.user.id;

    const order = await createOrder(userId, { pair, side, type, price, amount });

    if (executionNamespace) {
      executionNamespace.to(`user:${userId}`).volatile.emit('execution:report', {
        order_id: order.id,
        pair: order.pair,
        side: order.side,
        type: order.type,
        status: order.status,
        price: order.price,
        amount: order.amount,
        created_at: order.created_at || new Date().toISOString()
      });
    }

    if (order.status === 'FILLED') {
      notifyMobileUser(userId, 'order_filled', 'Order filled', `${String(order.side).toUpperCase()} ${order.amount} ${order.pair} @ ${order.price}`);
    } else {
      notifyMobileUser(userId, 'order_placed', 'Order placed', `${String(order.side).toUpperCase()} ${order.amount} ${order.pair} (${order.status.toLowerCase()})`);
    }

    res.status(200).json({
      status: 'success',
      data: {
        id: order.id,
        pair: order.pair,
        side: order.side,
        type: order.type,
        price: order.price,
        amount: order.amount,
        filled: order.filled,
        status: order.status,
        created_at: order.created_at,
      },
    });
  } catch (err) {
    console.error('order error:', err.message);
    res.status(400).json({ status: 'error', message: { error: err.message } });
  }
});

// GET /api/v1/orders — list user's orders with optional filters
app.get('/api/v1/orders', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    let { pair, status: statusQuery, type: typeQuery } = req.query;

    let q = `SELECT id, pair, side, type, price, amount, filled, status, created_at FROM orders WHERE user_id = $1`;
    const params = [userId];

    if (pair) {
      q += ` AND pair = $${params.length + 1}`;
      params.push(pair);
    }
    if (statusQuery) {
      q += ` AND status = $${params.length + 1}`;
      params.push(statusQuery);
    }
    if (typeQuery) {
      q += ` AND type = $${params.length + 1}`;
      params.push(typeQuery);
    }

    q += ` ORDER BY created_at DESC`;

    const { rows } = await query(q, params);

    res.status(200).json({
      status: 'success',
      data: { orders: rows },
    });
  } catch (err) {
    console.error('list orders error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch orders' } });
  }
});

// GET /api/v1/orders/:id — get single order + related trades
app.get('/api/v1/orders/:id', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const { rows: [order] } = await query(
      `SELECT id, pair, side, type, price, amount, filled, status, created_at FROM orders WHERE id = $1 AND user_id = $2`,
      [id, userId]
    );

    if (!order) {
      return res.status(404).json({ status: 'error', message: { error: 'Order not found' } });
    }

    // Fetch related trades
    const { rows: trades } = await query(
      `SELECT id, pair, price, amount, created_at FROM trades
       WHERE buy_order_id = $1 OR sell_order_id = $1`,
      [id]
    );

    res.status(200).json({
      status: 'success',
      data: {
        order,
        trades,
      },
    });
  } catch (err) {
    console.error('get order error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch order' } });
  }
});

// DELETE /api/v1/orders/:id — cancel an open order
app.delete('/api/v1/orders/:id', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const { rows: [order] } = await query(
      `SELECT id, status FROM orders WHERE id = $1 AND user_id = $2`,
      [id, userId]
    );

    if (!order) {
      return res.status(404).json({ status: 'error', message: { error: 'Order not found' } });
    }

    if (order.status !== 'PENDING') {
      return res.status(400).json({ status: 'error', message: { error: 'Cannot cancel non-pending order' } });
    }

    // Mark cancelled in DB
    await query(
      `UPDATE orders SET status = 'CANCELLED' WHERE id = $1`,
      [id]
    );

    // Remove from ORDER_BOOK if resting limit order
    const { rows: [orderRow] } = await query(
      `SELECT pair, side, price, type FROM orders WHERE id = $1`,
      [id]
    );
    if (orderRow) {
      if (orderRow.type === 'limit' || orderRow.type === 'iceberg') {
        const book = ORDER_BOOK[orderRow.pair];
        if (book) {
          const sideBook = orderRow.side === 'buy' ? book.bids : book.asks;
          const idx = sideBook.findIndex(([p]) => p === Number(orderRow.price));
          if (idx !== -1) sideBook.splice(idx, 1);
          broadcastOrderBook(orderRow.pair);
        }
      }
      // Remove from STOP_BOOK if resting stop/trailing order
      const stopBook = STOP_BOOK[orderRow.pair];
      if (stopBook) {
        const sideBook = stopBook[orderRow.side === 'buy' ? 'buy' : 'sell'];
        const sidx = sideBook.findIndex(o => o.id === Number(id));
        if (sidx !== -1) sideBook.splice(sidx, 1);
      }
    }

    res.status(200).json({
      status: 'success',
      data: { id, status: 'CANCELLED' },
    });
  } catch (err) {
    console.error('cancel order error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to cancel order' } });
  }
});

// ── KYC/AML endpoints ─────────────────────────────────────────────
// GET /api/v1/kyc — current user's KYC status
// ── Vendor-neutral KYC, internal AML monitoring and Travel Rule ─────
const KYC_DOC_TYPES = ['id_document', 'selfie', 'proof_of_address'];
const KYC_TIERS = ['basic', 'verified', 'institutional'];

const submitKycApplication = async ({ userId, requestedTier = 'basic', documentTypes, filePath = null, metadata = {} }) => {
  if (!KYC_TIERS.includes(requestedTier)) throw new Error('Requested KYC tier is invalid');
  const docs = [...new Set(documentTypes || [])];
  if (!docs.length || docs.some((docType) => !KYC_DOC_TYPES.includes(docType))) {
    throw new Error(`Document types must be selected from: ${KYC_DOC_TYPES.join(', ')}`);
  }

  const providerResult = await kycProvider.submitApplication({ userId, requestedTier, documentTypes: docs });
  const { rows: [submission] } = await query(
    `INSERT INTO kyc_submissions
       (user_id, provider, external_reference, requested_tier, status, document_types, provider_payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     RETURNING id, user_id, provider, external_reference, requested_tier, status, document_types, submitted_at`,
    [
      userId,
      providerResult.provider,
      providerResult.externalReference,
      requestedTier,
      providerResult.status,
      docs,
      JSON.stringify({ result: providerResult.result, metadata: { ...providerResult.metadata, ...metadata } })
    ]
  );

  const documents = [];
  for (const docType of docs) {
    const { rows: [document] } = await query(
      `INSERT INTO kyc_documents (user_id, submission_id, doc_type, status, file_path, metadata)
       VALUES ($1, $2, $3, 'pending', $4, $5::jsonb)
       RETURNING id, submission_id, doc_type, status, file_path, created_at`,
      [userId, submission.id, docType, filePath, JSON.stringify({ provider: providerResult.provider })]
    );
    documents.push(document);
  }

  await query(
    `UPDATE users
     SET kyc_status = jsonb_build_object(
       'submission_id', $1,
       'provider', $2,
       'status', 'pending_review',
       'requested_tier', $3,
       'submitted_at', NOW()
     )
     WHERE id = $4`,
    [submission.id, providerResult.provider, requestedTier, userId]
  );
  await query(
    `INSERT INTO kyc_verification_logs (user_id, action, result, details)
     VALUES ($1, 'provider_submission', 'pending_review', $2::jsonb)`,
    [userId, JSON.stringify({ submission_id: submission.id, provider: providerResult.provider, automated_decision: false })]
  );
  await query(
    `INSERT INTO audit_logs (user_id, action, details, ip_address)
     VALUES ($1, 'kyc_application_submitted', $2::json, $3)`,
    [userId, JSON.stringify({ submission_id: submission.id, requested_tier: requestedTier, provider: providerResult.provider }), metadata.ip || null]
  );

  return { submission, documents, providerResult };
};

// GET /api/v1/kyc — current KYC and compliance tier status
app.get('/api/v1/kyc', auth, async (req, res) => {
  try {
    const { rows: [user] } = await query(
      `SELECT kyc_level, compliance_tier, kyc_status FROM users WHERE id = $1`,
      [req.user.id]
    );
    if (!user) return res.status(404).json({ status: 'error', message: { error: 'User not found' } });
    const { rows: [submission] } = await query(
      `SELECT id, provider, requested_tier, status, submitted_at, reviewed_at
       FROM kyc_submissions WHERE user_id = $1 ORDER BY submitted_at DESC LIMIT 1`,
      [req.user.id]
    );
    const { rows: [policy] } = await query(
      'SELECT tier, daily_withdrawal_limits, max_asset_values, max_leverage, is_enabled, policy_version FROM kyc_tier_policies WHERE tier = $1',
      [user.compliance_tier]
    );
    return res.status(200).json({
      status: 'success',
      data: {
        kyc_level: user.kyc_level,
        compliance_tier: user.compliance_tier,
        kyc_status: user.kyc_status || {},
        latest_submission: submission || null,
        tier_policy: policy || null,
        provider_mode: 'MOCK_MANUAL_REVIEW'
      }
    });
  } catch (err) {
    console.error('kyc status error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch KYC status' } });
  }
});

// POST /api/v1/kyc — submit an application; no client-side or automatic verification
app.post('/api/v1/kyc', auth, async (req, res) => {
  try {
    const { documentType, documentData, countryCode, requestedTier = 'basic' } = req.body || {};
    if (!documentType || !documentData) {
      return res.status(400).json({ status: 'error', message: { error: 'documentType and a secure document reference are required' } });
    }
    const result = await submitKycApplication({
      userId: req.user.id,
      requestedTier,
      documentTypes: [documentType],
      filePath: typeof documentData === 'string' && documentData.length <= 255 ? documentData : null,
      metadata: { countryCode: String(countryCode || '').slice(0, 2).toUpperCase(), ip: req.ip }
    });
    return res.status(202).json({
      status: 'success',
      data: {
        submission: result.submission,
        documents: result.documents,
        provider: result.providerResult.provider,
        automated_verification: false,
        message: 'Application received for manual review. Identity and sanctions checks have not been completed.'
      }
    });
  } catch (err) {
    const status = /must be selected|tier is invalid/.test(err.message) ? 400 : 500;
    console.error('kyc submit error:', err.message);
    return res.status(status).json({ status: 'error', message: { error: status === 400 ? err.message : 'Failed to submit KYC application' } });
  }
});

// POST /api/v1/kyc/documents — add a document to a mock-provider application
app.post('/api/v1/kyc/documents', auth, async (req, res) => {
  try {
    const { docType, filePath, requestedTier = 'basic' } = req.body || {};
    const result = await submitKycApplication({
      userId: req.user.id,
      requestedTier,
      documentTypes: [docType],
      filePath: typeof filePath === 'string' && filePath.length <= 255 ? filePath : null,
      metadata: { ip: req.ip }
    });
    return res.status(202).json({
      status: 'success',
      data: {
        submission: result.submission,
        document: result.documents[0],
        provider: result.providerResult.provider,
        autoApproved: false,
        message: 'Document recorded for manual review; no automatic identity verification was performed.'
      }
    });
  } catch (err) {
    const status = /must be selected|tier is invalid/.test(err.message) ? 400 : 500;
    console.error('kyc document submit error:', err.message);
    return res.status(status).json({ status: 'error', message: { error: status === 400 ? err.message : 'Failed to submit KYC document' } });
  }
});

app.get('/api/v1/kyc/documents', auth, async (req, res) => {
  try {
    const { rows: documents } = await query(
      `SELECT id, submission_id, doc_type, status, file_path, verified_at, created_at
       FROM kyc_documents WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.user.id]
    );
    return res.status(200).json({ status: 'success', data: { documents } });
  } catch (err) {
    console.error('kyc documents error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch KYC documents' } });
  }
});

app.get('/api/v1/kyc/verification-logs', auth, async (req, res) => {
  try {
    const { rows: logs } = await query(
      `SELECT id, action, result, score, details, created_at
       FROM kyc_verification_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [req.user.id]
    );
    return res.status(200).json({ status: 'success', data: { logs } });
  } catch (err) {
    console.error('kyc verification logs error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch verification logs' } });
  }
});

// POST /api/v1/kyc/aml-check — internal transaction rules only; no sanctions screening
app.post('/api/v1/kyc/aml-check', auth, async (req, res) => {
  try {
    const aml = await runInternalTransactionMonitoring(pool, Number(req.user.id));
    return res.status(200).json({ status: 'success', data: { aml } });
  } catch (err) {
    console.error('internal AML monitoring error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to run internal transaction monitoring' } });
  }
});

app.get('/api/v1/kyc/aml-cases', auth, async (req, res) => {
  try {
    const { rows: cases } = await query(
      `SELECT id, risk_level, reason_codes, status, details, created_at, updated_at
       FROM aml_cases WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [req.user.id]
    );
    return res.status(200).json({ status: 'success', data: { cases } });
  } catch (err) {
    console.error('user AML cases error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch AML cases' } });
  }
});

// Admin: KYC review queue and decisions
app.get('/api/v1/admin/compliance/kyc-submissions', auth, isAdmin, async (req, res) => {
  try {
    const status = req.query.status ? String(req.query.status).toUpperCase() : null;
    const params = status ? [status] : [];
    const where = status ? 'WHERE s.status = $1' : '';
    const { rows } = await query(
      `SELECT s.*, u.name AS user_name, u.email AS user_email, u.kyc_level, u.compliance_tier
       FROM kyc_submissions s JOIN users u ON u.id = s.user_id
       ${where}
       ORDER BY s.submitted_at DESC LIMIT 100`,
      params
    );
    return res.status(200).json({ status: 'success', data: { submissions: rows } });
  } catch (err) {
    console.error('admin KYC queue error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch KYC review queue' } });
  }
});

app.post('/api/v1/admin/compliance/kyc-submissions/:id/review', auth, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    const submissionId = Number(req.params.id);
    const decision = String(req.body?.decision || '').toUpperCase();
    const tier = String(req.body?.tier || 'basic').toLowerCase();
    const note = String(req.body?.note || '').slice(0, 1000);
    if (!Number.isSafeInteger(submissionId) || submissionId <= 0
      || !['VERIFIED', 'REJECTED', 'NEEDS_REVIEW'].includes(decision)
      || (decision === 'VERIFIED' && !KYC_TIERS.includes(tier))) {
      return res.status(400).json({ status: 'error', message: { error: 'Valid submission id, decision and tier are required' } });
    }

    await client.query('BEGIN');
    const { rows: [submission] } = await client.query(
      'SELECT * FROM kyc_submissions WHERE id = $1 FOR UPDATE',
      [submissionId]
    );
    if (!submission || !['PENDING_REVIEW', 'NEEDS_REVIEW'].includes(submission.status)) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Reviewable KYC submission not found' } });
    }
    if (decision === 'VERIFIED') {
      const { rows: [policy] } = await client.query(
        'SELECT is_enabled FROM kyc_tier_policies WHERE tier = $1',
        [tier]
      );
      if (!policy?.is_enabled) {
        await client.query('ROLLBACK');
        return res.status(409).json({ status: 'error', message: { error: 'Enable and configure this compliance tier policy before approving users' } });
      }
    }

    const newStatus = decision;
    await client.query(
      `UPDATE kyc_submissions
       SET status = $1, requested_tier = $2, reviewer_user_id = $3,
           review_note = $4, reviewed_at = NOW(), updated_at = NOW()
       WHERE id = $5`,
      [newStatus, tier, req.user.id, note || null, submissionId]
    );

    if (decision === 'VERIFIED') {
      await client.query(
        `UPDATE users
         SET kyc_level = 'verified', compliance_tier = $1,
             kyc_status = jsonb_build_object('submission_id', $2, 'status', 'verified', 'tier', $1, 'reviewed_at', NOW())
         WHERE id = $3`,
        [tier, submissionId, submission.user_id]
      );
      await client.query(
        `UPDATE kyc_documents SET status = 'approved', verified_at = NOW() WHERE submission_id = $1`,
        [submissionId]
      );
    } else if (decision === 'REJECTED') {
      await client.query(
        `UPDATE users
         SET kyc_level = 'rejected', compliance_tier = 'pending',
             kyc_status = jsonb_build_object('submission_id', $1, 'status', 'rejected', 'reviewed_at', NOW())
         WHERE id = $2`,
        [submissionId, submission.user_id]
      );
      await client.query(
        `UPDATE kyc_documents SET status = 'rejected', verified_at = NOW() WHERE submission_id = $1`,
        [submissionId]
      );
    }

    await client.query(
      `INSERT INTO kyc_verification_logs (user_id, action, result, details)
       VALUES ($1, 'manual_kyc_review', $2, $3::jsonb)`,
      [submission.user_id, decision.toLowerCase(), JSON.stringify({ submission_id: submissionId, reviewer_id: req.user.id, tier, note })]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'kyc_submission_reviewed', $2::json, $3)`,
      [req.user.id, JSON.stringify({ submission_id: submissionId, applicant_id: submission.user_id, decision, tier, note }), req.ip]
    );
    await client.query('COMMIT');
    return res.status(200).json({ status: 'success', data: { submission_id: submissionId, decision, tier } });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    console.error('admin KYC review error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to review KYC submission' } });
  } finally {
    client.release();
  }
});

// Admin: compliance tier policy configuration; all tiers are disabled until explicitly configured
app.get('/api/v1/admin/compliance/tier-policies', auth, isAdmin, async (_req, res) => {
  try {
    const { rows } = await query('SELECT * FROM kyc_tier_policies ORDER BY tier');
    return res.status(200).json({ status: 'success', data: { policies: rows } });
  } catch (err) {
    console.error('tier policy list error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch tier policies' } });
  }
});

app.patch('/api/v1/admin/compliance/tier-policies/:tier', auth, isAdmin, async (req, res) => {
  try {
    const tier = String(req.params.tier || '').toLowerCase();
    const { dailyWithdrawalLimits, maxAssetValues, maxLeverage, isEnabled } = req.body || {};
    const validMap = (value) => value && typeof value === 'object' && !Array.isArray(value)
      && Object.entries(value).every(([asset, amount]) => /^[A-Z0-9]{2,10}$/.test(asset) && Number.isFinite(Number(amount)) && Number(amount) >= 0);
    const leverage = Number(maxLeverage);
    if (!KYC_TIERS.includes(tier) || !validMap(dailyWithdrawalLimits) || !validMap(maxAssetValues)
      || !Number.isFinite(leverage) || leverage < 0 || leverage > 100 || typeof isEnabled !== 'boolean') {
      return res.status(400).json({ status: 'error', message: { error: 'Tier policy values are invalid' } });
    }
    const { rows: [policy] } = await query(
      `UPDATE kyc_tier_policies
       SET daily_withdrawal_limits = $1::jsonb, max_asset_values = $2::jsonb,
           max_leverage = $3, is_enabled = $4, policy_version = policy_version + 1,
           updated_by = $5, updated_at = NOW()
       WHERE tier = $6
       RETURNING *`,
      [JSON.stringify(dailyWithdrawalLimits), JSON.stringify(maxAssetValues), leverage, isEnabled, req.user.id, tier]
    );
    if (!policy) return res.status(404).json({ status: 'error', message: { error: 'Tier policy not found' } });
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'compliance_tier_policy_updated', $2::json, $3)`,
      [req.user.id, JSON.stringify({ tier, policy_version: policy.policy_version, is_enabled: isEnabled }), req.ip]
    );
    return res.status(200).json({ status: 'success', data: policy });
  } catch (err) {
    console.error('tier policy update error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to update tier policy' } });
  }
});

// Admin: AML case review; internal rules create cases but never auto-freeze accounts
app.get('/api/v1/admin/compliance/aml-cases', auth, isAdmin, async (req, res) => {
  try {
    const status = req.query.status ? String(req.query.status).toUpperCase() : null;
    const params = status ? [status] : [];
    const where = status ? 'WHERE c.status = $1' : '';
    const { rows } = await query(
      `SELECT c.*, u.name AS user_name, u.email AS user_email
       FROM aml_cases c JOIN users u ON u.id = c.user_id
       ${where}
       ORDER BY c.created_at DESC LIMIT 100`,
      params
    );
    return res.status(200).json({ status: 'success', data: { cases: rows } });
  } catch (err) {
    console.error('admin AML cases error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch AML cases' } });
  }
});

app.patch('/api/v1/admin/compliance/aml-cases/:id', auth, isAdmin, async (req, res) => {
  try {
    const caseId = Number(req.params.id);
    const status = String(req.body?.status || '').toUpperCase();
    const note = String(req.body?.resolutionNote || '').slice(0, 1000);
    if (!Number.isSafeInteger(caseId) || caseId <= 0 || !['UNDER_REVIEW', 'CLOSED', 'ESCALATED'].includes(status)) {
      return res.status(400).json({ status: 'error', message: { error: 'Valid case id and review status are required' } });
    }
    const { rows: [caseRow] } = await query(
      `UPDATE aml_cases
       SET status = $1, assigned_to = $2, resolution_note = $3, updated_at = NOW(),
           closed_at = CASE WHEN $1 = 'CLOSED' THEN NOW() ELSE closed_at END
       WHERE id = $4 RETURNING *`,
      [status, req.user.id, note || null, caseId]
    );
    if (!caseRow) return res.status(404).json({ status: 'error', message: { error: 'AML case not found' } });
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'aml_case_reviewed', $2::json, $3)`,
      [req.user.id, JSON.stringify({ case_id: caseId, status, note }), req.ip]
    );
    return res.status(200).json({ status: 'success', data: caseRow });
  } catch (err) {
    console.error('admin AML case review error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to update AML case' } });
  }
});

// Travel Rule record preparation only; this endpoint never transmits data to a third party.
app.post('/api/v1/admin/compliance/travel-rule/:transactionId', auth, isAdmin, async (req, res) => {
  try {
    const transactionId = Number(req.params.transactionId);
    const { originator, beneficiary, jurisdiction } = req.body || {};
    if (!Number.isSafeInteger(transactionId) || transactionId <= 0
      || !originator?.name || !originator?.address || !beneficiary?.name || !beneficiary?.address) {
      return res.status(400).json({ status: 'error', message: { error: 'Transaction id and originator/beneficiary name and address are required' } });
    }
    const { rows: [transaction] } = await query(
      'SELECT id, type, user_id, status FROM transactions WHERE id = $1',
      [transactionId]
    );
    if (!transaction || !['DEPOSIT', 'WITHDRAWAL', 'TRANSFER'].includes(transaction.type)) {
      return res.status(404).json({ status: 'error', message: { error: 'Transfer transaction not found' } });
    }
    const { rows: [message] } = await query(
      `INSERT INTO travel_rule_messages
         (transaction_id, provider, jurisdiction, status, originator, beneficiary, payload, created_by)
       VALUES ($1, 'manual', $2, 'READY', $3::jsonb, $4::jsonb, $5::jsonb, $6)
       ON CONFLICT (transaction_id) DO UPDATE
       SET jurisdiction = EXCLUDED.jurisdiction, originator = EXCLUDED.originator,
           beneficiary = EXCLUDED.beneficiary, payload = EXCLUDED.payload,
           status = 'READY', updated_at = NOW()
       RETURNING *`,
      [transactionId, jurisdiction ? String(jurisdiction).toUpperCase().slice(0, 8) : null,
        JSON.stringify(originator), JSON.stringify(beneficiary),
        JSON.stringify({ transmission: 'DISABLED', transaction_status: transaction.status }), req.user.id]
    );
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'travel_rule_record_prepared', $2::json, $3)`,
      [req.user.id, JSON.stringify({ transaction_id: transactionId, travel_rule_message_id: message.id, transmitted: false }), req.ip]
    );
    return res.status(201).json({ status: 'success', data: { ...message, transmission_enabled: false } });
  } catch (err) {
    console.error('Travel Rule preparation error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to prepare Travel Rule record' } });
  }
});

app.get('/api/v1/admin/compliance/travel-rule', auth, isAdmin, async (_req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, transaction_id, provider, jurisdiction, status, provider_reference, created_at, updated_at
       FROM travel_rule_messages ORDER BY created_at DESC LIMIT 100`
    );
    return res.status(200).json({ status: 'success', data: { messages: rows, transmission_enabled: false } });
  } catch (err) {
    console.error('Travel Rule list error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch Travel Rule records' } });
  }
});

// ── Options & Derivatives Trading Desk (Roadmap #5) ─────────────────
// Perpetual futures and European options on a fixed USDT collateral pool.
// Mark prices follow the simulated feed: BTC/USDT 97250, ETH/USDT 3450, BNB/USDT 595.
// Collateral is debited on open, credited on close/liquidate (atomic, row-locked).

const DERIV_SYMBOLS = ['BTC/USDT', 'ETH/USDT', 'BNB/USDT'];
const DERIV_MARK_PRICES = { 'BTC/USDT': 97250.5, 'ETH/USDT': 3450.25, 'BNB/USDT': 595.3 };
const PERP_MARGIN = 0.1; // 10% initial margin, 5% maintenance
const OPTION_PREMIUM = 0.05; // 5% of notional premium (simulated pricing)

const derivUnrealizedPnl = (pos, mark) => {
  const qty = Number(pos.quantity);
  const entry = Number(pos.entry_price);
  if (pos.type === 'perpetual') {
    const dir = pos.side === 'long' ? 1 : -1;
    return dir * (mark - entry) * qty;
  }
  // option: value at expiry or settlement mark
  const intrinsic = pos.side === 'call' ? Math.max(mark - entry, 0) : Math.max(entry - mark, 0);
  return intrinsic * qty;
};

// GET /api/v1/derivatives/account — get or create user's derivatives account
app.get('/api/v1/derivatives/account', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const client = await pool.connect();
    try {
      const { rows: [acct] } = await client.query(
        `SELECT * FROM derivatives_accounts WHERE user_id = $1`,
        [userId]
      );
      if (acct) {
        return res.status(200).json({ status: 'success', data: acct });
      }
      const { rows: [created] } = await client.query(
        `INSERT INTO derivatives_accounts (user_id, balances, is_active)
         VALUES ($1, '{"USDT": 10000}'::jsonb, true) RETURNING *`,
        [userId]
      );
      res.status(201).json({ status: 'success', data: created });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Derivatives account error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch derivatives account' } });
  }
});

// GET /api/v1/derivatives/positions — list open + closed positions with live PnL
app.get('/api/v1/derivatives/positions', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { status } = req.query;
    const { rows } = await query(
      `SELECT * FROM derivatives_positions WHERE user_id = $1
       ${status ? `AND status = $2` : ''}
       ORDER BY created_at DESC LIMIT 100`,
      status ? [userId, status] : [userId]
    );
    const positions = rows.map((p) => {
      const mark = p.symbol in DERIV_MARK_PRICES ? DERIV_MARK_PRICES[p.symbol] : Number(p.entry_price);
      const unrealized = p.status === 'open' ? derivUnrealizedPnl(p, mark) : 0;
      return {
        ...p,
        mark_price: mark,
        unrealized_pnl: Number(unrealized.toFixed(4)),
        total_pnl: Number((Number(p.realized_pnl) + unrealized).toFixed(4)),
        liq_price: p.type === 'perpetual'
          ? p.side === 'long'
            ? Number((Number(p.entry_price) * (1 - (PERP_MARGIN - 0.05) / Number(p.leverage))).toFixed(2))
            : Number((Number(p.entry_price) * (1 + (PERP_MARGIN - 0.05) / Number(p.leverage))).toFixed(2))
          : null,
      };
    });
    res.status(200).json({ status: 'success', data: positions });
  } catch (err) {
    console.error('List derivatives positions error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to list derivatives positions' } });
  }
});

// POST /api/v1/derivatives/positions — open a perpetual or option
app.post('/api/v1/derivatives/positions', auth, async (req, res) => {
  const userId = req.user.id;
  const { type, symbol, side, entryPrice, quantity, leverage, strike, expiry, notional } = req.body;
  const t = type === 'option' ? 'option' : 'perpetual';
  const s = String(symbol || '').toUpperCase();
  const qty = Number(quantity);
  const lev = t === 'perpetual' ? Number(leverage || 1) : 1;
  const entry = t === 'perpetual' ? Number(entryPrice) : Number(strike);

  if (!DERIV_SYMBOLS.includes(s)) {
    return res.status(400).json({ status: 'error', message: { error: `Unsupported symbol: ${symbol}. Supported: ${DERIV_SYMBOLS.join(', ')}` } });
  }
  const validSides = t === 'perpetual' ? ['long', 'short'] : ['call', 'put'];
  if (!validSides.includes(side)) {
    return res.status(400).json({ status: 'error', message: { error: `Invalid side for ${t}. Use: ${validSides.join(', ')}` } });
  }
  if (!Number.isFinite(qty) || qty <= 0) {
    return res.status(400).json({ status: 'error', message: { error: 'Positive quantity required' } });
  }
  if (!Number.isFinite(entry) || entry <= 0) {
    const field = t === 'perpetual' ? 'entryPrice' : 'strike';
    return res.status(400).json({ status: 'error', message: { error: `Positive ${field} required` } });
  }
  if (t === 'perpetual' && (!Number.isInteger(lev) || lev < 1 || lev > 100)) {
    return res.status(400).json({ status: 'error', message: { error: 'Leverage must be an integer 1-100' } });
  }
  if (t === 'option' && (!expiry || isNaN(new Date(expiry).getTime()))) {
    return res.status(400).json({ status: 'error', message: { error: 'Valid expiry (ISO date) required for options' } });
  }

  const notionalValue = entry * qty * (t === 'perpetual' ? lev : 1);
  const marginReq = t === 'perpetual' ? notionalValue * PERP_MARGIN : notionalValue * OPTION_PREMIUM;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [tierPolicy] } = await client.query(
      `SELECT u.compliance_tier, p.is_enabled, p.max_leverage, p.policy_version
       FROM users u
       LEFT JOIN kyc_tier_policies p ON p.tier = u.compliance_tier
       WHERE u.id = $1 FOR UPDATE OF u`,
      [userId]
    );
    if (!tierPolicy?.is_enabled || Number(tierPolicy.max_leverage) < lev) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        status: 'error',
        message: { error: 'Your compliance tier does not permit this derivatives leverage. Contact compliance support.' }
      });
    }
    const { rows: [acct] } = await client.query(
      `SELECT * FROM derivatives_accounts WHERE user_id = $1 FOR UPDATE`,
      [userId]
    );
    if (!acct) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Derivatives account not found. Call GET /api/v1/derivatives/account first.' } });
    }
    const balances = JSON.parse(JSON.stringify(acct.balances));
    const usdt = Number(balances.USDT || 0);
    if (usdt < marginReq) {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: `Insufficient USDT collateral: need ${marginReq.toFixed(2)}, have ${usdt.toFixed(2)}` } });
    }
    balances.USDT = Number((usdt - marginReq).toFixed(4));
    await client.query(
      `UPDATE derivatives_accounts SET balances = $1, updated_at = NOW() WHERE id = $2`,
      [JSON.stringify(balances), acct.id]
    );

    const { rows: [pos] } = await client.query(
      `INSERT INTO derivatives_positions (user_id, type, symbol, side, entry_price, quantity, leverage, strike, expiry, open_margin, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'open') RETURNING *`,
      [userId, t, s, side, entry, qty, lev, t === 'option' ? entry : null, t === 'option' ? new Date(expiry) : null, marginReq]
    );

    await client.query(
      `INSERT INTO derivatives_settlements (position_id, user_id, action, price, pnl, details)
       VALUES ($1,$2,'open',$3,$4,$5)`,
      [pos.id, userId, entry, 0, JSON.stringify({ margin: marginReq, ...(notional ? { notional: Number(notional) } : {}) })]
    );

    await client.query('COMMIT');
    res.status(201).json({
      status: 'success',
      data: { position: pos, marginRequired: Number(marginReq.toFixed(4)), remainingUSDT: balances.USDT },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Open derivatives position error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to open derivatives position' } });
  } finally {
    client.release();
  }
});

// DELETE /api/v1/derivatives/positions/:id — close a position at a price
app.delete('/api/v1/derivatives/positions/:id', auth, async (req, res) => {
  const userId = req.user.id;
  const { closePrice } = req.body || {};
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [pos] } = await client.query(
      `SELECT * FROM derivatives_positions WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [req.params.id, userId]
    );
    if (!pos) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Position not found' } });
    }
    if (pos.status !== 'open') {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: 'Position is already closed' } });
    }
    const mark = Number(closePrice) || DERIV_MARK_PRICES[pos.symbol] || Number(pos.entry_price);
    const pnl = derivUnrealizedPnl(pos, mark);
    const total = Number(pos.realized_pnl) + pnl;

    const { rows: [acct] } = await client.query(
      `SELECT * FROM derivatives_accounts WHERE user_id = $1 FOR UPDATE`,
      [userId]
    );
    const balances = acct ? JSON.parse(JSON.stringify(acct.balances)) : { USDT: 0 };
    const usdt = Number(balances.USDT || 0) + Number(pos.open_margin) + total;
    balances.USDT = Number(Math.max(usdt, 0).toFixed(4));
    if (acct) {
      await client.query(
        `UPDATE derivatives_accounts SET balances = $1, updated_at = NOW() WHERE id = $2`,
        [JSON.stringify(balances), acct.id]
      );
    }

    await client.query(
      `UPDATE derivatives_positions SET status = 'closed', realized_pnl = $1, closed_at = NOW() WHERE id = $2`,
      [total, pos.id]
    );
    await client.query(
      `INSERT INTO derivatives_settlements (position_id, user_id, action, price, pnl, details)
       VALUES ($1,$2,$3,$4,$5)`,
      [pos.id, userId, 'close', mark, total, JSON.stringify({ openMargin: Number(pos.open_margin) })]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1,$2,$3,$4)`,
      [userId, `derivatives_closed`, JSON.stringify({ positionId: pos.id, symbol: pos.symbol, price: mark, pnl: total }), req.ip]
    );

    await client.query('COMMIT');
    res.status(200).json({
      status: 'success',
      data: { positionId: pos.id, price: mark, realizedPnl: Number(total.toFixed(4)), total: Number((Number(pos.realized_pnl) + pnl).toFixed(4)) },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Close derivatives position error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to close derivatives position' } });
  } finally {
    client.release();
  }
});

// GET /api/v1/derivatives/settlements — PnL history
app.get('/api/v1/derivatives/settlements', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { rows } = await query(
      `SELECT s.*, p.symbol, p.side, p.type FROM derivatives_settlements s
       JOIN derivatives_positions p ON p.id = s.position_id
       WHERE s.user_id = $1 ORDER BY s.created_at DESC LIMIT 100`,
      [userId]
    );
    res.status(200).json({ status: 'success', data: rows });
  } catch (err) {
    console.error('List derivatives settlements error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to list settlements' } });
  }
});

// GET /api/v1/derivatives/options — option pricing + risk calculator
app.get('/api/v1/derivatives/options', auth, async (req, res) => {
  const { symbol, strike, expiry } = req.query;
  const s = String(symbol || '').toUpperCase();
  if (!DERIV_SYMBOLS.includes(s)) {
    return res.status(400).json({ status: 'error', message: { error: `Unsupported symbol. Supported: ${DERIV_SYMBOLS.join(', ')}` } });
  }
  const spot = DERIV_MARK_PRICES[s];
  const k = Number(strike) || spot;
  const days = Math.max((new Date(expiry || Date.now() + 30 * 864e5).getTime() - Date.now()) / 864e5, 1);
  const annualVol = 0.55; // simulated 55% annualized vol
  const r = 0.02;
  const sigma = annualVol * Math.sqrt(days / 365);
  const d1 = (Math.log(spot / k) + (r + 0.5 * annualVol * annualVol) * (days / 365)) / sigma;
  const d2 = d1 - sigma;
  // CDF approximation (Abramowitz & Stegun 26.2.17)
  const cdf = (x) => {
    const a1 = 0.252422707, a2 = 0.539498933, a3 = 0.783102464, a4 = -4.432198129, a5 = 14.21413323;
    const p = 0.332694575;
    const z = Math.abs(x);
    const t = 1 / (1 + p * z);
    const pdf = t * Math.exp(-z * z / 2) * Math.sqrt(2 / Math.PI);
    const c = ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * pdf;
    return x < 0 ? 1 - c : c;
  };
  const call = Math.max(spot - k * Math.exp(-r * days / 365), 0);
  const put = Math.max(k - spot, 0);
  const premiumC = Math.max(spot - k, 0) + sigma * spot * cdf(d1); // simplified approximation
  const premiumP = k - Math.max(spot - k, 0) + sigma * k * cdf(-d1);
  res.status(200).json({
    status: 'success',
    data: {
      symbol: s,
      spot,
      strike: k,
      expiryDays: Number(days.toFixed(1)),
      intrinsic: { call: call, put: put },
      timeValue: { call: Number(Math.max(premiumC - call, 0).toFixed(4)), put: Number(Math.max(premiumP - put, 0).toFixed(4)) },
      premium: { call: Number(premiumC.toFixed(4)), put: Number(premiumP.toFixed(4)) },
      d1, d2,
      breakeven: { call: Number((k + premiumC).toFixed(2)), put: Number(Math.max(k - premiumP, 0).toFixed(2)) },
      moneyness: k < spot ? 'in-the-money' : k > spot ? 'out-of-the-money' : 'at-the-money',
    },
  });
});

// ── Smart Order Router v1 ─────────────────────────────────────────
const liquidityRouter = new LiquidityRouter();
const smartOrderRouter = new SmartOrderRouter();
const LQ_SYMBOLS = ['BTC', 'ETH', 'BNB'];

const serializeRouterOrder = (order) => ({
  id: String(order.id),
  client_order_id: order.client_order_id,
  symbol: order.symbol,
  side: order.side,
  quantity: order.quantity,
  status: order.status,
  selected_venue: order.selected_venue,
  quote_snapshot: order.quote_snapshot,
  decision: order.decision,
  created_at: order.created_at,
  updated_at: order.updated_at
});

const csvValue = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

// GET /api/v1/liquidity/providers — venue adapter catalogue and health
app.get('/api/v1/liquidity/providers', auth, async (_req, res) => {
  try {
    const health = await smartOrderRouter.getVenueHealth();
    const providers = smartOrderRouter.adapters.map((adapter) => {
      const healthInfo = health.find((item) => item.venue === adapter.name) || {};
      return {
        name: adapter.name,
        type: adapter.mode,
        isActive: Boolean(healthInfo.healthy),
        health: healthInfo,
        feeRate: adapter.feeRate ?? null,
        liquidityDepth: adapter.depthUsd ?? null,
        maxOrderSize: adapter.maxOrderUsd ?? null,
        latencyMs: adapter.latencyMs ?? null
      };
    });
    return res.status(200).json({ status: 'success', data: { providers } });
  } catch (err) {
    console.error('list liquidity providers error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to list liquidity providers' } });
  }
});

// POST /api/v1/liquidity/route — calculate a transparent route preview only
app.post('/api/v1/liquidity/route', auth, async (req, res) => {
  try {
    const { symbol, side, quantity } = req.body || {};
    const quantityValue = String(quantity ?? '').trim();
    if (!/^(0|[1-9]\d{0,21})(\.\d{1,8})?$/.test(quantityValue) || Number(quantityValue) <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Quantity must be positive with up to 8 decimal places' } });
    }
    const decision = await smartOrderRouter.preview({ symbol, side, quantity: quantityValue });
    await query(
      'INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user.id, 'LIQUIDITY_ROUTE_PREVIEW', JSON.stringify(decision), req.ip]
    );
    return res.status(200).json({ status: 'success', data: decision });
  } catch (err) {
    const status = err.statusCode || (String(err.message || '').startsWith('No healthy venue') ? 400 : 500);
    if (status === 500) console.error('liquidity route preview error:', err.message);
    return res.status(status).json({ status: 'error', message: { error: status === 500 ? 'Failed to preview route' : err.message } });
  }
});

// POST /api/v1/liquidity/orders — persist an idempotent route preview (does not submit a live order)
app.post('/api/v1/liquidity/orders', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const { symbol, side, quantity } = req.body || {};
    const normalizedSymbol = String(symbol || '').trim().toUpperCase();
    const normalizedSide = String(side || '').trim().toUpperCase();
    const quantityValue = String(quantity ?? '').trim();
    const clientOrderId = String(req.get('Idempotency-Key') || req.body?.clientOrderId || '').trim();

    if (!clientOrderId || clientOrderId.length > 128) {
      return res.status(400).json({ status: 'error', message: { error: 'Idempotency-Key or clientOrderId (max 128 characters) is required' } });
    }
    if (!/^(0|[1-9]\d{0,21})(\.\d{1,8})?$/.test(quantityValue) || Number(quantityValue) <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Quantity must be positive with up to 8 decimal places' } });
    }

    const requestHash = crypto.createHash('sha256')
      .update(JSON.stringify({ symbol: normalizedSymbol, side: normalizedSide, quantity: quantityValue }))
      .digest('hex');

    await client.query('BEGIN');
    const { rows: [existing] } = await client.query(
      `SELECT * FROM router_orders
       WHERE user_id = $1 AND client_order_id = $2
       FOR UPDATE`,
      [req.user.id, clientOrderId]
    );

    if (existing) {
      if (existing.request_hash !== requestHash) {
        await client.query('ROLLBACK');
        return res.status(409).json({ status: 'error', message: { error: 'Idempotency key was already used for a different router request' } });
      }
      await client.query('COMMIT');
      return res.status(200).json({ status: 'success', data: serializeRouterOrder(existing) });
    }

    const decision = await smartOrderRouter.preview({
      symbol: normalizedSymbol,
      side: normalizedSide,
      quantity: quantityValue
    });

    const { rows: insertedRows } = await client.query(
      `INSERT INTO router_orders
         (user_id, client_order_id, request_hash, symbol, side, quantity, status,
          selected_venue, quote_snapshot, decision)
       VALUES ($1, $2, $3, $4, $5, $6, 'PREVIEWED', $7, $8::jsonb, $9::jsonb)
       ON CONFLICT (user_id, client_order_id) DO NOTHING
       RETURNING *`,
      [
        req.user.id,
        clientOrderId,
        requestHash,
        decision.symbol,
        decision.side,
        String(decision.quantity),
        decision.selectedVenue,
        JSON.stringify(decision.selectedQuote),
        JSON.stringify(decision)
      ]
    );

    let order = insertedRows[0];
    if (!order) {
      const { rows: [concurrentOrder] } = await client.query(
        `SELECT * FROM router_orders
         WHERE user_id = $1 AND client_order_id = $2
         FOR UPDATE`,
        [req.user.id, clientOrderId]
      );
      if (!concurrentOrder || concurrentOrder.request_hash !== requestHash) {
        await client.query('ROLLBACK');
        return res.status(409).json({ status: 'error', message: { error: 'Idempotency key conflicts with another router request' } });
      }
      order = concurrentOrder;
    }

    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'SMART_ROUTER_PREVIEW_CREATED', $2, $3)`,
      [req.user.id, JSON.stringify({ router_order_id: order.id, client_order_id: clientOrderId, selected_venue: decision.selectedVenue }), req.ip]
    );

    await client.query('COMMIT');
    return res.status(insertedRows.length ? 201 : 200).json({ status: 'success', data: serializeRouterOrder(order) });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    const status = err.statusCode || (String(err.message || '').startsWith('No healthy venue') ? 503 : 500);
    if (status === 500) console.error('create router preview error:', err.message);
    return res.status(status).json({ status: 'error', message: { error: status === 500 ? 'Failed to create router preview' : err.message } });
  } finally {
    client.release();
  }
});

// GET /api/v1/liquidity/orders/:id — fetch only the authenticated user's router order
app.get('/api/v1/liquidity/orders/:id', auth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid router order id' } });
    }
    const { rows: [order] } = await query(
      'SELECT * FROM router_orders WHERE id = $1 AND user_id = $2',
      [id, req.user.id]
    );
    if (!order) return res.status(404).json({ status: 'error', message: { error: 'Router order not found' } });
    return res.status(200).json({ status: 'success', data: serializeRouterOrder(order) });
  } catch (err) {
    console.error('fetch router order error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch router order' } });
  }
});

// GET /api/v1/liquidity/orders/:id/report — JSON or CSV route decision report
app.get('/api/v1/liquidity/orders/:id/report', auth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid router order id' } });
    }
    const { rows: [order] } = await query(
      'SELECT * FROM router_orders WHERE id = $1 AND user_id = $2',
      [id, req.user.id]
    );
    if (!order) return res.status(404).json({ status: 'error', message: { error: 'Router order not found' } });

    const report = serializeRouterOrder(order);
    if (String(req.query.format || '').toLowerCase() === 'csv') {
      const quotes = [order.decision?.selectedQuote, ...(order.decision?.alternatives || []), ...(order.decision?.excludedVenues || [])].filter(Boolean);
      const headers = ['venue', 'mode', 'eligible', 'rank', 'price', 'fee', 'totalCost', 'netProceeds', 'quoteAgeMs', 'selected', 'exclusionReason', 'reason'];
      const rows = quotes.map((quote) => headers.map((header) => csvValue(quote[header])).join(','));
      return res
        .set('Content-Type', 'text/csv; charset=utf-8')
        .set('Content-Disposition', `attachment; filename="router-order-${id}-report.csv"`)
        .status(200)
        .send([headers.join(','), ...rows].join('\n'));
    }
    return res.status(200).json({ status: 'success', data: { order: report, decision: order.decision } });
  } catch (err) {
    console.error('router report error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to generate router report' } });
  }
});

// POST /api/v1/liquidity/batch — create route previews for a batch (no execution)
app.post('/api/v1/liquidity/batch', auth, async (req, res) => {
  try {
    const { orders } = req.body || {};
    if (!Array.isArray(orders) || orders.length === 0 || orders.length > 20) {
      return res.status(400).json({ status: 'error', message: { error: 'orders must be a non-empty array of at most 20 entries' } });
    }

    const results = {};
    for (const order of orders) {
      const symbol = String(order?.symbol || '').trim().toUpperCase();
      const side = String(order?.side || '').trim().toUpperCase();
      const decision = await smartOrderRouter.preview({ symbol, side, quantity: String(order?.quantity ?? '') });
      if (!results[symbol]) results[symbol] = { route: decision, individualOrders: [] };
      results[symbol].individualOrders.push({
        ...order,
        status: 'PREVIEWED',
        executedQuantity: 0,
        selectedVenue: decision.selectedVenue,
        estimatedPrice: decision.selectedQuote.price
      });
    }

    const batchId = `BATCH_PREVIEW_${crypto.randomUUID()}`;
    await query(
      'INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user.id, 'LIQUIDITY_BATCH_PREVIEW', JSON.stringify({ batchId, totalOrders: orders.length, symbols: Object.keys(results) }), req.ip]
    );
    return res.status(200).json({
      status: 'success',
      data: {
        batchId,
        symbols: Object.keys(results),
        totalOrders: orders.length,
        results,
        metadata: { executionMode: 'PREVIEW_ONLY', liveExecutionEnabled: false }
      }
    });
  } catch (err) {
    const status = err.statusCode || 400;
    console.error('liquidity batch preview error:', err.message);
    return res.status(status).json({ status: 'error', message: { error: err.message } });
  }
});

// GET /api/v1/liquidity/risk — institutional risk analysis for an order
app.get('/api/v1/liquidity/risk', auth, async (req, res) => {
  try {
    const { symbol, quantity, side, leverage } = req.query;
    const s = String(symbol || '').toUpperCase();
    if (!LQ_SYMBOLS.includes(s)) {
      return res.status(400).json({ status: 'error', message: { error: `Unsupported symbol. Supported: ${LQ_SYMBOLS.join(', ')}` } });
    }
    const q = Number(quantity);
    if (!Number.isFinite(q) || q <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Quantity must be a positive number' } });
    }
    const sSide = String(side || 'BUY').toUpperCase();
    if (!['BUY', 'SELL'].includes(sSide)) {
      return res.status(400).json({ status: 'error', message: { error: "Side must be 'BUY' or 'SELL'" } });
    }
    const lev = Number(leverage) || 1;
    if (!Number.isFinite(lev) || lev < 1 || lev > 50) {
      return res.status(400).json({ status: 'error', message: { error: 'Leverage must be between 1 and 50' } });
    }
    const result = await liquidityRouter.riskAnalysis(s, q, sSide, lev);
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    console.error('liquidity risk error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to run risk analysis' } });
  }
});

// GET /api/v1/liquidity/health — provider health check
app.get('/api/v1/liquidity/health', auth, async (_req, res) => {
  try {
    const health = await smartOrderRouter.getVenueHealth();
    return res.status(200).json({ status: 'success', data: { health } });
  } catch (err) {
    console.error('liquidity health error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to check provider health' } });
  }
});

// ── Copy Trading 2.0 (Roadmap #12) ─────────────────────────────────
// Leader roster lives in memory (same convention as the liquidity
// router). Follows and copied trades persist to Postgres so each user's
// allocations survive restarts.
const COPY_BASE_PRICES = { BTC: 67000, ETH: 3500, BNB: 580 };
const COPY_LEADERS = [
  {
    id: 1,
    name: 'QuantumAlpha',
    handle: '@qalpha',
    strategy: 'Momentum breakout on BTC/ETH with trailing stops',
    riskLevel: 'aggressive',
    followers: 1284,
    avgReturnPct: 38.4,
    maxDrawdownPct: 22.6,
    winRatePct: 61.2,
    sharpeRatio: 1.84,
    totalPnlUsdt: 412500,
    referenceEquityUsdt: 250000,
    monthlyReturns: [3.2, 5.1, -2.4, 4.8, 6.2, 3.9, 1.1, 5.6, 4.4, -1.8, 2.7, 5.3],
    recentTrades: [
      { id: 'LT-1001', symbol: 'BTC', side: 'BUY', price: 65100, quantity: 0.8, pnlPct: 4.2 },
      { id: 'LT-1002', symbol: 'ETH', side: 'SELL', price: 3420, quantity: 45, pnlPct: -1.6 },
      { id: 'LT-1003', symbol: 'BTC', side: 'SELL', price: 67900, quantity: 0.6, pnlPct: 2.8 },
      { id: 'LT-1004', symbol: 'BNB', side: 'BUY', price: 572, quantity: 310, pnlPct: 1.9 },
    ],
  },
  {
    id: 2,
    name: 'SteadyYield',
    handle: '@syield',
    strategy: 'Grid + mean reversion, low volatility focus',
    riskLevel: 'conservative',
    followers: 3092,
    avgReturnPct: 18.7,
    maxDrawdownPct: 8.1,
    winRatePct: 74.5,
    sharpeRatio: 2.31,
    totalPnlUsdt: 289400,
    referenceEquityUsdt: 180000,
    monthlyReturns: [1.4, 1.9, 0.8, 2.2, 1.1, 1.6, 0.9, 2.4, 1.2, 0.7, 1.8, 1.5],
    recentTrades: [
      { id: 'LT-2001', symbol: 'BTC', side: 'BUY', price: 66200, quantity: 0.5, pnlPct: 1.2 },
      { id: 'LT-2002', symbol: 'ETH', side: 'BUY', price: 3480, quantity: 30, pnlPct: 0.9 },
      { id: 'LT-2003', symbol: 'BNB', side: 'SELL', price: 585, quantity: 220, pnlPct: -0.4 },
    ],
  },
  {
    id: 3,
    name: 'DeltaHedger',
    handle: '@deltah',
    strategy: 'Futures delta hedging around spot signals',
    riskLevel: 'moderate',
    followers: 871,
    avgReturnPct: 24.3,
    maxDrawdownPct: 14.9,
    winRatePct: 66.8,
    sharpeRatio: 1.52,
    totalPnlUsdt: 198700,
    referenceEquityUsdt: 150000,
    monthlyReturns: [2.1, -1.3, 3.4, 1.8, -0.6, 2.7, 1.5, 0.9, 3.1, 2.2, -0.4, 1.9],
    recentTrades: [
      { id: 'LT-3001', symbol: 'ETH', side: 'BUY', price: 3455, quantity: 28, pnlPct: 1.4 },
      { id: 'LT-3002', symbol: 'BTC', side: 'SELL', price: 67400, quantity: 0.4, pnlPct: -2.1 },
      { id: 'LT-3003', symbol: 'BTC', side: 'BUY', price: 66800, quantity: 0.7, pnlPct: 2.3 },
      { id: 'LT-3004', symbol: 'ETH', side: 'SELL', price: 3510, quantity: 52, pnlPct: 0.6 },
    ],
  },
  {
    id: 4,
    name: 'MomentumMax',
    handle: '@mommax',
    strategy: 'High-leverage momentum scalping, wide stops',
    riskLevel: 'aggressive',
    followers: 542,
    avgReturnPct: 51.2,
    maxDrawdownPct: 34.8,
    winRatePct: 54.3,
    sharpeRatio: 1.12,
    totalPnlUsdt: 265900,
    referenceEquityUsdt: 90000,
    monthlyReturns: [6.8, 4.2, -5.1, 8.4, 3.3, -2.9, 7.1, 5.5, -3.6, 9.2, 4.8, -1.4],
    recentTrades: [
      { id: 'LT-4001', symbol: 'BTC', side: 'BUY', price: 64800, quantity: 1.2, pnlPct: 6.1 },
      { id: 'LT-4002', symbol: 'BNB', side: 'BUY', price: 558, quantity: 400, pnlPct: 3.4 },
      { id: 'LT-4003', symbol: 'ETH', side: 'SELL', price: 3560, quantity: 60, pnlPct: -4.7 },
    ],
  },
  {
    id: 5,
    name: 'TrendRider',
    handle: '@trendride',
    strategy: 'Turtle-style trend following on daily closes',
    riskLevel: 'moderate',
    followers: 1620,
    avgReturnPct: 29.8,
    maxDrawdownPct: 18.2,
    winRatePct: 58.9,
    sharpeRatio: 1.41,
    totalPnlUsdt: 342100,
    referenceEquityUsdt: 220000,
    monthlyReturns: [2.9, 3.5, 1.1, -2.2, 4.7, 2.3, 0.8, 3.9, 1.6, 5.1, 2.4, 3.0],
    recentTrades: [
      { id: 'LT-5001', symbol: 'BTC', side: 'BUY', price: 65900, quantity: 0.9, pnlPct: 2.6 },
      { id: 'LT-5002', symbol: 'ETH', side: 'BUY', price: 3410, quantity: 38, pnlPct: 1.8 },
      { id: 'LT-5003', symbol: 'BTC', side: 'SELL', price: 68100, quantity: 0.5, pnlPct: -1.2 },
    ],
  },
];

const findLeader = (id) => COPY_LEADERS.find((l) => l.id === Number(id));

// Simulate one new leader trade (the "signal feed" being replicated)
function generateLeaderTrade(leader) {
  const symbols = Object.keys(COPY_BASE_PRICES);
  const symbol = symbols[crypto.randomInt(symbols.length)];
  const side = crypto.randomInt(2) === 0 ? 'BUY' : 'SELL';
  const base = COPY_BASE_PRICES[symbol];
  const price = Number((base * (1 + (crypto.randomInt(200) - 100) / 1000)).toFixed(2));
  const quantity = Number((crypto.randomInt(40) + 1) * 0.1).toFixed(3);
  const pnlPct = Number(((crypto.randomInt(600) - 250) / 100).toFixed(2));
  return {
    id: `LT-${Date.now()}`,
    symbol,
    side,
    price,
    quantity,
    pnlPct,
  };
}

// GET /api/v1/copy-trading/leaderboard — top traders by selectable metric
app.get('/api/v1/copy-trading/leaderboard', auth, async (_req, res) => {
  try {
    const sortBy = String(_req.query.sortBy || 'avgReturnPct');
    const fieldMap = { avgReturnPct: 'avgReturnPct', winRatePct: 'winRatePct', sharpeRatio: 'sharpeRatio', totalPnlUsdt: 'totalPnlUsdt', followers: 'followers' };
    const field = fieldMap[sortBy] || 'avgReturnPct';
    const leaders = [...COPY_LEADERS].sort((a, b) => b[field] - a[field]);
    res.status(200).json({ status: 'success', data: { leaderboard: leaders, sortBy: field } });
  } catch (err) {
    console.error('copy trading leaderboard error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch copy trading leaderboard' } });
  }
});

// GET /api/v1/copy-trading/leaders/:id — trader profile + performance
app.get('/api/v1/copy-trading/leaders/:id', auth, async (req, res) => {
  try {
    const leader = findLeader(req.params.id);
    if (!leader) {
      return res.status(404).json({ status: 'error', message: { error: 'Leader not found' } });
    }
    res.status(200).json({ status: 'success', data: { leader } });
  } catch (err) {
    console.error('copy trading leader profile error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch leader profile' } });
  }
});

// POST /api/v1/copy-trading/follow — allocate capital to a leader
app.post('/api/v1/copy-trading/follow', auth, async (req, res) => {
  try {
    const { leader_id, allocation_usdt, max_drawdown_limit_pct } = req.body || {};
    const leader = findLeader(leader_id);
    if (!leader) {
      return res.status(404).json({ status: 'error', message: { error: 'Leader not found' } });
    }
    const allocation = Number(allocation_usdt);
    if (!Number.isFinite(allocation) || allocation < 10) {
      return res.status(400).json({ status: 'error', message: { error: 'allocation_usdt must be at least 10' } });
    }
    const ddLimit = Number(max_drawdown_limit_pct);
    if (!Number.isFinite(ddLimit) || ddLimit < 5 || ddLimit > 80) {
      return res.status(400).json({ status: 'error', message: { error: 'max_drawdown_limit_pct must be between 5 and 80' } });
    }
    const { rows: [wallet] } = await query('SELECT balances FROM wallets WHERE user_id = $1', [req.user.id]);
    const usdtBalance = Number(wallet?.balances?.USDT || 0);
    if (usdtBalance < allocation) {
      return res.status(400).json({ status: 'error', message: { error: `Insufficient USDT balance. Available: ${usdtBalance}` } });
    }
    const existing = await query('SELECT id FROM copy_follows WHERE follower_id = $1 AND leader_id = $2', [req.user.id, leader.id]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ status: 'error', message: { error: 'Already following this leader' } });
    }
    const { rows: [follow] } = await query(
      `INSERT INTO copy_follows (follower_id, leader_id, leader_name, allocation_usdt, max_drawdown_limit_pct)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, follower_id, leader_id, leader_name, allocation_usdt, max_drawdown_limit_pct, status, created_at`,
      [req.user.id, leader.id, leader.name, allocation, ddLimit]
    );
    await query(
      'INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user.id, 'copy_follow_create', JSON.stringify({ leaderId: leader.id, leaderName: leader.name, allocationUsdt: allocation, ddLimitPct: ddLimit }), req.ip]
    );
    res.status(201).json({ status: 'success', data: { follow } });
  } catch (err) {
    console.error('copy trading follow error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to follow leader' } });
  }
});

// GET /api/v1/copy-trading/follows — my active copy follows
app.get('/api/v1/copy-trading/follows', auth, async (req, res) => {
  try {
    const { rows } = await query(
      'SELECT id, leader_id, leader_name, allocation_usdt, max_drawdown_limit_pct, status, realized_pnl_usdt, created_at, updated_at FROM copy_follows WHERE follower_id = $1 ORDER BY created_at DESC',
      [req.user.id]
    );
    const follows = rows.map((f) => {
      const leader = findLeader(f.leader_id);
      return {
        ...f,
        leader: leader ? {
          id: leader.id,
          name: leader.name,
          handle: leader.handle,
          strategy: leader.strategy,
          riskLevel: leader.riskLevel,
          avgReturnPct: leader.avgReturnPct,
          maxDrawdownPct: leader.maxDrawdownPct,
          winRatePct: leader.winRatePct,
        } : null,
      };
    });
    res.status(200).json({ status: 'success', data: { follows } });
  } catch (err) {
    console.error('list copy follows error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to list copy follows' } });
  }
});

// POST /api/v1/copy-trading/follows/:id/pause — pause replication
app.post('/api/v1/copy-trading/follows/:id/pause', auth, async (req, res) => {
  try {
    const { rows: [follow] } = await query(
      `UPDATE copy_follows SET status = 'paused', updated_at = NOW() WHERE id = $1 AND follower_id = $2 AND status = 'active' RETURNING *`,
      [req.params.id, req.user.id]
    );
    if (!follow) {
      return res.status(404).json({ status: 'error', message: { error: 'Active follow not found' } });
    }
    await query(
      'INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user.id, 'copy_follow_pause', JSON.stringify({ followId: follow.id, leaderId: follow.leader_id }), req.ip]
    );
    res.status(200).json({ status: 'success', data: { follow } });
  } catch (err) {
    console.error('pause copy follow error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to pause follow' } });
  }
});

// POST /api/v1/copy-trading/follows/:id/resume — resume replication
app.post('/api/v1/copy-trading/follows/:id/resume', auth, async (req, res) => {
  try {
    const { rows: [follow] } = await query(
      `UPDATE copy_follows SET status = 'active', updated_at = NOW() WHERE id = $1 AND follower_id = $2 AND status = 'paused' RETURNING *`,
      [req.params.id, req.user.id]
    );
    if (!follow) {
      return res.status(404).json({ status: 'error', message: { error: 'Paused follow not found' } });
    }
    await query(
      'INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user.id, 'copy_follow_resume', JSON.stringify({ followId: follow.id, leaderId: follow.leader_id }), req.ip]
    );
    res.status(200).json({ status: 'success', data: { follow } });
  } catch (err) {
    console.error('resume copy follow error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to resume follow' } });
  }
});

// DELETE /api/v1/copy-trading/follows/:id — unfollow (stop + close open copies)
app.delete('/api/v1/copy-trading/follows/:id', auth, async (req, res) => {
  try {
    const { rows: [follow] } = await query(
      `UPDATE copy_follows SET status = 'stopped', updated_at = NOW() WHERE id = $1 AND follower_id = $2 AND status IN ('active', 'paused') RETURNING *`,
      [req.params.id, req.user.id]
    );
    if (!follow) {
      return res.status(404).json({ status: 'error', message: { error: 'Follow not found' } });
    }
    await query(
      `UPDATE copied_trades SET status = 'closed', closed_at = NOW() WHERE follow_id = $1 AND status = 'open'`,
      [follow.id]
    );
    await query(
      'INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user.id, 'copy_follow_stop', JSON.stringify({ followId: follow.id, leaderId: follow.leader_id }), req.ip]
    );
    res.status(200).json({ status: 'success', data: { follow } });
  } catch (err) {
    console.error('unfollow copy error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to stop following leader' } });
  }
});

// POST /api/v1/copy-trading/replicate — fetch new leader signals and mirror
// them into copied trades for the caller's active follows. Optional
// leader_id restricts the run to a single leader.
app.post('/api/v1/copy-trading/replicate', auth, async (req, res) => {
  try {
    const { leader_id } = req.body || {};
    const leaderFilter = leader_id ? findLeader(leader_id) : null;
    if (leader_id && !leaderFilter) {
      return res.status(404).json({ status: 'error', message: { error: 'Leader not found' } });
    }
    const { rows } = await query(
      `SELECT f.* FROM copy_follows f WHERE f.follower_id = $1 AND f.status = 'active'`,
      [req.user.id]
    );
    const activeFollows = rows.filter((f) => (leaderFilter ? Number(f.leader_id) === leaderFilter.id : true));
    const results = [];

    for (const follow of activeFollows) {
      const leader = findLeader(follow.leader_id);
      if (!leader) continue;
      const ratio = Number((Number(follow.allocation_usdt) / leader.referenceEquityUsdt).toFixed(6));

      const leaderTrade = generateLeaderTrade(leader);
      const copiedQuantity = Number((leaderTrade.quantity * ratio).toFixed(6));
      const slippage = 0.0005;
      const copiedPrice = Number((leaderTrade.price * (leaderTrade.side === 'BUY' ? 1 + slippage : 1 - slippage)).toFixed(2));
      const tradePnl = Number(((leaderTrade.pnlPct / 100) * Number(follow.allocation_usdt)).toFixed(2));

      const { rows: [copied] } = await query(
        `INSERT INTO copied_trades (follow_id, user_id, leader_trade_id, symbol, side, leader_price, copied_price, leader_quantity, copied_quantity, allocation_ratio, pnl_usdt)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [follow.id, req.user.id, leaderTrade.id, leaderTrade.symbol, leaderTrade.side, leaderTrade.price, copiedPrice, leaderTrade.quantity, copiedQuantity, ratio, tradePnl]
      );
      await query(
        `UPDATE copy_follows SET realized_pnl_usdt = realized_pnl_usdt + $1, updated_at = NOW() WHERE id = $2`,
        [tradePnl, follow.id]
      );

      let autoPaused = false;
      const { rows: [updatedFollow] } = await query('SELECT realized_pnl_usdt FROM copy_follows WHERE id = $1', [follow.id]);
      const realized = Number(updatedFollow?.realized_pnl_usdt || 0);
      const limitUsdt = (Number(follow.max_drawdown_limit_pct) / 100) * Number(follow.allocation_usdt);
      if (realized <= -limitUsdt) {
        await query(`UPDATE copy_follows SET status = 'paused', updated_at = NOW() WHERE id = $1`, [follow.id]);
        autoPaused = true;
      }

      results.push({
        followId: follow.id,
        leaderId: follow.leader_id,
        leaderName: leader.name,
        leaderTrade,
        copiedTrade: copied,
        allocationRatio: ratio,
        realizedPnlUsdt: realized,
        autoPaused,
      });
    }

    await query(
      'INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user.id, 'copy_replicate', JSON.stringify({ leaderId: leader_id || null, copiesMade: results.length, autoPaused: results.some((r) => r.autoPaused) }), req.ip]
    );
    res.status(200).json({ status: 'success', data: { replicated: results, total: results.length } });
  } catch (err) {
    console.error('copy trading replicate error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to replicate trades' } });
  }
});

// GET /api/v1/copy-trading/copied-trades — my replicated trades
app.get('/api/v1/copy-trading/copied-trades', auth, async (req, res) => {
  try {
    const followId = req.query.follow_id;
    let q = `SELECT t.*, f.leader_name FROM copied_trades t JOIN copy_follows f ON f.id = t.follow_id WHERE t.user_id = $1`;
    const params = [req.user.id];
    if (followId) {
      q += ` AND t.follow_id = $${params.length + 1}`;
      params.push(followId);
    }
    q += ` ORDER BY t.created_at DESC LIMIT 100`;
    const { rows } = await query(q, params);
    res.status(200).json({ status: 'success', data: { trades: rows } });
  } catch (err) {
    console.error('list copied trades error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to list copied trades' } });
  }
});

// ── Deposit & Withdrawal endpoints ──────────────────────────────────
// GET /api/v1/wallets/getBalance  ← already defined above
// GET /api/v1/deposits — list user's deposits
app.get('/api/v1/deposits', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    let { coin, status: statusQuery } = req.query;

    let q = `SELECT id, coin, amount, fee, address, txid, status, created_at FROM transactions WHERE user_id = $1 AND type = 'DEPOSIT'`;
    const params = [userId];

    if (coin) {
      q += ` AND coin = $${params.length + 1}`;
      params.push(coin);
    }
    if (statusQuery) {
      q += ` AND status = $${params.length + 1}`;
      params.push(statusQuery);
    }

    q += ` ORDER BY created_at DESC`;

    const { rows } = await query(q, params);

    res.status(200).json({
      status: 'success',
      data: { deposits: rows },
    });
  } catch (err) {
    console.error('list deposits error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch deposits' } });
  }
});

// POST /api/v1/deposits — create an idempotent pending deposit record
app.post('/api/v1/deposits', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { coin, amount, address } = req.body;
    const normalizedCoin = String(coin || '').trim().toUpperCase();
    const amountValue = String(amount ?? '').trim();
    const idempotencyKey = String(req.get('Idempotency-Key') || '').trim() || null;

    if (
      !/^[A-Z0-9]{2,10}$/.test(normalizedCoin)
      || !/^(0|[1-9]\d{0,19})(\.\d{1,8})?$/.test(amountValue)
      || !isPositiveDecimalAmount(amountValue)
    ) {
      return res.status(400).json({
        status: 'error',
        message: { error: 'A valid coin and positive amount with up to 8 decimal places are required' },
      });
    }
    if (idempotencyKey && idempotencyKey.length > 128) {
      return res.status(400).json({ status: 'error', message: { error: 'Idempotency-Key must be at most 128 characters' } });
    }

    const requestHash = crypto.createHash('sha256')
      .update(JSON.stringify({ coin: normalizedCoin, amount: amountValue, address: address || null }))
      .digest('hex');

    let { rows } = await query(
      `INSERT INTO transactions
         (user_id, type, coin, amount, address, status, idempotency_key, request_hash)
       VALUES ($1, 'DEPOSIT', $2, $3, $4, 'PENDING', $5, $6)
       ON CONFLICT (user_id, type, idempotency_key)
         WHERE idempotency_key IS NOT NULL DO NOTHING
       RETURNING id, user_id, coin, amount, address, status, created_at, request_hash`,
      [userId, normalizedCoin, amountValue, address || null, idempotencyKey, requestHash]
    );

    let deposit = rows[0];
    if (!deposit && idempotencyKey) {
      const existing = await query(
        `SELECT id, user_id, coin, amount, address, status, available_at, withdrawal_policy_snapshot, created_at, request_hash
         FROM transactions
         WHERE user_id = $1 AND type = 'DEPOSIT' AND idempotency_key = $2`,
        [userId, idempotencyKey]
      );
      deposit = existing.rows[0];
      if (deposit && deposit.request_hash !== requestHash) {
        return res.status(409).json({ status: 'error', message: { error: 'Idempotency-Key was already used for a different deposit request' } });
      }
    }
    if (!deposit) throw new Error('Unable to create deposit request');

    return res.status(201).json({
      status: 'success',
      data: { id: deposit.id, coin: deposit.coin, amount: deposit.amount, status: deposit.status, created_at: deposit.created_at },
    });
  } catch (err) {
    console.error('create deposit error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to create deposit record' } });
  }
});

// GET /api/v1/withdrawals — list user's withdrawals
app.get('/api/v1/withdrawals', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    let { coin, status: statusQuery } = req.query;

    let q = `SELECT id, coin, amount, fee, address, txid, status, available_at, withdrawal_policy_snapshot, created_at FROM transactions WHERE user_id = $1 AND type = 'WITHDRAWAL'`;
    const params = [userId];

    if (coin) {
      q += ` AND coin = $${params.length + 1}`;
      params.push(coin);
    }
    if (statusQuery) {
      q += ` AND status = $${params.length + 1}`;
      params.push(statusQuery);
    }

    q += ` ORDER BY created_at DESC`;

    const { rows } = await query(q, params);

    res.status(200).json({
      status: 'success',
      data: { withdrawals: rows },
    });
  } catch (err) {
    console.error('list withdrawals error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch withdrawals' } });
  }
});

// POST /api/v1/withdrawals — reserve wallet funds and create a pending request
app.post('/api/v1/withdrawals', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const userId = req.user.id;
    const { coin, amount, address } = req.body;
    const normalizedCoin = String(coin || '').trim().toUpperCase();
    const amountValue = String(amount ?? '').trim();
    const idempotencyKey = String(req.get('Idempotency-Key') || '').trim() || null;
    const profile = await ensureCustodyProfile(Number(userId));
    const destination = typeof address === 'string' ? address.trim() : '';
    const allowlist = Array.isArray(profile.withdrawal_allowlist) ? profile.withdrawal_allowlist : [];
    if (allowlist.length > 0 && !allowlist.includes(destination)) {
      return res.status(403).json({ status: 'error', message: { error: 'Destination is not in your custody withdrawal allowlist' } });
    }
    const availableAt = new Date(Date.now() + Number(profile.timelock_seconds || 0) * 1000);
    const policySnapshot = {
      custody_stage: profile.stage,
      policy_version: profile.policy_version,
      allowlist_enforced: allowlist.length > 0,
      timelock_seconds: Number(profile.timelock_seconds || 0),
      available_at: availableAt.toISOString()
    };

    if (
      !/^[A-Z0-9]{2,10}$/.test(normalizedCoin)
      || !/^(0|[1-9]\d{0,19})(\.\d{1,8})?$/.test(amountValue)
      || !isPositiveDecimalAmount(amountValue)
    ) {
      return res.status(400).json({
        status: 'error',
        message: { error: 'A valid coin and positive amount with up to 8 decimal places are required' },
      });
    }
    if (typeof address !== 'string' || !address.trim() || address.trim().length > 160 || /\s/.test(address.trim())) {
      return res.status(400).json({ status: 'error', message: { error: 'A valid withdrawal address is required' } });
    }
    if (idempotencyKey && idempotencyKey.length > 128) {
      return res.status(400).json({ status: 'error', message: { error: 'Idempotency-Key must be at most 128 characters' } });
    }

    const requestHash = crypto.createHash('sha256')
      .update(JSON.stringify({ coin: normalizedCoin, amount: amountValue, address: address.trim() }))
      .digest('hex');

    await client.query('BEGIN');

    const { rows: [compliancePolicy] } = await client.query(
      `SELECT u.compliance_tier, p.daily_withdrawal_limits, p.is_enabled, p.policy_version
       FROM users u
       LEFT JOIN kyc_tier_policies p ON p.tier = u.compliance_tier
       WHERE u.id = $1 FOR UPDATE OF u`,
      [userId]
    );
    if (!compliancePolicy?.is_enabled) {
      await client.query('ROLLBACK');
      return res.status(403).json({ status: 'error', message: { error: 'Your compliance tier is not enabled for withdrawals. Complete KYC and contact support.' } });
    }
    const dailyLimit = Number(compliancePolicy.daily_withdrawal_limits?.[normalizedCoin] || 0);
    if (!Number.isFinite(dailyLimit) || dailyLimit <= 0) {
      await client.query('ROLLBACK');
      return res.status(403).json({ status: 'error', message: { error: `Withdrawals are not enabled for ${normalizedCoin} on your compliance tier` } });
    }
    const { rows: [usage] } = await client.query(
      `SELECT COALESCE(SUM(amount), 0)::numeric + $3::numeric > $4::numeric AS exceeds_limit
       FROM transactions
       WHERE user_id = $1 AND coin = $2 AND type = 'WITHDRAWAL'
         AND status IN ('PENDING', 'COMPLETED')
         AND created_at >= NOW() - INTERVAL '24 hours'`,
      [userId, normalizedCoin, amountValue, dailyLimit]
    );
    if (usage.exceeds_limit) {
      await client.query('ROLLBACK');
      return res.status(403).json({ status: 'error', message: { error: 'Daily withdrawal limit exceeded for this asset' } });
    }
    policySnapshot.compliance_tier = compliancePolicy.compliance_tier;
    policySnapshot.compliance_policy_version = compliancePolicy.policy_version;

    const { rows: insertedRows } = await client.query(
      `INSERT INTO transactions
         (user_id, type, coin, amount, address, status, idempotency_key, request_hash, metadata, available_at, withdrawal_policy_snapshot)
       VALUES ($1, 'WITHDRAWAL', $2, $3, $4, 'PENDING', $5, $6, $7::jsonb, $8, $9::jsonb)
       ON CONFLICT (user_id, type, idempotency_key)
         WHERE idempotency_key IS NOT NULL DO NOTHING
       RETURNING id, user_id, coin, amount, address, status, available_at, withdrawal_policy_snapshot, created_at`,
      [userId, normalizedCoin, amountValue, address.trim(), idempotencyKey, requestHash, JSON.stringify({ funds_reserved: true, custody_policy_version: profile.policy_version, compliance_tier: compliancePolicy.compliance_tier, compliance_policy_version: compliancePolicy.policy_version }), availableAt, JSON.stringify(policySnapshot)]
    );

    let withdrawal = insertedRows[0];
    if (!withdrawal && idempotencyKey) {
      const { rows: [existing] } = await client.query(
        `SELECT id, user_id, coin, amount, address, status, available_at, withdrawal_policy_snapshot, created_at, request_hash
         FROM transactions
         WHERE user_id = $1 AND type = 'WITHDRAWAL' AND idempotency_key = $2
         FOR UPDATE`,
        [userId, idempotencyKey]
      );
      if (existing && existing.request_hash !== requestHash) {
        await client.query('ROLLBACK');
        return res.status(409).json({ status: 'error', message: { error: 'Idempotency-Key was already used for a different withdrawal request' } });
      }
      withdrawal = existing;
      await client.query('COMMIT');
      if (!withdrawal) throw new Error('Unable to create withdrawal request');
      return res.status(200).json({
        status: 'success',
        data: { id: withdrawal.id, coin: withdrawal.coin, amount: withdrawal.amount, address: withdrawal.address, status: withdrawal.status, available_at: withdrawal.available_at, withdrawal_policy_snapshot: withdrawal.withdrawal_policy_snapshot, created_at: withdrawal.created_at },
      });
    }

    const { rows: [wallet] } = await client.query(
      `SELECT *, COALESCE((balances->>$2)::numeric, 0)::text AS asset_balance FROM wallets WHERE user_id = $1 FOR UPDATE`,
      [userId, normalizedCoin]
    );
    if (!wallet) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Wallet not found' } });
    }

    const userLedgerAccount = await ensureUserLedgerAccount(client, {
      userId,
      assetCode: normalizedCoin,
      openingBalance: String(wallet.asset_balance ?? '0'),
      createdBy: userId
    });
    const withdrawalClearingAccount = await ensureLedgerAccount(client, {
      accountCode: 'platform:withdrawal-clearing',
      assetCode: normalizedCoin,
      accountType: 'CLEARING',
      metadata: { accountPurpose: 'pending-withdrawal-reservations' }
    });

    const { rows: updatedWallets } = await client.query(
      `UPDATE wallets
       SET balances = jsonb_set(
         COALESCE(balances, '{}'::jsonb),
         ARRAY[$2],
         to_jsonb(COALESCE(NULLIF(balances->>$2, '')::numeric, 0) - $3::numeric),
         TRUE
       ),
       updated_at = NOW()
       WHERE user_id = $1
         AND COALESCE(NULLIF(balances->>$2, '')::numeric, 0) >= $3::numeric
       RETURNING id`,
      [userId, normalizedCoin, amountValue]
    );
    if (!updatedWallets.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: 'Insufficient available balance' } });
    }

    await postLedgerTransactionInTransaction(client, {
      transactionRef: `withdrawal-reserve:${withdrawal.id}`,
      transactionType: 'WITHDRAWAL_RESERVE',
      scope: `ledger:withdrawal-reserve:${userId}`,
      idempotencyKey: `withdrawal:${withdrawal.id}`,
      description: 'Reserve customer wallet funds for a withdrawal request',
      createdBy: userId,
      metadata: { withdrawalId: withdrawal.id, userId, assetCode: normalizedCoin },
      entries: [
        { accountId: userLedgerAccount.id, side: 'DEBIT', assetCode: normalizedCoin, amount: amountValue },
        { accountId: withdrawalClearingAccount.id, side: 'CREDIT', assetCode: normalizedCoin, amount: amountValue }
      ]
    });

    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, created_at)
       VALUES ($1, 'WITHDRAWAL_RESERVED', $2, NOW())`,
      [userId, JSON.stringify({ withdrawal_id: withdrawal.id, coin: normalizedCoin, amount: amountValue, available_at: availableAt.toISOString(), policy_version: profile.policy_version, allowlist_enforced: allowlist.length > 0, compliance_tier: compliancePolicy.compliance_tier, compliance_policy_version: compliancePolicy.policy_version })]
    );

    await client.query('COMMIT');
    return res.status(201).json({
      status: 'success',
      data: { id: withdrawal.id, coin: withdrawal.coin, amount: withdrawal.amount, address: withdrawal.address, status: withdrawal.status, available_at: withdrawal.available_at, withdrawal_policy_snapshot: withdrawal.withdrawal_policy_snapshot, created_at: withdrawal.created_at },
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    console.error('create withdrawal error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to create withdrawal record' } });
  } finally {
    client.release();
  }
});

// ── API Key Management endpoints ──────────────────────────────────
// POST /api/v1/api-keys — create a new API key
const API_KEY_SCOPES = ['account:read', 'orders:read', 'orders:preview', 'fix:read'];

const createInstitutionalApiKeySecret = () => {
  const keyId = `ngc_${crypto.randomBytes(12).toString('hex')}`;
  const secret = `ngc_secret_${crypto.randomBytes(32).toString('hex')}`;
  return { keyId, secret, secretHash: crypto.createHash('sha256').update(secret).digest('hex'), secretPrefix: secret.slice(0, 18) };
};

// POST /api/v1/api-keys — create a key; the raw secret is returned only once
app.post('/api/v1/api-keys', auth, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const ipWhitelist = req.body?.ip_whitelist === undefined ? [] : req.body.ip_whitelist;
    const permissions = req.body?.permissions === undefined ? ['account:read', 'orders:read'] : req.body.permissions;
    const rateLimit = Number(req.body?.rate_limit_per_minute ?? 60);
    const expiresAt = req.body?.expires_at ? new Date(req.body.expires_at) : null;

    if (!name || name.length > 100) {
      return res.status(400).json({ status: 'error', message: { error: 'Name must contain 1-100 characters' } });
    }
    if (!Array.isArray(ipWhitelist) || ipWhitelist.length > 20 || ipWhitelist.some((ip) => typeof ip !== 'string' || net.isIP(ip) === 0)) {
      return res.status(400).json({ status: 'error', message: { error: 'IP allowlist must contain up to 20 valid IP addresses' } });
    }
    if (!Array.isArray(permissions) || !permissions.length || permissions.some((scope) => !API_KEY_SCOPES.includes(scope))) {
      return res.status(400).json({ status: 'error', message: { error: `Permissions must be selected from: ${API_KEY_SCOPES.join(', ')}` } });
    }
    if (!Number.isSafeInteger(rateLimit) || rateLimit < 1 || rateLimit > 10000) {
      return res.status(400).json({ status: 'error', message: { error: 'Rate limit must be between 1 and 10000 requests per minute' } });
    }
    if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date())) {
      return res.status(400).json({ status: 'error', message: { error: 'Expiry must be a valid future date' } });
    }

    const generated = createInstitutionalApiKeySecret();
    const { rows: [apiKey] } = await query(
      `INSERT INTO api_keys
         (user_id, key_id, secret_key, secret_key_hash, secret_prefix, name, ip_whitelist,
          permissions, rate_limit_per_minute, expires_at)
       VALUES ($1, $2, NULL, $3, $4, $5, $6, $7::jsonb, $8, $9)
       RETURNING id, key_id, secret_prefix, name, ip_whitelist, permissions,
                 rate_limit_per_minute, expires_at, created_at`,
      [
        req.user.id,
        generated.keyId,
        generated.secretHash,
        generated.secretPrefix,
        name,
        ipWhitelist,
        JSON.stringify([...new Set(permissions)]),
        rateLimit,
        expiresAt
      ]
    );
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'INSTITUTIONAL_API_KEY_CREATED', $2::json, $3)`,
      [req.user.id, JSON.stringify({ api_key_id: apiKey.id, key_id: apiKey.key_id, permissions: apiKey.permissions }), req.ip]
    );
    return res.status(201).json({
      status: 'success',
      data: { ...apiKey, secret_key: generated.secret, warning: 'Copy this secret now. It cannot be retrieved again.' }
    });
  } catch (err) {
    console.error('create API key error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to create API key' } });
  }
});

// GET /api/v1/api-keys — list user's keys without secrets
app.get('/api/v1/api-keys', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, key_id, secret_prefix, name, ip_whitelist, permissions, last_used,
              last_used_ip, is_active, expires_at, revoked_at, last_rotated_at,
              rate_limit_per_minute, (secret_key_hash IS NULL) AS requires_rotation, created_at
       FROM api_keys WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.user.id]
    );
    return res.status(200).json({ status: 'success', data: { api_keys: rows } });
  } catch (err) {
    console.error('list API keys error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch API keys' } });
  }
});

// POST /api/v1/api-keys/:id/rotate — revoke the previous secret immediately
app.post('/api/v1/api-keys/:id/rotate', auth, async (req, res) => {
  try {
    const keyId = Number(req.params.id);
    const generated = createInstitutionalApiKeySecret();
    const { rows: [apiKey] } = await query(
      `UPDATE api_keys
       SET secret_key = NULL, secret_key_hash = $1, secret_prefix = $2,
           last_rotated_at = NOW(), is_active = TRUE, revoked_at = NULL
       WHERE id = $3 AND user_id = $4
       RETURNING id, key_id, name, permissions, secret_prefix, last_rotated_at`,
      [generated.secretHash, generated.secretPrefix, keyId, req.user.id]
    );
    if (!apiKey) return res.status(404).json({ status: 'error', message: { error: 'API key not found' } });
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'INSTITUTIONAL_API_KEY_ROTATED', $2::json, $3)`,
      [req.user.id, JSON.stringify({ api_key_id: keyId, key_id: apiKey.key_id }), req.ip]
    );
    return res.status(200).json({
      status: 'success',
      data: { ...apiKey, secret_key: generated.secret, warning: 'Copy this secret now. The previous secret is invalid.' }
    });
  } catch (err) {
    console.error('rotate API key error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to rotate API key' } });
  }
});

// DELETE /api/v1/api-keys/:id — revoke instead of deleting audit history
app.delete('/api/v1/api-keys/:id', auth, async (req, res) => {
  try {
    const keyId = Number(req.params.id);
    const { rows: [apiKey] } = await query(
      `UPDATE api_keys SET is_active = FALSE, revoked_at = NOW()
       WHERE id = $1 AND user_id = $2 AND is_active = TRUE
       RETURNING id, key_id, revoked_at`,
      [keyId, req.user.id]
    );
    if (!apiKey) return res.status(404).json({ status: 'error', message: { error: 'Active API key not found' } });
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'INSTITUTIONAL_API_KEY_REVOKED', $2::json, $3)`,
      [req.user.id, JSON.stringify({ api_key_id: keyId, key_id: apiKey.key_id }), req.ip]
    );
    return res.status(200).json({ status: 'success', data: { ...apiKey, revoked: true } });
  } catch (err) {
    console.error('revoke API key error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to revoke API key' } });
  }
});

// API-key protected institutional read and preview endpoints. No live order route is exposed.
app.get('/api/v1/institutional/api/account', apiKeyAuth, requireApiKeyPermission('account:read'), async (req, res) => {
  try {
    const { rows: [user] } = await query(
      `SELECT id, name, email, kyc_level, created_at FROM users WHERE id = $1`,
      [req.apiKey.userId]
    );
    if (!user) return res.status(404).json({ status: 'error', message: { error: 'API key owner not found' } });
    return res.status(200).json({ status: 'success', data: { user, api_key_id: req.apiKey.keyId } });
  } catch (err) {
    console.error('institutional API account error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch institutional account' } });
  }
});

app.get('/api/v1/institutional/api/orders', apiKeyAuth, requireApiKeyPermission('orders:read'), async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, symbol, side, order_type, price, original_quantity, filled_quantity,
              average_price, status, created_at, updated_at
       FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [req.apiKey.userId]
    );
    return res.status(200).json({ status: 'success', data: { orders: rows } });
  } catch (err) {
    console.error('institutional API orders error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to fetch institutional orders' } });
  }
});

app.post('/api/v1/institutional/api/orders/preview', apiKeyAuth, requireApiKeyPermission('orders:preview'), async (req, res) => {
  try {
    const symbol = String(req.body?.symbol || '').trim().toUpperCase();
    const side = String(req.body?.side || '').trim().toUpperCase();
    const quantity = Number(req.body?.quantity);
    const price = Number(req.body?.price);
    if (!/^[A-Z0-9._/-]{2,20}$/.test(symbol) || !['BUY', 'SELL'].includes(side)
      || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Valid symbol, side, positive quantity and price are required' } });
    }
    const notional = quantity * price;
    if (!Number.isFinite(notional) || notional > 1000000) {
      return res.status(400).json({ status: 'error', message: { error: 'Preview notional exceeds the institutional API limit' } });
    }
    return res.status(200).json({
      status: 'success',
      data: {
        symbol, side, quantity, price,
        estimated_notional: Number(notional.toFixed(8)),
        requires_separate_authorization: true,
        execution_enabled: false,
        message: 'Preview only. No exchange order was submitted.'
      }
    });
  } catch (err) {
    console.error('institutional API order preview error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to preview institutional order' } });
  }
});

app.get('/api/v1/institutional/fix/conformance', apiKeyAuth, requireApiKeyPermission('fix:read'), async (_req, res) => {
  return res.status(200).json({
    status: 'success',
    data: {
      protocol: 'FIX.4.4',
      profile_version: '1.0',
      production_session_enabled: false,
      supported_message_types: ['A', '0', '1', 'D', 'F', '8'],
      required_sessions: ['Logon', 'Heartbeat', 'TestRequest', 'Logout'],
      order_flow: ['NewOrderSingle', 'ExecutionReport', 'OrderCancelRequest'],
      limitations: ['No production FIX engine is enabled.', 'This endpoint publishes the conformance profile only.']
    }
  });
});

// ── API Key authentication middleware (already defined above)

// ── Portfolio Margin & Cross-Collateralization ───────────────────────

// GET /api/v1/margin/account — get or create user's margin account
app.get('/api/v1/margin/account', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { rows: [account] } = await query(
      `SELECT * FROM margin_accounts WHERE user_id = $1`,
      [userId]
    );

    if (account) {
      return res.status(200).json({ status: 'success', data: account });
    }

    // Auto-create on first access
    const { rows: [created] } = await query(
      `INSERT INTO margin_accounts (user_id, collateral_balances, max_leverage, margin_level, is_active)
       VALUES ($1, '{}'::jsonb, 10.00, 0, TRUE)
       RETURNING *`,
      [userId]
    );

    res.status(200).json({ status: 'success', data: created });
  } catch (err) {
    console.error('Get margin account error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch margin account' } });
  }
});

// POST /api/v1/margin/transfer — transfer collateral between wallet and margin account
app.post('/api/v1/margin/transfer', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { coin, amount, direction } = req.body;
    const amt = Number(amount);
    const dir = direction === 'to_margin' ? 'to_margin' : 'from_margin';

    if (!coin || !Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'coin and positive amount required' } });
    }

    // Input validation for coin (allow only USDT, BTC, ETH)
    const SUPPORTED_COINS = ['USDT', 'BTC', 'ETH'];
    const normalizedCoin = coin.toUpperCase();
    if (!SUPPORTED_COINS.includes(normalizedCoin)) {
      return res.status(400).json({ status: 'error', message: { error: `Unsupported coin: ${normalizedCoin}. Supported: ${SUPPORTED_COINS.join(', ')}` } });
    }

    // Start transaction for atomic operations
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Validate user exists
      const { rows: [user] } = await query('SELECT id FROM users WHERE id = $1', [userId]);
      if (!user) {
        await client.query('ROLLBACK');
        return res.status(404).json({ status: 'error', message: { error: 'User not found' } });
      }

      // Ensure margin account exists
      const { rows: [acct] } = await client.query(`SELECT * FROM margin_accounts WHERE user_id = $1 FOR UPDATE`, [userId]);
      if (!acct) {
        await client.query('ROLLBACK');
        return res.status(404).json({ status: 'error', message: { error: 'Margin account not found. Call GET /api/v1/margin/account first.' } });
      }

      // Get wallet with lock
      const walletResult = await client.query(`SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE`, [userId]);
      const wallet = walletResult.rows[0];
      if (!wallet) {
        await client.query('ROLLBACK');
        return res.status(404).json({ status: 'error', message: { error: 'Wallet not found' } });
      }

      const balances = JSON.parse(JSON.stringify(wallet.balances));
      const collatBalances = JSON.parse(JSON.stringify(acct.collateral_balances));

      const walletBal = Number(balances[normalizedCoin] || 0);
      const marginBal = Number(collatBalances[normalizedCoin] || 0);

      // Calculate new balances
      let newWalletBal, newMarginBal;
      if (dir === 'to_margin') {
        if (walletBal < amt) {
          await client.query('ROLLBACK');
          return res.status(400).json({ status: 'error', message: { error: `Insufficient ${normalizedCoin} in wallet` } });
        }
        newWalletBal = Number((walletBal - amt).toFixed(8));
        newMarginBal = Number((marginBal + amt).toFixed(8));
        // Validate wallet balance doesn't go negative
        if (newWalletBal < 0) newWalletBal = 0;
      } else {
        if (marginBal < amt) {
          await client.query('ROLLBACK');
          return res.status(400).json({ status: 'error', message: { error: `Insufficient ${normalizedCoin} in margin account` } });
        }
        newWalletBal = Number((walletBal + amt).toFixed(8));
        newMarginBal = Number((marginBal - amt).toFixed(8));
        // Validate margin balance doesn't go negative
        if (newMarginBal < 0) newMarginBal = 0;
      }

      // Wallet liability changes and margin collateral state commit with one balanced ledger posting.
      const ledgerDelta = dir === 'to_margin' ? (-amt).toFixed(8) : amt.toFixed(8);
      const ledgerWalletBalance = await postWalletBalanceDeltaInTransaction(client, {
        userId,
        assetCode: normalizedCoin,
        delta: ledgerDelta,
        transactionRef: `margin-transfer:${crypto.randomUUID()}`,
        transactionType: 'MARGIN_TRANSFER',
        description: dir === 'to_margin' ? 'Transfer wallet funds into margin collateral' : 'Release margin collateral to wallet',
        createdBy: userId,
        metadata: { direction: dir }
      });
      newWalletBal = Number(ledgerWalletBalance);
      await client.query(
        `UPDATE margin_accounts SET collateral_balances = $1, updated_at = NOW() WHERE user_id = $2`,
        [JSON.stringify({ ...collatBalances, [normalizedCoin]: newMarginBal }), userId]
      );

      await client.query('COMMIT');

      res.status(200).json({
        status: 'success',
        data: { coin: normalizedCoin, amount: amt, direction: dir, walletBalance: newWalletBal, marginBalance: newMarginBal },
      });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Margin transfer error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to transfer collateral' } });
  }
});

// GET /api/v1/margin/positions — list open cross-collateral positions
app.get('/api/v1/margin/positions', auth, async (req, res) => {
  try {
    const userId = req.user.id;

    // Validate user exists
    const { rows: [user] } = await query('SELECT id FROM users WHERE id = $1', [userId]);
    if (!user) {
      return res.status(404).json({ status: 'error', message: { error: 'User not found' } });
    }

    const { rows: [acct] } = await query(`SELECT id FROM margin_accounts WHERE user_id = $1`, [userId]);
    if (!acct) {
      return res.status(200).json({ status: 'success', data: { positions: [] } });
    }

    const { rows } = await query(
      `SELECT * FROM cross_collateral_positions WHERE margin_account_id = $1 ORDER BY created_at DESC`,
      [acct.id]
    );

    res.status(200).json({ status: 'success', data: { positions: rows } });
  } catch (err) {
    console.error('List margin positions error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch margin positions' } });
  }
});

// POST /api/v1/margin/position — open a new cross-collateral position
app.post('/api/v1/margin/position', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { symbol, side, entryPrice, quantity, leverage } = req.body;
    const price = Number(entryPrice);
    const qty = Number(quantity);
    const lev = Number(leverage) || 1;

    // Input validation
    if (!symbol || !side || !Number.isFinite(price) || !Number.isFinite(qty) || qty <= 0) {
      return res.status(400).json({
        status: 'error',
        message: { error: 'symbol, side, entryPrice, and positive quantity required' },
      });
    }

    // Validate side (case-insensitive)
    const normalizedSide = side.toUpperCase();
    if (normalizedSide !== 'LONG' && normalizedSide !== 'SHORT') {
      return res.status(400).json({
        status: 'error',
        message: { error: 'side must be either "LONG" or "SHORT"' },
      });
    }

    // Validate leverage
    if (!Number.isFinite(lev) || lev < 1) {
      return res.status(400).json({
        status: 'error',
        message: { error: 'leverage must be a number >= 1' },
      });
    }

    // Normalize symbol (uppercase, remove possible duplicates)
    const normalizedSymbol = symbol.trim().toUpperCase();
    if (!/^([A-Z]+)$/.test(normalizedSymbol)) {
      return res.status(400).json({
        status: 'error',
        message: { error: 'symbol can only contain uppercase letters' },
      });
    }

    // Start transaction for atomic operations
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Validate user exists
      const { rows: [user] } = await query('SELECT id FROM users WHERE id = $1', [userId]);
      if (!user) {
        await client.query('ROLLBACK');
        return res.status(404).json({ status: 'error', message: { error: 'User not found' } });
      }

      const { rows: [acct] } = await client.query(`SELECT * FROM margin_accounts WHERE user_id = $1 FOR UPDATE`, [userId]);
      if (!acct || !acct.is_active) {
        await client.query('ROLLBACK');
        return res.status(404).json({ status: 'error', message: { error: 'Active margin account not found' } });
      }

      // Check available collateral
      const collatBalances = JSON.parse(JSON.stringify(acct.collateral_balances));
      let totalCollateralUSDT = 0;

      Object.entries(collatBalances).forEach(([c, bal]) => {
        const normalizedC = c.toUpperCase();
        if (normalizedC === 'USDT') {
          totalCollateralUSDT += Number(bal);
        } else if (normalizedC === 'BTC') {
          totalCollateralUSDT += Number(bal) * 97250;
        } else if (normalizedC === 'ETH') {
          totalCollateralUSDT += Number(bal) * 3450;
        }
      });

      const requiredMargin = (price * qty) / lev;
      if (totalCollateralUSDT < requiredMargin) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          status: 'error',
          message: { error: `Insufficient collateral for required margin ${requiredMargin.toFixed(2)} USDT` },
        });
      }

      // Calculate risk metrics
      const riskMultiplier = lev > 10 ? 1.5 : 1.0;
      const normalizedMaintenanceMargin = Math.min(0.05 * riskMultiplier, 0.2);

      const { rows: [position] } = await client.query(
        `INSERT INTO cross_collateral_positions (margin_account_id, symbol, side, entry_price, quantity, maintenance_margin_req)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [acct.id, normalizedSymbol, normalizedSide, price, qty, normalizedMaintenanceMargin]
      );

      await client.query('COMMIT');

      res.status(201).json({ status: 'success', data: { position } });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Open margin position error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to open margin position' } });
  }
});

// DELETE /api/v1/margin/position/:id — close a cross-collateral position
app.delete('/api/v1/margin/position/:id', auth, async (req, res) => {
  try {
    const userId = req.user.id;

    // Validate user exists
    const { rows: [user] } = await query('SELECT id FROM users WHERE id = $1', [userId]);
    if (!user) {
      return res.status(404).json({ status: 'error', message: { error: 'User not found' } });
    }

    const { id } = req.params;
    if (!Number.isInteger(parseInt(id)) || parseInt(id) <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid position ID' } });
    }

    const { rows: [acct] } = await query(`SELECT id FROM margin_accounts WHERE user_id = $1`, [userId]);
    if (!acct) return res.status(404).json({ status: 'error', message: { error: 'Margin account not found' } });

    const { rows: [pos] } = await query(
      `SELECT * FROM cross_collateral_positions WHERE id = $1 AND margin_account_id = $2`,
      [id, acct.id]
    );
    if (!pos) return res.status(404).json({ status: 'error', message: { error: 'Position not found' } });

    // Additional security: validate position belongs to user
    if (pos.margin_account_id !== acct.id) {
      return res.status(404).json({ status: 'error', message: { error: 'Position not found' } });
    }

    await query(`DELETE FROM cross_collateral_positions WHERE id = $1`, [id]);

    res.status(200).json({ status: 'success', data: { id: pos.id, closed: true } });
  } catch (err) {
    console.error('Close margin position error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to close margin position' } });
  }
});

// GET /api/v1/margin/health — calculate margin level / health factor
app.get('/api/v1/margin/health', auth, async (req, res) => {
  try {
    const userId = req.user.id;

    // Validate user exists
    const { rows: [user] } = await query('SELECT id FROM users WHERE id = $1', [userId]);
    if (!user) {
      return res.status(404).json({ status: 'error', message: { error: 'User not found' } });
    }

    const { rows: [acct] } = await query(`SELECT * FROM margin_accounts WHERE user_id = $1`, [userId]);
    if (!acct) {
      return res.status(404).json({ status: 'error', message: { error: 'Margin account not found' } });
    }

    const { rows: positions } = await query(
      `SELECT * FROM cross_collateral_positions WHERE margin_account_id = $1`,
      [acct.id]
    );

    const collatBalances = JSON.parse(JSON.stringify(acct.collateral_balances));
    let totalEquity = 0;
    let totalMaintenance = 0;

    Object.entries(collatBalances).forEach(([c, bal]) => {
      const normalizedC = c.toUpperCase();
      if (normalizedC === 'USDT') {
        totalEquity += Number(bal);
      } else if (normalizedC === 'BTC') {
        totalEquity += Number(bal) * 97250;
      } else if (normalizedC === 'ETH') {
        totalEquity += Number(bal) * 3450;
      }
    });

    positions.forEach((p) => {
      const notional = Number(p.entry_price) * Number(p.quantity);
      totalMaintenance += notional * Number(p.maintenance_margin_req);
    });

    const marginLevel = totalMaintenance > 0 ? (totalEquity / totalMaintenance) * 100 : Infinity;
    const isLiquidationRisk = marginLevel < 100;

    res.status(200).json({
      status: 'success',
      data: {
        account: acct,
        positions,
        equity: totalEquity.toFixed(4),
        maintenanceMarginRequired: totalMaintenance.toFixed(4),
        marginLevel: marginLevel === Infinity ? '∞' : Number(marginLevel.toFixed(2)),
        isLiquidationRisk,
      },
    });
  } catch (err) {
    console.error('Margin health error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to calculate margin health' } });
  }
});

// ── Multi-Signature Custody ─────────────────────────────────────────
// Vaults require `threshold` distinct signers to approve a proposal.
// Once signed, the transfer executes atomically from the owner's wallet.

const MULTISIG_COINS = ['USDT', 'BTC', 'ETH'];

// GET /api/v1/multisig/vaults — list vaults the user owns or signs
app.get('/api/v1/multisig/vaults', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { rows: vaults } = await query(
      `SELECT v.* FROM multi_sig_vaults v
       WHERE v.owner_id = $1
          OR EXISTS (SELECT 1 FROM multi_sig_signers s WHERE s.vault_id = v.id AND s.user_id = $1)
       ORDER BY v.created_at DESC`,
      [userId]
    );
    res.status(200).json({ status: 'success', data: vaults });
  } catch (err) {
    console.error('List multisig vaults error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to list vaults' } });
  }
});

// POST /api/v1/multisig/vaults — create a vault { name, threshold }
app.post('/api/v1/multisig/vaults', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { name, threshold } = req.body;
    const t = Number(threshold);

    if (!name || typeof name !== 'string' || name.trim().length < 2 || !Number.isInteger(t) || t < 1 || t > 10) {
      return res.status(400).json({ status: 'error', message: { error: 'name (min 2 chars) and integer threshold (1-10) required' } });
    }

    const { rows: [user] } = await query('SELECT id FROM users WHERE id = $1', [userId]);
    if (!user) {
      return res.status(404).json({ status: 'error', message: { error: 'User not found' } });
    }

    const { rows: [vault] } = await query(
      `INSERT INTO multi_sig_vaults (owner_id, name, threshold, status)
       VALUES ($1, $2, $3, 'active') RETURNING *`,
      [userId, name.trim(), t]
    );

    // Creator is the first signer
    await query(
      `INSERT INTO multi_sig_signers (vault_id, user_id, label, added_by)
       VALUES ($1, $2, 'Owner', $3) ON CONFLICT (vault_id, user_id) DO NOTHING`,
      [vault.id, userId, userId]
    );

    res.status(201).json({ status: 'success', data: vault });
  } catch (err) {
    console.error('Create multisig vault error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to create vault' } });
  }
});

// POST /api/v1/multisig/vaults/:id/signers — add a signer (owner only) { userId, label }
app.post('/api/v1/multisig/vaults/:id/signers', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const vaultId = Number(req.params.id);
    const { userId: targetUserId, label } = req.body;
    const targetId = Number(targetUserId);

    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Valid userId (integer) required' } });
    }

    const { rows: [vault] } = await query(
      `SELECT * FROM multi_sig_vaults WHERE id = $1 AND owner_id = $2`,
      [vaultId, userId]
    );
    if (!vault) {
      return res.status(404).json({ status: 'error', message: { error: 'Vault not found or you are not the owner' } });
    }

    const { rows: [signerUser] } = await query('SELECT id FROM users WHERE id = $1', [targetId]);
    if (!signerUser) {
      return res.status(404).json({ status: 'error', message: { error: 'Signer user not found' } });
    }

    await query(
      `INSERT INTO multi_sig_signers (vault_id, user_id, label, added_by)
       VALUES ($1, $2, $3, $4) ON CONFLICT (vault_id, user_id) DO NOTHING`,
      [vaultId, targetId, label || null, userId]
    );

    const { rows: signers } = await query(
      `SELECT s.id, s.user_id, s.label, s.added_at, u.name AS signer_name
       FROM multi_sig_signers s JOIN users u ON u.id = s.user_id
       WHERE s.vault_id = $1 ORDER BY s.added_at`,
      [vaultId]
    );

    res.status(201).json({ status: 'success', data: signers });
  } catch (err) {
    console.error('Add multisig signer error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to add signer' } });
  }
});

// GET /api/v1/multisig/vaults/:id — vault detail: signers + open proposals
app.get('/api/v1/multisig/vaults/:id', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const vaultId = Number(req.params.id);

    const { rows: [vault] } = await query(
      `SELECT v.* FROM multi_sig_vaults v
       WHERE v.id = $1
         AND (v.owner_id = $2 OR EXISTS (
           SELECT 1 FROM multi_sig_signers s WHERE s.vault_id = v.id AND s.user_id = $2
         ))`,
      [vaultId, userId]
    );
    if (!vault) {
      return res.status(404).json({ status: 'error', message: { error: 'Vault not found' } });
    }

    const { rows: signers } = await query(
      `SELECT s.id, s.user_id, s.label, s.added_at, u.name AS signer_name
       FROM multi_sig_signers s JOIN users u ON u.id = s.user_id
       WHERE s.vault_id = $1 ORDER BY s.added_at`,
      [vaultId]
    );

    const { rows: proposals } = await query(
      `SELECT p.*, u.name AS initiator_name FROM multi_sig_proposals p
       JOIN users u ON u.id = p.initiator_id
       WHERE p.vault_id = $1 ORDER BY p.created_at DESC LIMIT 50`,
      [vaultId]
    );

    res.status(200).json({ status: 'success', data: { vault, signers, proposals } });
  } catch (err) {
    console.error('Get multisig vault error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch vault' } });
  }
});

// GET /api/v1/multisig/proposals — all proposals the user has signed or initiated
app.get('/api/v1/multisig/proposals', auth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { rows } = await query(
      `SELECT p.* FROM multi_sig_proposals p
       WHERE p.initiator_id = $1
          OR EXISTS (
            SELECT 1 FROM multi_sig_signers s
            WHERE s.vault_id = p.vault_id AND s.user_id = $1
          )
       ORDER BY p.created_at DESC LIMIT 50`,
      [userId]
    );
    res.status(200).json({ status: 'success', data: rows });
  } catch (err) {
    console.error('List multisig proposals error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to list proposals' } });
  }
});

// POST /api/v1/multisig/proposals — create an immutable approval proposal
app.post('/api/v1/multisig/proposals', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const userId = Number(req.user.id);
    const { vaultId, coin, amount, destination, description } = req.body;
    const vid = Number(vaultId);
    const amountValue = String(amount ?? '').trim();
    const normalizedCoin = String(coin || '').trim().toUpperCase();
    const normalizedDestination = typeof destination === 'string' ? destination.trim() : '';
    const normalizedDescription = typeof description === 'string' ? description.trim() : '';

    if (!Number.isSafeInteger(vid) || vid <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'A valid vaultId is required' } });
    }
    if (!/^(0|[1-9]\d{0,9})(\.\d{1,8})?$/.test(amountValue) || Number(amountValue) <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Amount must be positive with up to 8 decimal places and fit the custody amount limit' } });
    }
    if (!MULTISIG_COINS.includes(normalizedCoin)) {
      return res.status(400).json({ status: 'error', message: { error: `Unsupported coin. Supported: ${MULTISIG_COINS.join(', ')}` } });
    }
    if (!normalizedDestination || normalizedDestination.length > 128) {
      return res.status(400).json({ status: 'error', message: { error: 'A destination of 1-128 characters is required' } });
    }
    if (normalizedDescription.length > 255) {
      return res.status(400).json({ status: 'error', message: { error: 'Description must be at most 255 characters' } });
    }

    await client.query('BEGIN');
    const { rows: [vault] } = await client.query(
      'SELECT * FROM multi_sig_vaults WHERE id = $1 AND status = $2 FOR UPDATE',
      [vid, 'active']
    );
    if (!vault) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Active vault not found' } });
    }

    const { rows: [isSigner] } = await client.query(
      'SELECT 1 FROM multi_sig_signers WHERE vault_id = $1 AND user_id = $2',
      [vid, userId]
    );
    if (!isSigner) {
      await client.query('ROLLBACK');
      return res.status(403).json({ status: 'error', message: { error: 'You are not a signer of this vault' } });
    }

    const payloadSnapshot = {
      vaultId: vid,
      ownerId: Number(vault.owner_id),
      initiatorId: userId,
      coin: normalizedCoin,
      amount: amountValue,
      destination: normalizedDestination,
      description: normalizedDescription
    };
    const payloadHash = crypto.createHash('sha256').update(JSON.stringify(payloadSnapshot)).digest('hex');
    const signatures = JSON.stringify([String(userId)]);
    const thresholdMet = Number(vault.threshold) <= 1;
    const initialStatus = thresholdMet ? 'ready' : 'pending';

    const { rows: [proposal] } = await client.query(
      `INSERT INTO multi_sig_proposals
         (vault_id, initiator_id, coin, amount, destination, description, status,
          signatures, signed_count, payload_hash, payload_snapshot, ready_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 1, $9, $10::jsonb,
               CASE WHEN $7 = 'ready' THEN NOW() ELSE NULL END)
       RETURNING *`,
      [
        vid, userId, normalizedCoin, amountValue, normalizedDestination,
        normalizedDescription || null, initialStatus, signatures,
        payloadHash, JSON.stringify(payloadSnapshot)
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'MULTISIG_PROPOSAL_CREATED', $2, $3)`,
      [userId, JSON.stringify({ proposal_id: proposal.id, vault_id: vid, payload_hash: payloadHash, status: initialStatus }), req.ip]
    );

    await client.query('COMMIT');
    return res.status(201).json({
      status: 'success',
      data: {
        ...proposal,
        ready: thresholdMet,
        executed: false,
        executionRequired: true
      }
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    console.error('Create multisig proposal error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to create proposal' } });
  } finally {
    client.release();
  }
});

// POST /api/v1/multisig/proposals/:id/sign — record an authenticated signer approval
app.post('/api/v1/multisig/proposals/:id/sign', auth, async (req, res) => {
  const userId = Number(req.user.id);
  const proposalId = Number(req.params.id);
  const client = await pool.connect();

  try {
    if (!Number.isSafeInteger(proposalId) || proposalId <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid proposal id' } });
    }

    await client.query('BEGIN');
    const { rows: [proposal] } = await client.query(
      'SELECT * FROM multi_sig_proposals WHERE id = $1 FOR UPDATE',
      [proposalId]
    );
    if (!proposal) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Proposal not found' } });
    }
    if (proposal.status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: `Proposal is ${proposal.status}, cannot approve` } });
    }

    const { rows: [vault] } = await client.query(
      'SELECT * FROM multi_sig_vaults WHERE id = $1 FOR UPDATE',
      [proposal.vault_id]
    );
    if (!vault || vault.status !== 'active') {
      await client.query('ROLLBACK');
      return res.status(409).json({ status: 'error', message: { error: 'Vault is not active' } });
    }

    const { rows: [isSigner] } = await client.query(
      'SELECT 1 FROM multi_sig_signers WHERE vault_id = $1 AND user_id = $2',
      [proposal.vault_id, userId]
    );
    if (!isSigner) {
      await client.query('ROLLBACK');
      return res.status(403).json({ status: 'error', message: { error: 'You are not a signer of this vault' } });
    }

    const approval = recordSignerApproval({
      approvals: proposal.signatures,
      signerId: userId,
      threshold: vault.threshold,
      authorized: true
    });
    const nextApprovals = approval.approvals;
    const signedCount = approval.approvalCount;
    const ready = approval.ready;
    const nextStatus = approval.status;

    await client.query(
      `UPDATE multi_sig_proposals
       SET signatures = $1::jsonb,
           signed_count = $2,
           status = $3,
           ready_at = CASE WHEN $3 = 'ready' THEN NOW() ELSE ready_at END,
           updated_at = NOW()
       WHERE id = $4`,
      [JSON.stringify(nextApprovals), signedCount, nextStatus, proposalId]
    );

    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'MULTISIG_APPROVAL_RECORDED', $2, $3)`,
      [userId, JSON.stringify({ proposal_id: proposalId, payload_hash: proposal.payload_hash, approval_count: signedCount, threshold: Number(vault.threshold), status: nextStatus }), req.ip]
    );

    await client.query('COMMIT');
    return res.status(200).json({
      status: 'success',
      data: {
        proposalId,
        status: nextStatus,
        approvals: nextApprovals,
        signedCount,
        threshold: Number(vault.threshold),
        ready,
        executed: false,
        executionRequired: true
      }
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    const status = err.statusCode || 500;
    if (status === 500) console.error('Multisig approval error:', err.message);
    return res.status(status).json({ status: 'error', message: { error: status === 500 ? 'Failed to record approval' : err.message } });
  } finally {
    client.release();
  }
});

// POST /api/v1/multisig/proposals/:id/reject — cancel a proposal before external execution
app.post('/api/v1/multisig/proposals/:id/reject', auth, async (req, res) => {
  const userId = Number(req.user.id);
  const proposalId = Number(req.params.id);
  const client = await pool.connect();

  try {
    if (!Number.isSafeInteger(proposalId) || proposalId <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Invalid proposal id' } });
    }

    await client.query('BEGIN');
    const { rows: [proposal] } = await client.query(
      `SELECT p.*, v.owner_id
       FROM multi_sig_proposals p
       JOIN multi_sig_vaults v ON v.id = p.vault_id
       WHERE p.id = $1
       FOR UPDATE OF p`,
      [proposalId]
    );
    if (!proposal) {
      await client.query('ROLLBACK');
      return res.status(404).json({ status: 'error', message: { error: 'Proposal not found' } });
    }
    if (userId !== Number(proposal.initiator_id) && userId !== Number(proposal.owner_id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ status: 'error', message: { error: 'Only the initiator or vault owner may reject' } });
    }
    if (!['pending', 'ready'].includes(proposal.status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ status: 'error', message: { error: `Proposal is ${proposal.status}, cannot reject` } });
    }

    await client.query(
      `UPDATE multi_sig_proposals SET status = 'rejected', updated_at = NOW() WHERE id = $1`,
      [proposalId]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address)
       VALUES ($1, 'MULTISIG_PROPOSAL_REJECTED', $2, $3)`,
      [userId, JSON.stringify({ proposal_id: proposalId, payload_hash: proposal.payload_hash }), req.ip]
    );
    await client.query('COMMIT');
    return res.status(200).json({ status: 'success', data: { proposalId, status: 'rejected', executed: false } });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    console.error('Reject multisig proposal error:', err.message);
    return res.status(500).json({ status: 'error', message: { error: 'Failed to reject proposal' } });
  } finally {
    client.release();
  }
});

// ── Protected API endpoints (using apiAuth middleware) ───────────────
// Example: GET /api/v1/balance (accessible via API key)
app.get('/api/v1/balance', apiAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { rows: [wallet] } = await query(
      `SELECT * FROM wallets WHERE user_id = $1`,
      [userId]
    );

    res.status(200).json({
      status: 'success',
      data: wallet ? { balance: wallet.balances } : { balance: {} },
    });
  } catch (err) {
    console.error('API balance error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch balance' } });
  }
});

// GET /api/v1/orderbook/:pair — best bid/ask depth
app.get('/api/v1/orderbook/:pair', (req, res) => {
  const pair = req.params.pair;

  if (!SUPPORTED_PAIRS.includes(pair)) {
    return res.status(400).json({ status: 'error', message: { error: `Unsupported pair: ${pair}` } });
  }

  const book = ORDER_BOOK[pair] || { bids: [], asks: [] };

  const bids = book
    .bids
    .slice()
    .sort((a, b) => b[0] - a[0])
    .slice(0, 10)
    .map(([price, amount]) => ({ price: Number(price).toFixed(8), amount: Number(amount).toFixed(4) }));

  const asks = book
    .asks
    .slice()
    .sort((a, b) => a[0] - b[0])
    .slice(0, 10)
    .map(([price, amount]) => ({ price: Number(price).toFixed(8), amount: Number(amount).toFixed(4) }));

  res.status(200).json({
    status: 'success',
    data: { pair, bids, asks },
  });
});

// ── Algo Execution Desk — TWAP / VWAP order slicing (#4) ───────────
// Parent algo orders split a large intent into timed slices. The slice
// scheduler (registered in start()) fills each due slice at the mark
// price with wallet settlement and referral credit.
const ALGO_FEE_RATE = 0.001;
const ALGO_STRATEGIES = ['TWAP', 'VWAP'];

function distributeStrategyQuantities(strategy, totalQuantity, sliceCount) {
  const round6 = (x) => Number(x.toFixed(6));
  if (strategy === 'VWAP') {
    // Volume-profile weighting: heaviest slice in the middle of the window
    const weights = Array.from({ length: sliceCount }, (_, i) => 1 + Math.cos((Math.PI * i) / (sliceCount - 1)));
    const weightSum = weights.reduce((a, b) => a + b, 0);
    const quantities = weights.map((w) => round6((totalQuantity * w) / weightSum));
    const assigned = quantities.reduce((a, b) => a + b, 0);
    quantities[sliceCount - 1] = round6(quantities[sliceCount - 1] + (totalQuantity - assigned));
    return quantities;
  }
  const base = round6(totalQuantity / sliceCount);
  const quantities = Array.from({ length: sliceCount }, () => base);
  const assigned = base * sliceCount;
  quantities[sliceCount - 1] = round6(quantities[sliceCount - 1] + (totalQuantity - assigned));
  return quantities;
}

async function settleAlgoSlice(order, slice, price) {
  const notionalUsdt = Number((Number(slice.quantity) * price).toFixed(2));
  const feeUsdt = Number((notionalUsdt * ALGO_FEE_RATE).toFixed(2));
  const coin = order.pair.split('/')[0].toUpperCase();
  const client = await pool.connect();
  let settled = false;

  try {
    await client.query('BEGIN');
    const { rows: [lockedSlice] } = await client.query(
      'SELECT id, status, quantity FROM algo_slices WHERE id = $1 FOR UPDATE',
      [slice.id]
    );
    if (!lockedSlice || lockedSlice.status !== 'PENDING') {
      await client.query('ROLLBACK');
      return;
    }
    const { rows: [lockedOrder] } = await client.query(
      'SELECT id, user_id, pair, side, filled_quantity, total_quantity, avg_price FROM algo_orders WHERE id = $1 FOR UPDATE',
      [order.id]
    );
    if (!lockedOrder || lockedOrder.status !== 'RUNNING') {
      await client.query('ROLLBACK');
      return;
    }

    const quantityText = Number(lockedSlice.quantity).toFixed(8);
    if (lockedOrder.side === 'BUY') {
      const totalCost = (notionalUsdt + feeUsdt).toFixed(8);
      await postWalletBalanceDeltaInTransaction(client, {
        userId: lockedOrder.user_id,
        assetCode: 'USDT',
        delta: `-${totalCost}`,
        transactionRef: `algo-slice:${lockedSlice.id}:USDT`,
        transactionType: 'ALGO_SLICE_SETTLEMENT',
        description: 'TWAP/VWAP buy slice quote-asset debit',
        metadata: { orderId: lockedOrder.id, sliceId: lockedSlice.id, pair: lockedOrder.pair }
      });
      await postWalletBalanceDeltaInTransaction(client, {
        userId: lockedOrder.user_id,
        assetCode: coin,
        delta: quantityText,
        transactionRef: `algo-slice:${lockedSlice.id}:${coin}`,
        transactionType: 'ALGO_SLICE_SETTLEMENT',
        description: 'TWAP/VWAP buy slice base-asset credit',
        metadata: { orderId: lockedOrder.id, sliceId: lockedSlice.id, pair: lockedOrder.pair }
      });
    } else {
      const netProceeds = (notionalUsdt - feeUsdt).toFixed(8);
      if (Number(netProceeds) <= 0) throw new Error('ALGO fee must be lower than slice notional');
      await postWalletBalanceDeltaInTransaction(client, {
        userId: lockedOrder.user_id,
        assetCode: coin,
        delta: `-${quantityText}`,
        transactionRef: `algo-slice:${lockedSlice.id}:${coin}`,
        transactionType: 'ALGO_SLICE_SETTLEMENT',
        description: 'TWAP/VWAP sell slice base-asset debit',
        metadata: { orderId: lockedOrder.id, sliceId: lockedSlice.id, pair: lockedOrder.pair }
      });
      await postWalletBalanceDeltaInTransaction(client, {
        userId: lockedOrder.user_id,
        assetCode: 'USDT',
        delta: netProceeds,
        transactionRef: `algo-slice:${lockedSlice.id}:USDT`,
        transactionType: 'ALGO_SLICE_SETTLEMENT',
        description: 'TWAP/VWAP sell slice quote-asset credit',
        metadata: { orderId: lockedOrder.id, sliceId: lockedSlice.id, pair: lockedOrder.pair }
      });
    }

    await client.query(
      `UPDATE algo_slices
       SET status = 'FILLED', execution_price = $2, notional_usdt = $3, fee_usdt = $4, filled_at = NOW()
       WHERE id = $1`,
      [lockedSlice.id, price, notionalUsdt, feeUsdt]
    );
    const newFilled = Number(lockedOrder.filled_quantity) + Number(lockedSlice.quantity);
    const newAvg = Number(lockedOrder.avg_price || 0) > 0
      ? Number(((Number(lockedOrder.avg_price) * Number(lockedOrder.filled_quantity) + price * Number(lockedSlice.quantity)) / newFilled).toFixed(8))
      : price;
    await client.query(
      `UPDATE algo_orders
       SET filled_quantity = $2, total_notional = total_notional + $3, total_fee = total_fee + $4,
           avg_price = $5, last_slice_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [lockedOrder.id, newFilled, notionalUsdt, feeUsdt, newAvg]
    );
    await client.query('COMMIT');
    settled = true;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    if (/Insufficient .* wallet balance/.test(err.message)) {
      await query(
        `UPDATE algo_slices
         SET status = 'FAILED', execution_price = $2, notional_usdt = $3, fee_usdt = $4,
             note = $5, filled_at = NOW()
         WHERE id = $1 AND status = 'PENDING'`,
        [slice.id, price, notionalUsdt, feeUsdt, err.message]
      );
      return;
    }
    throw err;
  } finally {
    client.release();
  }

  if (settled) {
    await creditReferralCommission(order.user_id, order.pair, price, Number(slice.quantity), true);
  }
}

// POST /api/v1/algo/orders — create a TWAP/VWAP execution plan
app.post('/api/v1/algo/orders', auth, async (req, res) => {
  try {
    const { pair, side, strategy, totalQuantity, slices, intervalSec, limitPrice } = req.body || {};
    const sPair = String(pair || '').toUpperCase();
    if (!SUPPORTED_PAIRS.includes(sPair)) {
      return res.status(400).json({ status: 'error', message: { error: `Unsupported pair. Supported: ${SUPPORTED_PAIRS.join(', ')}` } });
    }
    const sSide = String(side || '').toUpperCase();
    if (!['BUY', 'SELL'].includes(sSide)) {
      return res.status(400).json({ status: 'error', message: { error: "Side must be 'BUY' or 'SELL'" } });
    }
    const sStrategy = String(strategy || '').toUpperCase();
    if (!ALGO_STRATEGIES.includes(sStrategy)) {
      return res.status(400).json({ status: 'error', message: { error: "Strategy must be 'TWAP' or 'VWAP'" } });
    }
    const totalQ = Number(totalQuantity);
    if (!Number.isFinite(totalQ) || totalQ <= 0) {
      return res.status(400).json({ status: 'error', message: { error: 'Total quantity must be a positive number' } });
    }
    const nSlices = Number(slices);
    if (!Number.isInteger(nSlices) || nSlices < 2 || nSlices > 50) {
      return res.status(400).json({ status: 'error', message: { error: 'Slice count must be an integer between 2 and 50' } });
    }
    const interval = Number(intervalSec);
    if (!Number.isInteger(interval) || interval < 2 || interval > 3600) {
      return res.status(400).json({ status: 'error', message: { error: 'Interval must be an integer between 2 and 3600 seconds' } });
    }
    const limit = limitPrice === undefined || limitPrice === null ? null : Number(limitPrice);
    if (limit !== null && (!Number.isFinite(limit) || limit <= 0)) {
      return res.status(400).json({ status: 'error', message: { error: 'Limit price must be a positive number' } });
    }

    const sliceQuantities = distributeStrategyQuantities(sStrategy, totalQ, nSlices);
    const client = await pool.connect();
    let order;
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `INSERT INTO algo_orders (user_id, pair, side, strategy, total_quantity, slices, interval_sec, limit_price, next_slice_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW()) RETURNING *`,
        [req.user.id, sPair, sSide, sStrategy, totalQ, nSlices, interval, limit]
      );
      order = rows[0];
      for (let i = 0; i < nSlices; i += 1) {
        await client.query(
          `INSERT INTO algo_slices (algo_order_id, slice_number, quantity, status) VALUES ($1, $2, $3, 'PENDING')`,
          [order.id, i + 1, sliceQuantities[i]]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'ALGO_ORDER_CREATED', JSON.stringify({ algoOrderId: order.id, pair: sPair, side: sSide, strategy: sStrategy, totalQuantity: String(totalQ), slices: nSlices, intervalSec: interval, limitPrice: limit }), req.ip]
    );
    res.status(201).json({ status: 'success', data: { order, sliceQuantities } });
  } catch (err) {
    console.error('algo order error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to create algo order' } });
  }
});

// GET /api/v1/algo/orders — user's algo execution plans
app.get('/api/v1/algo/orders', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT o.*,
        (SELECT COUNT(*)::int FROM algo_slices s WHERE s.algo_order_id = o.id) AS total_slices,
        (SELECT COUNT(*)::int FROM algo_slices s WHERE s.algo_order_id = o.id AND s.status = 'FILLED') AS filled_slices,
        (SELECT COUNT(*)::int FROM algo_slices s WHERE s.algo_order_id = o.id AND s.status = 'FAILED') AS failed_slices
       FROM algo_orders o
       WHERE o.user_id = $1
       ORDER BY o.created_at DESC LIMIT 100`,
      [req.user.id]
    );
    res.status(200).json({ status: 'success', data: { orders: rows } });
  } catch (err) {
    console.error('algo orders error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch algo orders' } });
  }
});

// GET /api/v1/algo/orders/:id — plan detail with slice ledger
app.get('/api/v1/algo/orders/:id', auth, async (req, res) => {
  try {
    const { rows: [order] } = await query(`SELECT * FROM algo_orders WHERE id = $1 AND user_id = $2`, [req.params.id, req.user.id]);
    if (!order) {
      return res.status(404).json({ status: 'error', message: { error: 'Algo order not found' } });
    }
    const { rows: sliceRows } = await query(`SELECT * FROM algo_slices WHERE algo_order_id = $1 ORDER BY slice_number`, [order.id]);
    res.status(200).json({ status: 'success', data: { order, slices: sliceRows } });
  } catch (err) {
    console.error('algo order detail error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch algo order' } });
  }
});

// POST /api/v1/algo/orders/:id/cancel — stop a running plan and cancel pending slices
app.post('/api/v1/algo/orders/:id/cancel', auth, async (req, res) => {
  try {
    const { rows: [order] } = await query(
      `UPDATE algo_orders SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1 AND user_id = $2 AND status = 'RUNNING' RETURNING *`,
      [req.params.id, req.user.id]
    );
    if (!order) {
      return res.status(404).json({ status: 'error', message: { error: 'Running algo order not found' } });
    }
    await query(`UPDATE algo_slices SET status = 'CANCELLED', note = 'Order cancelled' WHERE algo_order_id = $1 AND status = 'PENDING'`, [order.id]);
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'ALGO_ORDER_CANCELLED', JSON.stringify({ algoOrderId: order.id, pair: order.pair, strategy: order.strategy, filledQuantity: String(order.filled_quantity) }), req.ip]
    );
    res.status(200).json({ status: 'success', data: { order } });
  } catch (err) {
    console.error('algo cancel error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to cancel algo order' } });
  }
});

// GET /api/v1/algo/slices — user's slice execution ledger
app.get('/api/v1/algo/slices', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT s.*, o.pair, o.side, o.strategy, o.id AS algo_order_id_ref
       FROM algo_slices s
       JOIN algo_orders o ON o.id = s.algo_order_id
       WHERE o.user_id = $1
       ORDER BY s.filled_at DESC NULLS LAST, s.id DESC
       LIMIT 100`,
      [req.user.id]
    );
    res.status(200).json({ status: 'success', data: { slices: rows } });
  } catch (err) {
    console.error('algo slices error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch algo slices' } });
  }
});

// ── Mobile device registration & notification inbox ─────────────────

// POST /api/v1/mobile/devices — register (or re-register) this device
app.post('/api/v1/mobile/devices', auth, async (req, res) => {
  try {
    const { deviceToken, platform, deviceModel, appVersion, biometricEnabled } = req.body || {};
    const token = String(deviceToken || '').trim();
    if (!token) {
      return res.status(400).json({ status: 'error', message: { error: 'deviceToken is required' } });
    }
    const p = String(platform || '').toLowerCase();
    if (!['android', 'ios'].includes(p)) {
      return res.status(400).json({ status: 'error', message: { error: "platform must be 'android' or 'ios'" } });
    }
    const bio = Boolean(biometricEnabled);
    const { rows: [existing] } = await query(
      `SELECT id FROM mobile_devices WHERE user_id = $1 AND device_token = $2`,
      [req.user.id, token]
    );
    let device;
    if (existing) {
      const { rows: [updated] } = await query(
        `UPDATE mobile_devices
         SET device_model = $3, app_version = $4, biometric_enabled = $5, last_seen_at = NOW(), updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [existing.id, p, deviceModel || null, appVersion || null, bio]
      );
      device = updated;
    } else {
      const { rows: [created] } = await query(
        `INSERT INTO mobile_devices (user_id, platform, device_token, device_model, app_version, biometric_enabled, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW()) RETURNING *`,
        [req.user.id, p, token, deviceModel || null, appVersion || null, bio]
      );
      device = created;
      await query(
        `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
        [req.user.id, 'MOBILE_DEVICE_REGISTERED', JSON.stringify({ deviceId: device.id, platform: p, biometricEnabled: bio }), req.ip]
      );
    }
    res.status(201).json({ status: 'success', data: { device } });
  } catch (err) {
    console.error('mobile device register error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to register mobile device' } });
  }
});

// GET /api/v1/mobile/devices — user's registered devices
app.get('/api/v1/mobile/devices', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, platform, device_model, app_version, biometric_enabled, push_subscribed, last_seen_at, created_at
       FROM mobile_devices WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.user.id]
    );
    res.status(200).json({ status: 'success', data: { devices: rows } });
  } catch (err) {
    console.error('mobile devices error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch mobile devices' } });
  }
});

// DELETE /api/v1/mobile/devices/:id — remove a registered device
app.delete('/api/v1/mobile/devices/:id', auth, async (req, res) => {
  try {
    const { rows: [device] } = await query(
      `DELETE FROM mobile_devices WHERE id = $1 AND user_id = $2 RETURNING *`,
      [req.params.id, req.user.id]
    );
    if (!device) {
      return res.status(404).json({ status: 'error', message: { error: 'Device not found' } });
    }
    await query(
      `INSERT INTO audit_logs (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user.id, 'MOBILE_DEVICE_REMOVED', JSON.stringify({ deviceId: device.id, platform: device.platform }), req.ip]
    );
    res.status(200).json({ status: 'success', data: { device } });
  } catch (err) {
    console.error('mobile device remove error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to remove mobile device' } });
  }
});

// GET /api/v1/mobile/notifications — user's notification inbox
app.get('/api/v1/mobile/notifications', auth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT * FROM mobile_notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [req.user.id]
    );
    res.status(200).json({ status: 'success', data: { notifications: rows } });
  } catch (err) {
    console.error('mobile notifications error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to fetch notifications' } });
  }
});

// PATCH /api/v1/mobile/notifications/:id — mark a notification read
app.patch('/api/v1/mobile/notifications/:id', auth, async (req, res) => {
  try {
    const { rows: [note] } = await query(
      `UPDATE mobile_notifications SET read = TRUE WHERE id = $1 AND user_id = $2 RETURNING *`,
      [req.params.id, req.user.id]
    );
    if (!note) {
      return res.status(404).json({ status: 'error', message: { error: 'Notification not found' } });
    }
    res.status(200).json({ status: 'success', data: { notification: note } });
  } catch (err) {
    console.error('mobile notification read error:', err.message);
    res.status(500).json({ status: 'error', message: { error: 'Failed to mark notification read' } });
  }
});

// Seed a notification inbox entry for a user (called from event handlers)
async function notifyMobileUser(userId, ntype, title, body) {
  try {
    await query(
      `INSERT INTO mobile_notifications (user_id, ntype, title, body) VALUES ($1, $2, $3, $4)`,
      [userId, ntype, title, body]
    );
  } catch (err) {
    console.error('mobile notification error:', err.message);
  }
}

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

// ── Startup ────────────────────────────────────────────────────────
async function start() {
  try {
    await pool.query('SELECT 1');
    console.log('✅ PostgreSQL connected');
  } catch (err) {
    console.error('❌ PostgreSQL connection failed:', err.message);
    process.exit(1);
  }

  try {
    await initializeDatabase();
    await initializeMultiSigCustody();
    await initializeKycCompliance();
    await initializeDerivativesDesk();
    await initializeCopyTrading();
    await initializeReferralAffiliate();
    await initializeOtcDesk();
    await initializeDexAggregator();
    await initializeGamification();
    await initializeInsuranceFund();
    await initializeInstitutional();
    await initializePhase4Compliance();
    await initializeCustodyAgentGuardrails();
    await initializeProofOfReserves();
    await initializeMarginHealthSnapshots();
    await initializeSmartOrderRouter();
    await initializeMultisigExecutionBoundary();
    await initializeAlgo();
    await initializeMobile();
    await initializeLedgerFoundation();
    await initializeTransactionLifecycle();
    await initializeDurableSpotOrderBook();
    await initializeExchangeFillIntegrity();
    await initializeSpotPairExecutionConfig();
    console.log('✅ Database tables initialized');
  } catch (err) {
    console.error('❌ Database schema initialization failed; refusing to start:', err);
    process.exit(1);
    return;
  }

  try {
    await redis.connect();
  } catch {
    // The 'error' handler above already warned; proceed without cache.
  }

  const port = Number(process.env.PORT) || 5001;
  const server = http.createServer(app);

  // ── WebSocket transport and authenticated channels ─────────────────
  const io = new SocketIOServer(server, {
    cors: {
      origin: process.env.FRONTEND_URL || 'http://localhost:3000',
      methods: ['GET', 'POST'],
      credentials: true,
    },
    path: '/socket.io',
    pingInterval: 25000,
    pingTimeout: 20000,
    connectTimeout: 10000,
    maxHttpBufferSize: 1e6,
    perMessageDeflate: false,
    connectionStateRecovery: {
      maxDisconnectionDuration: 120000,
      skipMiddlewares: false
    }
  });

  const authenticateSocket = (socket, next) => {
    try {
      const token = extractSocketToken(socket.handshake);
      if (!token) return next(new Error('Authentication required'));
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const userId = Number(decoded.id);
      if (!Number.isSafeInteger(userId) || userId <= 0) return next(new Error('Invalid socket identity'));
      socket.userId = userId;
      socket.role = decoded.role;
      return next();
    } catch {
      return next(new Error('Invalid or expired token'));
    }
  };

  io.use(authenticateSocket);

  const subscriptionPolicy = createSubscriptionPolicy({ maxSubscriptions: 10, minIntervalMs: 100 });

  // ── Liquidity Router price streaming ──────────────────────────────
  let marketDataPublisher = null;
  let marketDataSubscriber = null;
  let marketDataNamespace = null;

  const broadcastPriceUpdate = (ioInstance, symbol, priceData) => {
    ioInstance.to(`price-${symbol}`).volatile.emit('price-update', {
      symbol,
      ...priceData,
      timestamp: Date.now(),
    });
  };

  const publishMarketData = (update) => {
    const pair = normalizeMarketPair(update?.pair, SUPPORTED_PAIRS);
    if (!pair || !marketDataNamespace) return;

    const payload = { ...update, pair, timestamp: Date.now() };
    if (marketDataPublisher && marketDataSubscriber) {
      marketDataPublisher.publish('nextgen:market-data', JSON.stringify(payload)).catch((err) => {
        console.warn('Market data publish failed; using local delivery:', err.message);
        marketDataNamespace.to(`market:${pair}`).volatile.emit('market:update', payload);
      });
      return;
    }
    marketDataNamespace.to(`market:${pair}`).volatile.emit('market:update', payload);
  };

  liquidityRouter.onPriceUpdate = (symbol, priceData) => {
    const pair = normalizeMarketPair(symbol, SUPPORTED_PAIRS);
    if (!pair) return;
    smartOrderRouter.setReferencePrice(pair.split('/')[0], priceData.midPrice ?? priceData.price);
    broadcastPriceUpdate(io, pair, priceData);
    publishMarketData({ pair, quote: priceData });
  };

  // ── Default namespace compatibility channel ───────────────────────
  io.on('connection', (socket) => {
    socket.on('join-price-room', (value) => {
      const pair = normalizeMarketPair(value, SUPPORTED_PAIRS);
      if (!pair) {
        socket.emit('subscription:error', { code: 'INVALID_PAIR', message: 'Unsupported market pair' });
        return;
      }
      const decision = subscriptionPolicy(socket, pair);
      if (!decision.allowed) {
        socket.emit('subscription:error', { code: decision.reason, message: 'Subscription limit reached; slow down or unsubscribe' });
        return;
      }
      socket.join(`price-${pair}`);
    });

    socket.on('leave-price-room', (value) => {
      const pair = normalizeMarketPair(value, SUPPORTED_PAIRS);
      if (!pair) return;
      socket.leave(`price-${pair}`);
      socket.data.marketSubscriptions?.delete(pair);
    });
  });

  // ── Order book namespace ──────────────────────────────────────────
  const nsp = io.of('/orderbook');
  nsp.use(authenticateSocket);

  nsp.on('connection', (socket) => {
    let currentPair = null;

    socket.on('subscribe', (value, acknowledge) => {
      const pair = normalizeMarketPair(typeof value === 'string' ? value : value?.pair, SUPPORTED_PAIRS);
      if (!pair) {
        socket.emit('subscription:error', { code: 'INVALID_PAIR', message: 'Unsupported market pair' });
        if (typeof acknowledge === 'function') acknowledge({ ok: false, code: 'INVALID_PAIR' });
        return;
      }

      const decision = subscriptionPolicy(socket, pair);
      if (!decision.allowed) {
        socket.emit('subscription:error', { code: decision.reason, message: 'Subscription limit reached; slow down or unsubscribe' });
        if (typeof acknowledge === 'function') acknowledge({ ok: false, code: decision.reason });
        return;
      }

      if (currentPair && currentPair !== pair) {
        socket.leave(currentPair);
        socket.data.marketSubscriptions?.delete(currentPair);
      }
      currentPair = pair;
      socket.join(pair);
      const book = ORDER_BOOK[pair] || { bids: [], asks: [] };
      socket.emit('snapshot', { pair, bids: book.bids, asks: book.asks, timestamp: Date.now() });
      if (typeof acknowledge === 'function') acknowledge({ ok: true, pair });
    });

    socket.on('unsubscribe', () => {
      if (currentPair) {
        socket.leave(currentPair);
        socket.data.marketSubscriptions?.delete(currentPair);
        currentPair = null;
      }
    });

    socket.on('disconnect', () => {
      if (currentPair) socket.leave(currentPair);
    });
  });

  const broadcastOrderBook = (pair) => {
    const book = ORDER_BOOK[pair] || { bids: [], asks: [] };
    nsp.to(pair).volatile.emit('update', {
      pair,
      bids: book.bids.slice().sort((a, b) => b[0] - a[0]).slice(0, 10).map(([p, a]) => [Number(p).toFixed(8), Number(a).toFixed(4)]),
      asks: book.asks.slice().sort((a, b) => a[0] - b[0]).slice(0, 10).map(([p, a]) => [Number(p).toFixed(8), Number(a).toFixed(4)]),
      ts: Date.now(),
    });
  };

  // ── Price feed namespace ──────────────────────────────────────────
  const priceNsp = io.of('/prices');
  priceNsp.use(authenticateSocket);
  const PRICE_FEED = {
    'BTC/USDT': 97250.50,
    'ETH/USDT': 3450.25,
    'BNB/USDT': 595.30,
  };
  Object.entries(PRICE_FEED).forEach(([pair, price]) => {
    smartOrderRouter.setReferencePrice(pair.split('/')[0], price);
  });

  app.get('/api/v1/markets/quotes', (_req, res) => {
    res.status(200).json({
      status: 'success',
      data: {
        quotes: Object.entries(PRICE_FEED).map(([pair, price]) => ({ pair, price: Number(price), ts: Date.now() })),
      },
    });
  });

  priceNsp.on('connection', (socket) => {
    socket.join('ticker');
  });

  // ── Canonical market-data namespace ───────────────────────────────
  marketDataNamespace = io.of('/market-data');
  marketDataNamespace.use(authenticateSocket);

  marketDataNamespace.on('connection', (socket) => {
    socket.on('market:subscribe', (value, acknowledge) => {
      const pair = normalizeMarketPair(typeof value === 'string' ? value : value?.pair, SUPPORTED_PAIRS);
      if (!pair) {
        if (typeof acknowledge === 'function') acknowledge({ ok: false, code: 'INVALID_PAIR' });
        socket.emit('market:error', { code: 'INVALID_PAIR', message: 'Unsupported market pair' });
        return;
      }

      const decision = subscriptionPolicy(socket, pair);
      if (!decision.allowed) {
        if (typeof acknowledge === 'function') acknowledge({ ok: false, code: decision.reason });
        socket.emit('market:error', { code: decision.reason, message: 'Subscription limit reached; slow down or unsubscribe' });
        return;
      }

      socket.join(`market:${pair}`);
      const book = ORDER_BOOK[pair] || { bids: [], asks: [] };
      socket.emit('market:snapshot', {
        pair,
        quote: { price: PRICE_FEED[pair] ?? null },
        orderbook: { bids: book.bids, asks: book.asks },
        timestamp: Date.now()
      });
      if (typeof acknowledge === 'function') acknowledge({ ok: true, pair });
    });

    socket.on('market:unsubscribe', (value) => {
      const pair = normalizeMarketPair(typeof value === 'string' ? value : value?.pair, SUPPORTED_PAIRS);
      if (!pair) return;
      socket.leave(`market:${pair}`);
      socket.data.marketSubscriptions?.delete(pair);
    });
  });

  // Private execution reports are always scoped to the authenticated user.
  executionNamespace = io.of('/execution');
  executionNamespace.use(authenticateSocket);
  executionNamespace.on('connection', (socket) => {
    socket.join(`user:${socket.userId}`);
    socket.emit('execution:ready', { user_id: socket.userId, timestamp: Date.now() });
  });

  // Redis Pub/Sub fans market events out to sockets connected to every app instance.
  try {
    marketDataPublisher = redis.duplicate();
    marketDataSubscriber = redis.duplicate();
    await Promise.all([marketDataPublisher.connect(), marketDataSubscriber.connect()]);
    await marketDataSubscriber.subscribe('nextgen:market-data');
    marketDataSubscriber.on('message', (channel, rawMessage) => {
      if (channel !== 'nextgen:market-data') return;
      try {
        const update = JSON.parse(rawMessage);
        const pair = normalizeMarketPair(update?.pair, SUPPORTED_PAIRS);
        if (pair) marketDataNamespace.to(`market:${pair}`).volatile.emit('market:update', update);
      } catch {
        console.warn('Ignoring malformed market data pub/sub message');
      }
    });
  } catch (err) {
    if (marketDataPublisher) marketDataPublisher.disconnect();
    if (marketDataSubscriber) marketDataSubscriber.disconnect();
    marketDataPublisher = null;
    marketDataSubscriber = null;
    console.warn('Market data Redis Pub/Sub unavailable; using local socket delivery:', err.message);
  }

  // Simulate price ticks every 2 seconds
  setInterval(async () => {
    for (const pair of Object.keys(PRICE_FEED)) {
      const drift = (Math.random() - 0.5) * 0.004; // ±0.2%
      PRICE_FEED[pair] = Number((PRICE_FEED[pair] * (1 + drift)).toFixed(2));
      smartOrderRouter.setReferencePrice(pair.split('/')[0], PRICE_FEED[pair]);
    }
    priceNsp.to('ticker').emit('tick', Object.entries(PRICE_FEED).map(([pair, price]) => ({ pair, price })));

    for (const pair of Object.keys(PRICE_FEED)) {
      const book = ORDER_BOOK[pair] || { bids: [], asks: [] };
      publishMarketData({
        pair,
        quote: { price: PRICE_FEED[pair] },
        orderbook: { bids: book.bids, asks: book.asks }
      });
    }

    // Evaluate stop / trailing-stop triggers against latest mark prices
    for (const pair of Object.keys(PRICE_FEED)) {
      const markPrice = PRICE_FEED[pair];
      const triggered = evaluateStopTriggers(pair, markPrice);
      for (const o of triggered) {
        // Remove from STOP_BOOK
        const book = STOP_BOOK[pair];
        if (book) {
          const sideBook = book[o.side];
          const idx = sideBook.findIndex(x => x.id === o.id);
          if (idx !== -1) sideBook.splice(idx, 1);
        }
        // Mark the order triggered in DB
        await query(
          `UPDATE orders SET status = 'TRIGGERED' WHERE id = $1 AND status = 'PENDING'`,
          [o.id]
        );

        if (o.type === 'stop_market') {
          // Fire as a market order immediately
          await query(
            `INSERT INTO orders (user_id, pair, side, type, price, amount, filled, status, time_in_force)
             VALUES ($1,$2,$3,'market',$4,$5,$6,'FILLED','GTC')`,
            [o.userId, pair, o.side, o.price || markPrice, o.amount, o.amount]
          );
          await query(
            `INSERT INTO trades (buy_order_id, sell_order_id, pair, price, amount)
             VALUES (
               CASE WHEN $3 = 'buy' THEN $1 ELSE NULL END,
               CASE WHEN $3 = 'sell' THEN $1 ELSE NULL END,
               $2,
               $4,
               $5
             )`,
            [null, pair, o.side, o.price || markPrice, o.amount]
          );
          await creditReferralCommission(o.userId, pair, o.price || markPrice, o.amount, true);
          if (o.ocoPartnerId) {
            await query(`UPDATE orders SET status = 'CANCELLED' WHERE id = $1 AND status = 'PENDING'`, [o.ocoPartnerId]);
          }
        } else if (o.type === 'stop_limit') {
          // Rest as a limit order on the book once triggered
          const sideBook = ORDER_BOOK[pair][o.side === 'buy' ? 'bids' : 'asks'];
          sideBook.push([o.price, o.amount]);
          broadcastOrderBook(pair);
          if (o.ocoPartnerId) {
            await query(`UPDATE orders SET status = 'CANCELLED' WHERE id = $1 AND status = 'PENDING'`, [o.ocoPartnerId]);
          }
        } else if (o.type === 'trailing_stop') {
          // Re-arm with updated high/low water mark based on new price
          const entry = {
            id: o.id,
            userId: o.userId,
            side: o.side,
            type: o.type,
            price: o.price,
            amount: o.amount,
            trigger_price: o.trigger_price,
            trailing_amount: o.trailing_amount,
            high_water_mark: o.side === 'buy' ? Math.max(o.high_water_mark || o.trigger_price, markPrice) : o.high_water_mark,
            low_water_mark: o.side === 'sell' ? Math.min(o.low_water_mark || o.trigger_price, markPrice) : o.low_water_mark,
            ocoPartnerId: o.ocoPartnerId,
          };
          // Recompute effective trigger from water mark + trailing amount
          if (o.side === 'buy') {
            entry.trigger_price = Number((entry.high_water_mark * (1 - (o.trailing_amount / 100))).toFixed(2));
          } else {
            entry.trigger_price = Number((entry.low_water_mark * (1 + (o.trailing_amount / 100))).toFixed(2));
          }
          sideBook = book[o.side];
          const ridx = sideBook.findIndex(x => x.id === o.id);
          if (ridx !== -1) sideBook.splice(ridx, 1, entry);
        }
      }
    }
  }, 2000);

  // ── Algo TWAP/VWAP slice scheduler — settles due slices at mark price ──
  setInterval(async () => {
    try {
      const { rows: due } = await query(
        `SELECT o.id AS order_id, o.user_id, o.pair, o.side, o.strategy, o.interval_sec, o.limit_price,
                o.filled_quantity, o.avg_price, o.total_quantity,
                s.id AS slice_id, s.slice_number, s.quantity AS slice_quantity
         FROM algo_orders o
         JOIN algo_slices s ON s.algo_order_id = o.id AND s.status = 'PENDING'
         WHERE o.status = 'RUNNING' AND (o.next_slice_at IS NULL OR o.next_slice_at <= NOW())
         LIMIT 50`
      );
      for (const row of due) {
        let price = Number(PRICE_FEED[row.pair] || 0);
        if (price > 0 && row.limit_price !== null) {
          price = row.side === 'BUY' ? Math.min(price, Number(row.limit_price)) : Math.max(price, Number(row.limit_price));
        }
        if (price > 0) {
          await settleAlgoSlice(
            { user_id: row.user_id, pair: row.pair, side: row.side, filled_quantity: row.filled_quantity, avg_price: row.avg_price },
            { id: row.slice_id, quantity: row.slice_quantity },
            price
          );
        }
        const { rows: [updated] } = await query(`SELECT filled_quantity, total_quantity FROM algo_orders WHERE id = $1`, [row.order_id]);
        if (Number(updated.filled_quantity) >= Number(updated.total_quantity)) {
          await query(`UPDATE algo_orders SET status = 'COMPLETED', updated_at = NOW() WHERE id = $1`, [row.order_id]);
        } else {
          await query(`UPDATE algo_orders SET next_slice_at = NOW() + make_interval(secs => $2), updated_at = NOW() WHERE id = $1`, [row.order_id, Number(row.interval_sec)]);
        }
      }
    } catch (err) {
      console.error('algo scheduler error:', err.message);
    }
  }, 5000);

  // Institutional API-key namespace: read-only order snapshots with per-event key revalidation.
  const institutionalNsp = io.of('/institutional');
  institutionalNsp.use(async (socket, next) => {
    try {
      const credentials = socket.handshake.auth || {};
      const apiKey = await authenticateApiKeyCredentials({
        pool,
        keyId: credentials.apiKeyId,
        secret: credentials.apiKeySecret,
        ipAddress: socket.handshake.address
      });
      if (!hasApiPermission(apiKey.permissions, 'orders:read')) {
        return next(new Error('Institutional WebSocket requires orders:read permission'));
      }
      socket.apiKey = apiKey;
      socket.apiKeyCredentials = {
        keyId: credentials.apiKeyId,
        secret: credentials.apiKeySecret
      };
      socket.userId = apiKey.userId;
      socket.authType = 'API_KEY';
      return next();
    } catch (err) {
      return next(new Error(err.message || 'Invalid or expired credentials'));
    }
  });

  institutionalNsp.on('connection', (socket) => {
    socket.emit('ready', {
      channel: 'institutional',
      authType: socket.authType,
      permissions: socket.apiKey?.permissions || []
    });

    socket.on('subscribe-orders', async () => {
      try {
        const verified = await authenticateApiKeyCredentials({
          pool,
          ...socket.apiKeyCredentials,
          ipAddress: socket.handshake.address
        });
        if (!hasApiPermission(verified.permissions, 'orders:read')) {
          socket.emit('institutional-error', { code: 'INSUFFICIENT_SCOPE', message: 'orders:read permission is required' });
          return;
        }
        const { rows } = await query(
          `SELECT id, symbol, side, order_type, price, original_quantity, filled_quantity,
                  average_price, status, created_at, updated_at
           FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
          [verified.userId]
        );
        socket.emit('orders-snapshot', { orders: rows, generated_at: new Date().toISOString() });
      } catch (err) {
        socket.emit('institutional-error', { code: err.statusCode === 429 ? 'RATE_LIMITED' : 'AUTH_FAILED', message: err.message });
        if (err.statusCode === 401 || err.statusCode === 403) socket.disconnect(true);
      }
    });

    socket.on('disconnect', () => {
      socket.apiKeyCredentials = null;
    });
  });

  server.listen(port, () => {
    console.log(`🚀 NextGen server running on port ${port}`);
  });

  // Sentry error handler (must be after all routes)
  app.use((err, req, res, next) => {
    Sentry.captureException(err);
    next(err);
  });

  // ── Graceful shutdown ────────────────────────────────────────────
  const shutdown = async (signal) => {
    console.log(`\n${signal} received — shutting down…`);
    server.close(async () => {
      try {
        await redis.quit();
      } catch {
        redis.disconnect();
      }
      await pool.end();
      console.log('Bye 👋');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start();

export { app, redis };
