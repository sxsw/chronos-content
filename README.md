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

### How SXSW fills the spreadsheet

The rows above are what the app reads. Nobody should be typing them by hand — the two mistakes that invites, a swapped latitude/longitude pair and a mistyped category key, are the two the validator can only catch *after* they have been typed. So the sheet is the input and the JSON is generated from it:

1. Open **[`templates/pois-template.csv`](templates/pois-template.csv)** in Excel or Google Sheets. It is the header row and nothing else.
2. Fill one row per place. **[`templates/pois-example-filled.csv`](templates/pois-example-filled.csv)** is the same sheet filled in, with at least one row for every layer the app draws — copy its shape, not its contents (its coordinates are illustrative, not real locations).
3. Export as CSV and import it:

```bash
node scripts/import-pois.mjs path/to/filled.csv                      # dry run: prints what it would write
node scripts/import-pois.mjs path/to/filled.csv --write              # update content.json
node scripts/import-pois.mjs path/to/filled.csv --replace-year 2027  # swap one year's rows, leave the others
```

**A dry run is the default and `--write` is opt-in**, because `publish.yml` runs on every push to `main`: a bad write is live within a minute and there is no other confirmation step between here and the map.

The importer validates as it goes and prints **every** finding before stopping, naming the spreadsheet row — "row 7" is the seventh line of the file as the spreadsheet shows it, not an array index — so a sheet with four bad cells takes one pass to fix, not four.

#### The columns

| column | required | notes |
| --- | --- | --- |
| `id` | — | Leave it blank and one is derived from the name, then **paste it back into the sheet**. A derived id changes when the name changes, and the app keys on `id` to recognise the same place between publishes, so a renamed place would arrive as a new pin. |
| `name` | yes | What the attendee reads. Change it freely. |
| `type` | yes | One or more category keys from the table above, **separated by a semicolon**: `first_aid;ems`. |
| `year` | yes | Four digits. Layers reset annually. |
| `scopes` | yes | `sxsw`, `edu`, or `sxsw;edu`. **No default** — every row says which festival(s) it serves. |
| `latitude` / `longitude` | yes | Plain decimals: `30.2641` and `-97.7392`. Minus sign on longitude only. |
| `active_from` / `active_to` | — | Blank means always on, which is what most rows want. |
| `description` | — | One optional line for the callout. |
| `order` | — | Sorts within a category, lowest first. Defaults to `0`. |
| `icon` | — | Normally blank, so the app uses its own icon for the category. |

**Semicolons, not commas, for multi-value cells.** A comma inside a CSV cell has to be quoted, and a hand-made export is exactly where that quoting goes wrong: `ems;first_aid` survives a careless export and `"ems,first_aid"` does not.

**Timestamps take two forms and no others.** Either a full ISO timestamp with its offset (`2027-03-15T18:00:00-05:00`), or the plain local form a spreadsheet produces (`2027-03-15 18:00`), which gets Austin's offset attached for that date. A format like `3/15/2027 6:00 PM` is **refused by name rather than parsed**, because it reads differently depending on the machine running the import — month/day order and local zone both change the answer, so the same sheet would produce different times in Austin and in Europe.

The offset is computed per row, not hardcoded, and 2027 is exactly why: daylight saving begins on **March 14, 2027** and the festival starts on the **15th**. A hardcoded `-06:00` would put every festival timestamp an hour out, and a hardcoded `-05:00` would break the moment a row is dated before the 14th.

#### What the importer refuses outright

- Any `id` starting with **`sample-`** — already a hard validation error, reserved so seed data cannot return by copy-paste.
- Any `id` starting with **`example-`** — the worked example's own prefix. Importing the teaching file without deleting its rows would otherwise publish a plausible-looking "First Aid Station" at coordinates nobody staffs. Pass `--allow-example-ids` only when deliberately exercising the importer.

### `street_closure` cannot be delivered by this spreadsheet — the design draws a line, not a pin

**This is checked against the designs, not inferred.** The closure screens live on the **Mockups (iOS)** page, not Ready for Dev, which is why they are easy to miss: `4867:135292` ("Essentials Tab + Single Street Closure") and `4867:140943` (one closure selected).

What they draw is a **magenta polyline running along the street centreline** across several blocks, with a single barricade pin sitting on the line as the tap target. The single-closure vector (`4867:140947`) is **bent** — it follows the street rather than running straight between two endpoints. Three closures are three independently selectable strokes. It is not a pin, and not a shaded polygon.

So a flat `latitude`/`longitude` pair is **insufficient for this one category**. A closure needs:

| what | why the current contract can't carry it |
| --- | --- |
| **An ordered path of coordinates** (`[[lat, lng], …]` or an encoded polyline), one path per closure | A single point cannot describe a bent line across several blocks. Two endpoints cannot either — the drawn path bends. |
| **Per-day time windows**, one row per day | `activeFrom`/`activeTo` is a *single* interval. The detail sheet shows "6:00 AM – 11:00 AM" repeated for Tue 3/16, Wed 3/17 and Thu 3/18, and reserves up to eight such rows. One interval cannot express a daily recurrence, and splitting one closure into three records breaks the "one record = one selectable stroke" the design relies on. |
| **A human-readable extent string** — "Congress Ave from W 10th to E 7th" | Written text, not derived from the geometry: it names cross streets the coordinates don't carry. |
| **A "last updated" timestamp** | Shown in the detail sheet ("Friday, March 12, 2027 9:41 AM"); nothing in the contract holds it. |

The other categories are unaffected — safety locations are plain point pins, so a point, a category and a name is all they need, and that is exactly what this spreadsheet gives.

**The input format is the open question, and it is not answered yet.** It was raised on SCHED-4711 on 19 October and never resolved: *"Shuttle & street-closure geometry: where does it come from (GIS export, Google My Maps/KML, ops)?"* A path of coordinates is not something anyone should be typing into a spreadsheet cell, so closures almost certainly arrive as a KML or GeoJSON export on a different path from this sheet. Until that is decided there is nothing to validate against, which is why **no closure geometry field is proposed here** — picking a shape before knowing the source would be a guess dressed as a contract.

Two consequences worth stating plainly:

- **`street_closure` stays in `POI_CATEGORIES`** so the barricade pin keeps its icon, and a closure can still be listed with a representative point. But a closure entered this way is **the pin only** — the line will not draw. Don't read an imported closure row as a finished closure layer.
- **Shuttle routes have the same problem.** `2910:80050` draws a green route polyline with stop pins. If the shuttle feed is ever modelled on this contract, it hits the identical wall. (`shuttle_stop` is deliberately not a category here — see above — so this is a note for whoever builds that feed, not a gap in this one.)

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
