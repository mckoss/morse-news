import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';

test('page template uses package-driven placeholders for deployed version', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');

  assert.match(html, /<span id="version">v \{\{APP_VERSION\}\}<\/span>/);
  assert.match(html, /href="\/styles\.css\?v=\{\{APP_VERSION\}\}"/);
  assert.match(html, /src="\/app\.js\?v=\{\{APP_VERSION\}\}"/);
  assert.match(html, /by <a href="https:\/\/www\.qrz\.com\/db\/K7MCK">K7MCK<\/a>/);
  assert.match(html, /cast_sender\.js\?loadCastFramework=1/);
  assert.match(html, /data-speed="7.5"/);
  assert.doesNotMatch(html, /data-speed="25"/);
  assert.match(html, /<option value="7\.5">7\.5 WPM<\/option>/);
  assert.doesNotMatch(html, /<option value="25">25 WPM<\/option>/);
  assert.match(html, /data-speed="30"/);
  assert.match(html, /data-speed="custom">Custom</);
  assert.match(html, /id="character-speed"[^>]+value="20"/);
  assert.match(html, /id="effective-speed"[^>]+value="5"/);
  assert.match(html, /<span>Cast latest headlines<\/span>/);
  assert.match(html, /Latest headline set only/);
  assert.match(html, /href="\/reference"/);
  assert.match(html, /<select id="cast-speed" disabled>/);
  assert.match(html, /<option value="30">30 WPM<\/option>/);
  assert.match(html, /<input id="frequency"[^>]+value="550"/);
  assert.match(html, /<output id="frequency-label">550 Hz<\/output>/);
  assert.match(html, /id="start-cast"/);
  assert.doesNotMatch(html, /Today’s headlines/);
  assert.match(html, /id="pause-cast"/);
});

test('server renders visible version and asset URLs from package.json', async () => {
  const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const port = 36000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(child);
    const res = await fetch(`http://127.0.0.1:${port}/`, { cache: 'no-store' });
    const html = await res.text();

    assert.equal(res.status, 200);
    assert.match(html, new RegExp(`<span id="version">v ${escapeRegExp(packageJson.version)}</span>`));
    assert.match(html, new RegExp(`href="/styles\\.css\\?v=${escapeRegExp(packageJson.version)}"`));
    assert.match(html, new RegExp(`src="/app\\.js\\?v=${escapeRegExp(packageJson.version)}"`));
    assert.doesNotMatch(html, /\{\{APP_/);
  } finally {
    child.kill();
  }
});

test('server renders reference page with package-driven asset URLs', async () => {
  const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const port = 37000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(child);
    const res = await fetch(`http://127.0.0.1:${port}/reference`, { cache: 'no-store' });
    const html = await res.text();

    assert.equal(res.status, 200);
    assert.match(html, new RegExp(`<span id="version">v ${escapeRegExp(packageJson.version)}</span>`));
    assert.match(html, new RegExp(`href="/styles\\.css\\?v=${escapeRegExp(packageJson.version)}"`));
    assert.match(html, new RegExp(`src="/reference\\.js\\?v=${escapeRegExp(packageJson.version)}"`));
    assert.doesNotMatch(html, /\{\{APP_/);
  } finally {
    child.kill();
  }
});

test('pages link the PWA manifest and icons', async () => {
  for (const file of ['index.html', 'reference.html']) {
    const html = await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8');
    assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
    assert.match(html, /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png">/);
  }

  const manifest = JSON.parse(await readFile(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    await readFile(new URL(`../public${icon.src}`, import.meta.url));
  }
});

test('server renders service worker with package version and revalidating cache', async () => {
  const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const port = 38000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(child);
    const res = await fetch(`http://127.0.0.1:${port}/sw.js`, { cache: 'no-store' });
    const js = await res.text();

    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /javascript/);
    assert.equal(res.headers.get('cache-control'), 'no-cache, must-revalidate');
    assert.match(js, new RegExp(`const APP_VERSION = '${escapeRegExp(packageJson.version)}'`));
    assert.doesNotMatch(js, /\{\{APP_/);
    for (const module of ['/morse-timing.js', '/playback-state.js', '/pwa.js', '/custom-feed.js', '/about.js', '/changelog.json']) {
      assert.match(js, new RegExp(`'${escapeRegExp(module)}'`), `${module} is cached for offline use`);
    }
  } finally {
    child.kill();
  }
});

test('server serves the changelog and current version for About and update checks', async () => {
  const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const port = 39000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(child);
    const versionRes = await fetch(`http://127.0.0.1:${port}/api/version`);
    assert.equal(versionRes.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await versionRes.json(), { version: packageJson.version });

    const changelog = await (await fetch(`http://127.0.0.1:${port}/changelog.json`)).json();
    assert.equal(changelog.version, packageJson.version);
    assert.equal(changelog.versions[0].version, packageJson.version);

    const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.match(html, /<span id="version">v \d+\.\d+\.\d+<\/span>/, 'version always shows three parts');
    assert.match(html, new RegExp(`v${escapeRegExp(packageJson.version)} &middot; Check for updates`));
    assert.match(html, /href="https:\/\/mckoss\.com\/posts\/vibe-coding-morse-news\/"/);
  } finally {
    child.kill();
  }
});

test('static assets revalidate instead of sticking in mobile browser cache', async () => {
  const serverJs = await readFile(new URL('../server.js', import.meta.url), 'utf8');

  assert.match(serverJs, /maxAge:\s*0/);
  assert.match(serverJs, /Cache-Control['"],\s*['"]no-cache, must-revalidate/);
});

test('headline route serves cache while scheduler owns RSS refreshes', async () => {
  const serverJs = await readFile(new URL('../server.js', import.meta.url), 'utf8');

  assert.match(serverJs, /ensureHeadlineRefreshTimer\(\)/);
  assert.match(serverJs, /getCachedHeadlineSnapshot/);
  assert.doesNotMatch(serverJs, /fetchHeadlines/);
});

test('cast media URLs are versioned and manifest revalidates', async () => {
  const serverJs = await readFile(new URL('../server.js', import.meta.url), 'utf8');

  assert.match(serverJs, /mediaVersion/);
  assert.match(serverJs, /\/api\/cast-audio\/\$\{mediaVersion\}\/\$\{entry\.speedWpm\}\.mp3/);
  assert.match(serverJs, /max-age=86400, immutable/);
  assert.match(serverJs, /Cache-Control['"],\s*['"]no-cache, must-revalidate/);
});

test('cast sender retries transient loadMedia failures', async () => {
  const appJs = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');

  assert.match(appJs, /loadCastMediaWithRetry/);
  assert.match(appJs, /CAST_NEW_SESSION_READY_DELAY_MS = 2500/);
  assert.match(appJs, /CAST_LOAD_ATTEMPTS = 4/);
  assert.match(appJs, /context\.getCurrentSession\(\) \|\| session/);
  assert.match(appJs, /session\.loadMedia\(request\)/);
  assert.match(appJs, /request\.autoplay = true/);
  assert.match(appJs, /request\.currentTime = 0/);
  assert.match(appJs, /mediaVersion: manifest\.mediaVersion/);
  assert.match(appJs, /stopExistingCastMedia/);
  assert.match(appJs, /mediaSession\.stop\(request, resolve, reject\)/);
  assert.match(appJs, /setCastPendingSpeed\(speedWpm\);/);
  assert.match(appJs, /await loadCastMediaWithRetry\(\(\) => context\.getCurrentSession\(\) \|\| session, request\);\n\s+if \(state\.castLoadRunId !== loadRunId\) return;\n\s+setCastPendingSpeed\(null\);\n\s+setCastingSpeed\(speedWpm\);/);
  assert.match(appJs, /els\.castStatus\.textContent = speedWpm[\s\S]*Casting latest headlines at \$\{speedWpm\} WPM/);
});

test('cast sender can cancel a pending first connection', async () => {
  const appJs = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');

  assert.match(appJs, /castPendingSpeed: null/);
  assert.match(appJs, /function stopCasting\(\) \{[\s\S]*state\.castLoadRunId \+= 1/);
  assert.match(appJs, /function stopCasting\(\) \{[\s\S]*setCastPendingSpeed\(null\);\n\s+setCastingSpeed\(null\);/);
  assert.match(appJs, /function updateCastSessionState\(\) \{[\s\S]*if \(state\.castPendingSpeed\) \{[\s\S]*return;/);
  assert.match(appJs, /els\.stopCast\.classList\.toggle\('hidden', !state\.castingSpeed && !state\.castPendingSpeed\)/);
});

test('cast sender wires remote player pause and resume controls', async () => {
  const appJs = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');

  assert.match(appJs, /new cast\.framework\.RemotePlayer\(\)/);
  assert.match(appJs, /new cast\.framework\.RemotePlayerController\(state\.castRemotePlayer\)/);
  assert.match(appJs, /RemotePlayerEventType\?\.ANY_CHANGE/);
  assert.match(appJs, /controller\.playOrPause\(\)/);
  assert.match(appJs, /player\?\.isPaused \? 'Resume casting' : 'Pause casting'/);
  assert.match(appJs, /player\?\.isMediaLoaded && player\.canPause/);
});

test('reference page renders Morse codes as scaled SVG dots and dashes', async () => {
  const referenceHtml = await readFile(new URL('../public/reference.html', import.meta.url), 'utf8');
  const referenceJs = await readFile(new URL('../public/reference.js', import.meta.url), 'utf8');
  const styles = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');

  assert.match(referenceHtml, /<input id="show-codes" type="checkbox">/);
  assert.match(referenceHtml, /<span>Show\/Hide Codes<\/span>/);
  assert.doesNotMatch(referenceHtml, /id="show-codes"[^>]+checked/);
  assert.match(referenceJs, /\['character', 'code'\]/);
  assert.match(referenceJs, /return `\$\{character\} \(\$\{name\}\)`/);
  assert.match(referenceJs, /return character\.toLowerCase\(\)/);
  assert.match(referenceJs, /label: 'ar \(end of headline\)'/);
  assert.match(referenceJs, /const DOT_DIAMETER = 8/);
  assert.match(referenceJs, /const DASH_WIDTH = DOT_DIAMETER \* 3/);
  assert.match(referenceJs, /document\.createElementNS\(SVG_NS, 'circle'\)/);
  assert.match(referenceJs, /document\.createElementNS\(SVG_NS, 'rect'\)/);
  assert.match(referenceJs, /dash\.setAttribute\('rx', String\(DOT_DIAMETER \/ 2\)\)/);
  assert.match(referenceJs, /const CHARACTER_WPM = 20/);
  assert.match(referenceJs, /const EFFECTIVE_WPM = 5/);
  assert.match(referenceJs, /playButton\.addEventListener\('click', \(\) => playCode\(code, audioLabel, playButton\)\)/);
  assert.match(referenceJs, /const dotMs = 1200 \/ CHARACTER_WPM/);
  assert.match(referenceJs, /const PLAYBACK_STATE_STORAGE_KEY = 'morseNewsPlaybackState'/);
  assert.match(referenceJs, /oscillator\.frequency\.value = savedToneFrequency\(\)/);
  assert.match(styles, /\.reference-tables:not\(\.show-codes\) \.morse-code,/);
  assert.match(styles, /\.reference-tables:not\(\.show-codes\) \.morse-table th:nth-child\(2\) \{\s+display: none;/);
  assert.doesNotMatch(referenceJs, /codeCell\.textContent = code/);
  assert.doesNotMatch(referenceJs, /'Name'/);
});

function waitForServer(child) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error(`server did not start: ${output}`)), 5000);
    const onData = (chunk) => {
      output += chunk.toString('utf8');
      if (output.includes('Morse News listening')) {
        clearTimeout(timeout);
        resolve();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`server exited ${code}: ${output}`));
    });
    child.on('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}


test('public pages load the shared analytics tag once and no Google Analytics', async () => {
  for (const page of ['index.html', 'reference.html']) {
    const html = await readFile(new URL(`../public/${page}`, import.meta.url), 'utf8');
    const tags = html.match(/<script defer src="https:\/\/mckoss\.com\/js\/mk\.js"><\/script>/g) || [];

    assert.equal(tags.length, 1, page);
    assert.doesNotMatch(html, /googletagmanager|gtag\(/, page);
  }
});
