import { useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useChartTheme } from '../theme.js';
import { compactMoney, money, monthName, percent } from '../format.js';
import { Card, Legend, ViewToggle } from './ui.jsx';

function ChartTooltip({ active, payload, label, formatLabel }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((p) => p.value !== null && p.value !== undefined);
  if (!rows.length) return null;
  return (
    <div className="chart-tooltip">
      <p className="tooltip-label">{formatLabel ? formatLabel(label, payload) : label}</p>
      {rows.map((p) => (
        <p className="tooltip-row" key={p.dataKey}>
          <span className="legend-swatch" style={{ background: p.color }} />
          <span>{p.name}</span>
          <strong>{money(p.value)}</strong>
        </p>
      ))}
    </div>
  );
}

const axisTick = (t) => ({ fill: t.textSecondary, fontSize: 12 });

// Cumulative spending this month vs last month, by day of month.
export function PaceChart({ pace, today, className }) {
  const t = useChartTheme();
  const [table, setTable] = useState(false);
  const day = Number(today.slice(8, 10));
  const thisName = monthName(today);
  const lastName = monthName(today, -1);
  const lastIndex = pace.reduce((acc, p, i) => (p.lastMonth !== null ? i : acc), 0);
  const current = pace[day - 1]?.thisMonth ?? 0;
  const sameDayLast = pace[day - 1]?.lastMonth ?? 0;

  const endDot = (index, color) => function EndDot(props) {
    if (props.index !== index) return <g key={props.key} />;
    return <circle key={props.key} cx={props.cx} cy={props.cy} r={4} fill={color} stroke={t.surface} strokeWidth={2} />;
  };
  const endLabel = (index) => function EndLabel(props) {
    if (props.index !== index || props.value === null) return null;
    return (
      <text x={props.x + 8} y={props.y} dy={4} fill={t.text} fontSize={12} fontWeight={600}>
        {compactMoney(props.value)}
      </text>
    );
  };

  return (
    <Card
      className={className}
      title="Spending pace"
      subtitle={`${money(current, { cents: false })} spent by ${thisName} ${day}, vs ${money(sameDayLast, { cents: false })} by the same day in ${lastName}`}
      actions={<ViewToggle table={table} onChange={setTable} />}
    >
      {table ? (
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>Day</th><th className="num">{thisName}</th><th className="num">{lastName}</th></tr></thead>
            <tbody>
              {pace.map((p) => (
                <tr key={p.day}>
                  <td>{p.day}</td>
                  <td className="num">{p.thisMonth === null ? '—' : money(p.thisMonth)}</td>
                  <td className="num">{p.lastMonth === null ? '—' : money(p.lastMonth)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <Legend items={[{ label: thisName, color: t.series1 }, { label: lastName, color: t.muted }]} />
          <div className="chart" style={{ height: 300 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={pace} margin={{ top: 12, right: 52, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke={t.grid} />
                <XAxis
                  dataKey="day"
                  type="number"
                  domain={[1, pace.length]}
                  ticks={[1, 5, 10, 15, 20, 25, 30].filter((d) => d <= pace.length)}
                  tick={axisTick(t)}
                  tickLine={false}
                  axisLine={{ stroke: t.axis }}
                />
                <YAxis tickFormatter={compactMoney} tick={axisTick(t)} tickLine={false} axisLine={false} width={56} />
                <Tooltip
                  cursor={{ stroke: t.axis, strokeWidth: 1 }}
                  content={<ChartTooltip formatLabel={(d) => `Day ${d}`} />}
                />
                <Line
                  dataKey="lastMonth"
                  name={lastName}
                  stroke={t.muted}
                  strokeWidth={2}
                  type="linear"
                  dot={endDot(lastIndex, t.muted)}
                  label={endLabel(lastIndex)}
                  activeDot={{ r: 4, stroke: t.surface, strokeWidth: 2 }}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="thisMonth"
                  name={thisName}
                  stroke={t.series1}
                  strokeWidth={2}
                  type="linear"
                  dot={endDot(day - 1, t.series1)}
                  label={endLabel(day - 1)}
                  activeDot={{ r: 4, stroke: t.surface, strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </Card>
  );
}

// Spending vs income per month.
export function MonthlyChart({ monthly, className }) {
  const t = useChartTheme();
  const [table, setTable] = useState(false);
  const full = monthly.filter((m) => !m.partial && (m.spending || m.income));
  const avg = full.length ? full.reduce((s, m) => s + m.spending, 0) / full.length : 0;

  return (
    <Card
      className={className}
      title="Spending vs income"
      subtitle={avg ? `You spend about ${money(avg, { cents: false })} in a typical month` : 'Last 6 months'}
      actions={<ViewToggle table={table} onChange={setTable} />}
    >
      {table ? (
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>Month</th><th className="num">Spending</th><th className="num">Income</th></tr></thead>
            <tbody>
              {monthly.map((m) => (
                <tr key={m.month}>
                  <td>{m.label}{m.partial ? ' (so far)' : ''}</td>
                  <td className="num">{money(m.spending)}</td>
                  <td className="num">{money(m.income)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <Legend items={[{ label: 'Spending', color: t.series1 }, { label: 'Income', color: t.series2 }]} />
          <div className="chart" style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthly} barGap={2} barCategoryGap="30%" margin={{ top: 12, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke={t.grid} />
                <XAxis
                  dataKey="label"
                  tick={axisTick(t)}
                  tickLine={false}
                  axisLine={{ stroke: t.axis }}
                  tickFormatter={(label, i) => (monthly[i]?.partial ? `${label}*` : label)}
                />
                <YAxis tickFormatter={compactMoney} tick={axisTick(t)} tickLine={false} axisLine={false} width={56} />
                <Tooltip
                  cursor={{ fill: t.hover }}
                  content={(
                    <ChartTooltip
                      formatLabel={(label, payload) => `${label}${payload?.[0]?.payload?.partial ? ' (so far)' : ''}`}
                    />
                  )}
                />
                <Bar dataKey="spending" name="Spending" fill={t.series1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                <Bar dataKey="income" name="Income" fill={t.series2} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="chart-note">* Current month, so far</p>
        </>
      )}
    </Card>
  );
}

// Horizontal bars per category; clicking one filters the transactions list.
export function CategoryBreakdown({ categories, total, selected, onSelect, className }) {
  const top = categories.slice(0, 7);
  const rest = categories.slice(7);
  const rows = rest.length
    ? [...top, { name: 'Other', total: rest.reduce((s, c) => s + c.total, 0), count: rest.reduce((s, c) => s + c.count, 0), other: true }]
    : top;
  const max = Math.max(...rows.map((r) => r.total), 1);

  return (
    <Card className={className} title="Where it went" subtitle="Spending by category. Click one to filter transactions.">
      {rows.length === 0 ? (
        <p className="empty-note">No spending in this period.</p>
      ) : (
        <ul className="bars">
          {rows.map((row) => {
            const active = selected === row.name;
            return (
              <li key={row.name}>
                <button
                  type="button"
                  className={`bar-row ${active ? 'active' : ''}`}
                  onClick={() => !row.other && onSelect(active ? null : row.name)}
                  disabled={row.other}
                  aria-pressed={active}
                  title={`${row.name}: ${money(row.total)} · ${percent(row.total / (total || 1))} of spending · ${row.count} purchases`}
                >
                  <span className="bar-name">{row.name}</span>
                  <span className="bar-amount">{money(row.total, { cents: false })}</span>
                  <span className="bar-track">
                    <span className="bar-fill" style={{ width: `${Math.max(1.5, (row.total / max) * 100)}%` }} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
