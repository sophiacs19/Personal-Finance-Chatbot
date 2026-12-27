import 'dotenv/config';
import express from 'express';
import {
  initStorage,
  listItems,
  getItem,
  saveItem,
  setItemStatus,
  deleteItem,
  saveAccounts,
  applySync,
  listAccounts,
  getTransactionsSince,
} from './db.js';
import {
  normalizeTransaction,
  toIsoDate,
  periodRange,
  inRange,
  spendingTotal,
  incomeTotal,
  byCategory,
  byMerchant,
  monthlyTotals,
} from './shared/finance.js';

const app = express();
const port = Number(process.env.PORT) || 4000;
// Bind to this computer only: the API serves real bank data and has no login.
const host = process.env.HOST || '127.0.0.1';
const plaidEnv = process.env.PLAID_ENV || 'sandbox';
const geminiModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const countryCodes = (process.env.PLAID_COUNTRY_CODES || 'US,CA')
  .split(',').map((code) => code.trim().toUpperCase()).filter(Boolean);
const HISTORY_DAYS = 180;

app.use(express.json());

// ---------- Plaid ----------

function plaidBaseUrl() {
  const hosts = { sandbox: 'https://sandbox.plaid.com', production: 'https://production.plaid.com' };
  const base = hosts[plaidEnv];
  if (!base) throw new Error('PLAID_ENV must be sandbox or production.');
  if (!process.env.PLAID_CLIENT_ID || !process.env.PLAID_SECRET) {
    throw new Error('PLAID_CLIENT_ID and PLAID_SECRET must be set.');
  }
  return base;
}

class PlaidError extends Error {
  constructor(data, status) {
    super(`Plaid request failed (${data.error_code || status}): ${data.error_message || 'unknown error'}`);
    this.code = data.error_code;
    this.displayMessage = data.display_message;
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
  if (!response.ok) throw new PlaidError(data, response.status);
  return data;
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Errors that mean the user must log in to their bank again (Link update mode).
const RELOGIN_CODES = new Set(['ITEM_LOGIN_REQUIRED', 'PENDING_EXPIRATION', 'PENDING_DISCONNECT', 'ACCESS_NOT_GRANTED']);

// Pull every page of /transactions/sync, then save in one step. Plaid requires
// restarting from the original cursor if data changes mid-pagination.
async function syncItemOnce(item) {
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

    await applySync(item.itemId, { added, modified, removed, nextCursor: cursor });
    item.cursor = cursor;
    return { updateStatus };
  }
  throw new Error('Plaid data kept changing during sync; try again.');
}

async function syncItem(item, { waitForInitialData = false } = {}) {
  try {
    const { accounts } = await plaidRequest('/accounts/get', { access_token: item.accessToken });
    await saveAccounts(item.itemId, accounts);

    let result = await syncItemOnce(item);
    // Right after linking, Plaid delivers the last 30 days first and older history
    // shortly after; it can even report HISTORICAL_UPDATE_COMPLETE one call before
    // returning rows (no cursor yet). Poll until both are true, for up to ~30s.
    // Later syncs fill in anything that arrives after that.
    const done = () => result.updateStatus === 'HISTORICAL_UPDATE_COMPLETE' && item.cursor;
    for (let i = 0; waitForInitialData && i < 15 && !done(); i += 1) {
      await sleep(2000);
      result = await syncItemOnce(item);
    }
  } catch (error) {
    console.error(`Sync failed for ${item.institutionName || item.itemId}:`, error.message);
    const status = RELOGIN_CODES.has(error.code) ? 'login_required' : 'error';
    await setItemStatus(item.itemId, status, error.code || null);
  }
}

// Share one in-flight sync between concurrent requests; skip if synced recently.
let syncInFlight;
let lastSyncAt = 0;
function syncAll({ force = false } = {}) {
  if (syncInFlight) return syncInFlight;
  if (!force && Date.now() - lastSyncAt < 60_000) return Promise.resolve();

  syncInFlight = (async () => {
    const items = await listItems();
    await Promise.all(items.filter((item) => item.status !== 'login_required').map((item) => syncItem(item)));
    lastSyncAt = Date.now();
  })().finally(() => { syncInFlight = undefined; });
  return syncInFlight;
}

// ---------- Data for the dashboard and the chatbot ----------

async function loadData() {
  const today = toIsoDate(new Date());
  const since = toIsoDate(new Date(Date.now() - HISTORY_DAYS * 86400000));
  const [items, accounts, rawTransactions] = await Promise.all([
    listItems(),
    listAccounts(),
    getTransactionsSince(since),
  ]);
  return {
    today,
    items: items.map((item) => ({
      itemId: item.itemId,
      institutionName: item.institutionName || 'Bank',
      status: item.status,
      errorCode: item.errorCode,
      lastSyncedAt: item.lastSyncedAt,
      accounts: accounts.filter((account) => account.itemId === item.itemId),
    })),
    transactions: (() => {
      const accountType = new Map(accounts.map((account) => [account.accountId, account.type]));
      return rawTransactions.map((t) => normalizeTransaction(t, accountType.get(t.account_id)));
    })(),
  };
}

function periodSummary(transactions, from, to) {
  const slice = inRange(transactions, from, to);
  const spending = spendingTotal(slice);
  const income = incomeTotal(slice);
  return {
    from,
    to,
    spending,
    income,
    net: Math.round((income - spending) * 100) / 100,
    categories: byCategory(slice).slice(0, 12).map(({ name, total, count }) => ({ name, total, count })),
    topMerchants: byMerchant(slice).slice(0, 10).map(({ name, total, count }) => ({ name, total, count })),
  };
}

function buildChatContext({ today, items, transactions }) {
  const accountName = new Map();
  for (const item of items) {
    for (const account of item.accounts) {
      accountName.set(account.accountId, `${item.institutionName} ${account.name}${account.mask ? ` ••${account.mask}` : ''}`);
    }
  }
  const month = periodRange('month', today);
  const lastMonth = periodRange('lastMonth', today);
  const recentFrom = toIsoDate(new Date(Date.now() - 60 * 86400000));

  return {
    today,
    amountSign: 'Transaction amount > 0 means money spent; < 0 means money received.',
    accounts: items.flatMap((item) => item.accounts.map((account) => ({
      institution: item.institutionName,
      name: account.name,
      type: account.subtype || account.type,
      currentBalance: account.currentBalance,
      availableBalance: account.availableBalance,
      creditLimit: account.creditLimit,
      currency: account.currency,
    }))),
    thisMonth: periodSummary(transactions, month.from, month.to),
    lastMonth: periodSummary(transactions, lastMonth.from, lastMonth.to),
    sameDaysLastMonth: periodSummary(transactions, month.prevFrom, month.prevTo),
    last6Months: monthlyTotals(transactions, today, 6).map(({ month: m, spending, income }) => ({ month: m, spending, income })),
    recentTransactions: transactions
      .filter((t) => t.date >= recentFrom)
      .slice(0, 250)
      .map((t) => ({
        date: t.date,
        name: t.name,
        amount: t.amount,
        category: t.category,
        type: t.kind,
        account: accountName.get(t.accountId),
        ...(t.pending ? { pending: true } : {}),
      })),
  };
}

// ---------- Routes ----------

const asyncRoute = (handler) => (req, res) => {
  handler(req, res).catch((error) => {
    console.error(`${req.method} ${req.path} failed:`, error.message);
    res.status(500).json({ error: 'Something went wrong on the server. Check the server logs.' });
  });
};

app.get('/api/dashboard', asyncRoute(async (req, res) => {
  await syncAll({ force: req.query.refresh === '1' });
  res.json({ plaidEnv, ...(await loadData()) });
}));

// Create a Link token. With itemId, opens Link in update mode to re-login an existing bank.
app.post('/api/plaid/link-token', asyncRoute(async (req, res) => {
  const { itemId } = req.body || {};
  const payload = {
    client_name: 'Personal Finance Chatbot',
    language: 'en',
    country_codes: countryCodes,
    user: { client_user_id: 'personal-finance-chatbot-user' },
  };
  if (process.env.PLAID_REDIRECT_URI) payload.redirect_uri = process.env.PLAID_REDIRECT_URI;

  if (itemId) {
    const item = await getItem(itemId);
    if (!item) return res.status(404).json({ error: 'That bank connection no longer exists.' });
    payload.access_token = item.accessToken;
  } else {
    payload.products = ['transactions'];
    payload.transactions = { days_requested: HISTORY_DAYS };
  }

  try {
    const data = await plaidRequest('/link/token/create', payload);
    res.json({ link_token: data.link_token });
  } catch (error) {
    console.error('Plaid link token creation failed:', error.message);
    res.status(502).json({ error: 'Could not start Plaid Link. Check PLAID_ENV, your Plaid keys, and PLAID_REDIRECT_URI.' });
  }
}));

app.post('/api/plaid/exchange', asyncRoute(async (req, res) => {
  const { public_token: publicToken, institution } = req.body || {};
  if (typeof publicToken !== 'string' || !publicToken) {
    return res.status(400).json({ error: 'A Plaid public token is required.' });
  }

  let data;
  try {
    data = await plaidRequest('/item/public_token/exchange', { public_token: publicToken });
  } catch (error) {
    console.error('Plaid token exchange failed:', error.message);
    return res.status(502).json({ error: 'Could not finish connecting the bank. Please try again.' });
  }

  // Connecting the same bank again replaces the old connection instead of duplicating it.
  const existing = (await listItems()).filter((item) => institution?.institution_id
    && item.institutionId === institution.institution_id);
  for (const old of existing) {
    await plaidRequest('/item/remove', { access_token: old.accessToken }).catch(() => {});
    await deleteItem(old.itemId);
  }

  const item = {
    itemId: data.item_id,
    accessToken: data.access_token,
    institutionId: institution?.institution_id,
    institutionName: institution?.name,
  };
  await saveItem(item);
  await syncItem(item, { waitForInitialData: true });
  res.json({ connected: true });
}));

// Called after Link update mode succeeds.
app.post('/api/items/:itemId/reconnected', asyncRoute(async (req, res) => {
  const item = await getItem(req.params.itemId);
  if (!item) return res.status(404).json({ error: 'That bank connection no longer exists.' });
  await setItemStatus(item.itemId, 'ok');
  await syncItem(item);
  res.json({ ok: true });
}));

app.delete('/api/items/:itemId', asyncRoute(async (req, res) => {
  const item = await getItem(req.params.itemId);
  if (!item) return res.json({ ok: true });
  await plaidRequest('/item/remove', { access_token: item.accessToken })
    .catch((error) => console.warn('Plaid item remove failed:', error.message));
  await deleteItem(item.itemId);
  res.json({ ok: true });
}));

// ---------- Chat ----------

const SYSTEM_PROMPT = [
  'You are a friendly, practical personal finance assistant inside the user\'s budgeting dashboard.',
  'Use only the supplied JSON: account balances, thisMonth (month to date), sameDaysLastMonth, lastMonth, last6Months, and recentTransactions.',
  '"This month" means thisMonth. Spending already excludes transfers between accounts and credit card payments.',
  'Never invent transactions, balances, or merchants.',
  'For savings questions, name specific categories and merchants from the data and give concrete dollar amounts that add up to the goal.',
  'Spot recurring charges (same merchant, similar amount, regular dates) when asked about subscriptions.',
  'Be concise: a one-sentence answer first, then at most 6 short "- " bullet lines. Plain text only, no markdown headings, bold, or tables.',
  'If the data does not contain the answer, say so.',
].join(' ');

async function askGemini(context, question, history) {
  const contents = [
    ...history.map((message) => ({
      role: message.role === 'user' ? 'user' : 'model',
      parts: [{ text: message.text }],
    })),
    {
      role: 'user',
      parts: [{ text: `Financial data (JSON):\n${JSON.stringify(context)}\n\nQuestion: ${question}` }],
    },
  ];
  const body = JSON.stringify({
    system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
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
    if ((response.status === 503 || response.status === 429) && attempt < 2) {
      await sleep(1500 * (attempt + 1));
      continue;
    }
    throw new Error(`Gemini request failed (${response.status}): ${data.error?.message || 'unknown error'}`);
  }
}

app.post('/api/chat', asyncRoute(async (req, res) => {
  const { question, history } = req.body || {};
  if (typeof question !== 'string' || !question.trim()) {
    return res.status(400).json({ error: 'Please ask a question about your money.' });
  }
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
  }

  await syncAll();
  const data = await loadData();
  if (!data.items.length) {
    return res.status(409).json({ error: 'Connect a bank account first, then ask me anything about your spending.' });
  }

  const recentHistory = (Array.isArray(history) ? history : [])
    .filter((m) => m && typeof m.text === 'string' && (m.role === 'user' || m.role === 'assistant'))
    .slice(-8);
  while (recentHistory[0]?.role === 'assistant') recentHistory.shift();

  try {
    const answer = await askGemini(buildChatContext(data), question.trim(), recentHistory);
    res.json({ answer });
  } catch (error) {
    console.error('Chat failed:', error.message);
    res.status(502).json({ error: 'The assistant is unavailable right now. Please try again in a moment.' });
  }
}));

// ---------- Start ----------

try {
  await initStorage();
} catch (error) {
  console.error(`\nCould not start: ${error.message}\n`);
  process.exit(1);
}
app.listen(port, host, () => {
  console.log(`Finance chatbot API on http://${host}:${port} (Plaid: ${plaidEnv}, countries: ${countryCodes.join(',')}, model: ${geminiModel})`);
});
