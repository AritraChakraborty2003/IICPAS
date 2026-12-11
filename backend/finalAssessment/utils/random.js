/**
 * Random helpers. Production uses crypto-strength randomness; tests pass a
 * seeded generator so results are reproducible.
 */
'use strict';
const crypto = require('crypto');

/** Returns a float in [0,1) using crypto.randomInt (unbiased). */
function secureRandom() {
  return crypto.randomInt(0, 2 ** 32) / 2 ** 32;
}

/** Small deterministic PRNG for tests (mulberry32). */
function seededRandom(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates shuffle; returns a NEW array. */
function shuffle(arr, rng = secureRandom) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

module.exports = { secureRandom, seededRandom, shuffle };
