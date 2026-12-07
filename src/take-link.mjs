import { readPublicArticle } from './public-article.mjs';

export function postTopics(text) {
  const clean = text.replace(/https?:\/\/\S+|@[\w]+/g, ' ');
  const symbols = [...clean.matchAll(/\$([A-Z][A-Z0-9]{1,11})\b/g)].map((match) => match[1]);
  const named = [...clean.matchAll(/\b(?:nicknamed|named|called|dubbed)\s+[‘’“”'"]?([A-Z][\p{L}\p{N}-]{2,})/gu)]
    .map((match) => match[1]);
  const names = [...clean.matchAll(/\b(?:[A-Z]{3,8}(?:-\d+)?|[A-Z][a-z]+[A-Z][a-z]+|Murmur(?: Exchange)?)\b/g)]
    .map((match) => match[0]).filter((name) => !/^(BREAKING|UPDATE|URGENT|EXCLUSIVE|YES|NOT|THE|USD|USDC|UTC|NFT|CEO)$/.test(name));
  const aliases = { NVIDIA: 'NVIDIA', NVDA: 'NVIDIA', Sandisk: 'SanDisk', SNDK: 'SanDisk',
    Murmur: 'Murmur Exchange' };
  return [...new Set([...named, ...symbols, ...names].map((name) => aliases[name] ?? name))].slice(0, 4);
}

export async function readTakeLink(input, fetcher = fetch) {
  if (!/^https:\/\/\S+$/i.test(input)) return null;
  let url;
  try { url = new URL(input); } catch { return null; }
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/^www\./, '');
  const post = /^\/(?:[\w]+\/status|i\/web\/status)\/(\d+)\/?$/.exec(url.pathname);
  if (post && ['x.com', 'twitter.com'].includes(host)) {
    const query = new URLSearchParams({ url: 'https://x.com' + url.pathname, omit_script: 'true' });
    try {
      const response = await fetcher('https://publish.x.com/oembed?' + query,
        { redirect: 'error', signal: AbortSignal.timeout(3500) });
      if (response.ok) {
        const { html } = await response.json();
        const paragraph = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1];
        const text = paragraph?.replace(/<a\b[^>]*>https?:\/\/[^<]*<\/a>/gi, '')
          .replace(/<[^>]*>/g, ' ').replace(/&(?:amp|quot|#39|lt|gt);/g, (entity) =>
            ({ '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>' })[entity])
          .replace(/\s+/g, ' ').trim().slice(0, 8000);
        if (text) return { kind: 'post', text };
      }
    } catch {}
    return { kind: 'unavailable' };
  }
  const article = await readPublicArticle(url);
  if (article) return { kind: 'article', text: article };
  const segments = url.pathname.split('/').filter(Boolean);
  const comments = segments.indexOf('comments');
  const slug = host === 'reddit.com' && comments >= 0 ? segments[comments + 2] : segments.at(-1);
  const text = slug?.replace(/\.(?:html?|aspx|php)$/i, '').replace(/[-_]+/g, ' ');
  return text && /[a-z]+\s+[a-z]+/i.test(text) ? { kind: 'url_title', text: text.slice(0, 500) } : { kind: 'unavailable' };
}
