// Reads an RSS or Atom feed in the browser and turns its item titles into a
// one-off practice playlist. Nothing here talks to the Morse News server.

export const MAX_CUSTOM_HEADLINES = 50;

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '...', ndash: '-', mdash: '-', lsquo: "'", rsquo: "'", ldquo: '"', rdquo: '"',
  laquo: '"', raquo: '"',
  agrave: 'à', aacute: 'á', acirc: 'â', auml: 'ä', atilde: 'ã',
  egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë',
  igrave: 'ì', iacute: 'í', icirc: 'î', iuml: 'ï',
  ograve: 'ò', oacute: 'ó', ocirc: 'ô', ouml: 'ö', otilde: 'õ',
  ugrave: 'ù', uacute: 'ú', ucirc: 'û', uuml: 'ü',
  ccedil: 'ç', ntilde: 'ñ', szlig: 'ß',
  Agrave: 'À', Eacute: 'É', Egrave: 'È', Ccedil: 'Ç', Ntilde: 'Ñ',
};

export class FeedReadError extends Error {
  constructor(message, { blocked = false } = {}) {
    super(message);
    this.name = 'FeedReadError';
    this.blocked = blocked;
  }
}

export function parseFeed(xml) {
  const text = String(xml ?? '').replace(/<!--[\s\S]*?-->/g, '');
  const blocks = matchBlocks(text, 'item');
  const entries = blocks.length > 0 ? blocks : matchBlocks(text, 'entry');
  if (entries.length === 0) {
    throw new FeedReadError('That does not look like an RSS or Atom feed: no items were found.');
  }

  const firstEntryAt = text.search(/<(item|entry)\b/i);
  const feedTitle = cleanText(firstTagValue(text.slice(0, firstEntryAt), 'title')) || 'Custom feed';
  const seen = new Set();
  const items = [];

  for (const block of entries) {
    const title = cleanText(firstTagValue(block, 'title'));
    const key = title.toLowerCase();
    if (!title || seen.has(key)) continue;
    seen.add(key);
    items.push({ title, link: itemLink(block) });
    if (items.length >= MAX_CUSTOM_HEADLINES) break;
  }

  if (items.length === 0) {
    throw new FeedReadError('The feed has items, but none of them have titles.');
  }
  return { title: feedTitle, items };
}

export async function fetchFeedXml(url, fetchImpl = fetch) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new FeedReadError('Enter a full feed address starting with https://');
  }
  if (!/^https?:$/.test(parsed.protocol)) {
    throw new FeedReadError('Enter a full feed address starting with https://');
  }

  let response;
  try {
    response = await fetchImpl(parsed.href, { cache: 'no-store', credentials: 'omit', mode: 'cors' });
  } catch {
    throw new FeedReadError(
      'This site does not let other web pages read its feed directly. Open the feed in a new tab, copy all of it, and paste it below, or save it and choose the file.',
      { blocked: true },
    );
  }
  if (!response.ok) throw new FeedReadError(`The feed site answered with an error (HTTP ${response.status}).`);
  return response.text();
}

function matchBlocks(text, tagName) {
  return [...text.matchAll(new RegExp(`<${tagName}\\b[\\s\\S]*?<\\/${tagName}>`, 'gi'))].map((match) => match[0]);
}

function firstTagValue(block, tagName) {
  return block.match(new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i'))?.[1] ?? '';
}

function itemLink(block) {
  const rssLink = cleanText(firstTagValue(block, 'link'));
  if (/^https?:\/\//i.test(rssLink)) return rssLink;

  const atomLinks = [...block.matchAll(/<link\b([^>]*)\/?>/gi)].map((match) => match[1]);
  const preferred = atomLinks.find((attrs) => !/\brel=/i.test(attrs) || /\brel=["']alternate["']/i.test(attrs));
  const href = preferred?.match(/\bhref=["']([^"']+)["']/i)?.[1] ?? '';
  const decoded = decodeEntities(href);
  return /^https?:\/\//i.test(decoded) ? decoded : '';
}

function cleanText(value) {
  const unwrapped = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  // Titles are sometimes HTML-escaped twice; decode, drop any tags, decode again.
  return decodeEntities(decodeEntities(unwrapped).replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeEntities(value) {
  return value
    .replace(/&#(\d+);/g, (_match, code) => safeCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => safeCodePoint(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (match, name) => NAMED_ENTITIES[name] ?? match);
}

function safeCodePoint(code) {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
}
