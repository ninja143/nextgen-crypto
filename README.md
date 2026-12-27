# NextGen Crypto — Institutional Digital Asset Management Platform

<div align="center">

[![React](https://img.shields.io/badge/Frontend-React%2018%20%2B%20MUI%20v5-blue?style=for-the-badge&logo=react)](https://reactjs.org/)
[![Node.js](https://img.shields.io/badge/Backend-Node.js%20%2B%20Express%20ESM-green?style=for-the-badge&logo=node.js)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL-336791?style=for-the-badge&logo=postgresql)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Cache-Redis-DC382D?style=for-the-badge&logo=redis)](https://redis.io/)
[![License](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](LICENSE)

</div>

---

## 🚀 What This Platform Does

**NextGen Crypto** is an institutional-grade, high-security digital asset management and cryptocurrency portfolio platform. It bridges robust, high-performance backend infrastructure with an ultra-refined, Ledger-inspired minimalist user interface (warm paper `#FAFAF8`, deep slate ink `#0E1621`, hairline borders, and precise IBM Plex Mono typography). 

The platform enables users to securely manage cryptocurrency portfolios, execute internal and external transfers, track real-time market trends, participate in tiered membership programs, and perform administrative oversight with cryptographic integrity.

---

## 🏛️ Architecture Design

NextGen Crypto is built on a decoupled, scalable client-server architecture designed for high availability, low latency, and strict security boundaries.

```
┌────────────────────────────────────────────────────────┐
│                      Client Tier                       │
│    React SPA (CRA + react-app-rewired) & MUI v5        │
│          (Running on http://localhost:3000)            │
└──────────────────────────┬─────────────────────────────┘
                           │ HTTPS / REST (JWT in Headers)
                           ▼
┌────────────────────────────────────────────────────────┐
│                     API Gateway                        │
│          Node.js / Express ESM REST API                │
│          (Running on http://localhost:5001)            │
└──────────┬──────────────────────────┬──────────────────┘
           │                          │
           ▼                          ▼
┌────────────────────┐     ┌─────────────────────┐
│ PostgreSQL Storage │     │     Redis Cache     │
│   (Relational DB)  │     │ (Session & Caching) │
└────────────────────┘     └─────────────────────┘
```

- **Frontend Tier**: React Single Page Application utilizing Material-UI (MUI v5) with custom theme overrides, Redux state management, Formik/Yup validation, and Axios HTTP client with automatic token injection.
- **Backend Tier**: Node.js & Express (ESM modules) providing RESTful endpoints, cryptographic password hashing (`bcryptjs`), JWT issuance and verification middleware, and structured error handling.
- **Data Persistence**: PostgreSQL relational database storing user profiles, transactional ledgers, wallet balances, and authentication logs with ACID guarantees.
- **Caching Layer**: Redis (`ioredis`) for high-speed caching, session management, and rate-limiting safeguards.

---

## ✨ Core Features & Use Cases

### 1. Secure Authentication & Role-Based Access Control (RBAC)
- **Use Case**: Protects institutional assets by enforcing strict multi-layered authentication.
- **Features**: JWT-based session handling, encrypted password storage with bcrypt, Guest and User/Admin route guards (`AuthGuard`, `GuestGuard`, `RoleBasedGuard`), and secure logout routines.

### 2. Multi-Currency Wallet & Balance Management
- **Use Case**: Allows users to monitor crypto and fiat asset distributions across multiple chains in real time.
- **Features**: Current and total balance aggregation, trending asset performance indicators, dynamic balance updating via JSONB wallet structures.

### 3. Deposits, Withdrawals & Verification Workflows
- **Use Case**: Seamlessly moves funds on and off-platform while maintaining strict compliance audit trails.
- **Features**: Deposit creation with transaction hash validation, multi-step withdrawal requests, verification logs, and status tracking (`pending`, `completed`, `failed`).

### 4. Friendly Peer-to-Peer Transfers
- **Use Case**: Enables instant internal asset transfers between platform users using email or referral handles.
- **Features**: Instant ledger updates, transaction fee calculation, and friendly transfer history tracking.

### 5. Tiered Memberships & Upgrades (`MemberTiers`)
- **Use Case**: Incentivizes platform engagement through feature tiers (Starter, Premium, Institutional).
- **Features**: Dynamic tier comparison cards, upgrade modals, and tier-based benefits mapping.

### 6. Comprehensive Admin Control Center
- **Use Case**: Empowers administrators to manage platform users, review flagged transactions, and broadcast announcements.
- **Features**: User management panels, email broadcast tools, system messaging forms, and transaction audit logs.

### 7. Interactive Market Analytics & ECharts Visualization
- **Use Case**: Provides institutional traders with deep visualization of portfolio performance and market trends.
- **Features**: Responsive charting powered by Apache ECharts, custom dark/light palette adaptation, and clean metric cards.

### 8. Portfolio Margin & Cross-Collateralization
- **Use Case**: Enables leveraged trading by allowing users to collateralize assets across multiple coins and open cross-collateral positions.
- **Features**: Margin account auto-creation, wallet↔margin collateral transfers with row-level locking, open/close cross-collateral positions with leverage validation, and real-time health factor / maintenance margin / liquidation risk calculation.

### 9. Multi-Signature Custody
- **Use Case**: Institutional treasuries require multiple authorized signers to approve large withdrawals or transfers before funds leave the platform.
- **Features**: Multi-sig vault creation with configurable signing thresholds, signer management by vault owner, custody proposals that require N-of-M signatures before execution, atomic threshold execution with row-level locking and wallet debit, and full audit logging of every executed transfer.

### 10. Real-Time Price Streaming
- **Use Case**: Traders need live ticker updates without polling, especially when monitoring leveraged margin positions.
- **Features**: WebSocket price stream on the Portfolio Margin page using live exchange feeds, with automatic reconnection and per-coin tick updates.

### 11. Automated KYC/AML Compliance Engine
- **Use Case**: Onboarding must verify identity and screen for money-laundering risk before trading and withdrawal limits are lifted.
- **Features**: Document submission (ID, selfie, proof of address) through an automated verification pipeline with simulated Sumsub-style scoring, AML watchlist screening with risk scores, auto-approval at the 80-point threshold, automatic kyc_level resync (verified / pending / rejected), full verification and audit logging, and an admin review queue with manual approve/reject decisions.

### 12. Options & Derivatives Trading Desk
- **Use Case**: Advanced traders need more than spot exposure — perpetual futures with leverage and listed-style options for hedging and directional views.
- **Features**: Derivatives account with dedicated USDT collateral, perpetual futures (long/short, 1x–100x leverage, 10% initial margin, liquidation price calculation) and option positions (call/put, strike and expiry, intrinsic + time-value pricing), a Black-Scholes-style option pricing calculator (intrinsic value, time value, premium, d1/d2, breakeven, moneyness), live mark prices and unrealized PnL on open positions, atomic row-locked collateral debits/credits, a settlement ledger for open/close/liquidate actions, and full audit logging.

### 13. Advanced Institutional Liquidity Router
- **Use Case**: Institutional desks need smart order routing across centralized and decentralized venues to minimize slippage, fees, and market impact at scale.
- **Features**: Six simulated liquidity venues (Binance Spot, Kraken Pro, Coinbase Advanced, Uniswap V3, dYdX, Osmosis) with per-venue fee, depth, speed, and risk profiles, optimal-route solver with maker-rebate and impact-aware scoring, simulated execution with slippage in bps and full fee breakdown, live provider health checks, batch order execution across symbols (up to 20 orders), and a VaR-based risk analysis panel (95%/99% VaR, margin requirements, RED/YELLOW/GREEN recommendation) — all wired to the dashboard route `/liquidity-router` and streamed to clients via the existing price pipeline.

---

## 🖼️ Layouts & Interface Previews

NextGen Crypto features two primary layout paradigms tailored for conversion and deep workflow execution:

### 1. Landing Page (`Home Page.PNG`)
Designed to showcase institutional credibility, security guarantees, and high-performance capabilities with a Ledger-inspired aesthetic.
<div align="center">
  <img src="Home Page.PNG" alt="Landing Page Preview" width="800px" />
</div>

### 2. Dashboard (`dashboard.PNG`)
The core operational workspace featuring real-time wallet balances, performance charts, quick action hubs, and seamless navigation.
<div align="center">
  <img src="dashboard.PNG" alt="Dashboard Preview" width="800px" />
</div>

---

## 📦 Dependencies

### Frontend (`package.json`)
- **Core**: `react` (18.x), `react-dom`, `react-router-dom`
- **UI & Styling**: `@mui/material` (v5), `@mui/icons-material`, `@emotion/react`, `@emotion/styled`, `notistack`, `simplebar-react`
- **Charts & Animation**: `echarts`, `echarts-for-react`, `framer-motion`
- **State & Forms**: `redux`, `react-redux`, `redux-thunk`, `formik`, `yup`
- **Utilities**: `axios`, `jwt-decode`, `lodash`, `moment`, `numeral`

### Backend (`package.json`)
- **Server**: `express`, `cors`, `dotenv`
- **Database & Cache**: `pg` (PostgreSQL client), `ioredis`
- **Security & Auth**: `bcryptjs`, `jsonwebtoken`
- **Development**: `nodemon`

---

## 🏁 Getting Started & Scripts

### Prerequisites
- Node.js (v18+ recommended)
- PostgreSQL database instance
- Redis server instance

### Environment Setup
Create a `.env` file in the root directory based on `.env.example`:
```env
PORT=5001
DATABASE_URL=postgres://username:password@localhost:5432/nextgen_crypto
REDIS_URL=redis://localhost:6379
JWT_SECRET=your_super_secret_jwt_key_here
FRONTEND_URL=http://localhost:3000
```

### Installation & Execution
```bash
# Install dependencies for both client and server
npm install

# Seed default database accounts (User & Admin)
node server/seed.js

# Launch both API server (port 5001) and React client (port 3000) concurrently
npm start

# Or run them individually:
npm run server   # Backend API (nodemon)
npm run client   # React Frontend (react-app-rewired)
```

### Default Seed Accounts
- **User Account**: `user@example.com` / `User@12345`
- **Admin Account**: `admin@example.com` / `Admin@12345`

### Additional Commands
```bash
npm run build    # Build production React bundle
npm run lint     # Run ESLint validation on ./src
```

---

## 🔮 Future Development Roadmap

1. ✅ **Real-Time WebSocket Price Streaming** (shipped — see §10): Integration with live exchange feeds (Binance / CoinGecko APIs) for live ticker updates and order books.
2. ✅ **Multi-Signature Custody Integration** (shipped — see §9): Multi-sig treasury management with threshold-gated custody proposals. Hardware wallet (Ledger / Trezor) device pairing remains a future extension.
3. ✅ **Advanced Institutional Liquidity Router** (shipped — see §13): Smart order routing across decentralized and centralized liquidity pools.
4. ✅ **Automated KYC/AML Compliance Engine** (shipped — see §11): Automated identity verification and AML screening integrated into onboarding. Live third-party vendor keys (Sumsub / Persona) remain a future extension.
5. ✅ **Options & Derivatives Trading Desk** (shipped — see §12): Margin trading, perpetual futures, and risk management calculators.

---

## 📄 License

Distributed under the MIT License. See `LICENSE` for more information.
