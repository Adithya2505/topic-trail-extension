import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

test('interface: Enter-only search, simple language filtering, pagination and local playlists', async t => {
  const html = await readFile(new URL('../sidepanel.html', import.meta.url), 'utf8');
  const dom = new JSDOM(html, { url: 'http://127.0.0.1:8765/sidepanel.html' });
  const { window } = dom;
  globalThis.document = window.document;
  globalThis.matchMedia = () => ({ matches: true });
  globalThis.requestAnimationFrame = callback => callback();
  let scrolls = 0;
  window.HTMLElement.prototype.scrollIntoView = () => { scrolls++; };
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  globalThis.confirm = () => true;
  globalThis.prompt = () => 'Renamed playlist';
  const original = { id: 'aircAruvnKk', title: 'Previously queued video', channel: 'Teacher', seconds: 900, reasons: [], savedAt: Date.now() };
  let persisted = { apiKey: 'test-key', savedVideos: [original] };
  globalThis.chrome = { storage: { local: {
    get: async () => structuredClone(persisted),
    set: async value => { Object.assign(persisted, structuredClone(value)); },
    remove: async keys => { for (const key of Array.isArray(keys) ? keys : [keys]) delete persisted[key]; },
  } } };
  const ids = Array.from({ length: 14 }, (_, i) => String(i).padStart(11, '0'));
  let searchRequests = 0;
  const response = body => new Response(JSON.stringify(body));
  globalThis.fetch = async input => {
    const url = new URL(input);
    if (url.pathname.endsWith('/search')) {
      searchRequests++;
      const next = url.searchParams.get('pageToken') === 'next';
      return response({ items: (next ? ids.slice(12) : ids.slice(0, 12)).map(id => ({ id: { videoId: id } })), ...(next ? {} : { nextPageToken: 'next' }) });
    }
    if (url.pathname.endsWith('/videos')) return response({ items: url.searchParams.get('id').split(',').map(id => ({ id, snippet: { title: `English title ${id}`, channelTitle: 'Teacher', defaultAudioLanguage: id === ids[0] ? 'hi' : 'en' }, contentDetails: { duration: 'PT15M', caption: 'true' } })) });
    assert.fail(`Unexpected fetch: ${url}`);
  };
  const $ = id => document.getElementById(id);
  const wait = async predicate => {
    // Yield a browser-like task boundary before checking async event handlers.
    await new Promise(resolve => setTimeout(resolve, 0));
    for (let i = 0; i < 100; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
    assert.fail('Interface did not reach expected state');
  };
  await import('../sidepanel.js');
  await wait(() => !$('topic').disabled);

  await t.test('old queue is migrated into a named local playlist', () => {
    assert.equal(persisted.playlists[0].name, 'Saved videos');
    assert.equal(persisted.playlists[0].videos[0].id, original.id);
    assert.equal('savedVideos' in persisted, false);
  });
  await t.test('typing, filters and IME Enter do not search', () => {
    $('topic').value = 'Neural networks'; $('topic').dispatchEvent(new window.Event('input', { bubbles: true }));
    $('language').dispatchEvent(new window.Event('change', { bubbles: true }));
    $('topic').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    assert.equal(searchRequests, 0);
  });
  await t.test('Enter uses declared language, fetches results without helper calls, and scrolls', async () => {
    $('prioritise-favourites').checked = false;
    $('topic').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await wait(() => $('discover-panel').getAttribute('aria-busy') === 'false' && $('results').querySelectorAll('.video-card').length === 5);
    assert.equal(searchRequests, 1);
    assert.ok(scrolls >= 2);
    assert.equal($('results').textContent.includes(ids[0]), false);
    assert.equal($('page-number').textContent, 'Page 1');
  });
  await t.test('Next 5 uses buffered results, later fetches continuation, and Previous is cached', async () => {
    $('next-page').click();
    await wait(() => $('page-number').textContent === 'Page 2');
    assert.equal(searchRequests, 1);
    const secondPage = [...$('results').querySelectorAll('h3')].map(node => node.textContent);
    assert.equal(secondPage.length, 5);
    $('next-page').click();
    await wait(() => $('page-number').textContent === 'Page 3' && $('discover-panel').getAttribute('aria-busy') === 'false');
    assert.equal(searchRequests, 2);
    assert.equal($('results').querySelectorAll('.video-card').length, 3);
    assert.equal($('next-page').disabled, true);
    $('previous-page').click();
    assert.deepEqual([...$('results').querySelectorAll('h3')].map(node => node.textContent), secondPage);
    assert.equal(searchRequests, 2);
  });
  await t.test('create playlist, save via card picker, and prevent duplicate video entries', async () => {
    $('saved-tab').click(); $('playlist-name').value = 'Machine learning';
    $('playlist-create-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
    await wait(() => $('playlist-status').textContent === 'Playlist created.');
    $('discover-tab').click(); $('results').querySelector('.save-button').click();
    assert.equal($('playlist-dialog').open, true);
    $('playlist-destination').value = persisted.playlists[1].id;
    $('playlist-add-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
    await wait(() => !$('playlist-dialog').open);
    assert.equal(persisted.playlists[1].videos.length, 1);
    $('results').querySelector('.save-button').click();
    $('playlist-add-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
    await wait(() => !$('playlist-dialog').open);
    assert.equal(persisted.playlists[1].videos.length, 1);
    $('saved-tab').click();
    assert.equal($('saved-results').querySelectorAll('.video-card').length, 1);
    $('playlist-rename').click(); await wait(() => persisted.playlists[1].name === 'Renamed playlist');
    $('playlist-delete').click(); await wait(() => persisted.playlists.length === 1);
    assert.equal(persisted.playlists[0].videos[0].id, original.id);
  });
  dom.window.close();
});
