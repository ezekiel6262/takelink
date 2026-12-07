import { resolve4 } from 'node:dns/promises';
import { get } from 'node:https';
import { BlockList, isIP } from 'node:net';

const restricted = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
]) restricted.addSubnet(network, bits);

function plain(html) {
  const entities = { amp: '&', quot: '"', apos: "'", '#39': "'", nbsp: ' ', lt: '<', gt: '>' };
  return html.replace(/<[^>]*>/g, ' ').replace(/&([\w#]+);/g, (entity, name) => Object.hasOwn(entities, name) ? entities[name] : entity)
    .replace(/\s+/g, ' ').trim();
}

function extract(html) {
  const content = html.replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const title = plain(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(content)?.[1] ?? '');
  const body = /<(article|main)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(content)?.[2];
  if (!body) return null;
  const paragraphs = [...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((match) => plain(match[1]))
    .filter((paragraph) => paragraph.length >= 50).slice(0, 15);
  if (!paragraphs.length) return null;
  return [title, ...paragraphs].filter(Boolean).join('\n\n').slice(0, 8000);
}

export async function readPublicArticle(url) {
  const host = url.hostname;
  if (url.protocol !== 'https:' || url.username || url.password || url.port
      || !host.includes('.') || isIP(host) || url.pathname === '/') return null;
  const signal = AbortSignal.timeout(4500);
  try {
    const addresses = await Promise.race([resolve4(host), new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    })]);
    if (!addresses.length || addresses.some((address) => restricted.check(address))) return null;
    const target = new URL(url.href);
    target.search = '';
    target.hash = '';
    return await new Promise((resolve) => {
      const request = get(target, {
        signal, family: 4, agent: false,
        headers: { Accept: 'text/html', 'Accept-Encoding': 'identity', 'User-Agent': 'TakeLink/1.0' },
        lookup: (_host, options, done) => options.all
          ? done(null, [{ address: addresses[0], family: 4 }]) : done(null, addresses[0], 4),
      }, (response) => {
        if (response.statusCode !== 200 || !/^text\/html\b/i.test(response.headers['content-type'] ?? '')) {
          response.destroy();
          resolve(null);
          return;
        }
        const chunks = [];
        let bytes = 0;
        response.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes > 512000) { response.destroy(); resolve(null); }
          else chunks.push(chunk);
        });
        response.on('error', () => resolve(null));
        response.on('end', () => resolve(extract(Buffer.concat(chunks).toString('utf8'))));
      });
      request.on('error', () => resolve(null));
    });
  } catch { return null; }
}
