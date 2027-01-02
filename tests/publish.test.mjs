import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, writeFileSync, readFileSync, existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {publish, PUBLIC_BASE_URL} from '../scripts/publish.mjs'

const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)
const OTHER_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8DAAAIMDAwMAFUABxUAAAAASUVORK5CYII=',
  'base64',
)

function makeAssetsDir(files) {
  const dir = mkdtempSync(join(tmpdir(), 'chronos-content-assets-'))
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes)
  return dir
}

function makeOutDir() {
  return mkdtempSync(join(tmpdir(), 'chronos-content-out-'))
}

function banner(overrides = {}) {
  return {
    id: 'b1',
    title: 'T',
    description: 'd',
    backgroundColor: '#111',
    imageUrl: 'asset:a.png',
    ctaUrl: 'https://schedule.sxsw.com/x',
    order: 0,
    ...overrides,
  }
}

test('a real PNG yields the expected hashed path and URL', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const draft = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const {document} = publish({draft, assetsDir, previous: null, outDir: makeOutDir()})
  assert.match(document.banners.common[0].imageUrl, new RegExp(`^${PUBLIC_BASE_URL}/images/[0-9a-f]{16}\\.png$`))
})

test('identical bytes twice yield the same hashed path', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES, 'b.png': PNG_BYTES})
  const draft = {
    banners: {clubhouse: [], loggedOut: [], common: [banner({id: 'b1', imageUrl: 'asset:a.png'}), banner({id: 'b2', imageUrl: 'asset:b.png'})]},
    sponsors: {masterSponsors: [], majorSponsors: []},
  }
  const {document} = publish({draft, assetsDir, previous: null, outDir: makeOutDir()})
  assert.equal(document.banners.common[0].imageUrl, document.banners.common[1].imageUrl)
})

test('a .png-named text file is rejected', () => {
  const assetsDir = makeAssetsDir({'a.png': Buffer.from('not a real image')})
  const draft = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  assert.throws(() => publish({draft, assetsDir, previous: null, outDir: makeOutDir()}))
})

test('a file over the 1MB cap is rejected', () => {
  const big = Buffer.concat([PNG_BYTES, Buffer.alloc(1024 * 1024)])
  const assetsDir = makeAssetsDir({'a.png': big})
  const draft = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  assert.throws(() => publish({draft, assetsDir, previous: null, outDir: makeOutDir()}))
})

test('an unchanged item keeps its old updatedAt', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const draft = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const outDir = makeOutDir()

  const first = publish({draft, assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  const second = publish({draft, assetsDir, previous: first.document, outDir, now: '2026-02-01T00:00:00.000Z'})

  assert.equal(second.unchanged, true)
})

test('an item whose image changed gets a new updatedAt', () => {
  const assetsDir1 = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const draft1 = {banners: {clubhouse: [], loggedOut: [], common: [banner({imageUrl: 'asset:a.png'})]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const first = publish({draft: draft1, assetsDir: assetsDir1, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})

  const assetsDir2 = makeAssetsDir({'a.png': OTHER_PNG_BYTES})
  const draft2 = {banners: {clubhouse: [], loggedOut: [], common: [banner({imageUrl: 'asset:a.png'})]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const second = publish({draft: draft2, assetsDir: assetsDir2, previous: first.document, outDir, now: '2026-02-01T00:00:00.000Z'})

  assert.notEqual(second.document.banners.common[0].imageUrl, first.document.banners.common[0].imageUrl)
  assert.equal(second.document.banners.common[0].updatedAt, '2026-02-01T00:00:00.000Z')
})

test('a new item gets this run\'s updatedAt', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const first = publish({draft: {banners: {clubhouse: [], loggedOut: [], common: []}, sponsors: {masterSponsors: [], majorSponsors: []}}, assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  const second = publish({
    draft: {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}},
    assetsDir,
    previous: first.document,
    outDir,
    now: '2026-02-01T00:00:00.000Z',
  })
  assert.equal(second.document.banners.common[0].updatedAt, '2026-02-01T00:00:00.000Z')
})

test('running twice with no draft change is a no-op (idempotence)', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const draft = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const first = publish({draft, assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  assert.equal(first.unchanged, false)
  assert.equal(first.document.revision, 1)

  const second = publish({draft, assetsDir, previous: first.document, outDir, now: '2026-03-01T00:00:00.000Z'})
  assert.equal(second.unchanged, true)
})

test('a sponsor badges field survives publish/serialization unchanged', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const draft = {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: [{id: 's1', name: 'N', logoUrl: null, linkUrl: null, order: 0, badges: ['music']}]},
  }
  const {document} = publish({draft, assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.sponsors.majorSponsors[0].badges, ['music'])
})

test('changing only a sponsor\'s badges still triggers a fresh updatedAt', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const sponsor = {id: 's1', name: 'N', logoUrl: null, linkUrl: null, order: 0}
  const first = publish({
    draft: {banners: {clubhouse: [], loggedOut: [], common: []}, sponsors: {masterSponsors: [], majorSponsors: [{...sponsor, badges: ['music']}]}},
    assetsDir,
    previous: null,
    outDir,
    now: '2026-01-01T00:00:00.000Z',
  })
  const second = publish({
    draft: {
      banners: {clubhouse: [], loggedOut: [], common: []},
      sponsors: {masterSponsors: [], majorSponsors: [{...sponsor, badges: ['platinum']}]},
    },
    assetsDir,
    previous: first.document,
    outDir,
    now: '2026-02-01T00:00:00.000Z',
  })
  assert.equal(second.unchanged, false)
  assert.equal(second.document.sponsors.majorSponsors[0].updatedAt, '2026-02-01T00:00:00.000Z')
})

// --- map POI layers -------------------------------------------------------
// publish.mjs rebuilds the payload from a field allowlist rather than copying
// content.json, so these are the tests that catch the whole `pois` section being
// silently dropped at publish time.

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

function draftWithPois(entries) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    pois: {entries},
  }
}

test('the pois section survives publish instead of being dropped by the allowlist', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({draft: draftWithPois([poi()]), assetsDir, previous: null, outDir: makeOutDir()})
  assert.equal(document.pois.entries.length, 1)
  assert.equal(document.pois.entries[0].id, 'p1')
})

test('every POI field survives publish, coordinates and window included', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entry = poi({
    categories: ['street_closure'],
    latitude: 30.2655,
    longitude: -97.7395,
    activeFrom: '2027-03-16T18:00:00-05:00',
    activeTo: '2027-03-17T02:00:00-05:00',
    scopes: ['sxsw', 'edu'],
    description: 'd',
  })
  const {document} = publish({draft: draftWithPois([entry]), assetsDir, previous: null, outDir: makeOutDir()})
  const published = document.pois.entries[0]
  for (const field of ['categories', 'year', 'scopes', 'latitude', 'longitude', 'activeFrom', 'activeTo', 'description']) {
    assert.deepEqual(published[field], entry[field], `${field} did not survive publish`)
  }
})

test('a POI iconUrl asset: reference is hashed and rewritten like any other image', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({draft: draftWithPois([poi({iconUrl: 'asset:a.png'})]), assetsDir, previous: null, outDir: makeOutDir()})
  assert.match(document.pois.entries[0].iconUrl, new RegExp(`^${PUBLIC_BASE_URL}/images/[0-9a-f]{16}\\.png$`))
})

test('POI entries are sorted by (order, id) in the published document', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entries = [poi({id: 'p-b', order: 1}), poi({id: 'p-z', order: 0}), poi({id: 'p-a', order: 0})]
  const {document} = publish({draft: draftWithPois(entries), assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(
    document.pois.entries.map(e => e.id),
    ['p-a', 'p-z', 'p-b'],
  )
})

test('an unchanged POI keeps its updatedAt and a changed one gets a fresh stamp', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const first = publish({draft: draftWithPois([poi()]), assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  assert.equal(first.document.pois.entries[0].updatedAt, '2026-01-01T00:00:00.000Z')

  const unchanged = publish({draft: draftWithPois([poi()]), assetsDir, previous: first.document, outDir, now: '2026-02-01T00:00:00.000Z'})
  assert.equal(unchanged.unchanged, true)

  const moved = publish({
    draft: draftWithPois([poi({latitude: 30.264, longitude: -97.74})]),
    assetsDir,
    previous: first.document,
    outDir,
    now: '2026-03-01T00:00:00.000Z',
  })
  assert.equal(moved.unchanged, false)
  assert.equal(moved.document.pois.entries[0].updatedAt, '2026-03-01T00:00:00.000Z')
})

test('a draft with no pois section still publishes, as an empty entries array', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const draft = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const {document} = publish({draft, assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.pois, {entries: []})
})

// --- street closures ------------------------------------------------------
// Same hazard as the POI section: publish.mjs rebuilds the payload from a field
// allowlist rather than copying the draft, so these are the tests that catch the whole
// `closures` section being silently dropped at publish time.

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

function draftWithClosures(entries) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    closures: {entries},
  }
}

test('the closures section survives publish instead of being dropped by the allowlist', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({draft: draftWithClosures([closure()]), assetsDir, previous: null, outDir: makeOutDir()})
  assert.equal(document.closures.entries.length, 1)
  assert.equal(document.closures.entries[0].id, 'congress-ave-10th-to-7th')
})

test('every closure field survives publish, path and windows included', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entry = closure({description: 'Detour via Lavaca', scopes: ['sxsw', 'edu']})
  const {document} = publish({draft: draftWithClosures([entry]), assetsDir, previous: null, outDir: makeOutDir()})
  const published = document.closures.entries[0]
  for (const field of ['name', 'extent', 'year', 'scopes', 'path', 'windows', 'description', 'order']) {
    assert.deepEqual(published[field], entry[field], `${field} did not survive publish`)
  }
})

test('a closure updatedAt is authored content and is never overwritten by the publish stamp', () => {
  // Every other section's updatedAt is stamped by publish for image cache-busting. A
  // closure's is the "last updated" line the detail sheet shows the attendee, so stamping
  // it would replace real content with a publish time.
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({
    draft: draftWithClosures([closure()]),
    assetsDir,
    previous: null,
    outDir: makeOutDir(),
    now: '2026-01-01T00:00:00.000Z',
  })
  assert.equal(document.closures.entries[0].updatedAt, '2027-03-12T09:41:00-05:00')
})

test('an edited closure updatedAt is a change, so the revision moves', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const first = publish({draft: draftWithClosures([closure()]), assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  const second = publish({
    draft: draftWithClosures([closure({updatedAt: '2027-03-13T16:05:00-05:00'})]),
    assetsDir,
    previous: first.document,
    outDir,
    now: '2026-02-01T00:00:00.000Z',
  })
  assert.equal(second.unchanged, false)
  assert.equal(second.document.revision, 2)
})

test('an unchanged closure draft is a no-op (idempotence)', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const first = publish({draft: draftWithClosures([closure()]), assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  const second = publish({draft: draftWithClosures([closure()]), assetsDir, previous: first.document, outDir, now: '2026-02-01T00:00:00.000Z'})
  assert.equal(second.unchanged, true)
})

test('closure entries are sorted by (order, id) in the published document', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entries = [closure({id: 'c-b', order: 1}), closure({id: 'c-z', order: 0}), closure({id: 'c-a', order: 0})]
  const {document} = publish({draft: draftWithClosures(entries), assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(
    document.closures.entries.map(e => e.id),
    ['c-a', 'c-z', 'c-b'],
  )
})

test('a closure with no order is published as order 0 rather than undefined', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entry = closure()
  delete entry.order
  const {document} = publish({draft: draftWithClosures([entry]), assetsDir, previous: null, outDir: makeOutDir()})
  assert.equal(document.closures.entries[0].order, 0)
})

test('a draft with no closures section still publishes, as an empty entries array', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const draft = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const {document} = publish({draft, assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.closures, {entries: []})
})

// --- shuttles -------------------------------------------------------------
// Same hazard as the POI and closure sections: publish.mjs rebuilds the payload from a
// field allowlist, so these are the tests that catch `shuttles` being silently dropped at
// publish time — and the ones that pin its updatedAt as authored, never stamped.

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

function draftWithShuttles(routes, stops) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    shuttles: {routes, stops},
  }
}

test('the shuttles section survives publish instead of being dropped by the allowlist', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({draft: draftWithShuttles([route()], [stop()]), assetsDir, previous: null, outDir: makeOutDir()})
  assert.equal(document.shuttles.routes.length, 1)
  assert.equal(document.shuttles.routes[0].id, 'downtown-loop')
  assert.equal(document.shuttles.stops.length, 1)
  assert.equal(document.shuttles.stops[0].id, 'convention-center')
})

test('every route field survives publish, path, stopIds, color and windows included', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entry = route({description: 'Every 15 minutes', scopes: ['sxsw', 'edu']})
  const {document} = publish({draft: draftWithShuttles([entry], [stop()]), assetsDir, previous: null, outDir: makeOutDir()})
  const published = document.shuttles.routes[0]
  for (const field of ['name', 'year', 'scopes', 'path', 'stopIds', 'color', 'windows', 'description', 'order']) {
    assert.deepEqual(published[field], entry[field], `${field} did not survive publish`)
  }
})

test('every stop field survives publish, coordinates and routeIds included', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entry = stop({description: 'Hall 4 entrance', scopes: ['sxsw', 'edu']})
  const {document} = publish({draft: draftWithShuttles([route()], [entry]), assetsDir, previous: null, outDir: makeOutDir()})
  const published = document.shuttles.stops[0]
  for (const field of ['name', 'year', 'scopes', 'latitude', 'longitude', 'routeIds', 'description', 'order']) {
    assert.deepEqual(published[field], entry[field], `${field} did not survive publish`)
  }
})

test('a route and a stop updatedAt are authored content and are never overwritten by the publish stamp', () => {
  // stampUpdatedAt exists for image cache-busting (content-image.ts). Shuttles carry no
  // image, so the field is the editor's own, exactly as a closure's is.
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({
    draft: draftWithShuttles([route()], [stop()]),
    assetsDir,
    previous: null,
    outDir: makeOutDir(),
    now: '2026-01-01T00:00:00.000Z',
  })
  assert.equal(document.shuttles.routes[0].updatedAt, '2027-03-12T09:41:00-05:00')
  assert.equal(document.shuttles.stops[0].updatedAt, '2027-03-12T09:41:00-05:00')
})

test('an edited route updatedAt is a change, so the revision moves', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const first = publish({draft: draftWithShuttles([route()], [stop()]), assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  const second = publish({
    draft: draftWithShuttles([route({updatedAt: '2027-03-13T16:05:00-05:00'})], [stop()]),
    assetsDir,
    previous: first.document,
    outDir,
    now: '2026-02-01T00:00:00.000Z',
  })
  assert.equal(second.unchanged, false)
  assert.equal(second.document.revision, 2)
})

test('an unchanged shuttles draft is a no-op (idempotence)', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const first = publish({draft: draftWithShuttles([route()], [stop()]), assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  const second = publish({draft: draftWithShuttles([route()], [stop()]), assetsDir, previous: first.document, outDir, now: '2026-02-01T00:00:00.000Z'})
  assert.equal(second.unchanged, true)
})

test('routes and stops are each sorted by (order, id) in the published document', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const routes = [route({id: 'r-b', order: 1}), route({id: 'r-z', order: 0}), route({id: 'r-a', order: 0})]
  const stops = [stop({id: 's-b', order: 1}), stop({id: 's-z', order: 0}), stop({id: 's-a', order: 0})]
  const {document} = publish({draft: draftWithShuttles(routes, stops), assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.shuttles.routes.map(r => r.id), ['r-a', 'r-z', 'r-b'])
  assert.deepEqual(document.shuttles.stops.map(s => s.id), ['s-a', 's-z', 's-b'])
})

test('a route with no order is published as order 0 rather than undefined', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entry = route()
  delete entry.order
  const {document} = publish({draft: draftWithShuttles([entry], [stop()]), assetsDir, previous: null, outDir: makeOutDir()})
  assert.equal(document.shuttles.routes[0].order, 0)
})

test('a draft with no shuttles section still publishes, as two empty lists', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const draft = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const {document} = publish({draft, assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.shuttles, {routes: [], stops: []})
})

// --- event links ----------------------------------------------------------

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

function draftWithLinks(entries) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    links: {entries},
  }
}

test('the links section survives publish instead of being dropped by the allowlist', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({draft: draftWithLinks([eventLink()]), assetsDir, previous: null, outDir: makeOutDir()})
  assert.equal(document.links.entries.length, 1)
  assert.equal(document.links.entries[0].id, 'goodreads-ms65367')
})

test('every link field survives publish, the event id included', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entry = eventLink({scopes: ['sxsw', 'edu']})
  const {document} = publish({draft: draftWithLinks([entry]), assetsDir, previous: null, outDir: makeOutDir()})
  const published = document.links.entries[0]
  for (const field of ['eventId', 'kind', 'label', 'url', 'year', 'scopes', 'order']) {
    assert.deepEqual(published[field], entry[field], `${field} did not survive publish`)
  }
})

test('a link updatedAt is authored content and is never overwritten by the publish stamp', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({draft: draftWithLinks([eventLink()]), assetsDir, previous: null, outDir: makeOutDir(), now: '2026-01-01T00:00:00.000Z'})
  assert.equal(document.links.entries[0].updatedAt, '2027-03-12T09:41:00-05:00')
})

test('an unchanged links draft is a no-op, and an edited one moves the revision', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const first = publish({draft: draftWithLinks([eventLink()]), assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  const again = publish({draft: draftWithLinks([eventLink()]), assetsDir, previous: first.document, outDir, now: '2026-02-01T00:00:00.000Z'})
  assert.equal(again.unchanged, true)

  const edited = publish({
    draft: draftWithLinks([eventLink({label: 'Find it on Goodreads'})]),
    assetsDir,
    previous: first.document,
    outDir,
    now: '2026-03-01T00:00:00.000Z',
  })
  assert.equal(edited.unchanged, false)
  assert.equal(edited.document.revision, 2)
})

test('link entries are sorted by (order, id) in the published document', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entries = [eventLink({id: 'l-b', order: 1}), eventLink({id: 'l-z', order: 0}), eventLink({id: 'l-a', order: 0})]
  const {document} = publish({draft: draftWithLinks(entries), assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.links.entries.map(e => e.id), ['l-a', 'l-z', 'l-b'])
})

test('a link with no order is published as order 0 rather than undefined', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entry = eventLink()
  delete entry.order
  const {document} = publish({draft: draftWithLinks([entry]), assetsDir, previous: null, outDir: makeOutDir()})
  assert.equal(document.links.entries[0].order, 0)
})

test('a draft with no links section still publishes, as an empty entries array', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const draft = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const {document} = publish({draft, assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.links, {entries: []})
})

// --- venue categories -----------------------------------------------------
// Same hazard as every other section: publish.mjs rebuilds the payload from a field allowlist,
// so these catch `venueCategories` being silently dropped — and pin its updatedAt as authored.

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

function draftWithVenueCategories(entries) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    venueCategories: {entries},
  }
}

test('the venueCategories section survives publish instead of being dropped by the allowlist', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({draft: draftWithVenueCategories([venueCategory()]), assetsDir, previous: null, outDir: makeOutDir()})
  assert.equal(document.venueCategories.entries.length, 1)
  assert.equal(document.venueCategories.entries[0].id, 'comedy-v0230')
})

test('every venue-category field survives publish, the venue id and categories included', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entry = venueCategory({categories: ['activation', 'house'], scopes: ['sxsw', 'edu'], description: 'A hotel takeover'})
  const {document} = publish({draft: draftWithVenueCategories([entry]), assetsDir, previous: null, outDir: makeOutDir()})
  const published = document.venueCategories.entries[0]
  for (const field of ['venueId', 'categories', 'year', 'scopes', 'description', 'order']) {
    assert.deepEqual(published[field], entry[field], `${field} did not survive publish`)
  }
})

test('a venue-category updatedAt is authored content and is never overwritten by the publish stamp', () => {
  // stampUpdatedAt exists for image cache-busting (content-image.ts). This section carries no
  // image, so the field is the editor's own, exactly as a closure's and a link's are.
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({
    draft: draftWithVenueCategories([venueCategory()]),
    assetsDir,
    previous: null,
    outDir: makeOutDir(),
    now: '2026-01-01T00:00:00.000Z',
  })
  assert.equal(document.venueCategories.entries[0].updatedAt, '2026-12-30T11:00:00-06:00')
})

test('an unchanged venueCategories draft is a no-op, and an edited one moves the revision', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const first = publish({draft: draftWithVenueCategories([venueCategory()]), assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  const again = publish({draft: draftWithVenueCategories([venueCategory()]), assetsDir, previous: first.document, outDir, now: '2026-02-01T00:00:00.000Z'})
  assert.equal(again.unchanged, true)

  const edited = publish({
    draft: draftWithVenueCategories([venueCategory({categories: ['merch']})]),
    assetsDir,
    previous: first.document,
    outDir,
    now: '2026-03-01T00:00:00.000Z',
  })
  assert.equal(edited.unchanged, false)
  assert.equal(edited.document.revision, 2)
})

test('venue-category entries are sorted by (order, id) in the published document', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entries = [venueCategory({id: 'v-b', order: 1}), venueCategory({id: 'v-z', order: 0}), venueCategory({id: 'v-a', order: 0})]
  const {document} = publish({draft: draftWithVenueCategories(entries), assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.venueCategories.entries.map(e => e.id), ['v-a', 'v-z', 'v-b'])
})

test('a venue category with no order is published as order 0 rather than undefined', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entry = venueCategory()
  delete entry.order
  const {document} = publish({draft: draftWithVenueCategories([entry]), assetsDir, previous: null, outDir: makeOutDir()})
  assert.equal(document.venueCategories.entries[0].order, 0)
})

test('a draft with no venueCategories section still publishes, as an empty entries array', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const draft = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const {document} = publish({draft, assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.venueCategories, {entries: []})
})

// --- EDU session times ----------------------------------------------------

function eduTime(overrides = {}) {
  return {
    id: 'mock-edu-times-pp1163735',
    eventId: 'PP1163735',
    window: {date: '2027-03-13', from: '09:30', to: '10:30'},
    year: 2027,
    scopes: ['edu'],
    updatedAt: '2026-12-30T11:00:00-06:00',
    order: 0,
    ...overrides,
  }
}

function draftWithEduTimes(entries) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    eduEventTimes: {entries},
  }
}

test('the eduEventTimes section survives publish instead of being dropped by the allowlist', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({draft: draftWithEduTimes([eduTime()]), assetsDir, previous: null, outDir: makeOutDir()})
  assert.equal(document.eduEventTimes.entries.length, 1)
  assert.equal(document.eduEventTimes.entries[0].id, 'mock-edu-times-pp1163735')
})

test('the window survives publish whole, including an absent end time', () => {
  // The window is the entry: a publish that flattened, re-ordered or dropped it would leave the
  // Schedule with an entry and no time, which is exactly the state the section exists to escape.
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entries = [eduTime(), eduTime({id: 'mock-edu-times-oe47267', eventId: 'OE47267', window: {date: '2027-03-13', from: '17:00'}, order: 1})]
  const {document} = publish({draft: draftWithEduTimes(entries), assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.eduEventTimes.entries[0].window, {date: '2027-03-13', from: '09:30', to: '10:30'})
  assert.deepEqual(document.eduEventTimes.entries[1].window, {date: '2027-03-13', from: '17:00'})
  for (const field of ['eventId', 'year', 'scopes']) {
    assert.deepEqual(document.eduEventTimes.entries[0][field], entries[0][field], `${field} did not survive publish`)
  }
})

test('an EDU session time updatedAt is authored content and is never overwritten by the publish stamp', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({draft: draftWithEduTimes([eduTime()]), assetsDir, previous: null, outDir: makeOutDir(), now: '2026-01-01T00:00:00.000Z'})
  assert.equal(document.eduEventTimes.entries[0].updatedAt, '2026-12-30T11:00:00-06:00')
})

test('an unchanged eduEventTimes draft is a no-op, and a retimed session moves the revision', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const first = publish({draft: draftWithEduTimes([eduTime()]), assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  const again = publish({draft: draftWithEduTimes([eduTime()]), assetsDir, previous: first.document, outDir, now: '2026-02-01T00:00:00.000Z'})
  assert.equal(again.unchanged, true)

  const retimed = publish({
    draft: draftWithEduTimes([eduTime({window: {date: '2027-03-14', from: '09:30', to: '10:30'}})]),
    assetsDir,
    previous: first.document,
    outDir,
    now: '2026-03-01T00:00:00.000Z',
  })
  assert.equal(retimed.unchanged, false)
  assert.equal(retimed.document.revision, 2)
})

test('EDU session times are sorted by (order, id) in the published document', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const entries = [eduTime({id: 'e-b', order: 1}), eduTime({id: 'e-z', order: 0}), eduTime({id: 'e-a', order: 0})]
  const {document} = publish({draft: draftWithEduTimes(entries), assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.eduEventTimes.entries.map(e => e.id), ['e-a', 'e-z', 'e-b'])
})

test('a draft with no eduEventTimes section still publishes, as an empty entries array', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const draft = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const {document} = publish({draft, assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.eduEventTimes, {entries: []})
})

function eventDetailOverlay(overrides = {}) {
  return {
    id: 'mock-detail-overlay-ms65367',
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

function draftWithOverlays(entries) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    eventDetailOverlays: {entries},
  }
}

test('the eventDetailOverlays section survives publish instead of being dropped by the allowlist', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({draft: draftWithOverlays([eventDetailOverlay()]), assetsDir, previous: null, outDir: makeOutDir()})
  assert.equal(document.eventDetailOverlays.entries.length, 1)
  assert.equal(document.eventDetailOverlays.entries[0].id, 'mock-detail-overlay-ms65367')
  assert.deepEqual(document.eventDetailOverlays.entries[0].tags, ['MOCK · Podcast'])
  assert.deepEqual(document.eventDetailOverlays.entries[0].relatedEventIds, ['MS65368'])
})

test('a Details overlay updatedAt is authored content and is never overwritten by the publish stamp', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const {document} = publish({
    draft: draftWithOverlays([eventDetailOverlay()]),
    assetsDir,
    previous: null,
    outDir: makeOutDir(),
    now: '2026-01-01T00:00:00.000Z',
  })
  assert.equal(document.eventDetailOverlays.entries[0].updatedAt, '2027-01-02T13:45:00-03:00')
})

test('a draft with no eventDetailOverlays section still publishes, as an empty entries array', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const draft = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const {document} = publish({draft, assetsDir, previous: null, outDir: makeOutDir()})
  assert.deepEqual(document.eventDetailOverlays, {entries: []})
})

// --- adding an empty section publishes nothing -------------------------------
// This is why gh-pages' content.json is still revision 7 with only `banners` and
// `sponsors`: the comparison normalises an absent section to an empty one, so a draft that
// adds `pois`, `closures`, `shuttles` or `links` as empty is byte-identical to a previous
// document that has no such key. It is correct behaviour, not a failed publish — and the
// reason a consumer must tolerate a section being *absent* rather than assume an empty one.

test('adding an empty section to a draft publishes nothing against a previous document without it', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const bare = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const first = publish({draft: bare, assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})

  // A previous document from before these sections existed: banners and sponsors only.
  const previous = {revision: 7, updatedAt: '2026-12-03T18:30:18.789Z', banners: first.document.banners, sponsors: first.document.sponsors}

  const withEmptySections = {
    ...bare,
    pois: {entries: []},
    closures: {entries: []},
    shuttles: {routes: [], stops: []},
    links: {entries: []},
    venueCategories: {entries: []},
    eduEventTimes: {entries: []},
    eventDetailOverlays: {entries: []},
  }
  const second = publish({draft: withEmptySections, assetsDir, previous, outDir, now: '2026-12-30T00:00:00.000Z'})
  assert.equal(second.unchanged, true)
  assert.equal(second.document.revision, 7, 'the live revision stands — nothing was republished')
})

test('adding a non-empty section does publish', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const bare = {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}
  const first = publish({draft: bare, assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  const second = publish({
    draft: {...bare, links: {entries: [eventLink()]}},
    assetsDir,
    previous: first.document,
    outDir,
    now: '2026-02-01T00:00:00.000Z',
  })
  assert.equal(second.unchanged, false)
  assert.equal(second.document.revision, 2)
})

test('revision increments on an actual change', () => {
  const assetsDir = makeAssetsDir({'a.png': PNG_BYTES})
  const outDir = makeOutDir()
  const first = publish({draft: {banners: {clubhouse: [], loggedOut: [], common: [banner()]}, sponsors: {masterSponsors: [], majorSponsors: []}}, assetsDir, previous: null, outDir, now: '2026-01-01T00:00:00.000Z'})
  const second = publish({
    draft: {banners: {clubhouse: [], loggedOut: [], common: [banner({title: 'Changed'})]}, sponsors: {masterSponsors: [], majorSponsors: []}},
    assetsDir,
    previous: first.document,
    outDir,
    now: '2026-02-01T00:00:00.000Z',
  })
  assert.equal(second.document.revision, 2)
})
