import { useMemo, useState } from 'react';
import { money, relativeTime, shortDate, titleCase } from '../format.js';
import { AlertIcon, PlusIcon, SearchIcon } from './Icons.jsx';
import { Avatar, Card } from './ui.jsx';

export function MerchantList({ merchants, className }) {
  return (
    <Card className={className} title="Top merchants" subtitle="Where you spent the most">
      {merchants.length === 0 ? (
        <p className="empty-note">No purchases in this period.</p>
      ) : (
        <ol className="merchant-list">
          {merchants.map((m) => (
            <li key={m.name}>
              <Avatar name={m.name} logo={m.logo} />
              <div className="grow">
                <p className="row-title">{m.name}</p>
                <p className="row-sub">{m.count} {m.count === 1 ? 'purchase' : 'purchases'}</p>
              </div>
              <span className="row-amount">{money(m.total)}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function balanceOf(account) {
  return account.currentBalance ?? account.availableBalance ?? 0;
}

export function Accounts({ items, onAdd, onReconnect, onRemove, busy, className }) {
  const [confirming, setConfirming] = useState(null);
  const count = items.reduce((n, item) => n + item.accounts.length, 0);

  return (
    <Card
      className={className}
      title="Accounts"
      subtitle={`${count} ${count === 1 ? 'account' : 'accounts'} at ${items.length} ${items.length === 1 ? 'bank' : 'banks'}`}
      actions={(
        <button type="button" className="btn ghost sm" onClick={onAdd} disabled={busy}>
          <PlusIcon width={14} height={14} /> Add bank
        </button>
      )}
    >
      <div className="institutions">
        {items.map((item) => (
          <div className="institution" key={item.itemId}>
            <div className="institution-head">
              <p className="row-title">{item.institutionName}</p>
              <p className="row-sub">Updated {relativeTime(item.lastSyncedAt)}</p>
            </div>

            {item.status === 'login_required' && (
              <div className="inline-alert">
                <AlertIcon width={16} height={16} />
                <span>Your bank needs you to sign in again.</span>
                <button type="button" className="btn primary sm" onClick={() => onReconnect(item.itemId)} disabled={busy}>Reconnect</button>
              </div>
            )}
            {item.status === 'error' && (
              <div className="inline-alert">
                <AlertIcon width={16} height={16} />
                <span>Couldn&apos;t refresh this bank{item.errorCode ? ` (${item.errorCode})` : ''}. It will retry on the next refresh.</span>
              </div>
            )}

            <ul className="account-list">
              {item.accounts.map((a) => (
                <li key={a.accountId}>
                  <div className="grow">
                    <p className="row-title">{a.name}</p>
                    <p className="row-sub">{titleCase(a.subtype || a.type)}{a.mask ? ` ••${a.mask}` : ''}</p>
                  </div>
                  <div className="align-end">
                    <p className="row-amount">{money(balanceOf(a))}</p>
                    <p className="row-sub">
                      {a.type === 'credit'
                        ? (a.creditLimit ? `owed of ${money(a.creditLimit, { cents: false })}` : 'owed')
                        : (a.availableBalance !== null && a.availableBalance !== a.currentBalance
                          ? `${money(a.availableBalance)} available` : (a.type === 'loan' ? 'owed' : 'balance'))}
                    </p>
                  </div>
                </li>
              ))}
            </ul>

            <div className="institution-foot">
              {confirming === item.itemId ? (
                <>
                  <span>Disconnect {item.institutionName} and delete its data here?</span>
                  <button type="button" className="btn danger sm" onClick={() => { setConfirming(null); onRemove(item.itemId); }}>Disconnect</button>
                  <button type="button" className="btn ghost sm" onClick={() => setConfirming(null)}>Cancel</button>
                </>
              ) : (
                <button type="button" className="link-btn" onClick={() => setConfirming(item.itemId)}>Disconnect</button>
              )}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

const KIND_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'spending', label: 'Spending' },
  { id: 'income', label: 'Income' },
  { id: 'transfer', label: 'Transfers' },
];

export function Transactions({ transactions, accountsById, category, onClearCategory, className }) {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [limit, setLimit] = useState(25);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter((t) => {
      if (category && t.category !== category) return false;
      if (kind === 'spending' && t.kind !== 'spending' && t.kind !== 'refund') return false;
      if (kind === 'income' && t.kind !== 'income') return false;
      if (kind === 'transfer' && t.kind !== 'transfer') return false;
      return !q || t.name.toLowerCase().includes(q) || t.category.toLowerCase().includes(q);
    });
  }, [transactions, query, kind, category]);

  return (
    <Card className={className} title="Transactions" subtitle={`${filtered.length} in this period`}>
      <div className="toolbar">
        <label className="search">
          <SearchIcon width={16} height={16} />
          <input
            type="search"
            placeholder="Search merchants or categories"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setLimit(25); }}
            aria-label="Search transactions"
          />
        </label>
        <div className="chips" role="group" aria-label="Transaction type">
          {KIND_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`chip ${kind === f.id ? 'active' : ''}`}
              aria-pressed={kind === f.id}
              onClick={() => { setKind(f.id); setLimit(25); }}
            >
              {f.label}
            </button>
          ))}
        </div>
        {category && (
          <button type="button" className="chip active removable" onClick={onClearCategory}>
            {category} <span aria-hidden="true">×</span>
            <span className="sr-only">Clear category filter</span>
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <p className="empty-note">No transactions match.</p>
      ) : (
        <div className="table-scroll">
          <table className="tx-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Merchant</th>
                <th className="hide-sm">Category</th>
                <th className="hide-md">Account</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, limit).map((t) => {
                const account = accountsById.get(t.accountId);
                const incoming = t.amount < 0;
                return (
                  <tr key={t.id}>
                    <td className="nowrap muted">{shortDate(t.date)}</td>
                    <td>
                      <div className="tx-merchant">
                        <Avatar name={t.name} logo={t.logo} size={28} />
                        <span className="tx-name">{t.name}</span>
                        {t.pending && <span className="badge">Pending</span>}
                      </div>
                    </td>
                    <td className="hide-sm muted">{t.category}</td>
                    <td className="hide-md muted nowrap">{account ? `${account.name}${account.mask ? ` ••${account.mask}` : ''}` : ''}</td>
                    <td className={`num nowrap ${incoming ? 'positive' : ''}`}>
                      {incoming ? `+${money(-t.amount)}` : money(t.amount)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {filtered.length > limit && (
        <button type="button" className="btn ghost show-more" onClick={() => setLimit((n) => n + 50)}>
          Show more ({filtered.length - limit} left)
        </button>
      )}
    </Card>
  );
}
