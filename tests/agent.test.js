import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { createTools } from '../lib/tools.js';
import { runAgent, safeLog } from '../lib/agent.js';
import { SAMPLE_VIDEOS } from '../lib/sample.js';

const ids = SAMPLE_VIDEOS.map(v => v.id);
test('only one checked, in-budget, known sequence can be saved', async () => {
  let saves = 0;
  const tools = createTools({ minutes: 45, sample: true, save: () => saves++ });
  const call = (name, args) => tools.call({ name, args });
  await call('search_youtube', { query: 'test' });
  assert.equal((await call('rank_videos', { limit: 2 })).videos.length, 2);
  for (const list of [[], ['unknown'], [ids[0], ids[0]]])
    assert.ok((await call('calculate_watch_time', { ids: list })).error);
  assert.equal((await call('calculate_watch_time', { ids })).remainingSeconds, -548);
  const save = list => call('create_playlist', { ids: list, name: 'Test' });
  assert.ok((await save(ids)).error);
  const pair = ids.slice(0, 2);
  assert.equal((await call('calculate_watch_time', { ids: pair })).duration, '40:14');
  assert.ok((await save([...pair].reverse())).error);
  await save(pair);
  await save(pair);
  assert.equal(saves, 1);
});

test('redaction handles punctuation and omits opaque signatures', () => {
  const json = safeLog({ text: 'private"key', thoughtSignature: 'opaque' }, 'private"key');
  assert.deepEqual(JSON.parse(json), { text: '[redacted]' });
});

test('a looping model stops after twelve turns', async () => {
  let turns = 0;
  await assert.rejects(runAgent({ key: 'fake', minutes: 20, sample: true, fetcher: async () => {
    turns++;
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'unknown' } }] } }] });
  } }), /12 turns/);
  assert.equal(turns, 12);
});

test('side panel replays a live transcript with cumulative history and saves to Chrome storage', async () => {
  const dom = new JSDOM(await readFile('sidepanel.html', 'utf8'));
  globalThis.document = dom.window.document;
  globalThis.matchMedia = () => ({ matches: true });
  const data = {};
  globalThis.chrome = { storage: { local: { get: async () => data, set: async v => Object.assign(data,v) } } };
  const log = JSON.parse(await readFile('logs/sample-45.json', 'utf8'));
  const replies = log.filter(e => e.call || e.text);
  let previous = [];
  globalThis.fetch = async (url, req) => {
    const { contents } = JSON.parse(req.body);
    assert.equal(contents.length, previous.length + 1);
    assert.deepEqual(contents.slice(0, previous.length), previous);
    assert.equal(req.headers['x-goog-api-key'], 'private-test-key');
    assert.ok(!req.body.includes('private-test-key'));
    const e = replies.shift();
    const content = { role: 'model', parts: [e.call ? { functionCall: e.call, thoughtSignature: 'test' } : { text: e.text }] };
    previous = [...contents, content];
    return Response.json({ candidates: [{ content }] });
  };
  await import('../sidepanel.js');
  await new Promise(resolve => setTimeout(resolve, 10));
  const get = id => document.getElementById(id);
  get('agent-demo').click();
  get('agent-key').value = 'private-test-key';
  await get('agent').onsubmit({ preventDefault() {} });
  assert.match(get('agent-status').textContent, /Saved locally/);
  assert.equal(data.playlists[0].videos.length, 2);
  assert.equal(get('agent-output').querySelectorAll('a').length, 2);
  assert.ok(get('trace').textContent.includes('Over budget'));
  assert.ok(!JSON.stringify(data).includes('private-test-key'));
  assert.equal(replies.length, 0);
  dom.window.close();
});
