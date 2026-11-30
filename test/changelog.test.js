import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseChangelog, readChangelog } from '../src/changelog.js';
import { renderChangelog } from '../public/about.js';

test('parseChangelog reads versions, notes, and wrapped lines', () => {
  const versions = parseChangelog(`# Changelog

Intro text is ignored.

## 2.1.0
- First note that wraps
  onto a second line.
- Second note.

## 2.0.1
- Fix.
`);
  assert.deepEqual(versions, [
    { version: '2.1.0', notes: ['First note that wraps onto a second line.', 'Second note.'] },
    { version: '2.0.1', notes: ['Fix.'] },
  ]);
});

test('CHANGELOG.md starts with the package version and lists versions newest first', async () => {
  const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const versions = readChangelog(new URL('../CHANGELOG.md', import.meta.url));

  assert.equal(versions[0].version, packageJson.version, 'add a CHANGELOG.md entry for the new version');
  for (const { version, notes } of versions) {
    assert.match(version, /^\d+\.\d+\.\d+$/);
    assert.ok(notes.length > 0, `${version} has notes`);
  }
  const numeric = versions.map(({ version }) => version.split('.').map(Number));
  for (let i = 1; i < numeric.length; i += 1) {
    const [a, b] = [numeric[i - 1], numeric[i]];
    const newer = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    assert.ok(newer > 0, `${versions[i - 1].version} is listed before ${versions[i].version}`);
  }
});

test('renderChangelog marks the current version and escapes notes', () => {
  const html = renderChangelog([
    { version: '1.1.0', notes: ['Use <b> & "quotes"'] },
    { version: '1.0.0', notes: ['First'] },
  ], '1.1.0');

  assert.match(html, /v1\.1\.0 <span>you have this<\/span>/);
  assert.doesNotMatch(html, /v1\.0\.0 <span>/);
  assert.match(html, /Use &lt;b&gt; &amp; &quot;quotes&quot;/);
});
