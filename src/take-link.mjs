import { readPublicArticle } from './public-article.mjs';

export function postTopics(text) {
  const clean = text.replace(/https?:\/\/\S+|@[\w]+/g, ' ');
  const headline = clean.split(/\n\n/, 1)[0].split(/[.!?]\s/, 1)[0];
  const subjects = [...headline.matchAll(/\b([A-Z][a-z]+(?:\s+(?:[A-Z][a-z]+|[A-Z]{2,8})){0,3})\s+(?:(?:will|to|has|have)\s+)?(?:[Mm]ainnet|[Uu]pgrade|[Ll]aunch(?:es|ed)?|rollout|announc(?:es|ed|ement)|report(?:s|ed)?|post(?:s|ed)?|beat(?:s)?|win(?:s)?|qualif(?:y|ies|ied)|release(?:s|d)?)\b/g)]
    .map((match) => match[1]).filter((name) => !/^(The|A|An|New|Breaking)$/.test(name));
  const symbols = [...clean.matchAll(/\$([A-Z][A-Z0-9]{1,11})\b/g)].map((match) => match[1]);
  const named = [...clean.matchAll(/\b(?:nicknamed|named|called|dubbed)\s+[‘’“”'"]?([A-Z][\p{L}\p{N}-]{2,})/gu)]
    .map((match) => match[1]);
  const names = [...clean.matchAll(/\b(?:[A-Z]{3,8}(?:-\d+)?|[A-Z][a-z]+[A-Z][a-z]+|Murmur(?: Exchange)?)\b/g)]
    .map((match) => match[0]).filter((name) => !/^(BREAKING|UPDATE|URGENT|EXCLUSIVE|YES|NOT|THE|USD|USDC|UTC|NFT|CEO|API|FAQ|HTTP|HTML|URL|RFC|PDF|APP|READ|MORE|NOW|NEWS)$/.test(name));
  const aliases = { NVIDIA: 'NVIDIA', NVDA: 'NVIDIA', Sandisk: 'SanDisk', SNDK: 'SanDisk',
    Murmur: 'Murmur Exchange' };
  return [...new Set([...named, ...symbols, ...subjects, ...names].map((name) => aliases[name] ?? name))].slice(0, 4);
}

export function contentDrafts(text, topics) {
  const entity = topics[0];
  if (!entity || /^(CHIPS2|Murmur Exchange|Perijove|COVID-19)$/.test(entity)) return [];
  const context = text.slice(0, 2000);
  if (/\b(?:earnings|quarterly results|revenue|financial results)\b/i.test(context)) return [{
    entity, event: 'Reported revenue above threshold',
    question: 'Will ' + entity + ' report quarterly revenue above [amount]?',
    winningCondition: 'Reported revenue for the specified fiscal quarter exceeds [amount and currency]. Specify the quarter and reporting deadline before publishing.',
    resolutionSource: 'The company’s published earnings release or regulatory filing for the specified quarter',
  }];
  if (/\b(?:playoffs|standings|qualification|qualif(?:y|ies|ied))\b/i.test(context)) return [{
    entity, event: 'Official qualification',
    question: 'Will ' + entity + ' qualify for [competition and season]?',
    winningCondition: 'The organizer confirms qualification for the specified competition and season before the cutoff.',
    resolutionSource: 'Official competition standings or qualification announcement',
  }];
  if (/\b(?:mainnet|software|platform|product|upgrade)\b[\s\S]{0,80}\b(?:launch|release|rollout|deploy|activate)/i.test(context)
    || /\b(?:launch|release|rollout|deploy|activat)\w*\b[\s\S]{0,80}\b(?:mainnet|software|platform|product|upgrade)\b/i.test(context)) return [{
    entity, event: 'Public availability milestone',
    question: 'Will ' + entity + ' reach [public rollout milestone] by [date]?',
    winningCondition: 'The named rollout milestone is publicly available by the cutoff. Specify what qualifies, including whether a test or invite-only release counts.',
    resolutionSource: 'Official release notes or rollout announcement for the named milestone',
  }];
  return [];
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
