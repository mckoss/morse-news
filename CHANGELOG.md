# Changelog

Morse News follows [semantic versioning](https://semver.org/): the minor
version goes up for new features, the patch version for fixes. The version
shows next to the title and at the bottom of the home page. Entries describe
what you can see and hear, not internal changes. The newest version is first;
the About page in the app shows this list.

## 1.9.0
- New About page with this list of what's new, opened from the bottom of the
  home page. It links to the blog post about how Morse News was made.
- The bottom of the home page shows the version and a "Check for updates"
  button that picks up a new version right away.
- The version number always shows all three parts (1.9.0, never 1.9).

## 1.8.1
- No more faint tone between and after Morse playback. On some phones a very
  quiet steady tone could be heard whenever nothing was playing.

## 1.8.0
- Practice from your own feed: enter any RSS or Atom news feed, for example
  news in your own language, and your browser builds a one-off playlist from
  its headlines. Nothing is sent to or saved on the Morse News server. If a
  site won't let the page read its feed, paste the feed or choose a saved
  feed file instead.
- Accented letters are sent as their plain letters ("città" is sent as
  CITTA), so headlines in other languages no longer lose letters.

## 1.7.2
- Slower speeds now play at the speed they say. Before, the gaps between
  letters and words were too short, so every speed slower than the character
  speed played too fast: 5 WPM actually sent at about 9 WPM. 20 WPM and
  faster were already right.

## 1.7.1
- More reliable offline history: a week of headlines is saved correctly
  even when the app is opened twice in quick succession.

## 1.7.0
- An "Install app" button on the home page. On Android and in desktop Chrome
  or Edge it opens the install dialog; on iPhone and iPad it shows how to add
  Morse News to the home screen.

## 1.6.0
- The last 7 days of headlines are saved on your device, so Previous works
  offline too.

## 1.5.0
- Morse News is now an installable app that works offline. Once it has loaded
  headlines, it keeps working without a connection, and shows when it is
  using saved headlines.
- The Morse code reference page also works offline.

## 1.4.0
- The Morse code reference page plays at the tone you chose on the home page.
- Very short headlines, like show titles ("Morning News Brief"), are skipped.

## 1.3.0
- Custom practice speeds: choose the character speed and the overall
  (effective) speed separately.
- A Morse code reference page: every letter, number, and punctuation mark
  Morse News sends, with its code. Tap a character to hear it.
