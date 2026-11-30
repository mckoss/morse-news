import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MORSE,
  MORSE_REFERENCE_GROUPS,
  sanitize,
  timingUnits,
  unitsForText,
  validateTimingSpeeds,
} from '../public/morse-timing.js';

test('timingUnits uses Farnsworth spacing below 20 WPM', () => {
  assert.equal(timingUnits(5).charUnit, 60);
  assert.ok(Math.abs(timingUnits(5).spacingUnit - 10140 / 19) < 1e-9);
  assert.ok(Math.abs(timingUnits(10).spacingUnit - 4140 / 19) < 1e-9);
  assert.deepEqual(timingUnits(20), { charUnit: 60, spacingUnit: 60 });
});

test('PARIS takes exactly one word time at every speed setting', () => {
  const settings = [[20, 5], [20, 7.5], [20, 10], [20, 15], [20, 20], [25, 5], [28, 12], [28, 14], [30, 30]];
  for (const [characterWpm, effectiveWpm] of settings) {
    const wordMs = msUntilCharacter(unitsForText('PARIS PARIS', effectiveWpm, characterWpm), 5);
    assert.ok(
      Math.abs(wordMs - 60000 / effectiveWpm) < 1e-6,
      `${characterWpm}/${effectiveWpm} WPM: PARIS took ${wordMs} ms, expected ${60000 / effectiveWpm} ms`,
    );
  }
});

function msUntilCharacter(units, characterIndex) {
  let ms = 0;
  let characters = 0;
  for (const unit of units) {
    if (unit.repeatable && characters++ === characterIndex) return ms;
    for (const event of unit.events) ms += event.ms;
  }
  throw new Error(`character ${characterIndex} not found`);
}

test('timingUnits sends true faster code above 20 WPM', () => {
  assert.deepEqual(timingUnits(25), { charUnit: 48, spacingUnit: 48 });
  assert.deepEqual(timingUnits(30), { charUnit: 40, spacingUnit: 40 });
});

test('unitsForText shortens character elements above 20 WPM', () => {
  const twentyWpmDit = unitsForText('E', 20)[0].events[0].ms;
  const thirtyWpmDit = unitsForText('E', 30)[0].events[0].ms;

  assert.equal(twentyWpmDit, 60);
  assert.equal(thirtyWpmDit, 40);
});

test('timingUnits supports a custom character speed', () => {
  assert.equal(timingUnits(5, 25).charUnit, 48);
  assert.ok(Math.abs(timingUnits(5, 25).spacingUnit - (12000 - 31 * 48) / 19) < 1e-9);
  assert.equal(unitsForText('E', 5, 25)[0].events[0].ms, 48);
});

test('custom character speed must be at least the effective speed', () => {
  assert.deepEqual(validateTimingSpeeds(20, 5), {
    valid: true,
    characterWpm: 20,
    effectiveWpm: 5,
    message: '',
  });
  assert.deepEqual(validateTimingSpeeds(5, 10), {
    valid: false,
    message: 'Character speed must be greater than or equal to effective speed.',
  });
  assert.equal(validateTimingSpeeds('', 5).valid, false);
});

test('reference groups cover all headline characters the app can emit', () => {
  const referenceCharacters = MORSE_REFERENCE_GROUPS.flatMap((group) => group.characters);
  const emittedCharacters = new Set(sanitize(referenceCharacters.join('')).replace(/\s/g, '').split(''));

  assert.deepEqual(new Set(referenceCharacters), emittedCharacters);
  referenceCharacters.forEach((character) => assert.ok(MORSE[character], `${character} has Morse code`));
  assert.equal(referenceCharacters.includes('&'), false);
  assert.equal(referenceCharacters.includes('_'), false);
  assert.equal(referenceCharacters.includes('$'), false);
});

test('sanitize sends accented letters as their base letters', () => {
  assert.equal(
    sanitize('Perch\u00e9 l\u2019Italia \u00e8 pi\u00f9 forte \u2014 Stra\u00dfe, S\u00e3o Paulo, \u00d8rsted, \u201cciao\u201d'),
    'PERCHE L\'ITALIA E PIU FORTE - STRASSE, SAO PAULO, ORSTED, "CIAO"',
  );
});
