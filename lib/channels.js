export const MAX_FAVOURITES = 10;
export const CHANNEL_ID = /^UC[\w-]{22}$/;

export function parseChannelInput(input) {
  const text = String(input || '').trim();
  if (CHANNEL_ID.test(text)) return { id: text };
  if (/^@[^\s/?#]+$/u.test(text)) return { forHandle: text };
  let url;
  try { url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { /* invalid URL */ }
  if (url && ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname) && ['https:', 'http:'].includes(url.protocol)) {
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (/^@[^\s/?#]+$/u.test(parts[0] || '')) return { forHandle: parts[0] };
    if (parts[0] === 'channel' && CHANNEL_ID.test(parts[1] || '')) return { id: parts[1] };
    if (parts[0] === 'user' && /^[\w-]+$/.test(parts[1] || '')) return { forUsername: parts[1] };
  }
  throw new Error('Enter a YouTube @handle, channel URL, or channel ID.');
}
