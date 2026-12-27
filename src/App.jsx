import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  PERIODS, byCategory, byMerchant, inRange, incomeTotal, monthlyTotals, periodRange,
  spendingPace, spendingTotal,
} from '../shared/finance.js';
import { api } from './api.js';
import { money, relativeTime } from './format.js';
import { usePlaidLink } from './usePlaidLink.js';
import { CategoryBreakdown, MonthlyChart, PaceChart } from './components/Charts.jsx';
import { Accounts, MerchantList, Transactions } from './components/Lists.jsx';
import { Chat } from './components/Chat.jsx';
import {
  AlertIcon, BankIcon, ChartIcon, ChatIcon, CloseIcon, LockIcon, LogoIcon, PlusIcon, RefreshIcon, SparkIcon,
} from './components/Icons.jsx';
import { StatTile } from './components/ui.jsx';

const change = (now, before) => (before > 0 ? (now - before) / before : null);

function computeView(data, period) {
  const { today, transactions, items } = data;
  const range = periodRange(period, today);
  const current = inRange(transactions, range.from, range.to);
  const previous = inRange(transactions, range.prevFrom, range.prevTo);
  const accounts = items.flatMap((item) => item.accounts);
  const sum = (list) => list.reduce((s, a) => s + (a.currentBalance ?? a.availableBalance ?? 0), 0);

  const spent = spendingTotal(current);
  const income = incomeTotal(current);
  const days = Math.max(1, Math.round((new Date(range.to) - new Date(range.from)) / 86400000) + 1);

  return {
    range,
    current,
    spent,
    income,
    net: income - spent,
    dailyAverage: spent / days,
    spentChange: change(spent, spendingTotal(previous)),
    incomeChange: change(income, incomeTotal(previous)),
    cash: sum(accounts.filter((a) => a.type === 'depository')),
    cashAccounts: accounts.filter((a) => a.type === 'depository').length,
    creditOwed: sum(accounts.filter((a) => a.type === 'credit')),
    categories: byCategory(current),
    merchants: byMerchant(current).slice(0, 6),
    monthly: monthlyTotals(transactions, today, 6),
    pace: spendingPace(transactions, today),
    accountsById: new Map(accounts.map((a) => [a.accountId, a])),
  };
}

function EmptyState({ sandbox, onConnect, busy }) {
  return (
    <div className="empty card">
      <span className="empty-icon"><BankIcon width={28} height={28} /></span>
      <h2>Connect a bank to see your dashboard</h2>
      <p className="empty-lead">
        Link checking, savings and credit card accounts through Plaid. You sign in on your bank&apos;s own
        screen. This app never sees your password.
      </p>
      <button type="button" className="btn primary lg" onClick={onConnect} disabled={busy}>
        <PlusIcon width={16} height={16} /> {busy ? 'Opening…' : 'Connect a bank'}
      </button>
      <ul className="features">
        <li><ChartIcon width={18} height={18} /> Spending by category, merchant and month</li>
        <li><SparkIcon width={18} height={18} /> Ask questions in plain English</li>
        <li><LockIcon width={18} height={18} /> Access tokens encrypted, stored only on this computer</li>
      </ul>
      {sandbox && (
        <p className="sandbox-hint">
          <strong>Sandbox mode, test data only.</strong> Pick any bank and sign in with
          {' '}<code>user_transactions_dynamic</code> / <code>pass_good</code>. To use your real bank,
          set <code>PLAID_ENV=production</code> with your production keys.
        </p>
      )}
    </div>
  );
}

export default function App() {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [period, setPeriod] = useState('month');
  const [category, setCategory] = useState(null);
  const [chatOpen, setChatOpen] = useState(false);

  const load = useCallback(async ({ refresh = false } = {}) => {
    if (refresh) setRefreshing(true);
    try {
      setData(await api(`/api/dashboard${refresh ? '?refresh=1' : ''}`));
      setLoadError('');
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const plaid = usePlaidLink({
    onConnected: () => load(),
    onError: (error) => setNotice(error.message),
  });

  const removeItem = async (itemId) => {
    try {
      await api(`/api/items/${encodeURIComponent(itemId)}`, { method: 'DELETE' });
      await load();
    } catch (error) {
      setNotice(error.message);
    }
  };

  const view = useMemo(() => (data?.items.length ? computeView(data, period) : null), [data, period]);
  const connected = Boolean(data?.items.length);
  const sandbox = data?.plaidEnv === 'sandbox';
  const needsLogin = data?.items.filter((item) => item.status === 'login_required') || [];
  const lastSynced = data?.items.map((i) => i.lastSyncedAt).filter(Boolean).sort().at(-1);
  const periodLabel = PERIODS.find((p) => p.id === period)?.label.toLowerCase();

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark"><LogoIcon width={16} height={16} /></span>
            <span className="brand-name">Personal Finance</span>
            {data && <span className={`env-badge ${sandbox ? 'sandbox' : 'live'}`}>{sandbox ? 'Sandbox' : 'Live'}</span>}
          </div>
          <div className="topbar-actions">
            {connected && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => load({ refresh: true })}
                disabled={refreshing}
                title="Refresh from your banks"
                aria-label="Refresh from your banks"
              >
                <RefreshIcon width={16} height={16} className={refreshing ? 'spin' : ''} />
              </button>
            )}
            <button
              type="button"
              className="btn primary"
              onClick={() => plaid.open()}
              disabled={plaid.busy}
              aria-label={connected ? 'Add bank' : 'Connect a bank'}
            >
              <PlusIcon width={16} height={16} />
              <span className="hide-xs">{connected ? 'Add bank' : 'Connect a bank'}</span>
            </button>
          </div>
        </div>
      </header>

      <div className="layout">
        <main className="dashboard">
          {plaid.state === 'importing' && (
            <div className="banner info" role="status">
              <span className="spinner" /> Importing your accounts and transactions. This can take up to 30 seconds…
            </div>
          )}
          {notice && (
            <div className="banner error" role="alert">
              <AlertIcon width={16} height={16} />
              <span className="grow">{notice}</span>
              <button type="button" className="icon-btn" onClick={() => setNotice('')} aria-label="Dismiss">
                <CloseIcon width={14} height={14} />
              </button>
            </div>
          )}
          {needsLogin.map((item) => (
            <div className="banner warning" key={item.itemId} role="alert">
              <AlertIcon width={16} height={16} />
              <span className="grow">{item.institutionName} needs you to sign in again to keep syncing.</span>
              <button type="button" className="btn primary sm" onClick={() => plaid.open({ itemId: item.itemId })} disabled={plaid.busy}>
                Reconnect
              </button>
            </div>
          ))}

          {!data && !loadError && <div className="loading card"><span className="spinner" /> Loading your dashboard…</div>}
          {loadError && !data && (
            <div className="banner error" role="alert">
              <AlertIcon width={16} height={16} />
              <span className="grow">{loadError}</span>
              <button type="button" className="btn ghost sm" onClick={() => load()}>Try again</button>
            </div>
          )}

          {data && !connected && <EmptyState sandbox={sandbox} onConnect={() => plaid.open()} busy={plaid.busy} />}

          {view && (
            <>
              <div className="page-head">
                <div>
                  <h1>Overview</h1>
                  <p className="page-sub">Synced {relativeTime(lastSynced)}</p>
                </div>
                <div className="segmented" role="group" aria-label="Time period">
                  {PERIODS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={period === p.id ? 'active' : ''}
                      aria-pressed={period === p.id}
                      onClick={() => { setPeriod(p.id); setCategory(null); }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="kpis">
                <StatTile
                  hero
                  label={`Spent ${periodLabel}`}
                  value={money(view.spent)}
                  delta={{ value: view.spentChange, upIsGood: false, label: view.range.compareLabel }}
                  hint={`${money(view.dailyAverage)} per day on average`}
                />
                <StatTile
                  label="Income"
                  value={money(view.income)}
                  delta={{ value: view.incomeChange, upIsGood: true, label: view.range.compareLabel }}
                />
                <StatTile
                  label="Net cash flow"
                  value={`${view.net >= 0 ? '+' : ''}${money(view.net)}`}
                  hint={view.net >= 0 ? 'You earned more than you spent' : 'You spent more than you earned'}
                />
                <StatTile
                  label="Cash on hand"
                  value={money(view.cash)}
                  hint={view.creditOwed > 0
                    ? `${money(view.creditOwed)} owed on credit cards`
                    : `Across ${view.cashAccounts} ${view.cashAccounts === 1 ? 'account' : 'accounts'}`}
                />
              </div>

              <div className="grid">
                <PaceChart className="span-2" pace={view.pace} today={data.today} />
                <CategoryBreakdown
                  categories={view.categories}
                  total={view.spent}
                  selected={category}
                  onSelect={setCategory}
                />
                <MonthlyChart className="span-2" monthly={view.monthly} />
                <MerchantList merchants={view.merchants} />
                <Transactions
                  className="span-2"
                  transactions={view.current}
                  accountsById={view.accountsById}
                  category={category}
                  onClearCategory={() => setCategory(null)}
                />
                <Accounts
                  items={data.items}
                  onAdd={() => plaid.open()}
                  onReconnect={(itemId) => plaid.open({ itemId })}
                  onRemove={removeItem}
                  busy={plaid.busy}
                />
              </div>
            </>
          )}
        </main>

        <aside className={`chat-panel ${chatOpen ? 'open' : ''}`} aria-label="Finance assistant">
          <Chat connected={connected} onClose={() => setChatOpen(false)} />
        </aside>
      </div>

      <button
        type="button"
        className={`chat-fab ${chatOpen ? 'hidden' : ''}`}
        onClick={() => setChatOpen(true)}
        aria-label="Open finance assistant"
      >
        <ChatIcon width={20} height={20} /> Ask
      </button>
    </div>
  );
}
