import { useState } from 'react';
import { ArrowDownIcon, ArrowUpIcon } from './Icons.jsx';

export function Card({ title, subtitle, actions, className = '', children }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          <div>
            {title && <h2 className="card-title">{title}</h2>}
            {subtitle && <p className="card-subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

// delta: { value (fraction), upIsGood, label }
export function StatTile({ label, value, delta, hint, hero = false }) {
  let deltaNode = null;
  if (delta && Number.isFinite(delta.value) && Math.abs(delta.value) >= 0.005) {
    const up = delta.value > 0;
    const good = up === delta.upIsGood;
    const Arrow = up ? ArrowUpIcon : ArrowDownIcon;
    deltaNode = (
      <p className={`delta ${good ? 'good' : 'bad'}`}>
        <Arrow width={14} height={14} />
        {Math.abs(delta.value) >= 10 ? 'Over 999%' : `${Math.round(Math.abs(delta.value) * 100)}%`}
        {' '}{up ? 'more' : 'less'} than {delta.label}
      </p>
    );
  } else if (delta) {
    deltaNode = <p className="delta neutral">About the same as {delta.label}</p>;
  }

  return (
    <div className={`stat ${hero ? 'stat-hero' : ''}`}>
      <p className="stat-label">{label}</p>
      <p className="stat-value">{value}</p>
      {deltaNode}
      {hint && <p className="stat-hint">{hint}</p>}
    </div>
  );
}

export function Avatar({ name, logo, size = 32 }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size };
  if (logo && !failed) {
    return <img className="avatar" src={logo} alt="" style={style} onError={() => setFailed(true)} />;
  }
  return <span className="avatar avatar-initial" style={style} aria-hidden="true">{(name || '?').trim().charAt(0).toUpperCase()}</span>;
}

export function Legend({ items }) {
  return (
    <ul className="legend">
      {items.map((item) => (
        <li key={item.label}>
          <span className="legend-swatch" style={{ background: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

export function ViewToggle({ table, onChange }) {
  return (
    <button type="button" className="btn ghost sm" onClick={() => onChange(!table)} aria-pressed={table}>
      {table ? 'Chart' : 'Table'}
    </button>
  );
}
