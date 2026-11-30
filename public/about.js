import { pageVersion } from './pwa.js';

// The About dialog: what Morse News is, and every version's changes from
// CHANGELOG.md (served as /changelog.json), newest first.
export function setupAbout({ openButton, dialog }) {
  if (!openButton || !dialog) return;
  const list = dialog.querySelector('#about-changelog');
  let loaded = false;

  openButton.addEventListener('click', async () => {
    dialog.showModal();
    if (loaded) return;
    try {
      const response = await fetch('/changelog.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      list.innerHTML = renderChangelog((await response.json()).versions, pageVersion());
      loaded = true;
    } catch (error) {
      console.warn('Could not load the changelog', error);
      list.innerHTML = '<p class="muted">Could not load what\'s new. Try again when you\'re online.</p>';
    }
  });
  dialog.querySelector('[data-close]')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}

export function renderChangelog(versions, currentVersion) {
  return versions.map(({ version, notes }) => {
    const isCurrent = version === currentVersion;
    return `
      <section class="about-version${isCurrent ? ' current' : ''}">
        <h4>v${escapeHtml(version)}${isCurrent ? ' <span>you have this</span>' : ''}</h4>
        <ul>${notes.map((note) => `<li>${escapeHtml(note)}</li>`).join('')}</ul>
      </section>`;
  }).join('');
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
