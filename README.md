# Girru Store

Everything people can add to [Girru](https://github.com/Dpro-at/Girru): apps, MCP servers, skills, specialties, setups, avatars and model providers. The Store inside Girru reads this repository's `index.json` (and, from the Girru versions that have them, `setups.json` and `avatars.json`), so a new item shows up without a new Girru release.

## Layout

```
apps/<id>/manifest.json         an app (a page, tools and data of its own)
mcp/<id>/manifest.json          an MCP server
skills/<id>/manifest.json       a skill (written guidance)
specialties/<id>/manifest.json  a specialty (a job an agent can have)
setups/<id>/manifest.json       a setup (a ready company: agents, skills, apps and regular work), made by the Girru team
index.json                      built from the folders except setups/: never edit it by hand
index.sig.json                  the maintainer's signature over index.json and setups.json (signing/)
setups.json                     built from setups/: never edit it by hand
avatars/<owner>/<id>/avatar.json  an avatar (a 2D layer character, or a 3D GenVR body), with cover, LICENSE.md, README.md
avatars.json                    built from avatars/: never edit it by hand
providers/<id>/manifest.json    a model provider (a hosted model API or router), with its logo files
providers.json                  built from providers/: never edit it by hand
providers.sig.json              the maintainer's signature over providers.json
provider-kit/                   the checks, sample and test tools for model providers
```

One folder per item; the folder name is the item's id.

## A manifest

```json
{
  "id": "genvr",
  "kind": "app",
  "name": "GenVR",
  "summary": "3D worlds for your agents.",
  "description": "What it does, in plain words.",
  "icon": "globe",
  "maker": "Girru",
  "version": null,
  "updated": "2026-10-29",
  "category": "worlds",
  "permissions": ["What it asks for, in plain words"],
  "worksWith": [],
  "languages": ["English"],
  "pricing": { "model": "free" }
}
```

- `kind`: `app`, `mcp`, `skill`, `specialty` or `setup` (it must match the folder it is in).
- `category`: `marketing`, `sales`, `developer`, `worlds`, `trading`, `productivity` or `more`.
- `icon`: a Girru icon name, or `null` for the item's first letter.
- `permissions`: every thing the item can do, said plainly. Adding an item never gives its tools to an agent by itself.
- `pricing`: what it costs and who takes the money. Girru shows the word on the item's card.

  | `pricing` | Girru shows | For |
  |---|---|---|
  | `{ "model": "free" }` | Free | Nothing to pay anywhere. |
  | `{ "model": "free_plan", "billedBy": "provider" }` | Free plan | Free to use, with a paid plan from the maker. |
  | `{ "model": "usage", "billedBy": "provider" }` | Pay as you go, "Billed by <maker> to your own account" | A service paid per use with your own account and key, for example a bring-your-own-key MCP server. |
  | `{ "model": "paid", "billedBy": "provider" }` | Paid, "Billed by <maker> to your own account" | A subscription or licence bought from the maker. |

  `billedBy` is required for everything except `free`. Billing through Girru (`"billedBy": "girru"`, with an amount) comes later; until then the index refuses it. Older Girru versions show every item as Free.

## An app's package

An app that Girru can add has a `package/` folder next to its manifest:

```
apps/<id>/manifest.json
apps/<id>/package/agentplayer.plugin.json   same id and version as the manifest
apps/<id>/package/index.js                   its code (the plugin's "main")
apps/<id>/package/migrations/001_*.sql       its tables, named app_<id>__... only
```

`build-index` lists every file of the package with its size and SHA-256 in `index.json`. Girru gets each file, checks it against that list before writing anything, puts the app in the owner's data folder (never in the program), runs only the app's own migrations, and turns it on. A migration may only contain `CREATE TABLE IF NOT EXISTS` and `CREATE [UNIQUE] INDEX IF NOT EXISTS` for the app's own tables, named `app_<id>__...` (with `-` as `_`; ids never contain `--`), so an app can never change, read into or remove Girru's own data. Allowed files (lower-case extensions): `.js .mjs .json .sql .md .css .svg .png .txt`, at most 300 files and 5 MB. The exact root file `runtime-packages.npm` is also accepted for the reviewed Agent Connect runtime descriptor described below.

## Build the index

```bash
node scripts/build-index.mjs
```

`node scripts/build-index.mjs --check` fails when `index.json` is out of date; it runs on every pull request.

`index.sig.json` is the maintainer's signature over `index.json` and `setups.json` (Ed25519 + ML-DSA-65). Girru versions that pin the Store key use the index only as signed; see `signing/README.md`.

## Adding an item

See [CONTRIBUTING.md](CONTRIBUTING.md). Every addition is checked for security and reviewed before it is merged.

## A model provider

A company that runs a hosted model API or a model router can add it with one manifest and no code. Users turn it on with their own key, which stays in the Vault on their computer. Follow [docs/model-providers.md](docs/model-providers.md).

## Licence

MIT, see [LICENSE](LICENSE). Each item may carry its own licence in its folder.

## An app's runtime

An app whose program is too large for a package (the Code editor) lists a `runtime` in its manifest instead: one `.tar.gz` per platform, published as a release asset of this repository (tag `<id>-v<version>`) or, for Code, of [nabu-code](https://github.com/9mtm/nabu-code) (tag `code-v<version>`), with its size and SHA-256.

```json
"version": "1.0.0",
"runtime": {
  "version": "1.0.0",
  "protocolVersion": 1,
  "archives": {
    "darwin-arm64": { "url": "https://github.com/9mtm/nabu-code/releases/download/code-v1.0.0/girru-code-1.0.0-darwin-arm64.tar.gz", "sha256": "<64 hex>", "size": 123456789 }
  }
}
```

Platforms: `darwin-arm64`, `darwin-x64`, `win32-x64`, `linux-x64`. `runtime.version` equals the manifest `version`. Girru downloads only the archive for the computer it runs on, checks its size and SHA-256 before unpacking, unpacks plain files and folders only (no links, every path inside the folder) into its own app folder, and offers the newer version as an update. An app has a package or a manifest-level `runtime`, never both. Agent Connect’s reserved npm descriptor is part of its package, rather than a manifest-level `runtime`; the package file limits do not count the separately bounded pinned archives. The archives are made by Girru's own packer (`packages/desktop/scripts/pack-code-runtime.cjs`); nabu-code's release also carries `girru-store-runtime.json`, the exact `runtime` entry to copy into the manifest.


## Agent Connect

Agent Connect uses the existing `agent-connect-dpro` package and its 33 integrations; its version changes are listed in [apps/agent-connect/CHANGELOG.md](apps/agent-connect/CHANGELOG.md). Its reviewed `runtime-packages.npm` descriptor pins the library and 35 dependencies to exact npm archive URLs, sizes and SHA-256 hashes. Girru extracts these archives into the app folder without invoking npm or running package scripts. The descriptor is a reserved root package file; older Girru clients list the catalogue but cannot add this app until they support that file.

Get Agent Connect from the Store, restart Girru, then open Settings → Channels to enable it and configure a connection. Getting the app does not connect an account or install Python. Telegram and Discord use the existing Node transports; the other integrations need the package's existing optional Python environment. An in-place update preserves the owner's existing enabled setting. Removing the app stops its connections and keeps channel settings, credentials, history and provider state. Re-adding it leaves it disabled until the owner enables it again and restarts Girru.

## Optional app host packages

Call Center, Trading and Browser use `app-host.npm` protocol 1 and require an updated Girru host. Older clients keep the catalogue but ignore these packages. Dependency archives are pinned by name, version, path, byte size and SHA-256 and extracted without lifecycle scripts. They do not include a browser download.

Call Center and Browser program files are maintained as JavaScript in their `package/` folders. Trading uses the existing UI source in the Girru repository; reproduce its renderer with the already installed build dependencies:

```sh
node /path/to/Girru/packages/core-ui/scripts/build-store-trading.cjs --store-dir /absolute/path/to/girru-store
node scripts/build-index.mjs
node scripts/build-index.mjs --check
```

Review the program before publishing. Backend programs have Node privileges, and the Trading renderer runs as trusted same-origin application code. Its client adapter is not a third-party sandbox. Get does not itself grant agent tools or paper execution consent. Removal keeps saved data and permission decisions; enabling, re-adding or removing an app may require restarting Girru.

Browser is the existing Puppeteer API/tool engine. It uses an existing Puppeteer cache or an operator-configured absolute `GIRRU_BROWSER_EXECUTABLE`; it never imports an existing browsing profile. Native browser workspace and Playwright MCP distribution remain separate work.

A manifest may set `"hidden": true` to omit an item temporarily from the generated catalogue and collections while retaining its package. Remove the flag to list it again.

## A setup

The Girru team makes the Setups. To suggest one, open an issue; see [CONTRIBUTING.md](CONTRIBUTING.md#setups).

A setup is a ready company that the owner adds with one approval. It holds no code: it only points at
specialties, skills and apps of this store and describes the agents and their regular work in plain words.
Setups are listed in `setups.json`, not in `index.json`: Girru versions from before Setups refuse an index with a kind they do not know, so keeping them apart leaves those versions' Store working.

Besides the usual fields it has a `version` like `1.0.0` and a `setup` block:

```json
"setup": {
  "team": [
    { "id": "mira", "name": "Mira", "role": "Marketing lead", "specialty": "social-media-manager",
      "skills": ["social-planning"], "job": "Plans the month and hands out the work.", "portrait": "media/agent-mira-v1.png" }
  ],
  "apps": ["seo", "browser"],
  "work": [
    { "id": "plan-week", "title": "Plan the week", "by": "mira",
      "when": { "repeat": "weekly", "day": "mon", "time": "09:00" }, "ask": "Write this week's content plan for {company}." }
  ],
  "needs": ["Add your website in the SEO app so Mira can check it."],
  "about": "{company} is the owner's company. What it sells, and to whom: {offer}."
}
```

- `team`: 1 to 8 agents; `specialty`, `skills` and `apps` must be items of this store. A `portrait` is a 512 × 512 picture in the setup's `media/` folder.
- `work.when.repeat`: `daily`, or `weekly` with a `day` (`mon` … `sun`); `time` is `HH:MM`.
- `{company}` and `{offer}` are filled with what the owner writes when adding the setup.
- Covers are 1280 × 640 (`media/cover-v2.webp`); a page banner is 2400 × 400 (`media/banner-v2.webp`).

## An avatar

An avatar is a character an agent can wear in Girru: pictures and text only, no code, no permissions.
Avatars are listed in `avatars.json`, not in `index.json`, for the same reason as setups.

Avatars are kept by owner: `avatars/<owner>/<id>/`, where `<owner>` is your GitHub account in lower case
(`girru` holds the project's own). Put your numeric GitHub account id in `owner.githubId` (from
`https://api.github.com/users/<login>`). A pull request may change only its author's folder (matched by that id) and
`avatars.json`; anything else needs the Store team.

```
avatars/<owner>/<id>/
  avatar.json          schema 1, kind "avatar", type "2d-layers" or "3d", owner { id: <owner>, name, githubId },
                       figure (person, animal, robot, creature, other), portrays (fictional or real),
                       consent (true, only and always for a real person or animal), name, summary, version, updated, maker,
                       license (own-art, CC0-1.0 or CC-BY-4.0), madeWithAI, gender (optional), framing, style,
                       canvas + crops (head/half/full boxes), expressions (standard ids)
  cover.webp|png       the card picture, at most 1 MB
  layers/              transparent PNG/WebP layers on one canvas, named by Girru's layer kit
  layers/expressions/  each listed expression, and <id>_talk for one with "talk": true
  LICENSE.md           who made it, whether AI tools were used, how it may be used
  README.md            a short description for reviewers
```

Limits: 128 layers, 2.5 MB a layer, 24 MB in all; lower-case file names only. `avatars.json` lists every
file with its size and SHA-256, and Girru checks each one before it writes anything. Only your own art, or
art under a licence that allows it; never characters, textures or motion files of other products.

A **real** person or animal (`"portrays": "real"`) needs `"consent": true` and, in `LICENSE.md`, the consent
written by that person (or by the animal's owner). The Store team reviews every real one before it is merged.

### A 3D avatar

A 3D avatar has `"type": "3d"` and no `layers/`: it names one of GenVR's own bodies, which the GenVR engine draws
and moves (walk, gestures, the standard expressions). The folder holds only `avatar.json`, the cover, `LICENSE.md`
and `README.md`; no canvas or crops.

```
"type": "3d",
"body": { "engine": "genvr", "id": "robot" }   // robot, classic, simple, starter or warrior
```

The 3D avatars are `"hidden": true` until a Girru release can show them; they are not listed in `avatars.json` yet.
