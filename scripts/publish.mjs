#!/usr/bin/env node
// Builds the published artifacts from the drafts: resolves asset: references to
// content-hashed images, stamps revision/updatedAt, renders the preview page.
// Run after validate.mjs has passed.
//
// Two documents are published side by side into the same gh-pages tree, sharing one
// images/ directory:
//
//   content.json       → content.json      + index.html
//   content.mock.json  → content.mock.json + index.mock.html
//
// content.mock.json carries invented data in the real structure so SCHED-4714 and
// SCHED-4715 can be built and QA'd before SXSW delivers the POI data. It is a separate
// *file* rather than extra rows because every build, qa and production alike, reads
// `content.json` from this tree — see the header of scripts/validate.mjs. Each file
// keeps its own revision counter, and either can publish without the other changing.

import {createHash} from 'node:crypto'
import {copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname, isAbsolute, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {ASSET_PATTERN, byOrderThenId, checkAsset} from './lib/rules.mjs'
import {renderPreview} from './preview-template.mjs'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
// raw.githubusercontent.com needs no GitHub Pages setup/admin access (unlike
// sxsw.github.io, which requires repo-settings permission we don't have) —
// it serves any file from any branch of a public repo directly.
export const PUBLIC_BASE_URL = 'https://raw.githubusercontent.com/sxsw/chronos-content/gh-pages'

const BANNER_FIELDS = ['id', 'title', 'description', 'backgroundColor', 'imageUrl', 'ctaUrl', 'order']
const SPONSOR_FIELDS = ['id', 'name', 'logoUrl', 'linkUrl', 'order', 'badges']
const POI_FIELDS = ['id', 'name', 'categories', 'year', 'scopes', 'latitude', 'longitude', 'activeFrom', 'activeTo', 'iconUrl', 'description', 'order']
const CLOSURE_FIELDS = ['id', 'name', 'extent', 'year', 'scopes', 'path', 'windows', 'updatedAt', 'description', 'order']
const SHUTTLE_ROUTE_FIELDS = ['id', 'name', 'year', 'scopes', 'path', 'stopIds', 'color', 'windows', 'updatedAt', 'description', 'order']
const SHUTTLE_STOP_FIELDS = ['id', 'name', 'year', 'scopes', 'latitude', 'longitude', 'routeIds', 'updatedAt', 'description', 'order']
const LINK_FIELDS = ['id', 'eventId', 'kind', 'label', 'url', 'year', 'scopes', 'updatedAt', 'order']
const VENUE_CATEGORY_FIELDS = ['id', 'venueId', 'categories', 'year', 'scopes', 'updatedAt', 'description', 'order']
const EDU_EVENT_TIME_FIELDS = ['id', 'eventId', 'window', 'year', 'scopes', 'updatedAt', 'order']
const EVENT_DETAIL_OVERLAY_FIELDS = ['id', 'eventId', 'tags', 'relatedEventIds', 'year', 'scopes', 'updatedAt', 'order']

/** `pois` is optional in a draft — a document written before the POI contract still publishes. */
function draftPoiEntries(draft) {
  return Array.isArray(draft?.pois?.entries) ? draft.pois.entries : []
}

/** `closures` is optional in a draft, exactly as `pois` was when it was introduced. */
function draftClosureEntries(draft) {
  return Array.isArray(draft?.closures?.entries) ? draft.closures.entries : []
}

/** `shuttles` is optional in a draft, and has two lists rather than one. */
function draftShuttleRoutes(draft) {
  return Array.isArray(draft?.shuttles?.routes) ? draft.shuttles.routes : []
}

function draftShuttleStops(draft) {
  return Array.isArray(draft?.shuttles?.stops) ? draft.shuttles.stops : []
}

/** `links` is optional in a draft, exactly as `pois` and `closures` were. */
function draftLinkEntries(draft) {
  return Array.isArray(draft?.links?.entries) ? draft.links.entries : []
}

/** `venueCategories` overlays the real venues feed; optional in a draft like every other section. */
function draftVenueCategoryEntries(draft) {
  return Array.isArray(draft?.venueCategories?.entries) ? draft.venueCategories.entries : []
}

/**
 * `eduEventTimes` is optional too, and in `content.json` it is also always *empty* — the
 * validator refuses a row there outright, so publish never has one to carry.
 */
function draftEduEventTimeEntries(draft) {
  return Array.isArray(draft?.eduEventTimes?.entries) ? draft.eduEventTimes.entries : []
}

/**
 * `eventDetailOverlays` is optional too, and in `content.json` it is also always *empty* — the
 * validator refuses a row there outright, so publish never has one to carry.
 */
function draftEventDetailOverlayEntries(draft) {
  return Array.isArray(draft?.eventDetailOverlays?.entries) ? draft.eventDetailOverlays.entries : []
}

/**
 * **Authored `updatedAt`, not stamped**, and the rule is one line: `stampUpdatedAt` exists
 * only for the image cache-busting contract `buildImageSource` depends on (content-image.ts),
 * so a section that carries no image is never stamped. `closures`, `shuttles`, `links`,
 * `venueCategories`, `eduEventTimes` and `eventDetailOverlays` all carry none.
 *
 * For a closure the field is also content in its own right — the "last updated" line the detail
 * sheet shows the attendee ("Friday, March 12, 2027 9:41 AM"), which only the editor knows — so
 * stamping it would replace real content with a publish time. For routes, stops, links, venue
 * categories and EDU session times it is the editor's own freshness signal. In every case the
 * field is passed through untouched, and a change to it does bump the document's revision.
 */
function rewriteAuthored(item, fields) {
  return {...pick(item, fields), order: item.order ?? 0}
}

function pick(obj, fields) {
  const result = {}
  for (const field of fields) result[field] = obj[field]
  return result
}

/** Resolves one `imageUrl`/`logoUrl` value to its final public URL, hashing and copying the asset if needed. */
function resolveImageRef(value, assetsDir, outImagesDir, warnings) {
  if (value === null) return null
  const match = ASSET_PATTERN.exec(value)
  if (!match) return value // already a plain https:// URL, passed through untouched

  const filename = match[1]
  const result = checkAsset(filename, assetsDir)
  if (!result.ok) {
    // validate.mjs should have already failed the run on this; defensive only.
    throw new Error(result.error)
  }

  const hash = createHash('sha256').update(result.bytes).digest('hex').slice(0, 16)
  const ext = result.type === 'jpeg' ? 'jpg' : result.type
  const hashedName = `${hash}.${ext}`

  mkdirSync(outImagesDir, {recursive: true})
  const destPath = join(outImagesDir, hashedName)
  if (!existsSync(destPath)) {
    copyFileSync(join(assetsDir, filename), destPath)
  }

  return `${PUBLIC_BASE_URL}/images/${hashedName}`
}

function withoutUpdatedAt(item) {
  const {updatedAt, ...rest} = item
  return rest
}

function stableStringify(item, fields) {
  return JSON.stringify(pick(item, fields))
}

/**
 * Stamps each item's `updatedAt`: an unchanged item (comparing every field but
 * `updatedAt`) keeps its previous timestamp; a new or changed item gets `now`.
 * This is the cache-busting contract `buildImageSource` depends on
 * (content-image.ts) — get it wrong and either every publish re-downloads
 * every image, or a replaced image never appears.
 */
function stampUpdatedAt(items, previousItems, fields, now) {
  const previousById = new Map(previousItems.map(item => [item.id, item]))
  return items.map(item => {
    const previous = previousById.get(item.id)
    if (previous && stableStringify(withoutUpdatedAt(previous), fields) === stableStringify(item, fields)) {
      return {...item, updatedAt: previous.updatedAt ?? now}
    }
    return {...item, updatedAt: now}
  })
}

function serialize(doc) {
  const clubhouse = doc.banners.clubhouse.map(item => pick(item, [...BANNER_FIELDS, 'updatedAt']))
  const loggedOut = doc.banners.loggedOut.map(item => pick(item, [...BANNER_FIELDS, 'updatedAt']))
  const common = doc.banners.common.map(item => pick(item, [...BANNER_FIELDS, 'updatedAt']))
  const masterSponsors = doc.sponsors.masterSponsors.map(item => pick(item, [...SPONSOR_FIELDS, 'updatedAt']))
  const majorSponsors = doc.sponsors.majorSponsors.map(item => pick(item, [...SPONSOR_FIELDS, 'updatedAt']))
  const poiEntries = (doc.pois?.entries ?? []).map(item => pick(item, [...POI_FIELDS, 'updatedAt']))
  const closureEntries = (doc.closures?.entries ?? []).map(item => pick(item, CLOSURE_FIELDS))
  const shuttleRoutes = (doc.shuttles?.routes ?? []).map(item => pick(item, SHUTTLE_ROUTE_FIELDS))
  const shuttleStops = (doc.shuttles?.stops ?? []).map(item => pick(item, SHUTTLE_STOP_FIELDS))
  const linkEntries = (doc.links?.entries ?? []).map(item => pick(item, LINK_FIELDS))
  const venueCategoryEntries = (doc.venueCategories?.entries ?? []).map(item => pick(item, VENUE_CATEGORY_FIELDS))
  const eduEventTimeEntries = (doc.eduEventTimes?.entries ?? []).map(item => pick(item, EDU_EVENT_TIME_FIELDS))
  const eventDetailOverlayEntries = (doc.eventDetailOverlays?.entries ?? []).map(item => pick(item, EVENT_DETAIL_OVERLAY_FIELDS))
  return {
    revision: doc.revision,
    updatedAt: doc.updatedAt,
    banners: {
      clubhouse: [...clubhouse].sort(byOrderThenId),
      loggedOut: [...loggedOut].sort(byOrderThenId),
      common: [...common].sort(byOrderThenId),
    },
    sponsors: {
      masterSponsors: [...masterSponsors].sort(byOrderThenId),
      majorSponsors: [...majorSponsors].sort(byOrderThenId),
    },
    pois: {
      entries: [...poiEntries].sort(byOrderThenId),
    },
    closures: {
      entries: [...closureEntries].sort(byOrderThenId),
    },
    shuttles: {
      routes: [...shuttleRoutes].sort(byOrderThenId),
      stops: [...shuttleStops].sort(byOrderThenId),
    },
    links: {
      entries: [...linkEntries].sort(byOrderThenId),
    },
    venueCategories: {
      entries: [...venueCategoryEntries].sort(byOrderThenId),
    },
    eduEventTimes: {
      entries: [...eduEventTimeEntries].sort(byOrderThenId),
    },
    eventDetailOverlays: {
      entries: [...eventDetailOverlayEntries].sort(byOrderThenId),
    },
  }
}

function withoutRevisionMetadata(doc) {
  const {revision, updatedAt, ...rest} = serialize(doc)
  void revision
  void updatedAt
  return rest
}

export function publish({
  draft,
  assetsDir,
  previous,
  outDir,
  now = new Date().toISOString(),
  warnings = [],
} = {}) {
  const outImagesDir = join(outDir, 'images')

  const rewriteBanner = banner => ({
    ...pick(banner, BANNER_FIELDS),
    imageUrl: resolveImageRef(banner.imageUrl, assetsDir, outImagesDir, warnings),
  })
  const rewrittenClubhouseBanners = draft.banners.clubhouse.map(rewriteBanner)
  const rewrittenLoggedOutBanners = draft.banners.loggedOut.map(rewriteBanner)
  const rewrittenCommonBanners = draft.banners.common.map(rewriteBanner)
  const rewriteSponsor = sponsor => ({
    ...pick(sponsor, SPONSOR_FIELDS),
    logoUrl: resolveImageRef(sponsor.logoUrl, assetsDir, outImagesDir, warnings),
  })
  const rewrittenMasterSponsors = draft.sponsors.masterSponsors.map(rewriteSponsor)
  const rewrittenMajorSponsors = draft.sponsors.majorSponsors.map(rewriteSponsor)
  const rewritePoi = poi => ({
    ...pick(poi, POI_FIELDS),
    iconUrl: resolveImageRef(poi.iconUrl ?? null, assetsDir, outImagesDir, warnings),
  })
  const rewrittenPoiEntries = draftPoiEntries(draft).map(rewritePoi)
  const rewrittenClosureEntries = draftClosureEntries(draft).map(closure => rewriteAuthored(closure, CLOSURE_FIELDS))
  const rewrittenShuttleRoutes = draftShuttleRoutes(draft).map(route => rewriteAuthored(route, SHUTTLE_ROUTE_FIELDS))
  const rewrittenShuttleStops = draftShuttleStops(draft).map(stop => rewriteAuthored(stop, SHUTTLE_STOP_FIELDS))
  const rewrittenLinkEntries = draftLinkEntries(draft).map(link => rewriteAuthored(link, LINK_FIELDS))
  const rewrittenVenueCategoryEntries = draftVenueCategoryEntries(draft).map(entry => rewriteAuthored(entry, VENUE_CATEGORY_FIELDS))
  const rewrittenEduEventTimeEntries = draftEduEventTimeEntries(draft).map(entry => rewriteAuthored(entry, EDU_EVENT_TIME_FIELDS))
  const rewrittenEventDetailOverlayEntries = draftEventDetailOverlayEntries(draft).map(entry => rewriteAuthored(entry, EVENT_DETAIL_OVERLAY_FIELDS))

  const previousClubhouseBanners = previous?.banners?.clubhouse ?? []
  const previousLoggedOutBanners = previous?.banners?.loggedOut ?? []
  const previousCommonBanners = previous?.banners?.common ?? []
  const previousMasterSponsors = previous?.sponsors?.masterSponsors ?? []
  const previousMajorSponsors = previous?.sponsors?.majorSponsors ?? []
  const previousPoiEntries = previous?.pois?.entries ?? []
  // An absent section in the previous document normalises to an empty one here, which is what
  // makes adding an empty section to a draft a no-op: the candidate and the previous document
  // compare byte-identical, so nothing publishes and the live revision stands.
  const previousClosureEntries = previous?.closures?.entries ?? []
  const previousShuttleRoutes = previous?.shuttles?.routes ?? []
  const previousShuttleStops = previous?.shuttles?.stops ?? []
  const previousLinkEntries = previous?.links?.entries ?? []
  const previousVenueCategoryEntries = previous?.venueCategories?.entries ?? []
  const previousEduEventTimeEntries = previous?.eduEventTimes?.entries ?? []
  const previousEventDetailOverlayEntries = previous?.eventDetailOverlays?.entries ?? []

  const stampedClubhouseBanners = stampUpdatedAt(rewrittenClubhouseBanners, previousClubhouseBanners, BANNER_FIELDS, now)
  const stampedLoggedOutBanners = stampUpdatedAt(rewrittenLoggedOutBanners, previousLoggedOutBanners, BANNER_FIELDS, now)
  const stampedCommonBanners = stampUpdatedAt(rewrittenCommonBanners, previousCommonBanners, BANNER_FIELDS, now)
  const stampedBanners = {clubhouse: stampedClubhouseBanners, loggedOut: stampedLoggedOutBanners, common: stampedCommonBanners}
  const stampedMasterSponsors = stampUpdatedAt(rewrittenMasterSponsors, previousMasterSponsors, SPONSOR_FIELDS, now)
  const stampedMajorSponsors = stampUpdatedAt(rewrittenMajorSponsors, previousMajorSponsors, SPONSOR_FIELDS, now)
  const stampedSponsors = {masterSponsors: stampedMasterSponsors, majorSponsors: stampedMajorSponsors}
  const stampedPoiEntries = stampUpdatedAt(rewrittenPoiEntries, previousPoiEntries, POI_FIELDS, now)
  const stampedPois = {entries: stampedPoiEntries}
  const closures = {entries: rewrittenClosureEntries}
  const shuttles = {routes: rewrittenShuttleRoutes, stops: rewrittenShuttleStops}
  const links = {entries: rewrittenLinkEntries}
  const venueCategories = {entries: rewrittenVenueCategoryEntries}
  const eduEventTimes = {entries: rewrittenEduEventTimeEntries}
  const eventDetailOverlays = {entries: rewrittenEventDetailOverlayEntries}

  const candidate = {
    revision: 0,
    updatedAt: now,
    banners: stampedBanners,
    sponsors: stampedSponsors,
    pois: stampedPois,
    closures,
    shuttles,
    links,
    venueCategories,
    eduEventTimes,
    eventDetailOverlays,
  }
  const previousForCompare = {
    revision: 0,
    updatedAt: now,
    banners: {clubhouse: previousClubhouseBanners, loggedOut: previousLoggedOutBanners, common: previousCommonBanners},
    sponsors: {masterSponsors: previousMasterSponsors, majorSponsors: previousMajorSponsors},
    pois: {entries: previousPoiEntries},
    closures: {entries: previousClosureEntries},
    shuttles: {routes: previousShuttleRoutes, stops: previousShuttleStops},
    links: {entries: previousLinkEntries},
    venueCategories: {entries: previousVenueCategoryEntries},
    eduEventTimes: {entries: previousEduEventTimeEntries},
    eventDetailOverlays: {entries: previousEventDetailOverlayEntries},
  }
  const unchanged = previous != null && JSON.stringify(withoutRevisionMetadata(candidate)) === JSON.stringify(withoutRevisionMetadata(previousForCompare))

  if (unchanged) {
    return {unchanged: true, document: previous}
  }

  const revision = (previous?.revision ?? 0) + 1
  const document = serialize({
    revision,
    updatedAt: now,
    banners: stampedBanners,
    sponsors: stampedSponsors,
    pois: stampedPois,
    closures,
    shuttles,
    links,
    venueCategories,
    eduEventTimes,
    eventDetailOverlays,
  })

  return {unchanged: false, document}
}

export function writeArtifact(outDir, document, warnings, {jsonName = 'content.json', previewName = 'index.html'} = {}) {
  mkdirSync(outDir, {recursive: true})
  mkdirSync(join(outDir, 'images'), {recursive: true})
  writeFileSync(join(outDir, jsonName), `${JSON.stringify(document, null, 2)}\n`)
  writeFileSync(join(outDir, '.nojekyll'), '')
  writeFileSync(join(outDir, previewName), renderPreview(document, warnings))
}

/**
 * The published documents, in the order they are built. Each one is a separate file in the
 * same gh-pages tree with its own revision counter, so publishing a mock-data change never
 * touches `content.json` and vice versa. `envVar` is how publish.yml names the revision in
 * its commit message.
 */
const DOCUMENTS = [
  {draftName: 'content.json', jsonName: 'content.json', previewName: 'index.html', envVar: 'REVISION'},
  {draftName: 'content.mock.json', jsonName: 'content.mock.json', previewName: 'index.mock.html', envVar: 'MOCK_REVISION'},
]

function parseArgs(argv) {
  const outIndex = argv.indexOf('--out')
  return {out: outIndex === -1 ? 'published' : argv[outIndex + 1]}
}

function main() {
  const {out} = parseArgs(process.argv.slice(2))
  const outDir = isAbsolute(out) ? out : join(REPO_ROOT, out)
  const assetsDir = join(REPO_ROOT, 'images-staging')

  const revisions = []
  let publishedAnything = false

  for (const {draftName, jsonName, previewName, envVar} of DOCUMENTS) {
    const draft = JSON.parse(readFileSync(join(REPO_ROOT, draftName), 'utf8'))
    const previousPath = join(outDir, jsonName)
    const previous = existsSync(previousPath) ? JSON.parse(readFileSync(previousPath, 'utf8')) : null

    const warnings = []
    const result = publish({draft, assetsDir, previous, outDir, warnings})

    // Each file is checked and written on its own: a mock-only change must still publish
    // when content.json has not moved, and must not rewrite content.json when it has not.
    if (result.unchanged) {
      console.log(`${jsonName}: nothing to publish`)
    } else {
      writeArtifact(outDir, result.document, warnings, {jsonName, previewName})
      console.log(`${jsonName}: published revision ${result.document.revision}`)
      publishedAnything = true
    }

    revisions.push(`${envVar}=${result.document.revision}`)
  }

  if (!publishedAnything) console.log('nothing to publish')

  const githubEnv = process.env.GITHUB_ENV
  if (githubEnv) {
    writeFileSync(githubEnv, `${revisions.join('\n')}\n`, {flag: 'a'})
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
}
