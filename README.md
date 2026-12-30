# chronos-content

Drives the banners and sponsors shown in the Chronos mobile app. This is **not** a private draft area — every commit on `main`, including every image in `images-staging/`, is publicly readable the moment it's pushed. **Nothing pre-announcement-sensitive goes here, at any stage** — not in a commit, not in an upload, not for five minutes before you plan to delete it. Git history keeps it forever even after you change or delete it.

## How to edit the content

1. Open [`content.json`](content.json) on GitHub and click the pencil icon (or go straight to the edit link: `https://github.com/sxsw/chronos-content/edit/main/content.json`).
2. Edit the JSON. `banners`, `sponsors`, `pois`, `closures`, `shuttles` and `links` each hold arrays; see the existing entries for the shape, and [Map POI layers](#map-poi-layers-pois), [Street closures](#street-closures-closures), [Shuttles](#shuttles-shuttles) and [Event links](#event-level-links-links) for the rest. Do **not** add the document's own `revision` or `updatedAt` — those are stamped automatically when you publish. (Closures, shuttles and links carry a **per-entry** `updatedAt` that you write yourself; see those sections.)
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

## Two published files: `content.json` and `content.mock.json`

This repo publishes **two** documents to `gh-pages`, side by side, with the same schema:

| file | what it holds | who reads it |
| --- | --- | --- |
| `content.json` | the real content. `pois`, `closures`, `shuttles` and `links` carry **no rows** until SXSW delivers the data | **every** build — `qa` and `production` alike |
| `content.mock.json` | invented map, shuttle and link data in the real structure, every id prefixed `mock-` | only a build deliberately pointed at it (never production) |

**Mock data must never go into `content.json`, and this is not a style preference.** Both the `qa` and the `production` GitHub environments in `sxsw/chronos-mobile` set `EXPO_PUBLIC_CONTENT_URL` to the *same* URL — `https://raw.githubusercontent.com/sxsw/chronos-content/gh-pages/content.json` — and `publish.yml` runs on every push to `main`, so anything merged there is live on a production map within about a minute, with no confirmation step anywhere in between. A fake "First Aid Station" at coordinates nobody staffs looks exactly like a real one on a phone, and someone in trouble walks to it. That is a safety defect, not a data-quality nit.

The mock file exists because SCHED-4714 (Map — Street Closure Layer) and SCHED-4715 (Map — Safety Locations) are blocked on POI data SXSW has not delivered and has no date for. Mocked data in the **real structure** lets the app be built and QA'd now, and lets the real data drop in later with no code change. It is a complete, valid document — it carries a copy of the real `banners` and `sponsors` too, not just the map sections — so a build pointed at it behaves exactly as it would against the real thing.

### The three id prefixes

Three prefixes, three different rules. They are enforced by the validator in both directions, so the split survives copy-paste between two files that otherwise look identical:

| prefix | `content.json` | `content.mock.json` | why |
| --- | --- | --- | --- |
| `sample-` | **error** | **error** | reserved, so a seed row cannot return by copy-paste. Seed rows live in `tests/fixtures/`. |
| `mock-` | **error** | **required** on every POI, closure, shuttle route, shuttle stop and link | the fence. A mock row cannot be merged into the production document, and a real-looking id cannot hide in the mock one. |
| `example-` | refused by the importer | refused by the importer | the worked CSV's own prefix (`templates/pois-example-filled.csv`); see [What the importer refuses outright](#what-the-importer-refuses-outright). |

`banners` and `sponsors` are deliberately exempt from the `mock-` rule: `content.mock.json` carries them verbatim from `content.json`, and renaming their ids would make it a different document instead of a faithful copy.

Both files are validated on every run of `node scripts/validate.mjs`, which reports findings grouped per file, and both are published by `node scripts/publish.mjs` with their own revision counters (`index.html` previews the real one, `index.mock.html` the mock one). Either can publish without the other changing.

## An empty section publishes nothing

**Every section is optional, and a consumer must tolerate one being absent — not assume an empty one.** This is the observable state of the live documents today, and it is correct behaviour rather than a failed publish:

| | `gh-pages/content.json` | `gh-pages/content.mock.json` |
| --- | --- | --- |
| revision | **7**, `updatedAt` 2026-12-03T18:30:18.789Z | **1**, `updatedAt` 2026-12-30T15:51:02.127Z |
| top-level keys | exactly `revision`, `updatedAt`, `banners`, `sponsors` | all of those plus `pois` (20 entries) and `closures` (3) |

So the live `content.json` has **no `pois` key and no `closures` key at all**, months after both contracts were added to the draft. Nothing is broken. `publish.mjs` compares a candidate document against the previous one ignoring `revision` and `updatedAt`, and **normalises an absent section to an empty one** on both sides of that comparison. A draft that adds a section with nothing in it therefore produces a byte-identical payload, the run reports `nothing to publish`, and the live revision stands. `content.mock.json` published normally in the same workflow run because its sections are not empty.

Two things follow, and they apply to `shuttles` and `links` exactly as they do to `pois` and `closures`:

- **A consumer reads a missing section as empty.** `document.shuttles?.routes ?? []`, never `document.shuttles.routes`. A section appears in the published file the first time it carries a row, not the first time it is declared in the draft.
- **The empty declaration in the draft is documentation, not data.** It tells the next person editing `content.json` that the section exists and is validated here. It costs nothing and publishes nothing. Leaving it out would be equally correct.

This is also why there is no way to "publish the empty sections" to make the live file look tidier: a publish with no payload change is a no-op by design, and the design is what stops a cosmetic edit from rewriting a production document.

## Map POI layers (`pois`)

`pois.entries` is the list of places the app draws on the map that the schedule API can't tell it about: food, wayfinding, amenities, safety, and street closures. It's the spreadsheet SXSW provides by hand — **name, type, lat, long** (four flat columns; "log" in the plan is a typo for "long") — turned into JSON. The category list was checked against SCHED-4903 (Maps — Icons and Markers), whose delivered icon artwork needs a pin for every key below.

**`merch` and `shuttle_stop` are deliberately not here, and should stay that way.** SXSW routes Merch (and Activations) through the schedule API's `event_type` field, and Shuttles through a separate API Brandon marked "TBD". Carrying either here too would invite SXSW to enter the same place twice — once in this spreadsheet, once via the schedule or shuttle feed — with no rule for which pin wins. If you're tempted to add either back because an icon exists for it, don't: the icon belongs to a different data source, not this one.

**The draft `content.json` declares `"pois": {"entries": []}`, and carries no rows.** The `publish.yml` workflow runs on every push to `main`, so merging a change to `content.json` publishes it to `gh-pages` immediately, with no separate "are you sure" step. A placeholder row at a real Austin location (a fake "First Aid Station" at coordinates nobody staffs) would look exactly like a real one on the map — that's a safety defect, not a data-quality nit, so no example data lives here. The example rows that used to be placeholders live in [`tests/fixtures/poi-full-coverage.json`](tests/fixtures/poi-full-coverage.json) instead, one id per `example-` prefix, where validation and publish-round-trip tests exercise them without any risk of shipping. **Any POI `id` starting with `sample-` is a hard validation error**, specifically so a seed row can't come back into `content.json` by copy-paste, and **any `id` starting with `mock-` is a hard error here too** — mock rows belong in [`content.mock.json`](#two-published-files-contentjson-and-contentmockjson), the separate published file no production build reads.

The empty declaration is for whoever reads the *draft*: it says the section exists and is validated here. It is **not** a claim about the published document, and this is where an earlier version of this README was wrong — see [An empty section publishes nothing](#an-empty-section-publishes-nothing).

Data you can draw on a map while waiting for the real thing lives there: `content.mock.json` carries around twenty POIs covering every category below, plus three closures. That is what SCHED-4714 and SCHED-4715 are built and QA'd against.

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

### `street_closure` cannot be delivered by this spreadsheet — use the [`closures`](#street-closures-closures) section instead

**This is checked against the designs, not inferred.** The closure screens live on the **Mockups (iOS)** page, not Ready for Dev, which is why they are easy to miss: `4867:135292` ("Essentials Tab + Single Street Closure") and `4867:140943` (one closure selected).

What they draw is a **magenta polyline running along the street centreline** across several blocks, with a single barricade pin sitting on the line as the tap target. The single-closure vector (`4867:140947`) is **bent** — it follows the street rather than running straight between two endpoints. Three closures are three independently selectable strokes. It is not a pin, and not a shaded polygon.

So a flat `latitude`/`longitude` pair is **insufficient for this one category**. A closure needs four things this sheet cannot carry — and each one is now a field in the [`closures`](#street-closures-closures) section:

| what | why the spreadsheet can't carry it | where it lives now |
| --- | --- | --- |
| **An ordered path of coordinates**, one path per closure | A single point cannot describe a bent line across several blocks. Two endpoints cannot either — the drawn path bends. | `path` |
| **Per-day time windows**, one row per day | `activeFrom`/`activeTo` is a *single* interval. The detail sheet shows "6:00 AM – 11:00 AM" repeated for Tue 3/16, Wed 3/17 and Thu 3/18, and reserves up to eight such rows. One interval cannot express a daily recurrence, and splitting one closure into three records breaks the "one record = one selectable stroke" the design relies on. | `windows` |
| **A human-readable extent string** — "Congress Ave from W 10th to E 7th" | Written text, not derived from the geometry: it names cross streets the coordinates don't carry. | `extent` |
| **A "last updated" timestamp** | Shown in the detail sheet ("Friday, March 12, 2027 9:41 AM"). | `updatedAt` |

The other categories are unaffected — safety locations are plain point pins, so a point, a category and a name is all they need, and that is exactly what this spreadsheet gives.

**Where the geometry comes from is still the open question.** It was raised on SCHED-4711 on 19 October and never resolved: *"Shuttle & street-closure geometry: where does it come from (GIS export, Google My Maps/KML, ops)?"* A path of coordinates is not something anyone should be typing into a spreadsheet cell, so closures almost certainly arrive as a KML or GeoJSON export on a different path from this sheet. What has changed is that there is now a **target format to convert that export into** — the `closures` section below — rather than nothing to validate against. Picking the shape from the designs is not the same as knowing the source, and the source question stays open.

Two consequences worth stating plainly:

- **`street_closure` stays in `POI_CATEGORIES`** so the barricade pin keeps its icon, and a closure can still be listed with a representative point. But a closure entered *as a POI row* is **the pin only** — the line will not draw. A closure that should draw a line goes in `closures`, not here. Don't read an imported `street_closure` POI row as a finished closure layer.
- **Shuttle routes had the same problem, and now have their own section.** `2910:80050` draws a green route polyline with stop pins, so [`shuttles`](#shuttles-shuttles) copies the `closures` shape — a path plus windows, not a pin. (`shuttle_stop` is still deliberately not a POI category: a shuttle stop is a `shuttles.stops` row, and carrying it here too would invite two sources for one pin.)

## Street closures (`closures`)

`closures.entries` is a top-level section parallel to `pois`, for the one thing a POI row cannot be: a **line**. Each entry is one closure, one independently selectable magenta stroke along the street centreline, exactly as `4867:135292` and `4867:140943` draw it.

**The draft `content.json` declares `"closures": {"entries": []}` and carries no rows**, for the same reason `pois` does: a plausible-looking closure published to a production map is a safety defect. Mock closures live in [`content.mock.json`](#two-published-files-contentjson-and-contentmockjson) and their ids must start with `mock-`. As with `pois`, that declaration publishes nothing — see [An empty section publishes nothing](#an-empty-section-publishes-nothing).

One entry looks like this:

```json
{
  "id": "congress-ave-10th-to-7th",
  "name": "Street Closure",
  "extent": "Congress Ave from W 10th to E 7th",
  "year": 2027,
  "scopes": ["sxsw"],
  "path": [[30.2701, -97.7420], [30.2688, -97.7419], [30.2670, -97.7418]],
  "windows": [
    {"date": "2027-03-16", "from": "06:00", "to": "11:00"},
    {"date": "2027-03-17", "from": "06:00", "to": "11:00"}
  ],
  "updatedAt": "2027-03-12T09:41:00-05:00",
  "description": null,
  "order": 0
}
```

- **`id`** — lowercase letters, numbers and hyphens, unique across `closures.entries`, and **stable**: it's how the app recognises the same closure between publishes.
- **`name`** and **`extent`** — **both required, both free text.** The design draws them as two separate lines: the title ("Street Closure") and the body ("Congress Ave from W 10th to E 7th"). `extent` names the cross streets the coordinates do not carry, so it **cannot be derived from `path`** — no amount of geometry says "from W 10th to E 7th".
- **`path`** — an ordered array of **`[latitude, longitude]` pairs, latitude first**, with a minimum of **2** points.

  > ⚠️ **This is deliberately *not* GeoJSON, which is longitude-first.** If you know GeoJSON you will assume the opposite, so read this twice. The reason is consistency within one document: every POI here already carries flat `latitude`/`longitude` fields, in that order, because that is the order a hand-filled spreadsheet arrives in. One document using two different coordinate orders is a far worse trap than diverging from a standard nothing else here follows — the reader who gets it wrong puts a street closure in Kazakhstan, and the result looks like valid data.

  Every point goes through the same checks a POI coordinate does: the Austin bounding box is a hard **error**, and a pair written the wrong way round is named as such ("latitude and longitude are the wrong way round"), since Austin's latitude (~30.26) reads as a plausible longitude and vice versa. Two points is the minimum because a closure is a line; the design's own stroke bends, so a real closure usually has more.
- **The map pin is derived, not stored.** The design puts a single barricade pin on the line as the tap target; the app takes the **midpoint of `path`**. There is deliberately no pin coordinate field — a stored pin would be a second source of truth for where the closure is, free to drift from the line it sits on.
- **`windows`** — at least one `{date, from, to}`, one per day the closure applies. `date` is `YYYY-MM-DD`, `from` and `to` are local times on a 24-hour clock, `HH:MM`.

  **Deliberately not an ISO timestamp with an offset**, unlike the POI `activeFrom`/`activeTo`. Two reasons. First, the app already owns festival time (`src/config/festival.ts`, `FESTIVAL_TZ`) and its standards forbid reading a festival time in the device's zone, so a date plus a local time read in festival time is unambiguous without the author writing an offset at all. Second, it sidesteps the per-row daylight-saving problem: SXSW 2027 starts on March 15 and US DST begins on March 14, so with offsets one row needs `-06:00` and the next `-05:00` and the author has to know which. "06:00 on 2027-03-16" cannot be an hour out.

  **A `to` less than or equal to `from` means the window crosses midnight and ends the following day.** `18:00` → `02:00` is a closure that runs overnight, which is routine ("closed to vehicles nightly"), so it is accepted rather than flagged. `18:00` → `18:00` is a full 24 hours, not a zero-length window.

  The `date` must be a **real calendar date** — `2027-02-31`, and `2027-02-29` in a non-leap year, are errors, not silently rolled forward (`Date.UTC` rolls them). Its year must **match the entry's `year`**: unlike a POI window, where a year mismatch is only a warning, here it is a hard error, because a closure whose windows fall in another year draws a line that is never active and there is no legitimate reason to write one.

  The same date may appear twice — a street can close twice in one day.
- **`updatedAt`** — the "last updated" line the detail sheet shows ("Friday, March 12, 2027 9:41 AM"). A full ISO-8601 timestamp **with an explicit offset**: `"2027-03-12T09:41:00-05:00"`. Same rule as the POI timestamps, and for the same reason — without the offset the app reads it in whatever zone the phone is set to. You write this one yourself and publish never touches it; so do the shuttle and link timestamps, for the reason set out in [Authored `updatedAt`](#authored-updatedat). Editing it does bump the published revision.
- **`year`** — the festival year, same annual reset as the POI layers: the app shows the newest year only, and the validator warns about older rows.
- **`scopes`** — `["sxsw"]`, `["edu"]`, or both. Same rule as POIs: no default, no inferring.
- **`description`** — an optional extra line, or `null`.
- **`order`** — orders closures, lowest first; ties break on `id`. Defaults to `0` if you leave it out.

Unknown fields are a hard error, as everywhere else in this document, so a typo'd key fails the run instead of being silently dropped at publish.

## Shuttles (`shuttles`)

`shuttles` is the SXSW shuttle network: `routes` (the lines) and `stops` (the pins), as two parallel lists.

### Where the shuttle format comes from

**There is no API to copy, and the shape here is invented.** The ladder was walked on 2026-12-30 and came up empty — `shuttles`, `shuttle_routes`, `shuttle_stops`, `transport` and `transportation` all return **404** on the 2027 mobile API, the 2026 mobile API *and* the web API, on both `https://staging-schedule.sxsw.com` and `https://schedule.sxsw.com`. Nothing returns a shuttle anything, so there is no live response to derive a shape from. SXSW's eventual feed will be converted into this contract rather than this contract being fitted to it, and whoever does that conversion should expect to change these field names if the real feed makes a better case.

**What is evidence is the drawing.** Figma `2910:80050` draws a shuttle route as a **polyline with stop pins** — the same thing the street-closure screens draw. So the geometry is the [`closures`](#street-closures-closures) `path` format **verbatim**: an ordered array of `[latitude, longitude]` pairs, **latitude first** (deliberately *not* GeoJSON, which is longitude-first — read that section's warning), a minimum of two points, every point through the same Austin-bounds and swapped-pair checks a POI coordinate gets. It is the same `validatePath` in `scripts/lib/rules.mjs`, not a copy of it, so the two formats cannot drift apart.

**Live vehicle positions are out of scope, and are not coming here.** Real-time GPS is a streaming feed; this file is rebuilt by a workflow and cached by a CDN for about ten minutes, so a bus position published here would always be a lie. Nothing in `shuttles` ever says where a vehicle is right now — don't look for it and don't add it.

### A route

```json
{
  "id": "downtown-loop",
  "name": "Downtown Loop",
  "year": 2027,
  "scopes": ["sxsw"],
  "path": [[30.2636, -97.7391], [30.2615, -97.7384], [30.2588, -97.7375]],
  "stopIds": ["convention-center", "rainey-street"],
  "color": "#2E9E5B",
  "windows": [
    {"date": "2027-03-16", "from": "07:00", "to": "23:00"},
    {"date": "2027-03-18", "from": "18:00", "to": "02:00"}
  ],
  "updatedAt": "2027-03-12T09:41:00-05:00",
  "description": null,
  "order": 0
}
```

- **`id`** — lowercase letters, numbers and hyphens, and **stable**: it is how the app recognises the same route between publishes. Route and stop ids share **one namespace** (see below).
- **`name`** — the route's own name, what the attendee reads. Free text.
- **`year`** / **`scopes`** — same rules as every other section: the festival year (the app shows the newest year only, and the validator warns about older rows), and `["sxsw"]`, `["edu"]` or both, with no default and no inferring.
- **`path`** — the closures `path` format, verbatim. At least two `[latitude, longitude]` points, latitude first. A route that loops may end where it began; that is not special-cased.
- **`stopIds`** — the stops this route calls at, **at least two** of them. A route is a line between places; one stop is a truncated export, not a route. Order is the order they are listed in.
- **`color`** — optional. `null`, or absent, means the app uses its own route colour; set it to a `#rgb`/`#rrggbb` hex string to override, the same colour format a banner's `backgroundColor` uses. Figma draws the route green, but that is the app's default to own, not a value SXSW has to type.
- **`windows`** — optional service hours, in the **same per-day window shape closures use**: `{date, from, to}`, `date` as `YYYY-MM-DD`, `from`/`to` as local festival times on a 24-hour clock, with `to <= from` meaning the window ends the following day (the late shuttle home is the normal case, not an error). **Absent or `null` means no published service hours** — the app draws the route without them. An **empty array is an error**: it says nothing, where absence says "no hours published". A window's year must match the route's `year`, a hard error, exactly as a closure's does.
- **`updatedAt`** — **authored, not stamped.** A full ISO-8601 timestamp with an explicit offset (`"2027-03-12T09:41:00-05:00"`); `Z` is accepted. See [Authored `updatedAt`](#authored-updatedat) for why publish leaves it alone.
- **`description`** — an optional line of text, or `null`.
- **`order`** — orders routes, lowest first; ties break on `id`. Defaults to `0`.

### A stop

```json
{
  "id": "convention-center",
  "name": "Convention Center",
  "year": 2027,
  "scopes": ["sxsw", "edu"],
  "latitude": 30.2636,
  "longitude": -97.7391,
  "routeIds": ["downtown-loop"],
  "updatedAt": "2027-03-12T09:41:00-05:00",
  "description": null,
  "order": 0
}
```

- **`latitude`** / **`longitude`** — a stop is a point, so it carries the same two flat number columns a POI does, in the same order, through the same checks: outside the Austin bounding box is a hard **error**, and a pair written the wrong way round is named as such rather than putting a stop in the wrong hemisphere.
- **`routeIds`** — the routes that call at this stop, **at least one**. A stop no route calls at is a pin nobody can board from.
- Everything else — `id`, `name`, `year`, `scopes`, `updatedAt`, `description`, `order` — is exactly as it is on a route.

### Referential integrity, and what happens when it fails

The two lists cross-reference by id, and **both directions are validated as hard errors**. A validation error fails the run, and **a failed run publishes nothing at all** — not the broken section, not the rest of the document, not the other file. Nothing degrades silently:

- **A dangling reference is an error.** A `stopIds` entry must name a stop in the same document, and a `routeIds` entry must name a route in the same document. Neither resolves across files, and there is no lookup anywhere else. The app would otherwise draw a route whose pins are missing, or a pin belonging to nothing, and neither failure explains itself on a phone.
- **The two directions must also agree.** `stopIds` and `routeIds` are the same fact written twice — the redundancy exists so a consumer can walk either way without building an index — and two copies of one fact are free to disagree. A route that lists a stop which does not list the route back is an error, reported **once**, from the route's side, naming both ids.
- **Route and stop ids share one namespace.** An id used by both a route and a stop is a duplicate-id error, because `stopIds` and `routeIds` reference by bare id and an id that is both makes every cross-reference ambiguous to read.

Unknown fields are a hard error here too. `content.json` declares `"shuttles": {"routes": [], "stops": []}` and carries no rows; mock routes and stops live in [`content.mock.json`](#two-published-files-contentjson-and-contentmockjson) with `mock-` ids. As everywhere else, that empty declaration [publishes nothing](#an-empty-section-publishes-nothing).

## Event-level links (`links`)

`links.entries` binds a link to a single event, for sponsorship click and link-out tracking: the **Goodreads button**, the **SquadUp link**, and generic **sponsor buttons**.

### Where the link format comes from

**Invented too, and for the same reason: there is nowhere to read these from.** Checked against staging on 2026-12-30:

- The **event feed carries no url or link field at all.** Its fields are `category`, `credentials`, `date`, `end_time`, `entity_ids`, `event_type`, `featured`, `film_genre`, `focus_area`, `format`, `genre`, `id`, `image`, `name`, `premiere_type`, `presented_by`, `publish_at`, `reservable`, `reservable_id`, `screening_category`, `screening_section`, `start_time`, `subgenre`, `subtitle`, `thumbnail`, `time_display`, `top_filter`, `track`, `type`, `updated_at`, `venue_id`.
- `/{year}/events/{id}/extras` carries **audio fields only**.
- The entities feed carries **`details`, `image_url`, `kind` and `name` only**.

What already exists is the **festival-level** sponsor link: `content.json`'s `sponsors` entries each carry a `linkUrl`. What is missing is the **per-event** binding, and that is all this section is — one entry ties one URL to one event id.

```json
{
  "id": "goodreads-ms65367",
  "eventId": "MS65367",
  "kind": "goodreads",
  "label": "View on Goodreads",
  "url": "https://www.goodreads.com/book/show/0000000-a-title",
  "year": 2027,
  "scopes": ["sxsw"],
  "updatedAt": "2027-03-12T09:41:00-05:00",
  "order": 0
}
```

- **`id`** — this entry's own id: lowercase letters, numbers and hyphens, unique across `links.entries`, and stable.
- **`eventId`** — the **Chronos event id**, as the API writes it. Real ids are mixed case — `MS65367`, `PP1163007` — so this field deliberately does **not** use the lowercase-only pattern every other id in this document uses; that pattern would reject every real event id. Accepted characters are letters, digits, `-` and `_`.

  **The validator cannot check that the event exists**, because this document contains no list of events. It checks the id is well formed and nothing more. An entry naming an event the app does not have is dropped by the app: a link with no event has nothing to attach to.
- **`kind`** — one of `goodreads`, `squadup`, `sponsor`. A **closed set**, constrained the same way `POI_CATEGORIES` is, because the app maps a kind to a button style and an icon — an unrecognised kind has nothing to draw. These are machine keys: write `goodreads`, never `"Goodreads"`. Adding a fourth kind is a change here *and* in the app, deliberately.
- **`label`** — the button's text, free, e.g. "View on Goodreads", "Get Tickets".
- **`url`** — **`https://` only.** A link-out opens a browser, and an `http://` URL is either refused outright by App Transport Security or downgraded in transit. There is no `asset:` form here: a link is a URL, not an image.
- **`year`** / **`scopes`** — same rules as every other section.
- **`updatedAt`** — authored, not stamped; see [Authored `updatedAt`](#authored-updatedat).
- **`order`** — orders the buttons on one event, lowest first; ties break on `id`. Defaults to `0`.

**One event may carry several links, and the same `kind` may repeat** — two sponsor buttons on one event is a real case, which is why `kind` is not unique per event. The **same URL twice on the same event is a hard error**, because it renders as two identical buttons and is always a copy-paste rather than an intention. The same URL on two *different* events is fine; a sponsor link gets reused.

`content.json` declares `"links": {"entries": []}` and carries no rows; mock links live in [`content.mock.json`](#two-published-files-contentjson-and-contentmockjson) with `mock-` ids, pointing at real staging event ids so the buttons land on real events during QA.

## Authored `updatedAt`

Three sections carry a per-entry `updatedAt` that **you write and publish never touches**: `closures`, `shuttles` and `links`. The rule behind that is one line:

> `stampUpdatedAt` in `publish.mjs` exists for the image cache-busting contract `buildImageSource` depends on (`content-image.ts`). A section that carries **no image** is never stamped.

Banners, sponsors and POIs all carry an image reference, so publish stamps each entry's `updatedAt` when anything else about it changes, and leaves it alone when nothing has. Closures, routes, stops and links carry no image at all, so there is nothing for a stamp to bust — and stamping would do active harm. For a closure the field is content in its own right (the detail sheet shows "Friday, March 12, 2027 9:41 AM"), so a publish time would overwrite real content. For routes, stops and links it is the editor's own freshness signal. In all four cases the field is passed through untouched.

Two consequences: the timestamp must be written **with an explicit offset** (`-05:00`, `-06:00`, or `Z`) and with a real calendar date, since a bare local time would be read in whatever zone the phone is set to; and **editing it is a change**, so it bumps the document's revision on the next publish.

## Never hand-edit `gh-pages`

The `gh-pages` branch is the **published artifact** — it's generated entirely by the `publish.yml` workflow and nothing else should touch it. If you need to fix something that's live, fix it on `main` and republish; don't edit `gh-pages` directly, your change will be overwritten by the next publish.

## The fixture-sync obligation

`tests/fixtures/content-payload.json` is a copy of chronos-mobile's own test fixture for the same data contract (`src/features/slices/content/content-codecs.ts`). If that contract changes on the mobile side, **re-copy its fixture here** — the `validate.test.mjs` test that checks this fixture validates clean is the tripwire that catches the two schemas drifting apart. There's no mechanical link between the two repos; this is the only thing holding them in sync.

**`pois`, `closures`, `shuttles` and `links` are currently ahead of the app.** The contract, the validator and the fixture here define them, but chronos-mobile's `content-codecs.ts` has no codec for any of the four yet, so the app reads all four sections as unknown and ignores them. That's safe in both directions — nothing breaks, nothing renders. When the mobile ticket adds the codecs, re-copy its fixture over this one and the tripwire covers them too. (`tests/fixtures/content-payload.json` is deliberately **not** updated here: it is the mobile side's fixture, and re-syncing it is that ticket's job, not this one's.)

## Local development

```bash
node scripts/validate.mjs                  # check content.json and content.mock.json against images-staging/
node scripts/publish.mjs --out /tmp/check   # build both published files and their previews, writing nothing to gh-pages
node --test tests/**/*.test.mjs
```

No npm dependencies — everything here is plain Node.
