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

`pois.entries` is the list of places the app draws on the map that the schedule API can't tell it about: food, wayfinding, amenities, safety, and street closures. It's the spreadsheet SXSW provides by hand — **name, type, lat, long** (four flat columns; "log" in the plan is a typo for "long") — turned into JSON. The category list was checked against SCHED-4903 (Maps — Icons and Markers), whose delivered icon artwork needs a pin for every key below.

**`merch` and `shuttle_stop` are deliberately not here, and should stay that way.** SXSW routes Merch (and Activations) through the schedule API's `event_type` field, and Shuttles through a separate API Brandon marked "TBD". Carrying either here too would invite SXSW to enter the same place twice — once in this spreadsheet, once via the schedule or shuttle feed — with no rule for which pin wins. If you're tempted to add either back because an icon exists for it, don't: the icon belongs to a different data source, not this one.

**`content.json` ships `"pois": {"entries": []}` — empty, on purpose, not absent.** The `publish.yml` workflow runs on every push to `main`, so merging a change to `content.json` publishes it to `gh-pages` immediately, with no separate "are you sure" step. A placeholder row at a real Austin location (a fake "First Aid Station" at coordinates nobody staffs) would look exactly like a real one on the map — that's a safety defect, not a data-quality nit, so no example data lives here. The empty array, rather than an absent section, is what proves the `pois` contract is wired through publish/validate correctly while carrying no invented locations. The example rows that used to be placeholders live in [`tests/fixtures/poi-full-coverage.json`](tests/fixtures/poi-full-coverage.json) instead, one id per `example-` prefix, where validation and publish-round-trip tests exercise them without any risk of shipping. **Any POI `id` starting with `sample-` is a hard validation error**, specifically so a seed row can't come back into `content.json` by copy-paste.

Every row looks like this:

```json
{
  "id": "first-aid-acc-main",
  "name": "First Aid Station",
  "categories": ["first_aid"],
  "year": 2027,
  "scopes": ["sxsw"],
  "latitude": 30.2630,
  "longitude": -97.7391,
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

  | key | what it is |
  | --- | --- |
  | `food` | food courts, food truck courts |
  | `info_desk` | information desks |
  | `registration` | registration / badge pickup |
  | `restroom` | restrooms |
  | `atm` | ATMs |
  | `lost_found` | lost & found |
  | `ems` | EMS posts |
  | `first_aid` | first aid stations |
  | `police` | police posts |
  | `accessibility_desk` | accessibility desks — a staffed service point |
  | `accessible_entrance` | an accessible entrance — a door in a building, not a service point |
  | `safety_hazard` | a hazard (e.g. a closed-off construction zone), distinct from the staffed safety services above |
  | `street_closure` | a closed street or block |

  **`accessibility_desk` and `accessible_entrance` are two different pins, kept deliberately separate.** A desk is a staffed service point; an entrance is a door in a building. An attendee in a wheelchair needs the door, not the desk, and the two are rarely in the same place — collapsing them into one key would lose that distinction.

  The app groups the four safety-service keys (`ems`, `first_aid`, `police`, `accessibility_desk`), plus `accessible_entrance` and `safety_hazard`, under one **Safety** toggle; `info_desk`, `registration` and `lost_found` under **Info**; and `restroom`/`atm` under **Amenities** (see `POI_CATEGORY_GROUPS`). They stay separate keys here regardless of how the app groups them for display — grouping is something the app can do, un-grouping is not.

- **`year`** — the festival year this row belongs to. Layers reset annually: when you load the 2028 spreadsheet, the new rows say `2028`. The app shows the newest year only, so last year's rows go quiet on their own (the validator warns about them so you know they're dead weight and can delete them).
- **`scopes`** — `["sxsw"]`, `["edu"]`, or `["sxsw", "edu"]` for a place that serves both. There is no default and no inferring: SXSW and SXSW EDU share many locations but not all, and nothing else in the data tells them apart, so every row says which festival(s) it's for.
- **`latitude`** / **`longitude`** — two flat number columns, in the spreadsheet's own order (`lat, long`), because that's exactly how the data arrives: someone typing coordinates into a spreadsheet cell, not building a nested object. There is no `geometry`, no GeoJSON, and no line or polygon shape — this contract is points only. Austin is about `latitude: 30.26, longitude: -97.74` — note the minus sign on longitude only. Get the two fields swapped and the validator says so by name (Austin's latitude, ~30.26, is a plausible-looking longitude, and vice versa, so a swap is exactly the kind of mistake a hand-filled spreadsheet invites) rather than putting a first aid station in the wrong hemisphere. A row outside the Austin bounding box is a hard validation **error**, not a warning.
- **`activeFrom`** / **`activeTo`** — an optional window, for closures that only apply at certain hours. Both `null` (or both left out) means **always on for the whole festival**, which is what most rows want. Write a full timestamp **with the offset**: `"2027-03-16T18:00:00-05:00"`. The offset is not optional — without it the app reads the time in whatever zone the phone is set to, which for an out-of-town attendee is the wrong one. Austin is `-06:00` before the second Sunday in March and `-05:00` after it. The calendar date itself must be real — `2027-02-31` or (2027 is not a leap year) `2027-02-29` are errors, not silently rolled forward to March. You can set just one end: `activeFrom` alone means "on from then", `activeTo` alone means "on until then". `activeTo` must be after `activeFrom`.
- **`iconUrl`** — normally `null`, which means the app uses its own icon for the category. Set it only to override: `asset:<filename>` for a file you uploaded to `images-staging/` (see [the `asset:` convention](#the-asset-convention)), or an `https://` URL.
- **`description`** — an optional line of text for the callout, or `null`.
- **`order`** — orders rows within a category, lowest first. Ties break on `id`.

A category with no rows for the current year — including every category at once, which is the live state of `content.json` right now — is a layer the app can only ever draw empty, so the validator warns about it. That's expected and non-fatal before SXSW delivers the real spreadsheet; it isn't a CI failure, because an empty category is the normal state until then. With 13 categories, this is collapsed into **one** warning listing every empty category, not one warning per category, so it stays readable instead of drowning out the other warnings in a wall of near-identical lines.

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
