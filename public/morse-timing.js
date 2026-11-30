export const MORSE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..',
  J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.',
  S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...',
  8: '---..', 9: '----.', '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--',
  '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-',
  '+': '.-.-.', '-': '-....-', '_': '..--.-', '"': '.-..-.', '$': '...-..-', '@': '.--.-.',
};

export const END_OF_MESSAGE_PROSIGN = '.-.-.'; // AR
export const MESSAGE_GAP_MS = 5000;
export const FARNSWORTH_CHARACTER_WPM = 20;
export const MORSE_REFERENCE_GROUPS = [
  {
    heading: 'Letters',
    characters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
  },
  {
    heading: 'Numbers',
    characters: '0123456789'.split(''),
  },
  {
    heading: 'Punctuation',
    characters: ['.', ',', '?', "'", '!', '/', ':', ';', '=', '+', '-', '"', '@', '(', ')'],
  },
];

export function unitsForHeadline(text, effectiveWpm, characterWpm) {
  return [
    ...unitsForText(text, effectiveWpm, characterWpm),
    ...unitsForProsign(END_OF_MESSAGE_PROSIGN, effectiveWpm, characterWpm),
    { repeatable: false, events: [{ on: false, ms: MESSAGE_GAP_MS }] },
  ];
}

export function unitsForText(text, effectiveWpm, characterWpm) {
  const { charUnit, spacingUnit } = timingUnits(effectiveWpm, characterWpm);
  const units = [];
  const words = sanitize(text).split(/\s+/).filter(Boolean);

  words.forEach((word, wordIndex) => {
    [...word].forEach((char, charIndex) => {
      const code = MORSE[char];
      if (!code) return;
      const events = [];
      [...code].forEach((symbol, symbolIndex) => {
        events.push({ on: true, ms: symbol === '.' ? charUnit : charUnit * 3 });
        if (symbolIndex < code.length - 1) events.push({ on: false, ms: charUnit });
      });
      units.push({ repeatable: true, events });
      if (charIndex < word.length - 1) units.push({ repeatable: false, events: [{ on: false, ms: spacingUnit * 3 }] });
    });
    if (wordIndex < words.length - 1) units.push({ repeatable: false, events: [{ on: false, ms: spacingUnit * 7 }] });
  });
  units.push({ repeatable: false, events: [{ on: false, ms: spacingUnit * 10 }] });
  return units;
}

export function unitsForProsign(code, effectiveWpm, characterWpm) {
  const { charUnit, spacingUnit } = timingUnits(effectiveWpm, characterWpm);
  const units = [{ repeatable: false, events: [{ on: false, ms: spacingUnit * 7 }] }];
  const events = [];

  [...code].forEach((symbol, symbolIndex) => {
    events.push({ on: true, ms: symbol === '.' ? charUnit : charUnit * 3 });
    if (symbolIndex < code.length - 1) events.push({ on: false, ms: charUnit });
  });
  units.push({ repeatable: true, events });

  return units;
}

export function validateTimingSpeeds(characterWpm, effectiveWpm) {
  const character = Number(characterWpm);
  const effective = Number(effectiveWpm);
  if (!Number.isFinite(character) || character <= 0 || !Number.isFinite(effective) || effective <= 0) {
    return { valid: false, message: 'Enter positive character and effective speeds.' };
  }
  if (character < effective) {
    return { valid: false, message: 'Character speed must be greater than or equal to effective speed.' };
  }
  return { valid: true, characterWpm: character, effectiveWpm: effective, message: '' };
}

export function timingUnits(effectiveWpm, requestedCharacterWpm) {
  // Farnsworth below 20 WPM: characters stay at 20 WPM while spacing stretches.
  // Above 20 WPM, send true faster code with matching character and spacing timing.
  // The standard word PARIS is 50 units: 31 inside characters (sent at character
  // speed) and 19 in the gaps between characters and words. The gaps stretch so
  // the whole word takes 60000 / effectiveWpm ms (ARRL Farnsworth timing).
  const safeWpm = Math.max(1, Number(effectiveWpm) || FARNSWORTH_CHARACTER_WPM);
  const defaultCharacterWpm = Math.max(FARNSWORTH_CHARACTER_WPM, safeWpm);
  const characterWpm = Math.max(safeWpm, Number(requestedCharacterWpm) || defaultCharacterWpm);
  const charUnit = 1200 / characterWpm;
  return {
    charUnit,
    spacingUnit: (60000 / safeWpm - 31 * charUnit) / 19,
  };
}

// Letters that Unicode normalization does not split into base letter + accent.
const LETTER_FALLBACKS = new Map([
  ['\u00df', 'SS'], ['\u00c6', 'AE'], ['\u00e6', 'AE'], ['\u0152', 'OE'], ['\u0153', 'OE'],
  ['\u00d8', 'O'], ['\u00f8', 'O'], ['\u0141', 'L'], ['\u0142', 'L'], ['\u0110', 'D'],
  ['\u0111', 'D'], ['\u00de', 'TH'], ['\u00fe', 'TH'],
]);

export function sanitize(text) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u00df\u00c6\u00e6\u0152\u0153\u00d8\u00f8\u0141\u0142\u0110\u0111\u00de\u00fe]/g, (letter) => LETTER_FALLBACKS.get(letter))
    .replace(/[\u2018\u2019\u201a\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u00ab\u00bb]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .toUpperCase()
    .replace(/&/g, ' AND ')
    .replace(/[^A-Z0-9.,?'!/:;=+\-"@$()\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
