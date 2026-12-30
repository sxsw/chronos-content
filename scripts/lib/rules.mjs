// Shared validation rules for the dashboard content document.
// Used by both scripts/validate.mjs (fail-the-run checks) and
// scripts/preview-template.mjs (render-time badges), so the two can never
// disagree about what is wrong with a given document.

import {readFileSync, existsSync, readdirSync} from 'node:fs'
import {join} from 'node:path'

export const ID_PATTERN = /^[a-z0-9-]+$/
export const HEX_COLOR_PATTERN = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i
export const HTTPS_URL_PATTERN = /^https:\/\/\S+$/i
export const ASSET_PATTERN = /^asset:(.+)$/
export const CTA_ALLOWLIST = ['https://schedule.sxsw.com']
export const ALLOWED_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp']
export const MAX_IMAGE_BYTES = 1024 * 1024

const MAGIC_BYTES = {
  png: [0x89, 0x50, 0x4e, 0x47],
  jpeg: [0xff, 0xd8, 0xff],
  webp: [0x52, 0x49, 0x46, 0x46], // followed by WEBP at offset 8, checked separately
}

/** `(order, id)` tiebreak, mirrored from chronos-mobile's `byOrderThenId`. */
export function byOrderThenId(a, b) {
  return a.order !== b.order ? a.order - b.order : a.id.localeCompare(b.id)
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sniffImageType(bytes) {
  if (bytes.length >= 4 && MAGIC_BYTES.png.every((byte, i) => bytes[i] === byte)) return 'png'
  if (bytes.length >= 3 && MAGIC_BYTES.jpeg.every((byte, i) => bytes[i] === byte)) return 'jpeg'
  if (
    bytes.length >= 12 &&
    MAGIC_BYTES.webp.every((byte, i) => bytes[i] === byte) &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp'
  }
  return null
}

/**
 * Validates one `asset:<filename>` reference against `images-staging/`.
 * Returns `{ok: true, type}` or `{ok: false, error}`. Does not throw.
 */
export function checkAsset(filename, assetsDir) {
  const path = join(assetsDir, filename)
  if (!existsSync(path)) {
    return {ok: false, error: `asset "${filename}" does not exist in images-staging/`}
  }

  const bytes = readFileSync(path)
  if (bytes.length > MAX_IMAGE_BYTES) {
    return {ok: false, error: `asset "${filename}" is ${bytes.length} bytes, over the ${MAX_IMAGE_BYTES} byte cap`}
  }

  const sniffed = sniffImageType(bytes)
  if (sniffed === null) {
    return {ok: false, error: `asset "${filename}" is not a recognizable PNG, JPEG or WebP (magic bytes did not match)`}
  }

  const ext = filename.split('.').pop()?.toLowerCase()
  if (!ALLOWED_IMAGE_EXTENSIONS.includes(ext ?? '')) {
    return {ok: false, error: `asset "${filename}" has an unsupported extension (allowed: ${ALLOWED_IMAGE_EXTENSIONS.join(', ')})`}
  }

  return {ok: true, type: sniffed, bytes}
}

function isValidImageRef(value, assetsDir, filename, errors, fieldName) {
  if (value === null) return
  if (typeof value !== 'string') {
    errors.push(`${fieldName} must be a string or null`)
    return
  }
  const assetMatch = ASSET_PATTERN.exec(value)
  if (assetMatch) {
    const result = checkAsset(assetMatch[1], assetsDir)
    if (!result.ok) errors.push(`${filename}: ${result.error}`)
    return
  }
  if (!HTTPS_URL_PATTERN.test(value)) {
    errors.push(`${filename}: ${fieldName} must be null, "asset:<filename>", or an https:// URL`)
  }
}

function isValidUrl(value, filename, fieldName, errors) {
  if (value === null) return
  if (typeof value !== 'string' || !HTTPS_URL_PATTERN.test(value)) {
    errors.push(`${filename}: ${fieldName} must be null or an https:// URL`)
  }
}

const BANNER_FIELDS = ['id', 'title', 'description', 'backgroundColor', 'imageUrl', 'ctaUrl', 'order']
const SPONSOR_FIELDS = ['id', 'name', 'logoUrl', 'linkUrl', 'order', 'badges']

// Mirrors profile-badge.ts's BADGE_TYPE_BY_NAME on the mobile side, exactly —
// dashboard editors write these names. Unlike the app's lenient coercion,
// an unrecognized name here is a hard validation error (authoring surface).
export const RECOGNIZED_BADGE_NAMES = ['platinum', 'edu', 'innovation', 'film & tv', 'film', 'music']

// ---------------------------------------------------------------------------
// Map POI layers (`pois`)
// ---------------------------------------------------------------------------

/**
 * Stable machine keys, never display labels. The app maps a key to an icon and a
 * colour; the `name` beside it is free to change without the app caring. Safety is
 * four keys rather than one `safety`, because SCHED-4715 lists EMS, first aid,
 * police and accessibility desks separately and an accessibility desk is not an
 * emergency service — the app can still group all four under one "Safety" toggle
 * from {@link POI_CATEGORY_GROUPS}, which is a display concern, whereas collapsing
 * them here would throw away a distinction the spreadsheet cannot get back.
 *
 * `accessibility_desk` and `accessible_entrance` are both kept, and are not the same
 * thing: a desk is a staffed service point, an entrance is a door in a building. An
 * attendee in a wheelchair needs the door, not the desk, and they are different pins
 * in different places on the map — checked against SCHED-4903 (Maps — Icons and
 * Markers), whose delivered icon set needs both.
 */
export const POI_CATEGORIES = [
  'food',
  'info_desk',
  'registration',
  'restroom',
  'atm',
  'lost_found',
  'ems',
  'first_aid',
  'police',
  'accessibility_desk',
  'accessible_entrance',
  'safety_hazard',
  'street_closure',
]

/**
 * Only the categories chronos-content actually owns data for (Brandon Sammons, the
 * data owner, on SCHED-4711, 16 Dec): Food, Info, Safety and Closures, from a
 * hand-filled spreadsheet of name/type/lat/long — widened to cover every pin
 * SCHED-4903's delivered icon set needs. `merch` and `shuttle_stop` are
 * deliberately not here, and should not be added back: SXSW routes Merch (and
 * Activations) through the schedule API's `event_type` field, and Shuttles through
 * a separate API Brandon marked "TBD". Carrying either here would invite two
 * sources for one pin with no rule for which wins.
 */
export const POI_CATEGORY_GROUPS = {
  food: ['food'],
  info: ['info_desk', 'registration', 'lost_found'],
  amenities: ['restroom', 'atm'],
  safety: ['ems', 'first_aid', 'police', 'accessibility_desk', 'accessible_entrance', 'safety_hazard'],
  closures: ['street_closure'],
}

/** A festival can be SXSW or SXSW EDU; the mobile venue feed carries nothing to tell them apart. */
export const POI_SCOPES = ['sxsw', 'edu']

/**
 * Austin, generously. Every layer in this contract is a downtown Austin festival
 * footprint, so anything outside this box is a typo — and because Austin's latitude
 * (about 30.26) is a plausible-looking longitude, a `latitude`/`longitude` pair with
 * the two fields swapped always lands outside it.
 */
export const AUSTIN_BOUNDS = {minLon: -98.1, maxLon: -97.3, minLat: 30.0, maxLat: 30.6}

/**
 * ISO-8601 with an explicit offset (`-05:00`, `-06:00` or `Z`). A bare local time would
 * be read in the device's zone. Captures the literal year/month/day digits so callers
 * can check the calendar date is real and compare the *written* year — not one shifted
 * by the timestamp's own offset — against the entry's `year`.
 */
export const ISO_OFFSET_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?([+-]\d{2}:\d{2}|Z)$/

const POI_FIELDS = ['id', 'name', 'categories', 'year', 'scopes', 'latitude', 'longitude', 'activeFrom', 'activeTo', 'iconUrl', 'description', 'order']

export const MIN_POI_YEAR = 2000
export const MAX_POI_YEAR = 2100

/**
 * The prefix every placeholder/seed POI id uses. Reserved: an id starting with this
 * is a hard error, so seed data cannot come back into the published document by
 * copy-paste. Test fixtures with example rows must use a different prefix.
 */
export const SEED_ID_PREFIX = 'sample-'

/**
 * The prefix every invented row in `content.mock.json` uses, and the fence that keeps
 * mock data out of production. Three prefixes, three different rules, deliberately:
 *
 * - `sample-` — a hard error in **both** documents (seed rows belong in a fixture).
 * - `mock-`   — **required** on every POI and closure in `content.mock.json`, and a
 *               hard **error** in `content.json`.
 * - `example-` — refused by `scripts/import-pois.mjs` (the worked CSV's own prefix).
 *
 * The asymmetry is the point. The `qa` and `production` GitHub environments in
 * chronos-mobile both read `content.json` from the same gh-pages URL, and publish.yml
 * runs on every push to `main`, so a mock "First Aid Station" merged into
 * `content.json` is live on a production map within a minute. A prefix rule enforced
 * by the validator — in both directions — is what makes that unrepeatable, rather than
 * a convention someone has to remember while copy-pasting between two similar files.
 *
 * Banners and sponsors are deliberately *not* covered: `content.mock.json` carries a
 * verbatim copy of the real ones so it is a complete, valid document, and renaming
 * their ids would make it a different document instead of a faithful copy.
 */
export const MOCK_ID_PREFIX = 'mock-'

/**
 * Applies the three prefix rules above to one id. `mock` says which document is being
 * validated: `false` for `content.json` (the published, production-facing one),
 * `true` for `content.mock.json`.
 */
function validateIdPrefix(id, label, mock, errors) {
  if (typeof id !== 'string') return

  if (id.startsWith(SEED_ID_PREFIX)) {
    errors.push(
      `${label}: id "${id}" uses the reserved "${SEED_ID_PREFIX}" prefix — placeholder/seed rows must live in a test fixture, never in the published document`,
    )
  }

  if (mock) {
    if (!id.startsWith(MOCK_ID_PREFIX)) {
      errors.push(
        `${label}: id "${id}" must start with "${MOCK_ID_PREFIX}" — every POI and closure in content.mock.json is invented data, and the prefix is what tells it apart from the real thing at a glance`,
      )
    }
    return
  }

  if (id.startsWith(MOCK_ID_PREFIX)) {
    errors.push(
      `${label}: id "${id}" uses the "${MOCK_ID_PREFIX}" prefix, which belongs to content.mock.json only — mock data must never enter content.json, which every build (qa and production alike) reads from gh-pages within a minute of a push to main`,
    )
  }
}

function inBounds(lon, lat) {
  return lon >= AUSTIN_BOUNDS.minLon && lon <= AUSTIN_BOUNDS.maxLon && lat >= AUSTIN_BOUNDS.minLat && lat <= AUSTIN_BOUNDS.maxLat
}

/**
 * Checks the flat `latitude`/`longitude` pair: shape, legal ranges, Austin bounds, and
 * the swapped-field case by name — the mistake a hand-filled spreadsheet invites, since
 * Austin's latitude (~30.26) reads as a plausible longitude and vice versa. A row that
 * fails the box is an error, not a warning: this is exactly where a flip happens.
 */
function validateLatLon(latitude, longitude, label, errors) {
  if (typeof latitude !== 'number' || !Number.isFinite(latitude)) {
    errors.push(`${label}: latitude must be a finite number`)
    return
  }
  if (typeof longitude !== 'number' || !Number.isFinite(longitude)) {
    errors.push(`${label}: longitude must be a finite number`)
    return
  }

  if (latitude < -90 || latitude > 90) {
    errors.push(
      `${label}: latitude ${latitude} is outside -90..90 — latitude and longitude look swapped (Austin is about latitude 30.26, longitude -97.74)`,
    )
    return
  }
  if (longitude < -180 || longitude > 180) {
    errors.push(`${label}: longitude ${longitude} is outside -180..180`)
    return
  }

  if (inBounds(longitude, latitude)) return

  if (inBounds(latitude, longitude)) {
    errors.push(
      `${label}: latitude ${latitude}, longitude ${longitude} is outside Austin but swapped (latitude ${longitude}, longitude ${latitude}) is inside it — latitude and longitude are the wrong way round`,
    )
    return
  }

  errors.push(
    `${label}: latitude ${latitude}, longitude ${longitude} is outside the Austin bounds (longitude ${AUSTIN_BOUNDS.minLon}..${AUSTIN_BOUNDS.maxLon}, latitude ${AUSTIN_BOUNDS.minLat}..${AUSTIN_BOUNDS.maxLat})`,
  )
}

/** `true` only if year/month/day form a calendar date that actually exists — rejects e.g. 2027-02-31 and, in a non-leap year, 2027-02-29. */
function isValidCalendarDate(year, month, day) {
  const asUtc = new Date(Date.UTC(year, month - 1, day))
  return asUtc.getUTCFullYear() === year && asUtc.getUTCMonth() === month - 1 && asUtc.getUTCDate() === day
}

/**
 * Validates `activeFrom`/`activeTo` and returns the parsed pair for the cross-checks,
 * plus each field's literal (as-written) calendar year. The year-mismatch warning below
 * compares against that literal year rather than a UTC-converted one, so a window
 * doesn't need a ±1 fudge factor to tolerate the offset shift, and an adjacent-year
 * window (an entire window in the previous or next calendar year) no longer escapes it.
 */
function validateWindow(item, label, errors) {
  const parsed = {from: null, to: null, fromYear: null, toYear: null}

  for (const field of ['activeFrom', 'activeTo']) {
    const value = item[field]
    if (value === null || value === undefined) continue

    const match = typeof value === 'string' ? ISO_OFFSET_PATTERN.exec(value) : null
    const year = match ? Number(match[1]) : null
    const month = match ? Number(match[2]) : null
    const day = match ? Number(match[3]) : null
    const ms = match ? Date.parse(value) : NaN

    if (!match || Number.isNaN(ms) || !isValidCalendarDate(year, month, day)) {
      errors.push(
        `${label}: ${field} must be null or an ISO-8601 timestamp with an explicit offset and a real calendar date, e.g. "2027-03-16T18:00:00-05:00"`,
      )
      continue
    }

    const key = field === 'activeFrom' ? 'from' : 'to'
    parsed[key] = ms
    parsed[`${key}Year`] = year
  }

  if (parsed.from !== null && parsed.to !== null && parsed.to <= parsed.from) {
    errors.push(`${label}: activeTo (${item.activeTo}) must be after activeFrom (${item.activeFrom})`)
  }

  return parsed
}

function validatePoi(item, index, assetsDir, seenIds, errors, warnings, mock) {
  const label = `pois.entries[${index}]`

  if (!isPlainObject(item)) {
    errors.push(`${label}: must be an object`)
    return null
  }

  for (const key of Object.keys(item)) {
    if (!POI_FIELDS.includes(key)) errors.push(`${label}: unknown field "${key}"`)
  }

  const id = item.id
  if (typeof id !== 'string' || id.length === 0 || !ID_PATTERN.test(id)) {
    errors.push(`${label}: id must be a non-empty string matching ${ID_PATTERN}`)
  } else if (seenIds.has(id)) {
    errors.push(`${label}: duplicate id "${id}" within pois.entries`)
  } else {
    seenIds.add(id)
  }

  // publish.yml runs on every push to main, so merging straight into content.json
  // publishes it to gh-pages — a placeholder row at a real Austin location (a fake
  // "First Aid Station") would read as a real one on the map. See MOCK_ID_PREFIX for
  // the three prefix rules this enforces and why each one points the way it does.
  validateIdPrefix(id, label, mock, errors)

  const named = `${label} (${typeof id === 'string' ? id : '?'})`

  if (typeof item.name !== 'string' || item.name.length === 0) {
    errors.push(`${named}: name must be a non-empty string`)
  }

  if (item.description !== null && item.description !== undefined && typeof item.description !== 'string') {
    errors.push(`${named}: description must be null or a string`)
  }

  const categories = item.categories
  if (!Array.isArray(categories) || categories.length === 0) {
    errors.push(`${named}: categories must be a non-empty array of category keys (${POI_CATEGORIES.join(', ')})`)
  } else {
    const seen = new Set()
    for (const category of categories) {
      if (typeof category !== 'string' || !POI_CATEGORIES.includes(category)) {
        errors.push(`${named}: categories contains unknown key ${JSON.stringify(category)} (expected one of: ${POI_CATEGORIES.join(', ')})`)
      } else if (seen.has(category)) {
        errors.push(`${named}: categories lists "${category}" twice`)
      } else {
        seen.add(category)
      }
    }
  }

  const scopes = item.scopes
  if (!Array.isArray(scopes) || scopes.length === 0) {
    errors.push(`${named}: scopes must be a non-empty array (${POI_SCOPES.join(', ')})`)
  } else {
    const seen = new Set()
    for (const scope of scopes) {
      if (typeof scope !== 'string' || !POI_SCOPES.includes(scope)) {
        errors.push(`${named}: scopes contains unknown value ${JSON.stringify(scope)} (expected one of: ${POI_SCOPES.join(', ')})`)
      } else if (seen.has(scope)) {
        errors.push(`${named}: scopes lists "${scope}" twice`)
      } else {
        seen.add(scope)
      }
    }
  }

  if (!Number.isInteger(item.year) || item.year < MIN_POI_YEAR || item.year > MAX_POI_YEAR) {
    errors.push(`${named}: year must be a whole festival year between ${MIN_POI_YEAR} and ${MAX_POI_YEAR}`)
  }

  validateLatLon(item.latitude, item.longitude, named, errors)

  const window = validateWindow(item, named, errors)
  if (Number.isInteger(item.year)) {
    for (const [field, literalYear] of [['activeFrom', window.fromYear], ['activeTo', window.toYear]]) {
      if (literalYear === null) continue
      if (literalYear !== item.year) {
        warnings.push(`${named}: ${field} falls in ${literalYear} but year is ${item.year}`)
      }
    }
  }

  isValidImageRef(item.iconUrl ?? null, assetsDir, named, errors, 'iconUrl')

  if (typeof item.order !== 'number' || !Number.isFinite(item.order)) {
    errors.push(`${named}: order must be a finite number`)
  }

  return typeof id === 'string' ? id : null
}

/**
 * Validates the optional `pois` section. Absent is fine (a document predating this
 * contract); present means fully validated.
 */
function validatePois(poisField, assetsDir, errors, warnings, mock) {
  if (poisField === undefined) return []

  if (!isPlainObject(poisField)) {
    errors.push('pois must be an object with an entries array')
    return []
  }
  for (const key of Object.keys(poisField)) {
    if (key !== 'entries') errors.push(`pois has unknown field "${key}"`)
  }
  if (!Array.isArray(poisField.entries)) {
    errors.push('pois.entries must be an array')
    return []
  }

  const entries = poisField.entries
  const seenIds = new Set()
  entries.forEach((item, index) => validatePoi(item, index, assetsDir, seenIds, errors, warnings, mock))

  const years = entries.filter(isPlainObject).map(item => item.year).filter(Number.isInteger)
  const currentYear = years.length > 0 ? Math.max(...years) : null

  if (currentYear !== null) {
    for (const [index, item] of entries.entries()) {
      if (isPlainObject(item) && Number.isInteger(item.year) && item.year < currentYear) {
        warnings.push(`pois.entries[${index}] (${item.id ?? '?'}): year ${item.year} is older than ${currentYear} — it will not render this festival`)
      }
    }
  }

  // The mobile lead's point (14 Dec): a category key with no records is a layer the app
  // can only ever draw empty. Worth saying out loud at authoring time — including the
  // most complete form of that condition, an explicitly empty `pois.entries` array,
  // where every category is empty at once. An absent `pois` section entirely is a
  // different, silent case (a document predating this contract) and returns above
  // without reaching here.
  //
  // Collapsed into one warning rather than one per category: with 13 categories (and
  // more likely than not to grow), a run where most or all of them are empty — the
  // normal state before SXSW delivers the spreadsheet — would otherwise drown out
  // every other warning in a wall of near-identical lines.
  const live = new Set()
  if (currentYear !== null) {
    for (const item of entries) {
      if (!isPlainObject(item) || item.year !== currentYear || !Array.isArray(item.categories)) continue
      for (const category of item.categories) live.add(category)
    }
  }
  const emptyCategories = POI_CATEGORIES.filter(category => !live.has(category))
  if (emptyCategories.length > 0) {
    const yearText = currentYear !== null ? currentYear : 'any year'
    const plural = emptyCategories.length !== 1
    const list = emptyCategories.map(category => `"${category}"`).join(', ')
    warnings.push(
      `pois: ${emptyCategories.length} categor${plural ? 'ies' : 'y'} ${plural ? 'have' : 'has'} no entries for ${yearText} — the app would render ${plural ? 'each' : 'it'} as an always-empty layer: ${list}`,
    )
  }

  return entries
}

// ---------------------------------------------------------------------------
// Street closures (`closures`)
// ---------------------------------------------------------------------------

/**
 * A closure is a **line**, not a pin, which is why it is its own section rather than a
 * POI category. Checked against the designs, not inferred: Mockups (iOS) `4867:135292`
 * ("Essentials Tab + Single Street Closure") and `4867:140943` (one closure selected)
 * draw a bent magenta polyline along the street centreline across several blocks, with
 * one barricade pin on the line as the tap target, a per-day list of time windows, a
 * written extent ("Congress Ave from W 10th to E 7th") and a last-updated stamp. A flat
 * `latitude`/`longitude` pair cannot carry any of that.
 *
 * `street_closure` stays in {@link POI_CATEGORIES} regardless: the barricade pin keeps
 * its icon from SCHED-4903's delivered set, and the app draws the pin from this
 * section's path.
 */
const CLOSURE_FIELDS = ['id', 'name', 'extent', 'year', 'scopes', 'path', 'windows', 'updatedAt', 'description', 'order']
const CLOSURE_WINDOW_FIELDS = ['date', 'from', 'to']

/**
 * A closure path is **`[latitude, longitude]`, latitude first** — deliberately *not*
 * GeoJSON, which is longitude-first.
 *
 * This document already carries flat `latitude`/`longitude` on every POI, in that
 * order, because that is the order the hand-filled spreadsheet arrives in. One
 * document using two different coordinate orders is a far worse trap than diverging
 * from a standard nothing else here follows: a reader who gets it wrong puts a street
 * closure in Kazakhstan, and the mistake looks like valid data. Diverging from GeoJSON
 * is at least *visible* — a reader who knows GeoJSON will assume the opposite, so it is
 * stated in the README and checked here, where every point goes through the same
 * {@link validateLatLon} (Austin bounds + swapped-pair detection by name) the POI rows do.
 */
export const MIN_CLOSURE_PATH_POINTS = 2

/** A plain calendar date, `YYYY-MM-DD`. Captures the parts so the date can be round-tripped. */
export const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** A local 24-hour wall clock time, `HH:MM`, read in `FESTIVAL_TZ` by the app. */
export const LOCAL_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/

/**
 * One `{date, from, to}` window. Deliberately **not** an ISO timestamp with an offset,
 * unlike the POI `activeFrom`/`activeTo`:
 *
 * - The app already owns festival time (`src/config/festival.ts`, `FESTIVAL_TZ`) and its
 *   standards (TIME1) forbid reading a festival time in the device's zone, so a date plus
 *   a local time read in festival time is unambiguous without the author writing an offset.
 * - It sidesteps the per-row DST problem entirely. SXSW 2027 starts on March 15 and US
 *   daylight saving begins on March 14, so a hand-written window straddles the boundary:
 *   with offsets, one row needs `-06:00` and the next `-05:00`, and the author has to know
 *   which. "06:00 on 2027-03-16" needs no such knowledge and cannot be an hour out.
 *
 * `to <= from` is **not** an error: it means the window crosses midnight and ends the next
 * day. Closures are routinely overnight ("closed to vehicles nightly", 18:00 to 02:00), so
 * rejecting it would reject the normal case.
 *
 * The date must be a *real* calendar date, checked by round-trip, because `Date.UTC` rolls
 * `2027-02-31` forward to March 3 rather than rejecting it. Its year must match the entry's
 * `year` — a hard error here, not the warning the POI rows get: a closure whose window sits
 * in the wrong year draws a line that is never active, and there is no legitimate reason for
 * a per-day window to fall outside its own festival year.
 */
function validateClosureWindow(window, label, entryYear, errors) {
  if (!isPlainObject(window)) {
    errors.push(`${label}: must be an object with date, from and to`)
    return
  }

  for (const key of Object.keys(window)) {
    if (!CLOSURE_WINDOW_FIELDS.includes(key)) errors.push(`${label}: unknown field "${key}"`)
  }

  const match = typeof window.date === 'string' ? DATE_PATTERN.exec(window.date) : null
  const year = match ? Number(match[1]) : null
  if (!match || !isValidCalendarDate(year, Number(match[2]), Number(match[3]))) {
    errors.push(`${label}: date must be a real calendar date written YYYY-MM-DD, e.g. "2027-03-16"`)
  } else if (Number.isInteger(entryYear) && year !== entryYear) {
    errors.push(`${label}: date "${window.date}" falls in ${year} but the closure's year is ${entryYear}`)
  }

  for (const field of ['from', 'to']) {
    const value = window[field]
    if (typeof value !== 'string' || !LOCAL_TIME_PATTERN.test(value)) {
      errors.push(
        `${label}: ${field} must be a local festival time written HH:MM on a 24-hour clock, e.g. "06:00" — not an ISO timestamp, and not an offset (the app reads it in the festival time zone)`,
      )
    }
  }
}

function validateClosure(item, index, seenIds, errors, mock) {
  const label = `closures.entries[${index}]`

  if (!isPlainObject(item)) {
    errors.push(`${label}: must be an object`)
    return
  }

  for (const key of Object.keys(item)) {
    if (!CLOSURE_FIELDS.includes(key)) errors.push(`${label}: unknown field "${key}"`)
  }

  const id = item.id
  if (typeof id !== 'string' || id.length === 0 || !ID_PATTERN.test(id)) {
    errors.push(`${label}: id must be a non-empty string matching ${ID_PATTERN}`)
  } else if (seenIds.has(id)) {
    errors.push(`${label}: duplicate id "${id}" within closures.entries`)
  } else {
    seenIds.add(id)
  }

  validateIdPrefix(id, label, mock, errors)

  const named = `${label} (${typeof id === 'string' ? id : '?'})`

  // Two separate lines in the design, and both required: the title ("Street Closure")
  // and the body ("Congress Ave from W 10th to E 7th"). `extent` names the cross streets
  // the coordinates do not carry, so it cannot be derived from `path` — a reader of the
  // map needs "from W 10th to E 7th", and no amount of geometry says that.
  if (typeof item.name !== 'string' || item.name.length === 0) {
    errors.push(`${named}: name must be a non-empty string (the title line, e.g. "Street Closure")`)
  }
  if (typeof item.extent !== 'string' || item.extent.length === 0) {
    errors.push(`${named}: extent must be a non-empty string naming the cross streets, e.g. "Congress Ave from W 10th to E 7th" — it cannot be derived from path`)
  }

  if (item.description !== null && item.description !== undefined && typeof item.description !== 'string') {
    errors.push(`${named}: description must be null or a string`)
  }

  const scopes = item.scopes
  if (!Array.isArray(scopes) || scopes.length === 0) {
    errors.push(`${named}: scopes must be a non-empty array (${POI_SCOPES.join(', ')})`)
  } else {
    const seen = new Set()
    for (const scope of scopes) {
      if (typeof scope !== 'string' || !POI_SCOPES.includes(scope)) {
        errors.push(`${named}: scopes contains unknown value ${JSON.stringify(scope)} (expected one of: ${POI_SCOPES.join(', ')})`)
      } else if (seen.has(scope)) {
        errors.push(`${named}: scopes lists "${scope}" twice`)
      } else {
        seen.add(scope)
      }
    }
  }

  if (!Number.isInteger(item.year) || item.year < MIN_POI_YEAR || item.year > MAX_POI_YEAR) {
    errors.push(`${named}: year must be a whole festival year between ${MIN_POI_YEAR} and ${MAX_POI_YEAR}`)
  }

  const path = item.path
  if (!Array.isArray(path)) {
    errors.push(`${named}: path must be an array of [latitude, longitude] pairs (latitude first — this is not GeoJSON)`)
  } else if (path.length < MIN_CLOSURE_PATH_POINTS) {
    errors.push(
      `${named}: path has ${path.length} point(s) and needs at least ${MIN_CLOSURE_PATH_POINTS} — a closure is a line along the street centreline, not a pin (the map pin is the path's midpoint)`,
    )
  } else {
    path.forEach((point, pointIndex) => {
      const pointLabel = `${named}: path[${pointIndex}]`
      if (!Array.isArray(point) || point.length !== 2) {
        errors.push(`${pointLabel} must be a two-element [latitude, longitude] pair (latitude first — this is not GeoJSON)`)
        return
      }
      validateLatLon(point[0], point[1], pointLabel, errors)
    })
  }

  const windows = item.windows
  if (!Array.isArray(windows) || windows.length === 0) {
    errors.push(`${named}: windows must be a non-empty array of {date, from, to} — one entry per day the closure applies`)
  } else {
    windows.forEach((window, windowIndex) => validateClosureWindow(window, `${named}: windows[${windowIndex}]`, item.year, errors))
  }

  // The "last updated" stamp the detail sheet shows ("Friday, March 12, 2027 9:41 AM").
  // Same rule and same pattern as the POI timestamps: a bare local time would be read in
  // whatever zone the phone is set to, which for an out-of-town attendee is the wrong one.
  const updatedAt = item.updatedAt
  const stampMatch = typeof updatedAt === 'string' ? ISO_OFFSET_PATTERN.exec(updatedAt) : null
  if (
    !stampMatch ||
    Number.isNaN(Date.parse(updatedAt)) ||
    !isValidCalendarDate(Number(stampMatch[1]), Number(stampMatch[2]), Number(stampMatch[3]))
  ) {
    errors.push(
      `${named}: updatedAt must be an ISO-8601 timestamp with an explicit offset and a real calendar date, e.g. "2027-03-12T09:41:00-05:00"`,
    )
  }

  // `order` defaults to 0 — absent is fine, a present non-number is not.
  if (item.order !== undefined && (typeof item.order !== 'number' || !Number.isFinite(item.order))) {
    errors.push(`${named}: order must be a finite number (it defaults to 0 when absent)`)
  }
}

/**
 * Validates the optional `closures` section. Absent is fine (a document predating this
 * contract); present means fully validated. Parallel to `pois`, and introduced the same
 * way: `content.json` ships `{"entries": []}`, publishing no data.
 */
function validateClosures(closuresField, errors, warnings, mock) {
  if (closuresField === undefined) return []

  if (!isPlainObject(closuresField)) {
    errors.push('closures must be an object with an entries array')
    return []
  }
  for (const key of Object.keys(closuresField)) {
    if (key !== 'entries') errors.push(`closures has unknown field "${key}"`)
  }
  if (!Array.isArray(closuresField.entries)) {
    errors.push('closures.entries must be an array')
    return []
  }

  const entries = closuresField.entries
  const seenIds = new Set()
  entries.forEach((item, index) => validateClosure(item, index, seenIds, errors, mock))

  // Same annual reset as the POI layers: the app shows the newest year only, so an older
  // row is dead weight rather than a bug.
  const years = entries.filter(isPlainObject).map(item => item.year).filter(Number.isInteger)
  const currentYear = years.length > 0 ? Math.max(...years) : null
  if (currentYear !== null) {
    for (const [index, item] of entries.entries()) {
      if (isPlainObject(item) && Number.isInteger(item.year) && item.year < currentYear) {
        warnings.push(`closures.entries[${index}] (${item.id ?? '?'}): year ${item.year} is older than ${currentYear} — it will not render this festival`)
      }
    }
  }

  return entries
}

function validateItem(item, index, kind, fields, assetsDir, seenIds, errors, warnings) {
  const label = `${kind}[${index}]`

  if (!isPlainObject(item)) {
    errors.push(`${label}: must be an object`)
    return null
  }

  for (const key of Object.keys(item)) {
    if (!fields.includes(key)) {
      errors.push(`${label}: unknown field "${key}"`)
    }
  }

  const id = item.id
  if (typeof id !== 'string' || id.length === 0 || !ID_PATTERN.test(id)) {
    errors.push(`${label}: id must be a non-empty string matching ${ID_PATTERN}`)
  } else if (seenIds.has(id)) {
    errors.push(`${label}: duplicate id "${id}" within ${kind}`)
  } else {
    seenIds.add(id)
  }

  const isBanner = kind.startsWith('banners')
  const nameField = isBanner ? 'title' : 'name'
  const nameValue = item[nameField]
  // clubhouse/logged-out cards can be image-only (the title/description slot collapses and the
  // image expands to fill the space, per spec.md 2026-11-19) — common banners still require a title.
  const nameRequired = !isBanner || kind === 'banners.common'
  if (typeof nameValue !== 'string' && !(!nameRequired && nameValue === null)) {
    errors.push(`${label} (${id ?? '?'}): ${nameField} must be ${nameRequired ? 'a non-empty string' : 'null or a string'}`)
  } else if (nameRequired && nameValue.length === 0) {
    errors.push(`${label} (${id ?? '?'}): ${nameField} must be a non-empty string`)
  }

  if (isBanner) {
    if (typeof item.description !== 'string' && !(!nameRequired && item.description === null)) {
      errors.push(`${label} (${id ?? '?'}): description must be a string`)
    }

    if (item.backgroundColor !== null && (typeof item.backgroundColor !== 'string' || !HEX_COLOR_PATTERN.test(item.backgroundColor))) {
      errors.push(`${label} (${id ?? '?'}): backgroundColor must be null or a #rgb/#rrggbb hex string`)
    }

    isValidImageRef(item.imageUrl, assetsDir, `${label} (${id ?? '?'})`, errors, 'imageUrl')
    isValidUrl(item.ctaUrl, `${label} (${id ?? '?'})`, 'ctaUrl', errors)

    if (item.ctaUrl === null) {
      warnings.push(`${label} (${id ?? '?'}): ctaUrl is null — no tap target will render`)
    } else if (typeof item.ctaUrl === 'string' && HTTPS_URL_PATTERN.test(item.ctaUrl)) {
      const allowed = CTA_ALLOWLIST.some(prefix => item.ctaUrl.startsWith(prefix))
      if (!allowed) {
        warnings.push(`WARNING (DEAD CTA): ${label} (${id ?? '?'}): ctaUrl "${item.ctaUrl}" is outside the app's allow-list and will not open`)
      }
    }

    if (item.imageUrl === null) {
      warnings.push(`${label} (${id ?? '?'}): imageUrl is null — renders with no image`)
      if (!nameRequired && !nameValue && !item.description) {
        warnings.push(`${label} (${id ?? '?'}): no title, description, or image — card renders as just a button`)
      }
    }
  } else {
    isValidImageRef(item.logoUrl, assetsDir, `${label} (${id ?? '?'})`, errors, 'logoUrl')
    isValidUrl(item.linkUrl, `${label} (${id ?? '?'})`, 'linkUrl', errors)

    if (item.logoUrl === null) {
      warnings.push(`${label} (${id ?? '?'}): logoUrl is null — dropped, will not appear in the app`)
    }

    if (item.badges !== undefined && item.badges !== null) {
      if (!Array.isArray(item.badges)) {
        errors.push(`${label} (${id ?? '?'}): badges must be undefined, null, or an array of strings`)
      } else {
        for (const name of item.badges) {
          if (typeof name !== 'string' || !RECOGNIZED_BADGE_NAMES.includes(name)) {
            errors.push(
              `${label} (${id ?? '?'}): badges contains unrecognized name "${name}" (expected one of: ${RECOGNIZED_BADGE_NAMES.join(', ')})`,
            )
          }
        }
      }
    }
  }

  if (typeof item.order !== 'number' || !Number.isFinite(item.order)) {
    errors.push(`${label} (${id ?? '?'}): order must be a finite number`)
  }

  return typeof id === 'string' ? id : null
}

/**
 * Validates a draft document. Returns `{errors, warnings}`; `errors.length === 0`
 * means the document is safe to publish. `assetsDir` is the directory `asset:`
 * references resolve against (`images-staging/` in the real repo).
 *
 * `mock` says *which* document this is: `false` (the default) for `content.json`, the
 * one every build reads from gh-pages; `true` for `content.mock.json`, the separate
 * published file only a non-production build is pointed at. The only thing it changes
 * is the id-prefix rule — see {@link MOCK_ID_PREFIX} — and it has to be a parameter
 * rather than a convention, because the two files are otherwise identical in shape and
 * the fence between them is the whole safety mechanism.
 */
export function validateDocument(doc, {assetsDir, mock = false}) {
  const errors = []
  const warnings = []

  if (!isPlainObject(doc)) {
    return {errors: ['document must be an object'], warnings}
  }

  for (const key of Object.keys(doc)) {
    if (key !== 'banners' && key !== 'sponsors' && key !== 'pois' && key !== 'closures') {
      errors.push(`unknown top-level field "${key}"`)
    }
  }
  if ('revision' in doc || 'updatedAt' in doc) {
    warnings.push('draft contains "revision" or "updatedAt" — these are stamped by publish.mjs and will be overwritten')
  }

  // Validated before the banners/sponsors early return, so a draft with a broken
  // banners block still reports everything wrong with its POI and closure rows in the
  // same run.
  const poiEntries = validatePois(doc.pois, assetsDir, errors, warnings, mock)
  validateClosures(doc.closures, errors, warnings, mock)

  const bannersField = doc.banners
  const clubhouseBanners = isPlainObject(bannersField) && Array.isArray(bannersField.clubhouse) ? bannersField.clubhouse : null
  const loggedOutBanners = isPlainObject(bannersField) && Array.isArray(bannersField.loggedOut) ? bannersField.loggedOut : null
  const commonBanners = isPlainObject(bannersField) && Array.isArray(bannersField.common) ? bannersField.common : null
  const sponsorsField = doc.sponsors
  const masterSponsors = isPlainObject(sponsorsField) && Array.isArray(sponsorsField.masterSponsors) ? sponsorsField.masterSponsors : null
  const majorSponsors = isPlainObject(sponsorsField) && Array.isArray(sponsorsField.majorSponsors) ? sponsorsField.majorSponsors : null
  if (!isPlainObject(bannersField)) {
    errors.push('banners must be an object with clubhouse, loggedOut and common arrays')
  } else {
    if (clubhouseBanners === null) errors.push('banners.clubhouse must be an array')
    if (loggedOutBanners === null) errors.push('banners.loggedOut must be an array')
    if (commonBanners === null) errors.push('banners.common must be an array')
  }
  if (!isPlainObject(sponsorsField)) {
    errors.push('sponsors must be an object with masterSponsors and majorSponsors arrays')
  } else {
    if (masterSponsors === null) errors.push('sponsors.masterSponsors must be an array')
    if (majorSponsors === null) errors.push('sponsors.majorSponsors must be an array')
  }
  if (clubhouseBanners === null || loggedOutBanners === null || commonBanners === null || masterSponsors === null || majorSponsors === null) {
    return {errors, warnings}
  }

  if (clubhouseBanners.length === 0 && loggedOutBanners.length === 0 && commonBanners.length === 0 && masterSponsors.length === 0 && majorSponsors.length === 0) {
    warnings.push('banners and sponsors are both empty')
  }

  const bannerIds = new Set()
  clubhouseBanners.forEach((item, index) => validateItem(item, index, 'banners.clubhouse', BANNER_FIELDS, assetsDir, bannerIds, errors, warnings))
  loggedOutBanners.forEach((item, index) => validateItem(item, index, 'banners.loggedOut', BANNER_FIELDS, assetsDir, bannerIds, errors, warnings))
  commonBanners.forEach((item, index) => validateItem(item, index, 'banners.common', BANNER_FIELDS, assetsDir, bannerIds, errors, warnings))

  const sponsorIds = new Set()
  masterSponsors.forEach((item, index) =>
    validateItem(item, index, 'sponsors.masterSponsors', SPONSOR_FIELDS, assetsDir, sponsorIds, errors, warnings),
  )
  majorSponsors.forEach((item, index) =>
    validateItem(item, index, 'sponsors.majorSponsors', SPONSOR_FIELDS, assetsDir, sponsorIds, errors, warnings),
  )

  if (masterSponsors.length === 0 && (masterSponsors.length + majorSponsors.length) > 0) {
    warnings.push('sponsors.masterSponsors is empty — the app will render master: null')
  } else if (masterSponsors.length > 1) {
    errors.push(`sponsors.masterSponsors must contain at most one entry (found ${masterSponsors.length})`)
  }

  const referencedAssets = new Set()
  for (const item of [...clubhouseBanners, ...loggedOutBanners, ...commonBanners, ...masterSponsors, ...majorSponsors, ...poiEntries]) {
    if (!isPlainObject(item)) continue
    for (const field of ['imageUrl', 'logoUrl', 'iconUrl']) {
      const value = item[field]
      if (typeof value === 'string') {
        const match = ASSET_PATTERN.exec(value)
        if (match) referencedAssets.add(match[1])
      }
    }
  }

  if (existsSync(assetsDir)) {
    for (const filename of listImageFiles(assetsDir)) {
      if (!referencedAssets.has(filename)) {
        warnings.push(`images-staging/${filename} is not referenced by any banner, sponsor or POI (dead upload)`)
      }
    }
  }

  return {errors, warnings}
}

function listImageFiles(dir) {
  try {
    return readdirSync(dir).filter(name => !name.startsWith('.'))
  } catch {
    return []
  }
}
