# Personal Finance Chatbot

A full-stack personal finance chatbot that uses Plaid transactions and Gemini to answer spending questions.

- "where did my money go this month?"
- "how can i save $300?"

## Stack

- React frontend
- Express API
- Plaid Link and Transactions API
- Gemini 2.5 Flash

## Quick start

1. Copy `.env.example` to `.env` and set `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV`, and `GEMINI_API_KEY`.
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
- Plaid access tokens and transaction sync data are held in server memory, so restart requires reconnecting the bank. Use persistent, encrypted, per-user storage before deploying for multiple users.
- Spending totals and categories cover the last 30 days. Plaid Link currently requests US accounts and the Transactions product.
