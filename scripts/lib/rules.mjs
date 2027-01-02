// Shared validation rules for the dashboard content document.
// Used by both scripts/validate.mjs (fail-the-run checks) and
// scripts/preview-template.mjs (render-time badges), so the two can never
// disagree about what is wrong with a given document.

import {readFileSync, existsSync, readdirSync} from 'node:fs'
import {join} from 'node:path'

/**
 * Every section this document may carry. Each one is **optional**: a consumer must tolerate a
 * section being absent, not assume an empty one, because publish.mjs normalises an absent
 * section to an empty one when it compares a candidate against the previous document — so
 * adding an empty section never republishes anything, and the live document keeps whatever
 * key set it had when it was last published for a real reason.
 */
export const TOP_LEVEL_SECTIONS = [
  'banners',
  'sponsors',
  'pois',
  'closures',
  'shuttles',
  'links',
  'venueCategories',
  'eduEventTimes',
  'eventDetailOverlays',
]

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
        `${label}: id "${id}" must start with "${MOCK_ID_PREFIX}" — every row in content.mock.json is invented data, and the prefix is what tells it apart from the real thing at a glance`,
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
 * An **authored** `updatedAt`: a full ISO-8601 timestamp with an explicit offset and a real
 * calendar date. Carried by every section publish does not stamp — `closures`, `shuttles`
 * and `links` — because none of them holds an image, and `stampUpdatedAt` in publish.mjs
 * exists for image cache-busting alone. A bare local time would be read in whatever zone the
 * phone is set to, which for an out-of-town attendee is the wrong one.
 */
function validateAuthoredUpdatedAt(value, named, errors) {
  const match = typeof value === 'string' ? ISO_OFFSET_PATTERN.exec(value) : null
  if (!match || Number.isNaN(Date.parse(value)) || !isValidCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))) {
    errors.push(
      `${named}: updatedAt must be an ISO-8601 timestamp with an explicit offset and a real calendar date, e.g. "2027-03-12T09:41:00-05:00"`,
    )
  }
}

/** `order` defaults to 0 — absent is fine, a present non-number is not. */
function validateDefaultedOrder(order, named, errors) {
  if (order !== undefined && (typeof order !== 'number' || !Number.isFinite(order))) {
    errors.push(`${named}: order must be a finite number (it defaults to 0 when absent)`)
  }
}

/** The festival year a row belongs to. Layers and lists reset annually. */
function validateFestivalYear(year, named, errors) {
  if (!Number.isInteger(year) || year < MIN_POI_YEAR || year > MAX_POI_YEAR) {
    errors.push(`${named}: year must be a whole festival year between ${MIN_POI_YEAR} and ${MAX_POI_YEAR}`)
  }
}

/**
 * The annual reset, identical in every year-stamped section: the app shows the newest year
 * only, so a row from an older year is dead weight rather than a bug — a warning, never an
 * error, so last year's data can sit in the document until someone deletes it.
 */
function warnOlderYears(entries, listName, warnings) {
  const years = entries.filter(isPlainObject).map(item => item.year).filter(Number.isInteger)
  const currentYear = years.length > 0 ? Math.max(...years) : null
  if (currentYear === null) return
  for (const [index, item] of entries.entries()) {
    if (isPlainObject(item) && Number.isInteger(item.year) && item.year < currentYear) {
      warnings.push(`${listName}[${index}] (${item.id ?? '?'}): year ${item.year} is older than ${currentYear} — it will not render this festival`)
    }
  }
}

/**
 * `scopes` is the same rule in every section: a non-empty array of {@link POI_SCOPES},
 * no default and no inferring. SXSW and SXSW EDU share many locations but not all, and
 * nothing else in the data tells them apart, so every row says which festival(s) it is for.
 */
function validateScopes(scopes, named, errors) {
  if (!Array.isArray(scopes) || scopes.length === 0) {
    errors.push(`${named}: scopes must be a non-empty array (${POI_SCOPES.join(', ')})`)
    return
  }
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

  validateScopes(item.scopes, named, errors)

  validateFestivalYear(item.year, named, errors)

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

  warnOlderYears(entries, 'pois.entries', warnings)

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
const DAY_WINDOW_FIELDS = ['date', 'from', 'to']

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

/**
 * One ordered `[latitude, longitude]` path. Shared by `closures` and by `shuttles.routes`
 * — the shuttle contract reuses this format **verbatim** rather than copying it, so the
 * two can never drift into different coordinate orders or different point minimums.
 * `what` names the thing being drawn, so the "needs at least two points" error reads
 * correctly for a street closure and for a shuttle route.
 */
function validatePath(path, named, errors, what) {
  if (!Array.isArray(path)) {
    errors.push(`${named}: path must be an array of [latitude, longitude] pairs (latitude first — this is not GeoJSON)`)
    return
  }
  if (path.length < MIN_CLOSURE_PATH_POINTS) {
    errors.push(`${named}: path has ${path.length} point(s) and needs at least ${MIN_CLOSURE_PATH_POINTS} — ${what}`)
    return
  }
  path.forEach((point, pointIndex) => {
    const pointLabel = `${named}: path[${pointIndex}]`
    if (!Array.isArray(point) || point.length !== 2) {
      errors.push(`${pointLabel} must be a two-element [latitude, longitude] pair (latitude first — this is not GeoJSON)`)
      return
    }
    validateLatLon(point[0], point[1], pointLabel, errors)
  })
}

/** A plain calendar date, `YYYY-MM-DD`. Captures the parts so the date can be round-tripped. */
export const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** A local 24-hour wall clock time, `HH:MM`, read in `FESTIVAL_TZ` by the app. */
export const LOCAL_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/

/**
 * One `{date, from, to}` window, shared by a closure's active days and a shuttle route's
 * service hours. Deliberately **not** an ISO timestamp with an offset, unlike the POI
 * `activeFrom`/`activeTo`:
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
 * day. Closures are routinely overnight ("closed to vehicles nightly", 18:00 to 02:00) and
 * so are the late shuttles that run festival-goers home, so rejecting it would reject the
 * normal case.
 *
 * The date must be a *real* calendar date, checked by round-trip, because `Date.UTC` rolls
 * `2027-02-31` forward to March 3 rather than rejecting it. Its year must match the entry's
 * `year` — a hard error here, not the warning the POI rows get: a closure or route whose
 * window sits in the wrong year draws a line that is never active, and there is no
 * legitimate reason for a per-day window to fall outside its own festival year.
 *
 * Two options exist for `eduEventTimes`, whose entries reuse this exact shape for one session
 * rather than a list of closure days, and whose rules differ in only those two places:
 *
 * - `optionalTo` — `to` may be absent or `null`, meaning no published end time. A closure or a
 *   route always has one; a session's end is the one part EDU may deliver later than the start.
 * - `requireIncreasing` — `to` must be strictly after `from`, so the midnight crossing a closure
 *   relies on is an **error**. A street closes overnight as a matter of routine; a session that
 *   appears to end before it starts is a typo, and a window that silently ran to the next day
 *   would land on the wrong festival day once the 04:00 rollover was applied.
 */
function validateDayWindow(window, label, entryYear, kindNoun, errors, {optionalTo = false, requireIncreasing = false} = {}) {
  if (!isPlainObject(window)) {
    errors.push(`${label}: must be an object with date, from and to`)
    return
  }

  for (const key of Object.keys(window)) {
    if (!DAY_WINDOW_FIELDS.includes(key)) errors.push(`${label}: unknown field "${key}"`)
  }

  const match = typeof window.date === 'string' ? DATE_PATTERN.exec(window.date) : null
  const year = match ? Number(match[1]) : null
  if (!match || !isValidCalendarDate(year, Number(match[2]), Number(match[3]))) {
    errors.push(`${label}: date must be a real calendar date written YYYY-MM-DD, e.g. "2027-03-16"`)
  } else if (Number.isInteger(entryYear) && year !== entryYear) {
    errors.push(`${label}: date "${window.date}" falls in ${year} but the ${kindNoun}'s year is ${entryYear}`)
  }

  for (const field of ['from', 'to']) {
    const value = window[field]
    if (optionalTo && field === 'to' && (value === undefined || value === null)) continue
    if (typeof value !== 'string' || !LOCAL_TIME_PATTERN.test(value)) {
      errors.push(
        `${label}: ${field} must be a local festival time written HH:MM on a 24-hour clock, e.g. "06:00" — not an ISO timestamp, and not an offset (the app reads it in the festival time zone)`,
      )
    }
  }

  if (
    requireIncreasing &&
    typeof window.from === 'string' &&
    typeof window.to === 'string' &&
    LOCAL_TIME_PATTERN.test(window.from) &&
    LOCAL_TIME_PATTERN.test(window.to) &&
    window.to <= window.from
  ) {
    errors.push(
      `${label}: to (${window.to}) must be after from (${window.from}) — unlike a closure, a ${kindNoun} may not cross midnight, so leave to out rather than writing an end that precedes the start`,
    )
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

  validateScopes(item.scopes, named, errors)

  validateFestivalYear(item.year, named, errors)

  validatePath(item.path, named, errors, 'a closure is a line along the street centreline, not a pin (the map pin is the path\'s midpoint)')

  const windows = item.windows
  if (!Array.isArray(windows) || windows.length === 0) {
    errors.push(`${named}: windows must be a non-empty array of {date, from, to} — one entry per day the closure applies`)
  } else {
    windows.forEach((window, windowIndex) => validateDayWindow(window, `${named}: windows[${windowIndex}]`, item.year, 'closure', errors))
  }

  // The "last updated" stamp the detail sheet shows ("Friday, March 12, 2027 9:41 AM").
  // Same rule and same pattern as the POI timestamps: a bare local time would be read in
  // whatever zone the phone is set to, which for an out-of-town attendee is the wrong one.
  validateAuthoredUpdatedAt(item.updatedAt, named, errors)

  validateDefaultedOrder(item.order, named, errors)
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
  warnOlderYears(entries, 'closures.entries', warnings)

  return entries
}

// ---------------------------------------------------------------------------
// Shuttles (`shuttles`)
// ---------------------------------------------------------------------------

/**
 * **This shape is invented, and that is on the record.** The ladder was walked on
 * 2026-12-30 and came up empty: `shuttles`, `shuttle_routes`, `shuttle_stops`, `transport`
 * and `transportation` all answer 404 on the 2027 mobile API, the 2026 mobile API and the
 * web API, on both `https://staging-schedule.sxsw.com` and `https://schedule.sxsw.com`.
 * There is no live response to derive a shape from, so this contract is designed here and
 * SXSW's eventual feed will be converted into it, not the other way round.
 *
 * What *is* evidence is the drawing. Figma `2910:80050` draws a shuttle route as a
 * **polyline with stop pins**, exactly as the street-closure screens draw a closure. So the
 * geometry is the `closures` `path` format **verbatim** — the same {@link validatePath},
 * the same `[latitude, longitude]` order (latitude first, deliberately not GeoJSON), the
 * same two-point minimum, the same Austin bounds — rather than a second coordinate format
 * in one document.
 *
 * Two lists, not one: a stop is a point that several routes call at, and a route is a line
 * that calls at several stops, so neither nests inside the other without duplicating the
 * other. They cross-reference by id, and both directions are validated — see
 * {@link validateShuttleCrossReferences}.
 *
 * **Live vehicle positions are out of scope.** Real-time GPS is a streaming feed, not
 * published content: this file is rebuilt by a workflow and cached by a CDN for about ten
 * minutes, so a bus position published here would always be a lie. Nothing in `shuttles`
 * ever describes where a vehicle is right now.
 */
const SHUTTLE_ROUTE_FIELDS = ['id', 'name', 'year', 'scopes', 'path', 'stopIds', 'color', 'windows', 'updatedAt', 'description', 'order']
const SHUTTLE_STOP_FIELDS = ['id', 'name', 'year', 'scopes', 'latitude', 'longitude', 'routeIds', 'updatedAt', 'description', 'order']

/** A route runs between places: one stop is a truncated export, not a route. */
export const MIN_ROUTE_STOPS = 2

/** A stop nobody's route calls at is unreachable, so every stop names at least one route. */
export const MIN_STOP_ROUTES = 1

/**
 * One `stopIds`/`routeIds` list: an array of ids, no duplicates, at least `minimum` of them.
 * Membership (does the id name something in this document?) is checked separately, once both
 * lists are known.
 */
function validateIdList(value, named, field, minimum, errors) {
  if (!Array.isArray(value)) {
    errors.push(`${named}: ${field} must be an array of ids`)
    return []
  }
  if (value.length < minimum) {
    errors.push(`${named}: ${field} lists ${value.length} id(s) and needs at least ${minimum}`)
  }
  const seen = new Set()
  for (const id of value) {
    if (typeof id !== 'string' || id.length === 0 || !ID_PATTERN.test(id)) {
      errors.push(`${named}: ${field} contains ${JSON.stringify(id)}, which is not an id matching ${ID_PATTERN}`)
    } else if (seen.has(id)) {
      errors.push(`${named}: ${field} lists "${id}" twice`)
    } else {
      seen.add(id)
    }
  }
  return value.filter(id => typeof id === 'string')
}

/** Service hours: the same per-day `{date, from, to}` window a closure uses, and optional. */
function validateServiceWindows(windows, named, entryYear, errors) {
  if (windows === undefined || windows === null) return
  if (!Array.isArray(windows) || windows.length === 0) {
    errors.push(
      `${named}: windows must be absent, null, or a non-empty array of {date, from, to} — one entry per day the route runs (absent means no published service hours, an empty array says nothing at all)`,
    )
    return
  }
  windows.forEach((window, windowIndex) => validateDayWindow(window, `${named}: windows[${windowIndex}]`, entryYear, 'route', errors))
}

function validateShuttleRoute(item, index, seenIds, errors, mock) {
  const label = `shuttles.routes[${index}]`

  if (!isPlainObject(item)) {
    errors.push(`${label}: must be an object`)
    return
  }

  for (const key of Object.keys(item)) {
    if (!SHUTTLE_ROUTE_FIELDS.includes(key)) errors.push(`${label}: unknown field "${key}"`)
  }

  validateShuttleId(item.id, label, seenIds, errors, mock)

  const named = `${label} (${typeof item.id === 'string' ? item.id : '?'})`

  if (typeof item.name !== 'string' || item.name.length === 0) {
    errors.push(`${named}: name must be a non-empty string (the route's own name, e.g. "Downtown Loop")`)
  }

  if (item.description !== null && item.description !== undefined && typeof item.description !== 'string') {
    errors.push(`${named}: description must be null or a string`)
  }

  validateScopes(item.scopes, named, errors)
  validateFestivalYear(item.year, named, errors)
  validatePath(item.path, named, errors, 'a shuttle route is a line along the streets it runs, not a pin (Figma 2910:80050 draws a polyline)')
  validateIdList(item.stopIds, named, 'stopIds', MIN_ROUTE_STOPS, errors)

  // Optional: null or absent means the app uses its own route colour. The same #rgb/#rrggbb
  // rule a banner's backgroundColor gets, so there is one colour format in the document.
  if (item.color !== null && item.color !== undefined && (typeof item.color !== 'string' || !HEX_COLOR_PATTERN.test(item.color))) {
    errors.push(`${named}: color must be absent, null, or a #rgb/#rrggbb hex string — null means the app uses its own route colour`)
  }

  validateServiceWindows(item.windows, named, item.year, errors)
  validateAuthoredUpdatedAt(item.updatedAt, named, errors)
  validateDefaultedOrder(item.order, named, errors)
}

function validateShuttleStop(item, index, seenIds, errors, mock) {
  const label = `shuttles.stops[${index}]`

  if (!isPlainObject(item)) {
    errors.push(`${label}: must be an object`)
    return
  }

  for (const key of Object.keys(item)) {
    if (!SHUTTLE_STOP_FIELDS.includes(key)) errors.push(`${label}: unknown field "${key}"`)
  }

  validateShuttleId(item.id, label, seenIds, errors, mock)

  const named = `${label} (${typeof item.id === 'string' ? item.id : '?'})`

  if (typeof item.name !== 'string' || item.name.length === 0) {
    errors.push(`${named}: name must be a non-empty string (what the attendee reads on the pin, e.g. "Convention Center")`)
  }

  if (item.description !== null && item.description !== undefined && typeof item.description !== 'string') {
    errors.push(`${named}: description must be null or a string`)
  }

  validateScopes(item.scopes, named, errors)
  validateFestivalYear(item.year, named, errors)

  // A stop is a point, exactly like a POI: flat latitude/longitude, Austin bounds a hard
  // error, a swapped pair named as such.
  validateLatLon(item.latitude, item.longitude, named, errors)

  validateIdList(item.routeIds, named, 'routeIds', MIN_STOP_ROUTES, errors)
  validateAuthoredUpdatedAt(item.updatedAt, named, errors)
  validateDefaultedOrder(item.order, named, errors)
}

/**
 * Route and stop ids share **one** namespace. `stopIds` and `routeIds` reference by bare id,
 * so an id that is both a route and a stop makes every cross-reference ambiguous to read even
 * though the lists would resolve it by position.
 */
function validateShuttleId(id, label, seenIds, errors, mock) {
  if (typeof id !== 'string' || id.length === 0 || !ID_PATTERN.test(id)) {
    errors.push(`${label}: id must be a non-empty string matching ${ID_PATTERN}`)
  } else if (seenIds.has(id)) {
    errors.push(`${label}: duplicate id "${id}" within shuttles — route and stop ids share one namespace, because stopIds and routeIds reference by bare id`)
  } else {
    seenIds.add(id)
  }
  validateIdPrefix(id, label, mock, errors)
}

/**
 * Referential integrity, in both directions, as a hard **error** — the run fails and nothing
 * publishes:
 *
 * - A `stopIds` entry naming no stop in this document, or a `routeIds` entry naming no route,
 *   is a **dangling reference**. The app would draw a route whose pins are missing, or a pin
 *   that belongs to nothing, and neither failure says why on a phone.
 * - The two directions must also **agree**. `stopIds` and `routeIds` are the same fact written
 *   twice — the redundancy is there so a consumer can walk either way without building an index
 *   — and two copies of one fact are free to disagree. A route listing a stop that does not list
 *   the route back is reported once, from the route's side, naming both.
 */
function validateShuttleCrossReferences(routes, stops, errors) {
  const routesById = new Map(routes.filter(r => isPlainObject(r) && typeof r.id === 'string').map(r => [r.id, r]))
  const stopsById = new Map(stops.filter(s => isPlainObject(s) && typeof s.id === 'string').map(s => [s.id, s]))

  routes.forEach((route, index) => {
    if (!isPlainObject(route) || !Array.isArray(route.stopIds)) return
    const named = `shuttles.routes[${index}] (${typeof route.id === 'string' ? route.id : '?'})`
    for (const stopId of route.stopIds) {
      if (typeof stopId !== 'string') continue
      const stop = stopsById.get(stopId)
      if (stop === undefined) {
        errors.push(`${named}: stopIds names "${stopId}", which is not a stop in shuttles.stops — a route cannot reference a stop this document does not carry`)
        continue
      }
      if (typeof route.id === 'string' && Array.isArray(stop.routeIds) && !stop.routeIds.includes(route.id)) {
        errors.push(
          `${named}: stopIds names "${stopId}" but that stop's routeIds does not name "${route.id}" back — the two directions are the same fact written twice and must agree`,
        )
      }
    }
  })

  stops.forEach((stop, index) => {
    if (!isPlainObject(stop) || !Array.isArray(stop.routeIds)) return
    const named = `shuttles.stops[${index}] (${typeof stop.id === 'string' ? stop.id : '?'})`
    for (const routeId of stop.routeIds) {
      if (typeof routeId !== 'string') continue
      if (!routesById.has(routeId)) {
        errors.push(`${named}: routeIds names "${routeId}", which is not a route in shuttles.routes — a stop cannot reference a route this document does not carry`)
      }
    }
  })
}

/**
 * Validates the optional `shuttles` section. Absent is fine and is the normal state — every
 * consumer has to tolerate the section not being there at all, because publish normalises an
 * absent section to an empty one and therefore never republishes a document just to add one.
 */
function validateShuttles(shuttlesField, errors, warnings, mock) {
  if (shuttlesField === undefined) return

  if (!isPlainObject(shuttlesField)) {
    errors.push('shuttles must be an object with routes and stops arrays')
    return
  }
  for (const key of Object.keys(shuttlesField)) {
    if (key !== 'routes' && key !== 'stops') errors.push(`shuttles has unknown field "${key}"`)
  }
  const routes = shuttlesField.routes
  const stops = shuttlesField.stops
  if (!Array.isArray(routes)) errors.push('shuttles.routes must be an array')
  if (!Array.isArray(stops)) errors.push('shuttles.stops must be an array')
  if (!Array.isArray(routes) || !Array.isArray(stops)) return

  const seenIds = new Set()
  routes.forEach((item, index) => validateShuttleRoute(item, index, seenIds, errors, mock))
  stops.forEach((item, index) => validateShuttleStop(item, index, seenIds, errors, mock))

  validateShuttleCrossReferences(routes, stops, errors)

  warnOlderYears(routes, 'shuttles.routes', warnings)
  warnOlderYears(stops, 'shuttles.stops', warnings)
}

// ---------------------------------------------------------------------------
// Event-level links (`links`)
// ---------------------------------------------------------------------------

/**
 * The kinds of button an event can carry, as stable machine keys the app maps to a style and
 * an icon — constrained the same way {@link POI_CATEGORIES} is, so a typo'd kind fails the run
 * instead of rendering as a blank button. The three are the three known cases: the Goodreads
 * button, the SquadUp link, and a generic sponsor button. Adding a fourth is a change here and
 * in the app, deliberately: an unrecognised kind has no icon to draw.
 */
export const LINK_KINDS = ['goodreads', 'squadup', 'sponsor']

/**
 * **This shape is invented too, and for the same reason.** There is nowhere to read per-event
 * links from (checked against staging on 2026-12-30):
 *
 * - The event feed carries no url or link field at all. Its fields are category, credentials,
 *   date, end_time, entity_ids, event_type, featured, film_genre, focus_area, format, genre,
 *   id, image, name, premiere_type, presented_by, publish_at, reservable, reservable_id,
 *   screening_category, screening_section, start_time, subgenre, subtitle, thumbnail,
 *   time_display, top_filter, track, type, updated_at, venue_id.
 * - `/{year}/events/{id}/extras` carries audio fields only.
 * - The entities feed carries `details`, `image_url`, `kind` and `name` only.
 *
 * `content.json`'s own `sponsors` entries already carry `linkUrl`, so **festival-level** sponsor
 * links exist. What is missing is the **per-event** binding, which is what this section is: one
 * entry binds one link to one event id.
 */
const LINK_FIELDS = ['id', 'eventId', 'kind', 'label', 'url', 'year', 'scopes', 'updatedAt', 'order']

/**
 * A Chronos event id is a **foreign key**, not an id authored here, so it deliberately does not
 * go through {@link ID_PATTERN}: real ids are mixed case (`MS65367`, `PP1163007`, as the events
 * feed and the app's share URLs show), and the lowercase-only pattern every id in this document
 * uses would reject every one of them.
 *
 * There is no list of events in this document, so **the validator cannot check that the event
 * exists** — only that the id is well formed. An entry naming an event the app does not have is
 * dropped by the app, silently and by design: a link with no event has nothing to attach to.
 */
export const EVENT_ID_PATTERN = /^[A-Za-z0-9_-]+$/

function validateLink(item, index, seenIds, seenTargets, errors, mock) {
  const label = `links.entries[${index}]`

  if (!isPlainObject(item)) {
    errors.push(`${label}: must be an object`)
    return
  }

  for (const key of Object.keys(item)) {
    if (!LINK_FIELDS.includes(key)) errors.push(`${label}: unknown field "${key}"`)
  }

  const id = item.id
  if (typeof id !== 'string' || id.length === 0 || !ID_PATTERN.test(id)) {
    errors.push(`${label}: id must be a non-empty string matching ${ID_PATTERN}`)
  } else if (seenIds.has(id)) {
    errors.push(`${label}: duplicate id "${id}" within links.entries`)
  } else {
    seenIds.add(id)
  }

  validateIdPrefix(id, label, mock, errors)

  const named = `${label} (${typeof id === 'string' ? id : '?'})`

  if (typeof item.eventId !== 'string' || item.eventId.length === 0 || !EVENT_ID_PATTERN.test(item.eventId)) {
    errors.push(
      `${named}: eventId must be a non-empty Chronos event id matching ${EVENT_ID_PATTERN}, e.g. "MS65367" — it is the API's id, not an id authored here, so it is mixed case`,
    )
  }

  if (typeof item.kind !== 'string' || !LINK_KINDS.includes(item.kind)) {
    errors.push(`${named}: kind must be one of: ${LINK_KINDS.join(', ')} (found ${JSON.stringify(item.kind)}) — the app maps a kind to a button style and icon`)
  }

  if (typeof item.label !== 'string' || item.label.length === 0) {
    errors.push(`${named}: label must be a non-empty string — it is the button's text, e.g. "View on Goodreads"`)
  }

  // https:// only, like every other URL in this document. A link-out opens a browser, and an
  // http:// one is either refused by App Transport Security or downgraded in transit.
  if (typeof item.url !== 'string' || !HTTPS_URL_PATTERN.test(item.url)) {
    errors.push(`${named}: url must be an https:// URL`)
  }

  validateScopes(item.scopes, named, errors)
  validateFestivalYear(item.year, named, errors)
  validateAuthoredUpdatedAt(item.updatedAt, named, errors)
  validateDefaultedOrder(item.order, named, errors)

  // Two sponsor buttons on one event are legitimate, so (eventId, kind) may repeat. The same
  // URL twice on the same event is not: it renders as two identical buttons, which is always a
  // copy-paste rather than an intention.
  if (typeof item.eventId === 'string' && typeof item.url === 'string') {
    const target = `${item.eventId}\u0000${item.url}`
    if (seenTargets.has(target)) {
      errors.push(`${named}: event "${item.eventId}" already has a link to ${item.url} — the same URL twice on one event renders as two identical buttons`)
    } else {
      seenTargets.add(target)
    }
  }
}

/**
 * Validates the optional `links` section. Absent is fine, and is what a consumer must tolerate
 * — see {@link validateShuttles}.
 */
function validateLinks(linksField, errors, warnings, mock) {
  if (linksField === undefined) return

  if (!isPlainObject(linksField)) {
    errors.push('links must be an object with an entries array')
    return
  }
  for (const key of Object.keys(linksField)) {
    if (key !== 'entries') errors.push(`links has unknown field "${key}"`)
  }
  if (!Array.isArray(linksField.entries)) {
    errors.push('links.entries must be an array')
    return
  }

  const entries = linksField.entries
  const seenIds = new Set()
  const seenTargets = new Set()
  entries.forEach((item, index) => validateLink(item, index, seenIds, seenTargets, errors, mock))

  warnOlderYears(entries, 'links.entries', warnings)
}

// ---------------------------------------------------------------------------
// Venue categories (`venueCategories`)
// ---------------------------------------------------------------------------

/**
 * **An overlay on the real venues feed, never a replacement for it.** Walked on 2026-12-30:
 * the venue record carries **no** type, category, kind, layer or tag field of any sort. Its
 * whole schema is `id`, `updated_at`, `name`, `parent_id`, `parent_venue_name`, `floor`,
 * `accessible`, `age_policy`, `indoor_outdoor`, `mixhalo_url`, `venue_entry_info` and
 * `location` (itself `address`, `lat_lon`, `city`, `postal_code`, `state`, `name`) — confirmed
 * against `/api/mobile/docs/openapi.yaml`, which answers `200` with the same 71 804 bytes on
 * `https://staging-schedule.sxsw.com` and `https://schedule.sxsw.com` alike.
 *
 * So one entry binds a **venue id** to one or more categories, and carries nothing else about
 * the venue. The feed owns the name, the coordinates and the address; see
 * {@link VENUE_IDENTITY_FIELDS} for the fields this section refuses by name rather than as a
 * generic typo, and the README for the icon-by-icon reasoning behind the short enum.
 */
const VENUE_CATEGORY_FIELDS = ['id', 'venueId', 'categories', 'year', 'scopes', 'updatedAt', 'description', 'order']

/**
 * Stable machine keys for the venue layers **nothing else can tell the app about** — the whole
 * of SCHED-4903's icon list minus everything already sourced somewhere, which is most of it:
 *
 * - Food, registration and street closures are `pois.food`, `pois.registration` and
 *   {@link validateClosures}; shuttles (stops, routes, the route-line overlay) are
 *   {@link validateShuttles}. All four are contracts in this repo already.
 * - The three track-coloured layers — Innovation (orange), Film & TV (blue), Music (green) —
 *   are the events feed's **`top_filter`**, whose only values on the 2027 feed are exactly
 *   `Innovation Events`, `Music Events` and `Film & TV Events` (583 records; 365/138/41, with
 *   39 carrying all three). A venue's track is the track of what is programmed in it, and the
 *   app already joins `venue_id` both ways, so authoring a second copy here would be two
 *   sources for one colour with no rule for which wins — and the authored copy would go stale
 *   every time the programme moves, which it does until the festival ends.
 * - Podcast and Exhibition venues are the same join one field over: `format` is `"Podcast"` and
 *   `event_type`/`format` is `"exhibition"`/`"Exhibition"` on the events feed. That derivation
 *   is "hosts at least one event of that format", which approximates a curated layer rather
 *   than reproducing it; if SXSW ever states that the curated list differs, the key belongs
 *   here and this comment is the record of why it was left out first.
 * - "Venues" as a layer is the venues feed itself and needs no key at all.
 *
 * What is left has no source anywhere. `merch`, `activation`, `house` and `clubhouse` appear in
 * no `event_type` (only `showcase`, `exhibition`, `panel` exist), no `format`, no `track` and no
 * `top_filter`; `comedy` appears in none of them either, including the full 13-value `track`
 * list. Brandon's note that Merch and Activations are routed through `event_type` does not hold
 * against the live feed, which is why they are here and not refused the way the README refuses
 * them as POI categories.
 */
export const VENUE_CATEGORIES = ['merch', 'comedy', 'activation', 'house', 'clubhouse']

/**
 * How the app may group the keys into map toggles. Display only, exactly as
 * {@link POI_CATEGORY_GROUPS} is: `activation` and `house` are one icon in SCHED-4903
 * ("Activations & Houses") but two kinds of place SXSW can name apart, and collapsing them
 * here would throw away a distinction that cannot be recovered.
 */
export const VENUE_CATEGORY_GROUPS = {
  merch: ['merch'],
  comedy: ['comedy'],
  activations: ['activation', 'house'],
  clubhouse: ['clubhouse'],
}

/**
 * At most one venue may be the Clubhouse, per festival year and per scope. **Clubhouse is a
 * specific venue, not a layer** — `content.json` already carries a `banners.clubhouse` rail for
 * the one place, and SCHED-4903 gives it its own house icon rather than a category icon. It is
 * a key in {@link VENUE_CATEGORIES} only because pointing at that one venue is the thing the
 * feed cannot do; the singleton rule below is what stops it drifting into a layer of many.
 */
export const MAX_CLUBHOUSE_VENUES_PER_SCOPE = 1

/**
 * Fields a venue-category entry must never carry, refused **by name** so the mistake explains
 * itself instead of arriving as a generic unknown-field error. Every one of them is owned by
 * the venues feed: a second copy here is free to disagree with it, and a pin drawn from the
 * wrong copy lands on the wrong building while looking like valid data. `lat_lon` and
 * `parent_id` are the feed's own spellings, included because the obvious way to write this
 * entry wrongly is to paste a venue record into it.
 */
export const VENUE_IDENTITY_FIELDS = [
  'name',
  'venueName',
  'latitude',
  'longitude',
  'lat_lon',
  'latLon',
  'address',
  'location',
  'floor',
  'parent_id',
  'parentId',
  'parent_venue_name',
]

/**
 * A venue id is a **foreign key**, like a link's `eventId`, so it goes through
 * {@link EVENT_ID_PATTERN} rather than the lowercase {@link ID_PATTERN}: real ids are mixed
 * case (`V0230`, `V2024`, as the venues feed shows) and the lowercase-only pattern would reject
 * every one of them. The pattern is reused, not re-derived, so the two foreign-key fields in
 * this document can never disagree about what a Chronos id may look like.
 *
 * **The validator cannot check that the venue exists**, because this document carries no list
 * of venues and there is no lookup anywhere in this repo. It checks the id is well formed and
 * nothing more. An entry naming a venue the app does not have is dropped by the app: a category
 * with no venue has no pin to colour.
 */
function validateVenueCategory(item, index, seenIds, seenVenueYears, errors, mock) {
  const label = `venueCategories.entries[${index}]`

  if (!isPlainObject(item)) {
    errors.push(`${label}: must be an object`)
    return
  }

  for (const key of Object.keys(item)) {
    if (VENUE_CATEGORY_FIELDS.includes(key)) continue
    if (VENUE_IDENTITY_FIELDS.includes(key)) {
      errors.push(
        `${label}: must not carry "${key}" — the venues feed owns a venue's name, position and hierarchy, and this section only overlays categories onto a venue id. A second copy here is free to disagree with the feed and would put a pin on the wrong building.`,
      )
      continue
    }
    errors.push(`${label}: unknown field "${key}"`)
  }

  const id = item.id
  if (typeof id !== 'string' || id.length === 0 || !ID_PATTERN.test(id)) {
    errors.push(`${label}: id must be a non-empty string matching ${ID_PATTERN}`)
  } else if (seenIds.has(id)) {
    errors.push(`${label}: duplicate id "${id}" within venueCategories.entries`)
  } else {
    seenIds.add(id)
  }

  validateIdPrefix(id, label, mock, errors)

  const named = `${label} (${typeof id === 'string' ? id : '?'})`

  if (typeof item.venueId !== 'string' || item.venueId.length === 0 || !EVENT_ID_PATTERN.test(item.venueId)) {
    errors.push(
      `${named}: venueId must be a non-empty Chronos venue id matching ${EVENT_ID_PATTERN}, e.g. "V0230" — it is the venues feed's id, not an id authored here, so it is mixed case`,
    )
  }

  const categories = item.categories
  if (!Array.isArray(categories) || categories.length === 0) {
    errors.push(`${named}: categories must be a non-empty array of category keys (${VENUE_CATEGORIES.join(', ')})`)
  } else {
    const seen = new Set()
    for (const category of categories) {
      if (typeof category !== 'string' || !VENUE_CATEGORIES.includes(category)) {
        errors.push(`${named}: categories contains unknown key ${JSON.stringify(category)} (expected one of: ${VENUE_CATEGORIES.join(', ')})`)
      } else if (seen.has(category)) {
        errors.push(`${named}: categories lists "${category}" twice`)
      } else {
        seen.add(category)
      }
    }
  }

  if (item.description !== null && item.description !== undefined && typeof item.description !== 'string') {
    errors.push(`${named}: description must be null or a string`)
  }

  validateScopes(item.scopes, named, errors)
  validateFestivalYear(item.year, named, errors)
  validateAuthoredUpdatedAt(item.updatedAt, named, errors)
  validateDefaultedOrder(item.order, named, errors)

  // One venue, one entry per festival year. Several categories on one venue go in the
  // `categories` array — two entries for the same venue in the same year are a copy-paste, and
  // the app has no rule for merging them. A second entry in a *different* year is the annual
  // reset doing its job and is fine.
  if (typeof item.venueId === 'string' && Number.isInteger(item.year)) {
    const key = `${item.venueId}\u0000${item.year}`
    if (seenVenueYears.has(key)) {
      errors.push(
        `${named}: venue "${item.venueId}" already has a ${item.year} entry — list several categories in one entry's categories array rather than writing the venue twice`,
      )
    } else {
      seenVenueYears.add(key)
    }
  }
}

/**
 * Validates the optional `venueCategories` section. Absent is fine and is what a consumer must
 * tolerate — see {@link validateShuttles}.
 */
function validateVenueCategories(categoriesField, errors, warnings, mock) {
  if (categoriesField === undefined) return

  if (!isPlainObject(categoriesField)) {
    errors.push('venueCategories must be an object with an entries array')
    return
  }
  for (const key of Object.keys(categoriesField)) {
    if (key !== 'entries') errors.push(`venueCategories has unknown field "${key}"`)
  }
  if (!Array.isArray(categoriesField.entries)) {
    errors.push('venueCategories.entries must be an array')
    return
  }

  const entries = categoriesField.entries
  const seenIds = new Set()
  const seenVenueYears = new Set()
  entries.forEach((item, index) => validateVenueCategory(item, index, seenIds, seenVenueYears, errors, mock))

  // The Clubhouse singleton, per (year, scope): two venues both claiming to be *the* Clubhouse
  // is a layer, which is exactly what it is not.
  const clubhouseByScopeYear = new Map()
  for (const item of entries) {
    if (!isPlainObject(item) || !Array.isArray(item.categories) || !item.categories.includes('clubhouse')) continue
    if (!Array.isArray(item.scopes) || !Number.isInteger(item.year)) continue
    for (const scope of item.scopes) {
      if (typeof scope !== 'string') continue
      const key = `${scope}\u0000${item.year}`
      const claimed = clubhouseByScopeYear.get(key)
      if (claimed === undefined) {
        clubhouseByScopeYear.set(key, item)
      } else {
        errors.push(
          `venueCategories.entries (${item.id ?? '?'}): a second venue claims "clubhouse" for ${scope} ${item.year} — "${claimed.venueId}" already does. The Clubhouse is one specific venue, not a layer, so at most ${MAX_CLUBHOUSE_VENUES_PER_SCOPE} venue may carry the key per festival and year.`,
        )
      }
    }
  }

  warnOlderYears(entries, 'venueCategories.entries', warnings)

  // Same reasoning as the POI layers, and collapsed into one line for the same reason: a
  // category key with no records is a layer the app can only ever draw empty, and with the
  // normal state before SXSW authors any of this being "all of them", one warning per key
  // would drown out every other finding in the run.
  const years = entries.filter(isPlainObject).map(item => item.year).filter(Number.isInteger)
  const currentYear = years.length > 0 ? Math.max(...years) : null
  const live = new Set()
  if (currentYear !== null) {
    for (const item of entries) {
      if (!isPlainObject(item) || item.year !== currentYear || !Array.isArray(item.categories)) continue
      for (const category of item.categories) live.add(category)
    }
  }
  const emptyCategories = VENUE_CATEGORIES.filter(category => !live.has(category))
  if (emptyCategories.length > 0) {
    const yearText = currentYear !== null ? currentYear : 'any year'
    const plural = emptyCategories.length !== 1
    const list = emptyCategories.map(category => `"${category}"`).join(', ')
    warnings.push(
      `venueCategories: ${emptyCategories.length} categor${plural ? 'ies' : 'y'} ${plural ? 'have' : 'has'} no entries for ${yearText} — the app would render ${plural ? 'each' : 'it'} as an always-empty layer: ${list}`,
    )
  }
}

// ---------------------------------------------------------------------------
// EDU session times (`eduEventTimes`)
// ---------------------------------------------------------------------------

/**
 * **A preview-mode testing aid, and the riskiest contract in this repo.** Walked on 2026-12-30:
 * SXSW EDU serves **449 sessions with `date`, `start_time`, `end_time` and `time_display` all
 * `null`** on the 2027 mobile API (and 1 080 on staging / 1 079 on production for 2026), on both
 * `https://staging-schedule.sxswedu.com` and `https://schedule.sxswedu.com`. `/api/web/features`
 * answers `preview_mode: true` on both EDU hosts, and the OpenAPI document — byte-identical to
 * SXSW's — says a time is `null` "when times are hidden (preview mode, or times turned off)", so
 * the nulls are the deployment's state rather than missing records. EDU's web API does answer
 * (`features`, `announcements`, `statuses`, `landing_lists` are all `200` JSON), but the only
 * dated thing in it is `/api/web/statuses`, which carries a `date` for 123 of the 449 sessions
 * (126 on production) and **every one of them is `2027-03-13`**, EDU's opening day, with no times
 * at all. One day is not day *tabs*, so there is still nothing to verify SCHED-5317 against.
 *
 * Hence this section: an overlay of invented dates and times onto real EDU event ids, so a
 * non-production build can exercise the dated Schedule path that the live corpus cannot reach.
 *
 * It is **not** content. It must never be consumed by a production build, it is why
 * {@link validateEduEventTimes} refuses any entry in `content.json` outright rather than merely
 * fencing the ids, and it is **deleted** the moment EDU serves real dates.
 */
const EDU_EVENT_TIME_FIELDS = ['id', 'eventId', 'window', 'year', 'scopes', 'updatedAt', 'order']

/**
 * The only scope an `eduEventTimes` entry may claim. Applying invented times to SXSW would
 * overwrite **real** ones: the SXSW feed serves `date` and `start_time` today, so an overlay
 * there is not filling a gap, it is contradicting the schedule an attendee is standing in.
 */
export const EDU_EVENT_TIME_SCOPES = ['edu']

/**
 * Fields an `eduEventTimes` entry must never carry, refused by name for the same reason
 * {@link VENUE_IDENTITY_FIELDS} are: the events feed owns every one of them, and a second copy
 * that disagrees is worse than no copy. An entry is an id, a window, and the usual metadata.
 */
export const EVENT_IDENTITY_FIELDS = ['name', 'title', 'venueId', 'venue_id', 'format', 'event_type', 'eventType', 'track', 'image', 'thumbnail']

function validateEduEventTime(item, index, seenIds, seenEventYears, errors, mock) {
  const label = `eduEventTimes.entries[${index}]`

  if (!isPlainObject(item)) {
    errors.push(`${label}: must be an object`)
    return
  }

  for (const key of Object.keys(item)) {
    if (EDU_EVENT_TIME_FIELDS.includes(key)) continue
    if (EVENT_IDENTITY_FIELDS.includes(key)) {
      errors.push(
        `${label}: must not carry "${key}" — the events feed owns a session's identity, and this section only overlays a date and times onto an event id. An entry is an id, a window and metadata, nothing else.`,
      )
      continue
    }
    errors.push(`${label}: unknown field "${key}"`)
  }

  const id = item.id
  if (typeof id !== 'string' || id.length === 0 || !ID_PATTERN.test(id)) {
    errors.push(`${label}: id must be a non-empty string matching ${ID_PATTERN}`)
  } else if (seenIds.has(id)) {
    errors.push(`${label}: duplicate id "${id}" within eduEventTimes.entries`)
  } else {
    seenIds.add(id)
  }

  validateIdPrefix(id, label, mock, errors)

  const named = `${label} (${typeof id === 'string' ? id : '?'})`

  if (typeof item.eventId !== 'string' || item.eventId.length === 0 || !EVENT_ID_PATTERN.test(item.eventId)) {
    errors.push(
      `${named}: eventId must be a non-empty Chronos event id matching ${EVENT_ID_PATTERN}, e.g. "OE47263" — it is the API's id, not an id authored here, so it is mixed case`,
    )
  }

  // `['edu']` and nothing else, checked before the shared scope rule so the specific reason is
  // what the author reads. `scopes` is still an array rather than a constant the validator could
  // imply, so an entry says out loud which festival it belongs to exactly as every other row does.
  if (Array.isArray(item.scopes) && item.scopes.some(scope => scope !== 'edu')) {
    errors.push(
      `${named}: scopes must be exactly ["edu"] — this section exists because EDU is in preview mode and serves no times at all. Applying it to SXSW would overwrite real times with invented ones.`,
    )
  } else {
    validateScopes(item.scopes, named, errors)
  }

  validateFestivalYear(item.year, named, errors)

  // One session, one window: the `{date, from, to}` shape closures and routes already use, as a
  // single object rather than a list, because a session happens once. `to` may be left out (no
  // published end time) and may not precede `from` — see validateDayWindow's options.
  if (item.window === undefined || item.window === null) {
    errors.push(`${named}: window must be a {date, from, to} object — the date and start time are the whole point of the entry`)
  } else {
    validateDayWindow(item.window, `${named}: window`, item.year, 'session', errors, {optionalTo: true, requireIncreasing: true})
  }

  validateAuthoredUpdatedAt(item.updatedAt, named, errors)
  validateDefaultedOrder(item.order, named, errors)

  // One entry per event per year. A session starts once; two entries would be two answers to
  // "when is this?", and the app has no rule for picking.
  if (typeof item.eventId === 'string' && Number.isInteger(item.year)) {
    const key = `${item.eventId}\u0000${item.year}`
    if (seenEventYears.has(key)) {
      errors.push(`${named}: event "${item.eventId}" already has a ${item.year} entry — a session starts once, so two windows for it are two answers to the same question`)
    } else {
      seenEventYears.add(key)
    }
  }
}

/**
 * Validates the optional `eduEventTimes` section. Absent is fine and is what a consumer must
 * tolerate; an **empty** section in `content.json` is fine too, and is what that file carries.
 *
 * A non-empty one in `content.json` is a hard error, and that is stronger than the `mock-`
 * prefix fence every other section gets on purpose. The prefix fence refuses a *mock-looking*
 * id; it would happily accept `edu-times-pp1163735`. Dates drive the entire Schedule screen —
 * the day tabs, "Today", the now-marker, every agenda ordering — so an invented date published
 * to `content.json` is live on a production schedule within a minute of a push to `main`, and
 * an attendee reads it as the time to be in the room. There is no legitimate reason for this
 * section to carry a row in the production document, so the validator refuses it outright
 * rather than relying on whoever copy-pasted it having used the right prefix.
 */
function validateEduEventTimes(timesField, errors, warnings, mock) {
  if (timesField === undefined) return

  if (!isPlainObject(timesField)) {
    errors.push('eduEventTimes must be an object with an entries array')
    return
  }
  for (const key of Object.keys(timesField)) {
    if (key !== 'entries') errors.push(`eduEventTimes has unknown field "${key}"`)
  }
  if (!Array.isArray(timesField.entries)) {
    errors.push('eduEventTimes.entries must be an array')
    return
  }

  const entries = timesField.entries

  if (!mock && entries.length > 0) {
    errors.push(
      `eduEventTimes.entries carries ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} in content.json — this section is a preview-mode testing aid and may carry rows in content.mock.json only. Dates drive the whole Schedule screen, and content.json is live on every production build within a minute of a push to main.`,
    )
    return
  }

  const seenIds = new Set()
  const seenEventYears = new Set()
  entries.forEach((item, index) => validateEduEventTime(item, index, seenIds, seenEventYears, errors, mock))

  warnOlderYears(entries, 'eduEventTimes.entries', warnings)

  // Said out loud on every run that carries one, because the whole section is a temporary prop:
  // the reason it exists disappears the day EDU turns preview mode off, and nothing else in the
  // document will remind anyone to delete it.
  if (entries.length > 0) {
    warnings.push(
      `eduEventTimes: ${entries.length} invented session time(s) — a preview-mode testing aid for SCHED-5317, never content. No production build may read this section, and it must be deleted once EDU serves real dates.`,
    )
  }
}

// ---------------------------------------------------------------------------
// Event Detail overlays (`eventDetailOverlays`)
// ---------------------------------------------------------------------------

/**
 * **A testing aid, never content.** Walked on 2027-01-02: SXSW 2027 bodies carry tags on
 * 0 of 583 sessions and `related_events` on 0 of 583; EDU 2027 bodies carry tags on 429 of
 * 449 and `related_events` on 0 of 449. The 2026 catalogs have those fields, but they share
 * no event ids with 2027, and the 2027 web API matches the mobile gap. Session Detail can
 * draw Tags and Related Events, but QA has nothing to open on SXSW tags or on either
 * festival's related rail.
 *
 * Hence this section: invented tags and related ids overlaid onto real 2027 event ids, so a
 * non-production build can exercise those Details blocks. It is **not** content. It must
 * never be consumed by a production build, {@link validateEventDetailOverlays} refuses any
 * entry in `content.json` outright, and it is **deleted** the moment the 2027 feeds serve
 * the real fields.
 */
const EVENT_DETAIL_OVERLAY_FIELDS = ['id', 'eventId', 'tags', 'relatedEventIds', 'year', 'scopes', 'updatedAt', 'order']

/** Visible tag prefix so a mocked chip cannot be read as a live 2027 tag. */
export const MOCK_TAG_PREFIX = 'MOCK · '

function validateEventDetailOverlay(item, index, seenIds, seenEventYears, errors, mock) {
  const label = `eventDetailOverlays.entries[${index}]`

  if (!isPlainObject(item)) {
    errors.push(`${label}: must be an object`)
    return
  }

  for (const key of Object.keys(item)) {
    if (EVENT_DETAIL_OVERLAY_FIELDS.includes(key)) continue
    if (EVENT_IDENTITY_FIELDS.includes(key)) {
      errors.push(
        `${label}: must not carry "${key}" — the events feed owns a session's identity, and this section only overlays tags and related ids onto an event id.`,
      )
      continue
    }
    errors.push(`${label}: unknown field "${key}"`)
  }

  const id = item.id
  if (typeof id !== 'string' || id.length === 0 || !ID_PATTERN.test(id)) {
    errors.push(`${label}: id must be a non-empty string matching ${ID_PATTERN}`)
  } else if (seenIds.has(id)) {
    errors.push(`${label}: duplicate id "${id}" within eventDetailOverlays.entries`)
  } else {
    seenIds.add(id)
  }

  validateIdPrefix(id, label, mock, errors)

  const named = `${label} (${typeof id === 'string' ? id : '?'})`

  if (typeof item.eventId !== 'string' || item.eventId.length === 0 || !EVENT_ID_PATTERN.test(item.eventId)) {
    errors.push(
      `${named}: eventId must be a non-empty Chronos event id matching ${EVENT_ID_PATTERN}, e.g. "MS65367" — it is the API's id, not an id authored here, so it is mixed case`,
    )
  }

  validateScopes(item.scopes, named, errors)
  validateFestivalYear(item.year, named, errors)
  validateAuthoredUpdatedAt(item.updatedAt, named, errors)
  validateDefaultedOrder(item.order, named, errors)

  const tags = item.tags
  if (!Array.isArray(tags)) {
    errors.push(`${named}: tags must be an array of strings`)
  } else {
    tags.forEach((tag, tagIndex) => {
      if (typeof tag !== 'string' || tag.trim().length === 0) {
        errors.push(`${named}: tags[${tagIndex}] must be a non-empty string`)
        return
      }
      if (mock && !tag.startsWith(MOCK_TAG_PREFIX)) {
        errors.push(`${named}: tags[${tagIndex}] must start with "${MOCK_TAG_PREFIX}" so a mocked chip cannot be read as a live tag`)
      }
    })
  }

  const relatedEventIds = item.relatedEventIds
  if (!Array.isArray(relatedEventIds)) {
    errors.push(`${named}: relatedEventIds must be an array of Chronos event ids`)
  } else {
    const seenRelated = new Set()
    relatedEventIds.forEach((relatedId, relatedIndex) => {
      if (typeof relatedId !== 'string' || relatedId.length === 0 || !EVENT_ID_PATTERN.test(relatedId)) {
        errors.push(`${named}: relatedEventIds[${relatedIndex}] must be a Chronos event id matching ${EVENT_ID_PATTERN}`)
        return
      }
      if (relatedId === item.eventId) {
        errors.push(`${named}: relatedEventIds[${relatedIndex}] must not name the entry's own event`)
      }
      if (seenRelated.has(relatedId)) {
        errors.push(`${named}: relatedEventIds lists "${relatedId}" twice`)
      } else {
        seenRelated.add(relatedId)
      }
    })
  }

  if (Array.isArray(tags) && Array.isArray(relatedEventIds) && tags.length === 0 && relatedEventIds.length === 0) {
    errors.push(`${named}: must carry at least one tag or related event id — an empty overlay fills nothing`)
  }

  if (typeof item.eventId === 'string' && Number.isInteger(item.year)) {
    const key = `${item.eventId}\u0000${item.year}`
    if (seenEventYears.has(key)) {
      errors.push(`${named}: event "${item.eventId}" already has a ${item.year} overlay`)
    } else {
      seenEventYears.add(key)
    }
  }
}

/**
 * Validates the optional `eventDetailOverlays` section. Absent is fine. A non-empty one in
 * `content.json` is a hard error, stronger than the `mock-` prefix fence, for the same reason
 * `eduEventTimes` is: invented tags and related cards published to `content.json` would be
 * live on a production Session Detail within a minute of a push to `main`.
 */
function validateEventDetailOverlays(overlaysField, errors, warnings, mock) {
  if (overlaysField === undefined) return

  if (!isPlainObject(overlaysField)) {
    errors.push('eventDetailOverlays must be an object with an entries array')
    return
  }
  for (const key of Object.keys(overlaysField)) {
    if (key !== 'entries') errors.push(`eventDetailOverlays has unknown field "${key}"`)
  }
  if (!Array.isArray(overlaysField.entries)) {
    errors.push('eventDetailOverlays.entries must be an array')
    return
  }

  const entries = overlaysField.entries

  if (!mock && entries.length > 0) {
    errors.push(
      `eventDetailOverlays.entries carries ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} in content.json — this section is a testing aid and may carry rows in content.mock.json only. Invented tags and related events would otherwise land on a production Session Detail within a minute of a push to main.`,
    )
    return
  }

  const seenIds = new Set()
  const seenEventYears = new Set()
  entries.forEach((item, index) => validateEventDetailOverlay(item, index, seenIds, seenEventYears, errors, mock))

  warnOlderYears(entries, 'eventDetailOverlays.entries', warnings)

  if (entries.length > 0) {
    warnings.push(
      `eventDetailOverlays: ${entries.length} invented Details overlay(s) — a testing aid for Session Detail tags and related events, never content. No production build may read this section, and it must be deleted once the 2027 feeds serve those fields.`,
    )
  }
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
    if (!TOP_LEVEL_SECTIONS.includes(key)) {
      errors.push(`unknown top-level field "${key}"`)
    }
  }
  if ('revision' in doc || 'updatedAt' in doc) {
    warnings.push('draft contains "revision" or "updatedAt" — these are stamped by publish.mjs and will be overwritten')
  }

  // Validated before the banners/sponsors early return, so a draft with a broken
  // banners block still reports everything wrong with its POI, closure, shuttle, link,
  // venue-category and EDU-time rows in the same run.
  const poiEntries = validatePois(doc.pois, assetsDir, errors, warnings, mock)
  validateClosures(doc.closures, errors, warnings, mock)
  validateShuttles(doc.shuttles, errors, warnings, mock)
  validateLinks(doc.links, errors, warnings, mock)
  validateVenueCategories(doc.venueCategories, errors, warnings, mock)
  validateEduEventTimes(doc.eduEventTimes, errors, warnings, mock)
  validateEventDetailOverlays(doc.eventDetailOverlays, errors, warnings, mock)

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
