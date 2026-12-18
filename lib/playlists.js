export const MAX_PLAYLISTS = 25;
export const MAX_PLAYLIST_VIDEOS = 100;
const RETENTION_MS = 29 * 86400000;
const validId = id => /^[\w-]{11}$/.test(id || '');

export function playlistName(input) {
  const name = String(input || '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 80) throw new Error('Use a playlist name between 1 and 80 characters.');
  return name;
}
export function createPlaylist(playlists, name, id = crypto.randomUUID()) {
  name = playlistName(name);
  if (playlists.length >= MAX_PLAYLISTS) throw new Error('You can keep up to 25 playlists.');
  if (playlists.some(p => p.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error('A playlist with this name already exists.');
  return [...playlists, { id, name, videos: [] }];
}
export function renamePlaylist(playlists, id, name) {
  name = playlistName(name);
  if (playlists.some(p => p.id !== id && p.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error('A playlist with this name already exists.');
  return playlists.map(p => p.id === id ? { ...p, name } : p);
}
export function addToPlaylist(playlists, id, video, now = Date.now()) {
  if (!validId(video.id)) throw new Error('Invalid video.');
  const playlist = playlists.find(p => p.id === id);
  if (!playlist) throw new Error('Choose a playlist first.');
  if (playlist.videos.some(v => v.id === video.id)) return playlists;
  if (playlist.videos.length >= MAX_PLAYLIST_VIDEOS) throw new Error('This playlist holds up to 100 videos.');
  return playlists.map(p => p.id === id ? { ...p, videos: [...p.videos, { ...video, savedAt: now }] } : p);
}
export function restorePlaylists(data, now = Date.now()) {
  // A successful migration writes playlists before removing the legacy queue.
  const source = Array.isArray(data.playlists) ? data.playlists : Array.isArray(data.savedVideos) && data.savedVideos.length ? [{ id: 'migrated-queue', name: 'Saved videos', videos: data.savedVideos }] : [];
  const ids = new Set();
  return source.filter(p => p && typeof p.id === 'string' && !ids.has(p.id) && ids.add(p.id) && typeof p.name === 'string').slice(0, MAX_PLAYLISTS).map(p => {
    const videos = new Set();
    return { id: p.id, name: p.name.slice(0, 80), videos: (Array.isArray(p.videos) ? p.videos : []).filter(v => v && validId(v.id) && !videos.has(v.id) && videos.add(v.id)).slice(0, MAX_PLAYLIST_VIDEOS).map(v => {
      if (!Number.isFinite(v.savedAt) || now - v.savedAt >= RETENTION_MS) return { id: v.id, title: 'Saved YouTube video', channel: 'YouTube', seconds: 0, reasons: ['Open on YouTube to see current details'], savedAt: v.savedAt || 0 };
      return { ...v, reasons: Array.isArray(v.reasons) ? v.reasons : [] };
    }) };
  });
}
