// The two-file split is the one thing standing between invented map data and a
// production map: the `qa` and `production` GitHub environments in chronos-mobile both
// point `EXPO_PUBLIC_CONTENT_URL` at the same gh-pages `content.json`, and publish.yml
// runs on every push to main. These tests are the fence — the id-prefix rules in both
// directions, and the tripwire that content.mock.json itself stays valid and complete.

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {MOCK_ID_PREFIX, POI_CATEGORIES, SEED_ID_PREFIX, validateDocument} from '../scripts/lib/rules.mjs'
import {DOCUMENTS, runAll} from '../scripts/validate.mjs'

const TESTS_DIR = dirname(fileURLToPath(import.meta.url))
const FIXTURES = join(TESTS_DIR, 'fixtures')
const REPO_ROOT = join(TESTS_DIR, '..')
const IMAGES = join(REPO_ROOT, 'images-staging')

function loadContent(name) {
  return JSON.parse(readFileSync(join(REPO_ROOT, name), 'utf8'))
}

function poi(overrides = {}) {
  return {
    id: 'first-aid-acc-main',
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

function closure(overrides = {}) {
  return {
    id: 'congress-ave-10th-to-7th',
    name: 'Street Closure',
    extent: 'Congress Ave from W 10th to E 7th',
    year: 2027,
    scopes: ['sxsw'],
    path: [
      [30.2701, -97.742],
      [30.267, -97.7418],
    ],
    windows: [{date: '2027-03-16', from: '06:00', to: '11:00'}],
    updatedAt: '2027-03-12T09:41:00-05:00',
    description: null,
    order: 0,
    ...overrides,
  }
}

function docWith({pois = [], closures = [], banners, sponsors} = {}) {
  return {
    banners: banners ?? {clubhouse: [], loggedOut: [], common: []},
    sponsors: sponsors ?? {masterSponsors: [], majorSponsors: []},
    pois: {entries: pois},
    closures: {entries: closures},
  }
}

/** `mock: false` is content.json's rule set; `mock: true` is content.mock.json's. */
function errorsFor(doc, mock) {
  return validateDocument(doc, {assetsDir: FIXTURES, mock}).errors
}

// --- mock- : required in content.mock.json, refused in content.json ---------

test('a mock- POI id is an error in content.json', () => {
  const errors = errorsFor(docWith({pois: [poi({id: `${MOCK_ID_PREFIX}first-aid`})]}), false)
  assert.ok(
    errors.some(e => e.includes(MOCK_ID_PREFIX) && e.includes('content.mock.json only')),
    errors.join('; '),
  )
})

test('a mock- closure id is an error in content.json', () => {
  const errors = errorsFor(docWith({closures: [closure({id: `${MOCK_ID_PREFIX}congress-ave`})]}), false)
  assert.ok(
    errors.some(e => e.includes(MOCK_ID_PREFIX) && e.includes('content.mock.json only')),
    errors.join('; '),
  )
})

test('a POI id without the mock- prefix is an error in content.mock.json', () => {
  const errors = errorsFor(docWith({pois: [poi({id: 'first-aid-acc-main'})]}), true)
  assert.ok(
    errors.some(e => e.includes(`must start with "${MOCK_ID_PREFIX}"`)),
    errors.join('; '),
  )
})

test('a closure id without the mock- prefix is an error in content.mock.json', () => {
  const errors = errorsFor(docWith({closures: [closure({id: 'congress-ave-10th-to-7th'})]}), true)
  assert.ok(
    errors.some(e => e.includes(`must start with "${MOCK_ID_PREFIX}"`)),
    errors.join('; '),
  )
})

test('a mock- POI and closure id is accepted in content.mock.json', () => {
  const doc = docWith({
    pois: [poi({id: `${MOCK_ID_PREFIX}first-aid`})],
    closures: [closure({id: `${MOCK_ID_PREFIX}congress-ave`})],
  })
  assert.deepEqual(errorsFor(doc, true), [])
})

test('a non-mock POI and closure id is accepted in content.json', () => {
  assert.deepEqual(errorsFor(docWith({pois: [poi()], closures: [closure()]}), false), [])
})

test('an id that merely contains, but does not start with, "mock-" is still refused in content.mock.json', () => {
  const errors = errorsFor(docWith({pois: [poi({id: 'first-aid-mock-site'})]}), true)
  assert.ok(errors.some(e => e.includes(`must start with "${MOCK_ID_PREFIX}"`)), errors.join('; '))
})

test('an id that merely contains, but does not start with, "mock-" is fine in content.json', () => {
  assert.deepEqual(errorsFor(docWith({pois: [poi({id: 'first-aid-mock-site'})]}), false), [])
})

test('content.json is the default — omitting the mock flag refuses mock- ids', () => {
  // A caller that forgets the flag must get the *safe* rule set, not the permissive one.
  const {errors} = validateDocument(docWith({pois: [poi({id: `${MOCK_ID_PREFIX}first-aid`})]}), {assetsDir: FIXTURES})
  assert.ok(errors.some(e => e.includes('content.mock.json only')), errors.join('; '))
})

test('banners and sponsors are exempt from the mock- rule — content.mock.json copies the real ones verbatim', () => {
  const doc = docWith({
    banners: {clubhouse: [], loggedOut: [], common: [{id: 'one', title: 'T', description: 'd', backgroundColor: '#111', imageUrl: null, ctaUrl: 'https://schedule.sxsw.com/', order: 0}]},
    sponsors: {masterSponsors: [], majorSponsors: [{id: 'major-1', name: 'Major One', logoUrl: null, linkUrl: 'https://example.com', order: 0}]},
  })
  assert.ok(!errorsFor(doc, true).some(e => e.includes(MOCK_ID_PREFIX)), errorsFor(doc, true).join('; '))
})

// --- sample- : refused in both ---------------------------------------------

test('a sample- POI id is an error in content.json', () => {
  const errors = errorsFor(docWith({pois: [poi({id: `${SEED_ID_PREFIX}first-aid`})]}), false)
  assert.ok(errors.some(e => e.includes('reserved') && e.includes(SEED_ID_PREFIX)), errors.join('; '))
})

test('a sample- POI id is an error in content.mock.json too', () => {
  const errors = errorsFor(docWith({pois: [poi({id: `${SEED_ID_PREFIX}first-aid`})]}), true)
  assert.ok(errors.some(e => e.includes('reserved') && e.includes(SEED_ID_PREFIX)), errors.join('; '))
})

test('a sample- closure id is an error in content.json', () => {
  const errors = errorsFor(docWith({closures: [closure({id: `${SEED_ID_PREFIX}congress-ave`})]}), false)
  assert.ok(errors.some(e => e.includes('reserved') && e.includes(SEED_ID_PREFIX)), errors.join('; '))
})

test('a sample- closure id is an error in content.mock.json too', () => {
  const errors = errorsFor(docWith({closures: [closure({id: `${SEED_ID_PREFIX}congress-ave`})]}), true)
  assert.ok(errors.some(e => e.includes('reserved') && e.includes(SEED_ID_PREFIX)), errors.join('; '))
})

// --- content.json carries no mock data -------------------------------------

test('the committed content.json validates clean under content.json rules', () => {
  const {errors} = validateDocument(loadContent('content.json'), {assetsDir: IMAGES, mock: false})
  assert.deepEqual(errors, [])
})

test('the committed content.json ships closures.entries empty, by design, not absent', () => {
  // Introduced exactly as `pois` was: present and empty, which proves the contract is
  // wired through validate/publish while carrying no invented geometry.
  const content = loadContent('content.json')
  assert.ok('closures' in content, 'closures must be present, not absent')
  assert.deepEqual(content.closures, {entries: []})
})

test('the committed content.json carries no POI or closure entries at all', () => {
  const content = loadContent('content.json')
  assert.deepEqual(content.pois.entries, [])
  assert.deepEqual(content.closures.entries, [])
})

// --- content.mock.json is valid and complete --------------------------------

test('the committed content.mock.json validates clean under content.mock.json rules', () => {
  const {errors} = validateDocument(loadContent('content.mock.json'), {assetsDir: IMAGES, mock: true})
  assert.deepEqual(errors, [])
})

test('content.mock.json covers every POI category — the tripwire for a new category nobody mocked', () => {
  // Adding a key to POI_CATEGORIES without a mock row leaves a layer the app can draw
  // but nobody can QA. This test is what makes that a failing build rather than a
  // discovery on a device.
  const covered = new Set(loadContent('content.mock.json').pois.entries.flatMap(entry => entry.categories))
  const missing = POI_CATEGORIES.filter(category => !covered.has(category))
  assert.deepEqual(missing, [], `content.mock.json has no entry for: ${missing.join(', ')}`)
})

test('content.mock.json has no always-empty-layer warning', () => {
  const {warnings} = validateDocument(loadContent('content.mock.json'), {assetsDir: IMAGES, mock: true})
  assert.ok(!warnings.some(w => w.includes('always-empty layer')), warnings.join('; '))
})

test('every POI and closure id in content.mock.json carries the mock- prefix', () => {
  const content = loadContent('content.mock.json')
  for (const entry of [...content.pois.entries, ...content.closures.entries]) {
    assert.ok(entry.id.startsWith(MOCK_ID_PREFIX), `${entry.id} is missing the ${MOCK_ID_PREFIX} prefix`)
  }
})

test('content.mock.json would be rejected outright if it were published as content.json', () => {
  // The fence, stated as a test: the mock document cannot pass the production rule set.
  const {errors} = validateDocument(loadContent('content.mock.json'), {assetsDir: IMAGES, mock: false})
  assert.ok(errors.length > 0)
  assert.ok(
    errors.every(e => e.includes('content.mock.json only')),
    errors.join('; '),
  )
})

test('content.mock.json exercises the cases the app has to handle', () => {
  const content = loadContent('content.mock.json')
  const pois = content.pois.entries
  assert.ok(pois.length >= 13, `expected at least one POI per category, found ${pois.length}`)
  assert.ok(pois.some(p => p.categories.length > 1), 'expected a multi-category POI')
  assert.ok(
    pois.some(p => p.scopes.length === 2 && p.scopes.includes('sxsw') && p.scopes.includes('edu')),
    'expected a POI scoped to both festivals',
  )
  assert.ok(pois.some(p => p.activeFrom !== null || p.activeTo !== null), 'expected a POI with a time window')

  const closures = content.closures.entries
  assert.equal(closures.length, 3)
  assert.ok(closures.every(c => c.path.length > 2), 'every closure path should bend, not run straight between two endpoints')
  assert.ok(closures.some(c => c.windows.length > 1), 'expected a closure with a multi-day window list')
  assert.ok(closures.some(c => c.windows.some(w => w.to <= w.from)), 'expected a closure with an overnight window')
})

// --- the validator run covers both files -----------------------------------

test('validate.mjs validates both documents, each with its own rule set', () => {
  assert.deepEqual(
    DOCUMENTS.map(d => [d.name, d.mock]),
    [
      ['content.json', false],
      ['content.mock.json', true],
    ],
  )
})

test('a validation run reports findings per file, named, and both files pass', () => {
  const results = runAll()
  assert.deepEqual(
    results.map(r => r.name),
    ['content.json', 'content.mock.json'],
  )
  for (const result of results) {
    assert.deepEqual(result.errors, [], `${result.name}: ${result.errors.join('; ')}`)
  }
})

test('every entry in content.mock.json is for the 2027 festival', () => {
  const content = loadContent('content.mock.json')
  for (const entry of [...content.pois.entries, ...content.closures.entries]) {
    assert.equal(entry.year, 2027, `${entry.id} is not a 2027 entry`)
  }
})
