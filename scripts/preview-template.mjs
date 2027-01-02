// Renders the published document to a static preview page: what you see
// here is what the phones get, including the behavior badges for the
// pathological cases the validator only warns about.

import {byOrderThenId, CTA_ALLOWLIST, HTTPS_URL_PATTERN} from './lib/rules.mjs'

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function isAllowedCta(url) {
  return typeof url === 'string' && HTTPS_URL_PATTERN.test(url) && CTA_ALLOWLIST.some(prefix => url.startsWith(prefix))
}

function bannerCard(banner) {
  const badges = []
  let imageHtml = '<div class="no-image">no image</div>'
  if (banner.imageUrl !== null) {
    imageHtml = `<img src="${escapeHtml(banner.imageUrl)}" alt="" class="banner-image" />`
  } else {
    badges.push('<span class="badge">no image</span>')
  }

  let ctaHtml = ''
  if (banner.ctaUrl === null) {
    badges.push('<span class="badge badge-warn">no CTA — not tappable</span>')
  } else if (!isAllowedCta(banner.ctaUrl)) {
    badges.push('<span class="badge badge-dead">DEAD CTA — outside the app&#39;s allow-list, will not open</span>')
    ctaHtml = '<span class="chevron chevron-dead">&rsaquo;</span>'
  } else {
    ctaHtml = '<span class="chevron">&rsaquo;</span>'
  }

  const background = banner.backgroundColor ?? 'transparent'
  const colorBadge = banner.backgroundColor === null ? '<span class="badge">invalid color — renders with no background</span>' : ''

  return `
    <div class="banner-card" style="background-color: ${escapeHtml(background)}">
      ${imageHtml}
      <div class="banner-body">
        <div class="banner-title">${escapeHtml(banner.title)}</div>
        <div class="banner-description">${escapeHtml(banner.description)}</div>
      </div>
      ${ctaHtml}
      <div class="badges">${badges.join('')}${colorBadge}</div>
    </div>`
}

function sponsorRow(sponsor, dropped) {
  const classes = dropped ? 'sponsor dropped' : 'sponsor'
  const badge = dropped ? '<span class="badge badge-warn">dropped — will not appear in the app</span>' : ''
  const restriction =
    Array.isArray(sponsor.badges) && sponsor.badges.length > 0
      ? `<span class="badge">Restricted: ${escapeHtml(sponsor.badges.join(', '))}</span>`
      : ''
  return `<div class="${classes}">${escapeHtml(sponsor.name)}${badge}${restriction}</div>`
}

/** One POI row: enough to confirm a spreadsheet edit actually landed, not a map. */
function poiRow(poi) {
  const categories = Array.isArray(poi.categories) ? poi.categories.join(', ') : '—'
  const coords = typeof poi.latitude === 'number' && typeof poi.longitude === 'number' ? `${poi.latitude}, ${poi.longitude}` : '—'
  const windowText =
    poi.activeFrom || poi.activeTo ? `${poi.activeFrom ?? 'always'} → ${poi.activeTo ?? 'always'}` : 'always on'
  return `<div class="poi">
    <div><strong>${escapeHtml(poi.name)}</strong> <span class="poi-meta">${escapeHtml(poi.id)}</span></div>
    <div class="poi-meta">${escapeHtml(categories)} &middot; ${escapeHtml(coords)} &middot; ${escapeHtml(String(poi.year))} &middot; ${escapeHtml(
      Array.isArray(poi.scopes) ? poi.scopes.join('/') : '—',
    )} &middot; ${escapeHtml(windowText)}</div>
  </div>`
}

/**
 * One closure row. The preview is a list, not a map, so the path is summarised by its
 * point count and its endpoints — enough to confirm an edit landed and to spot a path
 * that collapsed to a single point. Coordinates are shown `latitude, longitude`, the
 * order this document stores them in (deliberately not GeoJSON's).
 */
function closureRow(closure) {
  const path = Array.isArray(closure.path) ? closure.path : []
  const point = p => (Array.isArray(p) && p.length === 2 ? `${p[0]}, ${p[1]}` : '—')
  const pathText = path.length === 0 ? 'no path' : `${path.length} point(s): ${point(path[0])} → ${point(path[path.length - 1])}`
  const windows = Array.isArray(closure.windows) ? closure.windows : []
  const windowText =
    windows.length === 0
      ? 'no windows — never active'
      : windows
          .map(w => {
            if (w === null || typeof w !== 'object') return '—'
            const overnight = typeof w.from === 'string' && typeof w.to === 'string' && w.to <= w.from
            return `${escapeHtml(String(w.date))} ${escapeHtml(String(w.from))}–${escapeHtml(String(w.to))}${overnight ? ' (next day)' : ''}`
          })
          .join(' &middot; ')
  return `<div class="poi">
    <div><strong>${escapeHtml(closure.name)}</strong> <span class="poi-meta">${escapeHtml(closure.id)}</span></div>
    <div>${escapeHtml(closure.extent ?? '—')}</div>
    <div class="poi-meta">${escapeHtml(pathText)} &middot; ${escapeHtml(String(closure.year))} &middot; ${escapeHtml(
      Array.isArray(closure.scopes) ? closure.scopes.join('/') : '—',
    )}</div>
    <div class="poi-meta">${windowText}</div>
    <div class="poi-meta">updated ${escapeHtml(String(closure.updatedAt ?? '—'))}</div>
  </div>`
}

/**
 * One shuttle route row. The path is summarised the same way a closure's is — point count and
 * endpoints, `latitude, longitude` — and the stops it calls at are listed by id, so a broken
 * cross-reference is visible here as well as being a validation error.
 */
function shuttleRouteRow(route) {
  const path = Array.isArray(route.path) ? route.path : []
  const point = p => (Array.isArray(p) && p.length === 2 ? `${p[0]}, ${p[1]}` : '—')
  const pathText = path.length === 0 ? 'no path' : `${path.length} point(s): ${point(path[0])} → ${point(path[path.length - 1])}`
  const stops = Array.isArray(route.stopIds) ? route.stopIds : []
  const windows = Array.isArray(route.windows) ? route.windows : []
  const windowText =
    windows.length === 0
      ? 'no published service hours'
      : windows
          .map(w => {
            if (w === null || typeof w !== 'object') return '—'
            const overnight = typeof w.from === 'string' && typeof w.to === 'string' && w.to <= w.from
            return `${escapeHtml(String(w.date))} ${escapeHtml(String(w.from))}–${escapeHtml(String(w.to))}${overnight ? ' (next day)' : ''}`
          })
          .join(' &middot; ')
  const swatch =
    typeof route.color === 'string' ? `<span class="swatch" style="background-color: ${escapeHtml(route.color)}"></span>` : ''
  return `<div class="poi">
    <div>${swatch}<strong>${escapeHtml(route.name)}</strong> <span class="poi-meta">${escapeHtml(route.id)}</span></div>
    <div class="poi-meta">${escapeHtml(pathText)} &middot; ${escapeHtml(String(route.year))} &middot; ${escapeHtml(
      Array.isArray(route.scopes) ? route.scopes.join('/') : '—',
    )}</div>
    <div class="poi-meta">${stops.length} stop(s): ${escapeHtml(stops.join(', ')) || '—'}</div>
    <div class="poi-meta">${windowText}</div>
    <div class="poi-meta">updated ${escapeHtml(String(route.updatedAt ?? '—'))}</div>
  </div>`
}

/** One shuttle stop: a point, like a POI row, plus the routes that call at it. */
function shuttleStopRow(stop) {
  const coords = typeof stop.latitude === 'number' && typeof stop.longitude === 'number' ? `${stop.latitude}, ${stop.longitude}` : '—'
  const routes = Array.isArray(stop.routeIds) ? stop.routeIds : []
  return `<div class="poi">
    <div><strong>${escapeHtml(stop.name)}</strong> <span class="poi-meta">${escapeHtml(stop.id)}</span></div>
    <div class="poi-meta">${escapeHtml(coords)} &middot; ${escapeHtml(String(stop.year))} &middot; ${escapeHtml(
      Array.isArray(stop.scopes) ? stop.scopes.join('/') : '—',
    )} &middot; routes: ${escapeHtml(routes.join(', ')) || '—'}</div>
  </div>`
}

/**
 * One event link row. The event id is shown as written, because it is the only thing binding
 * the row to an event and nothing in this document can check that the event exists.
 */
function linkRow(link) {
  return `<div class="poi">
    <div><strong>${escapeHtml(link.label)}</strong> <span class="poi-meta">${escapeHtml(link.id)}</span></div>
    <div class="poi-meta">${escapeHtml(String(link.kind))} &middot; event ${escapeHtml(String(link.eventId))} &middot; ${escapeHtml(
      String(link.year),
    )} &middot; ${escapeHtml(Array.isArray(link.scopes) ? link.scopes.join('/') : '—')}</div>
    <div class="poi-meta">${escapeHtml(String(link.url))}</div>
  </div>`
}

/**
 * One venue-category row. The venue id is shown as written and there is deliberately **no**
 * name, coordinate or address column: this section overlays categories onto the real venues
 * feed, and nothing in this document can say where `V0230` is — or check that it exists.
 */
function venueCategoryRow(entry) {
  const categories = Array.isArray(entry.categories) ? entry.categories.join(', ') : '—'
  return `<div class="poi">
    <div><strong>venue ${escapeHtml(String(entry.venueId))}</strong> <span class="poi-meta">${escapeHtml(entry.id)}</span></div>
    <div class="poi-meta">${escapeHtml(categories)} &middot; ${escapeHtml(String(entry.year))} &middot; ${escapeHtml(
      Array.isArray(entry.scopes) ? entry.scopes.join('/') : '—',
    )}</div>
    ${entry.description ? `<div class="poi-meta">${escapeHtml(String(entry.description))}</div>` : ''}
    <div class="poi-meta">updated ${escapeHtml(String(entry.updatedAt ?? '—'))}</div>
  </div>`
}

/**
 * One Details overlay. Tags and related ids are shown as authored — including the `MOCK · `
 * prefix on every mocked tag — because that prefix is the visible fence, not decoration.
 */
function eventDetailOverlayRow(entry) {
  const tags = Array.isArray(entry.tags) ? entry.tags.join(', ') : '—'
  const related = Array.isArray(entry.relatedEventIds) ? entry.relatedEventIds.join(', ') : '—'
  return `<div class="poi">
    <div><strong>event ${escapeHtml(String(entry.eventId))}</strong> <span class="poi-meta">${escapeHtml(entry.id)}</span></div>
    <div class="poi-meta">tags: ${escapeHtml(tags || 'none')} &middot; related: ${escapeHtml(related || 'none')}</div>
    <div class="poi-meta">${escapeHtml(String(entry.year))} &middot; ${escapeHtml(
      Array.isArray(entry.scopes) ? entry.scopes.join('/') : '—',
    )}</div>
    <div class="poi-meta">updated ${escapeHtml(String(entry.updatedAt ?? '—'))}</div>
  </div>`
}

/**
 * One EDU session time. The window is shown as the author wrote it — a festival day plus local
 * 24-hour times, never converted — because converting it here is exactly the mistake the format
 * exists to prevent. A missing `to` reads "no published end time", as a route's absent service
 * hours do.
 */
function eduEventTimeRow(entry) {
  const window = entry.window !== null && typeof entry.window === 'object' ? entry.window : {}
  const hasFrom = typeof window.from === 'string'
  const windowText = !hasFrom
    ? 'no window'
    : `${escapeHtml(String(window.date))} ${escapeHtml(window.from)}–${typeof window.to === 'string' ? escapeHtml(window.to) : 'no published end time'}`
  return `<div class="poi">
    <div><strong>event ${escapeHtml(String(entry.eventId))}</strong> <span class="poi-meta">${escapeHtml(entry.id)}</span></div>
    <div class="poi-meta">${windowText} &middot; ${escapeHtml(String(entry.year))} &middot; ${escapeHtml(
      Array.isArray(entry.scopes) ? entry.scopes.join('/') : '—',
    )}</div>
    <div class="poi-meta">updated ${escapeHtml(String(entry.updatedAt ?? '—'))}</div>
  </div>`
}

export function renderPreview(document, warnings = []) {
  const poiEntries = [...(document.pois?.entries ?? [])].sort(byOrderThenId)
  const closureEntries = [...(document.closures?.entries ?? [])].sort(byOrderThenId)
  const shuttleRoutes = [...(document.shuttles?.routes ?? [])].sort(byOrderThenId)
  const shuttleStops = [...(document.shuttles?.stops ?? [])].sort(byOrderThenId)
  const linkEntries = [...(document.links?.entries ?? [])].sort(byOrderThenId)
  const venueCategoryEntries = [...(document.venueCategories?.entries ?? [])].sort(byOrderThenId)
  const eduEventTimeEntries = [...(document.eduEventTimes?.entries ?? [])].sort(byOrderThenId)
  const eventDetailOverlayEntries = [...(document.eventDetailOverlays?.entries ?? [])].sort(byOrderThenId)
  const clubhouseBanners = [...document.banners.clubhouse].sort(byOrderThenId)
  const loggedOutBanners = [...document.banners.loggedOut].sort(byOrderThenId)
  const commonBanners = [...document.banners.common].sort(byOrderThenId)
  const totalBanners = clubhouseBanners.length + loggedOutBanners.length + commonBanners.length

  // Defensive, belt-and-braces: masterSponsors.length > 1 is a hard validation
  // error, but this still picks by (order, id) and demotes the rest to major
  // for display, mirroring the mobile app's own defensive posture.
  const taggedMaster = document.sponsors.masterSponsors.map(s => ({...s, isMaster: true}))
  const taggedMajor = document.sponsors.majorSponsors.map(s => ({...s, isMaster: false}))
  const sortedAll = [...taggedMaster, ...taggedMajor].sort(byOrderThenId)
  const sortedValid = sortedAll.filter(s => s.logoUrl !== null)

  const masterIndex = sortedValid.findIndex(s => s.isMaster)
  const master = masterIndex === -1 ? null : sortedValid[masterIndex]
  const major = sortedValid.filter((_, index) => index !== masterIndex)
  const droppedSponsors = sortedAll.filter(s => s.logoUrl === null)
  const sponsors = sortedAll

  const warningsHtml =
    warnings.length === 0
      ? '<p class="no-warnings">no warnings</p>'
      : `<ul class="warnings">${warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Chronos content preview — revision ${document.revision}</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; max-width: 640px; margin: 0 auto; padding: 24px; color: #111; }
  header { margin-bottom: 24px; }
  h1 { font-size: 18px; }
  .banner-card { position: relative; border-radius: 16px; padding: 16px; margin-bottom: 16px; display: flex; align-items: center; gap: 12px; color: #fff; }
  .banner-image { width: 48px; height: 48px; border-radius: 8px; object-fit: cover; }
  .no-image { width: 48px; height: 48px; border-radius: 8px; background: rgba(255,255,255,0.2); display: flex; align-items: center; justify-content: center; font-size: 10px; }
  .banner-title { font-weight: bold; }
  .banner-description { font-size: 13px; opacity: 0.85; }
  .chevron { margin-left: auto; font-size: 24px; }
  .chevron-dead { text-decoration: line-through; opacity: 0.5; }
  .badges { position: absolute; bottom: -8px; left: 16px; display: flex; gap: 4px; flex-wrap: wrap; }
  .badge { font-size: 10px; background: #eee; color: #333; border-radius: 4px; padding: 2px 6px; }
  .badge-warn { background: #fff3cd; }
  .badge-dead { background: #f8d7da; }
  .sponsor { padding: 8px 0; border-bottom: 1px solid #eee; }
  .poi { padding: 8px 0; border-bottom: 1px solid #eee; font-size: 13px; }
  .poi-meta { color: #666; font-size: 12px; }
  .swatch { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; border: 1px solid #ccc; }
  .sponsor.dropped { text-decoration: line-through; opacity: 0.5; }
  .warnings { font-size: 13px; color: #a00; }
  .no-warnings { font-size: 13px; color: #090; }
  section { margin-bottom: 32px; }
</style>
</head>
<body>
  <header>
    <h1>Chronos content — revision ${document.revision}</h1>
    <p>Published ${escapeHtml(document.updatedAt)} &middot; ${totalBanners} banner(s) &middot; ${sponsors.length} sponsor(s) &middot; ${poiEntries.length} POI(s) &middot; ${closureEntries.length} closure(s) &middot; ${shuttleRoutes.length} shuttle route(s) &middot; ${shuttleStops.length} stop(s) &middot; ${linkEntries.length} event link(s) &middot; ${venueCategoryEntries.length} venue categor${venueCategoryEntries.length === 1 ? 'y' : 'ies'} &middot; ${eduEventTimeEntries.length} EDU session time(s) &middot; ${eventDetailOverlayEntries.length} Details overlay(s)</p>
    ${warningsHtml}
  </header>
  <section>
    <h2>Banners</h2>
    <h3>Common</h3>
    ${commonBanners.map(bannerCard).join('\n')}
    <h3>Clubhouse</h3>
    ${clubhouseBanners.map(bannerCard).join('\n')}
    <h3>Logged Out</h3>
    ${loggedOutBanners.map(bannerCard).join('\n')}
  </section>
  <section>
    <h2>Sponsors</h2>
    <h3>Master</h3>
    ${master ? sponsorRow(master, false) : '<p>none</p>'}
    <h3>Major</h3>
    ${major.map(s => sponsorRow(s, false)).join('\n')}
    ${droppedSponsors.map(s => sponsorRow(s, true)).join('\n')}
  </section>
  <section>
    <h2>Map POIs</h2>
    ${poiEntries.length === 0 ? '<p>none</p>' : poiEntries.map(poiRow).join('\n')}
  </section>
  <section>
    <h2>Street closures</h2>
    ${closureEntries.length === 0 ? '<p>none</p>' : closureEntries.map(closureRow).join('\n')}
  </section>
  <section>
    <h2>Shuttle routes</h2>
    ${shuttleRoutes.length === 0 ? '<p>none</p>' : shuttleRoutes.map(shuttleRouteRow).join('\n')}
    <h3>Stops</h3>
    ${shuttleStops.length === 0 ? '<p>none</p>' : shuttleStops.map(shuttleStopRow).join('\n')}
  </section>
  <section>
    <h2>Event links</h2>
    ${linkEntries.length === 0 ? '<p>none</p>' : linkEntries.map(linkRow).join('\n')}
  </section>
  <section>
    <h2>Venue categories</h2>
    <p class="poi-meta">An overlay on the venues feed: a venue id plus its categories, and deliberately no name, coordinates or address.</p>
    ${venueCategoryEntries.length === 0 ? '<p>none</p>' : venueCategoryEntries.map(venueCategoryRow).join('\n')}
  </section>
  <section>
    <h2>EDU session times</h2>
    <p class="poi-meta">A preview-mode testing aid, never content: invented dates and times for SXSW EDU, which serves none while it is in preview mode. No production build may read this section.</p>
    ${eduEventTimeEntries.length === 0 ? '<p>none</p>' : eduEventTimeEntries.map(eduEventTimeRow).join('\n')}
  </section>
  <section>
    <h2>Session Detail overlays</h2>
    <p class="poi-meta">A testing aid, never content: invented tags and related event ids for Session Detail, which the 2027 feeds do not serve. No production build may read this section. Every mocked tag is prefixed <code>MOCK · </code>.</p>
    ${eventDetailOverlayEntries.length === 0 ? '<p>none</p>' : eventDetailOverlayEntries.map(eventDetailOverlayRow).join('\n')}
  </section>
</body>
</html>
`
}
