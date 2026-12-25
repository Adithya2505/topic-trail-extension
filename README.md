# TopicTrail · Week 3

A Chrome side-panel agent that finds YouTube lessons, checks their combined duration and saves a local playlist. Gemini selects tools and revises the plan using their results. JavaScript checks IDs and time limits before writing anything.

## Try it in Chrome

1. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the Week 3 folder containing `manifest.json`. No build or server is needed.
2. Open TopicTrail from the extensions menu. Scroll to **Playlist agent** and click **Try 3 sample chapters in 45 minutes**. This uses three fixed neural network lessons and bypasses the topic and filters.
3. Enter your Gemini key in the masked agent field. Chrome extensions cannot read Windows environment variables directly. The key stays in panel memory until closed. Choose **Build & save playlist**.
4. Expand tool names and results to inspect arguments, purposes and returned data. Show the budget check, final summary and **Playlists** tab. **Download session JSON** exports the current run. Review personal prompts and titles before publishing.
5. For live search, save a YouTube Data API v3 key in Settings, choose **Live YouTube**, enter a topic above and set filters. Try “Python loops” with 30 total minutes and “Start with the basics, then show a practical exercise.” Language detection is approximate. The separate Week 2 learning-plan form still generates search links.

## Recorded examples

These are real Gemini sessions from the same agent module, using bundled metadata and an in-memory local playlist store in Node. They make no live YouTube requests. Each JSON file contains the initial task and tool schemas, turn numbers, model calls, results and final reply. Each request resends all preceding messages. Model choices may vary on replay.

| Session | Tools in execution order | Outcome |
| --- | --- | --- |
| [45 minutes](logs/sample-45.json) | search_youtube → calculate_watch_time → calculate_watch_time → create_playlist | All three took 54:08. Chapters 1–2 fit at 40:14. |
| [20 minutes](logs/sample-20.json) | search_youtube → filter_videos → calculate_watch_time → create_playlist | Saved chapter 1 at 19:13. |

## Implementation

- [Agent loop](lib/agent.js) sends the complete Gemini conversation including function responses. Runs stop at 12 model turns, three searches or the timeout. A completed save persists even if the final summary fails.
- [Tool definitions](lib/tools.js) include parameter schemas and corrective errors. Search uses YouTube metadata, filtering checks length, and ranking uses topic fit, level and engagement or sample chapter order. Only a checked, in-budget sequence of discovered videos can be saved.
- [Panel](agent-panel.js) displays action summaries and expandable evidence. Chrome stores playlists and the YouTube key locally. Gemini receives task preferences and tool results. Keep keys out of prompts, recordings and source files.
- For development use Node 22.13+ and run `npm ci`, `npm test` and `npm run check`. With GEMINI_API_KEY set, `node scripts/demo.mjs 45` regenerates the 45-minute transcript using API quota and overwrites that file. Omit the number to run all examples.
