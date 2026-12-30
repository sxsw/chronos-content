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
