// Builds providers.json from providers/<id>/ (one manifest.json and the logo files each).
// The rules are the provider kit's (provider-kit/validate.mjs), the same ones Girru applies again
// on each computer. Girru uses the list only with a valid providers.sig.json (see signing/README.md).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { checkFolder, LOGOS } from '../provider-kit/validate.mjs';

const MAX_PROVIDERS = 300, MAX_BYTES = 2 * 1024 * 1024; // Girru's own limits: past them it refuses the whole list.
const SAMPLE_ID = 'example-router';

export function buildProviders(root) {
  const base = path.join(root, 'providers');
  const providers = [];
  const hosts = new Map();
  for (const id of fs.existsSync(base) ? fs.readdirSync(base).sort() : []) {
    if (id.startsWith('.')) continue; // .gitkeep
    const dir = path.join(base, id), where = `providers/${id}`;
    if (!fs.lstatSync(dir).isDirectory()) throw new Error(`${where}: only provider folders belong here`);
    if (id === SAMPLE_ID) throw new Error(`${where}: the sample stays in provider-kit/, give your folder your own id`);
    const { problems, manifest } = checkFolder(dir);
    if (problems.length) throw new Error(problems.map((p) => `${where}: ${p}`).join('\n'));
    // Two entries for one host would let one of them collect the other's keys and users.
    const host = new URL(manifest.api.baseUrl).hostname;
    if (hosts.has(host)) throw new Error(`${where}: ${host} is already used by providers/${hosts.get(host)}`);
    hosts.set(host, id);
    const logos = {};
    for (const name of Object.keys(LOGOS)) {
      const file = path.join(dir, name);
      if (fs.existsSync(file)) logos[name] = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    }
    providers.push({ manifest, logos });
  }
  const list = { schema: 1, providers };
  if (providers.length > MAX_PROVIDERS || Buffer.byteLength(JSON.stringify(list, null, 2)) >= MAX_BYTES) throw new Error(`providers.json is over Girru's limits (${MAX_PROVIDERS} providers, 2 MB)`);
  return list;
}
