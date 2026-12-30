// The `eduEventTimes` contract is invented, and it is the riskiest one in this repo: dates
// drive the entire Schedule screen. SXSW EDU serves 449 sessions with date, start_time, end_time
// and time_display all null on the 2027 mobile API, on both staging-schedule.sxswedu.com and
// schedule.sxswedu.com, because both deployments answer preview_mode: true — see the section
// header in scripts/lib/rules.mjs for the whole walk, including the one dated thing EDU's web
// API does serve and why one day is not day tabs.
//
// Four decisions are pinned here, because each is what keeps a testing aid from becoming
// content: it may only carry rows in content.mock.json; it is edu-scoped and cannot claim sxsw;
// it reuses the document's one day-window shape rather than a parallel time format; and an entry
// is an id, a window and metadata, with nothing of the session's identity in it.

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {
  EDU_EVENT_TIME_SCOPES,
  EVENT_IDENTITY_FIELDS,
  EVENT_ID_PATTERN,
  SEED_ID_PREFIX,
  validateDocument,
} from '../scripts/lib/rules.mjs'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')

/** Empty banners/sponsors and no other section, so only the EDU-time findings show up. */
function docWith(entries) {
  return {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    eduEventTimes: {entries},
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

/** `mock: true` is content.mock.json's rule set, the only document that may carry a row. */
function errorsFor(entries) {
  return validateDocument(docWith(entries), {assetsDir: FIXTURES, mock: true}).errors
}

function without(field) {
  const entry = eduTime()
  delete entry[field]
  return entry
}

// --- shape ----------------------------------------------------------------

test('a well-formed EDU session time validates clean', () => {
  assert.deepEqual(errorsFor([eduTime({id: 'mock-edu-times-pp1163735'})]), [])
})

test('the eduEventTimes section is optional — a document without it is still valid', () => {
  const {errors} = validateDocument(
    {banners: {clubhouse: [], loggedOut: [], common: []}, sponsors: {masterSponsors: [], majorSponsors: []}},
    {assetsDir: FIXTURES},
  )
  assert.deepEqual(errors, [])
})

test('eduEventTimes is an accepted top-level field', () => {
  assert.ok(!errorsFor([eduTime({id: 'mock-a'})]).some(e => e.includes('unknown top-level field')))
})

test('an empty eduEventTimes section is valid in both documents', () => {
  for (const mock of [false, true]) {
    const {errors} = validateDocument(docWith([]), {assetsDir: FIXTURES, mock})
    assert.deepEqual(errors, [], `mock: ${mock}`)
  }
})

test('an unknown key under eduEventTimes is an error', () => {
  const doc = docWith([eduTime({id: 'mock-a'})])
  doc.eduEventTimes.items = []
  assert.ok(
    validateDocument(doc, {assetsDir: FIXTURES, mock: true}).errors.some(e => e.includes('eduEventTimes has unknown field "items"')),
  )
})

test('a non-object entry is an error', () => {
  assert.ok(errorsFor(['PP1163735']).some(e => e.includes('must be an object')))
})

test('an unknown field on an entry is an error', () => {
  assert.ok(errorsFor([eduTime({id: 'mock-a', duration: 60})]).some(e => e.includes('unknown field "duration"')))
})

// --- content.json may not carry a single row ---------------------------------

test('any entry in content.json is a hard error, whatever its id', () => {
  // Stronger than the mock- prefix fence every other section gets, deliberately: the fence
  // refuses a mock-looking id and would accept "edu-times-pp1163735". An invented date in
  // content.json is live on a production schedule within a minute of a push to main.
  const {errors} = validateDocument(docWith([eduTime()]), {assetsDir: FIXTURES, mock: false})
  assert.ok(
    errors.some(e => e.includes('carries 1 entry in content.json') && e.includes('preview-mode testing aid')),
    errors.join('; '),
  )
})

test('the content.json refusal counts the rows and reads correctly in the plural', () => {
  const {errors} = validateDocument(docWith([eduTime({id: 'a'}), eduTime({id: 'b', eventId: 'PP1163749'})]), {
    assetsDir: FIXTURES,
    mock: false,
  })
  assert.ok(errors.some(e => e.includes('carries 2 entries in content.json')), errors.join('; '))
})

test('content.json is the default — omitting the mock flag refuses a row', () => {
  const {errors} = validateDocument(docWith([eduTime()]), {assetsDir: FIXTURES})
  assert.ok(errors.some(e => e.includes('may carry rows in content.mock.json only')), errors.join('; '))
})

test('content.mock.json may carry rows, with the mock- prefix', () => {
  assert.deepEqual(errorsFor([eduTime({id: 'mock-edu-times-pp1163735'})]), [])
})

test('a row in content.mock.json without the mock- prefix is still an error', () => {
  assert.ok(errorsFor([eduTime({id: 'edu-times-pp1163735'})]).some(e => e.includes('must start with "mock-"')))
})

test('an id using the reserved sample- prefix is an error', () => {
  assert.ok(errorsFor([eduTime({id: `${SEED_ID_PREFIX}edu-times`})]).some(e => e.includes('reserved') && e.includes(SEED_ID_PREFIX)))
})

// --- edu scope only ------------------------------------------------------------

test('scopes must be exactly ["edu"]', () => {
  assert.deepEqual(EDU_EVENT_TIME_SCOPES, ['edu'])
  assert.deepEqual(errorsFor([eduTime({id: 'mock-a', scopes: ['edu']})]), [])
})

test('an entry claiming sxsw scope is an error, and says why', () => {
  // SXSW serves real dates and start times today. An overlay there is not filling a gap, it is
  // contradicting the schedule an attendee is standing in.
  const errors = errorsFor([eduTime({id: 'mock-a', scopes: ['sxsw']})])
  assert.ok(
    errors.some(e => e.includes('scopes must be exactly ["edu"]') && e.includes('overwrite real times')),
    errors.join('; '),
  )
})

test('an entry claiming both festivals is an error too', () => {
  assert.ok(errorsFor([eduTime({id: 'mock-a', scopes: ['edu', 'sxsw']})]).some(e => e.includes('scopes must be exactly ["edu"]')))
})

test('an empty or missing scopes array is still the shared error', () => {
  assert.ok(errorsFor([eduTime({id: 'mock-a', scopes: []})]).some(e => e.includes('scopes must be a non-empty array')))
  assert.ok(errorsFor([{...without('scopes'), id: 'mock-a'}]).some(e => e.includes('scopes must be a non-empty array')))
})

// --- the entry carries no identity ------------------------------------------------

test('an entry carrying the session name is an error, named as shadowing the feed', () => {
  const errors = errorsFor([eduTime({id: 'mock-a', name: 'Launch Startup Competition'})])
  assert.ok(
    errors.some(e => e.includes('must not carry "name"') && e.includes('the events feed owns')),
    errors.join('; '),
  )
})

test('every identity field is refused by name rather than as a generic typo', () => {
  for (const field of EVENT_IDENTITY_FIELDS) {
    const errors = errorsFor([eduTime({id: 'mock-a', [field]: 'x'})])
    assert.ok(errors.some(e => e.includes(`must not carry "${field}"`)), `${field}: ${errors.join('; ')}`)
    assert.ok(!errors.some(e => e.includes(`unknown field "${field}"`)), `${field} fell through to the generic error`)
  }
})

test('a venue is not this section\'s business — venueId is refused', () => {
  // The times are the gap. Venues are turned off in preview mode too, but that is a different
  // gap with a different owner, and overlaying both from one entry would make the fix to either
  // one a change to the other.
  assert.ok(errorsFor([eduTime({id: 'mock-a', venueId: 'V0230'})]).some(e => e.includes('must not carry "venueId"')))
})

// --- eventId: the API's id, not one authored here ------------------------------------

test('a real EDU event id is accepted — they look like OE47263 and PP1163735', () => {
  assert.deepEqual(errorsFor([eduTime({id: 'mock-a', eventId: 'OE47263'})]), [])
  assert.deepEqual(errorsFor([eduTime({id: 'mock-b', eventId: 'PP1163735'})]), [])
  assert.ok(EVENT_ID_PATTERN.test('OE47263'))
})

test('a malformed event id is an error', () => {
  assert.ok(errorsFor([eduTime({id: 'mock-a', eventId: 'OE 47263'})]).some(e => e.includes('eventId must be')))
  assert.ok(errorsFor([eduTime({id: 'mock-a', eventId: ''})]).some(e => e.includes('eventId must be')))
  assert.ok(errorsFor([{...without('eventId'), id: 'mock-a'}]).some(e => e.includes('eventId must be')))
})

test('one event gets one window per year, and a second is an error', () => {
  const errors = errorsFor([eduTime({id: 'mock-a'}), eduTime({id: 'mock-b', window: {date: '2027-03-14', from: '09:00', to: '10:00'}})])
  assert.ok(
    errors.some(e => e.includes('already has a 2027 entry') && e.includes('PP1163735')),
    errors.join('; '),
  )
})

test('the same event in two different years is fine', () => {
  const errors = errorsFor([
    eduTime({id: 'mock-a', year: 2026, window: {date: '2026-03-13', from: '09:00', to: '10:00'}}),
    eduTime({id: 'mock-b'}),
  ])
  assert.ok(!errors.some(e => e.includes('already has a')), errors.join('; '))
})

test('a duplicate entry id is an error', () => {
  const errors = errorsFor([eduTime({id: 'mock-a'}), eduTime({id: 'mock-a', eventId: 'PP1163749'})])
  assert.ok(errors.some(e => e.includes('duplicate id "mock-a" within eduEventTimes.entries')), errors.join('; '))
})

// --- the window: the document's one day-window shape --------------------------------

test('the window is the same {date, from, to} shape closures and routes use', () => {
  assert.deepEqual(errorsFor([eduTime({id: 'mock-a', window: {date: '2027-03-16', from: '08:00', to: '09:30'}})]), [])
})

test('a missing window is an error', () => {
  assert.ok(errorsFor([{...without('window'), id: 'mock-a'}]).some(e => e.includes('window must be a {date, from, to} object')))
  assert.ok(errorsFor([eduTime({id: 'mock-a', window: null})]).some(e => e.includes('window must be a {date, from, to} object')))
})

test('an ISO timestamp in the window is an error — the app reads it in festival time', () => {
  const errors = errorsFor([eduTime({id: 'mock-a', window: {date: '2027-03-13', from: '2027-03-13T09:30:00-05:00', to: '10:30'}})])
  assert.ok(errors.some(e => e.includes('not an ISO timestamp')), errors.join('; '))
})

test('a 12-hour time or an out-of-range hour is an error', () => {
  for (const from of ['9:30am', '24:00', '09:60', '930']) {
    assert.ok(errorsFor([eduTime({id: 'mock-a', window: {date: '2027-03-13', from, to: '18:00'}})]).some(e => e.includes('24-hour clock')), from)
  }
})

test('a date that is not a real calendar date is an error', () => {
  assert.ok(errorsFor([eduTime({id: 'mock-a', window: {date: '2027-02-31', from: '09:30', to: '10:30'}})]).some(e => e.includes('real calendar date')))
})

test('a window whose year does not match the entry is a hard error', () => {
  const errors = errorsFor([eduTime({id: 'mock-a', window: {date: '2026-03-13', from: '09:30', to: '10:30'}})])
  assert.ok(errors.some(e => e.includes("falls in 2026 but the session's year is 2027")), errors.join('; '))
})

test('an unknown field inside the window is an error', () => {
  assert.ok(
    errorsFor([eduTime({id: 'mock-a', window: {date: '2027-03-13', from: '09:30', to: '10:30', tz: 'CST'}})]).some(e =>
      e.includes('unknown field "tz"'),
    ),
  )
})

// --- end: after the start, or absent ----------------------------------------------

test('an absent end means no published end time', () => {
  assert.deepEqual(errorsFor([eduTime({id: 'mock-a', window: {date: '2027-03-13', from: '17:00'}})]), [])
  assert.deepEqual(errorsFor([eduTime({id: 'mock-b', window: {date: '2027-03-13', from: '17:00', to: null}})]), [])
})

test('an end before the start is an error — unlike a closure, a session may not cross midnight', () => {
  // A street closes overnight as a matter of routine, so `to <= from` is the normal case there.
  // A session that appears to end before it starts is a typo, and the 04:00 festival-day
  // rollover would put a silently-next-day end on a different day from its own start.
  const errors = errorsFor([eduTime({id: 'mock-a', window: {date: '2027-03-13', from: '18:00', to: '02:00'}})])
  assert.ok(errors.some(e => e.includes('must be after from') && e.includes('may not cross midnight')), errors.join('; '))
})

test('an end equal to the start is an error, not a 24-hour session', () => {
  assert.ok(errorsFor([eduTime({id: 'mock-a', window: {date: '2027-03-13', from: '09:30', to: '09:30'}})]).some(e => e.includes('must be after from')))
})

test('a closure may still cross midnight — the stricter rule is this section\'s alone', () => {
  const doc = {
    banners: {clubhouse: [], loggedOut: [], common: []},
    sponsors: {masterSponsors: [], majorSponsors: []},
    closures: {
      entries: [
        {
          id: 'congress-ave-10th-to-7th',
          name: 'Street Closure',
          extent: 'Congress Ave from W 10th to E 7th',
          year: 2027,
          scopes: ['sxsw'],
          path: [
            [30.2701, -97.742],
            [30.267, -97.7418],
          ],
          windows: [{date: '2027-03-16', from: '18:00', to: '02:00'}],
          updatedAt: '2027-03-12T09:41:00-05:00',
          description: null,
          order: 0,
        },
      ],
    },
  }
  assert.deepEqual(validateDocument(doc, {assetsDir: FIXTURES}).errors, [])
})

// --- year, updatedAt, order ---------------------------------------------------------

test('a missing required field is an error', () => {
  for (const [field, expected] of [
    ['id', 'id must be a non-empty string'],
    ['eventId', 'eventId must be a non-empty Chronos event id'],
    ['window', 'window must be a {date, from, to} object'],
    ['year', 'year must be a whole festival year'],
    ['scopes', 'scopes must be a non-empty array'],
    ['updatedAt', 'updatedAt must be an ISO-8601 timestamp'],
  ]) {
    const errors = errorsFor([{...without(field), ...(field === 'id' ? {} : {id: 'mock-a'})}])
    assert.ok(errors.some(e => e.includes(expected)), `${field}: ${errors.join('; ')}`)
  }
})

test('an updatedAt with no offset is an error', () => {
  assert.ok(errorsFor([eduTime({id: 'mock-a', updatedAt: '2026-12-30T11:00:00'})]).some(e => e.includes('explicit offset')))
})

test('order defaults to 0 — an absent order is fine, a non-numeric one is not', () => {
  assert.deepEqual(errorsFor([{...without('order'), id: 'mock-a'}]), [])
  assert.ok(errorsFor([eduTime({id: 'mock-a', order: 'first'})]).some(e => e.includes('order must be a finite number')))
})

test('an entry from an older year warns that it will not render', () => {
  const {warnings} = validateDocument(
    docWith([
      eduTime({id: 'mock-old', year: 2026, window: {date: '2026-03-13', from: '09:00', to: '10:00'}}),
      eduTime({id: 'mock-new', eventId: 'PP1163749', order: 1}),
    ]),
    {assetsDir: FIXTURES, mock: true},
  )
  assert.ok(warnings.some(w => w.includes('older than 2027')), warnings.join('; '))
})

// --- the warning that says out loud what this section is -------------------------------

test('any entry raises the preview-mode warning, so no run is quiet about it', () => {
  const {warnings} = validateDocument(docWith([eduTime({id: 'mock-a'})]), {assetsDir: FIXTURES, mock: true})
  assert.ok(
    warnings.some(w => w.includes('preview-mode testing aid') && w.includes('deleted once EDU serves real dates')),
    warnings.join('; '),
  )
})

test('an empty section raises no warning — there is nothing to delete yet', () => {
  const {warnings} = validateDocument(docWith([]), {assetsDir: FIXTURES, mock: true})
  assert.ok(!warnings.some(w => w.includes('preview-mode testing aid')), warnings.join('; '))
})

// --- what the validator deliberately cannot do ---------------------------------------

test('an event id naming no real session still validates — this document has no event list', () => {
  assert.deepEqual(errorsFor([eduTime({id: 'mock-a', eventId: 'OE99999'})]), [])
})

// --- multiple findings in one run -------------------------------------------------------

test('an entry with several problems reports all of them', () => {
  const errors = errorsFor([
    eduTime({id: 'Bad Id', eventId: 'OE 47263', scopes: ['sxsw'], window: {date: '2027-03-13', from: '18:00', to: '02:00'}, updatedAt: 'whenever'}),
  ])
  assert.ok(errors.length >= 5, errors.join('; '))
})
