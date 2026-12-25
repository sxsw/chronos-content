# chronos-content

Drives the banners and sponsors shown in the Chronos mobile app. This is **not** a private draft area — every commit on `main`, including every image in `images-staging/`, is publicly readable the moment it's pushed. **Nothing pre-announcement-sensitive goes here, at any stage** — not in a commit, not in an upload, not for five minutes before you plan to delete it. Git history keeps it forever even after you change or delete it.

## How to edit the content

1. Open [`content.json`](content.json) on GitHub and click the pencil icon (or go straight to the edit link: `https://github.com/sxsw/chronos-content/edit/main/content.json`).
2. Edit the JSON. `banners`, `sponsors` and `pois` each hold arrays; see the existing entries for the shape, and [Map POI layers](#map-poi-layers-pois) for the map ones. Do **not** add `revision` or `updatedAt` — those are stamped automatically when you publish.
3. If you're adding a new image, drag it into `images-staging/` first (**Add file → Upload files**), then reference it from `content.json` as `asset:<filename>`, for example `"imageUrl": "asset:my-banner.png"`. You can also use a plain `https://` URL if the image is already hosted elsewhere (e.g. a sponsor's own CDN).
4. Commit your change to `main`.

## How to publish

1. Open the **Actions** tab → **Publish content** → **Run workflow**.
2. Tick **dry_run** first if you want to check your change without actually publishing — it validates and builds the preview as a downloadable run artifact, but writes nothing.
3. Run it for real (dry_run unticked). If validation fails, the run turns red and the log lists every problem found — fix them on `main` and run again. **A failed run publishes nothing.**
4. Once it succeeds, check `https://sxsw.github.io/chronos-content/` — that's the live preview of exactly what the app will show, including warning badges for things like a dead CTA link or a sponsor with no logo (which gets silently dropped by the app).

Phones pick up a successful publish within about 10 minutes (GitHub Pages' CDN cache).

## The `asset:` convention

`asset:<filename>` means "the file `images-staging/<filename>` in this repo." The publish step reads it, checks it's really a PNG/JPEG/WebP under 1 MB, renames it to a content hash, and rewrites the reference to the final public URL. You never need to know or type that final URL yourself.

## Map POI layers (`pois`)

`pois.entries` is the list of places the app draws on the map that the schedule API can't tell it about: food, merch, information desks, activations, safety posts, shuttle stops and routes, and street closures. It's the spreadsheet SXSW provides (name, type, lat, long), turned into JSON.

The rows currently in `content.json` are **placeholders** — their ids all start with `sample-`, and they exist so the app has something real-shaped to render against while the actual spreadsheet is being put together. Delete them when the real rows land; nothing depends on them.

Every row looks like this:

```json
{
  "id": "first-aid-acc-main",
  "name": "First Aid Station",
  "categories": ["first_aid"],
  "year": 2027,
  "scopes": ["sxsw"],
  "geometry": {"type": "Point", "coordinates": [-97.7391, 30.2630]},
  "activeFrom": null,
  "activeTo": null,
  "iconUrl": null,
  "description": null,
  "order": 0
}
```

- **`id`** — lowercase letters, numbers and hyphens, unique across `pois.entries`, and **stable**: it's how the app recognises the same place between publishes, so don't renumber ids when you re-sort the spreadsheet.
- **`name`** — what the user reads. Change it whenever you like; the app doesn't key anything off it.
- **`categories`** — one or more of the keys below. These are the machine keys the app maps to icons and colours. Write `info_desk`, never `"Information Desk"`: **labels change, keys must not.** A place can be in more than one category (a station that's both first aid and EMS lists both), which is why this is an array and not a single field.

  | key | what it is | drawn as |
  | --- | --- | --- |
  | `food` | food courts, food truck courts | pin |
  | `merch` | merchandise stores | pin |
  | `info_desk` | information desks | pin |
  | `activation` | brand/partner activation spaces | pin |
  | `ems` | EMS posts | pin |
  | `first_aid` | first aid stations | pin |
  | `police` | police posts | pin |
  | `accessibility_desk` | accessibility desks | pin |
  | `shuttle_stop` | a single shuttle stop | pin |
  | `shuttle_route` | the path a shuttle runs | line |
  | `street_closure` | a closed street or block | zone |

  The app groups the four safety keys (`ems`, `first_aid`, `police`, `accessibility_desk`) under one **Safety** toggle, and the two shuttle keys under **Shuttles**. They stay separate here because they're separate icons and because an accessibility desk isn't an emergency service — grouping is something the app can do, un-grouping is not.

- **`year`** — the festival year this row belongs to. Layers reset annually: when you load the 2028 spreadsheet, the new rows say `2028`. The app shows the newest year only, so last year's rows go quiet on their own (the validator warns about them so you know they're dead weight and can delete them).
- **`scopes`** — `["sxsw"]`, `["edu"]`, or `["sxsw", "edu"]` for a place that serves both. There is no default and no inferring: SXSW and SXSW EDU share many locations but not all, and nothing else in the data tells them apart, so every row says which festival(s) it's for.
- **`geometry`** — the shape, in [GeoJSON](https://geojson.org) form, because it's the format every map library already reads; inventing our own would mean writing a converter on the app side for no gain. Three types:
  - `"Point"` with `"coordinates": [longitude, latitude]` — everything that draws a pin.
  - `"LineString"` with a list of two or more positions — a shuttle route.
  - `"Polygon"` with a list of rings (use one), each a list of four or more positions whose **last position repeats the first** so the ring closes — a street closure.

  > **Longitude comes first.** GeoJSON is `[longitude, latitude]`, which is the opposite order from the "lat, long" columns in the spreadsheet. Austin is about `[-97.74, 30.26]` — a minus sign on the first number, no minus on the second. Get it backwards and the validator says so by name rather than putting a first aid station in the Indian Ocean, but it's the single easiest mistake to make here, so check it.

  A `shuttle_route` or `street_closure` row must **not** be a `Point`, and every other category must be one. That also means a row can't mix an overlay category with a pin category — pick one or split it into two rows.

- **`activeFrom`** / **`activeTo`** — an optional window, for closures that only apply at certain hours. Both `null` (or both left out) means **always on for the whole festival**, which is what most rows want. Write a full timestamp **with the offset**: `"2027-03-16T18:00:00-05:00"`. The offset is not optional — without it the app reads the time in whatever zone the phone is set to, which for an out-of-town attendee is the wrong one. Austin is `-06:00` before the second Sunday in March and `-05:00` after it. You can set just one end: `activeFrom` alone means "on from then", `activeTo` alone means "on until then". `activeTo` must be after `activeFrom`.
- **`iconUrl`** — normally `null`, which means the app uses its own icon for the category. Set it only to override: `asset:<filename>` for a file you uploaded to `images-staging/` (see [the `asset:` convention](#the-asset-convention)), or an `https://` URL. Overlay rows (`shuttle_route`, `street_closure`) draw a line or a zone, not a glyph, so an icon on one is ignored and the validator warns.
- **`description`** — an optional line of text for the callout, or `null`.
- **`order`** — orders rows within a category, lowest first. Ties break on `id`.

A category with no rows for the current year is a layer the app can only ever draw empty, so the validator warns about each one — if a layer is genuinely not happening this year, that warning is the record of the decision.

## Never hand-edit `gh-pages`

The `gh-pages` branch is the **published artifact** — it's generated entirely by the `publish.yml` workflow and nothing else should touch it. If you need to fix something that's live, fix it on `main` and republish; don't edit `gh-pages` directly, your change will be overwritten by the next publish.

## The fixture-sync obligation

`tests/fixtures/content-payload.json` is a copy of chronos-mobile's own test fixture for the same data contract (`src/features/slices/content/content-codecs.ts`). If that contract changes on the mobile side, **re-copy its fixture here** — the `validate.test.mjs` test that checks this fixture validates clean is the tripwire that catches the two schemas drifting apart. There's no mechanical link between the two repos; this is the only thing holding them in sync.

**`pois` is currently ahead of the app.** The contract, the validator and the fixture here define it, but chronos-mobile's `content-codecs.ts` has no POI codec yet, so the app reads the section as unknown and ignores it. That's safe in both directions — nothing breaks, nothing renders. When the mobile ticket adds the codec, re-copy its fixture over this one and the tripwire covers POIs too.

## Local development

```bash
node scripts/validate.mjs   # check content.json against images-staging/
node --test tests/**/*.test.mjs
```

No npm dependencies — everything here is plain Node.
