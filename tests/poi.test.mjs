import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {POI_CATEGORIES, SEED_ID_PREFIX, validateDocument} from '../scripts/lib/rules.mjs'

const TESTS_DIR = dirname(fileURLToPath(import.meta.url))
const FIXTURES = join(TESTS_DIR, 'fixtures')
const REPO_ROOT = join(TESTS_DIR, '..')

/** A document with empty banners/sponsors, so only the POI findings show up. */
function docWith(entries) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    pois: {entries},
  }
}

function poi(overrides = {}) {
  return {
    id: 'p1',
    name: 'First Aid Station',
    categories: ['first_aid'],
    year: 2027,
    scopes: ['sxsw'],
    latitude: 30.263,
    longitude: -97.7391,
    activeFrom: null,
    activeTo: null,
    iconUrl: null,
    description: null,
    order: 0,
    ...overrides,
  }
}

function errorsFor(entries) {
  return validateDocument(docWith(entries), {assetsDir: FIXTURES}).errors
}

function warningsFor(entries) {
  return validateDocument(docWith(entries), {assetsDir: FIXTURES}).warnings
}

test('a well-formed POI validates clean', () => {
  assert.deepEqual(errorsFor([poi()]), [])
})

test('the pois section is optional — a document without it is still valid', () => {
  const {errors} = validateDocument(
    {banners: {clubhouse: [], loggedOut: [], common: []}, sponsors: {masterSponsors: [], majorSponsors: []}},
    {assetsDir: FIXTURES},
  )
  assert.deepEqual(errors, [])
})

test('pois is an accepted top-level field', () => {
  assert.ok(!errorsFor([poi()]).some(e => e.includes('unknown top-level field')))
})

test('an unknown field on a POI is an error', () => {
  assert.ok(errorsFor([poi({type: 'Food Truck'})]).some(e => e.includes('unknown field "type"')))
})

test('geometry is no longer an accepted field — this contract is flat lat/long only', () => {
  const doc = docWith([poi()])
  doc.pois.entries[0].geometry = {type: 'Point', coordinates: [-97.7391, 30.263]}
  const {errors} = validateDocument(doc, {assetsDir: FIXTURES})
  assert.ok(errors.some(e => e.includes('unknown field "geometry"')))
})

test('an unknown key under pois is an error', () => {
  const doc = docWith([poi()])
  doc.pois.items = []
  const {errors} = validateDocument(doc, {assetsDir: FIXTURES})
  assert.ok(errors.some(e => e.includes('pois has unknown field "items"')))
})

// --- categories -----------------------------------------------------------

test('an unknown category key is an error, and the message lists the key space', () => {
  const errors = errorsFor([poi({categories: ['Food Truck']})])
  assert.ok(errors.some(e => e.includes('unknown key "Food Truck"')))
  assert.ok(errors.some(e => e.includes('first_aid')))
})

test('a display label instead of a machine key is rejected', () => {
  assert.ok(errorsFor([poi({categories: ['First Aid']})]).some(e => e.includes('unknown key')))
})

test('categories must not be empty', () => {
  assert.ok(errorsFor([poi({categories: []})]).some(e => e.includes('categories must be a non-empty array')))
})

test('a POI can carry more than one category', () => {
  assert.deepEqual(errorsFor([poi({categories: ['first_aid', 'ems']})]), [])
})

test('a repeated category is an error', () => {
  assert.ok(errorsFor([poi({categories: ['food', 'food']})]).some(e => e.includes('lists "food" twice')))
})

test('merch, activation and the shuttle keys are no longer accepted — chronos-content does not own that data', () => {
  for (const category of ['merch', 'activation', 'shuttle_stop', 'shuttle_route']) {
    const errors = errorsFor([poi({categories: [category]})])
    assert.ok(errors.some(e => e.includes('unknown key')), `${category} should be rejected: ${errors.join('; ')}`)
  }
})

test('every documented category key is accepted', () => {
  for (const category of POI_CATEGORIES) {
    const errors = errorsFor([poi({categories: [category]})])
    assert.deepEqual(errors, [], `category ${category} should validate: ${errors.join('; ')}`)
  }
})

// --- scopes ---------------------------------------------------------------

test('an unknown festival scope is an error', () => {
  assert.ok(errorsFor([poi({scopes: ['sxsw', 'film']})]).some(e => e.includes('scopes contains unknown value "film"')))
})

test('scopes must not be empty — scope is explicit per entry, never inferred', () => {
  assert.ok(errorsFor([poi({scopes: []})]).some(e => e.includes('scopes must be a non-empty array')))
})

test('a POI shared by SXSW and EDU lists both scopes', () => {
  assert.deepEqual(errorsFor([poi({scopes: ['sxsw', 'edu']})]), [])
})

// --- year -----------------------------------------------------------------

test('a missing or non-integer year is an error', () => {
  assert.ok(errorsFor([poi({year: '2027'})]).some(e => e.includes('year must be a whole festival year')))
  assert.ok(errorsFor([poi({year: 2027.5})]).some(e => e.includes('year must be a whole festival year')))
})

test('an entry from an older year warns that it will not render', () => {
  const warnings = warningsFor([poi({id: 'p1', year: 2026}), poi({id: 'p2', year: 2027})])
  assert.ok(warnings.some(w => w.includes('older than 2027')))
})

// --- latitude / longitude --------------------------------------------------

test('a missing latitude or longitude is an error', () => {
  assert.ok(errorsFor([poi({latitude: undefined})]).some(e => e.includes('latitude must be a finite number')))
  assert.ok(errorsFor([poi({longitude: undefined})]).some(e => e.includes('longitude must be a finite number')))
})

test('a non-numeric latitude or longitude is an error', () => {
  assert.ok(errorsFor([poi({latitude: '30.263'})]).some(e => e.includes('latitude must be a finite number')))
  assert.ok(errorsFor([poi({longitude: '-97.7391'})]).some(e => e.includes('longitude must be a finite number')))
})

test('a swapped latitude/longitude pair is caught by name', () => {
  // Austin's latitude (~30.26) reads as a plausible longitude and vice versa.
  const errors = errorsFor([poi({latitude: -97.7391, longitude: 30.263})])
  assert.ok(errors.some(e => e.includes('swapped')), errors.join('; '))
})

test('a latitude outside -90..90 is reported as a likely swap', () => {
  const errors = errorsFor([poi({latitude: -97.7391, longitude: 30.263})])
  assert.ok(errors.some(e => e.includes('outside -90..90')), errors.join('; '))
})

test('a coordinate outside Austin but with legal ranges is reported as out of bounds', () => {
  const errors = errorsFor([poi({latitude: 40.7128, longitude: -74.006})])
  assert.ok(errors.some(e => e.includes('outside the Austin bounds')), errors.join('; '))
})

test('a coordinate outside Austin is a hard error, not a warning', () => {
  const {errors, warnings} = validateDocument(docWith([poi({latitude: 40.7128, longitude: -74.006})]), {assetsDir: FIXTURES})
  assert.ok(errors.length > 0)
  assert.ok(!warnings.some(w => w.includes('Austin')))
})

// --- no geometry types any more --------------------------------------------

test('this contract is points only — there is no overlay-vs-icon distinction left to enforce', () => {
  // street_closure, like every other category, is a flat lat/long row now.
  assert.deepEqual(errorsFor([poi({categories: ['street_closure']})]), [])
})

// --- time windows ---------------------------------------------------------

test('no window at all is valid and means always on', () => {
  assert.deepEqual(errorsFor([poi({activeFrom: null, activeTo: null})]), [])
})

test('a well-formed window validates', () => {
  const errors = errorsFor([
    poi({
      categories: ['street_closure'],
      activeFrom: '2027-03-16T18:00:00-05:00',
      activeTo: '2027-03-17T02:00:00-05:00',
    }),
  ])
  assert.deepEqual(errors, [])
})

test('an end before a start is an error', () => {
  const errors = errorsFor([poi({activeFrom: '2027-03-17T02:00:00-05:00', activeTo: '2027-03-16T18:00:00-05:00'})])
  assert.ok(errors.some(e => e.includes('must be after activeFrom')), errors.join('; '))
})

test('an end equal to the start is an error — a zero-length window never shows', () => {
  const errors = errorsFor([poi({activeFrom: '2027-03-16T18:00:00-05:00', activeTo: '2027-03-16T18:00:00-05:00'})])
  assert.ok(errors.some(e => e.includes('must be after activeFrom')))
})

test('a timestamp with no offset is an error — a bare local time would read in the device time zone', () => {
  const errors = errorsFor([poi({activeFrom: '2027-03-16T18:00:00'})])
  assert.ok(errors.some(e => e.includes('explicit offset')), errors.join('; '))
})

test('a nonsense timestamp is an error', () => {
  assert.ok(errorsFor([poi({activeFrom: 'Friday night'})]).some(e => e.includes('explicit offset')))
})

test('an impossible calendar date is an error, even though Date.parse would normalize it', () => {
  // 2027 is not a leap year: Feb 29 does not exist and Date.parse silently rolls it to March 1.
  const errors = errorsFor([poi({activeFrom: '2027-02-29T18:00:00-05:00'})])
  assert.ok(errors.some(e => e.includes('real calendar date')), errors.join('; '))
})

test('February 31st is an error', () => {
  const errors = errorsFor([poi({activeFrom: '2027-02-31T18:00:00-05:00'})])
  assert.ok(errors.some(e => e.includes('real calendar date')), errors.join('; '))
})

test('a half-open window (one end only) is valid', () => {
  assert.deepEqual(errorsFor([poi({activeFrom: '2027-03-16T18:00:00-05:00'})]), [])
  assert.deepEqual(errorsFor([poi({activeTo: '2027-03-17T02:00:00-05:00'})]), [])
})

test('a window in the wrong festival year warns', () => {
  const warnings = warningsFor([poi({year: 2027, activeFrom: '2024-03-16T18:00:00-05:00'})])
  assert.ok(warnings.some(w => w.includes('falls in 2024 but year is 2027')), warnings.join('; '))
})

test('an adjacent-year window (entirely in the previous or next calendar year) still warns', () => {
  // A 2027 entry whose window sits entirely in March 2026 is never active during its
  // intended festival — this must not be excused as a UTC/offset edge case.
  const warningsPrev = warningsFor([
    poi({year: 2027, activeFrom: '2026-03-16T18:00:00-05:00', activeTo: '2026-03-17T02:00:00-05:00'}),
  ])
  assert.ok(warningsPrev.some(w => w.includes('falls in 2026 but year is 2027')), warningsPrev.join('; '))

  const warningsNext = warningsFor([
    poi({year: 2027, activeFrom: '2028-03-16T18:00:00-05:00', activeTo: '2028-03-17T02:00:00-05:00'}),
  ])
  assert.ok(warningsNext.some(w => w.includes('falls in 2028 but year is 2027')), warningsNext.join('; '))
})

test('a New Year window written in the entry\'s own year does not warn, even though UTC would shift its date', () => {
  // Comparing the literal written year (not a UTC-converted one) means no ±1 fudge is needed.
  const warnings = warningsFor([poi({year: 2026, activeFrom: '2026-12-31T20:00:00-05:00'})])
  assert.ok(!warnings.some(w => w.includes('falls in')), warnings.join('; '))
})

// --- ids, icons, order ----------------------------------------------------

test('a duplicate POI id is an error', () => {
  assert.ok(errorsFor([poi({id: 'p1'}), poi({id: 'p1'})]).some(e => e.includes('duplicate id "p1"')))
})

test('a POI id shares the pattern the other sections use', () => {
  assert.ok(errorsFor([poi({id: 'First Aid'})]).some(e => e.includes('id must be a non-empty string')))
})

test('an id using the reserved sample- prefix is an error — seed rows must never reach the published document', () => {
  const errors = errorsFor([poi({id: `${SEED_ID_PREFIX}first-aid`})])
  assert.ok(errors.some(e => e.includes('reserved') && e.includes(SEED_ID_PREFIX)), errors.join('; '))
})

test('an id that merely contains, but does not start with, "sample-" is fine', () => {
  assert.deepEqual(errorsFor([poi({id: 'first-aid-sample-site'})]), [])
})

test('an iconUrl can be an asset: reference', () => {
  assert.deepEqual(errorsFor([poi({iconUrl: 'asset:passes-2027.png'})]), [])
})

test('an iconUrl pointing at a missing asset is an error', () => {
  assert.ok(errorsFor([poi({iconUrl: 'asset:nope.png'})]).some(e => e.includes('does not exist')))
})

test('a non-https iconUrl is an error', () => {
  assert.ok(errorsFor([poi({iconUrl: 'http://example.com/icon.png'})]).some(e => e.includes('iconUrl')))
})

test('a non-numeric order is an error', () => {
  assert.ok(errorsFor([poi({order: 'first'})]).some(e => e.includes('order must be a finite number')))
})

// --- always-empty layers --------------------------------------------------

test('a category with no records for the current year warns (an always-empty layer)', () => {
  // poi() defaults to categories: ['first_aid'], so every other category is empty.
  const warnings = warningsFor([poi()])
  assert.ok(
    warnings.some(w => w.includes('always-empty layer') && w.includes('"food"') && w.includes('for 2027')),
    warnings.join('; '),
  )
  // "first_aid" has a row and must not appear among the empty categories listed.
  assert.ok(!warnings.some(w => w.includes('"first_aid"')), warnings.join('; '))
})

test('every category with no records is collapsed into a single warning, not one per category', () => {
  // With 13 categories, one warning per empty category would drown out everything
  // else in a wall of near-identical lines — this must stay one combined warning.
  const warnings = warningsFor([poi()])
  const alwaysEmptyWarnings = warnings.filter(w => w.includes('always-empty layer'))
  assert.equal(alwaysEmptyWarnings.length, 1, warnings.join('; '))
})

test('an explicitly empty pois.entries array warns about every category, not just the ones with no rows', () => {
  // Copilot finding: removing the last POI must not silently skip the always-empty check.
  const {warnings} = validateDocument(docWith([]), {assetsDir: FIXTURES})
  const alwaysEmptyWarnings = warnings.filter(w => w.includes('always-empty layer'))
  assert.equal(alwaysEmptyWarnings.length, 1, warnings.join('; '))
  for (const category of POI_CATEGORIES) {
    assert.ok(alwaysEmptyWarnings[0].includes(`"${category}"`), alwaysEmptyWarnings[0])
  }
})

test('an absent pois section (no section at all) does not warn — that is a document predating this contract', () => {
  const {warnings} = validateDocument(
    {banners: {clubhouse: [], loggedOut: [], common: []}, sponsors: {masterSponsors: [], majorSponsors: []}},
    {assetsDir: FIXTURES},
  )
  assert.ok(!warnings.some(w => w.includes('always-empty layer')))
})

test('a fixture covering every category has no always-empty-layer warning', () => {
  // This is the dedicated fixture for full coverage (Copilot finding: the live,
  // editable content.json must not be required to carry every category — an empty
  // category is the normal state before SXSW delivers the real spreadsheet).
  const content = JSON.parse(readFileSync(join(FIXTURES, 'poi-full-coverage.json'), 'utf8'))
  const {errors, warnings} = validateDocument(content, {assetsDir: FIXTURES})
  assert.deepEqual(errors, [])
  assert.ok(!warnings.some(w => w.includes('always-empty layer')), warnings.join('; '))
})

test('the committed content.json has no validation errors', () => {
  const content = JSON.parse(readFileSync(join(REPO_ROOT, 'content.json'), 'utf8'))
  const {errors} = validateDocument(content, {assetsDir: join(REPO_ROOT, 'images-staging')})
  assert.deepEqual(errors, [])
})

test('the committed content.json ships pois.entries empty, by design, not absent', () => {
  // publish.yml runs on every push to main, so merging this file publishes it to
  // gh-pages straight away. Placeholder rows at real Austin coordinates would read
  // as real first aid stations, EMS posts etc. on the map — a safety defect, not a
  // data-quality nit. The empty array (not an absent section) is what proves the
  // `pois` contract is wired through publish/validate correctly while carrying no
  // invented locations; example rows live only in tests/fixtures/.
  const content = JSON.parse(readFileSync(join(REPO_ROOT, 'content.json'), 'utf8'))
  assert.ok('pois' in content, 'pois must be present, not absent')
  assert.deepEqual(content.pois, {entries: []})
})

// --- multiple findings in one run ----------------------------------------

test('a POI with several problems reports all of them', () => {
  const errors = errorsFor([
    poi({
      id: 'Bad Id',
      categories: ['Food Truck'],
      scopes: [],
      latitude: -97.7391,
      longitude: 30.263,
      activeFrom: '2027-03-17T02:00:00-05:00',
      activeTo: '2027-03-16T18:00:00-05:00',
    }),
  ])
  assert.ok(errors.length >= 5, errors.join('; '))
})
