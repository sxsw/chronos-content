import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {POI_CATEGORIES, validateDocument} from '../scripts/lib/rules.mjs'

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
    geometry: {type: 'Point', coordinates: [-97.7391, 30.263]},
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

test('a well-formed point POI validates clean', () => {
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

test('every documented category key is accepted', () => {
  for (const category of POI_CATEGORIES) {
    const geometry =
      category === 'street_closure'
        ? {
            type: 'Polygon',
            coordinates: [
              [
                [-97.741, 30.265],
                [-97.738, 30.265],
                [-97.738, 30.266],
                [-97.741, 30.265],
              ],
            ],
          }
        : category === 'shuttle_route'
          ? {type: 'LineString', coordinates: [[-97.7389, 30.2648], [-97.745, 30.263]]}
          : {type: 'Point', coordinates: [-97.7391, 30.263]}
    const errors = errorsFor([poi({categories: [category], geometry})])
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

// --- geometry -------------------------------------------------------------

test('a missing geometry is an error', () => {
  assert.ok(errorsFor([poi({geometry: undefined})]).some(e => e.includes('geometry must be an object')))
})

test('an unknown geometry type is an error', () => {
  assert.ok(
    errorsFor([poi({geometry: {type: 'MultiPoint', coordinates: []}})]).some(e => e.includes('geometry.type must be one of')),
  )
})

test('a coordinate pair that is not two numbers is an error', () => {
  assert.ok(errorsFor([poi({geometry: {type: 'Point', coordinates: [-97.7391]}})]).some(e => e.includes('must be a [longitude, latitude] pair')))
  assert.ok(errorsFor([poi({geometry: {type: 'Point', coordinates: ['-97.7391', '30.263']}})]).some(e => e.includes('pair of two finite numbers')))
})

test('a swapped latitude/longitude pair is caught by name', () => {
  // Austin written in spreadsheet order: [lat, lon] instead of GeoJSON's [lon, lat].
  const errors = errorsFor([poi({geometry: {type: 'Point', coordinates: [30.263, -97.7391]}})])
  assert.ok(errors.some(e => e.includes('the wrong way round')), errors.join('; '))
})

test('a coordinate outside Austin but with a legal latitude is reported as out of bounds', () => {
  const errors = errorsFor([poi({geometry: {type: 'Point', coordinates: [-74.006, 40.7128]}})])
  assert.ok(errors.some(e => e.includes('outside the Austin bounds')), errors.join('; '))
})

test('a LineString needs at least two positions', () => {
  const errors = errorsFor([poi({categories: ['shuttle_route'], geometry: {type: 'LineString', coordinates: [[-97.7389, 30.2648]]}})])
  assert.ok(errors.some(e => e.includes('at least 2 positions')))
})

test('a Polygon ring must be closed', () => {
  const errors = errorsFor([
    poi({
      categories: ['street_closure'],
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-97.741, 30.265],
            [-97.738, 30.265],
            [-97.738, 30.266],
            [-97.7415, 30.2655],
          ],
        ],
      },
    }),
  ])
  assert.ok(errors.some(e => e.includes('is not closed')), errors.join('; '))
})

test('a Polygon ring needs at least four positions', () => {
  const errors = errorsFor([
    poi({
      categories: ['street_closure'],
      geometry: {type: 'Polygon', coordinates: [[[-97.741, 30.265], [-97.738, 30.265], [-97.741, 30.265]]]},
    }),
  ])
  assert.ok(errors.some(e => e.includes('closed ring of at least 4 positions')))
})

// --- overlay vs icon ------------------------------------------------------

test('an overlay category with a Point geometry is an error', () => {
  const errors = errorsFor([poi({categories: ['street_closure']})])
  assert.ok(errors.some(e => e.includes('is an overlay layer and needs a LineString or Polygon')), errors.join('; '))
})

test('a shuttle route with a Point geometry is an error, a shuttle stop with one is fine', () => {
  assert.ok(errorsFor([poi({categories: ['shuttle_route']})]).some(e => e.includes('overlay layer')))
  assert.deepEqual(errorsFor([poi({categories: ['shuttle_stop']})]), [])
})

test('an icon category with a Polygon geometry is an error', () => {
  const errors = errorsFor([
    poi({
      categories: ['food'],
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-97.741, 30.265],
            [-97.738, 30.265],
            [-97.738, 30.266],
            [-97.741, 30.265],
          ],
        ],
      },
    }),
  ])
  assert.ok(errors.some(e => e.includes('draws an icon and needs a Point geometry')), errors.join('; '))
})

test('mixing an overlay and an icon category cannot validate, whichever geometry is used', () => {
  assert.ok(errorsFor([poi({categories: ['food', 'street_closure']})]).length > 0)
})

// --- time windows ---------------------------------------------------------

test('no window at all is valid and means always on', () => {
  assert.deepEqual(errorsFor([poi({activeFrom: null, activeTo: null})]), [])
})

test('a well-formed window validates', () => {
  const errors = errorsFor([
    poi({
      categories: ['street_closure'],
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-97.741, 30.265],
            [-97.738, 30.265],
            [-97.738, 30.266],
            [-97.741, 30.265],
          ],
        ],
      },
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

test('a half-open window (one end only) is valid', () => {
  assert.deepEqual(errorsFor([poi({activeFrom: '2027-03-16T18:00:00-05:00'})]), [])
  assert.deepEqual(errorsFor([poi({activeTo: '2027-03-17T02:00:00-05:00'})]), [])
})

test('a window in the wrong festival year warns', () => {
  const warnings = warningsFor([poi({year: 2027, activeFrom: '2024-03-16T18:00:00-05:00'})])
  assert.ok(warnings.some(w => w.includes('falls in 2024 but year is 2027')), warnings.join('; '))
})

// --- ids, icons, order ----------------------------------------------------

test('a duplicate POI id is an error', () => {
  assert.ok(errorsFor([poi({id: 'p1'}), poi({id: 'p1'})]).some(e => e.includes('duplicate id "p1"')))
})

test('a POI id shares the pattern the other sections use', () => {
  assert.ok(errorsFor([poi({id: 'First Aid'})]).some(e => e.includes('id must be a non-empty string')))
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

test('an iconUrl on an overlay-only entry warns that it is ignored', () => {
  const warnings = warningsFor([
    poi({
      categories: ['shuttle_route'],
      geometry: {type: 'LineString', coordinates: [[-97.7389, 30.2648], [-97.745, 30.263]]},
      iconUrl: 'asset:passes-2027.png',
    }),
  ])
  assert.ok(warnings.some(w => w.includes('overlays draw no glyph')), warnings.join('; '))
})

test('a non-numeric order is an error', () => {
  assert.ok(errorsFor([poi({order: 'first'})]).some(e => e.includes('order must be a finite number')))
})

// --- always-empty layers --------------------------------------------------

test('a category with no records for the current year warns (an always-empty layer)', () => {
  const warnings = warningsFor([poi()])
  assert.ok(warnings.some(w => w.includes('category "food" has no entries for 2027')), warnings.join('; '))
})

test('the committed content.json seeds every category — no always-empty layer', () => {
  const content = JSON.parse(readFileSync(join(REPO_ROOT, 'content.json'), 'utf8'))
  const {errors, warnings} = validateDocument(content, {assetsDir: join(REPO_ROOT, 'images-staging')})
  assert.deepEqual(errors, [])
  assert.ok(!warnings.some(w => w.includes('always-empty layer')), warnings.join('; '))
})

// --- multiple findings in one run ----------------------------------------

test('a POI with several problems reports all of them', () => {
  const errors = errorsFor([
    poi({
      id: 'Bad Id',
      categories: ['Food Truck'],
      scopes: [],
      geometry: {type: 'Point', coordinates: [30.263, -97.7391]},
      activeFrom: '2027-03-17T02:00:00-05:00',
      activeTo: '2027-03-16T18:00:00-05:00',
    }),
  ])
  assert.ok(errors.length >= 5, errors.join('; '))
})
