import crypto from 'node:crypto';
import pg from 'pg';

// PostgreSQL storage for connected banks (Plaid "items"), their accounts and
// transactions. Plaid access tokens are encrypted with AES-256-GCM using
// TOKEN_ENCRYPTION_KEY so a database dump alone can't be used to read accounts.

let pool;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bank_items (
    item_id TEXT PRIMARY KEY,
    access_token TEXT NOT NULL,
    institution_id TEXT,
    institution_name TEXT,
    cursor TEXT,
    status TEXT NOT NULL DEFAULT 'ok',
    error_code TEXT,
    last_synced_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS bank_accounts (
    account_id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES bank_items(item_id) ON DELETE CASCADE,
    name TEXT,
    official_name TEXT,
    mask TEXT,
    type TEXT,
    subtype TEXT,
    current_balance NUMERIC,
    available_balance NUMERIC,
    credit_limit NUMERIC,
    currency TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS bank_transactions (
    transaction_id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES bank_items(item_id) ON DELETE CASCADE,
    date DATE NOT NULL,
    data JSONB NOT NULL
  );
  CREATE INDEX IF NOT EXISTS bank_transactions_date_idx ON bank_transactions (date);
`;

// ---------- Token encryption ----------

function encryptionKey() {
  const raw = process.env.TOKEN_ENCRYPTION_KEY || '';
  const key = Buffer.from(raw, 'hex');
  if (key.length !== 32) {
    throw new Error(
      'TOKEN_ENCRYPTION_KEY must be 64 hex characters. Generate one with:\n'
      + '  node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"',
    );
  }
  return key;
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

function decrypt(stored) {
  const [version, iv, tag, data] = stored.split(':');
  if (version !== 'v1') throw new Error('Unknown access token format.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

// ---------- Setup ----------

export async function initStorage() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set. Add your PostgreSQL connection string to .env.');
  }
  encryptionKey();
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query(SCHEMA);
}

async function inTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// ---------- Items ----------

function toItem(row) {
  return {
    itemId: row.item_id,
    accessToken: decrypt(row.access_token),
    institutionId: row.institution_id,
    institutionName: row.institution_name,
    cursor: row.cursor || undefined,
    status: row.status,
    errorCode: row.error_code,
    lastSyncedAt: row.last_synced_at,
  };
}

export async function listItems() {
  const { rows } = await pool.query('SELECT * FROM bank_items ORDER BY created_at');
  return rows.map(toItem);
}

export async function getItem(itemId) {
  const { rows } = await pool.query('SELECT * FROM bank_items WHERE item_id = $1', [itemId]);
  return rows[0] ? toItem(rows[0]) : null;
}

export async function saveItem({ itemId, accessToken, institutionId, institutionName }) {
  await pool.query(
    `INSERT INTO bank_items (item_id, access_token, institution_id, institution_name)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (item_id) DO UPDATE SET access_token = EXCLUDED.access_token,
       institution_id = EXCLUDED.institution_id, institution_name = EXCLUDED.institution_name,
       status = 'ok', error_code = NULL`,
    [itemId, encrypt(accessToken), institutionId || null, institutionName || null],
  );
}

export async function setItemStatus(itemId, status, errorCode = null) {
  await pool.query('UPDATE bank_items SET status = $2, error_code = $3 WHERE item_id = $1', [itemId, status, errorCode]);
}

export async function deleteItem(itemId) {
  await pool.query('DELETE FROM bank_items WHERE item_id = $1', [itemId]);
}

// ---------- Sync ----------

export async function saveAccounts(itemId, accounts) {
  await inTransaction(async (client) => {
    for (const a of accounts) {
      await client.query(
        `INSERT INTO bank_accounts (account_id, item_id, name, official_name, mask, type, subtype,
           current_balance, available_balance, credit_limit, currency, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
         ON CONFLICT (account_id) DO UPDATE SET name = EXCLUDED.name, official_name = EXCLUDED.official_name,
           mask = EXCLUDED.mask, type = EXCLUDED.type, subtype = EXCLUDED.subtype,
           current_balance = EXCLUDED.current_balance, available_balance = EXCLUDED.available_balance,
           credit_limit = EXCLUDED.credit_limit, currency = EXCLUDED.currency, updated_at = now()`,
        [
          a.account_id, itemId, a.name, a.official_name, a.mask, a.type, a.subtype,
          a.balances?.current, a.balances?.available, a.balances?.limit,
          a.balances?.iso_currency_code || a.balances?.unofficial_currency_code,
        ],
      );
    }
  });
}

// Apply a full /transactions/sync run and advance the cursor atomically.
export async function applySync(itemId, { added, modified, removed, nextCursor }) {
  await inTransaction(async (client) => {
    for (const t of [...added, ...modified]) {
      await client.query(
        `INSERT INTO bank_transactions (transaction_id, item_id, date, data) VALUES ($1, $2, $3, $4)
         ON CONFLICT (transaction_id) DO UPDATE SET date = EXCLUDED.date, data = EXCLUDED.data`,
        [t.transaction_id, itemId, t.date, t],
      );
    }
    if (removed.length) {
      await client.query('DELETE FROM bank_transactions WHERE transaction_id = ANY($1)', [
        removed.map((t) => t.transaction_id),
      ]);
    }
    await client.query(
      `UPDATE bank_items SET cursor = $2, last_synced_at = now(), status = 'ok', error_code = NULL
       WHERE item_id = $1`,
      [itemId, nextCursor],
    );
  });
}

// ---------- Reads ----------

const num = (value) => (value === null || value === undefined ? null : Number(value));

export async function listAccounts() {
  const { rows } = await pool.query('SELECT * FROM bank_accounts ORDER BY type, name');
  return rows.map((row) => ({
    accountId: row.account_id,
    itemId: row.item_id,
    name: row.name,
    officialName: row.official_name,
    mask: row.mask,
    type: row.type,
    subtype: row.subtype,
    currentBalance: num(row.current_balance),
    availableBalance: num(row.available_balance),
    creditLimit: num(row.credit_limit),
    currency: row.currency,
  }));
}

export async function getTransactionsSince(isoDate) {
  const { rows } = await pool.query(
    'SELECT data FROM bank_transactions WHERE date >= $1 ORDER BY date DESC',
    [isoDate],
  );
  return rows.map((row) => row.data);
}
