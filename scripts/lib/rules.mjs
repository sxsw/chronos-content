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
 */
export const POI_CATEGORIES = [
  'food',
  'merch',
  'info_desk',
  'activation',
  'ems',
  'first_aid',
  'police',
  'accessibility_desk',
  'shuttle_stop',
  'shuttle_route',
  'street_closure',
]

/**
 * Overlay categories draw as a line or a zone, never as a glyph (the prototype's art
 * spec: "Overlay layers are not icons… instead of a glyph deliver line/zone styles").
 * So an overlay entry must not be a `Point`, and every other category must be one —
 * which also makes an entry that mixes an overlay with an icon category an error,
 * with no invented precedence rule needed.
 */
export const POI_OVERLAY_CATEGORIES = ['shuttle_route', 'street_closure']

/** How the four safety keys roll up into one UI toggle. Display only; keys stay separate on the wire. */
export const POI_CATEGORY_GROUPS = {
  food: ['food'],
  merch: ['merch'],
  info: ['info_desk'],
  activations: ['activation'],
  safety: ['ems', 'first_aid', 'police', 'accessibility_desk'],
  shuttles: ['shuttle_stop', 'shuttle_route'],
  closures: ['street_closure'],
}

/** A festival can be SXSW or SXSW EDU; the mobile venue feed carries nothing to tell them apart. */
export const POI_SCOPES = ['sxsw', 'edu']

export const POI_GEOMETRY_TYPES = ['Point', 'LineString', 'Polygon']

/**
 * Austin, generously. Every layer in this contract is a downtown Austin festival
 * footprint, so anything outside this box is a typo — and because Austin's longitude
 * (about -97.74) is not a legal latitude at all, a `[lat, lon]` pair written in
 * spreadsheet order instead of GeoJSON's `[lon, lat]` always lands outside it.
 */
export const AUSTIN_BOUNDS = {minLon: -98.1, maxLon: -97.3, minLat: 30.0, maxLat: 30.6}

/** ISO-8601 with an explicit offset (`-05:00`, `-06:00` or `Z`). A bare local time would be read in the device's zone. */
export const ISO_OFFSET_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?([+-]\d{2}:\d{2}|Z)$/

const POI_FIELDS = ['id', 'name', 'categories', 'year', 'scopes', 'geometry', 'activeFrom', 'activeTo', 'iconUrl', 'description', 'order']

export const MIN_POI_YEAR = 2000
export const MAX_POI_YEAR = 2100

function isPosition(value) {
  return Array.isArray(value) && value.length === 2 && value.every(n => typeof n === 'number' && Number.isFinite(n))
}

function inBounds(lon, lat) {
  return lon >= AUSTIN_BOUNDS.minLon && lon <= AUSTIN_BOUNDS.maxLon && lat >= AUSTIN_BOUNDS.minLat && lat <= AUSTIN_BOUNDS.maxLat
}

/** Checks one `[lon, lat]` position: shape, legal ranges, Austin bounds, and the swapped-pair case by name. */
function validatePosition(value, label, where, errors) {
  if (!isPosition(value)) {
    errors.push(`${label}: ${where} must be a [longitude, latitude] pair of two finite numbers`)
    return
  }

  const [lon, lat] = value
  if (lon < -180 || lon > 180) {
    errors.push(`${label}: ${where} longitude ${lon} is outside -180..180`)
    return
  }
  if (lat < -90 || lat > 90) {
    errors.push(
      `${label}: ${where} latitude ${lat} is outside -90..90 — latitude and longitude look the wrong way round (GeoJSON order is [longitude, latitude], so Austin is about [-97.74, 30.26])`,
    )
    return
  }

  if (inBounds(lon, lat)) return

  if (inBounds(lat, lon)) {
    errors.push(
      `${label}: ${where} [${lon}, ${lat}] is outside Austin but [${lat}, ${lon}] is inside it — latitude and longitude are the wrong way round (GeoJSON order is [longitude, latitude])`,
    )
    return
  }

  errors.push(
    `${label}: ${where} [${lon}, ${lat}] is outside the Austin bounds (longitude ${AUSTIN_BOUNDS.minLon}..${AUSTIN_BOUNDS.maxLon}, latitude ${AUSTIN_BOUNDS.minLat}..${AUSTIN_BOUNDS.maxLat})`,
  )
}

function validateRing(ring, label, where, errors) {
  if (!Array.isArray(ring) || ring.length < 4) {
    errors.push(`${label}: ${where} must be a closed ring of at least 4 positions`)
    return
  }
  ring.forEach((position, i) => validatePosition(position, label, `${where}[${i}]`, errors))
  const [first] = ring
  const last = ring[ring.length - 1]
  if (isPosition(first) && isPosition(last) && (first[0] !== last[0] || first[1] !== last[1])) {
    errors.push(`${label}: ${where} is not closed — the last position must repeat the first`)
  }
}

/** Validates the GeoJSON-shaped `geometry` object and returns its `type`, or `null` if unusable. */
function validateGeometry(geometry, label, errors) {
  if (!isPlainObject(geometry)) {
    errors.push(`${label}: geometry must be an object with a type and coordinates`)
    return null
  }

  for (const key of Object.keys(geometry)) {
    if (key !== 'type' && key !== 'coordinates') {
      errors.push(`${label}: geometry has unknown field "${key}"`)
    }
  }

  const {type, coordinates} = geometry
  if (typeof type !== 'string' || !POI_GEOMETRY_TYPES.includes(type)) {
    errors.push(`${label}: geometry.type must be one of: ${POI_GEOMETRY_TYPES.join(', ')} (got ${JSON.stringify(type)})`)
    return null
  }

  if (type === 'Point') {
    validatePosition(coordinates, label, 'geometry.coordinates', errors)
  } else if (type === 'LineString') {
    if (!Array.isArray(coordinates) || coordinates.length < 2) {
      errors.push(`${label}: a LineString needs at least 2 positions in geometry.coordinates`)
    } else {
      coordinates.forEach((position, i) => validatePosition(position, label, `geometry.coordinates[${i}]`, errors))
    }
  } else {
    if (!Array.isArray(coordinates) || coordinates.length === 0) {
      errors.push(`${label}: a Polygon needs at least one ring in geometry.coordinates`)
    } else {
      coordinates.forEach((ring, i) => validateRing(ring, label, `geometry.coordinates[${i}]`, errors))
    }
  }

  return type
}

/** Validates `activeFrom`/`activeTo` and returns the parsed pair for the cross-checks. */
function validateWindow(item, label, errors) {
  const parsed = {from: null, to: null}

  for (const field of ['activeFrom', 'activeTo']) {
    const value = item[field]
    if (value === null || value === undefined) continue
    if (typeof value !== 'string' || !ISO_OFFSET_PATTERN.test(value) || Number.isNaN(Date.parse(value))) {
      errors.push(
        `${label}: ${field} must be null or an ISO-8601 timestamp with an explicit offset, e.g. "2027-03-16T18:00:00-05:00"`,
      )
      continue
    }
    parsed[field === 'activeFrom' ? 'from' : 'to'] = Date.parse(value)
  }

  if (parsed.from !== null && parsed.to !== null && parsed.to <= parsed.from) {
    errors.push(`${label}: activeTo (${item.activeTo}) must be after activeFrom (${item.activeFrom})`)
  }

  return parsed
}

function validatePoi(item, index, assetsDir, seenIds, errors, warnings) {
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

  const geometryType = validateGeometry(item.geometry, named, errors)

  // Overlay vs icon: an overlay must not be a Point, an icon category must be one.
  if (Array.isArray(categories) && geometryType !== null) {
    const overlays = categories.filter(c => POI_OVERLAY_CATEGORIES.includes(c))
    const icons = categories.filter(c => POI_CATEGORIES.includes(c) && !POI_OVERLAY_CATEGORIES.includes(c))
    if (overlays.length > 0 && geometryType === 'Point') {
      errors.push(
        `${named}: category "${overlays[0]}" is an overlay layer and needs a LineString or Polygon geometry, not a Point`,
      )
    }
    if (icons.length > 0 && geometryType !== 'Point') {
      errors.push(`${named}: category "${icons[0]}" draws an icon and needs a Point geometry, not a ${geometryType}`)
    }
  }

  const window = validateWindow(item, named, errors)
  if (Number.isInteger(item.year)) {
    for (const [field, timestamp] of [['activeFrom', window.from], ['activeTo', window.to]]) {
      if (timestamp === null) continue
      const windowYear = new Date(timestamp).getUTCFullYear()
      // A -05:00 window on 1 January would read as the previous year in UTC; allow ±1.
      if (Math.abs(windowYear - item.year) > 1) {
        warnings.push(`${named}: ${field} falls in ${windowYear} but year is ${item.year}`)
      }
    }
  }

  isValidImageRef(item.iconUrl ?? null, assetsDir, named, errors, 'iconUrl')
  if (Array.isArray(categories) && categories.every(c => POI_OVERLAY_CATEGORIES.includes(c)) && item.iconUrl) {
    warnings.push(`${named}: iconUrl is set but every category is an overlay layer — overlays draw no glyph, so the icon is ignored`)
  }

  if (typeof item.order !== 'number' || !Number.isFinite(item.order)) {
    errors.push(`${named}: order must be a finite number`)
  }

  return typeof id === 'string' ? id : null
}

/**
 * Validates the optional `pois` section. Absent is fine (a document predating this
 * contract); present means fully validated.
 */
function validatePois(poisField, assetsDir, errors, warnings) {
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
  entries.forEach((item, index) => validatePoi(item, index, assetsDir, seenIds, errors, warnings))

  const years = entries.filter(isPlainObject).map(item => item.year).filter(Number.isInteger)
  if (years.length > 0) {
    const currentYear = Math.max(...years)
    for (const [index, item] of entries.entries()) {
      if (isPlainObject(item) && Number.isInteger(item.year) && item.year < currentYear) {
        warnings.push(`pois.entries[${index}] (${item.id ?? '?'}): year ${item.year} is older than ${currentYear} — it will not render this festival`)
      }
    }

    // The mobile lead's point (14 Dec): a category key with no records is a layer the
    // app can only ever draw empty. Worth saying out loud at authoring time.
    const live = new Set()
    for (const item of entries) {
      if (!isPlainObject(item) || item.year !== currentYear || !Array.isArray(item.categories)) continue
      for (const category of item.categories) live.add(category)
    }
    for (const category of POI_CATEGORIES) {
      if (!live.has(category)) {
        warnings.push(`pois: category "${category}" has no entries for ${currentYear} — the app would render an always-empty layer`)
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
 */
export function validateDocument(doc, {assetsDir}) {
  const errors = []
  const warnings = []

  if (!isPlainObject(doc)) {
    return {errors: ['document must be an object'], warnings}
  }

  for (const key of Object.keys(doc)) {
    if (key !== 'banners' && key !== 'sponsors' && key !== 'pois') {
      errors.push(`unknown top-level field "${key}"`)
    }
  }
  if ('revision' in doc || 'updatedAt' in doc) {
    warnings.push('draft contains "revision" or "updatedAt" — these are stamped by publish.mjs and will be overwritten')
  }

  // Validated before the banners/sponsors early return, so a draft with a broken
  // banners block still reports everything wrong with its POI rows in the same run.
  const poiEntries = validatePois(doc.pois, assetsDir, errors, warnings)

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
