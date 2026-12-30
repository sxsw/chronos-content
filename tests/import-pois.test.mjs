import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {austinOffsetFor, deriveId, importPois, normalizeTimestamp, OPTIONAL_COLUMNS, parseCsv, REQUIRED_COLUMNS} from '../scripts/import-pois.mjs'

const TESTS_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(TESTS_DIR, '..')
const TEMPLATES = join(REPO_ROOT, 'templates')

const HEADER = [...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS].join(',')

/** One valid row, as a CSV body under {@link HEADER}. */
function csv(...rows) {
  return [HEADER, ...rows].join('\n')
}

const VALID_ROW = 'info-desk-acc,Information Desk,info_desk,2027,sxsw,30.2635,-97.7395,,,,0,'

// ---------------------------------------------------------------------------
// parseCsv
// ---------------------------------------------------------------------------

test('parseCsv reads a quoted cell containing a comma as one field', () => {
  const rows = parseCsv('a,b\n1,"two, three"\n')
  assert.deepEqual(rows, [
    ['a', 'b'],
    ['1', 'two, three'],
  ])
})

test('parseCsv reads a doubled quote as a literal quote', () => {
  const rows = parseCsv('a\n"she said ""hi"""\n')
  assert.deepEqual(rows[1], ['she said "hi"'])
})

test('parseCsv handles a quoted newline inside a cell', () => {
  const rows = parseCsv('a,b\n1,"line one\nline two"\n')
  assert.equal(rows.length, 2)
  assert.equal(rows[1][1], 'line one\nline two')
})

test('parseCsv accepts CRLF line endings', () => {
  const rows = parseCsv('a,b\r\n1,2\r\n')
  assert.deepEqual(rows, [
    ['a', 'b'],
    ['1', '2'],
  ])
})

test('parseCsv strips the BOM Excel writes, so the first column name still matches', () => {
  const rows = parseCsv('﻿id,name\nx,y\n')
  assert.equal(rows[0][0], 'id')
})

test('parseCsv drops blank rows left behind by a spreadsheet export', () => {
  const rows = parseCsv('a,b\n1,2\n,\n\n3,4\n')
  assert.deepEqual(rows, [
    ['a', 'b'],
    ['1', '2'],
    ['3', '4'],
  ])
})

test('parseCsv reads a final row with no trailing newline', () => {
  const rows = parseCsv('a,b\n1,2')
  assert.deepEqual(rows[1], ['1', '2'])
})

test('parseCsv refuses an unterminated quoted field rather than guessing', () => {
  assert.throws(() => parseCsv('a\n"never closed\n'), /unterminated quoted field/)
})

// ---------------------------------------------------------------------------
// Austin's offset
// ---------------------------------------------------------------------------

test('austinOffsetFor returns CST before the second Sunday in March', () => {
  // DST begins 2027-03-14. The 13th is still CST.
  assert.equal(austinOffsetFor(2027, 3, 13, 12), '-06:00')
})

test('austinOffsetFor switches to CDT at 02:00 on the second Sunday in March', () => {
  assert.equal(austinOffsetFor(2027, 3, 14, 1), '-06:00')
  assert.equal(austinOffsetFor(2027, 3, 14, 2), '-05:00')
})

test('austinOffsetFor returns CDT across the 2027 festival week', () => {
  // The whole reason this is computed and not hardcoded: SXSW 2027 starts on the
  // 15th, one day after the DST boundary.
  for (const day of [15, 16, 17, 18, 19, 20, 21, 22]) {
    assert.equal(austinOffsetFor(2027, 3, day, 18), '-05:00', `March ${day}`)
  }
})

test('austinOffsetFor returns CST again after the first Sunday in November', () => {
  // DST ends 2027-11-07.
  assert.equal(austinOffsetFor(2027, 11, 6, 12), '-05:00')
  assert.equal(austinOffsetFor(2027, 11, 7, 3), '-06:00')
  assert.equal(austinOffsetFor(2027, 12, 1, 12), '-06:00')
})

test('austinOffsetFor tracks the boundary moving between years', () => {
  // 2026: second Sunday is March 8. 2028: March 12.
  assert.equal(austinOffsetFor(2026, 3, 9, 12), '-05:00')
  assert.equal(austinOffsetFor(2028, 3, 9, 12), '-06:00')
})

// ---------------------------------------------------------------------------
// normalizeTimestamp
// ---------------------------------------------------------------------------

test('normalizeTimestamp passes a full ISO timestamp through untouched', () => {
  const errors = []
  assert.equal(normalizeTimestamp('2027-03-15T18:00:00-05:00', 'row 2', errors), '2027-03-15T18:00:00-05:00')
  assert.deepEqual(errors, [])
})

test('normalizeTimestamp attaches Austin offset to the plain form a spreadsheet writes', () => {
  const errors = []
  assert.equal(normalizeTimestamp('2027-03-15 18:00', 'row 2', errors), '2027-03-15T18:00:00-05:00')
  assert.deepEqual(errors, [])
})

test('normalizeTimestamp returns null for an empty cell, which means always on', () => {
  const errors = []
  assert.equal(normalizeTimestamp('   ', 'row 2', errors), null)
  assert.deepEqual(errors, [])
})

test('normalizeTimestamp refuses a US-style date rather than parsing it', () => {
  // Date would read this in the machine's own zone and month/day order, so the
  // same sheet would import differently in Austin and in Europe.
  const errors = []
  normalizeTimestamp('3/15/2027 6:00 PM', 'row 2', errors)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /not a timestamp this importer accepts/)
})

test('normalizeTimestamp rejects a date that does not exist instead of rolling it forward', () => {
  const errors = []
  normalizeTimestamp('2027-02-29 10:00', 'row 2', errors)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /not a real calendar date/)
})

// ---------------------------------------------------------------------------
// deriveId
// ---------------------------------------------------------------------------

test('deriveId slugifies the name and category', () => {
  assert.equal(deriveId('First Aid & EMS Station', 'first_aid', new Set()), 'first-aid-ems-station-first-aid')
})

test('deriveId disambiguates against ids already taken', () => {
  const taken = new Set(['food-court-food', 'food-court-food-2'])
  assert.equal(deriveId('Food Court', 'food', taken), 'food-court-food-3')
})

test('deriveId falls back to a usable slug when the name has no usable characters', () => {
  assert.equal(deriveId('!!!', '', new Set()), 'poi')
})

// ---------------------------------------------------------------------------
// importPois
// ---------------------------------------------------------------------------

test('importPois turns a valid row into a POI entry', () => {
  const {entries, errors} = importPois(csv(VALID_ROW))
  assert.deepEqual(errors, [])
  assert.equal(entries.length, 1)
  assert.deepEqual(entries[0], {
    id: 'info-desk-acc',
    name: 'Information Desk',
    categories: ['info_desk'],
    year: 2027,
    scopes: ['sxsw'],
    latitude: 30.2635,
    longitude: -97.7395,
    activeFrom: null,
    activeTo: null,
    iconUrl: null,
    description: null,
    order: 0,
  })
})

test('importPois reads a semicolon-separated type as multiple categories', () => {
  const {entries, errors} = importPois(csv('fa,First Aid,first_aid;ems,2027,sxsw;edu,30.263,-97.739,,,,0,'))
  assert.deepEqual(errors, [])
  assert.deepEqual(entries[0].categories, ['first_aid', 'ems'])
  assert.deepEqual(entries[0].scopes, ['sxsw', 'edu'])
})

test('importPois names an unknown type and lists the valid ones', () => {
  const {errors} = importPois(csv('x,Food Truck,food_truck,2027,sxsw,30.263,-97.739,,,,0,'))
  assert.equal(errors.length, 1)
  assert.match(errors[0], /"food_truck" is not a known type/)
  assert.match(errors[0], /street_closure/)
})

test('importPois requires a scope, with no default', () => {
  const {errors} = importPois(csv('x,Info,info_desk,2027,,30.263,-97.739,,,,0,'))
  assert.equal(errors.length, 1)
  assert.match(errors[0], /scopes is empty/)
})

test('importPois refuses a coordinate that is not a plain decimal', () => {
  const {errors} = importPois(csv('x,Info,info_desk,2027,sxsw,"30,2635",-97.7395,,,,0,'))
  assert.equal(errors.length, 1)
  assert.match(errors[0], /not a plain decimal number/)
})

test('importPois reports the spreadsheet row number, not an array index', () => {
  const {errors} = importPois(csv(VALID_ROW, 'y,,info_desk,2027,sxsw,30.263,-97.739,,,,0,'))
  assert.equal(errors.length, 1)
  // Second data row is row 3 of the file: header is row 1.
  assert.match(errors[0], /^row 3:/)
})

test('importPois rejects a duplicate id', () => {
  const {errors} = importPois(csv(VALID_ROW, VALID_ROW))
  assert.ok(errors.some(e => /duplicate id "info-desk-acc"/.test(e)))
})

test('importPois derives a blank id and warns, so it can be pasted back', () => {
  const {entries, errors, warnings} = importPois(csv(',Information Desk,info_desk,2027,sxsw,30.2635,-97.7395,,,,0,'))
  assert.deepEqual(errors, [])
  assert.equal(entries[0].id, 'information-desk-info-desk')
  assert.ok(warnings.some(w => /derived "information-desk-info-desk"/.test(w)))
})

test('importPois refuses a sample- id, which must never be published', () => {
  const {errors} = importPois(csv('sample-food,Food Court,food,2027,sxsw,30.264,-97.739,,,,0,'))
  assert.ok(errors.some(e => /reserved for seed data/.test(e)))
})

test('importPois refuses the example rows by default', () => {
  const {errors} = importPois(csv('example-food-court-acc,Food Court,food,2027,sxsw,30.264,-97.739,,,,0,'))
  assert.ok(errors.some(e => /not real data/.test(e)))
})

test('importPois accepts example rows only when explicitly allowed', () => {
  const {errors} = importPois(csv('example-food-court-acc,Food Court,food,2027,sxsw,30.264,-97.739,,,,0,'), {allowExampleIds: true})
  assert.deepEqual(errors, [])
})

test('importPois requires active_to to be after active_from', () => {
  const row = 'c,Closure,street_closure,2027,sxsw,30.267,-97.739,2027-03-16 20:00,2027-03-16 18:00,,0,'
  const {errors} = importPois(csv(row))
  assert.ok(errors.some(e => /active_to is not after active_from/.test(e)))
})

test('importPois names every missing required column at once', () => {
  const {errors} = importPois('id,name\nx,y\n')
  assert.equal(errors.length, 1)
  assert.match(errors[0], /missing required column\(s\): type, year, scopes, latitude, longitude/)
})

test('importPois warns about an unknown column instead of failing', () => {
  const {errors, warnings} = importPois(`${HEADER},notes\n${VALID_ROW},some note\n`)
  assert.deepEqual(errors, [])
  assert.ok(warnings.some(w => /unknown column "notes" ignored/.test(w)))
})

test('importPois reports a header with no rows as a warning, not an error', () => {
  const {entries, errors, warnings} = importPois(`${HEADER}\n`)
  assert.deepEqual(errors, [])
  assert.deepEqual(entries, [])
  assert.ok(warnings.some(w => /no rows/.test(w)))
})

// ---------------------------------------------------------------------------
// The shipped templates
// ---------------------------------------------------------------------------

test('the blank template carries exactly the documented header and no rows', () => {
  const text = readFileSync(join(TEMPLATES, 'pois-template.csv'), 'utf8')
  const rows = parseCsv(text)
  assert.equal(rows.length, 1, 'the blank template must not ship any data rows')
  assert.deepEqual(rows[0], [...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS])
})

test('the worked example imports clean, and covers every display group', () => {
  const text = readFileSync(join(TEMPLATES, 'pois-example-filled.csv'), 'utf8')
  const {entries, errors} = importPois(text, {allowExampleIds: true})
  assert.deepEqual(errors, [])

  // The example exists to show SXSW what each layer looks like, so it is only
  // doing its job if there is at least one row per display group.
  const categories = new Set(entries.flatMap(e => e.categories))
  for (const group of ['food', 'info_desk', 'restroom', 'first_aid', 'street_closure']) {
    assert.ok(categories.has(group), `the worked example should include a ${group} row`)
  }
  assert.ok(
    entries.some(e => e.categories.length > 1),
    'the worked example should show a row in more than one category',
  )
  assert.ok(
    entries.some(e => e.scopes.includes('sxsw') && e.scopes.includes('edu')),
    'the worked example should show a row serving both festivals',
  )
  assert.ok(
    entries.some(e => e.activeFrom !== null && e.activeTo !== null),
    'the worked example should show a time-windowed row',
  )
})

test('every row in the worked example uses the example- prefix, so none can be published by accident', () => {
  const text = readFileSync(join(TEMPLATES, 'pois-example-filled.csv'), 'utf8')
  const {entries} = importPois(text, {allowExampleIds: true})
  for (const entry of entries) {
    assert.ok(entry.id.startsWith('example-'), `${entry.id} should start with example-`)
  }
})
