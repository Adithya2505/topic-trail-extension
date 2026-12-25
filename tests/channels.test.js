import test from 'node:test';
import assert from 'node:assert/strict';
import { parseChannelInput } from '../lib/channels.js';
import { resolveChannel, searchVideos } from '../lib/youtube.js';
import { recommend, videoFromApi } from '../lib/recommend.js';

const favourite = 'UC' + 'a'.repeat(22);
const another = 'UC' + 'b'.repeat(22);
const p = { topic: 'Neural networks', level: 'beginner', duration: 'any', sort: 'balanced' };
const response = (body, status = 200) => new Response(JSON.stringify(body), { status });
const video = (id, extra = {}) => ({ id, title: 'Neural networks explained', channelId: another, seconds: 900, captions: true, relevanceIndex: 0, views: 1000, likes: 100, ...extra });
const detail = (id, channelId = favourite) => ({ id, snippet: { title: 'Neural networks explained', channelId }, contentDetails: { duration: 'PT15M', caption: 'true' } });

test('channel parser accepts handles, canonical URLs, IDs and legacy usernames', () => {
  assert.deepEqual(parseChannelInput('@3blue1brown'), { forHandle: '@3blue1brown' });
  assert.deepEqual(parseChannelInput('youtube.com/@3blue1brown/videos'), { forHandle: '@3blue1brown' });
  assert.deepEqual(parseChannelInput(`https://www.youtube.com/channel/${favourite}`), { id: favourite });
  assert.deepEqual(parseChannelInput(favourite), { id: favourite });
  assert.deepEqual(parseChannelInput('https://youtube.com/user/example'), { forUsername: 'example' });
  for (const input of ['', 'channel name', 'https://evil.example/@test', 'https://youtube.com.evil.example/@test', 'https://youtube.com/watch?v=aircAruvnKk']) assert.throws(() => parseChannelInput(input));
});
test('channel lookup uses the handle filter and stores the user label, not API metadata', async () => {
  const channel = await resolveChannel('@teacher', 'key', { fetcher: async input => {
    const url = new URL(input);
    assert.equal(url.searchParams.get('forHandle'), '@teacher');
    return response({ items: [{ id: favourite, snippet: { title: 'Remote channel title' } }] });
  } });
  assert.deepEqual(channel, { id: favourite, label: '@teacher' });
  await assert.rejects(resolveChannel('@missing', 'key', { fetcher: async () => response({ items: [] }) }), { code: 'channel' });
});
test('topic-relevant favourites take priority over a more popular general result', () => {
  const picks = recommend([video('popular', { views: 10000000, likes: 500000 }), video('favourite', { channelId: favourite, views: 100, likes: 5, relevanceIndex: 20 })], p, 5, [{ id: favourite }]);
  assert.equal(picks[0].id, 'favourite');
  assert.match(picks[0].reasons.join(' '), /favourite channel/);
});
test('an unrelated favourite cannot jump the queue or bypass duration and captions filters', () => {
  const picks = recommend([video('match', { seconds: 500 }), video('unrelated', { title: 'Channel update', channelId: favourite, views: 9999999, seconds: 500 }), video('too-long', { channelId: favourite, seconds: 2000 }), video('no-captions', { channelId: favourite, seconds: 500, captions: false })], { ...p, duration: 'quick', captions: true }, 5, [{ id: favourite }]);
  assert.equal(picks[0].id, 'match');
  assert.equal(picks.length, 2);
  assert.equal(picks.some(v => v.favourite), false);
  assert.equal(picks.some(v => ['too-long', 'no-captions'].includes(v.id)), false);
});
test('views and likes improve ordering for otherwise equally relevant videos', () => {
  const picks = recommend([video('small', { views: 100, likes: 1 }), video('large', { views: 1000000, likes: 50000 })], p);
  assert.equal(picks[0].id, 'large');
  const likePicks = recommend([video('few-likes', { views: 100000, likes: 10 }), video('many-likes', { views: 100000, likes: 10000 })], p);
  assert.equal(likePicks[0].id, 'many-likes');
});
test('missing likes remain unknown, and old saved records can still be ranked', () => {
  const v = videoFromApi(detail('aircAruvnKk'), 0);
  assert.equal(v.likes, null);
  assert.equal(v.channelId, favourite);
  assert.equal(recommend([v, video('old', { likes: undefined, channelId: undefined })], p).length, 2);
});
test('searches favourite channels beyond global results and prioritises their matching videos', async () => {
  const channelCalls = [];
  const picks = await searchVideos(p, 'key', { favouriteChannels: [{ id: favourite }], fetcher: async input => {
    const url = new URL(input);
    if (url.pathname.endsWith('/search')) {
      const channelId = url.searchParams.get('channelId');
      if (channelId) { channelCalls.push(channelId); assert.equal(url.searchParams.get('q'), p.topic); }
      return response({ items: [{ id: { videoId: channelId ? 'IHZwWFHWa-w' : 'aircAruvnKk' } }] });
    }
    return response({ items: [detail('aircAruvnKk', another), detail('IHZwWFHWa-w')] });
  } });
  assert.deepEqual(channelCalls, [favourite]);
  assert.equal(picks[0].id, 'IHZwWFHWa-w');
});
test('failed favourite searches preserve global results and report a warning', async () => {
  let warning = '';
  const picks = await searchVideos(p, 'key', { favouriteChannels: [{ id: favourite }], onWarning: message => { warning = message; }, fetcher: async input => {
    const url = new URL(input);
    if (url.searchParams.has('channelId')) return response({ error: {} }, 500);
    return response({ items: url.pathname.endsWith('/search') ? [{ id: { videoId: 'aircAruvnKk' } }] : [detail('aircAruvnKk', another)] });
  } });
  assert.equal(picks.length, 1);
  assert.match(warning, /1 favourite channel/);
});
test('video detail requests are split into batches of 50', async () => {
  const ids = Array.from({ length: 60 }, (_, i) => String(i).padStart(11, '0'));
  const batches = [];
  await searchVideos(p, 'key', { favouriteChannels: [{ id: favourite }], fetcher: async input => {
    const url = new URL(input);
    if (url.pathname.endsWith('/search')) return response({ items: (url.searchParams.has('channelId') ? ids.slice(30) : ids.slice(0, 30)).map(id => ({ id: { videoId: id } })) });
    const batch = url.searchParams.get('id').split(','); batches.push(batch.length);
    return response({ items: batch.map(id => detail(id)) });
  } });
  assert.deepEqual(batches, [50, 10]);
});
