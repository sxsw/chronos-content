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

test('renders a POI row with its categories, shape and window', () => {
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
            geometry: {type: 'Polygon', coordinates: [[[-97.741, 30.265], [-97.738, 30.265], [-97.738, 30.266], [-97.741, 30.265]]]},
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
  assert.match(html, /Polygon/)
  assert.match(html, /2027-03-16T18:00:00-05:00/)
  assert.match(html, /overlay — no pin/)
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
            geometry: {type: 'Point', coordinates: [-97.7391, 30.263]},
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
