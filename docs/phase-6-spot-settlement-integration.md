# Phase 6 — Spot settlement integration design and release gates

## Status

The deterministic matcher and durable PostgreSQL order/fill records are implemented, but this is **not yet a customer-settled spot trading lifecycle**. The authenticated `POST /api/v1/orders` route still calls the legacy `createOrder` path. The durable repository is not yet called by the route, and its fill inserts do not create ledger postings or reserve customer funds.

Keep the Phase 6 PR in draft and keep the legacy execution guard in place until every gate below is implemented and tested. Green matching-engine tests do not authorize enabling the durable path.

## Required accounting model

### 1. Resolve the market before touching funds

- Resolve the submitted pair against an authoritative, active `trading_pairs` record (or a new normalized market registry with an explicit migration).
- Derive base and quote asset codes from that record; never parse arbitrary user-provided symbols into asset names.
- Reject disabled, unknown, malformed, or unsupported markets before creating a durable order.
- Define and validate the supported price/quantity precision and fee schedule per market.

### 2. Separate available and reserved customer liabilities

The existing `wallets.balances` JSONB is a total balance, not an available-balance field. Do not silently reinterpret it as available funds.

Use distinct per-user, per-asset ledger liability accounts for available and reserved balances, with a documented migration/reconciliation path from the current `user:<id>` account. Preserve total customer liability:

`available + reserved = total customer wallet liability`

Before a user's first order on an asset, reconcile the wallet snapshot to the existing ledger liability. If the wallet/ledger opening balance is unverified or mismatched, fail closed and require reconciliation; do not create an implicit credit or debit to make the order pass.

### 3. Reserve funds atomically with order acceptance

All of the following must run in one PostgreSQL transaction, with a deterministic lock order:

1. Lock the idempotency key and validate its canonical request hash.
2. Lock the market/order-book row and affected user/asset balance rows in a globally consistent order.
3. Compute the worst-case reservation from validated market precision and the order's maximum executable price, quantity, and fee policy.
4. Move the reservation from the user's available liability account to the reserved liability account using balanced, idempotent ledger entries.
5. Persist the order and its reservation reference.
6. Match and persist fills, then settle those fills as described below.
7. Commit once; any failure rolls back reservation, order, fills, and ledger postings together.

For a limit BUY, reserve quote at the limit price plus the maximum applicable fee. For a limit SELL, reserve base quantity. A market BUY must require an explicit quote-spend cap (or a safely defined equivalent); never reserve from an unbounded market estimate. A market SELL reserves base quantity. FOK/IOC remainders must release unused reservation in the same transaction.

### 4. Settle each fill as a balanced, idempotent ledger transaction

For every fill, derive base and quote amounts from the persisted fill price and quantity using exact fixed-point arithmetic and the market's precision rules. Debit the buyer's reserved quote liability and the seller's reserved base liability; credit the seller's available quote liability and the buyer's available base liability. Post fees to an explicitly configured fee account using a separately balanced entry set.

- The fill ID is the stable settlement idempotency reference.
- Both sides, fees, and reservation reductions must commit atomically with the fill.
- A replay must return the existing settlement result without posting twice.
- A missing/insufficient reservation, wallet/ledger mismatch, invalid fee configuration, or rounding discrepancy must abort the whole transaction.
- Do not settle by mutating `wallets.balances` alone; ledger and wallet projections must remain reconciled.

### 5. Release reservations on cancellation and terminal transitions

Cancellation must acquire the same pair lock used by matching, then release only the unfilled remainder's reservation. Filled amounts remain settled and must never be refunded. Make cancellation and release idempotent, and ensure a concurrent match cannot consume a reservation after it has been released.

Apply the same release logic to IOC/FOK remainder handling, expiry, administrative rejection, and any future order-state transition. Record the reason and actor in the audit trail.

## API integration requirements

- Replace the legacy route only after the transactional service is complete; do not keep two independent order books writable for the same market.
- Use a client-supplied idempotency key and return the original durable order/result for exact retries; reject key reuse with a different request.
- Map durable order statuses to a stable API contract and emit WebSocket/mobile notifications only after transaction commit (prefer an outbox to avoid lost or duplicate notifications).
- Ensure GET/list/history/cancel endpoints read the same durable order records once cutover occurs.
- Keep external venue routing separate. Internal matching must not imply exchange execution, blockchain broadcast, or custody movement.

## Mandatory tests before removing the legacy guard

### Unit tests
- Asset/market normalization, precision, fee calculation, and reservation amount calculations.
- Exact arithmetic at maximum supported precision and boundary values.
- Idempotent reserve, settle, and release behavior; conflicting idempotency keys.
- Partial fills, multi-fill orders, maker/taker roles, and fee rounding.

### PostgreSQL integration tests
- Concurrent orders competing for the same available funds cannot overspend.
- Concurrent match/cancel cannot double-consume or prematurely release a reservation.
- Buyer and seller available/reserved balances reconcile with wallet totals and ledger entries after every fill.
- Rollback after each injected failure point leaves no order, fill, reservation, or ledger partial state.
- Replaying order submission, fill settlement, and cancellation creates no duplicate postings.
- IOC/FOK remainder and partial-fill cancellation release exactly the unfilled reservation.
- Legacy wallet/ledger mismatch and unseeded balances fail closed.

### Operational gates
- Add reconciliation queries/alerts for orders with unmatched reservation or settlement state.
- Add a kill switch that rejects new orders without preventing safe cancellation/release.
- Verify migration ordering and rollback strategy against a disposable PostgreSQL database.
- Require human code review and green CI on the current head after the branch is synchronized with `release/dev`.

## Current safe behavior

Until these gates pass, the legacy guard must continue rejecting unsupported market/stop-market execution, and the new durable matcher must remain an isolated persistence/matching capability. Do not mark Phase 6 complete, mark its PR ready, or merge it based solely on unit/workflow success.
