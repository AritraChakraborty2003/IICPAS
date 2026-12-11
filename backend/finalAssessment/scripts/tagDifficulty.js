#!/usr/bin/env node
/**
 * ONE-TIME MIGRATION: tag every bank question of a course as easy / medium / hard.
 * -------------------------------------------------------------------------------
 * Writes ONLY to the new fa_question_meta collection. Your MCQ bank documents
 * are never modified.
 *
 *   node scripts/tagDifficulty.js --course <courseId>                 # DRY RUN (default): report only
 *   node scripts/tagDifficulty.js --course <courseId> --apply         # write tags
 *   node scripts/tagDifficulty.js --course <id> --llm [--apply]       # OPTIONAL: ask Claude (needs ANTHROPIC_API_KEY, costs money)
 *
 * Options:
 *   --topic <topicId>     only one topic
 *   --limit <n>           only the first n questions (useful with --llm to test cost)
 *   --report <file.csv>   CSV report path (default ./difficulty_report_<courseId>.csv)
 *   --retag               re-tag questions that already have a heuristic/llm tag (manual tags are never overwritten)
 *
 * Heuristic rules: see services/difficultyHeuristic.js (every tag has its reasons in the CSV).
 */
'use strict';
const path = require('path');
const fs = require('fs');
require('./_env');
const mongoose = require('mongoose');
const config = require('../config/finalAssessment.config');
const QuestionMeta = require('../models/QuestionMeta');
const { loadCourseStructure, loadTopicBank, textHash } = require('../services/bankService');
const { scoreQuestion } = require('../services/difficultyHeuristic');
const { resolveAnswerIndex } = require('../services/scoring');
const { targetCounts } = require('../services/questionPicker');

function args() {
  const a = process.argv.slice(2);
  const get = (k) => {
    const i = a.indexOf(k);
    return i >= 0 ? a[i + 1] : undefined;
  };
  return {
    course: get('--course'),
    topic: get('--topic'),
    limit: get('--limit') ? Number(get('--limit')) : Infinity,
    report: get('--report'),
    apply: a.includes('--apply'),
    llm: a.includes('--llm'),
    retag: a.includes('--retag'),
  };
}

const csvCell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;

/* ----------------------- optional LLM tagging ----------------------- */
const LLM_MODEL = process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
async function llmTagBatch(batch) {
  const prompt = [
    'You are grading multiple-choice questions for a practical professional certification exam (accounting / tax).',
    'Classify each question as "easy" (direct recall of a fact or definition), "medium" (application of one rule, simple reasoning),',
    'or "hard" (calculation, dates/deadlines, multi-step scenario, "which is NOT/EXCEPT", fine distinctions).',
    'Return ONLY a JSON array like [{"i":0,"d":"easy","why":"<8 words"}], one item per question, same order.',
    '',
    ...batch.map((q, i) => `#${i} Q: ${q.text}\nOptions: ${q.options.join(' | ')}`),
  ].join('\n');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({ model: LLM_MODEL, max_tokens: 2000, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!res.ok) throw new Error(`Anthropic API HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = await res.json();
  const text = (json.content || []).map((c) => c.text || '').join('');
  const arr = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
  return arr;
}

(async () => {
  const opt = args();
  if (!opt.course) {
    console.error('Usage: node scripts/tagDifficulty.js --course <courseId> [--apply] [--llm] [--topic id] [--limit n]');
    process.exit(1);
  }
  if (opt.llm && !process.env.ANTHROPIC_API_KEY) {
    console.error('--llm needs ANTHROPIC_API_KEY in backend/.env. Without it, run the free heuristic only.');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  if (process.env.FA_USE_DEV_MODELS === 'true') require('./_devModels').registerDevModels(); // eslint-disable-line global-require

  const course = await loadCourseStructure(opt.course);
  if (!course) throw new Error(`Course ${opt.course} not found`);
  console.log(`\nCourse: ${course.title}  (${course.chapters.length} chapters used for the exam)`);
  console.log(`Mode:   ${opt.apply ? 'APPLY (writing fa_question_meta)' : 'DRY RUN (nothing is written)'}${opt.llm ? `  + LLM (${LLM_MODEL})` : '  heuristic only (free)'}\n`);

  const rows = [];
  for (const ch of course.chapters) {
    for (const t of ch.topics) {
      if (opt.topic && opt.topic !== t._id) continue;
      const bank = await loadTopicBank(t._id);
      for (const q of bank) {
        if (rows.length >= opt.limit) break;
        const options = (q.options || []).map(String);
        const h = scoreQuestion({ question: q.question, options });
        rows.push({
          questionId: String(q._id),
          topicId: t._id,
          topicTitle: t.title,
          chapterTitle: ch.title,
          text: String(q.question || ''),
          options,
          answerOk: resolveAnswerIndex(options, q.answer) >= 0,
          heuristic: h,
          difficulty: h.difficulty,
          method: 'heuristic',
        });
      }
    }
  }
  if (!rows.length) {
    console.log('No questions found. Check config.bank settings / FA_BANK_SOURCE.');
    process.exit(0);
  }

  if (opt.llm) {
    const batches = Math.ceil(rows.length / 20);
    console.log(`LLM: ${rows.length} questions in ${batches} request(s) to ${LLM_MODEL}. Starting in 5 s (Ctrl+C to cancel)...`);
    await new Promise((r) => setTimeout(r, 5000));
    for (let b = 0; b < batches; b += 1) {
      const slice = rows.slice(b * 20, b * 20 + 20);
      try {
        const out = await llmTagBatch(slice);
        out.forEach((o) => {
          const r = slice[o.i];
          if (r && ['easy', 'medium', 'hard'].includes(o.d)) {
            r.difficulty = o.d;
            r.method = 'llm';
            r.llmWhy = o.why;
          }
        });
        process.stdout.write(`  batch ${b + 1}/${batches} ok\r`);
      } catch (e) {
        console.warn(`\n  batch ${b + 1} failed (${e.message}); keeping heuristic tags for it`);
      }
    }
    console.log('');
  }

  // ---- report ----
  const dist = { easy: 0, medium: 0, hard: 0 };
  const byChapter = {};
  rows.forEach((r) => {
    dist[r.difficulty] += 1;
    byChapter[r.chapterTitle] = byChapter[r.chapterTitle] || { easy: 0, medium: 0, hard: 0 };
    byChapter[r.chapterTitle][r.difficulty] += 1;
  });
  console.log('Overall:', dist, `total ${rows.length}`);
  console.table(byChapter);
  const badAnswers = rows.filter((r) => !r.answerOk).length;
  if (badAnswers) console.warn(`WARNING: ${badAnswers} question(s) have an "answer" that matches no option. They are skipped in exams. See CSV column answer_ok.`);

  // Can each level be served with FRESH questions twice in a row?
  const n = config.exam.questionsPerAttempt;
  Object.entries(config.exam.levels).forEach(([lvl, { mix }]) => {
    const need = targetCounts(mix, n);
    Object.entries(need).forEach(([d, c]) => {
      if (c && dist[d] < c * 2) console.warn(`WARNING: Level ${lvl} needs ${c} ${d} per attempt; only ${dist[d]} ${d} questions exist (repeats/borrowing likely).`);
    });
  });
  ['easy', 'medium', 'hard'].forEach((d) => {
    const ex = rows.filter((r) => r.difficulty === d).slice(0, 3);
    console.log(`\nSample ${d.toUpperCase()}:`);
    ex.forEach((r) => console.log(`  - ${r.text.slice(0, 110)}  [${r.heuristic.reasons.join('; ') || 'no signals'}]`));
  });

  const reportPath = opt.report || path.resolve(`difficulty_report_${opt.course}.csv`);
  const header = ['question_id', 'chapter', 'topic', 'difficulty', 'method', 'heuristic_score', 'reasons', 'llm_reason', 'answer_ok', 'question'];
  fs.writeFileSync(
    reportPath,
    [header.join(',')]
      .concat(rows.map((r) => [r.questionId, r.chapterTitle, r.topicTitle, r.difficulty, r.method, r.heuristic.score, r.heuristic.reasons.join('; '), r.llmWhy || '', r.answerOk ? 'yes' : 'NO', r.text].map(csvCell).join(',')))
      .join('\n')
  );
  console.log(`\nCSV report: ${reportPath}`);

  if (!opt.apply) {
    console.log('\nDRY RUN finished. Nothing was written. Re-run with --apply to save the tags.');
    await mongoose.disconnect();
    return;
  }

  let written = 0;
  let kept = 0;
  for (const r of rows) {
    const existing = await QuestionMeta.findOne({ questionId: r.questionId }).select('method').lean();
    if (existing && (existing.method === 'manual' || !opt.retag)) {
      kept += 1;
      continue;
    }
    await QuestionMeta.updateOne(
      { questionId: r.questionId },
      {
        $set: {
          topicId: r.topicId,
          courseId: opt.course,
          difficulty: r.difficulty,
          heuristicScore: r.heuristic.score,
          reasons: r.heuristic.reasons,
          method: r.method,
          llmModel: r.method === 'llm' ? LLM_MODEL : undefined,
          textHash: textHash(r.text),
          taggedAt: new Date(),
        },
      },
      { upsert: true }
    );
    written += 1;
  }
  console.log(`\nAPPLIED: ${written} tag(s) written, ${kept} existing tag(s) kept (use --retag to refresh non-manual tags).`);
  await mongoose.disconnect();
})().catch(async (e) => {
  console.error(e);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
