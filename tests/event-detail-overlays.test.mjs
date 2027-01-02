// The `eventDetailOverlays` contract is invented. Walked on 2027-01-02: SXSW 2027 bodies
// carry tags on 0 of 583 sessions and related_events on 0 of 583; EDU 2027 bodies carry
// tags on 429 of 449 and related_events on 0 of 449. The 2026 catalogs have those fields,
// but they share no event ids with 2027, and the 2027 web API matches the mobile gap.
//
// Four decisions are pinned here: it may only carry rows in content.mock.json; every mocked
// tag is prefixed `MOCK · `; an entry overlays tags and related ids onto a real event id
// and carries none of the session's identity; and EDU overlays may leave tags empty because
// EDU already serves them.

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {EVENT_IDENTITY_FIELDS, EVENT_ID_PATTERN, MOCK_TAG_PREFIX, SEED_ID_PREFIX, validateDocument} from '../scripts/lib/rules.mjs'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')

function docWith(entries) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    eventDetailOverlays: {entries},
  }
}

function overlay(overrides = {}) {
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

function errorsFor(entries) {
  return validateDocument(docWith(entries), {assetsDir: FIXTURES, mock: true}).errors
}

function without(field) {
  const entry = overlay()
  delete entry[field]
  return entry
}

test('a well-formed Details overlay validates clean', () => {
  assert.deepEqual(errorsFor([overlay({id: 'mock-detail-overlay-ms65367'})]), [])
})

test('the eventDetailOverlays section is optional — a document without it is still valid', () => {
  const {errors} = validateDocument(
    {banners: {clubhouse: [], loggedOut: [], common: []}, sponsors: {masterSponsors: [], majorSponsors: []}},
    {assetsDir: FIXTURES},
  )
  assert.deepEqual(errors, [])
})

test('eventDetailOverlays is an accepted top-level field', () => {
  assert.ok(!errorsFor([overlay({id: 'mock-a'})]).some(e => e.includes('unknown top-level field')))
})

test('an empty eventDetailOverlays section is valid in both documents', () => {
  for (const mock of [false, true]) {
    const {errors} = validateDocument(docWith([]), {assetsDir: FIXTURES, mock})
    assert.deepEqual(errors, [], `mock: ${mock}`)
  }
})

test('an unknown key under eventDetailOverlays is an error', () => {
  const doc = docWith([overlay({id: 'mock-a'})])
  doc.eventDetailOverlays.items = []
  assert.ok(
    validateDocument(doc, {assetsDir: FIXTURES, mock: true}).errors.some(e => e.includes('eventDetailOverlays has unknown field "items"')),
  )
})

test('any entry in content.json is a hard error, whatever its id', () => {
  const {errors} = validateDocument(docWith([overlay()]), {assetsDir: FIXTURES, mock: false})
  assert.ok(
    errors.some(e => e.includes('carries 1 entry in content.json') && e.includes('testing aid')),
    errors.join('; '),
  )
})

test('content.mock.json may carry rows, with the mock- prefix', () => {
  assert.deepEqual(errorsFor([overlay({id: 'mock-detail-overlay-ms65367'})]), [])
})

test('a row in content.mock.json without the mock- prefix is still an error', () => {
  assert.ok(errorsFor([overlay({id: 'detail-overlay-ms65367'})]).some(e => e.includes('must start with "mock-"')))
})

test('an id using the reserved sample- prefix is an error', () => {
  assert.ok(errorsFor([overlay({id: `${SEED_ID_PREFIX}detail-overlay`})]).some(e => e.includes('reserved') && e.includes(SEED_ID_PREFIX)))
})

test('every mocked tag must start with MOCK · ', () => {
  assert.equal(MOCK_TAG_PREFIX, 'MOCK · ')
  assert.ok(errorsFor([overlay({id: 'mock-a', tags: ['Podcast']})]).some(e => e.includes('must start with "MOCK · "')))
  assert.deepEqual(errorsFor([overlay({id: 'mock-a', tags: ['MOCK · Podcast']})]), [])
})

test('an EDU overlay may leave tags empty when it carries related ids', () => {
  assert.deepEqual(errorsFor([overlay({id: 'mock-a', eventId: 'OE47263', tags: [], relatedEventIds: ['OE47264'], scopes: ['edu']})]), [])
})

test('an overlay with neither tags nor related ids is an error', () => {
  assert.ok(errorsFor([overlay({id: 'mock-a', tags: [], relatedEventIds: []})]).some(e => e.includes('must carry at least one tag or related event id')))
})

test('an entry carrying the session name is an error, named as shadowing the feed', () => {
  const errors = errorsFor([overlay({id: 'mock-a', name: 'Ultra Lights'})])
  assert.ok(
    errors.some(e => e.includes('must not carry "name"') && e.includes('the events feed owns')),
    errors.join('; '),
  )
})

test('every identity field is refused by name rather than as a generic typo', () => {
  for (const field of EVENT_IDENTITY_FIELDS) {
    const errors = errorsFor([overlay({id: 'mock-a', [field]: 'x'})])
    assert.ok(errors.some(e => e.includes(`must not carry "${field}"`)), `${field}: ${errors.join('; ')}`)
    assert.ok(!errors.some(e => e.includes(`unknown field "${field}"`)), `${field} fell through to the generic error`)
  }
})

test('a real event id is accepted — they look like MS65367 and OE47263', () => {
  assert.deepEqual(errorsFor([overlay({id: 'mock-a', eventId: 'MS65367'})]), [])
  assert.deepEqual(errorsFor([overlay({id: 'mock-b', eventId: 'OE47263', tags: [], relatedEventIds: ['OE47264'], scopes: ['edu']})]), [])
  assert.ok(EVENT_ID_PATTERN.test('MS65367'))
})

test('a related id that names the entry itself is an error', () => {
  assert.ok(errorsFor([overlay({id: 'mock-a', relatedEventIds: ['MS65367']})]).some(e => e.includes("must not name the entry's own event")))
})

test('one event gets one overlay per year, and a second is an error', () => {
  const errors = errorsFor([overlay({id: 'mock-a'}), overlay({id: 'mock-b', relatedEventIds: ['MS65370']})])
  assert.ok(errors.some(e => e.includes('already has a 2027 overlay') && e.includes('MS65367')), errors.join('; '))
})

test('a missing required field is an error', () => {
  for (const [field, expected] of [
    ['id', 'id must be a non-empty string'],
    ['eventId', 'eventId must be a non-empty Chronos event id'],
    ['tags', 'tags must be an array of strings'],
    ['relatedEventIds', 'relatedEventIds must be an array of Chronos event ids'],
    ['year', 'year must be a whole festival year'],
    ['scopes', 'scopes must be a non-empty array'],
    ['updatedAt', 'updatedAt must be an ISO-8601 timestamp'],
  ]) {
    const errors = errorsFor([{...without(field), ...(field === 'id' ? {} : {id: 'mock-a'})}])
    assert.ok(errors.some(e => e.includes(expected)), `${field}: ${errors.join('; ')}`)
  }
})

test('any entry raises the testing-aid warning, so no run is quiet about it', () => {
  const {warnings} = validateDocument(docWith([overlay({id: 'mock-a'})]), {assetsDir: FIXTURES, mock: true})
  assert.ok(
    warnings.some(w => w.includes('testing aid') && w.includes('deleted once the 2027 feeds serve those fields')),
    warnings.join('; '),
  )
})

test('an empty section raises no warning — there is nothing to delete yet', () => {
  const {warnings} = validateDocument(docWith([]), {assetsDir: FIXTURES, mock: true})
  assert.ok(!warnings.some(w => w.includes('invented Details overlay')), warnings.join('; '))
})
