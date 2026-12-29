/**
 * Starting list of platforms. Every value came from the platform's own pages on the date shown
 * and can be edited by the owner. What was not found there stays "unknown"; nothing is guessed.
 * allowsProgram: may a program post on the platform's website without its API? "unknown" is treated like "no".
 */
const D = '2026-12-29';
const f = (works, schedule, limits = '', source = '') => ({ works, schedule, limits, source, checked: source ? D : null });
const U = f('unknown', 'unknown');
export const FORMATS = Object.freeze(['text', 'image', 'short-video', 'long-video', 'carousel', 'story', 'link']);
export const PLATFORMS = Object.freeze([
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com', composeUrl: 'https://studio.youtube.com', allowsProgram: 'no',
    ruleNote: 'Its terms for Europe limit automated access.', ruleSource: 'https://ie.youtube.com/t/terms',
    formats: { text: U, image: U, 'short-video': f('yes', 'yes', 'Up to 3 minutes, square or tall', 'https://support.google.com/youtube/answer/12779649'), 'long-video': f('yes', 'yes', '', 'https://support.google.com/youtube/answer/1270709'), carousel: U, story: U, link: U } },
  { id: 'x', name: 'X', url: 'https://x.com', composeUrl: 'https://x.com/compose/post', allowsProgram: 'no',
    ruleNote: 'Its rules forbid programs that post through the website.', ruleSource: 'https://help.x.com/en/rules-and-policies/x-automation',
    formats: { text: f('yes', 'yes', '280 characters on a basic account', 'https://help.x.com/en/using-x/how-to-post'), image: U, 'short-video': U, 'long-video': U, carousel: U, story: U, link: U } },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com', composeUrl: 'https://business.facebook.com', allowsProgram: 'no',
    ruleNote: 'Automated access needs its permission. Business accounts schedule in Meta Business Suite.', ruleSource: 'https://srt.facebook.com/help/instagram/581066165581870',
    formats: { text: U, image: f('yes', 'yes', 'Business accounts', 'https://en-gb.facebook.com/business/learn/lessons/introduction-meta-business-suite'), 'short-video': f('yes', 'yes', 'Reels, business accounts', 'https://en-gb.facebook.com/business/learn/lessons/introduction-meta-business-suite'), 'long-video': U, carousel: U, story: f('yes', 'yes', 'Business accounts', 'https://en-gb.facebook.com/business/learn/lessons/introduction-meta-business-suite'), link: U } },
  { id: 'facebook', name: 'Facebook', url: 'https://www.facebook.com', composeUrl: 'https://business.facebook.com', allowsProgram: 'unknown',
    ruleNote: 'No clear permission was found. Pages schedule in Meta Business Suite; personal profiles were not verified.', ruleSource: '',
    formats: { text: f('yes', 'yes', 'Pages and groups you manage', 'https://business-auth.facebook.com/business/learn/lessons/introduction-meta-business-suite?locale=en_GB'), image: U, 'short-video': f('yes', 'yes', 'Reels on Pages', 'https://business-auth.facebook.com/business/learn/lessons/introduction-meta-business-suite?locale=en_GB'), 'long-video': U, carousel: U, story: f('yes', 'yes', 'Pages', 'https://business-auth.facebook.com/business/learn/lessons/introduction-meta-business-suite?locale=en_GB'), link: U } },
  { id: 'linkedin', name: 'LinkedIn', url: 'https://www.linkedin.com', composeUrl: 'https://www.linkedin.com/feed/', allowsProgram: 'no',
    ruleNote: 'It forbids programs that create posts.', ruleSource: 'https://www.linkedin.com/help/linkedin/answer/a1341387',
    formats: { text: f('yes', 'yes', 'Profile: 10 minutes to 3 months ahead. Page: 1 hour to 3 months', 'https://www.linkedin.com/help/linkedin/answer/a1347212'), image: U, 'short-video': U, 'long-video': U, carousel: f('unknown', 'no', 'Several pictures cannot be scheduled on a Page', 'https://www.linkedin.com/help/linkedin/answer/a1419179'), story: U, link: U } },
  { id: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com', composeUrl: 'https://www.tiktok.com/tiktokstudio/upload', allowsProgram: 'unknown',
    ruleNote: 'No clear permission was found. Business accounts can schedule on the web.', ruleSource: '',
    formats: { text: U, image: U, 'short-video': f('yes', 'yes', 'Business accounts: 15 minutes to 10 days ahead', 'https://ads.tiktok.com/business/en-US/blog/introducing-video-scheduler-now-you-can-plan-tiktoks-in-advance'), 'long-video': U, carousel: U, story: U, link: U } },
].map(p => Object.freeze({ ...p, checkedAt: D })));
