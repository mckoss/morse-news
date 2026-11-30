import test from 'node:test';
import assert from 'node:assert/strict';
import { FeedReadError, MAX_CUSTOM_HEADLINES, fetchFeedXml, parseFeed } from '../public/custom-feed.js';

test('parseFeed reads RSS titles, links, CDATA, and entities', () => {
  const feed = parseFeed(`<?xml version="1.0"?>
    <rss><channel><title>ANSA &amp; Notizie</title>
      <!-- <item><title>commented out</title></item> -->
      <item><title><![CDATA[Perché l'Italia vince]]></title><link>https://example.it/a</link></item>
      <item><title>Citt&#224; e &quot;mercati&quot; &amp;#39;oggi&amp;#39;</title><link>https://example.it/b</link></item>
      <item><title>Perché l'Italia vince</title></item>
      <item><title>   </title></item>
    </channel></rss>`);

  assert.equal(feed.title, 'ANSA & Notizie');
  assert.deepEqual(feed.items, [
    { title: "Perché l'Italia vince", link: 'https://example.it/a' },
    { title: 'Città e "mercati" \'oggi\'', link: 'https://example.it/b' },
  ]);
});

test('parseFeed reads Atom entries and alternate links', () => {
  const feed = parseFeed(`<feed xmlns="http://www.w3.org/2005/Atom"><title type="text">Atom News</title>
    <entry><title type="html">&lt;b&gt;Bold&lt;/b&gt; headline here</title>
      <link rel="self" href="https://example.com/self"/><link rel="alternate" href="https://example.com/story"/></entry>
  </feed>`);

  assert.equal(feed.title, 'Atom News');
  assert.deepEqual(feed.items, [{ title: 'Bold headline here', link: 'https://example.com/story' }]);
});

test('parseFeed caps the playlist and rejects non-feeds', () => {
  const items = Array.from({ length: MAX_CUSTOM_HEADLINES + 5 }, (_, i) => `<item><title>Story ${i}</title></item>`).join('');
  assert.equal(parseFeed(`<rss><channel>${items}</channel></rss>`).items.length, MAX_CUSTOM_HEADLINES);
  assert.throws(() => parseFeed('<html><body>Not a feed</body></html>'), FeedReadError);
  assert.equal(parseFeed('<rss><channel><item><title>No channel title</title></item></channel></rss>').title, 'Custom feed');
});

test('fetchFeedXml explains blocked feeds and bad addresses', async () => {
  await assert.rejects(fetchFeedXml('not a url'), /full feed address/);
  await assert.rejects(fetchFeedXml('ftp://example.com/feed'), /full feed address/);
  await assert.rejects(
    fetchFeedXml('https://example.com/feed', async () => { throw new TypeError('Failed to fetch'); }),
    (error) => error.blocked === true && /paste it below/.test(error.message),
  );
  await assert.rejects(
    fetchFeedXml('https://example.com/feed', async () => ({ ok: false, status: 404 })),
    /HTTP 404/,
  );
  assert.equal(
    await fetchFeedXml('https://example.com/feed', async () => ({ ok: true, text: async () => '<rss/>' })),
    '<rss/>',
  );
});
