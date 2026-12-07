import assert from 'node:assert/strict';
import { test } from 'node:test';
import { postTopics, contentDrafts } from '../src/take-link.mjs';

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
