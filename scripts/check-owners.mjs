// A pull request from outside the project may change only its author's own avatars (avatars/<login>/…,
// owned by the author's numeric account id) and the generated avatars.json. The workflow runs this file
// from the base commit, so a pull request cannot change the check that judges it.
import { execFileSync } from 'node:child_process';
import { ownerProblems } from './avatars.mjs';

const { PR_AUTHOR: author, PR_AUTHOR_ID: authorId, PR_ASSOCIATION: association, PR_BASE: base } = process.env;
if (!author || !/^\d+$/.test(authorId ?? '') || !base || !/^[0-9a-f]{40}$/.test(base)) { console.error('PR_AUTHOR, PR_AUTHOR_ID and PR_BASE are needed'); process.exit(2); }
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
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
const bad = ownerProblems(author, association, files, Number(authorId), ownerIds);
if (bad.length) {
  console.error(`${author} may change only avatars/${author.toLowerCase()}/ (owned by account ${authorId}) and avatars.json. Not allowed:\n${bad.map((f) => `  ${JSON.stringify(f)}`).join('\n')}`);
  process.exit(1);
}
console.log('Avatar owners: OK');
