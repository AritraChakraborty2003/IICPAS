'use strict';
const { scoreQuestion } = require('../services/difficultyHeuristic');

describe('difficulty heuristic', () => {
  test('definition recall is easy', () => {
    expect(scoreQuestion({ question: 'What is a Tax Registration Number?', options: ['A unique number', 'A bank code', 'A licence', 'A PIN'] }).difficulty).toBe('easy');
  });
  test('computation with amounts is hard', () => {
    const r = scoreQuestion({
      question: 'A trader sells goods worth AED 12,500 and receives an advance of AED 4,000. Calculate the total VAT payable at 5% for the period.',
      options: ['AED 825', 'AED 625', 'AED 200', 'AED 1,650'],
    });
    expect(r.difficulty).toBe('hard');
    expect(r.reasons.join(' ')).toMatch(/computation/);
  });
  test('"which is NOT" raises difficulty', () => {
    const r = scoreQuestion({ question: 'Which of the following is NOT a zero-rated supply under UAE VAT law for a registered business?', options: ['Exports of goods', 'International transport', 'Residential rent', 'Crude oil'] });
    expect(['medium', 'hard']).toContain(r.difficulty);
  });
  test('deadline question flagged as date calculation', () => {
    const r = scoreQuestion({ question: 'A tax period ends on 31 March. By when must the VAT return be filed?', options: ['28 April', '30 April', '15 May', '31 May'] });
    expect(r.reasons.join(' ')).toMatch(/date/);
  });
});
