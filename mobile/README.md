# NextGen Crypto — Mobile

Expo (React Native) cross-platform client for the NextGen Crypto API, targeting iOS and Android.

## Features

- **Login / Register** against `POST /users/login` / `/users/register` — token stored in `expo-secure-store`, wiped on 401.
- **Markets** — live prices over socket.io (`/prices` namespace) with REST polling fallback (`GET /markets/quotes`), plus LIVE/SYNC indicator.
- **Wallet** — balances from `GET /wallets/getBalance` (handles JSON-string or object `balances`).
- **Trade** — order form (pair, side, type, price, amount) posting to `POST /orders`; open-orders list with cancel (`DELETE /orders/:id`). Order types: `limit`, `market`, `stop_limit`, `stop_market`, `trailing_stop`, `iceberg` (lowercase, matching the API).
- **Security** — biometric unlock via `expo-local-authentication`, push-device registration via `POST /mobile/devices` (device token from `expo-notifications` when available), device list/remove, and a notification inbox fed by server-side order events (`GET /mobile/notifications`, mark-read `PATCH /mobile/notifications/:id`).

## Setup

```bash
cd mobile
npm install
```

The API base URL defaults to `http://localhost:5001`. To point at another host, set:

```bash
EXPO_PUBLIC_API_BASE=https://api.example.com npx expo start
```

(iOS on a physical device cannot reach `localhost` on your machine — use your LAN IP.)

### Run

```bash
npx expo start
```

Then scan the QR code with **Expo Go** (Android / iOS).

## Notes

- **Push notifications** use `expo-notifications` device tokens. In Expo Go the token works on real-device notifications via the Expo notification service; for production, configure `expo-notifications` with FCM/APNs credentials.
- **Biometrics** require the `USE_FINGERPRINT` / `USE_BIOMETRIC` Android permissions (already declared in `app.json`) and hardware enrollment; the toggle in the Security screen auto-disables itself on devices without biometric hardware.
- The API server persists mobile devices and notifications via migration `013_mobile` (`mobile_devices`, `mobile_notifications` tables).
