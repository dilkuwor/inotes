import 'server-only';
import { Pool, type PoolClient } from 'pg';

/** Schema migrations, applied in order on first use. Never edit a shipped entry: append a new one. */
const MIGRATIONS: string[] = [
  `CREATE TABLE users (
     id TEXT PRIMARY KEY,
     google_sub TEXT UNIQUE NOT NULL,
     email TEXT NOT NULL,
     name TEXT NOT NULL DEFAULT '',
     picture TEXT NOT NULL DEFAULT '',
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at TIMESTAMPTZ NOT NULL
   );
   CREATE INDEX sessions_user ON sessions(user_id);
   CREATE SEQUENCE records_seq;
   CREATE TABLE records (
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     tbl TEXT NOT NULL,
     id TEXT NOT NULL,
     data JSONB,
     t BIGINT NOT NULL,
     deleted BOOLEAN NOT NULL DEFAULT false,
     seq BIGINT NOT NULL DEFAULT nextval('records_seq'),
     PRIMARY KEY (user_id, tbl, id)
   );
   CREATE INDEX records_user_seq ON records(user_id, seq);`,
  `CREATE TABLE page_text (
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     page_id TEXT NOT NULL,
     text TEXT NOT NULL,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, page_id)
   );
   CREATE TABLE ai_usage (
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     day DATE NOT NULL,
     calls INT NOT NULL DEFAULT 0,
     PRIMARY KEY (user_id, day)
   );
   CREATE TABLE shares (
     token TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     notebook_id TEXT NOT NULL,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     UNIQUE (user_id, notebook_id)
   );`,
];

const g = globalThis as unknown as { __inotesPool?: Pool; __inotesReady?: Promise<void> };

export function hasDatabase() {
  return !!process.env.DATABASE_URL;
}

function pool() {
  if (!g.__inotesPool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
    // Dockyard's shared Postgres uses a self-signed certificate; the connection never leaves the machine.
    const ssl = /sslmode=disable/.test(process.env.DATABASE_URL) || process.env.PGSSL === 'off' ? false : { rejectUnauthorized: false };
    g.__inotesPool = new Pool({ connectionString: process.env.DATABASE_URL.replace(/[?&]sslmode=[^&]*/, ''), ssl, max: 10 });
  }
  return g.__inotesPool;
}

async function migrate() {
  const c = await pool().connect();
  try {
    await c.query('SELECT pg_advisory_lock(727001)');
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (version INT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
    const { rows } = await c.query<{ v: number | null }>('SELECT max(version) AS v FROM schema_migrations');
    for (let v = (rows[0].v ?? 0) + 1; v <= MIGRATIONS.length; v++) {
      await c.query('BEGIN');
      try {
        await c.query(MIGRATIONS[v - 1]);
        await c.query('INSERT INTO schema_migrations(version) VALUES ($1)', [v]);
        await c.query('COMMIT');
      } catch (err) {
        await c.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    await c.query('SELECT pg_advisory_unlock(727001)').catch(() => {});
    c.release();
  }
}

/** The pool, once the schema is up to date. */
export async function sql() {
  if (!g.__inotesReady) {
    g.__inotesReady = migrate().catch((err) => {
      g.__inotesReady = undefined;
      throw err;
    });
  }
  await g.__inotesReady;
  return pool();
}

export async function withTx<T>(fn: (c: PoolClient) => Promise<T>) {
  const c = await (await sql()).connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}
