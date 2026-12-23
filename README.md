# Personal Finance Chatbot

A full-stack personal finance chatbot that uses Plaid transactions and Gemini to answer spending questions.

- "where did my money go this month?"
- "how can i save $300?"

## Stack

- React frontend (Vite 6, works on Node 18+)
- Express API
- Plaid Link and Transactions API
- PostgreSQL (stores the Plaid access token, sync cursor and transactions)
- Gemini (`gemini-3.5-flash-lite` by default; override with `GEMINI_MODEL`)

## Quick start

1. Copy `.env.example` to `.env` and set `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV`, `GEMINI_API_KEY`, and `DATABASE_URL`.
   - Create the database once (for example `createdb personal_finance`). Tables are created automatically on server start.
   - If PostgreSQL isn't reachable, the server logs a warning and keeps data in memory instead.
   - In the Plaid sandbox, log in to any test bank with `user_transactions_dynamic` / `pass_good` for realistic transactions (or `user_good` / `pass_good`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the app:
   ```bash
   npm run dev
   ```
4. Open the frontend at http://localhost:5173

5. Use **Connect bank account** to complete Plaid Link, then ask a spending question.

## Notes

- Plaid client credentials and the Gemini API key are only used by the Express backend; do not expose them in frontend code.
- With PostgreSQL connected, the linked bank survives server restarts. This is a single-user app; add per-user storage and encrypt access tokens before deploying for multiple users.
- Spending excludes income, pending transactions, transfers between your own accounts, and credit card payments. The chatbot sees month-to-date, previous-month, and last-30-days totals. Plaid Link requests US accounts and the Transactions product.
