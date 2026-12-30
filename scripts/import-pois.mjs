#!/usr/bin/env node
// Turns the POI spreadsheet SXSW fills in (templates/pois-template.csv, exported
// as CSV) into `pois.entries` in content.json, then validates the result.
//
// This exists because the alternative is someone hand-typing a few hundred JSON
// objects from a spreadsheet, and the two mistakes that invites -- a swapped
// latitude/longitude pair and a mistyped category key -- are exactly the two the
// validator can only catch *after* they have already been typed. Importing from
// the sheet itself removes the transcription step rather than checking it.
//
// Dry run by default: prints the JSON it would write and the validation result,
// and changes nothing. Pass --write to update content.json. That default is
// deliberate -- publish.yml runs on every push to main, so a bad write here is
// live within a minute, with no "are you sure" step anywhere after this one.
//
//   node scripts/import-pois.mjs path/to/filled.csv            # dry run
//   node scripts/import-pois.mjs path/to/filled.csv --write     # update content.json
//   node scripts/import-pois.mjs path/to/filled.csv --replace-year 2027
//
// Exits 1 on any error, 0 otherwise. Warnings never fail the run.

import {readFileSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {ID_PATTERN, MAX_POI_YEAR, MIN_POI_YEAR, POI_CATEGORIES, POI_SCOPES, SEED_ID_PREFIX, validateDocument} from './lib/rules.mjs'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The spreadsheet's columns, in the order the template writes them. The header row
 * is matched by name, not position, so SXSW can reorder or add columns without
 * breaking the import -- but every column named here must be present, because a
 * missing one is far more likely to be a truncated export than a deliberate choice.
 */
export const REQUIRED_COLUMNS = ['id', 'name', 'type', 'year', 'scopes', 'latitude', 'longitude']
export const OPTIONAL_COLUMNS = ['active_from', 'active_to', 'description', 'order', 'icon']

/**
 * Multi-value cells are separated by a semicolon, not a comma: a comma inside a CSV
 * cell has to be quoted, and a hand-made export is where that quoting goes wrong.
 * `ems;first_aid` survives a careless export; `"ems,first_aid"` does not.
 */
const MULTI_VALUE_SEPARATOR = ';'

/**
 * Example rows ship in `templates/pois-example-filled.csv` to show the shape. They
 * must never reach content.json: a plausible-looking "First Aid Station" at
 * coordinates nobody staffs is a safety defect, not a data-quality nit. `sample-`
 * is already a hard validation error in rules.mjs; this covers the teaching file's
 * own prefix too, which validation would otherwise happily accept.
 */
const EXAMPLE_ID_PREFIX = 'example-'

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/**
 * A small RFC 4180 reader: quoted fields, `""` for a literal quote inside one,
 * commas and newlines inside quotes, and either line ending. Not a general CSV
 * library -- it does only what a spreadsheet export produces, and fails loudly
 * rather than guessing on anything stranger.
 */
export function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  let i = 0

  // A BOM is what Excel writes by default and it would otherwise become part of
  // the first column's name, so the header lookup would miss `id` by one byte.
  if (text.charCodeAt(0) === 0xfeff) i = 1

  while (i < text.length) {
    const char = text[i]

    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
        i += 1
        continue
      }
      field += char
      i += 1
      continue
    }

    if (char === '"') {
      quoted = true
      i += 1
      continue
    }

    if (char === ',') {
      row.push(field)
      field = ''
      i += 1
      continue
    }

    if (char === '\r' || char === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      i += char === '\r' && text[i + 1] === '\n' ? 2 : 1
      continue
    }

    field += char
    i += 1
  }

  if (quoted) throw new Error('unterminated quoted field -- a cell opens with " and never closes it')

  // A file ending in a newline has already pushed its last row; one that does not
  // still has a row in hand.
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  // Drop blank lines, which a spreadsheet export leaves at the end and in the
  // middle when a user deletes a row's contents without deleting the row.
  return rows.filter(r => r.some(cell => cell.trim() !== ''))
}

// ---------------------------------------------------------------------------
// Timestamps
// ---------------------------------------------------------------------------

/** The day of the month of the `n`th Sunday of `monthIndex` (0-based month). */
function nthSundayOfMonth(year, monthIndex, n) {
  const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1))
  const firstSunday = 1 + ((7 - firstOfMonth.getUTCDay()) % 7)
  return firstSunday + (n - 1) * 7
}

/**
 * Austin's UTC offset for a given *local* date and time: `-05:00` (CDT) during US
 * daylight saving, `-06:00` (CST) outside it. DST runs from 02:00 on the second
 * Sunday in March to 02:00 on the first Sunday in November.
 *
 * Computed rather than hardcoded because the boundary moves each year and SXSW
 * sits within a week of it: in 2027 DST begins on March 14 and the festival starts
 * on March 15, so a hardcoded `-06:00` would put every timestamp an hour out, and
 * a hardcoded `-05:00` would break the moment a row is dated before the 14th.
 */
export function austinOffsetFor(year, month, day, hour) {
  const dstStartDay = nthSundayOfMonth(year, 2, 2)
  const dstEndDay = nthSundayOfMonth(year, 10, 1)

  const afterStart = month > 3 || (month === 3 && (day > dstStartDay || (day === dstStartDay && hour >= 2)))
  const beforeEnd = month < 11 || (month === 11 && (day < dstEndDay || (day === dstEndDay && hour < 2)))

  return afterStart && beforeEnd ? '-05:00' : '-06:00'
}

const ISO_WITH_OFFSET = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?([+-]\d{2}:\d{2}|Z)$/
const SPREADSHEET_LOCAL = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/

/**
 * Accepts either a full ISO timestamp with an explicit offset (passed through
 * untouched) or the bare local form a spreadsheet produces, `2027-03-15 18:00`,
 * which gets Austin's offset attached for that date.
 *
 * Nothing else is accepted, and in particular `3/15/2027 6:00 PM` is rejected by
 * name rather than parsed: `Date` would read it in the machine's own zone and in
 * the US month/day order, so an import run on a European laptop would silently
 * produce different timestamps than the same sheet imported in Austin.
 */
export function normalizeTimestamp(raw, label, errors) {
  const value = raw.trim()
  if (value === '') return null

  if (ISO_WITH_OFFSET.test(value)) return value

  const local = SPREADSHEET_LOCAL.exec(value)
  if (!local) {
    errors.push(
      `${label}: "${value}" is not a timestamp this importer accepts. Write either a full ISO timestamp with its offset ` +
        `("2027-03-15T18:00:00-05:00") or the plain local form ("2027-03-15 18:00"), which gets Austin's offset added for you. ` +
        `A format like "3/15/2027 6:00 PM" is refused on purpose: it is read differently depending on the machine running the import.`,
    )
    return null
  }

  const [, y, m, d, h, min, sec] = local
  const year = Number(y)
  const month = Number(m)
  const day = Number(d)
  const hour = Number(h)

  // A real calendar date, checked by round-trip: Date.UTC rolls 2027-02-31 forward
  // to March 3 rather than rejecting it, so comparing the parts back is the only
  // way to catch a day that does not exist.
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    errors.push(`${label}: "${value}" is not a real calendar date`)
    return null
  }

  if (hour > 23 || Number(min) > 59 || (sec !== undefined && Number(sec) > 59)) {
    errors.push(`${label}: "${value}" has an out-of-range time`)
    return null
  }

  const pad = n => String(n).padStart(2, '0')
  const offset = austinOffsetFor(year, month, day, hour)
  return `${y}-${pad(month)}-${pad(day)}T${pad(hour)}:${min}:${sec ?? '00'}${offset}`
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

/**
 * A stable id derived from the name and first category, for a row that left the
 * `id` cell blank. Derived ids are a convenience for a first import, not a
 * substitute for filling the column: the app keys on `id` to recognise the same
 * place between publishes, so renaming a place silently changes its derived id
 * and the app treats it as a different pin. The importer warns about every one it
 * derives, for exactly that reason.
 */
export function deriveId(name, category, taken) {
  const base =
    `${name} ${category}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'poi'

  if (!taken.has(base)) return base

  let n = 2
  while (taken.has(`${base}-${n}`)) n += 1
  return `${base}-${n}`
}

function cell(row, header, name) {
  const index = header.indexOf(name)
  return index === -1 ? '' : (row[index] ?? '')
}

function parseNumber(raw, label, field, errors) {
  const value = raw.trim()
  if (value === '') {
    errors.push(`${label}: ${field} is empty -- every POI needs a position`)
    return null
  }
  // Reject a thousands separator or a stray degree sign rather than letting
  // Number() turn "30.26 " into 30.26 and "30,26" into NaN with no explanation.
  if (!/^-?\d+(\.\d+)?$/.test(value)) {
    errors.push(`${label}: ${field} "${value}" is not a plain decimal number (write 30.2641, not 30,2641 or 30.2641°N)`)
    return null
  }
  return Number(value)
}

export function rowToEntry(row, header, index, taken, errors, warnings) {
  const label = `row ${index + 2}` // +2: one for the header, one for 1-based counting
  const name = cell(row, header, 'name').trim()
  const named = name === '' ? label : `${label} ("${name}")`

  if (name === '') errors.push(`${label}: name is empty`)

  const categories = cell(row, header, 'type')
    .split(MULTI_VALUE_SEPARATOR)
    .map(c => c.trim().toLowerCase())
    .filter(c => c !== '')

  if (categories.length === 0) {
    errors.push(`${named}: type is empty -- use one or more of: ${POI_CATEGORIES.join(', ')}`)
  }
  for (const category of categories) {
    if (!POI_CATEGORIES.includes(category)) {
      errors.push(`${named}: "${category}" is not a known type. Known types: ${POI_CATEGORIES.join(', ')}`)
    }
  }

  const scopes = cell(row, header, 'scopes')
    .split(MULTI_VALUE_SEPARATOR)
    .map(s => s.trim().toLowerCase())
    .filter(s => s !== '')

  if (scopes.length === 0) {
    errors.push(`${named}: scopes is empty -- write sxsw, edu, or "sxsw;edu" for a place serving both. There is no default.`)
  }
  for (const scope of scopes) {
    if (!POI_SCOPES.includes(scope)) errors.push(`${named}: "${scope}" is not a known scope (${POI_SCOPES.join(', ')})`)
  }

  const yearRaw = cell(row, header, 'year').trim()
  let year = null
  if (yearRaw === '') {
    errors.push(`${named}: year is empty -- layers reset annually, so every row says which festival year it belongs to`)
  } else if (!/^\d{4}$/.test(yearRaw)) {
    errors.push(`${named}: year "${yearRaw}" is not a four-digit year`)
  } else {
    year = Number(yearRaw)
    if (year < MIN_POI_YEAR || year > MAX_POI_YEAR) errors.push(`${named}: year ${year} is outside ${MIN_POI_YEAR}..${MAX_POI_YEAR}`)
  }

  const latitude = parseNumber(cell(row, header, 'latitude'), named, 'latitude', errors)
  const longitude = parseNumber(cell(row, header, 'longitude'), named, 'longitude', errors)

  const activeFrom = normalizeTimestamp(cell(row, header, 'active_from'), `${named}: active_from`, errors)
  const activeTo = normalizeTimestamp(cell(row, header, 'active_to'), `${named}: active_to`, errors)

  const orderRaw = cell(row, header, 'order').trim()
  let order = 0
  if (orderRaw !== '') {
    if (!/^-?\d+$/.test(orderRaw)) errors.push(`${named}: order "${orderRaw}" is not a whole number`)
    else order = Number(orderRaw)
  }

  const iconRaw = cell(row, header, 'icon').trim()
  const descriptionRaw = cell(row, header, 'description').trim()

  let id = cell(row, header, 'id').trim().toLowerCase()
  if (id === '') {
    id = deriveId(name, categories[0] ?? 'poi', taken)
    warnings.push(`${named}: no id given, derived "${id}". Paste it back into the sheet -- a derived id changes if the name changes.`)
  } else if (!ID_PATTERN.test(id)) {
    errors.push(`${named}: id "${id}" must be lowercase letters, numbers and hyphens only`)
  }

  if (taken.has(id)) errors.push(`${named}: duplicate id "${id}" -- ids must be unique across the sheet`)
  taken.add(id)

  return {
    id,
    name,
    categories,
    year,
    scopes,
    latitude,
    longitude,
    activeFrom,
    activeTo,
    iconUrl: iconRaw === '' ? null : iconRaw,
    description: descriptionRaw === '' ? null : descriptionRaw,
    order,
  }
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export function importPois(csvText, {allowExampleIds = false} = {}) {
  const errors = []
  const warnings = []

  let rows
  try {
    rows = parseCsv(csvText)
  } catch (error) {
    return {entries: [], errors: [`could not read the CSV: ${error.message}`], warnings}
  }

  if (rows.length === 0) return {entries: [], errors: ['the CSV is empty -- no header row'], warnings}

  const header = rows[0].map(h => h.trim().toLowerCase())
  const missing = REQUIRED_COLUMNS.filter(c => !header.includes(c))
  if (missing.length > 0) {
    return {
      entries: [],
      errors: [`the CSV is missing required column(s): ${missing.join(', ')}. Expected header: ${[...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS].join(',')}`],
      warnings,
    }
  }

  const unknown = header.filter(c => !REQUIRED_COLUMNS.includes(c) && !OPTIONAL_COLUMNS.includes(c))
  for (const column of unknown) warnings.push(`unknown column "${column}" ignored`)

  if (rows.length === 1) warnings.push('the CSV has a header but no rows -- nothing to import')

  const taken = new Set()
  const entries = rows.slice(1).map((row, i) => rowToEntry(row, header, i, taken, errors, warnings))

  for (const entry of entries) {
    if (entry.id.startsWith(SEED_ID_PREFIX)) {
      errors.push(`"${entry.id}": an id starting with "${SEED_ID_PREFIX}" is reserved for seed data and must never be published`)
    }
    if (!allowExampleIds && entry.id.startsWith(EXAMPLE_ID_PREFIX)) {
      errors.push(
        `"${entry.id}": this is a row from templates/pois-example-filled.csv, not real data. ` +
          `Delete the example rows and enter the real ones, or pass --allow-example-ids if you are deliberately testing the importer.`,
      )
    }
  }

  // `activeTo` after `activeFrom` is checked here as well as in rules.mjs so the
  // message can name the spreadsheet row rather than an array index.
  for (const [i, entry] of entries.entries()) {
    if (entry.activeFrom && entry.activeTo && Date.parse(entry.activeTo) <= Date.parse(entry.activeFrom)) {
      errors.push(`row ${i + 2} ("${entry.name}"): active_to is not after active_from`)
    }
  }

  return {entries, errors, warnings}
}

function main() {
  const args = process.argv.slice(2)
  const csvPath = args.find(a => !a.startsWith('--'))
  const write = args.includes('--write')
  const allowExampleIds = args.includes('--allow-example-ids')
  const replaceYearArg = args.indexOf('--replace-year')
  const replaceYear = replaceYearArg === -1 ? null : Number(args[replaceYearArg + 1])

  if (!csvPath) {
    console.error('usage: node scripts/import-pois.mjs <filled.csv> [--write] [--replace-year <year>] [--allow-example-ids]')
    process.exit(1)
  }

  let csvText
  try {
    csvText = readFileSync(csvPath, 'utf8')
  } catch (error) {
    console.error(`could not read ${csvPath}: ${error.message}`)
    process.exit(1)
  }

  const {entries, errors, warnings} = importPois(csvText, {allowExampleIds})

  const contentPath = join(REPO_ROOT, 'content.json')
  const doc = JSON.parse(readFileSync(contentPath, 'utf8'))
  const existing = doc.pois?.entries ?? []

  // --replace-year swaps out one year's rows and leaves every other year alone,
  // which is what loading a new season's sheet means. Without it the import is a
  // straight replacement of the whole list, so re-importing a partial sheet would
  // quietly drop the rows it does not mention.
  const kept = replaceYear === null ? [] : existing.filter(e => e.year !== replaceYear)
  if (replaceYear !== null && !Number.isInteger(replaceYear)) {
    console.error('--replace-year needs a four-digit year')
    process.exit(1)
  }

  const merged = [...kept, ...entries]
  const next = {...doc, pois: {...doc.pois, entries: merged}}

  const validation = validateDocument(next, {assetsDir: join(REPO_ROOT, 'images-staging')})
  const allErrors = [...errors, ...validation.errors]
  const allWarnings = [...warnings, ...validation.warnings]

  if (allWarnings.length > 0) {
    console.log(`${allWarnings.length} warning(s):`)
    for (const warning of allWarnings) console.log(`  - ${warning}`)
  }

  if (allErrors.length > 0) {
    console.error(`${allErrors.length} error(s):`)
    for (const error of allErrors) console.error(`  - ${error}`)
    console.error('\nnothing was written')
    process.exit(1)
  }

  console.log(`${entries.length} row(s) read from ${csvPath}; pois.entries would hold ${merged.length}`)

  if (!write) {
    console.log('\ndry run -- pass --write to update content.json. The JSON it would write:\n')
    console.log(JSON.stringify({pois: {entries: merged}}, null, 2))
    return
  }

  writeFileSync(contentPath, `${JSON.stringify(next, null, 2)}\n`)
  console.log(`wrote ${contentPath}`)
  console.log('Remember: pushing this to main publishes it immediately (publish.yml). Check the rows first.')
}

if (import.meta.url === `file://${process.argv[1]}`) main()
