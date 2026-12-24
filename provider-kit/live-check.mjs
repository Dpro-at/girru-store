#!/usr/bin/env node
// Runs the contract against your real API, with your own key, on your own computer:
//   GIRRU_PROVIDER_TEST_KEY=<key> node provider-kit/live-check.mjs providers/<id>
// It makes about five small calls, which your account pays for. The key is read from the
// environment only, goes only to the host in api.baseUrl, and is never printed.
import { checkFolder } from './validate.mjs';
import { runContract } from './contract.mjs';

const { problems, manifest } = process.argv[2] ? checkFolder(process.argv[2]) : { problems: ['Usage: node provider-kit/live-check.mjs providers/<id>'] };
if (problems.length) { for (const p of problems) console.error(`FAIL  ${p}`); process.exit(2); }
const key = process.env.GIRRU_PROVIDER_TEST_KEY;
if (!key) { console.error('Set GIRRU_PROVIDER_TEST_KEY to a key of your own account first.'); process.exit(2); }
console.log(`${manifest.name} at ${new URL(manifest.api.baseUrl).host}, model ${manifest.test.model}`);
const results = await runContract({ manifest, key });
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}: ${r.detail}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
