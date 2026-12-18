import test from 'node:test';
import assert from 'node:assert/strict';
import { searchVideos } from '../lib/youtube.js';

const p = { topic: 'Neural networks', level: 'beginner', duration: 'any' };
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const detail = id => ({ id, snippet: { title: 'Neural networks explained', channelTitle: 'Teacher', liveBroadcastContent: 'none' }, contentDetails: { duration: 'PT15M', caption: 'true' }, statistics: { viewCount: '1000' }, status: { privacyStatus: 'public' } });

test('fetches details in a batch and preserves search relevance despite reordered API details', async () => {
  const calls = [];
  const videos = await searchVideos(p, 'test-key', { fetcher: async (input, options) => {
    const url = new URL(input); calls.push(url);
    assert.equal(options.credentials, 'omit');
    return url.pathname.endsWith('/search')
      ? response({ items: [{ id: { videoId: 'aircAruvnKk' } }, { id: { videoId: 'IHZwWFHWa-w' } }, { id: { videoId: 'aircAruvnKk' } }] })
      : response({ items: [detail('IHZwWFHWa-w'), detail('aircAruvnKk')] });
  } });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].searchParams.get('type'), 'video');
  assert.equal(calls[0].searchParams.get('key'), 'test-key');
  assert.equal(calls[1].searchParams.get('id'), 'aircAruvnKk,IHZwWFHWa-w');
  assert.equal(videos[0].id, 'aircAruvnKk');
});
test('an empty search skips the details request', async () => {
  let calls = 0;
  assert.deepEqual(await searchVideos(p, 'key', { fetcher: async () => { calls++; return response({ items: [] }); } }), []);
  assert.equal(calls, 1);
});
test('missing key fails without making requests', async () => {
  await assert.rejects(searchVideos(p, '', { fetcher: () => assert.fail('must not fetch') }), { code: 'credentials' });
});
test('quota error is actionable and does not expose the key or raw response', async () => {
  await assert.rejects(searchVideos(p, 'secret', { fetcher: async () => response({ error: { errors: [{ reason: 'quotaExceeded' }], message: 'secret' } }, 403) }), error => error.code === 'quota' && !error.message.includes('secret'));
});
test('API key, network, server, and malformed response failures are handled', async () => {
  for (const [fetcher, code] of [
    [async () => response({ error: {} }, 403), 'credentials'],
    [async () => { throw new TypeError('fetch failed'); }, 'network'],
    [async () => response({}, 503), 'server'],
    [async () => response({}), 'response'],
    [async () => new Response('not json'), 'response'],
  ]) await assert.rejects(searchVideos(p, 'key', { fetcher }), { code });
});
test('aborts propagate without being mislabeled as network failures', async () => {
  await assert.rejects(searchVideos(p, 'key', { fetcher: async () => { throw new DOMException('Aborted', 'AbortError'); } }), { name: 'AbortError' });
});
test('captions preference is sent to YouTube and enforced on metadata', async () => {
  const result = await searchVideos({ ...p, captions: true }, 'key', { fetcher: async input => {
    const url = new URL(input);
    if (url.pathname.endsWith('/search')) {
      assert.equal(url.searchParams.get('videoCaption'), 'closedCaption');
      return response({ items: [{ id: { videoId: 'aircAruvnKk' } }] });
    }
    const v = detail('aircAruvnKk'); v.contentDetails.caption = 'false';
    return response({ items: [v] });
  } });
  assert.deepEqual(result, []);
});
