// The `links` contract is invented: the event feed carries no url or link field, `extras`
// carries audio only, and the entities feed carries details/image_url/kind/name only (see
// the section header in scripts/lib/rules.mjs), so there is nowhere to read per-event links
// from and these tests are the only definition of the format. The two decisions worth
// pinning are the constrained `kind` set and the fact that `eventId` is the Chronos API's
// own id — mixed case — rather than an id authored in this repo.

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {EVENT_ID_PATTERN, LINK_KINDS, SEED_ID_PREFIX, validateDocument} from '../scripts/lib/rules.mjs'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')

/** Empty banners/sponsors and no other section, so only the link findings show up. */
function docWith(entries) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    links: {entries},
  }
}

function link(overrides = {}) {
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

function errorsFor(entries) {
  return validateDocument(docWith(entries), {assetsDir: FIXTURES}).errors
}

/** Drops a field entirely, which is what a hand-written entry missing it looks like. */
function without(field) {
  const entry = link()
  delete entry[field]
  return entry
}

// --- shape ----------------------------------------------------------------

test('a well-formed link validates clean', () => {
  assert.deepEqual(errorsFor([link()]), [])
})

test('the links section is optional — a document without it is still valid', () => {
  const {errors} = validateDocument(
    {banners: {clubhouse: [], loggedOut: [], common: []}, sponsors: {masterSponsors: [], majorSponsors: []}},
    {assetsDir: FIXTURES},
  )
  assert.deepEqual(errors, [])
})

test('links is an accepted top-level field', () => {
  assert.ok(!errorsFor([link()]).some(e => e.includes('unknown top-level field')))
})

test('an empty links section is valid and says nothing', () => {
  const {errors, warnings} = validateDocument(docWith([]), {assetsDir: FIXTURES})
  assert.deepEqual(errors, [])
  assert.ok(!warnings.some(w => w.includes('link')), warnings.join('; '))
})

test('an unknown field on a link is an error', () => {
  assert.ok(errorsFor([link({target: '_blank'})]).some(e => e.includes('unknown field "target"')))
})

test('an unknown key under links is an error', () => {
  const doc = docWith([link()])
  doc.links.items = []
  assert.ok(validateDocument(doc, {assetsDir: FIXTURES}).errors.some(e => e.includes('links has unknown field "items"')))
})

test('a non-object entry is an error', () => {
  assert.ok(errorsFor(['https://example.com']).some(e => e.includes('must be an object')))
})

// --- required fields ------------------------------------------------------

test('a missing required field is an error', () => {
  for (const [field, expected] of [
    ['id', 'id must be a non-empty string'],
    ['eventId', 'eventId must be a non-empty Chronos event id'],
    ['kind', 'kind must be one of'],
    ['label', 'label must be a non-empty string'],
    ['url', 'url must be an https:// URL'],
    ['year', 'year must be a whole festival year'],
    ['scopes', 'scopes must be a non-empty array'],
    ['updatedAt', 'updatedAt must be an ISO-8601 timestamp'],
  ]) {
    const errors = errorsFor([without(field)])
    assert.ok(errors.some(e => e.includes(expected)), `${field}: ${errors.join('; ')}`)
  }
})

test('every error names the offending entry by id', () => {
  const errors = errorsFor([link({id: 'squadup-ms65368', label: '', url: 'http://example.com'})])
  assert.ok(
    errors.every(e => e.includes('squadup-ms65368')),
    errors.join('; '),
  )
})

// --- eventId: the API's id, not one authored here ---------------------------

test('a mixed-case Chronos event id is accepted — real ids look like MS65367 and PP1163007', () => {
  // The lowercase-only ID_PATTERN every id in this repo uses would reject all of them, which
  // is exactly why eventId has its own pattern.
  assert.deepEqual(errorsFor([link({eventId: 'MS65367'})]), [])
  assert.deepEqual(errorsFor([link({id: 'goodreads-pp1163007', eventId: 'PP1163007'})]), [])
})

test('an event id with a space or a slash is an error', () => {
  assert.ok(errorsFor([link({eventId: 'MS 65367'})]).some(e => e.includes('eventId must be')))
  assert.ok(errorsFor([link({eventId: '2027/events/MS65367'})]).some(e => e.includes('eventId must be')))
})

test('an empty event id is an error', () => {
  assert.ok(errorsFor([link({eventId: ''})]).some(e => e.includes('eventId must be')))
})

test('the event id pattern accepts the characters Chronos ids use and nothing exotic', () => {
  assert.ok(EVENT_ID_PATTERN.test('MS65367'))
  assert.ok(EVENT_ID_PATTERN.test('PP1163007'))
  assert.ok(!EVENT_ID_PATTERN.test('MS65367?utm=1'))
})

// --- kind: a constrained set, like POI_CATEGORIES ---------------------------

test('each known kind is accepted', () => {
  for (const kind of LINK_KINDS) {
    assert.deepEqual(errorsFor([link({kind})]), [], kind)
  }
})

test('the three known cases are the three known cases', () => {
  // Goodreads button, SquadUp link, generic sponsor button. Adding a fourth is a change here
  // and in the app, because an unrecognised kind has no icon to draw.
  assert.deepEqual(LINK_KINDS, ['goodreads', 'squadup', 'sponsor'])
})

test('an unknown kind is an error and lists the accepted ones', () => {
  const errors = errorsFor([link({kind: 'eventbrite'})])
  assert.ok(errors.some(e => e.includes('kind must be one of') && e.includes('goodreads')), errors.join('; '))
})

test('a kind is a machine key, not a label — "Goodreads" is an error', () => {
  assert.ok(errorsFor([link({kind: 'Goodreads'})]).some(e => e.includes('kind must be one of')))
})

// --- url --------------------------------------------------------------------

test('an http:// url is an error', () => {
  assert.ok(errorsFor([link({url: 'http://www.goodreads.com/book'})]).some(e => e.includes('url must be an https:// URL')))
})

test('a relative or scheme-less url is an error', () => {
  assert.ok(errorsFor([link({url: '/events/MS65367'})]).some(e => e.includes('url must be an https:// URL')))
  assert.ok(errorsFor([link({url: 'www.goodreads.com'})]).some(e => e.includes('url must be an https:// URL')))
})

test('an asset: reference is not a link — a link-out is a URL, not an image', () => {
  assert.ok(errorsFor([link({url: 'asset:sponsor.png'})]).some(e => e.includes('url must be an https:// URL')))
})

// --- several links per event --------------------------------------------------

test('one event may carry several links of different kinds', () => {
  const entries = [
    link({id: 'goodreads-ms65367', kind: 'goodreads'}),
    link({id: 'squadup-ms65367', kind: 'squadup', url: 'https://sxsw.squadup.com/events/0000000', order: 1}),
  ]
  assert.deepEqual(errorsFor(entries), [])
})

test('one event may carry two sponsor buttons — the kind may repeat', () => {
  const entries = [
    link({id: 'sponsor-lounge', kind: 'sponsor', label: 'Lounge', url: 'https://example.com/lounge'}),
    link({id: 'sponsor-offer', kind: 'sponsor', label: 'Offer', url: 'https://example.com/offer', order: 1}),
  ]
  assert.deepEqual(errorsFor(entries), [])
})

test('the same URL twice on one event is an error — it renders as two identical buttons', () => {
  const entries = [link({id: 'sponsor-a'}), link({id: 'sponsor-b', order: 1})]
  const errors = errorsFor(entries)
  assert.ok(errors.some(e => e.includes('already has a link to')), errors.join('; '))
})

test('the same URL on two different events is fine — a sponsor link is reused', () => {
  const entries = [link({id: 'sponsor-a', eventId: 'MS65367'}), link({id: 'sponsor-b', eventId: 'MS65368'})]
  assert.deepEqual(errorsFor(entries), [])
})

// --- ids, scopes, year, updatedAt, order ---------------------------------------

test('a duplicate link id is an error', () => {
  const errors = errorsFor([link(), link({eventId: 'MS65368'})])
  assert.ok(errors.some(e => e.includes('duplicate id "goodreads-ms65367" within links.entries')), errors.join('; '))
})

test('a link id uses the lowercase pattern the other sections use', () => {
  assert.ok(errorsFor([link({id: 'Goodreads MS65367'})]).some(e => e.includes('id must be a non-empty string')))
})

test('a link id using the reserved sample- prefix is an error', () => {
  const errors = errorsFor([link({id: `${SEED_ID_PREFIX}goodreads`})])
  assert.ok(errors.some(e => e.includes('reserved') && e.includes(SEED_ID_PREFIX)), errors.join('; '))
})

test('an unknown scope is an error, and a link shared by both festivals lists both', () => {
  assert.ok(errorsFor([link({scopes: ['sxsw', 'film']})]).some(e => e.includes('scopes contains unknown value "film"')))
  assert.deepEqual(errorsFor([link({scopes: ['sxsw', 'edu']})]), [])
})

test('an updatedAt with no offset is an error', () => {
  assert.ok(errorsFor([link({updatedAt: '2027-03-12T09:41:00'})]).some(e => e.includes('explicit offset')))
})

test('order defaults to 0 — an absent order is fine, a non-numeric one is not', () => {
  assert.deepEqual(errorsFor([without('order')]), [])
  assert.ok(errorsFor([link({order: 'first'})]).some(e => e.includes('order must be a finite number')))
})

test('a link from an older year warns that it will not render', () => {
  const {warnings} = validateDocument(
    docWith([link({id: 'old', year: 2026}), link({id: 'new', url: 'https://example.com/new'})]),
    {assetsDir: FIXTURES},
  )
  assert.ok(warnings.some(w => w.includes('older than 2027')), warnings.join('; '))
})

// --- multiple findings in one run -------------------------------------------

test('a link with several problems reports all of them', () => {
  const errors = errorsFor([link({id: 'Bad Id', eventId: 'MS 65367', kind: 'eventbrite', label: '', url: 'http://x', updatedAt: 'whenever'})])
  assert.ok(errors.length >= 6, errors.join('; '))
})
