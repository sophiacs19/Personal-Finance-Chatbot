import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const port = process.env.PORT || 4000;
const plaidTransactions = new Map();
let plaidAccessToken;
let plaidCursor;

app.use(cors());
app.use(express.json());

function plaidBaseUrl() {
  const hosts = {
    sandbox: 'https://sandbox.plaid.com',
    development: 'https://development.plaid.com',
    production: 'https://production.plaid.com',
  };
  const host = hosts[process.env.PLAID_ENV || 'sandbox'];

  if (!host) {
    throw new Error('PLAID_ENV must be sandbox, development, or production.');
  }
  if (!process.env.PLAID_CLIENT_ID || !process.env.PLAID_SECRET) {
    throw new Error('PLAID_CLIENT_ID and PLAID_SECRET must be set.');
  }

  return host;
}

async function plaidRequest(path, payload) {
  const response = await fetch(`${plaidBaseUrl()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      client_id: process.env.PLAID_CLIENT_ID,
      secret: process.env.PLAID_SECRET,
    }),
  });
  const data = await response.json();

  if (!response.ok) {
    throw new Error(`Plaid request failed (${data.error_code || response.status}).`);
  }

  return data;
}

async function syncTransactions() {
  let hasMore = true;

  while (hasMore) {
    const payload = { access_token: plaidAccessToken, count: 500 };
    if (plaidCursor) payload.cursor = plaidCursor;

    const data = await plaidRequest('/transactions/sync', payload);
    for (const transaction of data.added) {
      plaidTransactions.set(transaction.transaction_id, transaction);
    }
    for (const transaction of data.modified) {
      plaidTransactions.set(transaction.transaction_id, transaction);
    }
    for (const transaction of data.removed) {
      plaidTransactions.delete(transaction.transaction_id);
    }

    plaidCursor = data.next_cursor;
    hasMore = data.has_more;
  }
}

function getSpendingSummary() {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  const recentExpenses = [...plaidTransactions.values()].filter((transaction) => (
    transaction.amount > 0 && new Date(`${transaction.date}T00:00:00`) >= cutoff
  ));
  const categoryTotals = new Map();

  for (const transaction of recentExpenses) {
    const category = transaction.personal_finance_category?.primary
      || transaction.category?.[0]
      || 'Other';
    categoryTotals.set(category, (categoryTotals.get(category) || 0) + transaction.amount);
  }

  return {
    connected: Boolean(plaidAccessToken),
    totalSpent: recentExpenses.reduce((total, transaction) => total + transaction.amount, 0),
    transactionCount: recentExpenses.length,
    categories: [...categoryTotals.entries()]
      .map(([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total),
    transactions: recentExpenses
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 100)
      .map((transaction) => ({
        date: transaction.date,
        name: transaction.merchant_name || transaction.name,
        amount: transaction.amount,
        category: transaction.personal_finance_category?.primary
          || transaction.category?.[0]
          || 'Other',
      })),
  };
}

app.post('/api/plaid/link-token', async (_req, res) => {
  try {
    const data = await plaidRequest('/link/token/create', {
      client_name: 'Personal Finance Chatbot',
      language: 'en',
      country_codes: ['US'],
      user: { client_user_id: 'personal-finance-chatbot-user' },
      products: ['transactions'],
    });

    res.json({ link_token: data.link_token });
  } catch (error) {
    console.error('Plaid link token creation failed:', error.message);
    res.status(502).json({ error: 'Could not start Plaid Link. Check your Plaid environment and credentials.' });
  }
});

app.post('/api/plaid/exchange', async (req, res) => {
  const { public_token: publicToken } = req.body || {};
  if (typeof publicToken !== 'string' || !publicToken) {
    return res.status(400).json({ error: 'A Plaid public token is required.' });
  }

  let exchangedAccessToken;
  try {
    const data = await plaidRequest('/item/public_token/exchange', { public_token: publicToken });
    exchangedAccessToken = data.access_token;
    plaidAccessToken = exchangedAccessToken;
    plaidCursor = undefined;
    plaidTransactions.clear();
    await syncTransactions();
    res.json({ connected: true });
  } catch (error) {
    if (exchangedAccessToken) {
      plaidAccessToken = undefined;
      plaidCursor = undefined;
      plaidTransactions.clear();
    }
    console.error('Plaid token exchange failed:', error.message);
    res.status(502).json({ error: 'Could not connect the bank account or load transactions.' });
  }
});

app.get('/api/summary', async (_req, res) => {
  if (!plaidAccessToken) {
    return res.json({
      connected: false,
      totalSpent: 0,
      transactionCount: 0,
      categories: [],
      transactions: [],
    });
  }

  try {
    await syncTransactions();
    res.json(getSpendingSummary());
  } catch (error) {
    console.error('Plaid transaction sync failed:', error.message);
    res.status(502).json({ error: 'Could not refresh transactions from Plaid.' });
  }
});

app.post('/api/chat', async (req, res) => {
  const { question } = req.body || {};
  if (typeof question !== 'string' || !question.trim()) {
    return res.status(400).json({ error: 'Please ask a spending question.' });
  }
  if (!plaidAccessToken) {
    return res.status(409).json({ error: 'Connect a bank account before asking about your spending.' });
  }
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
  }

  try {
    await syncTransactions();
    const summary = getSpendingSummary();
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: {
            parts: [{
              text: 'You are a personal finance assistant. Answer using only the supplied last-30-days transaction data. Do not invent transactions, balances, or financial advice beyond what the data supports. Be concise, use dollar amounts, and say when the data does not contain the answer.',
            }],
          },
          contents: [{
            role: 'user',
            parts: [{
              text: `Spending data (JSON):\n${JSON.stringify(summary)}\n\nQuestion: ${question.trim()}`,
            }],
          }],
          generationConfig: { temperature: 0.2 },
        }),
      },
    );
    const data = await response.json();

    if (!response.ok) {
      throw new Error(`Gemini request failed (${data.error?.status || response.status}).`);
    }
    const answer = data.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('')
      .trim();
    if (!answer) {
      throw new Error('Gemini returned no answer.');
    }

    res.json({ answer });
  } catch (error) {
    console.error('Chat handling failed:', error.message);
    res.status(502).json({ error: 'Could not analyze your spending. Check the API configuration and try again.' });
  }
});

app.listen(port, () => {
  console.log(`Finance chatbot API running on http://localhost:${port}`);
});
