/**
 * Question picker (pure function, unit-tested).
 * ---------------------------------------------
 * Given the course pool, picks N questions that
 *  1. follow the level's difficulty mix (largest-remainder rounding),
 *  2. are spread across chapters (round-robin, least-used chapter first),
 *     and across topics inside a chapter,
 *  3. never repeat inside the attempt (also de-duplicates identical stems
 *     that appear in more than one topic bank),
 *  4. avoid the student's previous-attempt questions where possible
 *     (fresh questions first, seen ones only if a bucket would run short),
 *  5. borrow from neighbouring difficulty buckets when one runs short.
 */
'use strict';
const { shuffle, secureRandom } = require('../utils/random');

const DIFFS = ['easy', 'medium', 'hard'];

/** Turn a mix {easy:0.7,hard:0.3} into integer counts that sum to n. */
function targetCounts(mix, n) {
  const entries = DIFFS.map((d) => [d, Math.max(0, Number(mix[d] || 0))]);
  const sum = entries.reduce((s, [, v]) => s + v, 0);
  if (!sum) throw new Error('Difficulty mix is empty');
  const raw = entries.map(([d, v]) => [d, (v / sum) * n]);
  const out = {};
  let used = 0;
  raw.forEach(([d, v]) => {
    out[d] = Math.floor(v);
    used += out[d];
  });
  // hand out the remaining seats to the largest fractional parts
  raw
    .map(([d, v]) => [d, v - Math.floor(v)])
    .sort((a, b) => b[1] - a[1])
    .slice(0, n - used)
    .forEach(([d]) => {
      out[d] += 1;
    });
  return out;
}

const normText = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * @param {Object} args
 * @param {Array<{id:string,topicId:string,chapterId:string,difficulty:string,text:string}>} args.pool
 * @param {number} args.count
 * @param {{easy?:number,medium?:number,hard?:number}} args.mix
 * @param {Object} [args.fallbackOrder]
 * @param {Iterable<string>} [args.excludeIds] ids from the previous attempt (soft exclusion)
 * @param {Function} [args.rng]
 * @returns {{picked:Array, stats:Object}}
 */
function pickQuestions({ pool, count, mix, fallbackOrder, excludeIds = [], rng = secureRandom }) {
  const fb = fallbackOrder || { easy: ['medium', 'hard'], medium: ['easy', 'hard'], hard: ['medium', 'easy'] };
  const seen = new Set(Array.from(excludeIds, String));

  // de-duplicate by id and by normalised text
  const unique = [];
  const ids = new Set();
  const texts = new Set();
  for (const q of shuffle(pool, rng)) {
    const t = normText(q.text);
    if (ids.has(q.id) || (t && texts.has(t))) continue;
    ids.add(q.id);
    if (t) texts.add(t);
    unique.push(q);
  }
  if (unique.length < count) {
    const err = new Error(`Question pool too small: ${unique.length} unique questions, ${count} needed`);
    err.code = 'POOL_TOO_SMALL';
    throw err;
  }

  // buckets[difficulty][chapterId] = { fresh:[], seen:[] } (each list interleaved by topic)
  const buckets = {};
  DIFFS.forEach((d) => {
    buckets[d] = new Map();
  });
  for (const q of unique) {
    const d = DIFFS.includes(q.difficulty) ? q.difficulty : 'medium';
    if (!buckets[d].has(q.chapterId)) buckets[d].set(q.chapterId, { fresh: [], seen: [] });
    buckets[d].get(q.chapterId)[seen.has(String(q.id)) ? 'seen' : 'fresh'].push(q);
  }
  // interleave by topic so one chapter's picks spread over its topics
  const interleaveByTopic = (list) => {
    const byTopic = new Map();
    list.forEach((q) => {
      if (!byTopic.has(q.topicId)) byTopic.set(q.topicId, []);
      byTopic.get(q.topicId).push(q);
    });
    const lanes = shuffle([...byTopic.values()], rng);
    const out = [];
    for (let i = 0; lanes.some((l) => l.length > i); i += 1) lanes.forEach((l) => l[i] && out.push(l[i]));
    return out;
  };
  DIFFS.forEach((d) =>
    buckets[d].forEach((b) => {
      b.fresh = interleaveByTopic(b.fresh);
      b.seen = interleaveByTopic(b.seen);
    })
  );

  const chapterUse = new Map(); // chapterId -> number of picks so far (all difficulties)
  const picked = [];
  const pickedIds = new Set();

  /** Take up to `need` questions of difficulty d, spread across chapters. */
  function take(d, need, lane) {
    let got = 0;
    while (got < need) {
      const chapters = [...buckets[d].entries()].filter(([, b]) => b[lane].length);
      if (!chapters.length) break;
      // least-used chapter first; random tie-break
      const ordered = shuffle(chapters, rng).sort((a, b) => (chapterUse.get(a[0]) || 0) - (chapterUse.get(b[0]) || 0));
      const [chapterId, b] = ordered[0];
      const q = b[lane].shift();
      if (pickedIds.has(q.id)) continue;
      pickedIds.add(q.id);
      picked.push(q);
      chapterUse.set(chapterId, (chapterUse.get(chapterId) || 0) + 1);
      got += 1;
    }
    return got;
  }

  const target = targetCounts(mix, count);
  const shortfall = {};
  for (const d of DIFFS) {
    let got = take(d, target[d], 'fresh');
    if (got < target[d]) got += take(d, target[d] - got, 'seen');
    shortfall[d] = target[d] - got;
  }
  // borrow from neighbouring buckets (fresh first, then seen)
  const borrowed = {};
  for (const d of DIFFS) {
    for (const alt of fb[d] || []) {
      if (shortfall[d] <= 0) break;
      for (const lane of ['fresh', 'seen']) {
        if (shortfall[d] <= 0) break;
        const got = take(alt, shortfall[d], lane);
        shortfall[d] -= got;
        if (got) borrowed[`${d}<-${alt}`] = (borrowed[`${d}<-${alt}`] || 0) + got;
      }
    }
  }

  const actual = { easy: 0, medium: 0, hard: 0 };
  picked.forEach((q) => {
    actual[DIFFS.includes(q.difficulty) ? q.difficulty : 'medium'] += 1;
  });
  return {
    picked: shuffle(picked, rng), // final display order is random
    stats: {
      target,
      actual,
      borrowed,
      reusedFromLastAttempt: picked.filter((q) => seen.has(String(q.id))).length,
      chapters: Object.fromEntries(chapterUse),
    },
  };
}

/** Fingerprint of a paper: the same set of questions gives the same value, in any order. */
function paperHash(picked) {
  const ids = picked.map((q) => String(q.id)).sort();
  return require('crypto').createHash('sha1').update(ids.join('|')).digest('hex');
}

/**
 * Pick a paper whose SET of questions no other student has had in this course.
 * `isTaken(hash)` says whether that set was already given; we re-pick (up to
 * `tries` times) until the set is new. Question order and option order are
 * shuffled separately for every student as well.
 */
async function pickUniquePaper(args, isTaken, tries = 25) {
  let best = null;
  for (let i = 0; i < tries; i += 1) {
    const res = pickQuestions(args);
    const hash = paperHash(res.picked);
    if (!(await isTaken(hash))) return { ...res, paperHash: hash, unique: true, tries: i + 1 };
    best = { ...res, paperHash: hash };
  }
  // Bank too small to give a new set (e.g. bank size = paper size): still a fresh shuffled order
  return { ...best, unique: false, tries };
}

module.exports = { pickQuestions, targetCounts, paperHash, pickUniquePaper };
