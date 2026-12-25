# TopicTrail

A Chrome side-panel extension for discovering YouTube explanations and building learning plans with Gemini.

## Features

- Find videos by topic, experience level, language, watch time and caption availability.
- Browse results, prioritise favourite channels and save videos to local playlists.
- Generate a three-step learning plan with Gemini 2.5 Flash or Gemini 3.1 Flash-Lite.
- Watch JSON stream as it arrives, then view the validated learning plan and YouTube search links.
- Validate every completed model reply against a JSON schema, with one retry containing the validation error if needed.

## Install

1. Clone or download this repository.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode**, click **Load unpacked**, and select the folder containing `manifest.json`.
4. Pin TopicTrail from the Extensions menu and click its icon to open the side panel.

No build step or local server is required.

## Find YouTube videos

1. Create a Google Cloud project, enable **YouTube Data API v3**, and create an API key restricted to that API.
2. Open TopicTrail's Settings, paste the YouTube API key, and save it.
3. Enter a topic, select your preferences, and press **Enter** in the topic field.
4. Browse videos, add favourite channels, or save videos into local playlists.

Language filtering uses available metadata and title clues, so it is approximate. Playlists are stored locally in your browser rather than your YouTube account.

## Generate a learning plan

1. Enter a topic and choose your experience level at the top.
2. Scroll to **Build a learning trail with Gemini**.
3. Enter your Gemini API key, choose a model, and click **Generate learning plan**.
4. Watch the provisional JSON stream, then wait for **Validated** and three learning steps.

Each step includes a goal and a YouTube search link. Plans generate search queries rather than verified video recommendations. You can cancel a request; requests time out after 90 seconds.

The Gemini feature works independently of the YouTube API key. Its key stays in panel memory and is cleared when the panel closes. The topic, level, schema and any retry validation error are sent to Google's Gemini API. Your playlists, page contents and YouTube key are not sent to Gemini. The original YouTube key and saved preferences are stored in your browser profile. See **About & privacy** in the extension for more information.

## Development

Use Node.js 20 or newer:

```sh
npm ci
npm test
npm run check
```

To run the six-task comparison on both models, set `GEMINI_API_KEY` privately in your environment and run:

```sh
npm run benchmark
```

The benchmark writes [RESULTS.md](RESULTS.md) and [results/raw.json](results/raw.json), including success, JSON validity, latency and estimated token cost. API availability and results can vary. Never commit API keys or `.env` files.

After editing extension files, click **Reload** at `chrome://extensions` and reopen the side panel.
