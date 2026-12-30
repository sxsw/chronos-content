// The `shuttles` contract is invented: every shuttle endpoint on every API answers 404
// (see the section header in scripts/lib/rules.mjs), so there is no live shape to conform
// to and these tests are the only definition of what the format accepts. They also pin the
// two decisions a reader is most likely to get wrong — the coordinate order, which is the
// closures format verbatim and deliberately not GeoJSON, and the two-way referential
// integrity between routes and stops.

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {MIN_CLOSURE_PATH_POINTS, MIN_ROUTE_STOPS, MIN_STOP_ROUTES, SEED_ID_PREFIX, validateDocument} from '../scripts/lib/rules.mjs'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')

/** Empty banners/sponsors and no other section, so only the shuttle findings show up. */
function docWith({routes = [], stops = []} = {}) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    shuttles: {routes, stops},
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
      [30.2615, -97.7384],
      [30.2588, -97.7375],
    ],
    stopIds: ['convention-center', 'rainey-street'],
    color: '#2E9E5B',
    windows: [{date: '2027-03-16', from: '07:00', to: '23:00'}],
    updatedAt: '2027-03-12T09:41:00-05:00',
    description: null,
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
    description: null,
    order: 0,
    ...overrides,
  }
}

/** The smallest document that satisfies the cross-references in both directions. */
function consistent({routeOverrides = {}, stopOverrides = {}} = {}) {
  return docWith({
    routes: [route(routeOverrides)],
    stops: [stop(stopOverrides), stop({id: 'rainey-street', name: 'Rainey Street', latitude: 30.2588, longitude: -97.7375, order: 1})],
  })
}

function errorsFor(doc) {
  return validateDocument(doc, {assetsDir: FIXTURES}).errors
}

/** Drops a field entirely, which is what a hand-written entry missing it looks like. */
function withoutField(builder, field) {
  const entry = builder()
  delete entry[field]
  return entry
}

// --- shape ----------------------------------------------------------------

test('a well-formed shuttles section validates clean', () => {
  assert.deepEqual(errorsFor(consistent()), [])
})

test('the shuttles section is optional — a document without it is still valid', () => {
  const {errors} = validateDocument(
    {banners: {clubhouse: [], loggedOut: [], common: []}, sponsors: {masterSponsors: [], majorSponsors: []}},
    {assetsDir: FIXTURES},
  )
  assert.deepEqual(errors, [])
})

test('shuttles is an accepted top-level field', () => {
  assert.ok(!errorsFor(consistent()).some(e => e.includes('unknown top-level field')))
})

test('an empty shuttles section is valid and says nothing', () => {
  const {errors, warnings} = validateDocument(docWith(), {assetsDir: FIXTURES})
  assert.deepEqual(errors, [])
  assert.ok(!warnings.some(w => w.includes('shuttle')), warnings.join('; '))
})

test('shuttles needs both lists — a routes-only section is an error', () => {
  const doc = docWith()
  delete doc.shuttles.stops
  assert.ok(errorsFor(doc).some(e => e.includes('shuttles.stops must be an array')))
})

test('an unknown key under shuttles is an error', () => {
  const doc = consistent()
  doc.shuttles.vehicles = []
  assert.ok(errorsFor(doc).some(e => e.includes('shuttles has unknown field "vehicles"')))
})

test('an unknown field on a route is an error — live vehicle positions are not this contract', () => {
  const doc = docWith({routes: [route({vehiclePosition: [30.26, -97.74]})], stops: [stop(), stop({id: 'rainey-street', order: 1})]})
  assert.ok(errorsFor(doc).some(e => e.includes('unknown field "vehiclePosition"')))
})

test('an unknown field on a stop is an error', () => {
  const doc = docWith({routes: [], stops: [stop({routeIds: [], nextArrival: '12:00'})]})
  assert.ok(errorsFor(doc).some(e => e.includes('unknown field "nextArrival"')))
})

test('a non-object route or stop is an error', () => {
  assert.ok(errorsFor(docWith({routes: ['downtown-loop']})).some(e => e.includes('must be an object')))
  assert.ok(errorsFor(docWith({stops: ['convention-center']})).some(e => e.includes('must be an object')))
})

// --- required fields ------------------------------------------------------

test('a route missing a required field is an error', () => {
  for (const [field, expected] of [
    ['id', 'id must be a non-empty string'],
    ['name', 'name must be a non-empty string'],
    ['year', 'year must be a whole festival year'],
    ['scopes', 'scopes must be a non-empty array'],
    ['path', 'path must be an array'],
    ['stopIds', 'stopIds must be an array of ids'],
    ['updatedAt', 'updatedAt must be an ISO-8601 timestamp'],
  ]) {
    const errors = errorsFor(docWith({routes: [withoutField(route, field)], stops: [stop(), stop({id: 'rainey-street', order: 1})]}))
    assert.ok(errors.some(e => e.includes(expected)), `${field}: ${errors.join('; ')}`)
  }
})

test('a stop missing a required field is an error', () => {
  for (const [field, expected] of [
    ['id', 'id must be a non-empty string'],
    ['name', 'name must be a non-empty string'],
    ['year', 'year must be a whole festival year'],
    ['scopes', 'scopes must be a non-empty array'],
    ['latitude', 'latitude must be a finite number'],
    ['longitude', 'longitude must be a finite number'],
    ['routeIds', 'routeIds must be an array of ids'],
    ['updatedAt', 'updatedAt must be an ISO-8601 timestamp'],
  ]) {
    const errors = errorsFor(docWith({stops: [withoutField(stop, field)]}))
    assert.ok(errors.some(e => e.includes(expected)), `${field}: ${errors.join('; ')}`)
  }
})

test('every error names the offending route or stop by id', () => {
  const errors = errorsFor(docWith({routes: [route({id: 'airport-express', name: '', stopIds: []})]}))
  assert.ok(
    errors.every(e => e.includes('airport-express')),
    errors.join('; '),
  )
})

// --- path: the closures format, verbatim -----------------------------------

test('a one-point route path is an error — a route is a line, not a pin', () => {
  const errors = errorsFor(docWith({routes: [route({path: [[30.2636, -97.7391]]})]}))
  assert.ok(errors.some(e => e.includes(`at least ${MIN_CLOSURE_PATH_POINTS}`)), errors.join('; '))
})

test('a two-point route path is the accepted minimum, the same as a closure', () => {
  const doc = consistent({routeOverrides: {path: [[30.2636, -97.7391], [30.2588, -97.7375]]}})
  assert.deepEqual(errorsFor(doc), [])
})

test('a route path point that is not a two-element pair is an error', () => {
  const errors = errorsFor(docWith({routes: [route({path: [[30.2636, -97.7391, 12], [30.2588, -97.7375]]})]}))
  assert.ok(errors.some(e => e.includes('two-element [latitude, longitude] pair')), errors.join('; '))
})

test('a route path point outside Austin is a hard error', () => {
  const {errors, warnings} = validateDocument(docWith({routes: [route({path: [[30.2636, -97.7391], [40.7128, -74.006]]})]}), {assetsDir: FIXTURES})
  assert.ok(errors.some(e => e.includes('outside the Austin bounds')), errors.join('; '))
  assert.ok(!warnings.some(w => w.includes('Austin')))
})

test('a swapped latitude/longitude pair in a route path is caught by name', () => {
  // GeoJSON order ([longitude, latitude]) is the mistake this catches: the data still looks
  // plausible, and a route drawn in Kazakhstan looks like valid data on a map.
  const errors = errorsFor(docWith({routes: [route({path: [[-97.7391, 30.2636], [-97.7375, 30.2588]]})]}))
  assert.ok(errors.some(e => e.includes('swapped')), errors.join('; '))
})

test('a route path point names its own index', () => {
  const errors = errorsFor(docWith({routes: [route({path: [[30.2636, -97.7391], [30.2615, -97.7384], [40.7128, -74.006]]})]}))
  assert.ok(errors.some(e => e.includes('path[2]')), errors.join('; '))
})

test('a stop outside Austin is a hard error, and a swapped pair is named', () => {
  assert.ok(errorsFor(docWith({stops: [stop({latitude: 40.7128, longitude: -74.006})]})).some(e => e.includes('outside the Austin bounds')))
  assert.ok(errorsFor(docWith({stops: [stop({latitude: -97.7391, longitude: 30.2636})]})).some(e => e.includes('swapped')))
})

// --- referential integrity, in both directions ------------------------------

test('a stopIds entry naming no stop in the document is an error', () => {
  const doc = docWith({routes: [route({stopIds: ['convention-center', 'nowhere']})], stops: [stop()]})
  const errors = errorsFor(doc)
  assert.ok(errors.some(e => e.includes('"nowhere"') && e.includes('not a stop in shuttles.stops')), errors.join('; '))
})

test('a routeIds entry naming no route in the document is an error', () => {
  const doc = docWith({routes: [], stops: [stop({routeIds: ['ghost-route']})]})
  const errors = errorsFor(doc)
  assert.ok(errors.some(e => e.includes('"ghost-route"') && e.includes('not a route in shuttles.routes')), errors.join('; '))
})

test('the two directions must agree — a stop that does not name its route back is an error', () => {
  // Both routes call at the one stop, but the stop only names the second: `stopIds` and
  // `routeIds` are the same fact written twice, and two copies are free to disagree.
  const doc = docWith({
    routes: [
      route({stopIds: ['convention-center', 'rainey-street']}),
      route({id: 'other-route', name: 'Other Route', stopIds: ['convention-center', 'rainey-street'], order: 1}),
    ],
    stops: [
      stop({routeIds: ['other-route']}),
      stop({id: 'rainey-street', name: 'Rainey Street', latitude: 30.2588, longitude: -97.7375, routeIds: ['downtown-loop', 'other-route'], order: 1}),
    ],
  })
  const errors = errorsFor(doc)
  assert.ok(errors.some(e => e.includes('does not name "downtown-loop" back')), errors.join('; '))
  assert.equal(errors.length, 1, `the disagreement is reported once, from the route's side: ${errors.join('; ')}`)
})

test('a symmetric cross-reference, both ways, validates clean', () => {
  const doc = docWith({
    routes: [route({stopIds: ['convention-center', 'rainey-street']})],
    stops: [stop(), stop({id: 'rainey-street', name: 'Rainey Street', latitude: 30.2588, longitude: -97.7375, order: 1})],
  })
  assert.deepEqual(errorsFor(doc), [])
})

test('one stop may serve several routes', () => {
  const doc = docWith({
    routes: [
      route({stopIds: ['convention-center', 'rainey-street']}),
      route({id: 'airport-express', name: 'Airport Express', stopIds: ['convention-center', 'rainey-street'], order: 1}),
    ],
    stops: [
      stop({routeIds: ['downtown-loop', 'airport-express']}),
      stop({id: 'rainey-street', name: 'Rainey Street', latitude: 30.2588, longitude: -97.7375, routeIds: ['downtown-loop', 'airport-express'], order: 1}),
    ],
  })
  assert.deepEqual(errorsFor(doc), [])
})

test(`a route with fewer than ${MIN_ROUTE_STOPS} stops is an error`, () => {
  const errors = errorsFor(docWith({routes: [route({stopIds: ['convention-center']})], stops: [stop()]}))
  assert.ok(errors.some(e => e.includes(`stopIds lists 1 id(s) and needs at least ${MIN_ROUTE_STOPS}`)), errors.join('; '))
})

test('a route with no stops at all is an error', () => {
  assert.ok(errorsFor(docWith({routes: [route({stopIds: []})]})).some(e => e.includes('stopIds lists 0 id(s)')))
})

test(`a stop with fewer than ${MIN_STOP_ROUTES} routes is an error — nothing calls at it`, () => {
  assert.ok(errorsFor(docWith({stops: [stop({routeIds: []})]})).some(e => e.includes(`routeIds lists 0 id(s) and needs at least ${MIN_STOP_ROUTES}`)))
})

test('the same id listed twice in stopIds or routeIds is an error', () => {
  assert.ok(
    errorsFor(docWith({routes: [route({stopIds: ['convention-center', 'convention-center']})], stops: [stop()]})).some(e =>
      e.includes('stopIds lists "convention-center" twice'),
    ),
  )
  assert.ok(
    errorsFor(docWith({stops: [stop({routeIds: ['downtown-loop', 'downtown-loop']})]})).some(e => e.includes('routeIds lists "downtown-loop" twice')),
  )
})

// --- ids --------------------------------------------------------------------

test('route and stop ids share one namespace — the same id in both lists is an error', () => {
  const doc = docWith({
    routes: [route({id: 'convention-center', stopIds: ['convention-center', 'rainey-street']})],
    stops: [stop(), stop({id: 'rainey-street', order: 1})],
  })
  assert.ok(errorsFor(doc).some(e => e.includes('route and stop ids share one namespace')), errorsFor(doc).join('; '))
})

test('a duplicate route id is an error', () => {
  const errors = errorsFor(docWith({routes: [route(), route()]}))
  assert.ok(errors.some(e => e.includes('duplicate id "downtown-loop"')), errors.join('; '))
})

test('a shuttle id shares the pattern the other sections use', () => {
  assert.ok(errorsFor(docWith({routes: [route({id: 'Downtown Loop'})]})).some(e => e.includes('id must be a non-empty string')))
})

test('a shuttle id using the reserved sample- prefix is an error', () => {
  const errors = errorsFor(docWith({routes: [route({id: `${SEED_ID_PREFIX}downtown-loop`})]}))
  assert.ok(errors.some(e => e.includes('reserved') && e.includes(SEED_ID_PREFIX)), errors.join('; '))
})

// --- color --------------------------------------------------------------------

test('color is optional — absent or null means the app uses its own route colour', () => {
  assert.deepEqual(errorsFor(consistent({routeOverrides: {color: null}})), [])
  const withoutColor = consistent()
  delete withoutColor.shuttles.routes[0].color
  assert.deepEqual(errorsFor(withoutColor), [])
})

test('a color that is not a hex string is an error', () => {
  assert.ok(errorsFor(docWith({routes: [route({color: 'green'})]})).some(e => e.includes('color must be absent, null, or a #rgb/#rrggbb hex string')))
})

// --- windows (service hours) ----------------------------------------------------

test('windows are optional on a route — absent means no published service hours', () => {
  const entry = route()
  delete entry.windows
  assert.deepEqual(
    errorsFor(docWith({routes: [entry], stops: [stop(), stop({id: 'rainey-street', name: 'Rainey', latitude: 30.2588, longitude: -97.7375, order: 1})]})),
    [],
  )
})

test('a null windows is accepted and means the same thing', () => {
  assert.deepEqual(errorsFor(consistent({routeOverrides: {windows: null}})), [])
})

test('an empty windows array is an error — it says nothing, where absent says "no hours published"', () => {
  const errors = errorsFor(docWith({routes: [route({windows: []})]}))
  assert.ok(errors.some(e => e.includes('an empty array says nothing at all')), errors.join('; '))
})

test('a service window uses the closures window shape, including the overnight case', () => {
  assert.deepEqual(errorsFor(consistent({routeOverrides: {windows: [{date: '2027-03-18', from: '18:00', to: '02:00'}]}})), [])
})

test('a service window time carrying an offset is an error — the app reads HH:MM in festival time', () => {
  const errors = errorsFor(docWith({routes: [route({windows: [{date: '2027-03-16', from: '07:00-05:00', to: '23:00'}]})]}))
  assert.ok(errors.some(e => e.includes('from must be a local festival time')), errors.join('; '))
})

test('an impossible service window date is an error', () => {
  assert.ok(errorsFor(docWith({routes: [route({windows: [{date: '2027-02-31', from: '07:00', to: '23:00'}]})]})).some(e => e.includes('real calendar date')))
})

test("a service window whose year disagrees with the route's year is an error, and says so", () => {
  const errors = errorsFor(docWith({routes: [route({year: 2027, windows: [{date: '2026-03-16', from: '07:00', to: '23:00'}]})]}))
  assert.ok(errors.some(e => e.includes("falls in 2026 but the route's year is 2027")), errors.join('; '))
})

// --- updatedAt, description, order, year -----------------------------------------

test('an updatedAt with no offset is an error on a route and on a stop', () => {
  assert.ok(errorsFor(docWith({routes: [route({updatedAt: '2027-03-12T09:41:00'})]})).some(e => e.includes('explicit offset')))
  assert.ok(errorsFor(docWith({stops: [stop({updatedAt: '2027-03-12T09:41:00'})]})).some(e => e.includes('explicit offset')))
})

test('a UTC updatedAt is accepted', () => {
  assert.deepEqual(errorsFor(consistent({routeOverrides: {updatedAt: '2027-03-12T14:41:00Z'}})), [])
})

test('description is optional and may be null or a string', () => {
  assert.deepEqual(errorsFor(consistent({routeOverrides: {description: 'Every 15 minutes'}})), [])
  assert.ok(errorsFor(docWith({routes: [route({description: 42})]})).some(e => e.includes('description must be null or a string')))
})

test('order defaults to 0 — an absent order is fine, a non-numeric one is not', () => {
  const entry = route()
  delete entry.order
  assert.deepEqual(
    errorsFor(docWith({routes: [entry], stops: [stop(), stop({id: 'rainey-street', name: 'Rainey', latitude: 30.2588, longitude: -97.7375, order: 1})]})),
    [],
  )
  assert.ok(errorsFor(docWith({routes: [route({order: 'first'})]})).some(e => e.includes('order must be a finite number')))
})

test('a route or stop from an older year warns that it will not render', () => {
  const {warnings} = validateDocument(
    docWith({
      routes: [
        route({id: 'old-loop', year: 2026, stopIds: ['convention-center', 'rainey-street'], windows: [{date: '2026-03-16', from: '07:00', to: '23:00'}]}),
        route({stopIds: ['convention-center', 'rainey-street'], order: 1}),
      ],
      stops: [
        stop({routeIds: ['old-loop', 'downtown-loop']}),
        stop({id: 'rainey-street', name: 'Rainey', latitude: 30.2588, longitude: -97.7375, routeIds: ['old-loop', 'downtown-loop'], order: 1}),
      ],
    }),
    {assetsDir: FIXTURES},
  )
  assert.ok(warnings.some(w => w.includes('older than 2027')), warnings.join('; '))
})

// --- multiple findings in one run -------------------------------------------

test('a shuttles section with several problems reports all of them', () => {
  const errors = errorsFor(
    docWith({
      routes: [route({id: 'Bad Id', scopes: [], path: [[30.2636, -97.7391]], stopIds: ['nowhere'], color: 'green', updatedAt: 'whenever'})],
      stops: [stop({routeIds: []})],
    }),
  )
  assert.ok(errors.length >= 6, errors.join('; '))
})
