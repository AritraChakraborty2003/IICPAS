'use client';
/** Bank-exam style question palette + legend + section summary. */
import styles from './FinalAssessment.module.css';

export const STATUS = {
  notVisited: { cls: 'sNotVisited', label: 'Not Visited' },
  notAnswered: { cls: 'sNotAnswered', label: 'Not Answered' },
  answered: { cls: 'sAnswered', label: 'Answered' },
  marked: { cls: 'sMarked', label: 'Marked for Review' },
  answeredMarked: { cls: 'sAnsweredMarked', label: 'Answered & Marked for Review (will be evaluated)' },
};

export function statusOf(r) {
  if (!r || !r.visited) return 'notVisited';
  const answered = r.selectedKey !== null && r.selectedKey !== undefined;
  if (answered && r.markedForReview) return 'answeredMarked';
  if (r.markedForReview) return 'marked';
  if (answered) return 'answered';
  return 'notAnswered';
}

export function countStatuses(responses, indexes) {
  const c = { notVisited: 0, notAnswered: 0, answered: 0, marked: 0, answeredMarked: 0 };
  indexes.forEach((i) => {
    c[statusOf(responses[i])] += 1;
  });
  return c;
}

export function Legend({ counts }) {
  return (
    <div className={styles.legend}>
      {Object.entries(STATUS).map(([k, v]) => (
        <span key={k} style={k === 'answeredMarked' ? { gridColumn: '1 / -1' } : undefined}>
          <i className={`${styles.pBtn} ${styles.pSmall} ${styles[v.cls]}`} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontStyle: 'normal' }}>
            {counts[k]}
          </i>
          {v.label}
        </span>
      ))}
    </div>
  );
}

export default function QuestionPalette({ questions, responses, current, onJump, sectionFilter }) {
  return (
    <div className={styles.palette} role="navigation" aria-label="Question palette">
      {questions
        .filter((q) => !sectionFilter || q.section === sectionFilter)
        .map((q) => {
          const st = STATUS[statusOf(responses[q.qIndex])];
          return (
            <button
              type="button"
              key={q.qIndex}
              className={`${styles.pBtn} ${styles[st.cls]} ${q.qIndex === current ? styles.pCurrent : ''}`}
              onClick={() => onJump(q.qIndex)}
              aria-label={`Question ${q.qIndex + 1}: ${st.label}`}
            >
              {q.qIndex + 1}
            </button>
          );
        })}
    </div>
  );
}

export function SectionSummary({ questions, responses }) {
  const sections = [...new Set(questions.map((q) => q.section || 'Questions'))];
  const rows = sections.map((s) => {
    const idx = questions.filter((q) => (q.section || 'Questions') === s).map((q) => q.qIndex);
    return { s, n: idx.length, c: countStatuses(responses, idx) };
  });
  return (
    <table className={styles.summary}>
      <thead>
        <tr>
          <th>Section</th>
          <th title="Questions">Q</th>
          <th title="Answered">Ans</th>
          <th title="Not answered">N/A</th>
          <th title="Marked for review">Rev</th>
          <th title="Not visited">N/V</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.s}>
            <td>{r.s}</td>
            <td>{r.n}</td>
            <td>{r.c.answered + r.c.answeredMarked}</td>
            <td>{r.c.notAnswered}</td>
            <td>{r.c.marked + r.c.answeredMarked}</td>
            <td>{r.c.notVisited}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
