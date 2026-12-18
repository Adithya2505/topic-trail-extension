import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaylist, renamePlaylist, addToPlaylist, restorePlaylists } from '../lib/playlists.js';
const video = { id: 'aircAruvnKk', title: 'Neural networks', savedAt: 1000, seconds: 900, reasons: ['Test'] };

test('creates distinct named playlists and rejects blank, duplicate or overlong names', () => {
  const lists = createPlaylist([], '  Machine   learning  ', 'a');
  assert.equal(lists[0].name, 'Machine learning');
  assert.throws(() => createPlaylist(lists, 'machine learning'), /already exists/);
  assert.throws(() => createPlaylist(lists, ''), /between/);
  assert.throws(() => createPlaylist(lists, 'x'.repeat(81)), /between/);
  assert.equal(renamePlaylist(lists, 'a', 'Maths')[0].name, 'Maths');
});
test('a video can be in several playlists without duplicate entries inside one', () => {
  let lists = createPlaylist(createPlaylist([], 'First', 'a'), 'Second', 'b');
  lists = addToPlaylist(lists, 'a', video, 1000);
  lists = addToPlaylist(lists, 'a', video, 2000);
  lists = addToPlaylist(lists, 'b', video, 3000);
  assert.equal(lists[0].videos.length, 1);
  assert.equal(lists[1].videos.length, 1);
  assert.equal(lists[0].videos[0].savedAt, 1000);
  assert.throws(() => addToPlaylist(lists, 'missing', video), /Choose/);
});
test('migrates the old queue without discarding old video links', () => {
  const lists = restorePlaylists({ savedVideos: [video] }, 40 * 86400000);
  assert.equal(lists[0].name, 'Saved videos');
  assert.equal(lists[0].videos[0].id, video.id);
  assert.equal(lists[0].videos[0].title, 'Saved YouTube video');
  assert.deepEqual(restorePlaylists({ playlists: [], savedVideos: [video] }), []);
});
test('restoring playlists deduplicates bad state and retains fresh details', () => {
  const lists = restorePlaylists({ playlists: [{ id: 'a', name: 'Maths', videos: [video, video, { id: 'bad' }] }] }, 2000);
  assert.equal(lists[0].videos.length, 1);
  assert.equal(lists[0].videos[0].title, video.title);
});
