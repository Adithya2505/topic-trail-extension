import { normalizePreferences, buildQuery, videoFromApi, recommend } from './recommend.js';
import { parseChannelInput, CHANNEL_ID, MAX_FAVOURITES } from './channels.js';

export class YouTubeError extends Error {
  constructor(message, code) { super(message); this.name = 'YouTubeError'; this.code = code; }
}

async function request(resource, params, key, signal, fetcher, fullResponse = false) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${resource}`);
  Object.entries({ ...params, key }).forEach(([name, value]) => url.searchParams.set(name, value));
  let response;
  try {
    response = await fetcher(url.toString(), { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') throw error;
    throw new YouTubeError('Could not reach YouTube. Check your connection and try again.', 'network');
  }
  let body;
  try { body = await response.json(); } catch {
    throw new YouTubeError('YouTube returned an unreadable response. Try again shortly.', 'response');
  }
  if (!response.ok || body.error) {
    const reason = body.error?.errors?.[0]?.reason;
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded' || response.status === 429) {
      throw new YouTubeError('Your YouTube API quota is used up. Try again after it resets, or open this search on YouTube.', 'quota');
    }
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new YouTubeError('YouTube rejected the request. Check your API key, enable YouTube Data API v3, and check its restrictions in Google Cloud.', 'credentials');
    }
    throw new YouTubeError('YouTube is temporarily unavailable. Try again shortly.', 'server');
  }
  if (!Array.isArray(body.items)) throw new YouTubeError('YouTube returned an unexpected response. Try again.', 'response');
  return fullResponse ? body : body.items;
}

export async function resolveChannel(input, key, { signal, fetcher = fetch } = {}) {
  if (!key?.trim()) throw new YouTubeError('Add a YouTube API key in Settings to look up a channel.', 'credentials');
  const items = await request('channels', { part: 'snippet', ...parseChannelInput(input) }, key.trim(), signal, fetcher);
  const channel = items[0];
  if (!channel || !CHANNEL_ID.test(channel.id)) throw new YouTubeError('Channel not found. Check its @handle or channel URL.', 'channel');
  // Persist user preference identifiers, not cached channel API metadata.
  return { id: channel.id, label: String(input).trim() };
}

export async function searchVideoBatch(input, key, { signal, fetcher = fetch, favouriteChannels = [], onWarning = () => {}, cursor = null } = {}) {
  const p = normalizePreferences(input);
  if (!key?.trim()) throw new YouTubeError('Add a YouTube API key in Settings to get recommendations.', 'credentials');
  const params = { part: 'snippet', type: 'video', maxResults: '15', q: buildQuery(p), order: 'relevance', relevanceLanguage: p.language, safeSearch: 'moderate' };
  if (p.captions) params.videoCaption = 'closedCaption';
  const globalToken = cursor ? cursor.global : '';
  const globalResponse = globalToken === null ? { items: [] } : await request('search', { ...params, ...(globalToken ? { pageToken: globalToken } : {}) }, key.trim(), signal, fetcher, true);
  const hits = [...globalResponse.items];
  const channels = p.prioritiseFavourites ? [...new Set(favouriteChannels.map(c => c.id).filter(id => CHANNEL_ID.test(id)))].slice(0, MAX_FAVOURITES) : [];
  const nextCursor = { global: globalResponse.nextPageToken || null, channels: {} };
  // Search each favourite explicitly so it can be found beyond the global top 30.
  const channelSearches = await Promise.allSettled(channels.map(channelId => {
    const token = cursor ? (cursor.channels[channelId] ?? null) : '';
    if (token === null) return Promise.resolve({ items: [] });
    return request('search', { ...params, q: p.topic, channelId, maxResults: '5', ...(token ? { pageToken: token } : {}) }, key.trim(), signal, fetcher, true);
  }));
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  let failed = 0;
  for (const [index, result] of channelSearches.entries()) {
    const channelId = channels[index];
    if (result.status === 'fulfilled') { hits.push(...result.value.items); nextCursor.channels[channelId] = result.value.nextPageToken || null; }
    else { failed += 1; nextCursor.channels[channelId] = cursor ? (cursor.channels[channelId] ?? null) : ''; }
  }
  if (failed) onWarning(`Could not search ${failed} favourite ${failed === 1 ? 'channel' : 'channels'}. Showing available matches; some favourites may be missing.`);
  const ids = [...new Set(hits.map(v => v.id?.videoId).filter(id => /^[\w-]{11}$/.test(id ?? '')))];
  if (!ids.length) return { videos: [], cursor: nextCursor, exhausted: nextCursor.global === null && Object.values(nextCursor.channels).every(token => token === null) };
  const details = [];
  for (let offset = 0; offset < ids.length; offset += 50) {
    details.push(...await request('videos', { part: 'snippet,contentDetails,statistics,status', id: ids.slice(offset, offset + 50).join(',') }, key.trim(), signal, fetcher));
  }
  const ordered = details.map(item => videoFromApi(item, ids.indexOf(item.id)));
  return { videos: recommend(ordered, p, ordered.length, favouriteChannels), cursor: nextCursor, exhausted: nextCursor.global === null && Object.values(nextCursor.channels).every(token => token === null) };
}

// Compatibility for consumers that want only the first shortlist.
export async function searchVideos(input, key, options = {}) {
  return (await searchVideoBatch(input, key, options)).videos.slice(0, 5);
}
