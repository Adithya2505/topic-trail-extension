import { mkdir, writeFile } from 'node:fs/promises';
import { runAgent, safeLog } from '../lib/agent.js';
import { createPlaylist, addToPlaylist } from '../lib/playlists.js';
const key = process.env.GEMINI_API_KEY;
const playlists = [];
await mkdir('logs', { recursive: true });
for (const [minutes,goal] of [
  [45, 'Rank the chapters, check the full series first, then keep the longest consecutive prefix that fits.'],
  [20, 'Filter by my available seconds and save the introductory chapter only.']
]) {
  if (process.argv[2] && Number(process.argv[2]) !== minutes) continue;
  const log = [];
  const answer = await runAgent({ key, minutes, goal, sample: true,
    preferences: { topic: 'Neural networks', level: 'beginner' },
    signal: AbortSignal.timeout(120000),
    save(name, videos) {
      let next = createPlaylist(playlists, name);
      for (const v of videos) next = addToPlaylist(next, next.at(-1).id, v);
      playlists.push(next.at(-1));
    },
    onEvent(event) { log.push(event); if (event.call) console.log(minutes, event.call.name); }
  });
  if (!answer.saved) throw Error('No playlist created.');
  await writeFile('logs/sample-' + minutes + '.json', safeLog(log, key));
}
