import { normalizePreferences, youtubeSearchUrl, formatDuration } from './lib/recommend.js';
import { searchVideoBatch, resolveChannel } from './lib/youtube.js';
import { CHANNEL_ID, MAX_FAVOURITES } from './lib/channels.js';
import { SAMPLE_VIDEOS } from './lib/sample.js';
import { createPlaylist, renamePlaylist, addToPlaylist, restorePlaylists } from './lib/playlists.js';

const $ = id => document.getElementById(id);
const storage = {
  async get() {
    if (globalThis.chrome?.storage?.local) return chrome.storage.local.get(['apiKey', 'preferences', 'savedVideos', 'playlists', 'favouriteChannels']);
    return JSON.parse(localStorage.getItem('topictrail-preview') || '{}');
  },
  async set(values) {
    if (globalThis.chrome?.storage?.local) return chrome.storage.local.set(values);
    localStorage.setItem('topictrail-preview', JSON.stringify({ ...await this.get(), ...values }));
  },
  async clear() {
    if (globalThis.chrome?.storage?.local) return chrome.storage.local.remove(['apiKey', 'preferences', 'savedVideos', 'playlists', 'favouriteChannels']);
    localStorage.removeItem('topictrail-preview');
  },
};
let apiKey = '';
let playlists = [];
let activePlaylistId = '';
let pendingVideo;
let searchSession;
let favouriteChannels = [];
let channelBusy = false;
let channelController;
let lastResults = [];
let lastTopic = '';
let sampleMode = false;
let activeController;
let searchId = 0;
let saving = false;
let toastTimer;

function toast(message) {
  let node = document.querySelector('.toast');
  if (!node) { node = document.createElement('div'); node.className = 'toast'; node.setAttribute('role', 'status'); document.body.append(node); }
  node.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.remove(), 3500);
}

function preferences() {
  return normalizePreferences({ topic: $('topic').value, level: document.querySelector('input[name="level"]:checked').value, duration: $('duration').value, language: $('language').value, captions: $('captions').checked, prioritiseFavourites: $('prioritise-favourites').checked });
}

function updateFallback() {
  $('topic-clear').hidden = !$('topic').value;
  const topic = $('topic').value.trim();
  $('youtube-fallback').href = topic ? youtubeSearchUrl({ topic, level: document.querySelector('input[name="level"]:checked').value }) : 'https://www.youtube.com/';
}

function setSettings(open) {
  $('settings').hidden = !open;
  $('settings-toggle').setAttribute('aria-expanded', String(open));
  if (open) $('api-key').focus();
  else $('settings-toggle').focus();
}

function updateConnection() {
  $('connection-notice').hidden = Boolean(apiKey);
  $('key-status').textContent = apiKey ? 'Key saved on this device. Run a search to check the connection.' : 'No key connected. Direct YouTube search is always available.';
  $('remove-key').disabled = !apiKey;
}

function selectTab(name, focus = false) {
  for (const tab of ['discover', 'saved', 'channels']) {
    const active = tab === name;
    $(`${tab}-tab`).setAttribute('aria-selected', String(active));
    $(`${tab}-tab`).tabIndex = active ? 0 : -1;
    $(`${tab}-panel`).hidden = !active;
  }
  if (focus) $(`${name}-tab`).focus();
  if (name === 'saved') renderSaved();
  if (name === 'channels') renderChannels();
}

function setLoading(loading) {
  $('search-label').textContent = loading ? 'Finding your explanations…' : 'Press Enter in the topic box to find videos';
  $('loading').hidden = !loading;
  $('discover-panel').setAttribute('aria-busy', String(loading));
  renderPagination(loading);
}

function jumpToResults() {
  requestAnimationFrame(() => {
    $('discover-panel').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
  });
}

function cancelSearch() {
  searchId += 1;
  activeController?.abort();
  activeController = undefined;
  setLoading(false);
}

function status(message, error = false) {
  $('search-status').textContent = message;
  $('search-status').classList.toggle('error', error);
}

function createVideoCard(video, index, start = false) {
  const card = $('video-template').content.firstElementChild.cloneNode(true);
  const url = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
  for (const link of card.querySelectorAll('a')) link.href = url;
  card.querySelector('h3 a').textContent = video.title;
  card.querySelector('.video-rank').textContent = String(index + 1).padStart(2, '0');
  card.querySelector('.duration-badge').textContent = formatDuration(video.seconds);
  card.querySelector('.duration-badge').hidden = !video.seconds;
  card.querySelector('.start-badge').hidden = !start;
  const thumbnail = card.querySelector('img');
  if (video.thumbnail && /^https:\/\/i\.ytimg\.com\//.test(video.thumbnail)) {
    thumbnail.src = video.thumbnail;
    thumbnail.addEventListener('error', () => { thumbnail.hidden = true; }, { once: true });
  } else thumbnail.hidden = true;
  const meta = [video.channel];
  if (Number.isFinite(video.views)) meta.push(`${new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(video.views)} views`);
  if (Number.isFinite(video.likes)) meta.push(`${new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(video.likes)} likes`);
  if (video.publishedAt && Number.isFinite(Date.parse(video.publishedAt))) meta.push(new Date(video.publishedAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }));
  card.querySelector('.video-meta').textContent = meta.join(' · ');
  card.querySelector('.video-reason').textContent = video.reasons.join(' · ');
  const button = card.querySelector('.save-button');
  const isSaved = playlists.some(p => p.videos.some(v => v.id === video.id));
  button.textContent = isSaved ? '✓' : '+';
  button.setAttribute('aria-pressed', String(isSaved));
  button.setAttribute('aria-label', `Save ${video.title} to a playlist`);
  button.title = 'Save to playlist';
  button.addEventListener('click', () => openPlaylistPicker(video));
  if (CHANNEL_ID.test(video.channelId || '')) {
    const favourite = document.createElement('button'); favourite.className = 'text-button channel-favourite'; favourite.type = 'button';
    const exists = favouriteChannels.some(c => c.id === video.channelId);
    favourite.textContent = exists ? '★ Favourite channel' : '☆ Favourite this channel';
    favourite.setAttribute('aria-pressed', String(exists));
    favourite.setAttribute('aria-label', `${exists ? 'Remove' : 'Add'} ${video.channel} ${exists ? 'from' : 'to'} favourite channels`);
    favourite.addEventListener('click', () => toggleChannel({ id: video.channelId, label: video.channel }));
    card.querySelector('.video-body').append(favourite);
  }
  return card;
}

function renderResults() {
  $('results').replaceChildren();
  if (!lastResults.length) return;
  if (sampleMode) {
    const banner = document.createElement('p'); banner.className = 'sample-banner';
    banner.textContent = 'SAMPLE PREVIEW · These are fixed examples, not live search results. Durations are illustrative.';
    $('results').append(banner);
  }
  const heading = document.createElement('div'); heading.className = 'result-intro';
  const title = document.createElement('h2'); title.textContent = lastTopic;
  const count = document.createElement('span'); count.textContent = `${lastResults.length} ${lastResults.length === 1 ? 'pick' : 'picks'} for you`;
  heading.append(title, count);
  const note = document.createElement('p'); note.className = 'ranking-note';
  const p = searchSession?.preferences;
  note.textContent = sampleMode ? 'Fixed preview examples, not live search results.' : `${p?.prioritiseFavourites ? 'Relevant favourites first. ' : ''}Ranked by topic fit, level, views and likes. Language uses YouTube preferences and available title/audio clues.`;
  const offset = sampleMode ? 0 : (searchSession?.pageIndex || 0) * 5;
  $('results').append(heading, note, ...lastResults.map((v, i) => createVideoCard(v, offset + i, i === 0 && offset === 0)));
}

function renderSaved() {
  $('saved-count').textContent = playlists.length;
  $('saved-results').replaceChildren();
  $('playlist-controls').hidden = !playlists.length;
  const select = $('playlist-select'); select.replaceChildren();
  for (const p of playlists) { const option = document.createElement('option'); option.value = p.id; option.textContent = `${p.name} (${p.videos.length})`; select.append(option); }
  if (!playlists.some(p => p.id === activePlaylistId)) activePlaylistId = playlists[0]?.id || '';
  select.value = activePlaylistId;
  const active = playlists.find(p => p.id === activePlaylistId);
  if (!active?.videos.length) {
    const empty = document.createElement('p'); empty.className = 'saved-empty';
    empty.textContent = playlists.length ? 'This playlist is empty. Use + on a video to add it here.' : 'Create a playlist, or use + on a video to start one.';
    $('saved-results').append(empty);
  } else for (const [index, video] of active.videos.entries()) {
    const card = createVideoCard(video, index);
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'text-button danger'; remove.textContent = 'Remove from this playlist';
    remove.addEventListener('click', () => mutatePlaylists(playlists.map(p => p.id === active.id ? { ...p, videos: p.videos.filter(v => v.id !== video.id) } : p)));
    card.querySelector('.video-body').append(remove); $('saved-results').append(card);
  }
}

async function persistPlaylists(next) {
  await storage.set({ playlists: next }); playlists = next; renderSaved(); renderResults();
}
async function mutatePlaylists(next) {
  if (saving) return;
  saving = true;
  try { await persistPlaylists(next); } catch { toast('Could not update playlists. Try again.'); }
  finally { saving = false; }
}
function openPlaylistPicker(video) {
  pendingVideo = video;
  $('playlist-video-title').textContent = video.title;
  $('playlist-dialog-status').textContent = ''; $('playlist-new-name').value = '';
  const select = $('playlist-destination'); select.replaceChildren();
  const empty = document.createElement('option'); empty.value = ''; empty.textContent = 'Create a new playlist…'; select.append(empty);
  for (const p of playlists) { const option = document.createElement('option'); option.value = p.id; option.textContent = p.name; select.append(option); }
  select.value = activePlaylistId || playlists[0]?.id || '';
  $('playlist-dialog').showModal();
}
$('playlist-dialog-close').addEventListener('click', () => $('playlist-dialog').close());
$('playlist-add-form').addEventListener('submit', async e => {
  e.preventDefault(); if (saving || !pendingVideo) return; saving = true; $('playlist-save').disabled = true;
  try {
    let next = playlists; let id = $('playlist-destination').value;
    const name = $('playlist-new-name').value.trim();
    if (name || !id) { next = createPlaylist(next, name); id = next.at(-1).id; }
    next = addToPlaylist(next, id, pendingVideo);
    await persistPlaylists(next); activePlaylistId = id; renderSaved();
    $('playlist-dialog').close(); toast('Video saved to playlist');
  } catch (error) { $('playlist-dialog-status').textContent = error.message; }
  finally { saving = false; $('playlist-save').disabled = false; }
});
$('playlist-create-form').addEventListener('submit', async e => {
  e.preventDefault(); if (saving) return; saving = true;
  try { const next = createPlaylist(playlists, $('playlist-name').value); await persistPlaylists(next); activePlaylistId = next.at(-1).id; renderSaved(); $('playlist-name').value = ''; $('playlist-status').textContent = 'Playlist created.'; }
  catch (error) { $('playlist-status').textContent = error.message; } finally { saving = false; }
});
$('playlist-select').addEventListener('change', () => { activePlaylistId = $('playlist-select').value; renderSaved(); });
$('playlist-rename').addEventListener('click', async () => {
  const active = playlists.find(p => p.id === activePlaylistId); if (!active) return;
  const name = prompt('Rename playlist', active.name); if (name === null) return;
  try { await mutatePlaylists(renamePlaylist(playlists, active.id, name)); } catch (error) { $('playlist-status').textContent = error.message; }
});
$('playlist-delete').addEventListener('click', () => {
  const active = playlists.find(p => p.id === activePlaylistId);
  if (active && confirm(`Delete playlist “${active.name}”? This only removes its local list, not videos on YouTube.`)) mutatePlaylists(playlists.filter(p => p.id !== active.id));
});

function renderPagination(loading = Boolean(activeController)) {
  $('pagination').hidden = !searchSession || sampleMode;
  if (!searchSession) return;
  $('previous-page').disabled = loading || searchSession.pageIndex <= 0;
  $('next-page').disabled = loading || (searchSession.exhausted && !searchSession.pending.length && searchSession.pageIndex >= searchSession.pages.length - 1);
  $('page-number').textContent = searchSession.pages.length ? `Page ${searchSession.pageIndex + 1}` : 'No matches yet';
}
$('previous-page').addEventListener('click', () => {
  if (activeController || !searchSession || searchSession.pageIndex <= 0) return;
  searchSession.pageIndex--; lastResults = searchSession.pages[searchSession.pageIndex]; renderResults(); renderPagination(); jumpToResults();
});
$('next-page').addEventListener('click', async () => {
  if (activeController || !searchSession) return;
  if (searchSession.pageIndex < searchSession.pages.length - 1) {
    searchSession.pageIndex++; lastResults = searchSession.pages[searchSession.pageIndex]; renderResults(); renderPagination(); jumpToResults();
  } else await loadNextPage(searchSession);
});

function renderChannels() {
  $('channels-count').textContent = favouriteChannels.length;
  $('channel-list').replaceChildren();
  if (!favouriteChannels.length) {
    const empty = document.createElement('p'); empty.className = 'saved-empty';
    empty.textContent = 'Keep your trusted teachers close. Add a channel above, or favourite one from a video card.';
    $('channel-list').append(empty);
  }
  for (const channel of favouriteChannels) {
    const row = document.createElement('div'); row.className = 'channel-row';
    const link = document.createElement('a'); link.href = `https://www.youtube.com/channel/${channel.id}`; link.target = '_blank'; link.rel = 'noreferrer'; link.textContent = channel.label;
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'text-button'; remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove ${channel.label} from favourites`); remove.disabled = channelBusy;
    remove.addEventListener('click', () => toggleChannel(channel));
    row.append(link, remove); $('channel-list').append(row);
  }
}

async function persistChannels(next) {
  await storage.set({ favouriteChannels: next });
  favouriteChannels = next;
  // Rerender badges only; a changed preference takes effect on the next Enter search.
  renderChannels(); renderResults(); renderSaved();
}

async function toggleChannel(channel) {
  if (channelBusy) return;
  channelBusy = true;
  try {
    const exists = favouriteChannels.some(c => c.id === channel.id);
    if (!exists && favouriteChannels.length >= MAX_FAVOURITES) { toast('You can prioritise up to 10 channels. Remove one first.'); return; }
    await persistChannels(exists ? favouriteChannels.filter(c => c.id !== channel.id) : [...favouriteChannels, channel]);
    toast(exists ? 'Favourite removed. Applies to your next search.' : 'Channel favourited. Applies to your next search.');
  } catch { toast('Could not update favourite channels. Try again.'); }
  finally { channelBusy = false; renderChannels(); }
}

$('channel-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (channelBusy) return;
  if (!apiKey) { $('channel-status').textContent = 'Connect your YouTube API key in Settings to look up channels.'; setSettings(true); return; }
  if (favouriteChannels.length >= MAX_FAVOURITES) { $('channel-status').textContent = 'You can prioritise up to 10 channels. Remove one first.'; return; }
  channelBusy = true; $('channel-add').disabled = true; $('channel-status').textContent = 'Finding channel…';
  const controller = new AbortController(); channelController = controller;
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const channel = await resolveChannel($('channel-input').value, apiKey, { signal: controller.signal });
    if (controller.signal.aborted) return;
    if (favouriteChannels.some(c => c.id === channel.id)) { $('channel-status').textContent = 'This channel is already a favourite.'; return; }
    await persistChannels([...favouriteChannels, channel]);
    $('channel-input').value = ''; $('channel-status').textContent = 'Channel added. It will be prioritised on your next Enter search.';
  } catch (error) { $('channel-status').textContent = controller.signal.aborted ? 'Channel lookup cancelled or timed out. Try again.' : error.message; }
  finally { clearTimeout(timeout); channelBusy = false; channelController = undefined; $('channel-add').disabled = false; renderChannels(); }
});

$('settings-toggle').addEventListener('click', () => setSettings($('settings').hidden));
$('settings-close').addEventListener('click', () => setSettings(false));
$('connect-button').addEventListener('click', () => setSettings(true));
$('settings').addEventListener('keydown', e => { if (e.key === 'Escape') setSettings(false); });
$('key-form').addEventListener('submit', async e => {
  e.preventDefault();
  const next = $('api-key').value.trim();
  if (!next) { $('key-status').textContent = 'Paste an API key before saving.'; return; }
  if (/\s/.test(next)) { $('key-status').textContent = 'The API key should not contain spaces.'; return; }
  try {
    await storage.set({ apiKey: next });
    cancelSearch(); channelController?.abort(); apiKey = next; $('api-key').value = ''; updateConnection();
    toast('Key saved. You’re ready to search.'); setSettings(false);
  } catch { $('key-status').textContent = 'Could not save the key. Check your browser storage.'; }
});
$('remove-key').addEventListener('click', async () => {
  try { await storage.set({ apiKey: '' }); cancelSearch(); channelController?.abort(); apiKey = ''; $('api-key').value = ''; updateConnection(); status('API key removed. You can still search directly on YouTube.'); toast('API key removed'); }
  catch { toast('Could not remove the key. Try again.'); }
});
$('clear-data').addEventListener('click', async () => {
  if (!confirm('Clear your API key, preferences, playlists, and favourite channels from this device?')) return;
  try {
    channelController?.abort(); await storage.clear(); cancelSearch(); apiKey = ''; playlists = []; activePlaylistId = ''; searchSession = undefined; favouriteChannels = []; lastResults = []; sampleMode = false;
    $('search-form').reset(); $('channel-form').reset(); $('channel-status').textContent = ''; $('api-key').value = ''; updateFallback(); updateConnection(); renderResults(); renderSaved(); renderChannels(); renderPagination(); status('Local data cleared.'); $('empty-state').hidden = false; toast('All local data cleared');
  } catch { toast('Could not clear local data. Try again.'); }
});
$('search-form').addEventListener('input', updateFallback);
$('search-form').addEventListener('change', updateFallback);
$('topic-clear').addEventListener('click', () => { $('topic').value = ''; updateFallback(); $('topic').focus(); });
for (const button of document.querySelectorAll('[data-topic]')) button.addEventListener('click', () => { $('topic').value = button.dataset.topic; updateFallback(); $('topic').focus(); });
$('discover-tab').addEventListener('click', () => selectTab('discover'));
$('saved-tab').addEventListener('click', () => selectTab('saved'));
$('channels-tab').addEventListener('click', () => selectTab('channels'));
document.querySelector('.library-tabs').addEventListener('keydown', e => {
  if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
    e.preventDefault();
    const tabs = ['discover', 'saved', 'channels'];
    const index = tabs.findIndex(t => $(`${t}-tab`).getAttribute('aria-selected') === 'true');
    const target = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs.at(-1) : tabs[(index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    selectTab(target, true);
  }
});
$('demo-button').addEventListener('click', () => {
  cancelSearch(); searchSession = undefined; lastResults = SAMPLE_VIDEOS; lastTopic = 'Neural networks'; sampleMode = true; renderPagination();
  $('empty-state').hidden = true; status(''); renderResults(); selectTab('discover');
});
// Only an explicit Enter in the topic input initiates a video API search.
$('search-form').addEventListener('submit', e => e.preventDefault());
$('topic').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  if (!e.repeat && !activeController) runSearch();
});
async function runSearch() {
  let p;
  try { p = preferences(); } catch (error) { status(error.message, true); return; }
  selectTab('discover'); updateFallback();
  if (!apiKey) { status('Connect a YouTube API key for recommendations, or use the direct YouTube search link above.'); setSettings(true); return; }
  cancelSearch();
  searchSession = { preferences: p, favourites: [...favouriteChannels], cursor: null, exhausted: false, pending: [], pages: [], pageIndex: 0, seen: new Set() };
  lastTopic = p.topic; lastResults = []; sampleMode = false; renderResults();
  $('empty-state').hidden = true;
  storage.set({ preferences: p }).catch(() => toast('Could not remember your preferences.'));
  await loadNextPage(searchSession);
}

async function loadNextPage(session) {
  const id = searchId;
  const controller = new AbortController(); activeController = controller;
  const timeout = setTimeout(() => controller.abort('timeout'), 45000);
  setLoading(true); jumpToResults();
  try {
    let warning = '';
    // Bound each click to two API pages to limit quota use.
    for (let batch = 0; batch < 2 && session.pending.length < 5 && !session.exhausted; batch++) {
      status('Fetching the next YouTube results…');
      const result = await searchVideoBatch(session.preferences, apiKey, { signal: controller.signal, favouriteChannels: session.favourites, cursor: session.cursor, onWarning: message => { warning = message; } });
      const candidates = result.videos.filter(v => !session.seen.has(v.id));
      if (id !== searchId) return;
      // Commit the cursor only after a successful request.
      session.cursor = result.cursor; session.exhausted = result.exhausted;
      candidates.forEach(v => session.seen.add(v.id));
      session.pending.push(...candidates);
    }
    if (id !== searchId) return;
    const videos = session.pending.splice(0, 5);
    if (videos.length) { session.pages.push(videos); session.pageIndex = session.pages.length - 1; lastResults = videos; renderResults(); }
    status((videos.length ? `Showing ${videos.length} videos. Use Next 5 for more.` : `No additional matches in this batch.${session.exhausted ? ' YouTube has no more results for these choices.' : ' Use Next 5 to check more YouTube results.'}`) + (warning ? ` ${warning}` : ''));
  } catch (error) {
    if (id !== searchId) return;
    status(controller.signal.aborted ? 'The search took too long. Use Next 5 to retry.' : error.message || 'Something went wrong. Please try again.', true);
  } finally {
    clearTimeout(timeout);
    controller.abort();
    if (id === searchId) { setLoading(false); activeController = undefined; if (!$('discover-panel').hidden) jumpToResults(); }
  }
}

async function init() {
  // Keep controls inert until persisted state is loaded, avoiding preference/key races.
  for (const el of document.querySelectorAll('button, input, select')) el.disabled = true;
  try {
    const data = await storage.get();
    apiKey = typeof data.apiKey === 'string' ? data.apiKey : '';
    const channelIds = new Set();
    favouriteChannels = (Array.isArray(data.favouriteChannels) ? data.favouriteChannels : []).filter(c => {
      if (!c || !CHANNEL_ID.test(c.id) || channelIds.has(c.id)) return false;
      channelIds.add(c.id); return true;
    }).slice(0, MAX_FAVOURITES).map(c => ({ id: c.id, label: typeof c.label === 'string' ? c.label.slice(0, 300) : c.id }));
    playlists = restorePlaylists(data);
    await storage.set({ playlists });
    if (globalThis.chrome?.storage?.local) await chrome.storage.local.remove('savedVideos');
    else { const current = await storage.get(); delete current.savedVideos; localStorage.setItem('topictrail-preview', JSON.stringify(current)); }
    if (data.preferences?.topic) {
      try {
        const p = normalizePreferences(data.preferences);
        $('topic').value = p.topic; document.querySelector(`input[name="level"][value="${p.level}"]`).checked = true;
        $('duration').value = p.duration; $('language').value = p.language; $('captions').checked = p.captions; $('prioritise-favourites').checked = p.prioritiseFavourites;
      } catch { /* Invalid old preferences: use form defaults. */ }
    }
  } catch { status('Local storage is unavailable. You can still use direct YouTube search.', true); }
  finally {
    for (const el of document.querySelectorAll('button, input, select')) el.disabled = false;
    updateConnection(); updateFallback(); renderSaved(); renderChannels(); renderPagination(false);
  }
}
init();

import { mountAgent } from './agent-panel.js';
mountAgent(sample => ({
  preferences: sample ? { topic: 'Neural networks', level: 'beginner' } : preferences(),
  youtubeKey: apiKey, favourites: [...favouriteChannels],
  async save(name, videos) {
    let next = createPlaylist(playlists, name);
    const id = next.at(-1).id;
    for (const video of videos) next = addToPlaylist(next, id, video);
    await persistPlaylists(next);
    activePlaylistId = id;
    renderSaved();
  }
}));
