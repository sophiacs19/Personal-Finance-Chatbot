import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import {
  initStorage,
  storageMode,
  getItem,
  saveNewItem,
  clearItem,
  applySyncPage,
  getTransactionsSince,
} from './db.js';

dotenv.config();

const app = express();
const port = process.env.PORT || 4000;
const geminiModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

app.use(cors());
app.use(express.json());

// ---------- Plaid ----------

function plaidBaseUrl() {
  const hosts = {
    sandbox: 'https://sandbox.plaid.com',
    production: 'https://production.plaid.com',
  };
  const host = hosts[process.env.PLAID_ENV || 'sandbox'];

  if (!host) {
    throw new Error('PLAID_ENV must be sandbox or production.');
  }
  if (!process.env.PLAID_CLIENT_ID || !process.env.PLAID_SECRET) {
    throw new Error('PLAID_CLIENT_ID and PLAID_SECRET must be set.');
  }

  return host;
}

class PlaidError extends Error {
  constructor(data, status) {
    super(`Plaid request failed (${data.error_code || status}): ${data.error_message || 'unknown error'}`);
    this.code = data.error_code;
  }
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
    throw new PlaidError(data, response.status);
  }

  return data;
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Pull all pages of /transactions/sync, then save them in one step.
// Plaid requires restarting from the original cursor if data changes mid-pagination.
async function syncOnce(item) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const added = [];
    const modified = [];
    const removed = [];
    let cursor = item.cursor;
    let hasMore = true;
    let updateStatus;

    try {
      while (hasMore) {
        const payload = { access_token: item.accessToken, count: 500 };
        if (cursor) payload.cursor = cursor;

        const data = await plaidRequest('/transactions/sync', payload);
        added.push(...data.added);
        modified.push(...data.modified);
        removed.push(...data.removed);
        cursor = data.next_cursor;
        hasMore = data.has_more;
        updateStatus = data.transactions_update_status;
      }
    } catch (error) {
      if (error.code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION') continue;
      throw error;
    }

    await applySyncPage({ added, modified, removed, nextCursor: cursor });
    item.cursor = cursor;
    return { updateStatus, receivedAny: added.length + modified.length + removed.length > 0 };
  }
  throw new Error('Plaid data kept changing during sync; try again.');
}

// Share one in-flight sync between concurrent requests.
let syncInFlight;
function syncTransactions({ waitForInitialData = false } = {}) {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const item = await getItem();
    if (!item) return;

    let result = await syncOnce(item);
    // Right after linking, Plaid may report NOT_READY or INITIAL_UPDATE_COMPLETE with
    // no rows for a few seconds. Poll until data arrives or history is complete.
    for (let i = 0; waitForInitialData && i < 15 && !result.receivedAny
      && result.updateStatus !== 'HISTORICAL_UPDATE_COMPLETE'; i += 1) {
      await sleep(2000);
      result = await syncOnce(item);
    }
  })().finally(() => {
    syncInFlight = undefined;
  });

  return syncInFlight;
}

// ---------- Spending summary ----------

function toIsoDate(date) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

// "FOOD_AND_DRINK" -> "Food and drink"
function categoryOf(transaction) {
  const raw = transaction.personal_finance_category?.primary
    || transaction.category?.[0]
    || 'OTHER';
  const words = raw.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Positive Plaid amounts are money leaving the account. Exclude transfers between
// your own accounts and credit card payments so spending is not double counted.
function isSpending(transaction) {
  if (transaction.amount <= 0 || transaction.pending) return false;
  const pfc = transaction.personal_finance_category;
  if (pfc?.primary === 'TRANSFER_OUT') return false;
  if (pfc?.detailed === 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT') return false;
  return true;
}

function totalsFor(transactions) {
  const categoryTotals = new Map();
  for (const transaction of transactions) {
    const category = categoryOf(transaction);
    categoryTotals.set(category, (categoryTotals.get(category) || 0) + transaction.amount);
  }
  const round = (n) => Math.round(n * 100) / 100;
  return {
    totalSpent: round(transactions.reduce((total, transaction) => total + transaction.amount, 0)),
    transactionCount: transactions.length,
    categories: [...categoryTotals.entries()]
      .map(([name, total]) => ({ name, total: round(total) }))
      .sort((a, b) => b.total - a.total),
  };
}

async function getSpendingSummary() {
  const item = await getItem();
  if (!item) {
    return {
      connected: false, totalSpent: 0, transactionCount: 0, categories: [], transactions: [],
    };
  }

  const now = new Date();
  const today = toIsoDate(now);
  const last30Start = toIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30));
  const monthStart = toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1));
  const prevMonthStart = toIsoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const earliest = last30Start < prevMonthStart ? last30Start : prevMonthStart;

  const expenses = (await getTransactionsSince(earliest)).filter(isSpending);
  const last30 = expenses.filter((t) => t.date >= last30Start);
  const thisMonth = expenses.filter((t) => t.date >= monthStart);
  const lastMonth = expenses.filter((t) => t.date >= prevMonthStart && t.date < monthStart);

  return {
    connected: true,
    today,
    ...totalsFor(last30),
    monthToDate: { from: monthStart, ...totalsFor(thisMonth) },
    previousMonth: { from: prevMonthStart, to: monthStart, ...totalsFor(lastMonth) },
    transactions: last30
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 150)
      .map((transaction) => ({
        date: transaction.date,
        name: transaction.merchant_name || transaction.name,
        amount: transaction.amount,
        category: categoryOf(transaction),
      })),
  };
}

// ---------- Routes ----------

app.post('/api/plaid/link-token', async (_req, res) => {
  try {
    const data = await plaidRequest('/link/token/create', {
      client_name: 'Personal Finance Chatbot',
      language: 'en',
      country_codes: ['US'],
      user: { client_user_id: 'personal-finance-chatbot-user' },
      products: ['transactions'],
      transactions: { days_requested: 90 },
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

  let saved = false;
  try {
    const data = await plaidRequest('/item/public_token/exchange', { public_token: publicToken });
    await saveNewItem(data.access_token);
    saved = true;
    await syncTransactions({ waitForInitialData: true });
    res.json({ connected: true });
  } catch (error) {
    if (saved) await clearItem().catch(() => {});
    console.error('Plaid token exchange failed:', error.message);
    res.status(502).json({ error: 'Could not connect the bank account or load transactions.' });
  }
});

app.get('/api/summary', async (_req, res) => {
  try {
    await syncTransactions();
    res.json(await getSpendingSummary());
  } catch (error) {
    console.error('Summary failed:', error.message);
    res.status(502).json({ error: 'Could not refresh transactions from Plaid.' });
  }
});

async function askGemini(summary, question, history) {
  const contents = [
    ...history.map((message) => ({
      role: message.role === 'user' ? 'user' : 'model',
      parts: [{ text: message.text }],
    })),
    {
      role: 'user',
      parts: [{ text: `Spending data (JSON):\n${JSON.stringify(summary)}\n\nQuestion: ${question}` }],
    },
  ];

  const body = JSON.stringify({
    system_instruction: {
      parts: [{
        text: [
          'You are a friendly personal finance assistant.',
          'Use only the supplied transaction data: last-30-days totals, monthToDate, previousMonth, and the transaction list.',
          '"This month" means monthToDate. Never invent transactions or balances.',
          'For savings questions, point to specific categories and merchants from the data and give concrete dollar amounts that add up to the goal.',
          'Be concise. Answer in plain text without markdown symbols; short "-" bullet lines are fine.',
          'Say so when the data does not contain the answer.',
        ].join(' '),
      }],
    },
    contents,
    generationConfig: { temperature: 0.2 },
  });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`;
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body,
    });
    const data = await response.json();

    if (response.ok) {
      const answer = data.candidates?.[0]?.content?.parts
        ?.filter((part) => !part.thought)
        .map((part) => part.text || '')
        .join('')
        .trim();
      if (!answer) throw new Error('Gemini returned no answer.');
      return answer;
    }

    // Retry briefly when the model is overloaded or rate limited.
    if ((response.status === 503 || response.status === 429) && attempt < 2) {
      await sleep(1500 * (attempt + 1));
      continue;
    }
    throw new Error(`Gemini request failed (${response.status}): ${data.error?.message || 'unknown error'}`);
  }
}

app.post('/api/chat', async (req, res) => {
  const { question, history } = req.body || {};
  if (typeof question !== 'string' || !question.trim()) {
    return res.status(400).json({ error: 'Please ask a spending question.' });
  }
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
  }

  try {
    if (!(await getItem())) {
      return res.status(409).json({ error: 'Connect a bank account before asking about your spending.' });
    }
    await syncTransactions();
    const summary = await getSpendingSummary();
    const recentHistory = (Array.isArray(history) ? history : [])
      .filter((m) => m && typeof m.text === 'string' && (m.role === 'user' || m.role === 'assistant'))
      .slice(-6);
    while (recentHistory[0]?.role === 'assistant') recentHistory.shift();
    const answer = await askGemini(summary, question.trim(), recentHistory);
    res.json({ answer });
  } catch (error) {
    console.error('Chat handling failed:', error.message);
    res.status(502).json({ error: 'Could not analyze your spending. Check the API configuration and try again.' });
  }
});

await initStorage();
app.listen(port, () => {
  console.log(`Finance chatbot API running on http://localhost:${port} (storage: ${storageMode()}, model: ${geminiModel})`);
});
