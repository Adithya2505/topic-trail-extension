import { matchesLanguage } from './language.js';

export const LEVELS = new Set(['beginner', 'intermediate', 'advanced']);
export const DURATIONS = new Set(['any', 'quick', 'focused', 'deep']);

export function normalizePreferences(input) {
  const topic = String(input.topic ?? '').trim().replace(/\s+/g, ' ');
  if (!topic) throw new Error('Enter a topic you want to understand.');
  if (topic.length > 200) throw new Error('Keep your topic under 200 characters.');
  return {
    topic,
    level: LEVELS.has(input.level) ? input.level : 'beginner',
    duration: DURATIONS.has(input.duration) ? input.duration : 'any',
    language: ['en', 'hi', 'es', 'fr', 'de', 'ja'].includes(input.language) ? input.language : 'en',
    captions: Boolean(input.captions),
    prioritiseFavourites: input.prioritiseFavourites !== false,
  };
}

export function buildQuery(preferences) {
  const p = normalizePreferences(preferences);
  const cue = { beginner: 'explained for beginners', intermediate: 'tutorial examples', advanced: 'advanced in depth' }[p.level];
  return `${p.topic} ${cue}`;
}

export function youtubeSearchUrl(preferences) {
  const p = normalizePreferences(preferences);
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(buildQuery(p))}`;
}

export function parseDuration(value = '') {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(value);
  return match ? Number(match[1] || 0) * 86400 + Number(match[2] || 0) * 3600 + Number(match[3] || 0) * 60 + Number(match[4] || 0) : 0;
}

export function formatDuration(seconds) {
  const s = Math.floor(Math.max(0, seconds));
  const minutes = Math.floor(s / 60);
  return s >= 3600 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${minutes}:${String(s % 60).padStart(2, '0')}`;
}

export function fitsDuration(seconds, duration) {
  if (seconds <= 0) return false;
  if (duration === 'quick') return seconds <= 600;
  if (duration === 'focused') return seconds > 600 && seconds <= 1800;
  if (duration === 'deep') return seconds > 1800;
  return true;
}

export function videoFromApi(item, index) {
  if (!/^[\w-]{11}$/.test(item.id ?? '')) return null;
  const s = item.snippet ?? {};
  const thumb = s.thumbnails?.medium?.url ?? s.thumbnails?.default?.url ?? '';
  return {
    id: item.id, title: s.title || 'Untitled video', channel: s.channelTitle || 'YouTube', channelId: s.channelId || '', audioLanguage: s.defaultAudioLanguage || '',
    description: s.description || '', publishedAt: s.publishedAt || '',
    thumbnail: /^https:\/\/i\.ytimg\.com\//.test(thumb) ? thumb : '',
    seconds: parseDuration(item.contentDetails?.duration),
    captions: item.contentDetails?.caption === 'true',
    views: /^\d+$/.test(item.statistics?.viewCount ?? '') ? Number(item.statistics.viewCount) : null,
    likes: /^\d+$/.test(item.statistics?.likeCount ?? '') ? Number(item.statistics.likeCount) : null,
    live: s.liveBroadcastContent === 'live' || s.liveBroadcastContent === 'upcoming',
    unavailable: item.status?.privacyStatus === 'private',
    relevanceIndex: index,
  };
}

// A metadata-based fit heuristic; no claims about watched content or teaching quality.
export function recommend(videos, preferences, limit = 5, favouriteChannels = []) {
  const p = normalizePreferences(preferences);
  const stopwords = new Set(['a', 'an', 'the', 'how', 'to', 'what', 'is', 'are', 'of', 'and', 'for', 'in', 'with']);
  const allTerms = p.topic.toLocaleLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? [];
  const terms = allTerms.filter(t => !stopwords.has(t));
  if (!terms.length) terms.push(...allTerms);
  const favourites = new Set(favouriteChannels.map(c => typeof c === 'string' ? c : c.id));
  const cues = {
    beginner: /\b(beginner|basics|introduction|intro|explained|fundamentals|101)\b/i,
    intermediate: /\b(tutorial|example|practical|project|guide|intermediate)\b/i,
    advanced: /\b(advanced|deep dive|in.depth|lecture|research|internals)\b/i,
  };
  const seen = new Set();
  return videos.filter(v => {
    if (!v || seen.has(v.id) || v.live || v.unavailable || !fitsDuration(v.seconds, p.duration) || (p.captions && !v.captions)) return false;
    if (!matchesLanguage(v, p.language)) return false;
    seen.add(v.id);
    return true;
  }).map(v => {
    const title = v.title.toLocaleLowerCase();
    const overlap = terms.length ? terms.filter(t => title.includes(t)).length / terms.length : 0;
    const description = (v.description || '').toLocaleLowerCase();
    const descriptionOverlap = terms.length ? terms.filter(t => description.includes(t)).length / terms.length : 0;
    // Favourites only jump the queue when the topic appears in their metadata.
    const favourite = p.prioritiseFavourites && favourites.has(v.channelId) && Math.max(overlap, descriptionOverlap) >= 0.5;
    const levelFit = cues[p.level].test(v.title);
    const reasons = [];
    if (favourite) reasons.push('Prioritised from your favourite channel');
    if (overlap >= 0.65) reasons.push('Title closely matches your topic');
    if (levelFit) reasons.push({ beginner: 'Introductory wording in the title', intermediate: 'Title suggests practical examples or a tutorial', advanced: 'Title suggests an in-depth treatment' }[p.level]);
    if (p.duration !== 'any') reasons.push('Fits your selected watch time');
    if (!reasons.length) reasons.push('Found by YouTube for your topic and level');
    const relevance = Number.isFinite(v.relevanceIndex) && v.relevanceIndex >= 0 ? 1 / (v.relevanceIndex + 1) : 0;
    // Log scale keeps huge channels from overwhelming topic fit. Hidden likes are neutral.
    const reach = Number.isFinite(v.views) ? Math.min(1, Math.log10(Math.max(0, v.views) + 1) / 7) : 0;
    const appreciation = Number.isFinite(v.likes) ? Math.min(1, Math.log10(Math.max(0, v.likes) + 1) / 5) : 0.5;
    const fit = overlap * 4 + (levelFit ? 1 : 0) + relevance * 0.5 + reach * 1.5 + appreciation;
    if (reach >= 0.7) reasons.push('Strong viewership among topic matches');
    if (Number.isFinite(v.likes) && v.likes >= 1000) reasons.push('At least 1K YouTube likes');
    return { ...v, reasons, favourite, fit };
  }).sort((a, b) => Number(b.favourite) - Number(a.favourite) || b.fit - a.fit || a.relevanceIndex - b.relevanceIndex).slice(0, limit).map(({ fit, ...v }) => v);
}
