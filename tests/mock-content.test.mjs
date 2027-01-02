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
import {LINK_KINDS, MOCK_ID_PREFIX, POI_CATEGORIES, SEED_ID_PREFIX, VENUE_CATEGORIES, validateDocument} from '../scripts/lib/rules.mjs'
import {DOCUMENTS, runAll} from '../scripts/validate.mjs'

const TESTS_DIR = dirname(fileURLToPath(import.meta.url))
const FIXTURES = join(TESTS_DIR, 'fixtures')
const REPO_ROOT = join(TESTS_DIR, '..')
const IMAGES = join(REPO_ROOT, 'images-staging')

function loadContent(name) {
  return JSON.parse(readFileSync(join(REPO_ROOT, name), 'utf8'))
}

/** Every row the `mock-` prefix rule covers: banners and sponsors are deliberately exempt. */
function mockRows(content) {
  return [
    ...content.pois.entries,
    ...content.closures.entries,
    ...content.shuttles.routes,
    ...content.shuttles.stops,
    ...content.links.entries,
    ...content.venueCategories.entries,
    ...content.eduEventTimes.entries,
    ...content.eventDetailOverlays.entries,
  ]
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

function route(overrides = {}) {
  return {
    id: 'downtown-loop',
    name: 'Downtown Loop',
    year: 2027,
    scopes: ['sxsw'],
    path: [
      [30.2636, -97.7391],
      [30.2588, -97.7375],
    ],
    stopIds: ['convention-center', 'rainey-street'],
    updatedAt: '2027-03-12T09:41:00-05:00',
    order: 0,
    ...overrides,
  }
}

function stop(overrides = {}) {
  return {
    id: 'convention-center',
    name: 'Convention Center',
    year: 2027,
    scopes: ['sxsw'],
    latitude: 30.2636,
    longitude: -97.7391,
    routeIds: ['downtown-loop'],
    updatedAt: '2027-03-12T09:41:00-05:00',
    order: 0,
    ...overrides,
  }
}

function eventLink(overrides = {}) {
  return {
    id: 'goodreads-ms65367',
    eventId: 'MS65367',
    kind: 'goodreads',
    label: 'View on Goodreads',
    url: 'https://www.goodreads.com/book/show/0000000-a-title',
    year: 2027,
    scopes: ['sxsw'],
    updatedAt: '2027-03-12T09:41:00-05:00',
    order: 0,
    ...overrides,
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

function eduTime(overrides = {}) {
  return {
    id: 'edu-times-pp1163735',
    eventId: 'PP1163735',
    window: {date: '2027-03-13', from: '09:30', to: '10:30'},
    year: 2027,
    scopes: ['edu'],
    updatedAt: '2026-12-30T11:00:00-06:00',
    order: 0,
    ...overrides,
  }
}

function eventDetailOverlay(overrides = {}) {
  return {
    id: 'detail-overlay-ms65367',
    eventId: 'MS65367',
    tags: ['MOCK · Podcast'],
    relatedEventIds: ['MS65368'],
    year: 2027,
    scopes: ['sxsw'],
    updatedAt: '2027-01-02T13:45:00-03:00',
    order: 0,
    ...overrides,
  }
}

function docWith({
  pois = [],
  closures = [],
  shuttles,
  links = [],
  venueCategories = [],
  eduEventTimes = [],
  eventDetailOverlays = [],
  banners,
  sponsors,
} = {}) {
  return {
    banners: banners ?? {clubhouse: [], loggedOut: [], common: []},
    sponsors: sponsors ?? {masterSponsors: [], majorSponsors: []},
    pois: {entries: pois},
    closures: {entries: closures},
    shuttles: shuttles ?? {routes: [], stops: []},
    links: {entries: links},
    venueCategories: {entries: venueCategories},
    eduEventTimes: {entries: eduEventTimes},
    eventDetailOverlays: {entries: eventDetailOverlays},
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

test('a mock- shuttle or link id is an error in content.json', () => {
  for (const doc of [
    docWith({shuttles: {routes: [route({id: `${MOCK_ID_PREFIX}loop`, stopIds: [`${MOCK_ID_PREFIX}stop-a`, `${MOCK_ID_PREFIX}stop-b`]})], stops: [
      stop({id: `${MOCK_ID_PREFIX}stop-a`, routeIds: [`${MOCK_ID_PREFIX}loop`]}),
      stop({id: `${MOCK_ID_PREFIX}stop-b`, routeIds: [`${MOCK_ID_PREFIX}loop`], order: 1}),
    ]}}),
    docWith({links: [eventLink({id: `${MOCK_ID_PREFIX}goodreads`})]}),
  ]) {
    const errors = errorsFor(doc, false)
    assert.ok(
      errors.some(e => e.includes(MOCK_ID_PREFIX) && e.includes('content.mock.json only')),
      errors.join('; '),
    )
  }
})

test('a mock- venue-category id is an error in content.json', () => {
  const errors = errorsFor(docWith({venueCategories: [venueCategory({id: `${MOCK_ID_PREFIX}comedy`})]}), false)
  assert.ok(
    errors.some(e => e.includes(MOCK_ID_PREFIX) && e.includes('content.mock.json only')),
    errors.join('; '),
  )
})

test('a venue-category id without the mock- prefix is an error in content.mock.json', () => {
  const errors = errorsFor(docWith({venueCategories: [venueCategory()]}), true)
  assert.ok(errors.some(e => e.includes(`must start with "${MOCK_ID_PREFIX}"`)), errors.join('; '))
})

test('an EDU session time is refused in content.json whatever its prefix, and required to carry mock- in the other', () => {
  // The one asymmetry: the prefix fence is not enough for this section, because the fence only
  // refuses a mock-looking id and dates drive the whole Schedule screen. content.json may not
  // carry a row at all.
  for (const id of [`${MOCK_ID_PREFIX}edu-times`, 'edu-times-pp1163735']) {
    const errors = errorsFor(docWith({eduEventTimes: [eduTime({id})]}), false)
    assert.ok(errors.some(e => e.includes('may carry rows in content.mock.json only')), `${id}: ${errors.join('; ')}`)
  }
  assert.ok(
    errorsFor(docWith({eduEventTimes: [eduTime({id: 'edu-times-pp1163735'})]}), true).some(e =>
      e.includes(`must start with "${MOCK_ID_PREFIX}"`),
    ),
  )
  assert.deepEqual(errorsFor(docWith({eduEventTimes: [eduTime({id: `${MOCK_ID_PREFIX}edu-times`})]}), true), [])
})

test('a Details overlay is refused in content.json whatever its prefix, and required to carry mock- in the other', () => {
  for (const id of [`${MOCK_ID_PREFIX}detail-overlay`, 'detail-overlay-ms65367']) {
    const errors = errorsFor(docWith({eventDetailOverlays: [eventDetailOverlay({id})]}), false)
    assert.ok(errors.some(e => e.includes('may carry rows in content.mock.json only')), `${id}: ${errors.join('; ')}`)
  }
  assert.ok(
    errorsFor(docWith({eventDetailOverlays: [eventDetailOverlay({id: 'detail-overlay-ms65367'})]}), true).some(e =>
      e.includes(`must start with "${MOCK_ID_PREFIX}"`),
    ),
  )
  assert.deepEqual(errorsFor(docWith({eventDetailOverlays: [eventDetailOverlay({id: `${MOCK_ID_PREFIX}detail-overlay`})]}), true), [])
})

test('a shuttle or link id without the mock- prefix is an error in content.mock.json', () => {
  for (const doc of [
    docWith({shuttles: {routes: [route()], stops: [stop(), stop({id: 'rainey-street', order: 1})]}}),
    docWith({links: [eventLink()]}),
  ]) {
    const errors = errorsFor(doc, true)
    assert.ok(
      errors.some(e => e.includes(`must start with "${MOCK_ID_PREFIX}"`)),
      errors.join('; '),
    )
  }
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

test('the committed content.json declares every map, link and overlay section, empty', () => {
  // The declaration is for the *reader of the draft*: it says the section exists and is
  // validated here, while carrying no invented data. It is not a claim about the published
  // document — publish normalises an absent section to an empty one, so these declarations
  // publish nothing at all (see publish.test.mjs, "adding an empty section ... publishes
  // nothing"), which is why the live content.json still has only banners and sponsors.
  const content = loadContent('content.json')
  assert.deepEqual(content.pois, {entries: []})
  assert.deepEqual(content.closures, {entries: []})
  assert.deepEqual(content.shuttles, {routes: [], stops: []})
  assert.deepEqual(content.links, {entries: []})
  assert.deepEqual(content.venueCategories, {entries: []})
  assert.deepEqual(content.eduEventTimes, {entries: []})
  assert.deepEqual(content.eventDetailOverlays, {entries: []})
})

test('the committed content.json carries no POI, closure, shuttle, link, venue-category, EDU-time or Details-overlay rows at all', () => {
  const content = loadContent('content.json')
  assert.deepEqual(content.pois.entries, [])
  assert.deepEqual(content.closures.entries, [])
  assert.deepEqual(content.shuttles.routes, [])
  assert.deepEqual(content.shuttles.stops, [])
  assert.deepEqual(content.links.entries, [])
  assert.deepEqual(content.venueCategories.entries, [])
  assert.deepEqual(content.eduEventTimes.entries, [])
  assert.deepEqual(content.eventDetailOverlays.entries, [])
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

test('every invented id in content.mock.json carries the mock- prefix', () => {
  const content = loadContent('content.mock.json')
  for (const entry of mockRows(content)) {
    assert.ok(entry.id.startsWith(MOCK_ID_PREFIX), `${entry.id} is missing the ${MOCK_ID_PREFIX} prefix`)
  }
})

test('content.mock.json covers every link kind — the tripwire for a new kind nobody mocked', () => {
  // Same reasoning as the POI category tripwire: a kind the app can render but nobody can QA
  // is a discovery on a device rather than a failing build.
  const covered = new Set(loadContent('content.mock.json').links.entries.map(entry => entry.kind))
  const missing = LINK_KINDS.filter(kind => !covered.has(kind))
  assert.deepEqual(missing, [], `content.mock.json has no link entry of kind: ${missing.join(', ')}`)
})

test('content.mock.json covers every venue category — the tripwire for a new category nobody mocked', () => {
  // Same reasoning as the POI category and link kind tripwires.
  const covered = new Set(loadContent('content.mock.json').venueCategories.entries.flatMap(entry => entry.categories))
  const missing = VENUE_CATEGORIES.filter(category => !covered.has(category))
  assert.deepEqual(missing, [], `content.mock.json has no venue entry for: ${missing.join(', ')}`)
})

test('content.mock.json has no always-empty venue layer warning', () => {
  const {warnings} = validateDocument(loadContent('content.mock.json'), {assetsDir: IMAGES, mock: true})
  assert.ok(!warnings.some(w => w.includes('venueCategories') && w.includes('always-empty layer')), warnings.join('; '))
})

test('every mock venue category points at a real staging venue id and shadows none of its identity', () => {
  // QA's pins have to land on real venues, so the ids are the staging feed's own (V0230, V0301,
  // V0304, V1472, V2043 — 50 venues, 8 of them roots). And the whole point of the section is that
  // it overlays those venues rather than describing them, so not one entry may carry a name, a
  // coordinate or an address.
  const entries = loadContent('content.mock.json').venueCategories.entries
  assert.ok(entries.length >= 5, `expected at least one entry per category, found ${entries.length}`)
  for (const entry of entries) {
    assert.match(entry.venueId, /^V\d{4}$/, `${entry.id} does not name a Chronos venue id`)
    for (const field of ['name', 'latitude', 'longitude', 'address', 'location']) {
      assert.ok(!(field in entry), `${entry.id} carries ${field}, which the venues feed owns`)
    }
  }
  assert.ok(entries.some(e => e.categories.length > 1), 'expected a venue carrying two categories')
  assert.ok(entries.some(e => e.scopes.length === 2), 'expected a venue shared by both festivals')
  assert.equal(entries.filter(e => e.categories.includes('clubhouse')).length, 1, 'the Clubhouse is one venue, not a layer')
})

test('content.mock.json spreads EDU session times across the EDU festival days', () => {
  // SXSW EDU 2027 runs March 13-16. Day tabs cannot be verified against a single day, which is
  // all EDU's own /api/web/statuses offers, so the mock spreads sessions over the four days —
  // with one day carrying several and one carrying exactly one, because a tab with one session
  // and a tab with many are different renders.
  const entries = loadContent('content.mock.json').eduEventTimes.entries
  assert.ok(entries.length >= 4, `expected at least one session per EDU day, found ${entries.length}`)

  const byDay = new Map()
  for (const entry of entries) {
    assert.match(entry.eventId, /^(OE|PP)\d+$/, `${entry.id} does not name a real EDU event id`)
    assert.deepEqual(entry.scopes, ['edu'], `${entry.id} is not edu-scoped`)
    byDay.set(entry.window.date, (byDay.get(entry.window.date) ?? 0) + 1)
  }
  assert.deepEqual([...byDay.keys()].sort(), ['2027-03-13', '2027-03-14', '2027-03-15', '2027-03-16'])
  assert.ok([...byDay.values()].some(count => count > 2), 'expected one day with several sessions')
  assert.ok([...byDay.values()].some(count => count === 1), 'expected one day with exactly one session')
  assert.ok(
    entries.some(e => e.window.to === undefined),
    'expected a session exercising the absence of a published end time',
  )
  for (const entry of entries) {
    assert.ok(!('name' in entry), `${entry.id} carries a name, which the events feed owns`)
  }
})

test('content.mock.json overlays Details tags and related events onto real 2027 ids, with MOCK · tags', () => {
  // SXSW 2027 serves no tags and no related events; EDU 2027 serves tags and no related events.
  // 2026 shares no event ids with 2027, and the web API matches the mobile gap, so these rows
  // are the last step of the data cascade. EDU overlays carry related ids only — inventing tags
  // there would hide the live ones.
  const entries = loadContent('content.mock.json').eventDetailOverlays.entries
  const sxsw = entries.filter(e => e.scopes.includes('sxsw'))
  const edu = entries.filter(e => e.scopes.includes('edu'))
  assert.ok(sxsw.length >= 2, `expected SXSW overlays, found ${sxsw.length}`)
  assert.ok(edu.length >= 2, `expected EDU overlays, found ${edu.length}`)
  for (const entry of sxsw) {
    assert.match(entry.eventId, /^MS\d+$/, `${entry.id} does not name a real SXSW event id`)
    assert.ok(entry.tags.length > 0, `${entry.id} has no mocked tags`)
    assert.ok(entry.relatedEventIds.length > 0, `${entry.id} has no related events`)
    for (const tag of entry.tags) {
      assert.ok(tag.startsWith('MOCK · '), `${entry.id} tag "${tag}" is missing the MOCK · prefix`)
    }
  }
  for (const entry of edu) {
    assert.match(entry.eventId, /^(OE|PP)\d+$/, `${entry.id} does not name a real EDU event id`)
    assert.deepEqual(entry.tags, [], `${entry.id} invents tags EDU already serves`)
    assert.ok(entry.relatedEventIds.length > 0, `${entry.id} has no related events`)
  }
  for (const entry of entries) {
    assert.ok(!('name' in entry), `${entry.id} carries a name, which the events feed owns`)
    assert.ok(!entry.relatedEventIds.includes(entry.eventId), `${entry.id} lists itself as related`)
  }
})

test('content.mock.json raises the preview-mode warning on every run', () => {
  const {warnings} = validateDocument(loadContent('content.mock.json'), {assetsDir: IMAGES, mock: true})
  assert.ok(warnings.some(w => w.includes('preview-mode testing aid')), warnings.join('; '))
  assert.ok(warnings.some(w => w.includes('invented Details overlay')), warnings.join('; '))
})

test("content.mock.json's shuttle cross-references resolve in both directions", () => {
  // The validator already enforces this; asserting it on the committed file is what makes a
  // hand-edit to one list and not the other a failing test rather than a silent asymmetry.
  const {routes, stops} = loadContent('content.mock.json').shuttles
  const stopIds = new Set(stops.map(s => s.id))
  const routeIds = new Set(routes.map(r => r.id))
  for (const route of routes) {
    for (const stopId of route.stopIds) {
      assert.ok(stopIds.has(stopId), `${route.id} names stop ${stopId}, which does not exist`)
      assert.ok(stops.find(s => s.id === stopId).routeIds.includes(route.id), `${stopId} does not name ${route.id} back`)
    }
  }
  for (const stop of stops) {
    for (const routeId of stop.routeIds) {
      assert.ok(routeIds.has(routeId), `${stop.id} names route ${routeId}, which does not exist`)
    }
  }
})

test('content.mock.json exercises the shuttle and link cases the app has to handle', () => {
  const content = loadContent('content.mock.json')
  const {routes, stops} = content.shuttles
  assert.ok(routes.length >= 2, 'expected at least two routes')
  assert.ok(routes.some(r => typeof r.color === 'string'), 'expected a route with a colour')
  assert.ok(routes.some(r => r.color === undefined && r.windows === undefined), 'expected a route exercising the absence of both optionals')
  assert.ok(
    routes.some(r => Array.isArray(r.windows) && r.windows.some(w => w.to <= w.from)),
    'expected a route with an overnight service window',
  )
  assert.ok(stops.some(s => s.routeIds.length > 1), 'expected a stop served by more than one route')

  const links = content.links.entries
  assert.ok(links.some(l => l.scopes.length === 2), 'expected a link scoped to both festivals')
  const sponsorEvents = links.filter(l => l.kind === 'sponsor').map(l => l.eventId)
  assert.ok(new Set(sponsorEvents).size < sponsorEvents.length, 'expected one event carrying two sponsor buttons')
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
  for (const entry of mockRows(content)) {
    assert.equal(entry.year, 2027, `${entry.id} is not a 2027 entry`)
  }
})
