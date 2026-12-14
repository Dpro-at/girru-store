// The pull request check for who may change what (see owners.mjs). The workflow runs this file from the
// base commit, together with maintainers.json, so a pull request cannot change the check that judges it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { ownerCheck } from './owners.mjs';

const { PR_AUTHOR: author, PR_AUTHOR_ID: authorId, PR_ASSOCIATION: association, PR_BASE: base } = process.env;
if (!author || !/^\d+$/.test(authorId ?? '') || !base || !/^[0-9a-f]{40}$/.test(base)) { console.error('PR_AUTHOR, PR_AUTHOR_ID and PR_BASE are needed'); process.exit(2); }
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const inBase = (dir) => { try { return git('ls-tree', '-r', '--name-only', base, '--', `${dir}/`).trim() !== ''; } catch { return false; } };
let maintainers = [];
try { maintainers = JSON.parse(fs.readFileSync(new URL('./maintainers.json', import.meta.url), 'utf8')).githubIds.filter(Number.isSafeInteger); } catch { /* none: only the rules for everyone apply */ }
// Old and new paths of every change (no rename folding), NUL-separated so no name is quoted or hidden.
const files = [...new Set(git('diff', '--no-renames', '--name-only', '-z', `${base}...HEAD`).split('\0').filter(Boolean))];
const owners = [...new Set(files.filter((f) => f.startsWith('avatars/')).map((f) => f.split('/')[1]))];
const ownerIds = {};
for (const owner of owners) {
  const ids = new Set();
  for (const rev of [base, 'HEAD']) {
    let list = '';
    try { list = git('ls-tree', '-r', '-z', '--name-only', rev, '--', `avatars/${owner}/`); } catch { continue; }
    for (const f of list.split('\0').filter((x) => x.endsWith('/avatar.json'))) {
      try { const id = JSON.parse(git('show', `${rev}:${f}`))?.owner?.githubId; ids.add(Number.isSafeInteger(id) ? id : -1); } catch { ids.add(-1); }
    }
  }
  ownerIds[owner] = [...ids];
}
const r = ownerCheck({ author, authorId: Number(authorId), association, files }, { maintainers, existsInBase: inBase, ownerIds });
if (!r.ok) { console.error(`Not allowed: ${r.why}.\n${r.bad.map((f) => `  ${JSON.stringify(f)}`).join('\n')}`); process.exit(1); }
console.log(`Owners: OK (${r.why})`);
