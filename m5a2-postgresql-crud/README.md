# Module 5 - Activity 2 - PostgreSQL CRUD

The data-access layer for **HAUnted Sightings**: all five CRUD operations
against PostgreSQL, plus the schema they run on. No HTTP anywhere - in the
capstone (m5a3) the Express routes sit directly on top of these functions.

## Layout

| File | What it is |
| --- | --- |
| [`sightingsRepo.js`](sightingsRepo.js) | The graded work: `createSchema`, `create`, `getAll`, `getById`, `update`, `remove`. |
| [`db.js`](db.js) | The one place that knows how to reach PostgreSQL. |
| [`student.json`](student.json) | Student details - identical across every activity repo. |
| [`test/`](test/) | The vitest suite, run against an in-memory Postgres. |

## The contract

Each function runs one focused, parameterized query and returns a plain value -
a row, an array, `null`, or a boolean. Nothing here knows what an HTTP status
code is.

| Function | Returns | On a missing id |
| --- | --- | --- |
| `createSchema()` | - (creates the table if it isn't there) | - |
| `create(sighting)` | the stored row, including its new `id` | - |
| `getAll()` | every row, oldest first (`[]` when empty) | - |
| `getById(id)` | the row | `null` |
| `update(id, changes)` | the updated row | `null` |
| `remove(id)` | `true` when a row was deleted | `false` |

`update` is a partial update: it writes only the fields you actually pass and
leaves the rest alone, so `update(3, { spookiness: 5 })` touches one column.

### The table

```sql
CREATE TABLE IF NOT EXISTS sightings (
  id          SERIAL PRIMARY KEY,
  location    TEXT      NOT NULL,
  description TEXT      NOT NULL,
  witness     TEXT,                      -- null when the witness is anonymous
  spookiness  INTEGER   NOT NULL DEFAULT 1,
  sighted_at  TIMESTAMP NOT NULL DEFAULT now()
);
```

The column is `sighted_at`, but callers pass `sightedAt` - the repository maps
the JavaScript name onto the SQL one so the rest of the app can stay camelCase.

## Every query is parameterized

Values from a caller **never** get concatenated into SQL. They travel as
`$1, $2, ...` with a values array, so PostgreSQL parses the statement before it
sees the data and a quote or a `--` inside a value stays plain text:

```js
// This is the only way a value enters a query in this project.
await query('SELECT ... FROM sightings WHERE id = $1', [id])
```

`update` is the one place that has to assemble part of a statement at runtime,
because a partial update needs a different `SET` clause each call. Only the
*column names* are built up, and only ever from a hard-coded whitelist
(`UPDATABLE_COLUMNS`) - an unknown key in a request body is ignored, and the
values still go in as placeholders. The suite proves it: `'); DROP TABLE
sightings; --` is stored as text, and the table is still standing afterwards.

## Running the tests

```bash
npm install
npm test          # npm run test:watch to re-run on save
```

The suite runs against [`pg-mem`](https://github.com/oguimbal/pg-mem), an
in-memory PostgreSQL, so there is no database to install. `db.js` exposes
`usePool()` for exactly that: the tests inject the in-memory pool and the
repository code runs unchanged.

## Pointing it at a real database

`db.js` reads `DATABASE_URL`, falling back to the standard `PGHOST` / `PGPORT` /
`PGUSER` / `PGPASSWORD` / `PGDATABASE` variables. Credentials live in the
environment - never in the source, and never in `student.json`.

```bash
DATABASE_URL=postgres://user:password@localhost:5432/haunted node -e "
  import('./sightingsRepo.js').then(async repo => {
    await repo.createSchema()
    console.log(await repo.create({ location: 'SJH 7th floor', description: 'Footsteps' }))
    console.log(await repo.getAll())
  })
"
```

Set `PGSSLMODE=require` for hosted Postgres (Neon, Supabase, Render).

This exact code was checked against a real PostgreSQL 16 server as well as
against `pg-mem`, so the SQL is real Postgres - not just something the in-memory
engine happens to accept.

---

## A note on where this lives

This directory is a complete, self-contained copy of the activity, kept here
rather than at the repository root so it does not collide with the Python
project around it. To submit it, create your repo from the course template
(`HAU-6APSI` org, private, named `m5a2-<classcode>-yourname`) and copy the
contents of this directory into its root - the file names and layout already
match what the activity asks for.

Two things come from the course template and are deliberately not reproduced
here: `RUBRIC.md` (the instructor's grading breakdown) and the `.devcontainer/`
Codespaces setup. Keep the template's copies of those.
