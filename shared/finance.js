// Pure finance helpers shared by the Express server (chatbot context) and the
// React dashboard. Plaid amounts: positive = money leaving the account,
// negative = money coming in.

export function categoryLabel(raw) {
  const words = String(raw || 'OTHER').toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// spending | refund | income | transfer
// Money moving between your own accounts (transfers, card payments, loan payments
// landing on a loan account, loan disbursements) is not spending or income.
// Activity on loan accounts is skipped too: the real cost is the payment that
// leaves your checking account, which is already counted.
function classify(transaction, accountType) {
  const pfc = transaction.personal_finance_category || {};
  if (accountType === 'loan') return 'transfer';
  if (pfc.primary === 'TRANSFER_IN' || pfc.primary === 'TRANSFER_OUT') return 'transfer';
  if (pfc.primary === 'LOAN_DISBURSEMENTS') return 'transfer';
  if (pfc.detailed === 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT') return 'transfer';
  if (transaction.amount < 0) {
    if (pfc.primary === 'INCOME') return 'income';
    if (pfc.primary === 'LOAN_PAYMENTS') return 'transfer';
    return 'refund';
  }
  return 'spending';
}

// Reduce a raw Plaid transaction to what the app needs.
// accountType is the Plaid account type (depository, credit, loan, investment).
export function normalizeTransaction(transaction, accountType) {
  const pfc = transaction.personal_finance_category || {};
  return {
    id: transaction.transaction_id,
    accountId: transaction.account_id,
    date: transaction.date,
    name: transaction.merchant_name || transaction.name,
    amount: transaction.amount,
    pending: Boolean(transaction.pending),
    category: categoryLabel(pfc.primary || transaction.category?.[0]),
    kind: classify(transaction, accountType),
    logo: transaction.logo_url || transaction.personal_finance_category_icon_url || null,
  };
}

// ---------- Dates (ISO yyyy-mm-dd strings in local time) ----------

export function toIsoDate(date) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

export function parseIsoDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(iso, days) {
  const date = parseIsoDate(iso);
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

function daysInMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export const PERIODS = [
  { id: 'month', label: 'This month' },
  { id: 'lastMonth', label: 'Last month' },
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
];

// Inclusive date ranges for a period and the comparable period before it.
export function periodRange(periodId, todayIso) {
  const today = parseIsoDate(todayIso);
  const y = today.getFullYear();
  const m = today.getMonth();
  const d = today.getDate();

  if (periodId === 'month') {
    const prevDays = daysInMonth(y, m - 1);
    return {
      from: toIsoDate(new Date(y, m, 1)),
      to: todayIso,
      prevFrom: toIsoDate(new Date(y, m - 1, 1)),
      prevTo: toIsoDate(new Date(y, m - 1, Math.min(d, prevDays))),
      compareLabel: 'same point last month',
    };
  }
  if (periodId === 'lastMonth') {
    return {
      from: toIsoDate(new Date(y, m - 1, 1)),
      to: toIsoDate(new Date(y, m, 0)),
      prevFrom: toIsoDate(new Date(y, m - 2, 1)),
      prevTo: toIsoDate(new Date(y, m - 1, 0)),
      compareLabel: 'the month before',
    };
  }
  const days = periodId === '90d' ? 90 : 30;
  const from = addDays(todayIso, -(days - 1));
  return {
    from,
    to: todayIso,
    prevFrom: addDays(from, -days),
    prevTo: addDays(from, -1),
    compareLabel: `previous ${days} days`,
  };
}

export function inRange(transactions, from, to) {
  return transactions.filter((t) => t.date >= from && t.date <= to);
}

// ---------- Aggregates ----------

const round = (n) => Math.round(n * 100) / 100;

// Spending is purchases minus refunds; transfers and card payments are excluded.
export function spendingTotal(transactions) {
  return round(transactions.reduce((sum, t) => (
    t.kind === 'spending' || t.kind === 'refund' ? sum + t.amount : sum
  ), 0));
}

export function incomeTotal(transactions) {
  return round(transactions.reduce((sum, t) => (t.kind === 'income' ? sum - t.amount : sum), 0));
}

function groupSpending(transactions, keyOf) {
  const groups = new Map();
  for (const t of transactions) {
    if (t.kind !== 'spending' && t.kind !== 'refund') continue;
    const key = keyOf(t);
    const group = groups.get(key) || { name: key, total: 0, count: 0, logo: null };
    group.total += t.amount;
    if (t.kind === 'spending') group.count += 1;
    if (!group.logo && t.logo) group.logo = t.logo;
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, total: round(group.total) }))
    .filter((group) => group.total > 0)
    .sort((a, b) => b.total - a.total);
}

export function byCategory(transactions) {
  return groupSpending(transactions, (t) => t.category);
}

export function byMerchant(transactions) {
  return groupSpending(transactions, (t) => t.name);
}

// Spending and income per calendar month, oldest first.
export function monthlyTotals(transactions, todayIso, months = 6) {
  const today = parseIsoDate(todayIso);
  const result = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const start = new Date(today.getFullYear(), today.getMonth() - i, 1);
    const end = new Date(today.getFullYear(), today.getMonth() - i + 1, 0);
    const slice = inRange(transactions, toIsoDate(start), toIsoDate(end));
    result.push({
      month: toIsoDate(start).slice(0, 7),
      label: start.toLocaleString('en-US', { month: 'short' }),
      partial: i === 0,
      spending: spendingTotal(slice),
      income: incomeTotal(slice),
    });
  }
  return result;
}

// Cumulative spending by day of month: this month (to today) vs last month.
export function spendingPace(transactions, todayIso) {
  const today = parseIsoDate(todayIso);
  const y = today.getFullYear();
  const m = today.getMonth();
  const thisDays = daysInMonth(y, m);
  const lastDays = daysInMonth(y, m - 1);

  const dailyFor = (year, monthIndex, days) => {
    const daily = new Array(days + 1).fill(0);
    const prefix = toIsoDate(new Date(year, monthIndex, 1)).slice(0, 7);
    for (const t of transactions) {
      if (!t.date.startsWith(prefix)) continue;
      if (t.kind !== 'spending' && t.kind !== 'refund') continue;
      daily[Number(t.date.slice(8, 10))] += t.amount;
    }
    return daily;
  };
  const thisDaily = dailyFor(y, m, thisDays);
  const lastDaily = dailyFor(y, m - 1, lastDays);

  const points = [];
  let thisSum = 0;
  let lastSum = 0;
  for (let day = 1; day <= Math.max(thisDays, lastDays); day += 1) {
    if (day <= thisDays) thisSum += thisDaily[day];
    if (day <= lastDays) lastSum += lastDaily[day];
    points.push({
      day,
      thisMonth: day <= today.getDate() ? round(thisSum) : null,
      lastMonth: day <= lastDays ? round(lastSum) : null,
    });
  }
  return points;
}
