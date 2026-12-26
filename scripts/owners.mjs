// Who may change what in a pull request. A maintainer (scripts/maintainers.json, by numeric account id)
// may change anything. Anyone else may add one new item folder (apps/, mcp/, skills/, specialties/,
// or providers/<id>/ that is not in the base yet), change only their own avatars (see avatars.mjs), and the
// generated index files. Everything else (setups/, which the Girru team makes,
// scripts, workflows, signing, other people's items) is refused.
import { ownerProblems } from './avatars.mjs';

export const ITEM_KINDS = ['apps', 'mcp', 'skills', 'specialties', 'providers'];
export const GENERATED = ['index.json', 'setups.json', 'avatars.json', 'providers.json'];

/**
 * @param {object} pr author, authorId (number), association, files (changed paths)
 * @param {object} base maintainers (numeric ids), existsInBase(dir) → boolean, ownerIds (avatar owners, see avatars.mjs)
 * @returns {{ ok: boolean, why: string, bad: string[] }}
 */
export function ownerCheck({ author, authorId, association, files }, { maintainers = [], existsInBase, ownerIds = {} }) {
  if (maintainers.includes(Number(authorId))) return { ok: true, why: `${author} is a Store maintainer`, bad: [] };
  if (['OWNER', 'MEMBER', 'COLLABORATOR'].includes(String(association))) return { ok: true, why: `${author} is on the Store team`, bad: [] };
  const newItems = new Set();
  const rest = [];
  for (const f of files) {
    const [top, id, ...more] = f.split('/');
    if (ITEM_KINDS.includes(top) && id && more.length && !id.startsWith('.') && !existsInBase(`${top}/${id}`)) newItems.add(`${top}/${id}`);
    else if (!GENERATED.includes(f)) rest.push(f);
  }
  const bad = ownerProblems(author, association, rest, Number(authorId), ownerIds);
  if (rest.some((f) => f.startsWith('setups/'))) return { ok: false, why: 'Setups are made by the Girru team; see CONTRIBUTING.md, Setups', bad };
  if (newItems.size > 1) return { ok: false, why: `one item per pull request (this one adds ${[...newItems].join(', ')})`, bad: [...newItems] };
  if (bad.length) return { ok: false, why: `${author} may add one new item folder, change only avatars/${String(author).toLowerCase()}/ and the generated index files`, bad };
  return { ok: true, why: newItems.size ? `a new item: ${[...newItems][0]}` : 'own avatars only', bad: [] };
}
