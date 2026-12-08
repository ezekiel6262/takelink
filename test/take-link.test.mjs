import assert from 'node:assert/strict';
import { test } from 'node:test';
import { postTopics, contentDrafts } from '../src/take-link.mjs';
import { interpretPublicContent, searchWorld } from '../src/discovery-integrations.mjs';

test('adapters limit AI topics to evidence and label World catalog failures', async (t) => {
  const config = { TAKELINK_AI_MODEL: 'test/model', AI_GATEWAY_API_KEY: 'fixture', WORLD_API_KEY: 'fixture' };
  const previous = Object.fromEntries(Object.keys(config).map((name) => [name, process.env[name]]));
  Object.assign(process.env, config);
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const topics = await interpretPublicContent('Nimbus launches in March.', async () =>
    Response.json({ choices: [{ message: { content: '{"topics":["Nimbus","Invented topic"]}' } }] }));
  assert.deepEqual(topics, ['Nimbus']);
  const result = await searchWorld('Nimbus', async (url, options) => {
    assert.equal(new URL(url).origin, 'https://api.world.xyz');
    assert.equal(options.headers['x-api-key'], 'fixture');
    return Response.json({ events: [{ title: 'Nimbus launch', markets: [
      { ticker: 'NIMBUS', title: 'Launch by March', status: 'active' },
      { ticker: 'OLD', title: 'Last year', status: 'finalized' },
    ] }] });
  });
  assert.deepEqual(result.markets.map(({ ticker }) => ticker), ['NIMBUS']);
  assert.deepEqual(await searchWorld('Nimbus', async () => new Response(null, { status: 403 })), { unavailable: true, markets: [] });
});

test('finds subjects and relevant draft types across unfamiliar content', () => {
  for (const [text, subject, event] of [
    ['Nimbus launches a new software platform.', 'Nimbus', 'Public availability milestone'],
    ['Acme reports quarterly earnings and revenue.', 'Acme', 'Reported revenue above threshold'],
    ['Boston Celtics will qualify for the playoffs.', 'Boston Celtics', 'Official qualification'],
    ['Will the community ever fix this? Reddit discussion.', null, null],
    ['Dencun Mainnet Announcement\n\nThe upgrade will deploy on mainnet and update the API.', 'Dencun', 'Public availability milestone'],
  ]) {
    const topics = postTopics(text);
    assert.equal(topics[0] ?? null, subject);
    assert.equal(topics.includes('API'), false);
    assert.equal(contentDrafts(text, topics)[0]?.event ?? null, event);
  }
});
