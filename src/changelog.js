import { readFileSync } from 'node:fs';

// Parses CHANGELOG.md into [{ version, notes: [string] }], newest first.
// A "## x.y.z" heading starts a version; "- " starts a note; indented lines
// continue the previous note.
export function parseChangelog(markdown) {
  const versions = [];
  for (const line of markdown.split('\n')) {
    const heading = line.match(/^##\s+(\d+\.\d+\.\d+)\s*$/);
    const current = versions.at(-1);
    if (heading) {
      versions.push({ version: heading[1], notes: [] });
    } else if (current && line.startsWith('- ')) {
      current.notes.push(line.slice(2).trim());
    } else if (current?.notes.length && /^\s+\S/.test(line)) {
      current.notes[current.notes.length - 1] += ` ${line.trim()}`;
    }
  }
  return versions;
}

export function readChangelog(path) {
  return parseChangelog(readFileSync(path, 'utf8'));
}
