// The Browser app's browser_workspace tool against a stand-in desktop broker (no network beyond loopback).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const tool = (await import(path.join(ROOT, 'apps/browser/package/index.js'))).default;

function broker(dir) {
  const owner = 'a'.repeat(64), seen = [];
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      const v = JSON.parse(body || '{}'), auth = req.headers.authorization;
      seen.push({ route: req.url, auth, body: v });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/agents' && auth === 'Bearer ' + owner) {
        const file = path.join(dir, v.id + '.json');
        fs.writeFileSync(file, JSON.stringify({ schema: 1, url: `http://127.0.0.1:${server.address().port}`, token: 'b'.repeat(64) }));
        return res.end(JSON.stringify({ id: v.id, connectionFile: file }));
      }
      if (req.url === '/call' && auth === 'Bearer ' + 'b'.repeat(64)) {
        if (v.name === 'browser_navigate' && String(v.arguments?.url).includes('127.0.0.1')) return res.end(JSON.stringify({ content: [{ type: 'text', text: 'This address is not allowed for agents.' }], isError: true }));
        return res.end(JSON.stringify({ content: [{ type: 'text', text: `ok ${v.name}` }] }));
      }
      res.statusCode = 403; res.end('{}');
    });
  });
  return { server, owner, seen };
}

test('an agent reaches its own tab with one stable identity, and gets the broker’s reasons', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-browser-tool-'));
  const b = broker(dir);
  await new Promise(r => b.server.listen(0, '127.0.0.1', r));
  const file = path.join(dir, 'owner-runtime.json');
  fs.writeFileSync(file, JSON.stringify({ schema: 1, presentation: 'embedded', url: `http://127.0.0.1:${b.server.address().port}`, token: b.owner }));
  process.env.DPRO_BROWSER_CONNECTION_FILE = file;
  let registered;
  await tool.register({ registerTool: t => { registered = t; }, db: { prepare: () => ({ get: id => (id === 'agent-1' ? { id, name: 'Sara', department: 'Marketing' } : undefined) }) } });
  assert.equal(registered.name, 'browser_workspace');
  assert.match(registered.description, /untrusted input/);
  assert.ok(registered.input_schema.properties.action.enum.includes('bookmarks'));
  const run = (action, args, ctx = { userId: 'owner', agentId: 'agent-1', sessionId: 's1' }) => registered.execute({ action, arguments: args }, ctx);
  assert.equal((await run('navigate', { url: 'https://example.com/' })).content[0].text, 'ok browser_navigate');
  await run('snapshot', undefined, { userId: 'owner', agentId: 'agent-1', sessionId: 's2' });
  const ids = b.seen.filter(s => s.route === '/agents').map(s => s.body.id);
  assert.equal(new Set(ids).size, 1, 'the same agent keeps one identity across chats');
  assert.equal(b.seen.find(s => s.route === '/agents').body.workspaceId, ids[0]);
  assert.equal(b.seen.find(s => s.route === '/agents').body.agentKey, 'agent-1', 'the owner’s rules for this agent follow it');
  assert.equal((await run('rules', {})).content[0].text, 'ok browser_rules');
  assert.equal((await run('bookmarks', { action: 'list' })).content[0].text, 'ok browser_bookmarks');
  const refused = await run('navigate', { url: 'http://127.0.0.1:41521/' });
  assert.equal(refused.error, 'This address is not allowed for agents.');
  assert.match((await run('navigate', {}, { userId: 'owner', agentId: 'nobody', sessionId: 's1' })).error, /could not be verified/);
  assert.match((await run('drop_tables', {})).error, /authenticated agent chat/);
  delete process.env.DPRO_BROWSER_CONNECTION_FILE;
  assert.match((await run('snapshot', {})).error, /desktop app/);
  b.server.close();
});

test('the package downloads and starts nothing', () => {
  const host = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/browser/package/app-host.npm'), 'utf8'));
  assert.deepEqual(host, { schema: 1, host: 'browser', protocolVersion: 1 });
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'apps/browser/package')).sort(), ['agentplayer.plugin.json', 'app-host.npm', 'index.js', 'package.json']);
});
