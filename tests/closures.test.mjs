import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {MIN_CLOSURE_PATH_POINTS, SEED_ID_PREFIX, validateDocument} from '../scripts/lib/rules.mjs'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')

/** Empty banners/sponsors and no `pois` section, so only the closure findings show up. */
function docWith(entries) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    closures: {entries},
  }
}

function closure(overrides = {}) {
  return {
    id: 'congress-ave-10th-to-7th',
    name: 'Street Closure',
    extent: 'Congress Ave from W 10th to E 7th',
    year: 2027,
    scopes: ['sxsw'],
    path: [
      [30.2701, -97.742],
      [30.2688, -97.7419],
      [30.267, -97.7418],
    ],
    windows: [
      {date: '2027-03-16', from: '06:00', to: '11:00'},
      {date: '2027-03-17', from: '06:00', to: '11:00'},
    ],
    updatedAt: '2027-03-12T09:41:00-05:00',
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
  const entry = closure()
  delete entry[field]
  return entry
}

// --- shape ----------------------------------------------------------------

test('a well-formed closure validates clean', () => {
  assert.deepEqual(errorsFor([closure()]), [])
})

test('the closures section is optional — a document without it is still valid', () => {
  const {errors} = validateDocument(
    {banners: {clubhouse: [], loggedOut: [], common: []}, sponsors: {masterSponsors: [], majorSponsors: []}},
    {assetsDir: FIXTURES},
  )
  assert.deepEqual(errors, [])
})

test('closures is an accepted top-level field', () => {
  assert.ok(!errorsFor([closure()]).some(e => e.includes('unknown top-level field')))
})

test('an unknown field on a closure is an error', () => {
  assert.ok(errorsFor([closure({geometry: {type: 'LineString'}})]).some(e => e.includes('unknown field "geometry"')))
})

test('an unknown key under closures is an error', () => {
  const doc = docWith([closure()])
  doc.closures.items = []
  const {errors} = validateDocument(doc, {assetsDir: FIXTURES})
  assert.ok(errors.some(e => e.includes('closures has unknown field "items"')))
})

test('a non-object entry is an error', () => {
  assert.ok(errorsFor(['congress-ave']).some(e => e.includes('must be an object')))
})

// --- required fields ------------------------------------------------------

test('a missing id is an error', () => {
  assert.ok(errorsFor([without('id')]).some(e => e.includes('id must be a non-empty string')))
})

test('a missing name is an error — the design draws a title line', () => {
  assert.ok(errorsFor([without('name')]).some(e => e.includes('name must be a non-empty string')))
})

test('a missing extent is an error — it names cross streets the path cannot carry', () => {
  const errors = errorsFor([without('extent')])
  assert.ok(errors.some(e => e.includes('extent must be a non-empty string')), errors.join('; '))
  assert.ok(errors.some(e => e.includes('cannot be derived from path')), errors.join('; '))
})

test('an empty extent string is an error, not just an absent one', () => {
  assert.ok(errorsFor([closure({extent: ''})]).some(e => e.includes('extent must be a non-empty string')))
})

test('a missing year is an error', () => {
  assert.ok(errorsFor([without('year')]).some(e => e.includes('year must be a whole festival year')))
})

test('a missing scopes is an error — scope is explicit per entry, never inferred', () => {
  assert.ok(errorsFor([without('scopes')]).some(e => e.includes('scopes must be a non-empty array')))
})

test('an empty scopes array is an error', () => {
  assert.ok(errorsFor([closure({scopes: []})]).some(e => e.includes('scopes must be a non-empty array')))
})

test('an unknown scope is an error', () => {
  assert.ok(errorsFor([closure({scopes: ['sxsw', 'film']})]).some(e => e.includes('scopes contains unknown value "film"')))
})

test('a closure shared by SXSW and EDU lists both scopes', () => {
  assert.deepEqual(errorsFor([closure({scopes: ['sxsw', 'edu']})]), [])
})

test('a missing path is an error', () => {
  assert.ok(errorsFor([without('path')]).some(e => e.includes('path must be an array')))
})

test('a missing windows is an error', () => {
  assert.ok(errorsFor([without('windows')]).some(e => e.includes('windows must be a non-empty array')))
})

test('a missing updatedAt is an error', () => {
  assert.ok(errorsFor([without('updatedAt')]).some(e => e.includes('updatedAt must be an ISO-8601 timestamp')))
})

test('every error names the offending entry by id', () => {
  const errors = errorsFor([closure({id: 'rainey-st-closure', extent: ''})])
  assert.ok(
    errors.every(e => e.includes('rainey-st-closure')),
    errors.join('; '),
  )
})

// --- path ------------------------------------------------------------------

test('a one-point path is an error — a closure is a line, not a pin', () => {
  const errors = errorsFor([closure({path: [[30.2701, -97.742]]})])
  assert.ok(errors.some(e => e.includes(`at least ${MIN_CLOSURE_PATH_POINTS}`)), errors.join('; '))
})

test('an empty path is an error', () => {
  assert.ok(errorsFor([closure({path: []})]).some(e => e.includes(`at least ${MIN_CLOSURE_PATH_POINTS}`)))
})

test('a two-point path is the accepted minimum', () => {
  assert.deepEqual(
    errorsFor([
      closure({
        path: [
          [30.2701, -97.742],
          [30.267, -97.7418],
        ],
      }),
    ]),
    [],
  )
})

test('a path point that is not a two-element pair is an error', () => {
  const errors = errorsFor([closure({path: [[30.2701, -97.742, 12], [30.267, -97.7418]]})])
  assert.ok(errors.some(e => e.includes('two-element [latitude, longitude] pair')), errors.join('; '))
})

test('a path point outside Austin is an error', () => {
  const errors = errorsFor([closure({path: [[30.2701, -97.742], [40.7128, -74.006]]})])
  assert.ok(errors.some(e => e.includes('outside the Austin bounds')), errors.join('; '))
})

test('a path point outside Austin is a hard error, not a warning', () => {
  const {errors, warnings} = validateDocument(docWith([closure({path: [[30.2701, -97.742], [40.7128, -74.006]]})]), {assetsDir: FIXTURES})
  assert.ok(errors.length > 0)
  assert.ok(!warnings.some(w => w.includes('Austin')))
})

test('a swapped latitude/longitude pair in a path is caught by name', () => {
  // GeoJSON order ([longitude, latitude]) is exactly the mistake this catches: a reader
  // who assumes the standard writes the pair the wrong way round and the data still looks
  // plausible. Every point goes through the same validateLatLon the POI rows use.
  const errors = errorsFor([closure({path: [[-97.742, 30.2701], [-97.7418, 30.267]]})])
  assert.ok(errors.some(e => e.includes('swapped')), errors.join('; '))
})

test('a path point names its own index, so a long path says which point is wrong', () => {
  const errors = errorsFor([closure({path: [[30.2701, -97.742], [30.2688, -97.7419], [40.7128, -74.006]]})])
  assert.ok(errors.some(e => e.includes('path[2]')), errors.join('; '))
})

// --- windows ---------------------------------------------------------------

test('an empty windows array is an error — a closure with no window is never active', () => {
  assert.ok(errorsFor([closure({windows: []})]).some(e => e.includes('windows must be a non-empty array')))
})

test('a single-day window list is valid', () => {
  assert.deepEqual(errorsFor([closure({windows: [{date: '2027-03-16', from: '06:00', to: '11:00'}]})]), [])
})

test('an unknown field on a window is an error', () => {
  const errors = errorsFor([closure({windows: [{date: '2027-03-16', from: '06:00', to: '11:00', day: 'Tue'}]})])
  assert.ok(errors.some(e => e.includes('unknown field "day"')), errors.join('; '))
})

test('a missing window field is an error', () => {
  assert.ok(errorsFor([closure({windows: [{from: '06:00', to: '11:00'}]})]).some(e => e.includes('date must be a real calendar date')))
  assert.ok(errorsFor([closure({windows: [{date: '2027-03-16', to: '11:00'}]})]).some(e => e.includes('from must be a local festival time')))
  assert.ok(errorsFor([closure({windows: [{date: '2027-03-16', from: '06:00'}]})]).some(e => e.includes('to must be a local festival time')))
})

test('an impossible window date is an error, even though Date.UTC would roll it forward', () => {
  // Date.UTC(2027, 1, 31) silently becomes March 3, so the date is checked by round-trip.
  const errors = errorsFor([closure({windows: [{date: '2027-02-31', from: '06:00', to: '11:00'}]})])
  assert.ok(errors.some(e => e.includes('date must be a real calendar date')), errors.join('; '))
})

test('February 29th in a non-leap year is an error', () => {
  const errors = errorsFor([closure({windows: [{date: '2027-02-29', from: '06:00', to: '11:00'}]})])
  assert.ok(errors.some(e => e.includes('date must be a real calendar date')), errors.join('; '))
})

test('a window date whose year disagrees with the closure year is an error', () => {
  const errors = errorsFor([closure({year: 2027, windows: [{date: '2026-03-16', from: '06:00', to: '11:00'}]})])
  assert.ok(errors.some(e => e.includes('falls in 2026 but the closure\'s year is 2027')), errors.join('; '))
})

test('a window written as an ISO timestamp instead of date + local time is an error', () => {
  const errors = errorsFor([closure({windows: [{date: '2027-03-16T06:00:00-05:00', from: '06:00', to: '11:00'}]})])
  assert.ok(errors.some(e => e.includes('date must be a real calendar date written YYYY-MM-DD')), errors.join('; '))
})

test('a window time carrying an offset is an error — the app reads HH:MM in festival time', () => {
  const errors = errorsFor([closure({windows: [{date: '2027-03-16', from: '06:00-05:00', to: '11:00'}]})])
  assert.ok(errors.some(e => e.includes('from must be a local festival time')), errors.join('; '))
})

test('an out-of-range window time is an error', () => {
  assert.ok(errorsFor([closure({windows: [{date: '2027-03-16', from: '24:00', to: '11:00'}]})]).some(e => e.includes('from must be')))
  assert.ok(errorsFor([closure({windows: [{date: '2027-03-16', from: '06:00', to: '11:60'}]})]).some(e => e.includes('to must be')))
})

test('a 12-hour time is an error — the clock is 24-hour', () => {
  assert.ok(errorsFor([closure({windows: [{date: '2027-03-16', from: '6:00 AM', to: '11:00'}]})]).some(e => e.includes('from must be')))
})

test('an overnight window (to <= from) is accepted — it crosses midnight and ends the next day', () => {
  // "Closed to vehicles nightly", 18:00 to 02:00, is the routine case, not an error.
  assert.deepEqual(errorsFor([closure({windows: [{date: '2027-03-17', from: '18:00', to: '02:00'}]})]), [])
})

test('a window where to equals from is accepted as a full 24 hours crossing midnight, not a zero-length error', () => {
  assert.deepEqual(errorsFor([closure({windows: [{date: '2027-03-17', from: '18:00', to: '18:00'}]})]), [])
})

test('the same date twice is allowed — a street can close twice in one day', () => {
  assert.deepEqual(
    errorsFor([
      closure({
        windows: [
          {date: '2027-03-16', from: '06:00', to: '11:00'},
          {date: '2027-03-16', from: '18:00', to: '23:00'},
        ],
      }),
    ]),
    [],
  )
})

test('a non-object window is an error', () => {
  assert.ok(errorsFor([closure({windows: ['2027-03-16 06:00-11:00']})]).some(e => e.includes('must be an object with date, from and to')))
})

// --- updatedAt -------------------------------------------------------------

test('an updatedAt with no offset is an error — a bare local time would read in the device time zone', () => {
  const errors = errorsFor([closure({updatedAt: '2027-03-12T09:41:00'})])
  assert.ok(errors.some(e => e.includes('explicit offset')), errors.join('; '))
})

test('a nonsense updatedAt is an error', () => {
  assert.ok(errorsFor([closure({updatedAt: 'Friday, March 12, 2027 9:41 AM'})]).some(e => e.includes('explicit offset')))
})

test('an updatedAt with an impossible calendar date is an error', () => {
  assert.ok(errorsFor([closure({updatedAt: '2027-02-31T09:41:00-05:00'})]).some(e => e.includes('real calendar date')))
})

test('a UTC updatedAt is accepted', () => {
  assert.deepEqual(errorsFor([closure({updatedAt: '2027-03-12T14:41:00Z'})]), [])
})

// --- ids, description, order -----------------------------------------------

test('a duplicate closure id is an error', () => {
  const errors = errorsFor([closure({id: 'congress-ave'}), closure({id: 'congress-ave'})])
  assert.ok(errors.some(e => e.includes('duplicate id "congress-ave" within closures.entries')), errors.join('; '))
})

test('a closure id shares the pattern the other sections use', () => {
  assert.ok(errorsFor([closure({id: 'Congress Ave'})]).some(e => e.includes('id must be a non-empty string')))
})

test('a closure id using the reserved sample- prefix is an error', () => {
  const errors = errorsFor([closure({id: `${SEED_ID_PREFIX}congress-ave`})])
  assert.ok(errors.some(e => e.includes('reserved') && e.includes(SEED_ID_PREFIX)), errors.join('; '))
})

test('description is optional and may be null or a string', () => {
  assert.deepEqual(errorsFor([closure({description: null})]), [])
  assert.deepEqual(errorsFor([closure({description: 'Detour via Lavaca'})]), [])
  assert.ok(errorsFor([closure({description: 42})]).some(e => e.includes('description must be null or a string')))
})

test('order defaults to 0 — an absent order is fine, a non-numeric one is not', () => {
  assert.deepEqual(errorsFor([without('order')]), [])
  assert.ok(errorsFor([closure({order: 'first'})]).some(e => e.includes('order must be a finite number')))
})

test('a closure from an older year warns that it will not render', () => {
  const {warnings} = validateDocument(
    docWith([closure({id: 'old', year: 2026, windows: [{date: '2026-03-16', from: '06:00', to: '11:00'}]}), closure({id: 'new'})]),
    {assetsDir: FIXTURES},
  )
  assert.ok(warnings.some(w => w.includes('older than 2027')), warnings.join('; '))
})

// --- multiple findings in one run -------------------------------------------

test('a closure with several problems reports all of them', () => {
  const errors = errorsFor([
    closure({
      id: 'Bad Id',
      extent: '',
      scopes: [],
      path: [[30.2701, -97.742]],
      windows: [{date: '2027-02-31', from: '6 AM', to: '11:00'}],
      updatedAt: 'whenever',
    }),
  ])
  assert.ok(errors.length >= 6, errors.join('; '))
})
