'use strict';
const { pickQuestions, targetCounts } = require('../services/questionPicker');
const { seededRandom } = require('../utils/random');

/** 4 chapters x 3 topics x (6 easy, 4 medium, 5 hard) = 180 questions */
function makePool() {
  const pool = [];
  let n = 0;
  for (let c = 1; c <= 4; c += 1) {
    for (let t = 1; t <= 3; t += 1) {
      const add = (d, k) => {
        for (let i = 0; i < k; i += 1) {
          n += 1;
          pool.push({ id: `q${n}`, chapterId: `c${c}`, topicId: `c${c}t${t}`, difficulty: d, text: `Question ${n} about ${d}` });
        }
      };
      add('easy', 6);
      add('medium', 4);
      add('hard', 5);
    }
  }
  return pool;
}

describe('targetCounts', () => {
  test('70/30 of 30', () => expect(targetCounts({ easy: 0.7, hard: 0.3 }, 30)).toEqual({ easy: 21, medium: 0, hard: 9 }));
  test('largest remainder keeps the total', () => {
    const t = targetCounts({ easy: 1, medium: 1, hard: 1 }, 31);
    expect(t.easy + t.medium + t.hard).toBe(31);
  });
});

describe('pickQuestions', () => {
  const pool = makePool();

  test('respects the level mix, no repeats, spreads over all chapters', () => {
    const { picked, stats } = pickQuestions({ pool, count: 30, mix: { easy: 0.2, medium: 0.4, hard: 0.4 }, rng: seededRandom(1) });
    expect(picked).toHaveLength(30);
    expect(new Set(picked.map((q) => q.id)).size).toBe(30);
    expect(stats.actual).toEqual({ easy: 6, medium: 12, hard: 12 });
    const perChapter = Object.values(stats.chapters);
    expect(perChapter).toHaveLength(4);
    expect(Math.max(...perChapter) - Math.min(...perChapter)).toBeLessThanOrEqual(2);
  });

  test('avoids questions from the last attempt when possible', () => {
    const first = pickQuestions({ pool, count: 30, mix: { easy: 0.7, hard: 0.3 }, rng: seededRandom(2) });
    const second = pickQuestions({ pool, count: 30, mix: { easy: 0.7, hard: 0.3 }, excludeIds: first.picked.map((q) => q.id), rng: seededRandom(3) });
    const overlap = second.picked.filter((q) => first.picked.some((p) => p.id === q.id));
    expect(overlap).toHaveLength(0);
    expect(second.stats.reusedFromLastAttempt).toBe(0);
  });

  test('borrows from neighbouring difficulty when a bucket is short', () => {
    const fewHard = pool.filter((q) => q.difficulty !== 'hard').concat(pool.filter((q) => q.difficulty === 'hard').slice(0, 3));
    const { picked, stats } = pickQuestions({ pool: fewHard, count: 30, mix: { easy: 0.2, medium: 0.4, hard: 0.4 }, rng: seededRandom(4) });
    expect(picked).toHaveLength(30);
    expect(stats.actual.hard).toBe(3);
    expect(Object.keys(stats.borrowed).some((k) => k.startsWith('hard<-'))).toBe(true);
  });

  test('de-duplicates identical question text across topics', () => {
    const dup = pool.slice(0, 40).concat(pool.slice(0, 40).map((q) => ({ ...q, id: `${q.id}-copy`, topicId: 'other' })));
    const { picked } = pickQuestions({ pool: dup, count: 30, mix: { easy: 0.5, hard: 0.5 }, rng: seededRandom(5) });
    const texts = picked.map((q) => q.text.toLowerCase());
    expect(new Set(texts).size).toBe(texts.length);
  });

  test('throws a clear error when the pool is too small', () => {
    expect(() => pickQuestions({ pool: pool.slice(0, 10), count: 30, mix: { easy: 1 } })).toThrow(/too small/);
  });
});

describe('unique papers', () => {
  const { pickUniquePaper, paperHash } = require('../services/questionPicker');
  const pool = Array.from({ length: 300 }, (_, i) => ({
    id: `q${i}`, topicId: `t${i % 10}`, chapterId: `c${i % 5}`, chapterTitle: `C${i % 5}`,
    text: `Question ${i} text?`, options: ['a', 'b', 'c', 'd'], correctIndex: 1,
    difficulty: ['easy', 'medium', 'hard'][i % 3],
  }));
  const args = { pool, count: 30, mix: { easy: 1, medium: 1, hard: 1 } };

  test('5 students at the same time: 5 different sets, each in its own order', async () => {
    const given = new Set();
    const papers = [];
    for (let s = 0; s < 5; s += 1) {
      const p = await pickUniquePaper(args, async (h) => given.has(h));
      given.add(p.paperHash);
      papers.push(p.picked.map((q) => q.id));
    }
    expect(given.size).toBe(5);
    expect(new Set(papers.map((p) => p.join(','))).size).toBe(5);
    papers.forEach((p) => expect(p).toHaveLength(30));
  });

  test('a set already given is never repeated: it re-picks', async () => {
    let calls = 0;
    const first = await pickUniquePaper(args, async () => false);
    const p = await pickUniquePaper(args, async (h) => { calls += 1; return calls === 1 || h === first.paperHash; });
    expect(p.unique).toBe(true);
    expect(p.tries).toBeGreaterThanOrEqual(2);
    expect(p.paperHash).not.toBe(first.paperHash);
  });

  test('same questions in another order = same set', () => {
    const a = pool.slice(0, 30);
    expect(paperHash(a)).toBe(paperHash([...a].reverse()));
  });

  test('bank equal to paper size: still works, flags that the set is not unique', async () => {
    const small = { ...args, pool: pool.slice(0, 30) };
    const p = await pickUniquePaper(small, async () => true, 3);
    expect(p.unique).toBe(false);
    expect(p.picked).toHaveLength(30);
  });
});
