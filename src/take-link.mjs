export async function readTakeLink(input, fetcher = fetch) {
  if (!/^https:\/\/\S+$/i.test(input)) return null;
  let url;
  try { url = new URL(input); } catch { return null; }
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/^www\./, '');
  const post = /^\/(?:[\w]+\/status|i\/web\/status)\/(\d+)\/?$/.exec(url.pathname);
  if (post && ['x.com', 'twitter.com'].includes(host)) {
    const query = new URLSearchParams({ url: 'https://twitter.com' + url.pathname, omit_script: 'true' });
    try {
      const response = await fetcher('https://publish.twitter.com/oembed?' + query,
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
  const segments = url.pathname.split('/').filter(Boolean);
  const comments = segments.indexOf('comments');
  const slug = host === 'reddit.com' && comments >= 0 ? segments[comments + 2] : segments.at(-1);
  const text = slug?.replace(/\.(?:html?|aspx|php)$/i, '').replace(/[-_]+/g, ' ');
  return text && /[a-z]+\s+[a-z]+/i.test(text) ? { kind: 'url_title', text: text.slice(0, 500) } : { kind: 'unavailable' };
}
