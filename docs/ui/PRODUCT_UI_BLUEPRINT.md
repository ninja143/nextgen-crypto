# NextGen Crypto Product UI Blueprint

## Product direction

Build one React application with three role-aware workspaces:

1. **User Portal** — portfolio, markets, trading, wallet, strategies, institutional features and account security.
2. **Admin Console** — platform operations, users, markets, finance, compliance, security, approvals and audit.
3. **Liquidity Operations Center** — LP onboarding, connectivity, health, market coverage, routing eligibility, strategy allocation, execution quality and retirement.

All workspaces share branding, design tokens, navigation primitives, data-fetching conventions and accessibility standards. They do not share unrestricted navigation or permissions.

## Existing foundation

- React 17, React Router 6 and Material UI 5.
- Shared authenticated dashboard layout and sidebar.
- Existing theme supports light and dark modes.
- Existing routes include wallet, deposit, withdrawal, liquidity router, strategy allocations, algo trading, derivatives, OTC, DEX, custody, compliance, institutional APIs, proof of reserves and execution transparency.
- Existing admin routes are limited and need a dedicated workspace.
- Existing liquidity router has provider/quote/risk concepts, while backend smart routing currently exposes preview-only behavior with deterministic mock adapters. UI must label simulated, unavailable and live data distinctly.

## Navigation model

### User Portal
- Overview
- Markets
- Trade
- Orders & Trades
- Portfolio
- Wallet
  - Balances
  - Deposit
  - Withdraw
  - Transfers
  - History
- Strategies
  - Strategy Marketplace
  - My Strategies
  - Copy Trading
  - Algo Trading
- Institutional
  - Subaccounts
  - API Keys
  - OTC
  - Derivatives
- Security & Verification
- Rewards & Referrals
- Help & Support
- Settings

### Admin Console
- Operations Overview
- User & Account Management
- Market Management
- Trading Operations
- Financial Operations
- Deposits & Withdrawals
- Compliance & KYC/AML
- Risk & Surveillance
- Custody & Reserves
- Institutional Accounts
- Fees & Revenue
- Security Center
- Roles & Permissions
- Approvals
- Notifications & Communications
- Audit Trail
- System Health

### Liquidity Operations Center
- LP Overview
- Provider Directory
- Add Provider
- Connectivity & Credentials
- Markets & Symbols
- Routing Policies
- Strategy Allocation
- Health & Incidents
- Orders & Executions
- Fees & Rebates
- Reconciliation
- Audit History

## Liquidity provider lifecycle

1. Draft provider configuration.
2. Select provider type and connection protocol (REST, WebSocket, FIX or custom adapter).
3. Configure environment and endpoint.
4. Store credentials through the backend secret-management boundary; never expose secrets after initial entry.
5. Configure accounts, symbols, market types, precision and fee schedules.
6. Configure order limits, exposure limits, quote freshness and latency thresholds.
7. Run connectivity, authentication, market-data and capability checks.
8. Review a complete configuration diff and submit for approval where required.
9. Activate only after required validation passes.
10. Monitor health, quote freshness, order acknowledgements, rejects, fills and reconciliation.
11. Halt or restrict routing through audited controls.
12. Retire through a safe workflow that checks open orders, unsettled activity and historical retention.

Provider removal must be a retirement workflow, not destructive deletion. Halt controls must distinguish new-order routing, market-data intake, open-order cancellation, emergency halt and resume.

## Strategy lifecycle

Draft → Validate → Simulate/Backtest → Review → Approve → Activate → Monitor → Pause/Modify/Retire.

Strategy screens must show eligible venues, pair coverage, allocation, order limits, price bounds, slippage tolerance, execution duration, participation rate, fallback behavior and risk controls. Controls must only be actionable when a matching backend capability exists.

## Smoothness and quality requirements

### Performance
- Route-level code splitting and lazy loading.
- Avoid loading heavy charting and analytics packages until the relevant screen is opened.
- Use memoized table columns and stable callbacks for high-density data views.
- Virtualize large tables and lists.
- Server-side pagination, filtering and sorting for large datasets.
- Debounce search and avoid duplicate API requests.
- Cache reference data and invalidate only affected query keys.
- Batch or throttle high-frequency visual updates; do not re-render the entire page for every tick.
- Keep chart animation restrained and disable expensive transitions for reduced-motion users.
- Use skeletons for initial loading and preserve existing content during background refresh.
- Use responsive image sizing and avoid layout shifts.

### Interaction and responsiveness
- Responsive desktop, laptop, tablet and mobile layouts.
- Collapsible navigation with stable content width and no horizontal overflow.
- Touch-friendly controls and keyboard-operable menus/dialogs.
- Clear focus states, accessible contrast and reduced-motion support.
- Consistent loading, empty, stale, offline, permission-denied and error states.
- Optimistic UI only for reversible actions; never optimistically report financial or execution success.
- Confirm destructive and high-risk actions, show consequences and require appropriate permission.
- Preserve unsaved form state when safe; warn before navigation away.
- Real-time connection state and last-updated timestamps must be visible where relevant.

### Visual system
- Premium institutional visual language: precise typography, calm surfaces, disciplined spacing and clear data hierarchy.
- Dark trading/operations workspace with a complete light theme.
- Semantic status colors used consistently: healthy, warning, degraded, halted, disconnected and failed.
- Reusable tokens for typography, spacing, elevation, borders, radii, breakpoints and motion.
- Avoid excessive gradients, oversized cards and decorative animation.
- Dense information should remain readable, sortable and scannable.

### Reliability and security
- Role and permission checks enforced by backend APIs, not only hidden UI elements.
- Audit all sensitive admin and provider actions.
- Never place provider secrets in browser storage, logs, URLs or telemetry.
- Mask credentials after submission.
- Distinguish live, simulated, cached, stale and unavailable data.
- No fabricated metrics or success states.
- All halt, resume, enable, disable, withdraw and financial actions must use explicit backend acknowledgements.
- Use idempotency keys for actions where supported.
- Handle WebSocket reconnects with exponential backoff, stale-state indicators and bounded update rates.

## Proposed delivery phases

| Phase | Scope |
|---|---|
| UI-0 | Product blueprint, role/permission matrix, design tokens and architecture |
| UI-1 | Shared responsive shell, navigation, theme, primitives and interaction standards |
| UI-2 | Admin Console |
| UI-3 | Liquidity Operations Center |
| UI-4 | Strategy Management Center |
| UI-5 | User Portal and advanced trading workspace |
| UI-6 | Finance, compliance, security, audit and institutional workflows |
| UI-7 | Accessibility, performance, responsive QA and regression hardening |

Each phase is delivered from its own feature branch with multiple focused commits and one PR to `release/dev`. No PR is merged without explicit owner approval.

## Definition of done

- Three role-aware workspaces with shared design language and correctly scoped navigation.
- Existing capabilities are mapped and retained; unsupported functionality is not presented as available.
- Every interactive control has a real action and complete loading/success/error states.
- Provider lifecycle and strategy lifecycle workflows are covered end-to-end where backend APIs support them.
- Responsive layouts work without overflow across target breakpoints.
- Accessibility, keyboard operation and reduced-motion behavior are tested.
- Large tables and real-time screens remain responsive under representative data volume.
- Frontend lint, tests and production build pass.
- No regressions to existing authentication, wallet, trading or compliance flows.
