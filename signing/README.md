# Signed Store index

Girru trusts `index.json` and `setups.json` only through `index.sig.json`, a statement
signed by the Store maintainer. It holds the SHA-256 of both files, the key id, a sequence
number that only grows, and an expiry date. The signature is a pair: Ed25519 and ML-DSA-65
(post-quantum); both must verify.

`providers.json` (model providers, see [the guide](../docs/model-providers.md)) has a statement of its own,
`providers.sig.json`, with the same key and the same rules. It decides where people's keys are sent, so Girru
never uses that list without a valid signature, not even the first time.

- `store-keys.json` lists the **public** keys. Girru pins the same keys in its own code.
  Private keys are kept offline by the maintainer and are never in this repository.
- Once Girru has accepted a signed index, it refuses an unsigned one, a changed file, an older
  statement and an expired one. It then keeps showing the last signed Store.

## For contributors

Nothing changes: build the index and open a pull request. The check
`node scripts/verify-signature.mjs` only warns that the index must be signed again.

## For the maintainer

After merging changes to `index.json`, `setups.json` or `providers.json` into `main`, sign from a Girru checkout:

```bash
npx tsx scripts/store-signing.ts sign <keyId> <path to this repository>
node scripts/verify-signature.mjs --strict
```

The command signs all three files. Commit `index.sig.json` and `providers.sig.json`, nothing else. Sign again before it expires (180 days by default); the check
warns 30 days before. A new key needs a new Girru release that pins it before it is used here.
