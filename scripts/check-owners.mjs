// A pull request may change only its author's own avatars (avatars/<author>/…), unless the author is one of
// the project's own people. Run by the Store workflow with the author, their association and the base commit.
import { execFileSync } from 'node:child_process';
import { ownerProblems } from './avatars.mjs';

const { PR_AUTHOR: author, PR_ASSOCIATION: association, PR_BASE: base } = process.env;
if (!author || !base || !/^[0-9a-f]{40}$/.test(base)) { console.error('PR_AUTHOR and PR_BASE (a commit) are needed'); process.exit(2); }
const files = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { encoding: 'utf8' }).split('\n').filter(Boolean);
const bad = ownerProblems(author, association, files);
if (bad.length) {
  console.error(`${author} may change only avatars/${author.toLowerCase()}/. Not allowed:\n${bad.map((f) => `  ${f}`).join('\n')}`);
  process.exit(1);
}
console.log('Avatar owners: OK');
