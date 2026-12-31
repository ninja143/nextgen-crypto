# NextGen Crypto — Implementation Plan

## Project overview
NextGen Crypto is a hybrid crypto trading platform for retail and institutional customers. The implementation must be grounded in the repository's actual APIs, persistence models, risk controls, and configured provider capabilities.

## Delivery principles
- Keep one feature branch and one pull request per phase; use multiple focused commits within that branch.
- Audit existing routes, services, schemas, and UI before adding functionality.
- Never fabricate market data, balances, fees, execution results, or provider capabilities.
- Keep unconfigured external execution and custody integrations fail-closed.
- Require deterministic tests, financial-integrity checks, and accessible responsive UI validation.
- Do not deploy to production, enable live execution, broadcast transactions, or move funds as part of automated development.

## Phase status
- **Phase 0 — Foundation and ledger:** foundational persistence and ledger validation workflows are present; retain regression coverage.
- **Phase 1 — Execution:** execution validation is present; complete durable order lifecycle and settlement integration before live enablement.
- **Phase 2 — Transparency:** proof-verification workflow is present; continue auditability and evidence completeness.
- **Phase 3 — Custody and agent guardrails:** validation workflow is present; keep signing, custody and autonomous actions guarded.
- **Phase 4 — Compliance and institutional API:** compliance and institutional API validation workflow is present; provider activation remains configuration-dependent.
- **Phase 5 — Financial integrity:** financial-integrity validation workflow is present; reserve coverage and independent attestation remain release blockers until configured and evidenced.
- **Phase 6 — Platform completion:** open PR #9 contains the matching-engine and platform work. It remains incomplete until durable order lifecycle, concurrency-safe persistence, ledger-backed settlement and reconciliation are implemented and verified.

## Phase 6 acceptance gates
1. Persist orders and fills transactionally with concurrency-safe locking and idempotency.
2. Integrate matching with ledger-backed settlement; never mutate customer balances outside the audited ledger path.
3. Cover partial fills, cancellation races, duplicate submissions, rejected orders, rollback, and reconciliation with integration tests.
4. Keep external provider adapters disabled unless credentials, contracts and sandbox verification are available.
5. Pass backend tests, database integration tests, frontend lint/build, security checks and regression workflows.
6. Merge only after implementation review confirms every acceptance gate and the PR is no longer a draft.

## Remaining release-readiness work
- Verify reserve evidence and independent attestation before making solvency claims.
- Complete derivatives exposure, margin and liquidation safeguards before enabling leveraged products.
- Verify custody, KYC/AML and institutional operational controls against configured providers and documented policies.
- Complete end-to-end, accessibility, responsive-layout, performance and security validation.

## Change management
Update this document when a phase's acceptance criteria are met. A green workflow alone does not imply a phase is complete or safe to merge.

---

## Archived feature inventory
The historical feature inventory below is retained for traceability; it is not evidence that those features are implemented or currently supported.


**Current Stack:**
- **Backend**: Node.js, Express, MongoDB
- **Frontend**: React, MUI, Redux
- **Supported Coins**: 15+ (BTC, ETH, BNB, SOL, USDT, USDC, BUSD, ALGO, ADA, MATIC, SHIB, AVAX, NEAR, TRX, UNI, CAKE)
- **Key Models**: User, Wallet, Deposit, Withdraw, FriendlyTransfer, ReferenceCode
- **Existing Features**: User auth (with 2FA), wallets, tiers, deposits, withdrawals, friendly transfers, admin features, email verification, market prices via Binance API

---

## Top 20 Missing Features (Compared to Binance & Bybit)

### Tier 1: Critical for Market Competitiveness

| # | Feature | Description | Effort | Priority | Key Files/Components |
|---|---------|-------------|--------|----------|---------------------|
| 1 | **Spot Trading Engine** | Full order book with limit/market orders, order matching engine, REST API for order placement | High | 1 | `controllers/tradingController.js`, `models/order.model.js`, `routes/tradingRoutes.js`, `services/matchingEngine.js` |
| 2 | **Advanced Order Types** | Stop-loss, take-profit, OCO (One-Cancels-Other), trailing stop orders | High | 1 | `controllers/tradingController.js`, add to `models/order.model.js` |
| 3 | **Futures/Perpetual Trading** | Long/short positions with leverage, funding rates, liquidation engine | Very High | 1 | `controllers/futuresController.js`, `models/futuresPosition.model.js`, `services/liquidationEngine.js` |
| 4 | **Staking Program** | Flexible and locked staking, reward distribution, APY calculation | Medium | 2 | `controllers/stakingController.js`, `models/staking.model.js`, `routes/stakingRoutes.js` |
| 5 | **Lending Platform** | P2P or platform lending, interest accrual, borrow/lend markets | Medium | 2 | `controllers/lendingController.js`, `models/lending.model.js` |

### Tier 2: Important for User Retention

| # | Feature | Description | Effort | Priority | Key Files/Components |
|---|---------|-------------|--------|----------|---------------------|
| 6 | **Referral Program** | Referral codes, commission on referrals' trades, tiered rewards | Medium | 2 | `controllers/referenceCode.controller.js`, `models/referenceCode.model.js`, `routes/referenceRoutes.js` |
| 7 | **VIP Tier System** | Enhanced tier benefits, reduced fees, higher limits, dedicated support | Medium | 2 | `controllers/userController.js` (upgrade logic), `utils/staticData.js` |
| 8 | **Savings/Fixed-Term Deposits** | Earn interest on idle holdings, flexible & fixed-term options | Medium | 2 | `controllers/savingsController.js`, `models/savings.model.js` |
| 9 | **Margin Trading** | Cross and isolated margin modes, health monitoring | Very High | 1 | `controllers/marginController.js`, `models/marginPosition.model.js`, `services/marginEngine.js` |
| 10 | **Liquidity Pools** | Provide liquidity to trading pairs, earn LP rewards, impermanent loss protection | High | 2 | `controllers/liquidityController.js`, `models/liquidityPool.model.js` |

### Tier 3: Nice-to-Have / Differentiators

| # | Feature | Description | Effort | Priority | Key Files/Components |
|---|---------|-------------|--------|----------|---------------------|
| 11 | **API Trading** | Full-featured REST/WebSocket API for algorithmic trading, rate limiting | High | 3 | `routes/apiRoutes.js`, `controllers/apiController.js`, API docs |
| 12 | **Copy Trading** | Follow and automatically copy trades of successful traders | Medium | 3 | `controllers/copyTradingController.js`, `models/copyTrade.model.js` |
| 13 | **Insurance Fund** | Protection against counterparty defaults, insurance fund management | Medium | 3 | `controllers/insuranceController.js`, `models/insuranceFund.model.js` |
| 14 | **Social Trading/Feed** | See what others are trading, comment, like, follow traders | Low | 3 | `controllers/socialController.js`, frontend components |
| 15 | **Fiat On/Off-Ramping** | Bank transfer, card purchase/sale of crypto (fiat gateway) | High | 3 | Payment gateway integrations (MoonPay, Transak, etc.) |
| 16 | **NFT Marketplace** | Buy/sell NFTs, marketplace functionality | High | 3 | NFT models, smart contract integration, frontend marketplace |
| 17 | **Sub-Accounts/Parent-Child** | Hierarchical account structure, sub-account management | Medium | 3 | `controllers/subAccountController.js`, `models/subAccount.model.js` |
| 18 | **Advanced KYC/AML** | Document verification, enhanced verification, risk scoring | High | 3 | Verification services integration, `models/kyc.model.js` |
| 19 | **Insurance/Protection** | Product insurance, coverage for hacks or failures | Medium | 3 | `controllers/insuranceController.js` |
| 20 | **Gamification & Achievements** | Badges, achievements, leaderboards for engagement | Low | 3 | `controllers/achievementController.js`, frontend components |

---

## 6-Month Roadmap with Milestones

### Month 1: Foundation & Core Trading
- **Week 1-2**: Set up order model, basic CRUD for orders
- **Week 3-4**: Implement order matching engine (basic limit orders)
- **Week 4**: Basic spot trading API endpoints
- **Milestone**: Users can place limit and market orders, order book displays

### Month 2: Trading Engine & Order Types
- **Week 1-2**: Stop-loss and take-profit order types
- **Week 2-3**: OCO (One-Cancels-Other) orders
- **Week 3-4**: Trailing stop orders
- **Milestone**: Full suite of order types supported

### Month 3: VIP Tiers & Referrals
- **Week 1-2**: Enhance tier system with more granular benefits
- **Week 2-3**: Implement referral program with commission tracking
- **Week 3-4**: VIP tier UI improvements and benefits display
- **Milestone**: Referral commissions tracked, VIP benefits visible

### Month 4: Staking & Savings
- **Week 1-2**: Staking contract design, reward calculation
- **Week 2-3**: Fixed-term and flexible savings products
- **Week 3-4**: Staking UI and reward distribution
- **Milestone**: Users can stake assets and earn rewards

### Month 5: Advanced Features
- **Week 1-2**: Margin trading engine (basic)
- **Week 2-3**: Liquidity pool functionality
- **Week 3-4**: API trading endpoints (rate-limited)
- **Milestone**: Margin trading and liquidity provision available

### Month 6: Polish & Differentiators
- **Week 1-2**: Copy trading functionality
- **Week 2-3**: Insurance fund setup
- **Week 3-4**: Social trading features, gamification
- **Milestone**: Full feature set launched, user engagement features

---

## Detailed Feature Implementation Guides

### 1. Spot Trading Engine

**Description**: Full-order book with limit/market orders, order matching engine.

**Key Components**:
- `models/order.model.js`: Order schema with status, type, price, amount, filled, remaining, timestamp
- `services/matchingEngine.js`: Core matching logic - price/time priority, order book management
- `controllers/tradingController.js`: Order placement, cancellation, order history
- `routes/tradingRoutes.js`: REST API endpoints

**API Endpoints**:
- `POST /api/v1/trading/orders` - Place new order
- `GET /api/v1/trading/orders` - Get user's orders
- `GET /api/v1/trading/order/:id` - Get specific order
- `DELETE /api/v1/trading/orders/:id` - Cancel order
- `GET /api/v1/trading/orderbook/:symbol` - Get current order book
- `GET /api/v1/trading/trades/:symbol` - Recent trades

**Effort**: High - Requires robust matching engine, concurrency handling, order state management

---

### 2. Advanced Order Types

**Description**: Stop-loss, take-profit, OCO, trailing stop orders.

**Implementation**:
- Extend `order.model.js` with `orderType` field: `limit`, `market`, `stop`, `take-profit`, `oco`, `trailing-stop`
- Add `triggerPrice` field for conditional orders
- Implement conditional order checking on each price tick

**Key Changes**:
- `controllers/tradingController.js` - Handle order type logic
- `services/matchingEngine.js` - Add conditional order evaluation
- Frontend: New order form types in trading interface

**Effort**: High - Complex order type logic, price feed integration

---

### 3. Futures/Perpetual Trading

**Description**: Long/short positions with leverage, funding rates, liquidation engine.

**Key Components**:
- `models/futuresPosition.model.js`: Position tracking, leverage, margin, liquidation price
- `services/liquidationEngine.js`: Auto-liquidation when margin < maintenance
- `controllers/futuresController.js`: Open/close positions, adjust leverage

**Funding Rate System**:
- Periodic payment between long and short traders
- Rate calculation based on premium/discount to mark price

**API Endpoints**:
- `POST /api/v1/futures/positions` - Open position
- `GET /api/v1/futures/positions` - Get user positions
- `POST /api/v1/futures/close` - Close position
- `POST /api/v1/futures/funding` - Process funding payments

**Effort**: Very High - Complex pricing, liquidation risks, funding rate math

---

### 4. Staking Program

**Description**: Flexible and locked staking, reward distribution, APY calculation.

**Key Components**:
- `models/staking.model.js`: Stake amount, start date, lock period, reward rate
- `controllers/stakingController.js`: Stake, unstake, claim rewards
- `routes/stakingRoutes.js`: Staking API

**Staking Types**:
- **Flexible**: Instant unstake, lower APY
- **Locked**: Fixed term (30/60/90 days), higher APY, penalties for early exit

**Reward Distribution**:
- Daily reward pool distribution based on stake proportion
- Compound reward option

**Effort**: Medium - Requires reward pool management, lock period logic

---

### 5. Referral Program

**Description**: Referral codes, commission on referrals' trades, tiered rewards.

**Key Components**:
- `models/referenceCode.model.js`: Referrer, referee, commissions, tier
- `controllers/referenceCode.controller.js`: Generate code, track referrals
- `routes/referenceRoutes.js`: Referral API

**Commission Structure**:
- Trade fee percentage referred user pays to referrer
- Tiered commissions based on referrer's tier
- Lifetime commissions or time-bounded

**API Endpoints**:
- `GET /api/v1/reference/codes` - Get user's referral codes
- `POST /api/v1/reference/validate` - Validate referral code (signup)
- `GET /api/v1/reference/earnings` - Get referral earnings

**Effort**: Medium - Relatively straightforward implementation, needs UI integration

---

### 6. VIP Tier System Enhancement

**Description**: Enhanced tier benefits, reduced fees, higher limits, dedicated support.

**Current Tier System** (from staticData.js):
```javascript
exports.userTiers = [
  { tier: 0, required: 0, transferLimit: 0 },
  { tier: 1, required: 200, transferLimit: 1000 },
  { tier: 2, required: 500, transferLimit: 5000 },
  { tier: 3, required: 1000, transferLimit: 20000 },
  { tier: 4, required: 2000, transferLimit: 100000 },
  { tier: 5, required: 10000, transferLimit: 1000000 },
];
```

**Enhancements**:
- Add trading fee reductions per tier
- Higher withdrawal limits per tier
- Priority support routing
- Exclusive features access

**Fee Reduction Example**:
- Tier 0-1: 0.2% taker, 0.1% maker
- Tier 2: 0.15% taker, 0.1% maker
- Tier 3: 0.1% taker, 0.05% maker
- Tier 4-5: 0.05% taker, 0.02% maker

**Effort**: Medium - Update tier logic, add fee calculation, UI updates

---

### 7. Lending Platform

**Description**: P2P or platform lending, interest accrual, borrow/lend markets.

**Key Components**:
- `models/lending.model.js`: Loan amount, interest rate, duration, status
- `controllers/lendingController.js`: Create loan, repay, cancel
- `routes/lendingRoutes.js`: Lending API

**Lend/Borrow Markets**:
- Users can lend assets and earn interest
- Users can borrow assets against collateral
- Dynamic interest rates based supply/demand

**Interest Calculation**:
- Compound interest, accrual frequency
- Variable rates based utilization ratio

**Effort**: Medium - Interest calculation logic, risk management

---

### 8. Margin Trading

**Description**: Cross and isolated margin modes, health monitoring.

**Key Components**:
- `models/marginPosition.model.js`: Position, isolated margin, health factor
- `services/marginEngine.js`: Margin calculations, liquidation
- `controllers/marginController.js`: Adjust margin, close positions

**Margin Modes**:
- **Isolated**: Margin dedicated to specific position, max loss = isolated margin
- **Cross**: Entire wallet as collateral, liquidation at account level

**Health Factor**:
- Ratio of collateral to borrowed value
- Liquidation when health factor < 1.0

**Effort**: Very High - Complex risk management, liquidation engine

---

### 9. Liquidity Pools

**Description**: Provide liquidity to trading pairs, earn LP rewards, impermanent loss protection.

**Key Components**:
- `models/liquidityPool.model.js`: Pool, liquidity providers, rewards
- `controllers/liquidityController.js`: Provide/remove liquidity, claim rewards
- `routes/liquidityRoutes.js`: Liquidity API

**LP Rewards**:
- Trading fees distributed to LPs
- Additional token rewards (if applicable)
- IL protection bonuses

**API Endpoints**:
- `POST /api/v1/liquidity/provide` - Add liquidity
- `POST /api/v1/liquidity/remove` - Remove liquidity
- `GET /api/v1/liquidity/my-position` - Get LP position
- `GET /api/v1/liquidity/earnings` - Get earned rewards

**Effort**: High - LP token math, fee distribution, reward calculation

---

### 10. Savings/Fixed-Term Deposits

**Description**: Earn interest on idle holdings, flexible & fixed-term options.

**Key Components**:
- `models/savings.model.js`: Deposit amount, term, start date, accrued interest
- `controllers/savingsController.js`: Deposit, withdraw, claim interest
- `routes/savingsRoutes.js`: Savings API

**Savings Types**:
- **Flexible**: Instant access, lower APY
- **Fixed-term**: 30/60/90/180 days, higher APY, locked

**Interest Calculation**:
- Daily APY calculation
- Interest compounding frequency
- Auto-compound option

**Effort**: Medium - Interest calculation, term logic

---

### 11. API Trading

**Description**: Full-featured REST/WebSocket API for algorithmic trading.

**Key Components**:
- `routes/apiRoutes.js`: API v1 routes
- `controllers/apiController.js`: API key management, rate limiting
- `middleware/apiKeyAuth.js`: API key authentication

**API Features**:
- Rate limiting per API key
- Permission scopes (read-only, trade, withdraw)
- Usage statistics
- API key revocation

**Effort**: High - API security, rate limiting, documentation

---

### 12. Copy Trading

**Description**: Follow and automatically copy trades of successful traders.

**Key Components**:
- `models/copyTrade.model.js`: Leader, follower, allocation, performance
- `controllers/copyTradingController.js`: Follow/unfollow, allocation settings
- `routes/copyTradingRoutes.js`: Copy trading API

**Mechanism**:
- Users select successful traders to follow
- Allocate capital to copy
- Trades automatically replicated proportionally
- Can pause/unfollow at any time

**Effort**: Medium - Leader selection, trade replication logic

---

### 13. Insurance Fund

**Description**: Protection against counterparty defaults, insurance fund management.

**Key Components**:
- `models/insuranceFund.model.js`: Fund balance, claims paid
- `controllers/insuranceController.js`: Fund management, claims
- `routes/insuranceRoutes.js`: Insurance API

**Funding**:
- Liquidation penalties go to insurance fund
- Periodic insurance fee from traders
- Claims paid for unsuccessful liquidations

**Effort**: Medium - Fund management, claim processing

---

### 14. Social Trading/Feed

**Description**: See what others are trading, comment, like, follow traders.

**Key Components**:
- Frontend components for social feed
- `controllers/socialController.js`: Posts, comments, likes
- `models/social.model.js`: Trading posts, interactions

**Features**:
- Trading view posts
- User follow system
- Comment on trades
- Like/trade appreciation

**Effort**: Low - Mostly frontend, minimal backend

---

### 15. Fiat On/Off-Ramping

**Description**: Bank transfer, card purchase/sale of crypto (fiat gateway).

**Integration Partners**:
- MoonPay, Transak, Wyre, or similar
- KYC/AML integration
- Fiat-to-crypto and crypto-to-fiat routes

**API Endpoints** (via gateway SDK):
- `POST /api/v1/fiat/buy` - Purchase crypto with fiat
- `POST /api/v1/fiat/sell` - Sell crypto for fiat
- `GET /api/v1/fiat/quote` - Get quote for fiat amount

**Effort**: High - Payment gateway integration, KYC, compliance

---

### 16. NFT Marketplace

**Description**: Buy/sell NFTs, marketplace functionality.

**Key Components**:
- NFT smart contract integration
- `controllers/nftController.js`: List, buy, sell NFTs
- `routes/nftRoutes.js`: NFT API

**Marketplace Features**:
- Mint NFTs
- List for sale
- Buy existing NFTs
- Royalties on secondary sales
- Wallet connection for NFT storage

**Effort**: High - Smart contract, marketplace UI, wallet integration

---

### 17. Sub-Accounts/Parent-Child

**Description**: Hierarchical account structure, sub-account management.

**Key Components**:
- `models/subAccount.model.js`: Parent, sub-accounts, permissions
- `controllers/subAccountController.js`: Create, manage sub-accounts
- `routes/subAccountRoutes.js`: Sub-account API

**Features**:
- Parent account creates sub-accounts
- Sub-accounts have limited permissions
- Separate API keys per sub-account
- Transaction visibility filtering

**Effort**: Medium - Account hierarchy, permission system

---

### 18. Advanced KYC/AML

**Description**: Document verification, enhanced verification, risk scoring.

**Integration Services**:
- Jumio, Onfido, or self-verification
- Document upload and verification
- Risk scoring based on user behavior

**KYC Levels**:
- **Level 1**: Email/phone verification (current)
- **Level 2**: ID document verification
- **Level 3**: Enhanced verification, higher limits

**Effort**: High - Verification service integration, compliance

---

### 19. Gamification & Achievements

**Description**: Badges, achievements, leaderboards for engagement.

**Key Components**:
- `controllers/achievementController.js`: Achievement tracking
- `models/achievement.model.js`: Unlock criteria, rewards
- Frontend: Achievements dashboard, leaderboard

**Achievement Examples**:
- First deposit
- First trade
- 30-day streak
- Large volume trader
- Referral milestones

**Effort**: Low - Achievement logic, frontend display

---

### 20. Insurance/Protection

**Description**: Product insurance, coverage for hacks or failures.

**Key Components**:
- `controllers/insuranceController.js`: Insurance products
- Frontend: Insurance purchase, claims

**Insurance Products**:
- Custodial insurance for wallet holdings
- Trade insurance for failed executions
- Protection against platform downtime

**Effort**: Medium - Insurance product design, premium calculation

---

## Development Priority Sequence

### Phase 1 (Months 1-2): Core Trading Infrastructure
1. Spot Trading Engine + Order Book
2. Advanced Order Types (stop-loss, take-profit)
3. Order management UI

### Phase 2 (Months 3-4): User Growth & Retention
4. Referral Program
5. VIP Tier System Enhancement
6. Staking Program
7. Savings/Fixed-Term Deposits

### Phase 3 (Months 5-6): Advanced Features & Polish
8. Margin Trading (basic)
9. Liquidity Pools
10. API Trading
11. Copy Trading
12. Insurance Fund
13. Social Trading & Gamification
14. Fiat On/Off-ramping (research/integration)
15. NFT Marketplace (roadmap item)
16. Sub-Accounts & KYC/AML (roadmap item)

---

## Technical Considerations

### Database Design
- MongoDB is well-suited for flexible schemas (wallets, tiers, referrals)
- Consider adding indexes for frequently queried fields
- Transaction support for atomic operations (transfers, trades)

### Security Considerations
- All new APIs need proper authentication/authorization
- Rate limiting for trading APIs
- Input validation and sanitization
- Withdrawal confirmation requirements
- Transaction key protection

### Performance Optimizations
- Order book caching for frequent queries
- WebSocket for real-time price updates
- Batch operations for batch orders
- Database connection pooling

### Testing Requirements
- Unit tests for matching engine
- Integration tests for order flow
- Security penetration testing
- Load testing for trading APIs

---

## Team & Resources

**Recommended Team Structure**:
- 2 Backend Engineers (Node.js/Express, MongoDB)
- 1 Frontend Engineer (React, MUI)
- 1 DevOps/Infrastructure Engineer
- 1 QA Engineer

**Key Dependencies to Add**:
- `bcryptjs` (if implementing password hashing changes)
- `jsonwebtoken` (already present)
- `axios` (already present for Binance API)
- `socket.io` (for real-time updates)
- `express-rate-limit` (already present)
- Custom matching engine logic

**Estimated Timeline**: 6 months for core features, additional 3-6 months for advanced features

**Risk Mitigation**:
- Start with testnet simulation before mainnet deployment
- Implement circuit breakers for trading engine
- Gradual feature rollout with feature flags
- Comprehensive monitoring and alerting

---