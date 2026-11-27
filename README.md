# Personal Finance Chatbot

A compact full-stack demo that answers questions like:

- "where did my money go this month?"
- "how can i save $300?"

## Stack

- React frontend
- Express API
- Demo financial dataset (no external integrations)

## Quick start

1. Copy `.env.example` to `.env`.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the app:
   ```bash
   npm run dev
   ```
4. Open the frontend at http://localhost:5173

## Notes

- This reduced version intentionally removes Plaid, PostgreSQL, and Gemini wiring.
- The backend returns responses from a fixed spending summary for easier setup and smaller file count.
- Generated folders like node_modules and dist are ignored by git.
