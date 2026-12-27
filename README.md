# Personal Finance Chatbot

A full-stack personal finance dashboard and AI chatbot. Connect your bank accounts through Plaid, see where your money goes, and ask questions like:

- "Where did my money go this month?"
- "How can I save $300?"
- "What subscriptions am I paying for?"

## Features

- **Dashboard:** spending, income, net cash flow and cash on hand for this month, last month, 30 or 90 days, with change vs the previous period
- **Charts:** spending pace (this month vs last), 6-month spending vs income, spending by category, top merchants. Each chart has a table view.
- **Transactions:** searchable, filterable by type and by category (click a category bar)
- **Multiple banks:** add several banks, reconnect when a bank asks you to sign in again, or disconnect one
- **AI chat:** Gemini answers from your balances, monthly totals and recent transactions, and remembers the conversation
- Light and dark mode, works on phones

## Stack

React 18 + Vite 6 + Recharts · Node.js/Express · PostgreSQL · Plaid (Link, Transactions, Accounts) · Gemini

## Setup

1. Install Node 18+ and PostgreSQL, then create the database once: `createdb personal_finance`
2. Copy `.env.example` to `.env` and fill in the values. The comments there explain each one.
3. `npm install`
4. `npm run dev`, then open http://localhost:5173

In sandbox mode, choose any bank in Plaid Link and sign in with `user_transactions_dynamic` / `pass_good` to get realistic test data.

## Connecting your real bank

Sandbox keys only work with test banks. To use real accounts:

1. In the [Plaid Dashboard](https://dashboard.plaid.com), request **Production** access and complete Plaid's application. Real-bank access is not available until Plaid approves it.
2. Copy the **Production** secret (it is different from the sandbox secret) into `PLAID_SECRET` and set `PLAID_ENV=production`.
3. Many large US banks sign you in through OAuth, which redirects back to this app:
   - Set `PLAID_REDIRECT_URI=https://localhost:5173/` and `VITE_HTTPS=true` in `.env`
   - Add `https://localhost:5173/` under **Developers → API → Allowed redirect URIs** in the Plaid Dashboard
   - Open https://localhost:5173 and accept the browser's self-signed certificate warning once
4. Restart with `npm run dev` and click **Connect a bank**.

`PLAID_COUNTRY_CODES` controls which countries' banks appear in Link (default `US,CA`).

## Security and privacy

- The API and dev server listen on `localhost` only. There is no login, so don't expose them to a network or deploy as-is.
- Plaid access tokens are encrypted (AES-256-GCM) with `TOKEN_ENCRYPTION_KEY` before being stored. Keep `.env` private and never commit it.
- Each chat question sends your account balances, monthly totals and recent transactions to the Gemini API. Check Google's data-use terms for your API tier before using real financial data; the free tier may use content to improve Google's products.
- Spending excludes transfers between your accounts, credit card payments, and activity on loan accounts, so nothing is counted twice.
