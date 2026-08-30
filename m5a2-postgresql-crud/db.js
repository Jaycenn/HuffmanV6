/**
 * db.js - the one place that knows how to reach PostgreSQL.
 *
 * Everything else in this project asks `query()` for data and never touches the
 * driver directly. That single seam is what lets the tests run the very same
 * repository code against an in-memory Postgres (`pg-mem`) instead of a server.
 *
 * Connecting to a real database: node-postgres reads `DATABASE_URL`, or falls
 * back to the standard `PGHOST` / `PGPORT` / `PGUSER` / `PGPASSWORD` /
 * `PGDATABASE` variables when no connection string is set. Credentials live in
 * the environment - never in the source, and never in `student.json`.
 *
 *   DATABASE_URL=postgres://user:password@localhost:5432/haunted npm start
 */
import pg from 'pg'

const { Pool } = pg

/** Lazily created connection pool; a test can swap in its own via `usePool()`. */
let pool = null

/**
 * The pool this process talks to, created on first use so that importing this
 * module never opens a socket by itself.
 *
 * A pool (rather than a single client) is what you want for a web server: it
 * keeps a small set of connections open and hands one to each request.
 */
export function getPool() {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      // Hosted Postgres (Neon, Supabase, Render, ...) requires TLS.
      ssl: process.env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : undefined,
    })
  }
  return pool
}

/**
 * Run one SQL statement.
 *
 * @param {string} text SQL with `$1, $2, ...` placeholders - never user input.
 * @param {unknown[]} [values] The values for those placeholders.
 * @returns {Promise<import('pg').QueryResult>}
 */
export function query(text, values) {
  return getPool().query(text, values)
}

/**
 * Point this module at a different pool. The test suite uses it to inject
 * `pg-mem`; a real application never calls it.
 */
export function usePool(replacement) {
  pool = replacement
}

/** Close the pool - call it when a script or server shuts down. */
export async function closePool() {
  if (pool) {
    await pool.end()
    pool = null
  }
}
