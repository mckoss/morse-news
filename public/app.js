import {
  headlineKey,
  headlineSetKey,
  nextHeadlineIndex as computeNextHeadlineIndex,
  resolveCompletedHeadlineIndex,
} from './playback-state.js';
import { sanitize, unitsForHeadline, validateTimingSpeeds } from './morse-timing.js';
import { checkForUpdate, registerServiceWorker, setupInstallButton } from './pwa.js';
import { setupAbout } from './about.js';
import { fetchFeedXml, parseFeed } from './custom-feed.js';

const SUPPORTED_SPEEDS_WPM = [5, 7.5, 10, 15, 20, 30];
const START_DELAY_MS = 2000;
const STALE_MS = 6 * 60 * 60 * 1000;
const PLAYBACK_STATE_COOKIE = 'morseNewsPlaybackState';
const PLAYBACK_STATE_STORAGE_KEY = 'morseNewsPlaybackState';
const PLAYBACK_STATE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
const PLAYBACK_PROGRESS_TTL_MS = PLAYBACK_STATE_MAX_AGE_SECONDS * 1000;
const CAST_NEW_SESSION_READY_DELAY_MS = 2500;
const CAST_LOAD_RETRY_DELAY_MS = 1500;
const CAST_LOAD_ATTEMPTS = 4;
const OFFLINE_HEADER = 'X-Morse-News-Offline';
const CUSTOM_FEED_URL_STORAGE_KEY = 'morseNewsCustomFeedUrl';
const TONE_ON_GAIN = 0.18;
// Long enough for the tone to fade out before the audio context is suspended.
const AUDIO_SUSPEND_DELAY_MS = 150;

const state = {
  headlines: [],
  payload: null,
  servedOffline: false,
  historyIndex: 0,
  speed: 5,
  characterSpeed: 20,
  speedMode: 'preset',
  playing: false,
  sessionActive: false,
  audio: null,
  oscillator: null,
  oscillatorStarted: false,
  gain: null,
  audioSuspendTimer: null,
  timeout: null,
  waitResolve: null,
  currentHeadlineIndex: 0,
  currentUnitIndex: 0,
  lastCompletedHeadlineIndex: -1,
  lastSentUnitIndex: -1,
  playbackRunId: 0,
  loopRunning: false,
  castReady: false,
  castingSpeed: null,
  castPendingSpeed: null,
  castLoadRunId: 0,
  castRemotePlayer: null,
  castRemoteController: null,
  pausedPlaybackView: null,
  startedAt: 0,
  segmentStartedAt: 0,
  remainingMs: 15 * 60 * 1000,
  durationMs: 15 * 60 * 1000,
};

const els = {
  headlineCount: document.querySelector('#headline-count'),
  headlines: document.querySelector('#headlines'),
  progress: document.querySelector('#progress'),
  meter: document.querySelector('#meter-fill'),
  start: document.querySelector('#start'),
  stop: document.querySelector('#stop'),
  refresh: document.querySelector('#refresh'),
  backToNews: document.querySelector('#back-to-news'),
  customFeedForm: document.querySelector('#custom-feed-url-form'),
  customFeedUrl: document.querySelector('#custom-feed-url'),
  customFeedXml: document.querySelector('#custom-feed-xml'),
  customFeedPaste: document.querySelector('#custom-feed-paste'),
  customFeedFile: document.querySelector('#custom-feed-file'),
  customFeedStatus: document.querySelector('#custom-feed-status'),
  castPanel: document.querySelector('#cast-panel'),
  castSpeed: document.querySelector('#cast-speed'),
  startCast: document.querySelector('#start-cast'),
  pauseCast: document.querySelector('#pause-cast'),
  stopCast: document.querySelector('#stop-cast'),
  castStatus: document.querySelector('#cast-status'),
  previous: document.querySelector('#previous'),
  next: document.querySelector('#next'),
  snapshotTime: document.querySelector('#snapshot-time'),
  minutes: document.querySelector('#minutes'),
  frequency: document.querySelector('#frequency'),
  frequencyLabel: document.querySelector('#frequency-label'),
  characterSpeed: document.querySelector('#character-speed'),
  effectiveSpeed: document.querySelector('#effective-speed'),
  speedError: document.querySelector('#speed-error'),
};

document.querySelectorAll('.speed').forEach((button) => {
  button.addEventListener('click', () => {
    if (button.dataset.speed === 'custom') selectCustomSpeed();
    else setSpeed(Number(button.dataset.speed));
  });
});

els.characterSpeed.addEventListener('input', updateCustomSpeed);
els.effectiveSpeed.addEventListener('input', updateCustomSpeed);

els.frequency.addEventListener('input', () => {
  setFrequency(Number(els.frequency.value));
});

els.minutes.addEventListener('change', () => {
  setDurationMinutes(Number(els.minutes.value));
});

els.start.addEventListener('click', startPractice);
els.stop.addEventListener('click', togglePauseResume);
els.refresh.addEventListener('click', () => loadHeadlines({ forceUi: true, index: 0 }));
els.castSpeed.addEventListener('change', () => setCastSpeed(Number(els.castSpeed.value)));
els.startCast.addEventListener('click', () => castAllHeadlines(Number(els.castSpeed.value)));
els.pauseCast.addEventListener('click', toggleCastPause);
els.stopCast.addEventListener('click', stopCasting);
els.backToNews.addEventListener('click', () => loadHeadlines({ index: 0 }));
els.customFeedForm.addEventListener('submit', (event) => {
  event.preventDefault();
  loadCustomFeedFromUrl(els.customFeedUrl.value.trim());
});
els.customFeedPaste.addEventListener('click', () => useCustomFeedXml(els.customFeedXml.value, 'pasted feed'));
els.customFeedFile.addEventListener('change', async () => {
  const file = els.customFeedFile.files?.[0];
  if (!file) return;
  useCustomFeedXml(await file.text(), file.name);
  els.customFeedFile.value = '';
});
els.previous.addEventListener('click', () => loadHeadlines({ index: state.historyIndex + 1 }));
els.next.addEventListener('click', () => loadHeadlines({ index: Math.max(0, state.historyIndex - 1) }));

window.addEventListener('online', updateConnectivity);
window.addEventListener('offline', updateConnectivity);

registerServiceWorker();
setupInstallButton({
  row: document.querySelector('#install-row'),
  button: document.querySelector('#install-app'),
  hint: document.querySelector('#install-hint'),
});
setupAbout({ openButton: document.querySelector('#about-open'), dialog: document.querySelector('#about-dialog') });
document.querySelector('#check-updates').addEventListener('click', () => {
  checkForUpdate((message) => { document.querySelector('#update-status').textContent = message; });
});
restorePlaybackPreferences();
restoreCustomFeedUrl();
setupCast();
await loadHeadlines();
setInterval(updateSnapshotControls, 60 * 1000);

async function loadHeadlines({ forceUi = false, index = state.historyIndex } = {}) {
  els.headlineCount.textContent = forceUi ? 'Checking headlines…' : 'Loading headlines…';
  try {
    stopPracticeForHeadlineSetBrowse();
    const previousSetKey = state.headlines.length > 0
      ? headlineSetKey(state.headlines, state.payload?.fetchedAt)
      : '';
    const params = new URLSearchParams();
    if (index > 0) params.set('index', String(index));
    const query = params.toString();
    const response = await fetch(`/api/headlines${query ? `?${query}` : ''}`, {
      cache: 'default',
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    state.servedOffline = response.headers.get(OFFLINE_HEADER) === '1';
    const nextHeadlines = payload.headlines ?? [];
    const nextSetKey = nextHeadlines.length > 0
      ? headlineSetKey(nextHeadlines, payload.fetchedAt)
      : '';
    const changedHeadlineSet = Boolean(previousSetKey && nextSetKey && previousSetKey !== nextSetKey);
    if (changedHeadlineSet && state.sessionActive && !state.playing && !state.pausedPlaybackView) {
      stopPracticeForHeadlineSetChange();
    }
    state.headlines = nextHeadlines;
    state.payload = payload;
    state.historyIndex = payload.archive?.index ?? index;
    restorePlaybackProgress();
    renderHeadlines(payload);
  } catch (error) {
    console.error(error);
    els.headlineCount.textContent = isOffline()
      ? 'Offline: that headline set is not saved on this device.'
      : 'Could not load headlines. Try refresh in a minute.';
  }
}

function setSpeed(speed, { persist = true } = {}) {
  if (!SUPPORTED_SPEEDS_WPM.includes(speed)) return;
  state.speed = speed;
  state.characterSpeed = Math.max(20, speed);
  state.speedMode = 'preset';
  els.characterSpeed.value = String(state.characterSpeed);
  els.effectiveSpeed.value = String(state.speed);
  els.characterSpeed.setCustomValidity('');
  els.effectiveSpeed.setCustomValidity('');
  document.querySelectorAll('.speed').forEach((item) => {
    item.classList.toggle('active', Number(item.dataset.speed) === speed);
  });
  showSpeedError('');
  if (persist) savePlaybackState();
}

function selectCustomSpeed({ persist = true } = {}) {
  state.speedMode = 'custom';
  document.querySelectorAll('.speed').forEach((item) => {
    item.classList.toggle('active', item.dataset.speed === 'custom');
  });
  applyCustomSpeed({ persist });
}

function updateCustomSpeed() {
  selectCustomSpeed();
}

function applyCustomSpeed({ persist = true } = {}) {
  const result = validateTimingSpeeds(els.characterSpeed.value, els.effectiveSpeed.value);
  const message = result.message;
  els.characterSpeed.setCustomValidity(message);
  els.effectiveSpeed.setCustomValidity(message);
  showSpeedError(message);
  if (!result.valid) return false;

  state.characterSpeed = result.characterWpm;
  state.speed = result.effectiveWpm;
  if (persist) savePlaybackState();
  if (state.sessionActive) updatePlaybackStatus();
  return true;
}

function showSpeedError(message) {
  els.speedError.textContent = message;
  els.speedError.classList.toggle('hidden', !message);
}

function setDurationMinutes(minutes, { persist = true } = {}) {
  if (![5, 10, 15].includes(minutes)) return;

  const previousDurationMs = state.durationMs;
  const elapsedMs = state.sessionActive
    ? Math.max(0, previousDurationMs - remainingSessionMs())
    : 0;

  state.durationMs = minutes * 60 * 1000;
  els.minutes.value = String(minutes);

  if (state.playing) {
    state.remainingMs = Math.max(0, state.durationMs - elapsedMs);
    state.segmentStartedAt = performance.now();
    if (state.remainingMs <= 0) cancelWait();
  } else if (state.sessionActive) {
    state.remainingMs = Math.max(0, state.durationMs - elapsedMs);
  } else {
    state.remainingMs = state.durationMs;
  }

  updatePlaybackStatus();
  if (persist) savePlaybackState();
}

function setFrequency(frequency, { persist = true } = {}) {
  const min = Number(els.frequency.min);
  const max = Number(els.frequency.max);
  const step = Number(els.frequency.step) || 1;
  if (!Number.isFinite(frequency) || frequency < min || frequency > max) return;
  if ((frequency - min) % step !== 0) return;

  els.frequency.value = String(frequency);
  els.frequencyLabel.textContent = `${frequency} Hz`;
  if (state.oscillator) state.oscillator.frequency.value = frequency;
  if (persist) savePlaybackState();
}

function setCastSpeed(speed, { persist = true } = {}) {
  if (!SUPPORTED_SPEEDS_WPM.includes(speed)) return;
  els.castSpeed.value = String(speed);
  if (persist) savePlaybackState();
}

function setupCast() {
  const maybeInitialize = (isAvailable) => {
    if (!isAvailable || !window.cast?.framework || !window.chrome?.cast?.media) return;
    if (state.castReady) return;

    const context = cast.framework.CastContext.getInstance();
    context.setOptions({
      receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
      autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
    });

    const sessionEventType = cast.framework.CastContextEventType?.SESSION_STATE_CHANGED;
    if (sessionEventType) context.addEventListener(sessionEventType, updateCastSessionState);
    setupCastRemotePlayer();

    state.castReady = true;
    els.castPanel.classList.remove('hidden');
    setCastButtonsDisabled(false);
    updateCastSessionState();
  };

  window.addEventListener('morse-news-cast-ready', (event) => maybeInitialize(event.detail?.isAvailable));
  maybeInitialize(window.__morseNewsCastReady);
}

function setupCastRemotePlayer() {
  if (state.castRemoteController) return;
  if (!cast.framework.RemotePlayer || !cast.framework.RemotePlayerController) return;

  state.castRemotePlayer = new cast.framework.RemotePlayer();
  state.castRemoteController = new cast.framework.RemotePlayerController(state.castRemotePlayer);

  const eventType = cast.framework.RemotePlayerEventType?.ANY_CHANGE;
  if (eventType) state.castRemoteController.addEventListener(eventType, updateCastPlaybackControls);
  updateCastPlaybackControls();
}

async function castAllHeadlines(speedWpm) {
  if (!window.cast?.framework || !window.chrome?.cast?.media) return;

  const loadRunId = state.castLoadRunId + 1;
  state.castLoadRunId = loadRunId;
  setCastButtonsDisabled(true);
  setCastingSpeed(null);
  setCastPendingSpeed(speedWpm);
  els.progress.textContent = `Starting Cast at ${speedWpm} WPM…`;
  try {
    const metadataResponse = await fetch('/api/cast-audio', { cache: 'no-store' });
    if (!metadataResponse.ok) throw new Error(`HTTP ${metadataResponse.status}`);
    const manifest = await metadataResponse.json();
    const media = manifest.speeds?.find((entry) => entry.speedWpm === speedWpm);
    if (!media?.mediaUrl) throw new Error(`No ${speedWpm} WPM cast media`);

    const context = cast.framework.CastContext.getInstance();
    let session = context.getCurrentSession();
    if (!session) {
      session = await context.requestSession();
      els.progress.textContent = `Connecting Cast at ${speedWpm} WPM…`;
      await wait(CAST_NEW_SESSION_READY_DELAY_MS);
    }
    if (state.castLoadRunId !== loadRunId) return;

    await stopExistingCastMedia(context.getCurrentSession() || session);
    if (state.castLoadRunId !== loadRunId) return;

    const mediaInfo = new chrome.cast.media.MediaInfo(media.mediaUrl, media.contentType);
    mediaInfo.metadata = new chrome.cast.media.GenericMediaMetadata();
    mediaInfo.metadata.title = `Morse News - ${speedWpm} WPM`;
    mediaInfo.metadata.subtitle = `${manifest.headlineCount} headlines · ${manifest.frequencyHz} Hz`;
    mediaInfo.streamType = chrome.cast.media.StreamType.BUFFERED;
    mediaInfo.duration = Math.round(media.durationMs / 1000);

    const request = new chrome.cast.media.LoadRequest(mediaInfo);
    request.autoplay = true;
    request.currentTime = 0;
    request.customData = {
      mediaVersion: manifest.mediaVersion,
      speedWpm,
    };
    await loadCastMediaWithRetry(() => context.getCurrentSession() || session, request);
    if (state.castLoadRunId !== loadRunId) return;
    setCastPendingSpeed(null);
    setCastingSpeed(speedWpm);
    updateCastPlaybackControls();
    els.progress.textContent = `Casting latest headlines at ${speedWpm} WPM.`;
  } catch (error) {
    console.error(error);
    if (state.castLoadRunId !== loadRunId) return;
    setCastPendingSpeed(null);
    setCastingSpeed(null);
    els.progress.textContent = 'Could not start Cast playback.';
  } finally {
    if (state.castLoadRunId === loadRunId) setCastButtonsDisabled(false);
  }
}

async function loadCastMediaWithRetry(getSession, request, {
  attempts = CAST_LOAD_ATTEMPTS,
  retryDelayMs = CAST_LOAD_RETRY_DELAY_MS,
} = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const session = getSession();
      if (!session) throw new Error('No active Cast session');
      return await session.loadMedia(request);
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await wait(retryDelayMs);
    }
  }

  throw lastError;
}

async function stopExistingCastMedia(session) {
  const mediaSession = session?.getMediaSession?.();
  if (!mediaSession || !window.chrome?.cast?.media) return;

  const idleState = chrome.cast.media.PlayerState?.IDLE;
  if (idleState && mediaSession.playerState === idleState) return;

  els.progress.textContent = 'Stopping previous Cast playback…';
  try {
    await new Promise((resolve, reject) => {
      const request = chrome.cast.media.StopRequest ? new chrome.cast.media.StopRequest() : null;
      mediaSession.stop(request, resolve, reject);
    });
    await wait(350);
  } catch (error) {
    console.warn('Could not stop previous Cast media before loading new speed.', error);
  }
}

function toggleCastPause() {
  const player = state.castRemotePlayer;
  const controller = state.castRemoteController;
  if (!controller || !player?.isMediaLoaded || !player.canPause) return;

  els.pauseCast.disabled = true;
  els.progress.textContent = player.isPaused ? 'Resuming Cast playback…' : 'Pausing Cast playback…';
  try {
    controller.playOrPause();
  } catch (error) {
    console.error(error);
    els.progress.textContent = 'Could not change Cast playback.';
  } finally {
    window.setTimeout(updateCastPlaybackControls, 350);
  }
}

async function stopCasting() {
  state.castLoadRunId += 1;
  setCastPendingSpeed(null);
  setCastingSpeed(null);

  if (!window.cast?.framework) {
    els.progress.textContent = 'Cast stopped.';
    return;
  }

  const session = cast.framework.CastContext.getInstance().getCurrentSession();
  if (!session) {
    els.progress.textContent = 'Cast stopped.';
    return;
  }

  els.stopCast.disabled = true;
  try {
    await session.endSession(true);
    updateCastPlaybackControls();
    els.progress.textContent = 'Cast stopped.';
  } catch (error) {
    console.error(error);
    els.progress.textContent = 'Could not stop Cast playback.';
  } finally {
    els.stopCast.disabled = false;
  }
}

function updateCastSessionState() {
  if (!window.cast?.framework) return;
  const session = cast.framework.CastContext.getInstance().getCurrentSession();
  if (!session) {
    if (state.castPendingSpeed) {
      updateCastPlaybackControls();
      return;
    }
    state.castLoadRunId += 1;
    setCastPendingSpeed(null);
    setCastingSpeed(null);
  }
  updateCastPlaybackControls();
}

function setCastButtonsDisabled(disabled) {
  const isDisabled = disabled || !state.castReady || !navigator.onLine;
  els.castSpeed.disabled = isDisabled;
  els.startCast.disabled = isDisabled;
}

function setCastingSpeed(speedWpm) {
  state.castingSpeed = speedWpm;
  els.castStatus.textContent = speedWpm
    ? `Casting latest headlines at ${speedWpm} WPM.`
    : 'Not casting.';
  updateCastStopVisibility();
  updateCastPlaybackControls();
}

function setCastPendingSpeed(speedWpm) {
  state.castPendingSpeed = speedWpm;
  if (speedWpm) els.castStatus.textContent = `Connecting Cast at ${speedWpm} WPM.`;
  updateCastStopVisibility();
  updateCastPlaybackControls();
}

function updateCastPlaybackControls() {
  const player = state.castRemotePlayer;
  const hasCastMedia = Boolean(state.castingSpeed);
  const canPause = Boolean(hasCastMedia && player?.isMediaLoaded && player.canPause);

  els.pauseCast.classList.toggle('hidden', !hasCastMedia);
  els.pauseCast.disabled = !canPause;
  els.pauseCast.textContent = player?.isPaused ? 'Resume casting' : 'Pause casting';
}

function updateCastStopVisibility() {
  els.stopCast.classList.toggle('hidden', !state.castingSpeed && !state.castPendingSpeed);
}

function renderHeadlines(payload) {
  if (isCustomPlaylist()) {
    els.headlineCount.textContent = `${state.headlines.length} headlines from your feed`;
  } else {
    els.headlineCount.textContent = isOffline()
      ? `${state.headlines.length} headlines saved for offline practice`
      : `${state.headlines.length} headlines loaded`;
  }
  updateSnapshotControls();
  els.headlines.innerHTML = state.headlines.map((item, index) => `
    <li data-headline-index="${index}">
      <span class="headline-title">${escapeHtml(item.title)}</span>
      <small>
        ${escapeHtml(item.source)} · ${escapeHtml(item.category)}
        ${item.link ? ` · <a href="${escapeAttr(item.link)}" target="_blank" rel="noopener noreferrer">Link</a>` : ''}
      </small>
    </li>
  `).join('');
  updateHeadlineMarker();
}

function updateSnapshotControls() {
  if (!state.payload?.fetchedAt) return;
  els.backToNews.classList.toggle('hidden', !isCustomPlaylist());
  if (isCustomPlaylist()) {
    els.snapshotTime.textContent = `Your feed: ${state.payload.custom.title} · one-off playlist, not saved`;
    els.previous.disabled = true;
    els.next.disabled = true;
    els.refresh.classList.add('hidden');
    return;
  }

  const fetchedAt = new Date(state.payload.fetchedAt);
  const archive = state.payload.archive ?? {};
  const isCurrent = (archive.index ?? 0) === 0;
  const ageMs = Date.now() - fetchedAt.getTime();
  const isStale = isCurrent && ageMs >= STALE_MS;
  const ageText = isCurrent ? ` · ${formatAge(ageMs)} old` : '';
  const archiveText = archive.count > 1 ? ` · set ${(archive.index ?? 0) + 1} of ${archive.count}` : '';
  const offlineText = isOffline() ? 'Offline · ' : '';
  els.snapshotTime.textContent = `${offlineText}Updated ${formatSnapshotTime(fetchedAt)}${ageText}${archiveText}`;
  els.previous.disabled = !archive.hasPrevious;
  els.next.disabled = !archive.hasNext;
  const canRefresh = isCurrent && navigator.onLine && (isStale || state.servedOffline);
  els.refresh.classList.toggle('hidden', !canRefresh);
}

function isCustomPlaylist() {
  return Boolean(state.payload?.custom);
}

async function loadCustomFeedFromUrl(url) {
  showCustomFeedStatus('Loading feed…');
  try {
    const xml = await fetchFeedXml(url);
    useCustomFeed(parseFeed(xml));
    try {
      localStorage.setItem(CUSTOM_FEED_URL_STORAGE_KEY, url);
    } catch {
      // Remembering the address is only a convenience.
    }
  } catch (error) {
    console.warn('Could not load custom feed', error);
    showCustomFeedStatus(error.message, { error: true });
  }
}

function useCustomFeedXml(xml, sourceName) {
  if (!xml.trim()) {
    showCustomFeedStatus('Paste the feed XML first.', { error: true });
    return;
  }
  try {
    useCustomFeed(parseFeed(xml));
  } catch (error) {
    console.warn(`Could not read ${sourceName}`, error);
    showCustomFeedStatus(error.message, { error: true });
  }
}

function useCustomFeed(feed) {
  const headlines = feed.items
    .filter((item) => sanitizedHasText(item.title))
    .map((item) => ({ title: item.title, source: feed.title, category: 'your feed', link: item.link }));
  if (headlines.length === 0) {
    showCustomFeedStatus('None of the feed titles use letters Morse News can send (A-Z, digits, punctuation).', { error: true });
    return;
  }

  stopPracticeForHeadlineSetBrowse();
  if (state.sessionActive && !state.playing && !state.pausedPlaybackView) stopPracticeForHeadlineSetChange();
  state.headlines = headlines;
  state.payload = {
    fetchedAt: new Date().toISOString(),
    headlines,
    archive: { index: 0, count: 1, hasPrevious: false, hasNext: false },
    custom: { title: feed.title },
  };
  state.servedOffline = false;
  state.lastCompletedHeadlineIndex = -1;
  state.currentHeadlineIndex = 0;
  renderHeadlines(state.payload);
  showCustomFeedStatus(`Loaded ${headlines.length} headlines from ${feed.title}. Start practice to play them.`);
  els.headlines.closest('.panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function sanitizedHasText(title) {
  return /[A-Z0-9]/.test(sanitize(title));
}

function showCustomFeedStatus(message, { error = false } = {}) {
  els.customFeedStatus.textContent = message;
  els.customFeedStatus.classList.toggle('error', error);
}

function restoreCustomFeedUrl() {
  try {
    els.customFeedUrl.value = localStorage.getItem(CUSTOM_FEED_URL_STORAGE_KEY) ?? '';
  } catch {
    // Storage can be unavailable in private windows.
  }
}

function isOffline() {
  return !navigator.onLine || state.servedOffline;
}

function updateConnectivity() {
  updateSnapshotControls();
  setCastButtonsDisabled(Boolean(state.castPendingSpeed));
}

async function startPractice() {
  if (state.headlines.length === 0) return;
  if (state.speedMode === 'custom' && !applyCustomSpeed()) {
    els.characterSpeed.reportValidity();
    return;
  }

  state.pausedPlaybackView = null;
  if (state.sessionActive) {
    state.remainingMs = state.durationMs;
    state.startedAt = 0;
    state.segmentStartedAt = 0;
    state.playing = false;
    state.playbackRunId += 1;
    cancelWait();
    setTone(false);
  } else {
    state.remainingMs = state.durationMs;
    state.currentHeadlineIndex = nextHeadlineIndex();
    state.sessionActive = true;
  }

  state.currentUnitIndex = 0;
  state.lastSentUnitIndex = -1;
  updateHeadlineMarker();
  await startPlayback({ delayMs: START_DELAY_MS, message: 'Starting this headline in 2 seconds…' });
}

async function togglePauseResume() {
  if (state.playing) {
    pausePractice();
    return;
  }

  if (state.sessionActive) {
    restorePausedPlaybackView();
    await startPlayback({ delayMs: START_DELAY_MS, message: 'Resuming in 2 seconds…' });
  }
}

async function startPlayback({ delayMs = 0, message = '' } = {}) {
  if (state.playing || !state.sessionActive || state.headlines.length === 0) return;

  state.playing = true;
  state.segmentStartedAt = performance.now();
  if (!state.startedAt) state.startedAt = state.segmentStartedAt;
  state.playbackRunId += 1;
  const runId = state.playbackRunId;
  els.start.disabled = false;
  els.stop.disabled = false;
  els.stop.textContent = 'Stop';
  try {
    await ensureAudio();
  } catch (error) {
    console.error(error);
    state.playing = false;
    state.playbackRunId += 1;
    els.start.disabled = false;
    els.stop.disabled = true;
    els.stop.textContent = 'Stop';
    els.progress.textContent = 'Could not start audio in this browser.';
    return;
  }

  if (delayMs > 0) {
    setTone(false);
    els.progress.textContent = message;
    await wait(delayMs);
  }

  if (!state.playing || runId !== state.playbackRunId) return;
  state.segmentStartedAt = performance.now();
  playLoop(runId);
}

function pausePractice({ message = 'Paused. Resume repeats the last character.' } = {}) {
  state.remainingMs = remainingSessionMs();
  if (state.lastSentUnitIndex >= 0) state.currentUnitIndex = state.lastSentUnitIndex;
  state.playing = false;
  state.playbackRunId += 1;
  cancelWait();
  setTone(false);
  suspendAudioWhenIdle();
  els.start.disabled = false;
  els.stop.disabled = false;
  els.stop.textContent = 'Resume';
  els.progress.textContent = message;
}

function finishPractice(message) {
  state.playing = false;
  state.sessionActive = false;
  state.loopRunning = false;
  state.pausedPlaybackView = null;
  state.startedAt = 0;
  state.segmentStartedAt = 0;
  state.remainingMs = state.durationMs;
  cancelWait();
  setTone(false);
  suspendAudioWhenIdle();
  els.start.disabled = false;
  els.stop.disabled = true;
  els.stop.textContent = 'Stop';
  els.progress.textContent = message;
}

function stopPracticeForHeadlineSetChange() {
  state.playing = false;
  state.sessionActive = false;
  state.loopRunning = false;
  state.pausedPlaybackView = null;
  state.startedAt = 0;
  state.segmentStartedAt = 0;
  state.currentUnitIndex = 0;
  state.lastSentUnitIndex = -1;
  state.remainingMs = state.durationMs;
  state.playbackRunId += 1;
  cancelWait();
  setTone(false);
  suspendAudioWhenIdle();
  els.start.disabled = false;
  els.stop.disabled = true;
  els.stop.textContent = 'Stop';
  els.progress.textContent = 'Pick a speed and start a session.';
}

function stopPracticeForHeadlineSetBrowse() {
  if (!state.playing || !state.sessionActive || state.pausedPlaybackView) return;

  state.pausedPlaybackView = {
    headlines: state.headlines,
    payload: state.payload,
    historyIndex: state.historyIndex,
  };
  pausePractice({ message: 'Paused while browsing another headline set. Resume returns to the active playback set.' });
}

function restorePausedPlaybackView() {
  if (!state.pausedPlaybackView) return;

  state.headlines = state.pausedPlaybackView.headlines;
  state.payload = state.pausedPlaybackView.payload;
  state.historyIndex = state.pausedPlaybackView.historyIndex;
  state.pausedPlaybackView = null;
  renderHeadlines(state.payload);
  scrollActiveHeadlineIntoView();
}

function scrollActiveHeadlineIntoView() {
  els.headlines.querySelector('li.next-headline')?.scrollIntoView({
    block: 'nearest',
    behavior: 'smooth',
  });
}

async function ensureAudio() {
  clearTimeout(state.audioSuspendTimer);
  if (!state.audio) {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) {
      els.progress.textContent = 'This browser does not support Web Audio.';
      throw new Error('Web Audio is not supported');
    }
    state.audio = new AudioCtor();
    state.oscillator = state.audio.createOscillator();
    state.gain = state.audio.createGain();
    state.oscillator.type = 'sine';
    state.oscillator.frequency.value = Number(els.frequency.value);
    state.gain.gain.value = 0;
    state.oscillator.connect(state.gain).connect(state.audio.destination);
  }
  if (state.audio.state !== 'running') await state.audio.resume();
  if (state.audio.state !== 'running') throw new Error(`Audio context is ${state.audio.state}`);
  if (!state.oscillatorStarted) {
    state.oscillator.start();
    state.oscillatorStarted = true;
  }
}

async function playLoop(runId) {
  state.loopRunning = true;

  while (state.playing && runId === state.playbackRunId && remainingSessionMs() > 0) {
    const item = state.headlines[state.currentHeadlineIndex % state.headlines.length];
    updateHeadlineMarker();
    const completed = await playHeadline(item.title, runId);
    if (!completed) break;
    state.lastCompletedHeadlineIndex = state.currentHeadlineIndex % state.headlines.length;
    savePlaybackState();
    state.currentHeadlineIndex += 1;
    state.currentUnitIndex = 0;
    state.lastSentUnitIndex = -1;
    updateHeadlineMarker();
  }

  if (state.playing) {
    finishPractice('Session complete.');
    return;
  }

  state.loopRunning = false;
}

async function playHeadline(title, runId) {
  for (let unitIndex = state.currentUnitIndex; ; unitIndex += 1) {
    const units = unitsForHeadline(title, state.speed, state.characterSpeed);
    if (unitIndex >= units.length) break;
    const unit = units[unitIndex];
    if (!state.playing || runId !== state.playbackRunId) return false;
    state.currentUnitIndex = unitIndex;
    if (unit.repeatable) state.lastSentUnitIndex = unitIndex;

    for (const event of unit.events) {
      if (!state.playing || runId !== state.playbackRunId) return false;
      setTone(event.on);
      updatePlaybackStatus();
      await wait(event.ms);
    }
  }
  return true;
}

function setTone(on) {
  if (!state.gain || !state.audio) return;
  const t = state.audio.currentTime;
  state.gain.gain.cancelScheduledValues(t);
  state.gain.gain.setTargetAtTime(on ? TONE_ON_GAIN : 0, t, 0.004);
}

// A running oscillator is never perfectly silent on every device, so stop the
// audio context entirely while practice isn't playing.
function suspendAudioWhenIdle() {
  clearTimeout(state.audioSuspendTimer);
  state.audioSuspendTimer = setTimeout(() => {
    if (state.playing || state.audio?.state !== 'running') return;
    state.audio.suspend().catch((error) => console.warn('Could not suspend audio', error));
  }, AUDIO_SUSPEND_DELAY_MS);
}

function wait(ms) {
  return new Promise((resolve) => {
    state.waitResolve = resolve;
    state.timeout = setTimeout(() => {
      state.timeout = null;
      state.waitResolve = null;
      resolve();
    }, ms);
  });
}

function cancelWait() {
  clearTimeout(state.timeout);
  state.timeout = null;
  const resolve = state.waitResolve;
  state.waitResolve = null;
  if (resolve) resolve();
}

function remainingSessionMs() {
  if (!state.playing) return state.remainingMs;
  return Math.max(0, state.remainingMs - (performance.now() - state.segmentStartedAt));
}

function updatePlaybackStatus() {
  const remainingMs = remainingSessionMs();
  const elapsed = Math.max(0, state.durationMs - remainingMs);
  const duration = Math.max(1, state.durationMs);
  const speedText = state.characterSpeed === state.speed
    ? `${state.speed} WPM`
    : `${state.characterSpeed} character / ${state.speed} effective WPM`;
  els.progress.textContent = `${speedText} · ${Math.max(0, Math.ceil(remainingMs / 60000))} min left`;
  els.meter.style.width = `${Math.min(100, (elapsed / duration) * 100)}%`;
}

function nextHeadlineIndex() {
  return computeNextHeadlineIndex(state.lastCompletedHeadlineIndex, state.headlines.length);
}

function updateHeadlineMarker() {
  if (state.headlines.length === 0) return;
  const activeIndex = state.sessionActive
    ? state.currentHeadlineIndex % state.headlines.length
    : nextHeadlineIndex();

  els.headlines.querySelectorAll('li').forEach((item) => {
    const itemIndex = Number(item.dataset.headlineIndex);
    const isActive = Number.isFinite(activeIndex) && itemIndex === activeIndex;
    item.classList.toggle('next-headline', isActive);
    if (isActive) item.setAttribute('aria-current', 'true');
    else item.removeAttribute('aria-current');
  });
}

function restorePlaybackPreferences() {
  const saved = readPlaybackState();
  const savedEffectiveSpeed = Number(saved?.effectiveSpeedWpm ?? saved?.speed) || state.speed;
  const savedCharacterSpeed = Number(saved?.characterSpeedWpm);
  if (saved?.speedMode === 'custom' && validateTimingSpeeds(savedCharacterSpeed, savedEffectiveSpeed).valid) {
    els.characterSpeed.value = String(savedCharacterSpeed);
    els.effectiveSpeed.value = String(savedEffectiveSpeed);
    selectCustomSpeed({ persist: false });
  } else {
    setSpeed(savedEffectiveSpeed, { persist: false });
  }
  setDurationMinutes(Number(saved?.durationMinutes) || Math.round(state.durationMs / 60000), { persist: false });
  setFrequency(Number(saved?.frequencyHz) || Number(els.frequency.value), { persist: false });
  setCastSpeed(Number(saved?.castSpeedWpm) || Number(els.castSpeed.value), { persist: false });
}

function restorePlaybackProgress() {
  state.lastCompletedHeadlineIndex = -1;
  if (state.headlines.length === 0) return;

  const saved = readPlaybackState();
  if (!saved) return;

  const completedIndex = resolveCompletedHeadlineIndex(saved, state.headlines, state.payload?.fetchedAt);
  if (completedIndex < 0) return;

  state.lastCompletedHeadlineIndex = completedIndex;
  state.currentHeadlineIndex = nextHeadlineIndex();
}

function savePlaybackState() {
  const completedHeadline = state.headlines[state.lastCompletedHeadlineIndex];
  const now = Date.now();
  const previous = readPlaybackState() ?? {};
  const setProgress = pruneSetProgress(previous.setProgress, now);
  const isCustom = isCustomPlaylist();
  if (!isCustom && state.headlines.length > 0 && state.payload?.fetchedAt) {
    setProgress[headlineSetKey(state.headlines, state.payload.fetchedAt)] = {
      fetchedAt: state.payload.fetchedAt,
      lastCompletedHeadlineIndex: state.lastCompletedHeadlineIndex,
      lastCompletedHeadlineKey: completedHeadline ? headlineKey(completedHeadline) : '',
      updatedAt: now,
    };
  }

  const playbackState = {
    version: 2,
    speed: state.speed,
    speedMode: state.speedMode,
    characterSpeedWpm: state.characterSpeed,
    effectiveSpeedWpm: state.speed,
    durationMinutes: Math.round(state.durationMs / 60000),
    frequencyHz: Number(els.frequency.value),
    castSpeedWpm: Number(els.castSpeed.value),
    // A custom feed is a one-off playlist: keep the news progress fields as they were.
    fetchedAt: isCustom ? previous.fetchedAt ?? '' : state.payload?.fetchedAt ?? '',
    lastCompletedHeadlineIndex: isCustom ? previous.lastCompletedHeadlineIndex ?? -1 : state.lastCompletedHeadlineIndex,
    lastCompletedHeadlineKey: isCustom ? previous.lastCompletedHeadlineKey ?? '' : (completedHeadline ? headlineKey(completedHeadline) : ''),
    setProgress,
    updatedAt: now,
  };

  const {
    setProgress: _setProgress,
    ...cookieState
  } = playbackState;
  const encoded = encodeURIComponent(JSON.stringify(cookieState));
  document.cookie = `${PLAYBACK_STATE_COOKIE}=${encoded}; max-age=${PLAYBACK_STATE_MAX_AGE_SECONDS}; path=/; SameSite=Lax`;

  try {
    localStorage.setItem(PLAYBACK_STATE_STORAGE_KEY, JSON.stringify(playbackState));
  } catch (error) {
    console.warn('Could not save Morse playback state to localStorage', error);
  }
}

function readPlaybackState() {
  const fromCookie = readPlaybackStateCookie();
  const fromStorage = readPlaybackStateStorage();

  if (!fromCookie) return fromStorage;
  if (!fromStorage) return fromCookie;

  const newer = Number(fromStorage.updatedAt || 0) > Number(fromCookie.updatedAt || 0)
    ? fromStorage
    : fromCookie;
  const older = newer === fromStorage ? fromCookie : fromStorage;

  return {
    ...older,
    ...newer,
    setProgress: {
      ...(older.setProgress ?? {}),
      ...(newer.setProgress ?? {}),
    },
  };
}

function pruneSetProgress(setProgress, now = Date.now()) {
  const fresh = {};
  if (!setProgress || typeof setProgress !== 'object') return fresh;

  for (const [key, progress] of Object.entries(setProgress)) {
    const updatedAt = Number(progress?.updatedAt || 0);
    if (updatedAt > 0 && now - updatedAt <= PLAYBACK_PROGRESS_TTL_MS) {
      fresh[key] = progress;
    }
  }

  return fresh;
}

function readPlaybackStateCookie() {
  const prefix = `${PLAYBACK_STATE_COOKIE}=`;
  const cookie = document.cookie
    .split('; ')
    .find((item) => item.startsWith(prefix));
  if (!cookie) return null;

  try {
    return JSON.parse(decodeURIComponent(cookie.slice(prefix.length)));
  } catch (error) {
    console.warn('Could not read Morse playback state cookie', error);
    return null;
  }
}

function readPlaybackStateStorage() {
  try {
    const value = localStorage.getItem(PLAYBACK_STATE_STORAGE_KEY);
    return value ? JSON.parse(value) : null;
  } catch (error) {
    console.warn('Could not read Morse playback state from localStorage', error);
    return null;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[char]));
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function formatSnapshotTime(date) {
  return date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function formatAge(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours < 24) return remainingMinutes ? `${hours} hr ${remainingMinutes} min` : `${hours} hr`;
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return remainingHours ? `${days} day ${remainingHours} hr` : `${days} day`;
}
