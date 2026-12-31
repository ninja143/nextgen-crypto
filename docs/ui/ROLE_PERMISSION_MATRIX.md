# NextGen Crypto UI Role and Permission Matrix

This matrix is the initial product baseline. Backend authorization remains authoritative; the UI must never grant access by hiding or showing navigation alone.

| Capability | Customer | Institutional operator | LP operator | Support | Compliance | Finance | Platform admin |
|---|---:|---:|---:|---:|---:|---:|---:|
| View own portfolio and wallet | Yes | Yes | No | No | Scoped | Scoped | Scoped |
| Place own trades | Yes | Yes | No | No | No | No | Policy-based |
| Manage own API keys | No | Yes | No | No | No | No | Policy-based |
| View provider health | No | Read-only | Yes | Read-only | Read-only | No | Yes |
| Add/edit LP configuration | No | No | Policy-based | No | No | No | Yes |
| Enable/disable LP routing | No | No | Policy-based | No | No | No | Yes |
| Halt/resume LP | No | No | Policy-based | No | No | No | Yes |
| Configure routing policies | No | No | Policy-based | No | No | No | Yes |
| Create/edit strategies | Own scope | Own scope | Assigned scope | No | No | No | Yes |
| Approve sensitive operations | No | Scoped | Scoped | No | Scoped | Scoped | Policy-based |
| Review KYC/AML | No | No | No | Scoped | Yes | No | Policy-based |
| Review withdrawals | Own requests | Scoped | No | Scoped | Risk hold | Yes | Policy-based |
| View ledger/reconciliation | Own statements | Scoped | Scoped | Read-only | Scoped | Yes | Yes |
| Manage users and roles | Own profile | Own team | Own team | Limited | Scoped | No | Yes |
| View audit history | Own activity | Own scope | Own scope | Scoped | Yes | Scoped | Yes |
| Change platform-wide settings | No | No | No | No | No | No | Yes |

## Permission design requirements

- Use explicit permission identifiers, not role-name checks scattered through components.
- Resolve the effective permission set from the authenticated session or a dedicated permissions endpoint.
- Enforce permissions on every backend endpoint.
- Separate read permissions from action permissions.
- Require step-up authentication and/or approval for sensitive actions where policy requires it.
- Scope institutional, LP and support users to assigned entities and accounts.
- Show a disabled action with an explanation only when that improves clarity; otherwise omit inaccessible navigation.
- Record actor, target, action, reason, request identifier and outcome for privileged operations.
- Deny by default when permission data is missing or stale.
- Never treat a UI permission check as a substitute for backend authorization.

## High-risk actions requiring explicit safeguards

- LP enable, disable, halt and resume.
- Market halt and resume.
- Provider credential rotation.
- Strategy activation and material strategy changes.
- Withdrawal approval/release.
- Account freeze/unfreeze.
- Fee schedule changes.
- Role and permission changes.
- Emergency platform controls.

Each action should show the target, current state, proposed state, impact, reason field where appropriate, confirmation and final backend outcome.
