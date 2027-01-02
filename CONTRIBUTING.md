# Adding to the Girru Store

1. Fork this repository and add one folder for your item under `apps/`, `mcp/`, `skills/` or `specialties/`, with a `manifest.json`, or under `avatars/<your GitHub account>/` with an `avatar.json` (see the README).
   A model provider or router goes under `providers/` and has its own guide: [docs/model-providers.md](docs/model-providers.md).
   Setups (`setups/`) are made by the Girru team; see [Setups](#setups).
2. Run `node scripts/build-index.mjs` and commit the updated `index.json` (and `avatars.json` or `providers.json` when you changed an avatar or a provider).
3. Do not edit `index.sig.json` or `providers.sig.json`: a maintainer signs the lists after merging (see `signing/README.md`).
4. Open a pull request that says what the item does and why it asks for each permission.

An automatic check lets a pull request from outside the team add **one new item folder** outside `setups/` (or change only your own avatars) and the generated index files. To change an item that is already in the Store, open an issue: a maintainer updates it. The check runs from `main` (`.github/workflows/owners.yml`), so a pull request cannot change or skip it.

## Setups

Setups are ready teams for a kind of business, such as a clinic or a marketing agency. The Girru team makes them, so they stay general and work with any provider. Pull requests that add one are not accepted.

- **You have an idea for a Setup?** Open an [issue](https://github.com/Dpro-at/girru-store/issues) and say which business it is for and what work repeats every week.
- **Your company runs a model API or a router?** Add it as a [model provider](docs/model-providers.md): one manifest file, your logo and no code.
- **Your company runs tools for agents?** Add your MCP server under `mcp/`.

## Company partnerships

After your Store pull request merges, you can [add your item to Girru’s community list](https://github.com/Dpro-at/Girru/blob/develop/COMMUNITY.md#add-your-item-to-this-list). If you represent a company, you can also [request a partner profile](https://girru.dev/partnership/). Use the email link there to send the merged pull request, company name, preferred website and a short description. Confirm that we may publish the name, description and link. A logo is optional and needs separate permission.

Keep partnership requests out of the Store manifest and generated index. Partnership is optional and does not affect review, acceptance or Store ranking. If you’d like to publish a Girru setup guide on your site, we’re happy to help. No return link is required.

Maintainers can use the [post-merge thank-you example](https://github.com/Dpro-at/Girru/blob/develop/docs/contributing/agent-workflow.md#thank-contributors-after-merging) to thank the contributor and invite their company once.

## Review

- Every pull request is first checked by an automated security review: what the item can reach, what it sends, and whether it asks for more than it needs.
- Then a maintainer reviews it by hand. Nothing is merged before both.
- Items that hide what they do, collect data they do not need, or name other products to imitate them are refused.

## Rules

- English only, in the manifest and in the item's files.
- One item per pull request.
- No secrets, keys or personal data in any file.
- `pricing` says what it costs and who takes the money (see the README): `{ "model": "free" }`, or `free_plan`, `usage` (pay as you go) or `paid` with `"billedBy": "provider"` when the item's maker bills the owner's own account. Billing through Girru is not open yet.

## Icons and gallery images

Keep the existing `icon` name (or null) as a fallback. You may also add:

```json
{
  "iconImage": "media/icon.gif",
  "images": [
    { "src": "media/cover.jpg", "alt": "A useful description of the cover." },
    { "src": "media/walkthrough.gif", "alt": "A description of the animated demonstration." }
  ]
}
```

Place these files in your item's `media/` folder, alongside its manifest. The first
image is the cover; the remaining entries appear in the same order. PNG, JPEG,
WebP and GIF are supported, with lowercase extensions. Keep icons at most 1 MB,
each gallery file at most 5 MB, at most eight gallery entries, and all referenced
media at most 20 MB per item. A wide 2:1 cover works well; other proportions are
shown without cropping. Provide English alternative text for every gallery image.

Use only media you can publish. Avoid flashing loops and private information.
External URLs, symlinks, SVG and executable formats are not accepted as media.
The index builder checks paths, signatures, sizes and content hashes. The website
verifies and copies the files during its build; visitors load them from girru.dev.
GIF bytes are retained, with a static first-frame alternative and pause control.
The site's reduced-motion setting starts animated media paused. These optional
fields currently serve the website; older Girru clients keep using `icon`.

Run `node --test scripts/tests/catalog-media.test.mjs`, then
`node scripts/build-index.mjs` and commit your media, manifest and updated index
together. Files do not appear publicly until the reviewed catalogue is published.
