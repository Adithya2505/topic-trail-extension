import test from 'node:test';
import assert from 'node:assert/strict';
import { searchVideoBatch } from '../lib/youtube.js';
import { recommend } from '../lib/recommend.js';
const response = body => new Response(JSON.stringify(body));
const p = { topic: 'Neural networks', sort: 'youtube', prioritiseFavourites: false };
const channel = 'UC' + 'a'.repeat(22);
const detail = id => ({ id, snippet: { title: 'Neural networks', channelId: channel }, contentDetails: { duration: 'PT15M' } });

test('search adds level cues and retains continuation tokens with balanced ranking', async () => {
  const result = await searchVideoBatch(p, 'key', { fetcher: async input => {
    const url = new URL(input);
    if (url.pathname.endsWith('/search')) {
      assert.equal(url.searchParams.get('q'), `${p.topic} explained for beginners`);
      assert.equal(url.searchParams.get('order'), 'relevance');
      return response({ items: ['aircAruvnKk', 'IHZwWFHWa-w'].map(id => ({ id: { videoId: id } })), nextPageToken: 'page-two' });
    }
    return response({ items: [detail('IHZwWFHWa-w'), detail('aircAruvnKk')] });
  } });
  assert.deepEqual(result.videos.map(v => v.id), ['aircAruvnKk', 'IHZwWFHWa-w']);
  assert.equal(result.cursor.global, 'page-two');
  assert.equal(result.exhausted, false);
});
test('continuation requests use YouTube tokens and report exhaustion', async () => {
  const result = await searchVideoBatch(p, 'key', { cursor: { global: 'page-two', channels: {} }, fetcher: async input => {
    assert.equal(new URL(input).searchParams.get('pageToken'), 'page-two');
    return response({ items: [] });
  } });
  assert.equal(result.exhausted, true);
});
test('disabling favourite priority also skips extra channel requests', async () => {
  let calls = 0;
  await searchVideoBatch(p, 'key', { favouriteChannels: [{ id: channel }], fetcher: async input => {
    calls++; assert.equal(new URL(input).searchParams.has('channelId'), false); return response({ items: [] });
  } });
  assert.equal(calls, 1);
});
test('balanced ranking is used even for a legacy YouTube-order preference', () => {
  const videos = [
    { id: 'a', title: 'Neural networks', channelId: channel, seconds: 900, relevanceIndex: 5, views: 10000000 },
    { id: 'b', title: 'Neural networks', seconds: 900, relevanceIndex: 0, views: 1 },
  ];
  assert.equal(recommend(videos, p, 5, [{ id: channel }])[0].id, 'a');
});
