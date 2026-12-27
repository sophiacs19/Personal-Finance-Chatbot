import { parseIsoDate } from '../shared/finance.js';

const full = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function money(value, { cents = true } = {}) {
  const n = Number(value) || 0;
  const body = (cents ? full : whole).format(Math.abs(n));
  return `${n < 0 ? '-' : ''}$${body}`;
}

// Axis ticks: full under 10,000, compact above.
export function compactMoney(value) {
  const raw = Number(value) || 0;
  const n = Math.abs(raw);
  const sign = raw < 0 ? '-' : '';
  if (n >= 1_000_000) return `${sign}$${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 10_000) return `${sign}$${Math.round(n / 1000)}K`;
  return `${sign}$${whole.format(n)}`;
}

export function percent(value) {
  return `${Math.round(Math.abs(value) * 100)}%`;
}

export function shortDate(iso) {
  return parseIsoDate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function monthName(iso, offset = 0) {
  const date = parseIsoDate(iso);
  return new Date(date.getFullYear(), date.getMonth() + offset, 1).toLocaleString('en-US', { month: 'long' });
}

export function relativeTime(timestamp) {
  if (!timestamp) return 'never';
  const seconds = Math.max(0, (Date.now() - new Date(timestamp).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} hr ago`;
  return `${Math.floor(seconds / 86400)} days ago`;
}

export function titleCase(text) {
  return String(text || '').replace(/\b\w/g, (c) => c.toUpperCase());
}
