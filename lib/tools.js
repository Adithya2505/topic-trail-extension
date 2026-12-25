import { SAMPLE_VIDEOS } from './sample.js';
import { searchVideoBatch } from './youtube.js';
import { formatDuration, recommend } from './recommend.js';

const string = description => ({ type: 'STRING', description });
const ids = { type: 'ARRAY', items: string('A returned video ID'), description: 'Unique video IDs in viewing order' };
function schema(name, description, fields) {
  const properties = { purpose: string('One short user-facing action summary'), ...fields };
  return { name, description, parameters: { type: 'OBJECT', properties, required: Object.keys(properties) } };
}
export const declarations = [
  schema('search_youtube', 'Find ranked videos under the selected filters. Sample mode returns the fixed three chapters.', { query: string('Focused topic or subtopic, up to 200 characters') }),
  schema('filter_videos', 'List discovered videos within an individual duration limit.', { maxSeconds: { type: 'INTEGER', description: 'Maximum seconds per video, positive integer' } }),
  schema('rank_videos', 'Shortlist discovered videos by the original topic, level and engagement. Sample uses chapter order.', { limit: { type: 'INTEGER', description: 'Number of results from 1 to 10' } }),
  schema('calculate_watch_time', 'Check the exact total and remaining seconds before saving.', { ids }),
  schema('create_playlist', 'Save one previously checked, in-budget sequence locally.', { name: string('New unique playlist name, 1 to 80 characters'), ids })
];

export function createTools({ preferences, minutes, sample, youtubeKey, favourites, save, signal, search = searchVideoBatch }) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw Error('Enter 1 to 1440 whole minutes.');
  const catalog = new Map();
  const checked = new Set();
  let saved, searches = 0;
  const brief = ({ id, title, channel, seconds, captions }) => ({ id, title, channel, seconds, captions });
  function selection(list) {
    if (!Array.isArray(list) || !list.length || new Set(list).size !== list.length || list.some(id => !catalog.has(id)))
      throw Error('Use a nonempty list of distinct IDs from search_youtube.');
    return list.map(id => catalog.get(id));
  }
  const handlers = {
    async search_youtube({ query }) {
      if (typeof query !== 'string' || !query.trim() || query.length > 200) throw Error('Give a search topic of 1 to 200 characters.');
      if (++searches > 3) throw Error('Search limit reached. Use existing results or report no match.');
      const videos = sample ? SAMPLE_VIDEOS : (await search({ ...preferences, topic: query }, youtubeKey, { signal, favouriteChannels: favourites })).videos;
      for (const video of videos) catalog.set(video.id, video);
      return { videos: videos.map(brief), source: sample ? 'Fixed sample' : 'YouTube' };
    },
    filter_videos({ maxSeconds }) {
      if (!Number.isInteger(maxSeconds) || maxSeconds < 1) throw Error('Specify a positive integer maxSeconds.');
      return { videos: [...catalog.values()].filter(v => v.seconds <= maxSeconds).map(brief) };
    },
    async rank_videos({ limit }) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw Error('Choose a limit between 1 and 10.');
      const videos = [...catalog.values()];
      return { videos: (sample ? videos.slice(0, limit) : recommend(videos, preferences, limit, favourites)).map(brief) };
    },
    calculate_watch_time({ ids }) {
      const seconds = selection(ids).reduce((sum, v) => sum + v.seconds, 0);
      const remainingSeconds = minutes * 60 - seconds;
      if (remainingSeconds >= 0) checked.add(JSON.stringify(ids));
      return { seconds, duration: formatDuration(seconds), remainingSeconds, fits: remainingSeconds >= 0 };
    },
    async create_playlist({ ids, name }) {
      const videos = selection(ids);
      if (!checked.has(JSON.stringify(ids))) throw Error('Run calculate_watch_time on this exact order and shorten it if over budget.');
      if (typeof name !== 'string' || !name.trim() || name.length > 80) throw Error('Give a name of 1 to 80 characters.');
      signal?.throwIfAborted();
      await save(name.trim(), videos);
      saved = { name: name.trim(), videos: videos.map(brief), ...handlers.calculate_watch_time({ ids }) };
      return saved;
    }
  };
  return {
    get saved() { return saved; },
    async call({ name, args }) {
      if (saved) return { error: 'Already saved. Finish with a summary.' };
      if (!Object.hasOwn(handlers, name)) return { error: 'Choose a declared tool.' };
      try { return await handlers[name](args || {}); }
      catch (e) {
        signal?.throwIfAborted();
        if (e.name === 'YouTubeError') throw e;
        return { error: e.message };
      }
    }
  };
}
