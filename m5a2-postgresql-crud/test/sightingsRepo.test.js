/**
 * The repository is exercised against `pg-mem`, an in-memory PostgreSQL that
 * speaks real SQL - so these are the same queries a server would run, with no
 * database to install.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest'
import { newDb } from 'pg-mem'

import { usePool } from '../db.js'
import { createSchema, create, getAll, getById, update, remove } from '../sightingsRepo.js'

// `noAstCoverageCheck` works around a pg-mem quirk: when `CREATE TABLE IF NOT
// EXISTS` short-circuits on the second run, pg-mem never reads the column
// constraints in the parsed statement and complains they were ignored. Real
// PostgreSQL is happy to run it twice. The constraints are still live here -
// the tests below prove it by checking that NOT NULL rejects a bad insert and
// that the DEFAULTs are applied.
const memoryDb = newDb({ noAstCoverageCheck: true })

/** A sighting with every field set, so tests can override just what they need. */
const aSighting = (overrides = {}) => ({
  location: 'SJH 7th floor',
  description: 'Footsteps in an empty corridor',
  witness: 'Jaycen',
  spookiness: 3,
  ...overrides,
})

/** The empty-but-created database, captured once and rewound before each test. */
let emptyDb

beforeAll(async () => {
  const { Pool } = memoryDb.adapters.createPg()
  usePool(new Pool())

  await createSchema()
  emptyDb = memoryDb.backup()
})

beforeEach(() => {
  // Rewind to the empty table so nothing leaks between tests.
  emptyDb.restore()
})

describe('createSchema', () => {
  it('creates a table that can be queried', async () => {
    expect(await getAll()).toEqual([])
  })

  it('is safe to run twice', async () => {
    await create(aSighting())
    await createSchema()
    expect(await getAll()).toHaveLength(1)
  })
})

describe('create', () => {
  it('stores the sighting and returns the saved row', async () => {
    const saved = await create(aSighting())

    expect(saved).toMatchObject({
      id: expect.any(Number),
      location: 'SJH 7th floor',
      description: 'Footsteps in an empty corridor',
      witness: 'Jaycen',
      spookiness: 3,
    })
    expect(saved.sighted_at).toBeInstanceOf(Date)
  })

  it('fills in defaults for the optional fields', async () => {
    const saved = await create({
      location: 'Library basement',
      description: 'A cold draft with no window open',
    })

    expect(saved.witness).toBeNull()
    expect(saved.spookiness).toBe(1)
    expect(saved.sighted_at).toBeInstanceOf(Date)
  })

  it('keeps the date it was given', async () => {
    const halloween = new Date('2026-10-31T21:00:00')

    const saved = await create(aSighting({ sightedAt: halloween }))

    expect(saved.sighted_at.getTime()).toBe(halloween.getTime())
  })

  it('gives each sighting its own id', async () => {
    const first = await create(aSighting())
    const second = await create(aSighting({ location: 'Gym' }))

    expect(second.id).not.toBe(first.id)
  })

  it('does not blow up on an empty request body', async () => {
    // `express.json()` hands over `{}` for an empty body, and `null` for a
    // literal `null` payload. Both belong to the database's NOT NULL rules,
    // not to a TypeError.
    await expect(create()).rejects.toThrow()
    await expect(create(null)).rejects.toThrow()
  })

  it('rejects a sighting with no location', async () => {
    await expect(create({ description: 'Something moved' })).rejects.toThrow()
  })
})

describe('getAll', () => {
  it('returns an empty array when there is nothing to report', async () => {
    expect(await getAll()).toEqual([])
  })

  it('returns every sighting, oldest first', async () => {
    await create(aSighting({ location: 'SJH 7th floor' }))
    await create(aSighting({ location: 'Chapel' }))
    await create(aSighting({ location: 'Parking lot' }))

    const all = await getAll()

    expect(all).toHaveLength(3)
    expect(all.map(row => row.location)).toEqual(['SJH 7th floor', 'Chapel', 'Parking lot'])
  })
})

describe('getById', () => {
  it('returns the matching sighting', async () => {
    const saved = await create(aSighting())

    expect(await getById(saved.id)).toMatchObject({ id: saved.id, location: 'SJH 7th floor' })
  })

  it('returns null when no sighting has that id', async () => {
    expect(await getById(9999)).toBeNull()
  })

  it('returns null when the id is not a number', async () => {
    expect(await getById('not-an-id')).toBeNull()
  })

  it('accepts an id that arrives as a string, the way a route param does', async () => {
    const saved = await create(aSighting())

    expect(await getById(String(saved.id))).toMatchObject({ id: saved.id })
  })
})

describe('update', () => {
  it('changes the given fields and returns the updated row', async () => {
    const saved = await create(aSighting())

    const updated = await update(saved.id, { location: 'Chapel', spookiness: 5 })

    expect(updated).toMatchObject({ id: saved.id, location: 'Chapel', spookiness: 5 })
  })

  it('leaves the fields that were not sent alone', async () => {
    const saved = await create(aSighting())

    const updated = await update(saved.id, { spookiness: 5 })

    expect(updated.location).toBe('SJH 7th floor')
    expect(updated.description).toBe('Footsteps in an empty corridor')
    expect(updated.witness).toBe('Jaycen')
  })

  it('persists the change', async () => {
    const saved = await create(aSighting())
    await update(saved.id, { location: 'Chapel' })

    expect(await getById(saved.id)).toMatchObject({ location: 'Chapel' })
  })

  it('maps sightedAt onto the sighted_at column', async () => {
    const saved = await create(aSighting())
    const halloween = new Date('2026-10-31T21:00:00')

    const updated = await update(saved.id, { sightedAt: halloween })

    expect(updated.sighted_at.getTime()).toBe(halloween.getTime())
  })

  it('returns null when no sighting has that id', async () => {
    expect(await update(9999, { location: 'Nowhere' })).toBeNull()
  })

  it('ignores fields that are not part of a sighting', async () => {
    const saved = await create(aSighting())

    const updated = await update(saved.id, { id: 999, nickname: 'Casper' })

    expect(updated).toMatchObject({ id: saved.id, location: 'SJH 7th floor' })
  })

  it('returns the unchanged row when there is nothing to update', async () => {
    const saved = await create(aSighting())

    expect(await update(saved.id, {})).toMatchObject({ id: saved.id, location: 'SJH 7th floor' })
    expect(await update(saved.id)).toMatchObject({ id: saved.id, location: 'SJH 7th floor' })
    expect(await update(saved.id, null)).toMatchObject({ id: saved.id, location: 'SJH 7th floor' })
  })
})

describe('remove', () => {
  it('deletes the sighting and reports true', async () => {
    const saved = await create(aSighting())

    expect(await remove(saved.id)).toBe(true)
    expect(await getById(saved.id)).toBeNull()
  })

  it('returns false when no sighting has that id', async () => {
    expect(await remove(9999)).toBe(false)
  })

  it('leaves the other sightings alone', async () => {
    const first = await create(aSighting({ location: 'SJH 7th floor' }))
    await create(aSighting({ location: 'Chapel' }))

    await remove(first.id)
    const all = await getAll()

    expect(all).toHaveLength(1)
    expect(all[0].location).toBe('Chapel')
  })
})

describe('parameterized queries', () => {
  const injection = "'); DROP TABLE sightings; --"

  it('stores a value containing SQL as plain text', async () => {
    const saved = await create(aSighting({ location: injection }))

    expect(saved.location).toBe(injection)
    expect(await getAll()).toHaveLength(1)
  })

  it('survives an injection attempt through update', async () => {
    const saved = await create(aSighting())

    const updated = await update(saved.id, { description: injection })

    expect(updated.description).toBe(injection)
    expect(await getAll()).toHaveLength(1)
  })

  it('survives an injection attempt through an id', async () => {
    await create(aSighting())

    expect(await getById('1 OR 1=1')).toBeNull()
    expect(await remove('1 OR 1=1')).toBe(false)
    expect(await getAll()).toHaveLength(1)
  })
})
