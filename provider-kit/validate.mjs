#!/usr/bin/env node
// Checks a provider folder: node provider-kit/validate.mjs providers/<id>
// Node built-ins only. It reads the files as data; it never runs or downloads anything.
import fs from 'node:fs';
import path from 'node:path';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCHEMA = JSON.parse(fs.readFileSync(path.join(HERE, 'provider-1.schema.json'), 'utf8'));

// Ids Girru already uses for something else.
const RESERVED_IDS = new Set(['auto', 'local', 'ollama', 'lmstudio', 'openai-local', 'subscription', 'provider', 'other', 'girru',
  'claude', 'claude-code', 'claude-cli', 'anthropic', 'openai', 'chatgpt', 'codex', 'antigravity', 'gemini', 'gemini-cli', 'google']);
// Hosts the Vault already ties to a provider name: an entry with that name must keep that host.
const KNOWN_HOSTS = { openrouter: 'openrouter.ai', groq: 'api.groq.com', mistral: 'api.mistral.ai', deepseek: 'api.deepseek.com', xai: 'api.x.ai' };
// Hosts of services Girru talks to itself: no entry may use them.
const TAKEN_HOSTS = new Set(['api.anthropic.com', 'api.openai.com', 'generativelanguage.googleapis.com']);
// Sign-in pages of accounts people use everywhere. A sign-in there would hand Girru, and then the entry's API, a key to that account.
const SHARED_SIGN_IN = ['google.com', 'googleapis.com', 'microsoft.com', 'microsoftonline.com', 'live.com', 'windows.net', 'github.com', 'gitlab.com', 'apple.com', 'facebook.com', 'openai.com', 'chatgpt.com', 'claude.ai', 'claude.com', 'anthropic.com', 'amazonaws.com', 'x.com', 'twitter.com', 'linkedin.com', 'discord.com'];
const onSite = (host, site) => host === site || host.endsWith(`.${site}`);
/** The only domain a sign-in may use: the website's, or for a well-known company the one of its API. */
// Endings under which anyone can get a name: they are nobody's own domain.
const OPEN_ENDING = /^(?:[a-z0-9-]+|(?:co|com|net|org|gov|gv|edu|ac|or|ne|go|gob|gouv|info|biz|ltd|plc|me|nom|web|firm|gen|ind)\.[a-z]{2})$/;
const SHARED_HOSTING = ['github.io', 'gitlab.io', 'pages.dev', 'workers.dev', 'vercel.app', 'netlify.app', 'web.app', 'firebaseapp.com', 'appspot.com', 'run.app', 'herokuapp.com', 'onrender.com', 'fly.dev', 'railway.app',
  'azurewebsites.net', 'cloudfront.net', 'amazonaws.com', 'blogspot.com', 'wordpress.com', 'wixsite.com', 'webflow.io', 'framer.app', 'notion.site', 'replit.app', 'hf.space', 'ngrok.io', 'ngrok.app', 'ngrok-free.app', 'trycloudflare.com', 'eu.org', 'us.com', 'uk.com', 'de.com', 'eu.com'];
const ownDomain = (site) => !OPEN_ENDING.test(site) && !SHARED_HOSTING.some((d) => onSite(site, d));
const withoutWww = (host) => (host.split('.').length > 2 ? host.replace(/^www\./, '') : host);
const siteOfHost = (host) => host.split('.').slice(-2).join('.');
const signInSite = (m) => (Object.hasOwn(KNOWN_HOSTS, m.id) ? siteOfHost(KNOWN_HOSTS[m.id]) : withoutWww(new URL(m.website).hostname));
/** The addresses of a sign-in, by field name. */
const signInUrls = (s) => ['authorizeUrl', 'deviceUrl', 'pageUrl', 'tokenUrl', 'revokeUrl'].filter((k) => s?.[k]).map((k) => [k, s[k]]);
const SAMPLE_ID = 'example-router';
// Control, direction and other invisible characters: they can make a name or an address read as something else.
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\u2028\u2029]/u;
const NOT_PUBLIC = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|example|onion|home\.arpa)$/;
const SECRET = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(sk|pk|rk|ghp|gho|github_pat|glpat|xox[abp]|AKIA|AIza)[-_A-Za-z0-9]{16,}/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}/i,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./,
];
const MAX_MANIFEST = 32 * 1024;
// Exact sizes: the big one for the Store, the small one for the model picker and next to an agent's picture.
// The dark pair is for logos that disappear on a dark background.
export const LOGOS = {
  'logo.png': { px: 512, kb: 100, required: true }, 'logo-small.png': { px: 96, kb: 20, required: true },
  'logo-dark.png': { px: 512, kb: 100 }, 'logo-small-dark.png': { px: 96, kb: 20 },
};

const KEYWORDS = new Set(['$schema', '$id', '$ref', '$defs', 'title', 'description', 'type', 'const', 'enum', 'pattern', 'minLength', 'maxLength',
  'minimum', 'maximum', 'items', 'minItems', 'maxItems', 'uniqueItems', 'properties', 'required', 'additionalProperties']);
const typeOf = (v) => v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v;

/** The small part of JSON Schema the manifest uses. An unknown keyword throws, so a rule is never skipped silently. */
export function checkSchema(value, schema, at = '', root = SCHEMA, out = []) {
  for (const k of Object.keys(schema)) if (!KEYWORDS.has(k)) throw new Error(`Unsupported schema keyword: ${k}`);
  const say = (m) => out.push(`${at || 'manifest'}: ${m}`);
  if (schema.$ref) checkSchema(value, schema.$ref.replace(/^#\//, '').split('/').reduce((o, k) => o[k], root), at, root, out);
  if ('const' in schema && value !== schema.const) say(`must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) say(`must be one of ${schema.enum.join(', ')}`);
  const t = typeOf(value);
  if (schema.type) {
    const types = [schema.type].flat();
    if (!types.includes(t) && !(t === 'integer' && types.includes('number'))) { say(`must be ${types.join(' or ')}`); return out; }
  }
  if (t === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) say(`needs at least ${schema.minLength} characters`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) say(`has more than ${schema.maxLength} characters`);
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) say('has the wrong format');
  }
  if (t === 'integer' || t === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) say(`must be at least ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) say(`must be at most ${schema.maximum}`);
  }
  if (t === 'array') {
    if (schema.minItems !== undefined && value.length < schema.minItems) say(`needs at least ${schema.minItems} entries`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) say(`has more than ${schema.maxItems} entries`);
    if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) say('has the same entry twice');
    if (schema.items) value.forEach((v, i) => checkSchema(v, schema.items, `${at}[${i}]`, root, out));
  }
  if (t === 'object') {
    const props = schema.properties ?? {};
    for (const k of schema.required ?? []) if (!Object.hasOwn(value, k)) say(`${k} is missing`);
    for (const [k, v] of Object.entries(value)) {
      if (Object.hasOwn(props, k)) checkSchema(v, props[k], at ? `${at}.${k}` : k, root, out);
      else if (schema.additionalProperties === false) say(`${k} is not a known field`);
    }
  }
  return out;
}

const siteOf = (host) => host.split('.').slice(-2).join('.');

/** Problems of one manifest as text; an empty list means it is fine. */
export function checkManifest(m, { folder } = {}) {
  const out = checkSchema(m, SCHEMA);
  if (out.length) return out;
  const sample = m.id === SAMPLE_ID;
  if (folder !== undefined && folder !== m.id) out.push(`id: must be the folder name (${folder})`);
  if (RESERVED_IDS.has(m.id)) out.push('id: already used by Girru');

  const urls = [];
  (function walk(v, at) {
    if (typeof v === 'string' && HIDDEN.test(v)) out.push(`${at}: has invisible characters`);
    else if (typeof v === 'string' && /^https:/.test(v)) urls.push([at, v]);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, at ? `${at}.${k}` : k);
  })(m, '');
  for (const [at, text] of urls) {
    let u;
    try { u = new URL(text); } catch { out.push(`${at}: is not a valid address`); continue; }
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    if (u.hostname.endsWith('.')) out.push(`${at}: must not end the host name with a dot`);
    if (u.port || u.username || u.password) out.push(`${at}: must have no port, user or password`);
    if (isIP(host.replace(/^\[|\]$/g, '')) || !host.includes('.')) out.push(`${at}: must be a public host name, not an IP address or a local name`);
    else if (NOT_PUBLIC.test(host) && !(sample && /(^|\.)router\.example$/.test(host))) out.push(`${at}: ${host} is not a public host`);
  }
  let api;
  try { api = new URL(m.api.baseUrl); } catch { return out; }
  if (/\/(chat\/completions|models)$/.test(api.pathname)) out.push('api.baseUrl: leave out /chat/completions and /models');
  if (`${api.origin}${api.pathname === '/' ? '' : api.pathname}` !== m.api.baseUrl) out.push('api.baseUrl: write it in its plain form, without . or .. parts');
  if (KNOWN_HOSTS[m.id] && api.hostname !== KNOWN_HOSTS[m.id]) out.push(`api.baseUrl: ${m.id} must use ${KNOWN_HOSTS[m.id]}`);
  const sameHost = Object.entries(KNOWN_HOSTS).find(([id, h]) => h === api.hostname && id !== m.id);
  if (sameHost) out.push(`id: ${api.hostname} belongs to ${sameHost[0]}`);

  if (TAKEN_HOSTS.has(api.hostname)) out.push(`api.baseUrl: ${api.hostname} is already used by Girru`);

  const { auth } = m.api;
  if ((auth.type === 'header') !== (auth.header !== undefined)) out.push('api.auth.header: is needed with type "header" and only there');
  if (!auth.keyPageUrl && !auth.signIn) out.push('api.auth: needs keyPageUrl, signIn or both');
  if (auth.type === 'header' && !auth.keyPageUrl) out.push('api.auth.type: "header" is only for keys, so it needs keyPageUrl');
  if (auth.signIn) {
    const browser = auth.signIn.flow === 'browser';
    if (!ownDomain(signInSite(m))) out.push(`website: with signIn it must be on a domain of your own, not ${signInSite(m)}`);
    if (!onSite(api.hostname, signInSite(m))) out.push(`api.baseUrl: with signIn it must be on the same domain as the sign-in, ${signInSite(m)}`);
    if (browser !== (auth.signIn.authorizeUrl !== undefined)) out.push('api.auth.signIn.authorizeUrl: is needed with flow "browser" and only there');
    for (const k of ['deviceUrl', 'pageUrl']) if (browser === (auth.signIn[k] !== undefined)) out.push(`api.auth.signIn.${k}: is needed with flow "code" and only there`);
    for (const [k, text] of signInUrls(auth.signIn)) {
      const u = new URL(text), site = signInSite(m);
      if (u.href !== text) out.push(`api.auth.signIn.${k}: write it in its plain form, without . or .. parts`);
      if (SHARED_SIGN_IN.some((d) => onSite(u.hostname, d)) || Object.entries(KNOWN_HOSTS).some(([id, h]) => id !== m.id && onSite(u.hostname, siteOfHost(h)))) out.push(`api.auth.signIn.${k}: ${u.hostname} is not your own sign-in`);
      else if (!onSite(u.hostname, site)) out.push(`api.auth.signIn.${k}: ${u.hostname} is not on your own domain ${site}`);
    }
  }
  if ((m.models.source === 'manifest') !== (m.models.list !== undefined)) out.push('models.list: is needed with source "manifest" and only there');
  if (m.models.list) {
    const ids = m.models.list.map((x) => x.id);
    if (new Set(ids).size !== ids.length) out.push('models.list: has the same model id twice');
    if (!ids.includes(m.test.model)) out.push('test.model: is not in models.list');
    if (m.models.list.some((x) => x.tools) && !m.capabilities.tools) out.push('capabilities.tools: is false but a model has tools');
    if (m.models.list.some((x) => x.imageInput) && !m.capabilities.imageInput) out.push('capabilities.imageInput: is false but a model takes images');
  }
  if (m.privacy.forwardsToOthers && !m.privacy.subprocessorsUrl) out.push('privacy.subprocessorsUrl: is needed when forwardsToOthers is true');
  if ((m.pricing.model !== 'free') !== (m.pricing.billedBy === 'provider')) out.push('pricing.billedBy: must be "provider" for every model except "free"');
  if (new Date(`${m.updated}T00:00:00Z`).toISOString().slice(0, 10) !== m.updated) out.push('updated: is not a real date');
  return out;
}

/** Things a maintainer should look at; they do not fail the check. */
export function warnings(m) {
  const out = [];
  if (siteOf(new URL(m.api.baseUrl).hostname) !== siteOf(new URL(m.website).hostname)) out.push('api.baseUrl and website are on different domains: explain why in the pull request');
  if (m.api.auth.keyPageUrl && siteOf(new URL(m.api.auth.keyPageUrl).hostname) !== siteOf(new URL(m.website).hostname)) out.push('keyPageUrl and website are on different domains: explain why in the pull request');
  if (m.privacy.trainsOnUserData !== 'no') out.push(`trainsOnUserData is "${m.privacy.trainsOnUserData}": Girru must show this before the user turns it on`);
  if (m.privacy.retentionDays === null) out.push('retentionDays is null: Girru must show "no fixed limit" before the user turns it on');
  return out;
}

export function checkLogo(buf, name = 'logo.png') {
  const { px, kb } = LOGOS[name];
  if (buf.length > kb * 1024) return [`${name}: is larger than ${kb} KB`];
  if (buf.length < 33 || !buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) || buf.toString('latin1', 12, 16) !== 'IHDR') return [`${name}: is not a PNG file`];
  if (buf.includes('acTL')) return [`${name}: must not be animated`];
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  return w === px && h === px ? [] : [`${name}: must be exactly ${px}x${px} px (this is ${w}x${h})`];
}

/** Checks a whole folder. Returns { problems, notes, manifest }. */
export function checkFolder(dir) {
  const problems = [];
  const real = path.resolve(dir);
  for (const e of fs.readdirSync(real, { withFileTypes: true })) {
    if (!e.isFile()) problems.push(`${e.name}: only plain files are allowed (no folders or links)`);
    else if (e.name !== 'manifest.json' && !Object.hasOwn(LOGOS, e.name)) problems.push(`${e.name}: only manifest.json and the logo files are allowed`);
  }
  const file = path.join(real, 'manifest.json');
  if (!fs.existsSync(file)) return { problems: [...problems, 'manifest.json: is missing'], notes: [], manifest: null };
  if (problems.length) return { problems, notes: [], manifest: null };
  const text = fs.readFileSync(file, 'utf8');
  if (text.length > MAX_MANIFEST) return { problems: ['manifest.json: is larger than 32 KB'], notes: [], manifest: null };
  // Never repeat the match: a check's output is public.
  if (SECRET.some((r) => r.test(text))) problems.push('manifest.json: contains something that looks like a key. Remove it and revoke that key');
  let m;
  try { m = JSON.parse(text); } catch { return { problems: [...problems, 'manifest.json: is not valid JSON'], notes: [], manifest: null }; }
  problems.push(...checkManifest(m, { folder: path.basename(real) }));
  const has = (name) => fs.existsSync(path.join(real, name));
  for (const [name, { required }] of Object.entries(LOGOS)) {
    if (has(name)) problems.push(...checkLogo(fs.readFileSync(path.join(real, name)), name));
    else if (required) problems.push(`${name}: is missing`);
  }
  if (has('logo-dark.png') !== has('logo-small-dark.png')) problems.push('logo-dark.png and logo-small-dark.png: add both or none');
  return { problems, notes: problems.length ? [] : warnings(m), manifest: problems.length ? null : m };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir || !fs.existsSync(dir)) { console.error('Usage: node provider-kit/validate.mjs providers/<id>'); process.exit(2); }
  const { problems, notes } = checkFolder(dir);
  for (const p of problems) console.error(`FAIL  ${p}`);
  for (const n of notes) console.log(`NOTE  ${n}`);
  console.log(problems.length ? `${problems.length} problem(s) to fix.` : 'The manifest is valid.');
  process.exit(problems.length ? 1 : 0);
}
