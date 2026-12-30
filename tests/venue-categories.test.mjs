// The `venueCategories` contract is invented: the venue record carries no type, category,
// kind, layer or tag field of any sort — checked against /api/mobile/docs/openapi.yaml, which
// answers 200 with the same 71 804 bytes on staging-schedule.sxsw.com and schedule.sxsw.com,
// and against the live feeds for 2026 and 2027 (see the section header in
// scripts/lib/rules.mjs). These tests are the only definition of the format.
//
// Three decisions are worth pinning, because each one is a judgement rather than a shape:
// the section is an **overlay** and may never carry a venue's identity; the enum is short
// because most of SCHED-4903's icon list is already sourced elsewhere; and `clubhouse` is a
// singleton rather than a layer.

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {
  EVENT_ID_PATTERN,
  MAX_CLUBHOUSE_VENUES_PER_SCOPE,
  POI_CATEGORIES,
  SEED_ID_PREFIX,
  VENUE_CATEGORIES,
  VENUE_CATEGORY_GROUPS,
  VENUE_IDENTITY_FIELDS,
  validateDocument,
} from '../scripts/lib/rules.mjs'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')

/** Empty banners/sponsors and no other section, so only the venue-category findings show up. */
function docWith(entries) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    venueCategories: {entries},
  }
}

function venueCategory(overrides = {}) {
  return {
    id: 'comedy-v0230',
    venueId: 'V0230',
    categories: ['comedy'],
    year: 2027,
    scopes: ['sxsw'],
    updatedAt: '2026-12-30T11:00:00-06:00',
    description: null,
    order: 0,
    ...overrides,
  }
}

function errorsFor(entries) {
  return validateDocument(docWith(entries), {assetsDir: FIXTURES}).errors
}

/** Drops a field entirely, which is what a hand-written entry missing it looks like. */
function without(field) {
  const entry = venueCategory()
  delete entry[field]
  return entry
}

// --- shape ----------------------------------------------------------------

test('a well-formed venue category validates clean', () => {
  assert.deepEqual(errorsFor([venueCategory()]), [])
})

test('the venueCategories section is optional — a document without it is still valid', () => {
  const {errors} = validateDocument(
    {banners: {clubhouse: [], loggedOut: [], common: []}, sponsors: {masterSponsors: [], majorSponsors: []}},
    {assetsDir: FIXTURES},
  )
  assert.deepEqual(errors, [])
})

test('venueCategories is an accepted top-level field', () => {
  assert.ok(!errorsFor([venueCategory()]).some(e => e.includes('unknown top-level field')))
})

test('an empty venueCategories section is valid', () => {
  assert.deepEqual(validateDocument(docWith([]), {assetsDir: FIXTURES}).errors, [])
})

test('an unknown key under venueCategories is an error', () => {
  const doc = docWith([venueCategory()])
  doc.venueCategories.items = []
  assert.ok(validateDocument(doc, {assetsDir: FIXTURES}).errors.some(e => e.includes('venueCategories has unknown field "items"')))
})

test('a non-object entry is an error', () => {
  assert.ok(errorsFor(['V0230']).some(e => e.includes('must be an object')))
})

test('an unknown field on an entry is an error', () => {
  assert.ok(errorsFor([venueCategory({icon: 'house'})]).some(e => e.includes('unknown field "icon"')))
})

// --- the overlay constraint: identity belongs to the venues feed --------------

test('an entry carrying the venue name is an error, named as shadowing the feed', () => {
  const errors = errorsFor([venueCategory({name: 'Swan Dive'})])
  assert.ok(
    errors.some(e => e.includes('must not carry "name"') && e.includes('the venues feed owns')),
    errors.join('; '),
  )
})

test('an entry carrying coordinates or an address is an error', () => {
  for (const field of ['latitude', 'longitude', 'lat_lon', 'address', 'location']) {
    const errors = errorsFor([venueCategory({[field]: 1})])
    assert.ok(errors.some(e => e.includes(`must not carry "${field}"`)), `${field}: ${errors.join('; ')}`)
  }
})

test('every shadowed field is refused by name rather than as a generic typo', () => {
  // The obvious way to write this entry wrongly is to paste a venue record into it, so each of
  // the feed's own fields gets an error that says why it does not belong rather than "unknown
  // field", which reads like a misspelling.
  for (const field of VENUE_IDENTITY_FIELDS) {
    const errors = errorsFor([venueCategory({[field]: 'x'})])
    assert.ok(errors.some(e => e.includes(`must not carry "${field}"`)), `${field}: ${errors.join('; ')}`)
    assert.ok(!errors.some(e => e.includes(`unknown field "${field}"`)), `${field} fell through to the generic error`)
  }
})

test('a shadowed field is reported once, not twice', () => {
  const errors = errorsFor([venueCategory({name: 'Swan Dive'})])
  assert.equal(errors.filter(e => e.includes('"name"')).length, 1, errors.join('; '))
})

// --- venueId: the feed's id, not one authored here ----------------------------

test('a mixed-case Chronos venue id is accepted — real ids look like V0230', () => {
  // The lowercase-only ID_PATTERN every authored id in this repo uses would reject all of them,
  // which is why venueId reuses the same foreign-key pattern a link's eventId does.
  assert.deepEqual(errorsFor([venueCategory({venueId: 'V0230'})]), [])
  assert.deepEqual(errorsFor([venueCategory({id: 'comedy-v2024', venueId: 'V2024'})]), [])
})

test('venueId reuses the event-id pattern rather than a second one of its own', () => {
  assert.ok(EVENT_ID_PATTERN.test('V0230'))
  assert.ok(!EVENT_ID_PATTERN.test('V0230?utm=1'))
})

test('a venue id with a space or a slash is an error', () => {
  assert.ok(errorsFor([venueCategory({venueId: 'V 0230'})]).some(e => e.includes('venueId must be')))
  assert.ok(errorsFor([venueCategory({venueId: 'venues/V0230'})]).some(e => e.includes('venueId must be')))
})

test('an empty or missing venueId is an error', () => {
  assert.ok(errorsFor([venueCategory({venueId: ''})]).some(e => e.includes('venueId must be')))
  assert.ok(errorsFor([without('venueId')]).some(e => e.includes('venueId must be')))
})

// --- the enum ------------------------------------------------------------------

test('each known category is accepted', () => {
  for (const category of VENUE_CATEGORIES) {
    assert.deepEqual(errorsFor([venueCategory({categories: [category]})]), [], category)
  }
})

test('the enum is only the layers nothing else can tell the app about', () => {
  // Food, registration, street closures and shuttles are already contracts in this repo; the
  // three track colours are the events feed's top_filter; podcast and exhibition venues are its
  // format/event_type. Adding any of them back would be two sources for one pin — see the
  // section header in rules.mjs and the README table for the icon-by-icon reasoning.
  assert.deepEqual(VENUE_CATEGORIES, ['merch', 'comedy', 'activation', 'house', 'clubhouse'])
})

test('no venue category duplicates a POI category key', () => {
  const overlap = VENUE_CATEGORIES.filter(category => POI_CATEGORIES.includes(category))
  assert.deepEqual(overlap, [], `these keys exist in both enums: ${overlap.join(', ')}`)
})

test('the categories already sourced elsewhere are refused', () => {
  for (const category of ['food', 'registration', 'street_closure', 'shuttle_stop', 'innovation', 'film_tv', 'music', 'podcast', 'exhibition', 'venue']) {
    const errors = errorsFor([venueCategory({categories: [category]})])
    assert.ok(errors.some(e => e.includes('categories contains unknown key')), `${category} was accepted`)
  }
})

test('an unknown category is an error and lists the accepted keys', () => {
  const errors = errorsFor([venueCategory({categories: ['pop_up']})])
  assert.ok(errors.some(e => e.includes('categories contains unknown key') && e.includes('merch')), errors.join('; '))
})

test('a category is a machine key, not a label — "Comedy" is an error', () => {
  assert.ok(errorsFor([venueCategory({categories: ['Comedy']})]).some(e => e.includes('categories contains unknown key')))
})

test('an empty or missing categories array is an error', () => {
  assert.ok(errorsFor([venueCategory({categories: []})]).some(e => e.includes('categories must be a non-empty array')))
  assert.ok(errorsFor([without('categories')]).some(e => e.includes('categories must be a non-empty array')))
})

test('a venue may carry several categories, but not the same one twice', () => {
  assert.deepEqual(errorsFor([venueCategory({categories: ['activation', 'house']})]), [])
  assert.ok(errorsFor([venueCategory({categories: ['activation', 'activation']})]).some(e => e.includes('lists "activation" twice')))
})

test('every category key belongs to exactly one display group', () => {
  // The groups are display only, exactly as POI_CATEGORY_GROUPS is. A key in no group is a layer
  // with no toggle; a key in two is a toggle that fights itself.
  const grouped = Object.values(VENUE_CATEGORY_GROUPS).flat()
  assert.deepEqual([...grouped].sort(), [...VENUE_CATEGORIES].sort())
  assert.equal(new Set(grouped).size, grouped.length, 'a key appears in two groups')
})

test('activations and houses share one group — SCHED-4903 draws them as one icon', () => {
  assert.deepEqual(VENUE_CATEGORY_GROUPS.activations, ['activation', 'house'])
})

// --- clubhouse is a specific venue, not a layer ---------------------------------

test('one venue may be the clubhouse', () => {
  assert.deepEqual(errorsFor([venueCategory({id: 'clubhouse-v0301', venueId: 'V0301', categories: ['clubhouse']})]), [])
  assert.equal(MAX_CLUBHOUSE_VENUES_PER_SCOPE, 1)
})

test('a second clubhouse venue in the same festival and year is an error', () => {
  const errors = errorsFor([
    venueCategory({id: 'clubhouse-v0301', venueId: 'V0301', categories: ['clubhouse']}),
    venueCategory({id: 'clubhouse-v0304', venueId: 'V0304', categories: ['clubhouse'], order: 1}),
  ])
  assert.ok(
    errors.some(e => e.includes('a second venue claims "clubhouse"') && e.includes('V0301')),
    errors.join('; '),
  )
})

test('SXSW and EDU may each have their own clubhouse', () => {
  assert.deepEqual(
    errorsFor([
      venueCategory({id: 'clubhouse-sxsw', venueId: 'V0301', categories: ['clubhouse'], scopes: ['sxsw']}),
      venueCategory({id: 'clubhouse-edu', venueId: 'V0304', categories: ['clubhouse'], scopes: ['edu'], order: 1}),
    ]),
    [],
  )
})

test('a clubhouse in a different year is the annual reset, not a duplicate', () => {
  const errors = errorsFor([
    venueCategory({id: 'clubhouse-2026', venueId: 'V0301', categories: ['clubhouse'], year: 2026}),
    venueCategory({id: 'clubhouse-2027', venueId: 'V0301', categories: ['clubhouse'], order: 1}),
  ])
  assert.ok(!errors.some(e => e.includes('a second venue claims')), errors.join('; '))
})

// --- one entry per venue per year ------------------------------------------------

test('the same venue twice in one year is an error — list the categories in one entry', () => {
  const errors = errorsFor([
    venueCategory({id: 'comedy-v0230'}),
    venueCategory({id: 'activation-v0230', categories: ['activation'], order: 1}),
  ])
  assert.ok(
    errors.some(e => e.includes('already has a 2027 entry') && e.includes('V0230')),
    errors.join('; '),
  )
})

test('the same venue in two different years is fine — layers reset annually', () => {
  const errors = errorsFor([venueCategory({id: 'comedy-2026', year: 2026}), venueCategory({id: 'comedy-2027', order: 1})])
  assert.ok(!errors.some(e => e.includes('already has a')), errors.join('; '))
})

// --- ids, scopes, year, updatedAt, order --------------------------------------

test('a missing required field is an error', () => {
  for (const [field, expected] of [
    ['id', 'id must be a non-empty string'],
    ['venueId', 'venueId must be a non-empty Chronos venue id'],
    ['categories', 'categories must be a non-empty array'],
    ['year', 'year must be a whole festival year'],
    ['scopes', 'scopes must be a non-empty array'],
    ['updatedAt', 'updatedAt must be an ISO-8601 timestamp'],
  ]) {
    const errors = errorsFor([without(field)])
    assert.ok(errors.some(e => e.includes(expected)), `${field}: ${errors.join('; ')}`)
  }
})

test('a duplicate entry id is an error', () => {
  const errors = errorsFor([venueCategory(), venueCategory({venueId: 'V0304'})])
  assert.ok(errors.some(e => e.includes('duplicate id "comedy-v0230" within venueCategories.entries')), errors.join('; '))
})

test('an entry id uses the lowercase pattern the other sections use', () => {
  assert.ok(errorsFor([venueCategory({id: 'Comedy V0230'})]).some(e => e.includes('id must be a non-empty string')))
})

test('an entry id using the reserved sample- prefix is an error', () => {
  const errors = errorsFor([venueCategory({id: `${SEED_ID_PREFIX}comedy`})])
  assert.ok(errors.some(e => e.includes('reserved') && e.includes(SEED_ID_PREFIX)), errors.join('; '))
})

test('an unknown scope is an error, and a venue shared by both festivals lists both', () => {
  assert.ok(errorsFor([venueCategory({scopes: ['sxsw', 'film']})]).some(e => e.includes('scopes contains unknown value "film"')))
  assert.deepEqual(errorsFor([venueCategory({scopes: ['sxsw', 'edu']})]), [])
})

test('description must be null or a string', () => {
  assert.deepEqual(errorsFor([venueCategory({description: 'Invented: a merch store.'})]), [])
  assert.deepEqual(errorsFor([without('description')]), [])
  assert.ok(errorsFor([venueCategory({description: 7})]).some(e => e.includes('description must be null or a string')))
})

test('an updatedAt with no offset is an error', () => {
  assert.ok(errorsFor([venueCategory({updatedAt: '2026-12-30T11:00:00'})]).some(e => e.includes('explicit offset')))
})

test('order defaults to 0 — an absent order is fine, a non-numeric one is not', () => {
  assert.deepEqual(errorsFor([without('order')]), [])
  assert.ok(errorsFor([venueCategory({order: 'first'})]).some(e => e.includes('order must be a finite number')))
})

test('an entry from an older year warns that it will not render', () => {
  const {warnings} = validateDocument(
    docWith([venueCategory({id: 'old', year: 2026}), venueCategory({id: 'new', venueId: 'V0304', order: 1})]),
    {assetsDir: FIXTURES},
  )
  assert.ok(warnings.some(w => w.includes('older than 2027')), warnings.join('; '))
})

// --- the always-empty-layer warning ---------------------------------------------

test('a category with no entries warns once, listing every empty key', () => {
  const {warnings} = validateDocument(docWith([venueCategory()]), {assetsDir: FIXTURES})
  const empty = warnings.filter(w => w.includes('always-empty layer') && w.includes('venueCategories'))
  assert.equal(empty.length, 1, warnings.join('; '))
  assert.ok(empty[0].includes('"merch"') && !empty[0].includes('"comedy"'), empty[0])
})

test('every category covered means no always-empty warning', () => {
  const entries = VENUE_CATEGORIES.map((category, index) =>
    venueCategory({id: `${category}-v${index}`, venueId: `V000${index}`, categories: [category], order: index}),
  )
  const {warnings} = validateDocument(docWith(entries), {assetsDir: FIXTURES})
  assert.ok(!warnings.some(w => w.includes('always-empty layer') && w.includes('venueCategories')), warnings.join('; '))
})

// --- what the validator deliberately cannot do -------------------------------------

test('a venue id naming no real venue still validates — this document has no venue list', () => {
  // Stated as a test so nobody adds a lookup that cannot exist: there is no venues feed in this
  // repo, so "does V9999 exist?" is a question only the app can answer, and it answers it by
  // dropping the entry.
  assert.deepEqual(errorsFor([venueCategory({id: 'comedy-v9999', venueId: 'V9999'})]), [])
})

// --- multiple findings in one run ---------------------------------------------------

test('an entry with several problems reports all of them', () => {
  const errors = errorsFor([
    venueCategory({id: 'Bad Id', venueId: 'V 0230', categories: ['pop_up'], name: 'Swan Dive', updatedAt: 'whenever'}),
  ])
  assert.ok(errors.length >= 5, errors.join('; '))
})
