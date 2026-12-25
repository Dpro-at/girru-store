# Review checklist: model provider

For maintainers. Every line needs a yes before merging.

**Scope**
- [ ] Only `providers/<id>/manifest.json`, the logo files and the generated `providers.json` changed. Anything else, above all `provider-kit/`, is a separate pull request.
- [ ] The validator passes when run from `main`, not from the pull request's copy.
- [ ] Its notes are answered in the pull request.

**Who**
- [ ] The author can speak for the company: company email domain on the account, a public page, or a reply through `supportUrl`.
- [ ] The small logo is readable at 12 px in light and dark mode, and the large one is sharp on a Store card.
- [ ] Name and logo are the company's own and do not imitate another provider.

**Where the key goes**
- [ ] The host in `baseUrl` belongs to the company and appears in its own public documentation.
- [ ] `keyPageUrl` is the official key page.
- [ ] With `signIn`: every sign-in address is the company's own, documented, and on the domain in `website`, which really is the company's. The sign-in page names Girru and the company.
- [ ] With `signIn`: the company registered Girru as a public client with exactly the address in the guide, and `clientId` is not a secret.
- [ ] For a change: is the host new, or a sign-in address or `clientId`? Then review it like a new provider.

**What users are told**
- [ ] Policy and terms open and agree with `regions`, `trainsOnUserData` and `retentionDays`.
- [ ] A router that forwards prompts says so, and its list of companies opens.
- [ ] The price page opens and fits `pricing.model`.

**Does it work**
- [ ] The live check output is there, for the key and for the sign-in when it is offered, all lines are PASS, and the host and model fit the manifest.
- [ ] A maintainer repeated the live check, or the pull request says that nobody did. Never ask the company for a key in public.

**After merging**
- [ ] `providers.json` is signed again (`providers.sig.json`, see [signing](../signing/README.md)). Until then Girru keeps the last signed list, and a new installation shows no provider.
- [ ] The provider is off for everyone until each user turns it on.
- [ ] Release notes name it as "available", never as "partner" or "recommended".
