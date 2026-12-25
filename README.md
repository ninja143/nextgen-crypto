<div align="center">
    <h1>Crypto AI Trading</h1>
    <p>Node.js 22 or newer | Express | React</p>
</div>

This project is an AI trading web app. Traders open an account, fund a wallet, and manage crypto positions from one dashboard. The site shows market data, member tiers, deposits, withdrawals, and transfers. An Express API stores accounts and wallet activity in MongoDB and protects the trading routes with a signed login token.

## What you can do

- Create an account, sign in, and reset a password with a verification code.
- View a wallet and live market prices.
- Deposit, withdraw, and send a friendly transfer.
- Upgrade a member tier and update the transaction key.
- Read the FAQ and contact support.
- Admins can send a message or an email.

## Run

Install Node.js 22 or newer, then from this folder:

```bash
npm install
npm start
```

`npm start` runs the API on port 5001 and the website on http://localhost:3000.

Create a `config.env` (see the keys in `config.env.example` style: DB_HOST/DB_USER/DB_PASSWORD/DB_NAME for PostgreSQL, MONGODB_URI for MongoDB, REDIS_HOST/REDIS_PORT) with your own credentials before using the account and wallet features.