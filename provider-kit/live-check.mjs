#!/usr/bin/env node
// Runs the contract against your real API, on your own computer:
//   GIRRU_PROVIDER_TEST_KEY=<key> node provider-kit/live-check.mjs providers/<id>
//   node provider-kit/live-check.mjs providers/<id> --sign-in    (signs in on your page instead, when the manifest has signIn)
// It makes about five small calls, which your account pays for. The key is read from the environment
// only. A key or sign-in goes only to the hosts in the manifest, and is never printed or saved.
import { checkFolder } from './validate.mjs';
import { runContract } from './contract.mjs';
import { asBearer, checkSignIn } from './sign-in.mjs';

const args = process.argv.slice(2), withSignIn = args.includes('--sign-in'), folder = args.find((a) => !a.startsWith('--'));
const { problems, manifest } = folder ? checkFolder(folder) : { problems: ['Usage: node provider-kit/live-check.mjs providers/<id> [--sign-in]'] };
if (problems.length) { for (const p of problems) console.error(`FAIL  ${p}`); process.exit(2); }
const { auth } = manifest.api, key = process.env.GIRRU_PROVIDER_TEST_KEY;
if (withSignIn && !auth.signIn) { console.error('The manifest has no api.auth.signIn.'); process.exit(2); }
if (!withSignIn && !auth.keyPageUrl) { console.error('Users of this provider only sign in: run it with --sign-in.'); process.exit(2); }
if (!withSignIn && !key) { console.error('Set GIRRU_PROVIDER_TEST_KEY to a key of your own account first.'); process.exit(2); }
console.log(`${manifest.name} at ${new URL(manifest.api.baseUrl).host}, model ${manifest.test.model}, ${withSignIn ? 'with a sign-in' : 'with a key'}`);
const results = [];
const say = (list) => { for (const r of list.slice(results.length)) { results.push(r); console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}: ${r.detail}`); } };
if (withSignIn) {
  // The page address goes to the error output, so the lines to paste stay clean.
  const s = await checkSignIn({ manifest, show: (text, url) => console.error(`\n${text}\n${url}\n`) });
  say([...s.results]);
  if (s.access) { say([...results, ...await runContract({ manifest: asBearer(manifest), key: s.access })]); const before = s.results.length; await s.end(); say([...results, ...s.results.slice(before)]); }
} else say(await runContract({ manifest, key }));
process.exit(results.every((r) => r.ok) ? 0 : 1);
