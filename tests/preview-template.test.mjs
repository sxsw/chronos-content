import {test} from 'node:test'
import assert from 'node:assert/strict'
import {renderPreview} from '../scripts/preview-template.mjs'

const document = {
  revision: 3,
  updatedAt: '2026-01-01T00:00:00.000Z',
  banners: {
  clubhouse: [],
  loggedOut: [],
  common: [
    {
      id: 'no-image',
      title: 'No Image Banner',
      description: 'd',
      backgroundColor: null,
      imageUrl: null,
      ctaUrl: null,
      order: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'dead-cta',
      title: 'Dead CTA Banner',
      description: 'd',
      backgroundColor: '#111',
      imageUrl: 'https://sxsw.github.io/chronos-content/images/abc.png',
      ctaUrl: 'https://example.com/off-allowlist',
      order: 0,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'tied-order-a',
      title: 'Tied A',
      description: 'd',
      backgroundColor: '#222',
      imageUrl: null,
      ctaUrl: 'https://schedule.sxsw.com/a',
      order: 5,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'tied-order-b',
      title: 'Tied B',
      description: 'd',
      backgroundColor: '#222',
      imageUrl: null,
      ctaUrl: 'https://schedule.sxsw.com/b',
      order: 5,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  },
  sponsors: {
    masterSponsors: [
      {
        id: 'master-sponsor',
        name: 'Master Sponsor',
        logoUrl: 'https://sxsw.github.io/chronos-content/images/logo.png',
        linkUrl: 'https://example.com',
        order: 0,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    majorSponsors: [
      {
        id: 'logoless',
        name: 'Logoless Sponsor',
        logoUrl: null,
        linkUrl: null,
        order: 0,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  },
}

test('renders the no-image badge', () => {
  const html = renderPreview(document, [])
  assert.match(html, /No Image Banner/)
  assert.match(html, /no image/)
})

test('renders the invalid-color / no-background note when backgroundColor is null', () => {
  const html = renderPreview(document, [])
  assert.match(html, /no background|invalid color/)
})

test('renders a null ctaUrl as "no CTA — not tappable"', () => {
  const html = renderPreview(document, [])
  assert.match(html, /no CTA/)
})

test('renders an off-allow-list CTA as DEAD CTA', () => {
  const html = renderPreview(document, [])
  assert.match(html, /DEAD CTA/)
})

test('renders a logo-less sponsor as dropped', () => {
  const html = renderPreview(document, [])
  assert.match(html, /Logoless Sponsor/)
  assert.match(html, /dropped/)
})

test('orders banners by (order, id)', () => {
  const html = renderPreview(document, [])
  const order = ['Dead CTA Banner', 'No Image Banner', 'Tied A', 'Tied B'].map(title => html.indexOf(title))
  for (let i = 1; i < order.length; i++) {
    assert.ok(order[i - 1] < order[i], `expected ${order} to be increasing`)
  }
})

test('a restricted sponsor\'s rendered row contains the badge names', () => {
  const docWithBadges = {
    ...document,
    sponsors: {
      ...document.sponsors,
      majorSponsors: [{...document.sponsors.majorSponsors[0], badges: ['music', 'platinum']}],
    },
  }
  const html = renderPreview(docWithBadges, [])
  assert.match(html, /Restricted: music, platinum/)
})

test('an unrestricted sponsor\'s row does not contain the "Restricted" text', () => {
  const html = renderPreview(document, [])
  assert.doesNotMatch(html, /Restricted/)
})

test('shows "no warnings" when there are none', () => {
  const html = renderPreview(document, [])
  assert.match(html, /no warnings/)
})

test('shows the warnings list when there are warnings', () => {
  const html = renderPreview(document, ['something is off'])
  assert.match(html, /something is off/)
})

test('a document with no pois section still renders', () => {
  const html = renderPreview(document, [])
  assert.match(html, /Map POIs/)
})

test('renders a POI row with its categories, coordinates and window', () => {
  const html = renderPreview(
    {
      ...document,
      pois: {
        entries: [
          {
            id: 'street-closure-1',
            name: 'Street Closure',
            categories: ['street_closure'],
            year: 2027,
            scopes: ['sxsw'],
            latitude: 30.2655,
            longitude: -97.7395,
            activeFrom: '2027-03-16T18:00:00-05:00',
            activeTo: '2027-03-17T02:00:00-05:00',
            iconUrl: null,
            description: null,
            order: 0,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      },
    },
    [],
  )
  assert.match(html, /Street Closure/)
  assert.match(html, /street_closure/)
  assert.match(html, /30\.2655, -97\.7395/)
  assert.match(html, /2027-03-16T18:00:00-05:00/)
})

test('a document with no shuttles or links section still renders', () => {
  const html = renderPreview(document, [])
  assert.match(html, /Shuttle routes/)
  assert.match(html, /Event links/)
})

test('renders a shuttle route with its path summary, stops and service hours', () => {
  const html = renderPreview(
    {
      ...document,
      shuttles: {
        routes: [
          {
            id: 'downtown-loop',
            name: 'Downtown Loop',
            year: 2027,
            scopes: ['sxsw'],
            path: [
              [30.2636, -97.7391],
              [30.2615, -97.7384],
              [30.2588, -97.7375],
            ],
            stopIds: ['convention-center', 'rainey-street'],
            color: '#2E9E5B',
            windows: [{date: '2027-03-18', from: '18:00', to: '02:00'}],
            updatedAt: '2027-03-12T09:41:00-05:00',
            description: null,
            order: 0,
          },
        ],
        stops: [
          {
            id: 'convention-center',
            name: 'Convention Center',
            year: 2027,
            scopes: ['sxsw', 'edu'],
            latitude: 30.2636,
            longitude: -97.7391,
            routeIds: ['downtown-loop'],
            updatedAt: '2027-03-12T09:41:00-05:00',
            description: null,
            order: 0,
          },
        ],
      },
    },
    [],
  )
  assert.match(html, /Downtown Loop/)
  assert.match(html, /3 point\(s\): 30\.2636, -97\.7391 → 30\.2588, -97\.7375/)
  assert.match(html, /2 stop\(s\): convention-center, rainey-street/)
  assert.match(html, /2027-03-18 18:00–02:00 \(next day\)/)
  assert.match(html, /#2E9E5B/)
  assert.match(html, /Convention Center/)
  assert.match(html, /30\.2636, -97\.7391/)
})

test('a route with no windows renders as "no published service hours"', () => {
  const html = renderPreview(
    {
      ...document,
      shuttles: {
        routes: [
          {
            id: 'airport-express',
            name: 'Airport Express',
            year: 2027,
            scopes: ['sxsw'],
            path: [
              [30.2636, -97.7391],
              [30.1975, -97.6664],
            ],
            stopIds: ['convention-center', 'airport-terminal'],
            updatedAt: '2027-03-12T09:41:00-05:00',
            order: 0,
          },
        ],
        stops: [],
      },
    },
    [],
  )
  assert.match(html, /no published service hours/)
})

test('renders an event link with its kind, event id and URL', () => {
  const html = renderPreview(
    {
      ...document,
      links: {
        entries: [
          {
            id: 'goodreads-ms65367',
            eventId: 'MS65367',
            kind: 'goodreads',
            label: 'View on Goodreads',
            url: 'https://www.goodreads.com/book/show/0000000-a-title',
            year: 2027,
            scopes: ['sxsw'],
            updatedAt: '2027-03-12T09:41:00-05:00',
            order: 0,
          },
        ],
      },
    },
    [],
  )
  assert.match(html, /View on Goodreads/)
  assert.match(html, /goodreads &middot; event MS65367/)
  assert.match(html, /https:\/\/www\.goodreads\.com\/book\/show\/0000000-a-title/)
})

test('a document with no venueCategories, eduEventTimes or eventDetailOverlays section still renders', () => {
  const html = renderPreview(document, [])
  assert.match(html, /Venue categories/)
  assert.match(html, /EDU session times/)
  assert.match(html, /Session Detail overlays/)
})

test('renders a venue category with its venue id, categories and scopes, and no venue identity', () => {
  const html = renderPreview(
    {
      ...document,
      venueCategories: {
        entries: [
          {
            id: 'mock-venue-activation-house-v0304',
            venueId: 'V0304',
            categories: ['activation', 'house'],
            year: 2027,
            scopes: ['sxsw', 'edu'],
            updatedAt: '2026-12-30T11:00:00-06:00',
            description: 'A hotel takeover',
            order: 0,
          },
        ],
      },
    },
    [],
  )
  assert.match(html, /venue V0304/)
  assert.match(html, /activation, house/)
  assert.match(html, /sxsw\/edu/)
  assert.match(html, /A hotel takeover/)
  assert.match(html, /updated 2026-12-30T11:00:00-06:00/)
  // The preview is the published document rendered, so the absence of a name column here is the
  // same guarantee the validator gives: this section never carries one.
  assert.doesNotMatch(html, /The Driskill/)
})

test('renders an EDU session time as the day and local times the author wrote', () => {
  const html = renderPreview(
    {
      ...document,
      eduEventTimes: {
        entries: [
          {
            id: 'mock-edu-times-pp1163735',
            eventId: 'PP1163735',
            window: {date: '2027-03-13', from: '09:30', to: '10:30'},
            year: 2027,
            scopes: ['edu'],
            updatedAt: '2026-12-30T11:00:00-06:00',
            order: 0,
          },
        ],
      },
    },
    [],
  )
  assert.match(html, /event PP1163735/)
  assert.match(html, /2027-03-13 09:30–10:30/)
  assert.match(html, /preview-mode testing aid/)
})

test('renders a Details overlay with its MOCK · tags and related ids', () => {
  const html = renderPreview(
    {
      ...document,
      eventDetailOverlays: {
        entries: [
          {
            id: 'mock-detail-overlay-ms65367',
            eventId: 'MS65367',
            tags: ['MOCK · Podcast', 'MOCK · Storytelling'],
            relatedEventIds: ['MS65368', 'MS65370'],
            year: 2027,
            scopes: ['sxsw'],
            updatedAt: '2027-01-02T13:45:00-03:00',
            order: 0,
          },
        ],
      },
    },
    [],
  )
  assert.match(html, /event MS65367/)
  assert.match(html, /MOCK · Podcast/)
  assert.match(html, /MS65368, MS65370/)
  assert.match(html, /testing aid, never content/)
})

test('an EDU session with no end renders as "no published end time"', () => {
  const html = renderPreview(
    {
      ...document,
      eduEventTimes: {
        entries: [
          {
            id: 'mock-edu-times-oe47267',
            eventId: 'OE47267',
            window: {date: '2027-03-13', from: '17:00'},
            year: 2027,
            scopes: ['edu'],
            updatedAt: '2026-12-30T11:00:00-06:00',
            order: 0,
          },
        ],
      },
    },
    [],
  )
  assert.match(html, /2027-03-13 17:00–no published end time/)
})

test('an always-on POI renders as "always on"', () => {
  const html = renderPreview(
    {
      ...document,
      pois: {
        entries: [
          {
            id: 'first-aid-1',
            name: 'First Aid Station',
            categories: ['first_aid'],
            year: 2027,
            scopes: ['sxsw', 'edu'],
            latitude: 30.263,
            longitude: -97.7391,
            activeFrom: null,
            activeTo: null,
            iconUrl: null,
            description: null,
            order: 0,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      },
    },
    [],
  )
  assert.match(html, /always on/)
  assert.match(html, /sxsw\/edu/)
})
