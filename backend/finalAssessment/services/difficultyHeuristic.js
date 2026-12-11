/**
 * Transparent difficulty heuristic for MCQ bank questions.
 * ------------------------------------------------------
 * Each rule adds or subtracts points and records a human-readable reason,
 * so anyone can see WHY a question was tagged easy / medium / hard.
 *
 *   score <= 0   -> easy    (pure recall / definition)
 *   1 .. 3       -> medium
 *   >= 4         -> hard    (computation, dates, multi-step, negatives, long stems)
 *
 * Thresholds and weights are exported so they can be tuned (and are unit-tested).
 */
'use strict';

const THRESHOLDS = { easyMax: 0, hardMin: 4 };

const RE = {
  computeVerb: /\b(calculate|compute|work out|how much|what (?:is|will be) the (?:amount|total|net|tax|vat|value|payable|refund|penalty|liability|difference)|net (?:vat|tax|payable|amount)|total (?:amount|tax|vat|value)|payable|refundable)\b/i,
  money: /(\bAED\b|\bINR\b|\bRs\.?\s?\d|₹|\$|\d[\d,]*\.\d+|\b\d{1,3}(?:,\d{3})+\b|\b\d{4,}\b)/i,
  percent: /\d+(?:\.\d+)?\s?%/,
  dateCalc: /\b(within how many days|how many (?:days|months|years)|due date|deadline|last date|by when|on or before|no later than|days? (?:after|from|before)|months? (?:after|from|before)|tax period ending|financial year ending)\b/i,
  monthWithDay: /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}\b/i,
  negative: /\b(NOT|EXCEPT|INCORRECT|FALSE|LEAST likely|cannot|is not|are not|does not|will not)\b/,
  negativeStrong: /which of the following (?:is|are|would be|will be) (?:not|incorrect|false)|all of the following except/i,
  scenario: /\b(a company|an? (?:entity|business|trader|supplier|customer|retailer|manufacturer|importer|exporter)|mr\.?|ms\.?|mrs\.?|ltd|llc|fze|pvt|limited)\b/i,
  multiStep: /\b(then|after that|subsequently|later|if .+ and .+|assuming|given that|in addition|both .+ and)\b/i,
  aboveOptions: /\b(all of the above|none of the above|both (?:a|b|\(a\)|\(b\)) and|only (?:i|ii)|i and ii|i, ii)\b/i,
  recall: /^(?:\s*(?:what is|what are|what does .{1,40} (?:stand for|mean)|who (?:is|issues|administers)|which (?:authority|body|term|word|law|document)|full form|define|the term .{1,40} (?:means|refers)|.{0,60}\bis (?:called|known as|defined as)\b|.{0,60}\brefers to\b))/i,
  numberToken: /\d+(?:[.,]\d+)?/g,
};

/** Count words in a string. */
const words = (s) => (String(s || '').trim().match(/\S+/g) || []).length;

/**
 * Score a question.
 * @param {{question:string, options:string[], answer?:string}} q
 * @returns {{difficulty:'easy'|'medium'|'hard', score:number, reasons:string[]}}
 */
function scoreQuestion(q) {
  const stem = String(q.question || '');
  const options = (q.options || []).map(String);
  const all = `${stem} ${options.join(' ')}`;
  let score = 0;
  const reasons = [];
  const add = (pts, why) => {
    score += pts;
    reasons.push(`${pts > 0 ? '+' : ''}${pts} ${why}`);
  };

  const numbersInStem = (stem.match(RE.numberToken) || []).length;
  const numericOptions = options.filter((o) => /^\s*(?:AED|INR|Rs\.?|₹)?\s*[\d,.]+\s*%?\s*(?:days?|months?|years?)?\s*$/i.test(o)).length;

  if (RE.computeVerb.test(stem)) add(2, 'computation wording');
  if (numbersInStem >= 2 && (RE.money.test(stem) || RE.percent.test(stem))) add(2, 'amounts/rates to combine');
  else if (numbersInStem >= 1 && RE.money.test(stem)) add(1, 'contains an amount');
  if (numericOptions >= 3 && numbersInStem >= 1) add(1, 'numeric answer options');
  if (RE.dateCalc.test(stem) || RE.monthWithDay.test(stem)) add(2, 'date / deadline calculation');
  if (RE.negativeStrong.test(stem)) add(2, '"which is NOT / EXCEPT" form');
  else if (RE.negative.test(stem)) add(1, 'negative wording');
  if (RE.scenario.test(stem) && words(stem) > 18) add(1, 'applied scenario');
  if (RE.multiStep.test(stem) && words(stem) > 20) add(1, 'multi-step condition');
  if (RE.aboveOptions.test(all)) add(1, 'combination options (all/none/both)');

  const w = words(stem);
  if (w > 45) add(2, `long stem (${w} words)`);
  else if (w > 28) add(1, `longish stem (${w} words)`);
  const avgOpt = options.length ? options.reduce((s, o) => s + words(o), 0) / options.length : 0;
  if (avgOpt > 9) add(1, 'long answer options');

  if (RE.recall.test(stem)) add(-2, 'definition / recall question');
  if (w <= 12 && numbersInStem === 0) add(-1, `short stem (${w} words)`);

  let difficulty = 'medium';
  if (score <= THRESHOLDS.easyMax) difficulty = 'easy';
  else if (score >= THRESHOLDS.hardMin) difficulty = 'hard';
  return { difficulty, score, reasons };
}

module.exports = { scoreQuestion, THRESHOLDS };
