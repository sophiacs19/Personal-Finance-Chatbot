import pg from 'pg';

// Storage for the single connected Plaid item and its synced transactions.
// Uses PostgreSQL when DATABASE_URL is reachable; otherwise falls back to
// in-memory storage so the app still works (data is lost on restart).

let pool;
let usingPostgres = false;

const memory = {
  accessToken: undefined,
  cursor: undefined,
  transactions: new Map(),
};

export async function initStorage() {
  if (!process.env.DATABASE_URL) {
    console.warn('DATABASE_URL is not set. Using in-memory storage.');
    return;
  }

  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS plaid_items (
        id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        access_token TEXT NOT NULL,
        cursor TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS transactions (
        transaction_id TEXT PRIMARY KEY,
        date DATE NOT NULL,
        data JSONB NOT NULL
      );
      CREATE INDEX IF NOT EXISTS transactions_date_idx ON transactions (date);
    `);
    usingPostgres = true;
    console.log('Connected to PostgreSQL.');
  } catch (error) {
    console.warn(`Could not connect to PostgreSQL (${error.code || error.message}). Using in-memory storage.`);
    await pool.end().catch(() => {});
    pool = undefined;
  }
}

export function storageMode() {
  return usingPostgres ? 'postgres' : 'memory';
}

export async function getItem() {
  if (!usingPostgres) {
    return memory.accessToken ? { accessToken: memory.accessToken, cursor: memory.cursor } : null;
  }
  const { rows } = await pool.query('SELECT access_token, cursor FROM plaid_items WHERE id = 1');
  return rows[0] ? { accessToken: rows[0].access_token, cursor: rows[0].cursor || undefined } : null;
}

// Replace any existing item and wipe its transactions.
export async function saveNewItem(accessToken) {
  if (!usingPostgres) {
    memory.accessToken = accessToken;
    memory.cursor = undefined;
    memory.transactions.clear();
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM transactions');
    await client.query(
      `INSERT INTO plaid_items (id, access_token, cursor) VALUES (1, $1, NULL)
       ON CONFLICT (id) DO UPDATE SET access_token = EXCLUDED.access_token, cursor = NULL, updated_at = now()`,
      [accessToken],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function clearItem() {
  if (!usingPostgres) {
    memory.accessToken = undefined;
    memory.cursor = undefined;
    memory.transactions.clear();
    return;
  }
  await pool.query('DELETE FROM transactions');
  await pool.query('DELETE FROM plaid_items');
}

// Apply one page of /transactions/sync results and advance the cursor atomically.
export async function applySyncPage({ added, modified, removed, nextCursor }) {
  const upserts = [...added, ...modified];

  if (!usingPostgres) {
    for (const transaction of upserts) memory.transactions.set(transaction.transaction_id, transaction);
    for (const transaction of removed) memory.transactions.delete(transaction.transaction_id);
    memory.cursor = nextCursor;
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const transaction of upserts) {
      await client.query(
        `INSERT INTO transactions (transaction_id, date, data) VALUES ($1, $2, $3)
         ON CONFLICT (transaction_id) DO UPDATE SET date = EXCLUDED.date, data = EXCLUDED.data`,
        [transaction.transaction_id, transaction.date, transaction],
      );
    }
    if (removed.length) {
      await client.query('DELETE FROM transactions WHERE transaction_id = ANY($1)', [
        removed.map((transaction) => transaction.transaction_id),
      ]);
    }
    await client.query('UPDATE plaid_items SET cursor = $1, updated_at = now() WHERE id = 1', [nextCursor]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function getTransactionsSince(isoDate) {
  if (!usingPostgres) {
    return [...memory.transactions.values()].filter((transaction) => transaction.date >= isoDate);
  }
  const { rows } = await pool.query('SELECT data FROM transactions WHERE date >= $1', [isoDate]);
  return rows.map((row) => row.data);
}
