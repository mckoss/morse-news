# AGENTS.md

This file is the handoff guide for coding agents working on Morse News. Prefer these repo-local instructions over external memory or chat history.

## Project Shape

Morse News is a small no-bundler web app:

- `server.js` is the Express server and owns the HTTP routes.
- `public/` is plain browser HTML/CSS/JS loaded directly by the page.
- `src/` contains server-side helpers for headlines, refresh scheduling, data paths, and Cast audio generation.
- `test/` uses Node's built-in test runner.

Keep the project simple. Do not add a frontend framework, bundler, TypeScript, database, queue, or cron service unless the change clearly needs it.

## Commands

```bash
npm install
npm test
npm start
```

Local app URL: `http://localhost:3000`.

Before committing code changes, run:

```bash
npm test
git diff --check
```

## Runtime And Data

Headline cache, archive files, and generated Cast media are written under the resolved data directory:

1. `DATA_DIR`
2. `RAILWAY_VOLUME_MOUNT_PATH`
3. local `./data`

Local `data/` contents are generated/runtime state. Do not treat them as source unless a task explicitly asks for fixture work.

The app refreshes headlines from inside the Express process. The scheduler checks every 15 minutes and refreshes only when the cached snapshot is stale for the current Pacific 6-hour window: midnight, 6 AM, noon, or 6 PM.

## Deployment

The live app is deployed from GitHub `main` to Railway:

`https://morse-news.mckoss.com`

`package.json` is the single app version source. The server replaces `{{APP_VERSION}}` in
the HTML pages and `public/sw.js` with it, for the visible version, `/styles.css?v=...` /
`/app.js?v=...`, and the service worker cache name; do not hardcode release numbers. The
visible version always shows all three parts (`1.9.0`, never `1.9`).

Every release adds an entry to `CHANGELOG.md` (newest first, `## x.y.z` headings, one
`- ` bullet per user-visible change, written for players rather than developers). The
server serves it as `/changelog.json` for the About dialog, and a test fails if the
newest entry doesn't match `package.json`. The homepage footer's "Check for updates"
compares the page's version with `/api/version`, which the service worker never caches.

The app intentionally serves mutable static assets with `Cache-Control: no-cache, must-revalidate`; still bump query versions so mobile browsers and deployed pages reliably pick up changes.

## Offline / PWA

The app is an installable PWA. `public/manifest.webmanifest` and `public/icons/` provide install metadata. `public/sw.js` is rendered by the server at `/sw.js` with the `package.json` version substituted, so every release installs a fresh service worker and replaces the versioned shell cache.

- Pages (`/`, `/reference`) and `/api/headlines` are network-first with a 4 second timeout, falling back to the last saved copy. Cached fallbacks carry `X-Morse-News-Offline: 1`, which the page uses to show offline state.
- When a fresh latest headline set arrives, the service worker also saves the last 7 days of archive sets (`HISTORY_DAYS` in `public/sw.js`) so Previous works offline. Archive indexes are relative to the latest set, so history is re-saved as a whole and dropped if the download is partial.
- Static assets are cache-first from the versioned shell cache. If you add a new browser module or page, add it to `SHELL_URLS` in `public/sw.js`.
- Other `/api/` routes (Cast) are never cached; Cast needs the network.
- The homepage "Install app" button (`setupInstallButton` in `public/pwa.js`) uses the deferred `beforeinstallprompt` event on Chromium browsers, which is captured early by the inline script in `index.html`. On iOS it shows an Add to Home Screen hint instead. It stays hidden when the page is running as the installed app and on browsers that can't install.

## Custom Feeds

"Practice from your own feed" on the homepage (`public/custom-feed.js`) builds a one-off playlist from any RSS or Atom feed entirely in the browser. The server is never involved: don't add a server-side feed proxy or store custom playlists. The browser fetches the feed URL directly, which many sites block with CORS, so users can also paste the feed XML or choose a saved feed file. Custom playlists don't save practice progress and can't be cast. `sanitize` in `public/morse-timing.js` sends accented letters as their base letters so non-English titles keep all their letters.

## Google Cast Notes

Cast playback is controlled by the sender page, but the Google Cast receiver fetches media URLs directly.

Implications:

- `http://localhost:3000` can verify page behavior, JSON, headers, and URL shape.
- Localhost cannot prove real Cast playback, because `localhost` means the receiver device, not the development machine.
- A LAN URL may work if the phone, speaker, and development machine are on the same network and the port is reachable.
- The real Cast test target is the public HTTPS site: `https://morse-news.mckoss.com`.

Cast media is prebuilt as 44.1 kHz mono MP3 for 5/7.5/10/15/20/30 WPM. `/api/cast-audio` returns the manifest and path-versioned public media URLs. `/api/cast-audio/:mediaVersion/:speedWpm.mp3` serves cached MP3 files with immutable cache headers; the older `/api/cast-audio/:speedWpm.mp3` route remains only as a revalidating compatibility fallback.

Timing is Farnsworth below 20 WPM: characters stay at 20 WPM while spacing stretches. Speeds above 20 WPM are true faster timing, with both characters and spacing sped up. Gap stretching follows the ARRL method: PARIS is 31 character units plus 19 gap units, and the gap unit is `(60000 / effectiveWpm - 31 * charUnit) / 19` so each standard word takes exactly `60000 / effectiveWpm` ms. If you change timing, bump `CAST_AUDIO_TIMING_VERSION` in `src/cast-audio.js` so cached Cast MP3s are rebuilt.

Receiver startup can be slow. Preserve the sender's warm-up delay and retry behavior unless replacing it with a better proven Cast flow.

## Testing Guidance

Use focused tests for behavior changes:

- `test/headlines.test.js` for RSS parsing, filtering, snapshot freshness, and data path behavior.
- `test/headline-refresh-scheduler.test.js` for refresh timing and singleton scheduler behavior.
- `test/cast-audio.test.js` for generated Cast audio and manifest behavior.
- `test/playback-state.test.js` for browser playback state helpers.
- `test/static-assets.test.js` for cache/version/deploy-sensitive HTML and route assumptions.

If a test imports Playwright or runs browser automation, declare Playwright as a repo `devDependency`.
Do not rely on the global OpenClaw Playwright install for repo tests; global tools are fine for ad-hoc
smoke checks only.

For Cast changes, automated tests can cover sender code structure, manifest shape, cache headers, and media generation. Actual receiver playback still needs a public-URL manual test.

## Coding Preferences

- Use ES modules.
- Keep browser code dependency-free unless there is a strong reason.
- Prefer small functions and explicit state over abstractions that hide timing or playback behavior.
- Avoid unrelated refactors while fixing playback, scheduling, or deploy issues.
- Remove dead code rather than leaving disabled branches or comments.
- Preserve ASCII unless editing existing user-facing copy that already uses non-ASCII punctuation.

## Git Hygiene

Do not commit generated runtime files from `data/`.

Before a handoff, summarize:

- what changed,
- what command(s) passed,
- whether the live site was verified,
- any manual Cast testing still needed.
