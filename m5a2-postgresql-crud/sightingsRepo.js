/**
 * sightingsRepo.js - the data-access layer for HAUnted Sightings.
 *
 * One job: turn a request for data into SQL and hand back plain JavaScript
 * (a row object, an array of rows, `null`, or a boolean). It knows nothing
 * about HTTP - no `req`, no `res`, no status codes. In the capstone the Express
 * routes call exactly these six functions and decide what to do with the result.
 *
 * Every value that comes from a caller travels as a `$1, $2, ...` placeholder
 * with a matching values array, so PostgreSQL parses the SQL *before* it ever
 * sees the data. A quote or a `--` inside a value is then just text; it can
 * never become part of the statement. Building SQL by concatenating input is
 * the classic SQL-injection bug, and there is not a single `+` on a query
 * string in this file.
 */
import { query } from './db.js'

/**
 * The columns every read hands back, in a fixed order.
 *
 * This is a constant in this file - not caller input - so interpolating it is
 * safe. Naming the columns instead of `SELECT *` also means adding a column
 * later cannot silently change what the API returns.
 */
const COLUMNS = 'id, location, description, witness, spookiness, sighted_at'

/**
 * The fields `update()` is allowed to write, mapped from the JavaScript name a
 * caller sends to the actual column name.
 *
 * A partial update needs a different SET clause per call, so the *column names*
 * are assembled at runtime - but only ever from this hard-coded list. Anything
 * a caller sends that is not a key here is ignored, so an attacker cannot smuggle
 * a column name (or any SQL) in through the request body. The values themselves
 * always go in as placeholders.
 */
const UPDATABLE_COLUMNS = new Map([
  ['location', 'location'],
  ['description', 'description'],
  ['witness', 'witness'],
  ['spookiness', 'spookiness'],
  ['sightedAt', 'sighted_at'],
])

/**
 * Coerce whatever arrived as an id into a positive integer.
 *
 * Route parameters are strings (`/sightings/7` gives `'7'`), so the happy path
 * is a cast. Anything that is not a whole number - `'abc'`, `undefined`, `1.5` -
 * is not an id any row can have, so it is reported as "no such row" rather than
 * sent to PostgreSQL to fail there.
 *
 * @returns {number|null} The id, or `null` when the input cannot be one.
 */
function toId(value) {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

/**
 * Create the `sightings` table if it does not exist yet.
 *
 * Safe to run on every boot: `IF NOT EXISTS` makes it a no-op once the table is
 * there, so the app can set up its own schema on start-up.
 *
 * @returns {Promise<void>}
 */
export async function createSchema() {
  await query(`
    CREATE TABLE IF NOT EXISTS sightings (
      id          SERIAL PRIMARY KEY,
      location    TEXT      NOT NULL,
      description TEXT      NOT NULL,
      witness     TEXT,
      spookiness  INTEGER   NOT NULL DEFAULT 1,
      sighted_at  TIMESTAMP NOT NULL DEFAULT now()
    )
  `)
}

/**
 * Insert one sighting.
 *
 * `location` and `description` are required (the column is `NOT NULL`, so a
 * missing one is rejected by the database); `witness`, `spookiness` and
 * `sightedAt` fall back to sensible defaults. `RETURNING` hands back the stored
 * row in the same round trip, so the caller gets the generated `id` without a
 * second query.
 *
 * @param {object} sighting
 * @param {string} sighting.location    Where it happened, e.g. 'SJH 7th floor'.
 * @param {string} sighting.description What was seen.
 * @param {string} [sighting.witness]   Who saw it; `null` when anonymous.
 * @param {number} [sighting.spookiness] 1-5, defaults to 1.
 * @param {Date|string} [sighting.sightedAt] When it happened; defaults to now.
 * @returns {Promise<object>} The row that was stored.
 */
export async function create(sighting = {}) {
  const { rows } = await query(
    `INSERT INTO sightings (location, description, witness, spookiness, sighted_at)
     VALUES ($1, $2, $3, $4, COALESCE($5, now()))
     RETURNING ${COLUMNS}`,
    [
      sighting.location,
      sighting.description,
      sighting.witness ?? null,
      sighting.spookiness ?? 1,
      sighting.sightedAt ?? null,
    ],
  )
  return rows[0]
}

/**
 * Every sighting, oldest first.
 *
 * @returns {Promise<object[]>} The rows - an empty array when there are none.
 */
export async function getAll() {
  const { rows } = await query(`SELECT ${COLUMNS} FROM sightings ORDER BY id`)
  return rows
}

/**
 * One sighting by id.
 *
 * @param {number|string} id
 * @returns {Promise<object|null>} The row, or `null` when no row has that id.
 */
export async function getById(id) {
  const key = toId(id)
  if (key === null) return null

  const { rows } = await query(`SELECT ${COLUMNS} FROM sightings WHERE id = $1`, [key])
  return rows[0] ?? null
}

/**
 * Update the fields a caller actually sent, and leave the rest alone.
 *
 * A PATCH-style update: `update(3, { spookiness: 5 })` touches that one column.
 * Only the fields listed in `UPDATABLE_COLUMNS` are considered, so `id` and any
 * unknown key in the request body are quietly ignored.
 *
 * @param {number|string} id
 * @param {object} [changes] Any of `location`, `description`, `witness`,
 *   `spookiness`, `sightedAt`.
 * @returns {Promise<object|null>} The updated row, or `null` when no row has
 *   that id.
 */
export async function update(id, changes = {}) {
  const key = toId(id)
  if (key === null) return null

  const assignments = []
  const values = []

  for (const [field, column] of UPDATABLE_COLUMNS) {
    if (changes[field] === undefined) continue
    values.push(changes[field])
    // `column` is from the whitelist above; the value is always a placeholder.
    assignments.push(`${column} = $${values.length}`)
  }

  // Nothing worth writing - report the row as it stands instead of running an
  // `UPDATE` with an empty SET clause, which is not valid SQL.
  if (assignments.length === 0) return getById(key)

  values.push(key)
  const { rows } = await query(
    `UPDATE sightings
        SET ${assignments.join(', ')}
      WHERE id = $${values.length}
      RETURNING ${COLUMNS}`,
    values,
  )
  return rows[0] ?? null
}

/**
 * Delete one sighting.
 *
 * @param {number|string} id
 * @returns {Promise<boolean>} `true` when a row was deleted, `false` when there
 *   was nothing to delete.
 */
export async function remove(id) {
  const key = toId(id)
  if (key === null) return false

  const { rowCount } = await query('DELETE FROM sightings WHERE id = $1', [key])
  return rowCount > 0
}
