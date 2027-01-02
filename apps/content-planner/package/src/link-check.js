/**
 * "I posted it": asks the platform's own public embed address who wrote the post behind a link.
 * No sign-in, no key, no reading of pages. It runs only when the owner presses the button.
 */
const ASK = {
  youtube: link => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}`,
  x: link => `https://publish.x.com/oembed?omit_script=1&dnt=true&url=${encodeURIComponent(link)}`,
  tiktok: link => `https://www.tiktok.com/oembed?url=${encodeURIComponent(link)}`,
};
export const canCheck = platform => Object.hasOwn(ASK, platform);
const plain = v => String(v ?? '').replace(/https?:\/\/\S+/g, ' ').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ENTITY = { amp: '&', quot: '"', nbsp: ' ', mdash: '—', '#39': "'" };
// Read only plain text, line breaks and links in the first embed paragraph.
// An unexpected tag or broken structure leaves the text check to the owner.
function paragraph(html) {
  if (typeof html !== 'string') return '';
  const start = /<p(?:\s[^<>]*)?>/i.exec(html);
  if (!start) return '';
  const parts = [];
  let inLink = false, at = start.index + start[0].length;
  while (at < html.length) {
    const next = html.indexOf('<', at);
    if (next < 0) return '';
    if (!inLink) parts.push(html.slice(at, next));
    const end = html.indexOf('>', next);
    if (end < 0) return '';
    const tag = html.slice(next + 1, end).trim().toLowerCase();
    if (tag === '/p' && !inLink) {
      return parts.join('').replace(/&([a-z]+|#39);/g, (_, k) => Object.hasOwn(ENTITY, k) ? ENTITY[k] : ' ')
        .replace(/[<>]/g, ' ');
    }
    if (!inLink && /^a(?:\s[^<>]*)?$/.test(tag)) { inLink = true; parts.push(' '); }
    else if (inLink && tag === '/a') inLink = false;
    else if (/^br\s*\/?$/.test(tag)) parts.push(' ');
    else return '';
    at = end + 1;
  }
  return '';
}
const key = v => String(v ?? '').trim().replace(/^@/, '').toLowerCase();
const lastPart = url => { try { return key(decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '')); } catch { return ''; } };
const alike = (a, b) => { const x = plain(a), y = plain(b); if (!x || !y) return null; const n = Math.min(40, x.length, y.length); return x.includes(y.slice(0, n)) || y.includes(x.slice(0, n)); };
/** state: match · account_only · other_account · other_text · not_visible · not_possible */
export async function lookAtLink(platform, account, post, link, get = fetch) {
  if (!canCheck(platform)) return { state: 'not_possible' };
  let data;
  try {
    const r = await get(ASK[platform](link), { redirect: 'error', signal: AbortSignal.timeout(10000), headers: { accept: 'application/json' } });
    if ([400, 401, 403, 404].includes(r.status)) return { state: 'not_visible' };
    if (!r.ok) return { state: 'not_possible' };
    const text = await r.text(); if (text.length > 200000) return { state: 'not_possible' };
    data = JSON.parse(text);
  } catch { return { state: 'not_possible' }; }
  if (!data || typeof data !== 'object') return { state: 'not_possible' };
  // TikTok answers without a name; its own link carries it.
  const first = new URL(link).pathname.split('/').filter(Boolean)[0] ?? '', author = platform === 'tiktok' ? (first.startsWith('@') ? key(first) : '') : lastPart(data.author_url);
  const title = platform === 'x' ? paragraph(data.html) : String(data.title ?? ''), who = { author: author.slice(0, 120), title: title.trim().slice(0, 200) };
  const known = [key(account.handle), lastPart(account.url)].filter(Boolean);
  if (!author || !known.length) return { state: 'not_possible', ...who };
  if (!known.includes(author)) return { state: 'other_account', ...who };
  const same = platform === 'youtube' ? [alike(title, post.title), alike(title, post.body)] : [alike(title, post.body), alike(title, post.title)];
  return { state: same.includes(true) ? 'match' : same.every(x => x === null) ? 'account_only' : 'other_text', ...who };
}
