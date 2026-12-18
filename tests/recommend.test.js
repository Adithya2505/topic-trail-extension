import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePreferences, parseDuration, formatDuration, fitsDuration, recommend, youtubeSearchUrl, videoFromApi } from '../lib/recommend.js';

const p = { topic: 'Neural networks', level: 'beginner', duration: 'any', sort: 'balanced' };
const video = (id, title, extra = {}) => ({ id, title, channel: 'Channel', seconds: 900, captions: true, relevanceIndex: 0, ...extra });

test('normalizes preferences and rejects empty / overlong topics', () => {
  assert.equal(normalizePreferences({ topic: '  neural   networks  ' }).topic, 'neural networks');
  assert.throws(() => normalizePreferences({ topic: '   ' }), /Enter a topic/);
  assert.throws(() => normalizePreferences({ topic: 'x'.repeat(201) }), /200/);
  assert.equal(normalizePreferences({ topic: 'test', level: 'bad', duration: 'bad', language: 'bad' }).level, 'beginner');
});
test('handles ISO durations and length boundaries', () => {
  assert.equal(parseDuration('PT1H2M3S'), 3723);
  assert.equal(parseDuration('P1DT2H'), 93600);
  assert.equal(parseDuration('bad'), 0);
  assert.equal(formatDuration(3723), '1:02:03');
  assert.equal(formatDuration(59), '0:59');
  assert.equal(fitsDuration(600, 'quick'), true);
  assert.equal(fitsDuration(600, 'focused'), false);
  assert.equal(fitsDuration(1800, 'focused'), true);
  assert.equal(fitsDuration(1800, 'deep'), false);
  assert.equal(fitsDuration(1801, 'deep'), true);
  assert.equal(fitsDuration(0, 'any'), false);
});
test('title and level match outrank an unrelated popular candidate', () => {
  const result = recommend([
    video('a', 'Popular channel update', { views: 999999999 }),
    video('b', 'Neural networks explained for beginners', { views: 10, relevanceIndex: 1 }),
    video('c', 'Neural networks advanced internals', { relevanceIndex: 2 }),
  ], p);
  assert.equal(result[0].id, 'b');
  assert.ok(result[0].reasons.includes('Introductory wording in the title'));
  assert.equal('fit' in result[0], false);
});
test('deduplicates, excludes unavailable and live videos, applies captions and strict duration', () => {
  const result = recommend([
    video('a', 'Neural networks basics', { seconds: 500 }),
    video('a', 'Neural networks basics', { seconds: 500 }),
    video('b', 'Neural networks basics', { seconds: 500, captions: false }),
    video('c', 'Neural networks basics', { seconds: 500, live: true }),
    video('d', 'Neural networks basics', { seconds: 500, unavailable: true }),
    video('e', 'Neural networks basics', { seconds: 601 }),
    null,
  ], { ...p, duration: 'quick', captions: true });
  assert.deepEqual(result.map(v => v.id), ['a']);
});
test('returns at most five results and supports multilingual topics', () => {
  assert.equal(recommend(Array.from({ length: 10 }, (_, i) => video(String(i), 'Neural networks')), p).length, 5);
  assert.equal(recommend([video('a', 'न्यूरल नेटवर्क परिचय')], { topic: 'न्यूरल नेटवर्क', language: 'hi' }).length, 1);
});
test('encodes search queries rather than interpreting URL characters', () => {
  const url = new URL(youtubeSearchUrl({ topic: 'C++ & C#', level: 'advanced', sort: 'balanced' }));
  assert.equal(url.hostname, 'www.youtube.com');
  assert.equal(url.searchParams.get('search_query'), 'C++ & C# advanced in depth');
  assert.equal([...url.searchParams].length, 1);
});
test('normalizes API data and rejects invalid IDs and untrusted thumbnail hosts', () => {
  assert.equal(videoFromApi({ id: 'bad' }, 0), null);
  const v = videoFromApi({ id: 'aircAruvnKk', snippet: { title: '<script>alert(1)</script>', thumbnails: { medium: { url: 'https://evil.example/x' } } }, contentDetails: { duration: 'PT10M', caption: 'true' } }, 2);
  assert.equal(v.thumbnail, '');
  assert.equal(v.seconds, 600);
  assert.equal(v.captions, true);
  assert.equal(v.title, '<script>alert(1)</script>'); // UI must use textContent.
});
