// Spec 044, R41. Detalle de una corrida en el cliente del tablero: veredicto, comparación con y sin el
// elemento, diagnóstico agrupado, tabla de expectativas y respuestas. Todo se pinta como texto.
import { checkLabel, diagnosisGroups, resultRows, rowTag, sideResult } from './evalrows.mjs';

const ROWS = [sideResult, rowTag, resultRows, diagnosisGroups, checkLabel].map(String).join('\n');

export const EVAL_DETAIL = ROWS + String.raw`
const subjectOf = (d) => L.evalSubject[d.target?.kind] || L.evalVerdict.customization;
function compareRow(label, side, tone) {
  const rate = side.passed / side.total;
  return el('div', 'eval-compare-row', undefined, [
    el('span', 'eval-compare-label', label), bar(Math.round(rate * 100), 'compare ' + tone),
    el('span', 'eval-compare-value', side.passed + '/' + side.total + ' (' + evalRate(rate) + ')')
  ]);
}
// La comparación grande: lo que se cumple con y sin el elemento, y cuánto aporta.
function compareBlock(d) {
  const c = d.criteria;
  const gain = gainOf(c);
  if (!gain) {
    if (d.status === 'running') return null;
    return el('div', 'eval-compare', undefined, [el('span', 'eval-compare-none', '—'), el('span', 'mute small', L.evals.noMeasure)]);
  }
  const tone = 't-' + toneOf(gain);
  const kind = d.target?.kind;
  const key = gain.delta > 0 ? 'gain' : gain.delta < 0 ? 'worse' : 'same';
  const values = { subject: upperFirst(subjectOf(d)), delta: gain.delta < 0 ? signed(gain.delta) : gain.delta };
  return el('div', 'eval-compare', undefined, [
    compareRow(L.evalWith[kind] || L.evals.with, c.with, tone),
    c.without.total ? compareRow(L.evalWithoutFull[kind] || L.evals.without, c.without, 't-base') : null,
    gain.delta === null ? null : el('div', 'eval-contrib ' + tone, evalText(L.evalContrib[key], values)),
    c.source === 'checks' ? el('div', 'small mute', L.evals.fromChecks) : null
  ]);
}
function detailHead(d, trials) {
  const close = evalsBtn(L.evals.close, () => { evalsUi.request = evalsUi.detail = null; evals(lastView); });
  const c = d.criteria;
  const sentence = c?.with.total ? evalText(L.evals.metSentence, { subject: subjectOf(d), passed: c.with.passed,
    total: c.with.total, unit: c.source === 'checks' ? L.evals.unitChecks : L.evals.unitExpectations }) : '';
  return el('div', 'eval-detail-head', undefined, [
    el('div', '', undefined, [runVerdict(d), sentence ? el('span', 'eval-verdict-text', sentence) : null,
      el('div', 'eval-meta', runHeader(d, trials)), validLine(d)]),
    close
  ]);
}
// Un renglón por causa, no uno por expectativa: cada grupo trae su recuento y una sola sugerencia.
function diagnosisBox(d, rows) {
  if (d.status !== 'done') return null;
  const subject = subjectOf(d);
  const graded = d.criteria?.source === 'expectations';
  const lines = (graded ? diagnosisGroups(rows.filter((row) => row.kind === 'expectation')) : []).map((g) => el('li', '', undefined, [
    el('span', 'pill tag-' + g.tag, L.evalTags[g.tag]),
    el('span', '', evalText(L.evalGroups[g.tag + (g.count === 1 ? 'One' : '')], { ...g, subject }))
  ]));
  if (asList(d.diagnosis?.findings).some((f) => f?.code === 'eval-mal-planteada')) {
    lines.push(el('li', '', undefined, [el('span', 'pill tag-never', L.evals.diagnosis), el('span', '', L.evalFindings['eval-mal-planteada'])]));
  }
  const target = d.target?.id ? itemOf(d.target.kind + ':' + d.target.id) : null;
  const failed = d.diagnosis ? d.diagnosis.verdict === 'fail' : d.passRate < 1 && d.passRate !== null;
  // R44: los fallos de un caso de prueba no alimentan la mejora.
  const improve = failed && target && d.split === 'test' ? el('div', 'small mute', L.evalSets.heldOut) : failed && target ? el('div', 'eval-improve', undefined, [
    evalsBtn(L.evals.improveAi, () => askAI('improve-ai', itemKey(target), { runId: d.id }), 'primary'),
    el('span', 'small mute', L.evals.improveAiHelp)
  ]) : null;
  if (!lines.length && !improve) return null;
  return el('div', 'eval-diagnosis', undefined, [
    lines.length ? el('b', '', L.evals.diagnosis) : null,
    lines.length ? el('ul', 'eval-groups', undefined, lines) : null, improve
  ]);
}
function markNode(status) {
  const marks = { pass: ['✔', 'ok', L.evals.pass], fail: ['✖', 'fail', L.evals.fail], mixed: ['±', 'warn', L.evals.mixed] };
  const [mark, cls, title] = marks[status] || ['—', 'mute', L.evals.notMeasured];
  const node = el('span', 'eval-mark ' + cls, mark);
  node.title = title;
  return node;
}
function resultRow(row, key, d, many) {
  const graded = row.kind === 'expectation';
  const sides = graded ? ['with', 'without'].filter((side) => row.evidence[side]) : [];
  const quotes = sides.map((side) => el('blockquote', '',
    (side === 'with' ? L.evals.withShort : L.evals.withoutShort) + ': ' + row.evidence[side]));
  return el('tr', '', undefined, [
    el('td', '', undefined, [
      many ? el('span', 'small mute', row.case + ' · ') : null,
      el('span', '', row.text ?? checkLabel(row.check, L.evalRowText)),
      quotes.length ? fold(key, false, [el('span', '', L.evals.evidence)], quotes, 'eval-evidence') : null,
      agreeNode(d, row)
    ]),
    el('td', 'eval-cell-mark', undefined, [markNode(row.with)]), el('td', 'eval-cell-mark', undefined, [markNode(row.without)]),
    el('td', '', undefined, [row.tag ? el('span', 'pill tag-' + row.tag, L.evalTags[row.tag]) : null])
  ]);
}
function resultsTable(rows, d) {
  if (!rows.length) return null;
  const many = new Set(rows.map((row) => row.case)).size > 1;
  const head = ['thExpectation', 'thWith', 'thWithout', 'thTag'].map((key) => el('th', '', L.evals[key]));
  return el('div', 'eval-table-wrap', undefined, [el('table', 'eval-table', undefined, [
    el('thead', '', undefined, [el('tr', '', undefined, head)]),
    el('tbody', '', undefined, rows.map((row, i) => resultRow(row, 'evidence:' + d.id + ':' + i, d, many)))
  ])]);
}
// «Ver respuesta con / sin»: la salida de cada intento, plegada, en un bloque legible.
function answers(d, trials) {
  if (!trials.length) return [];
  const subject = subjectOf(d);
  const items = trials.map((tr, i) => {
    const variant = (tr.variant === 'without' ? L.evals.withoutShort : L.evals.withShort) + ' ' + subject;
    const label = evalText(L.evals.answer, { variant }) + (trials.length > 2 ? ' · ' + tr.case + ' #' + tr.attempt : '');
    return fold('trial:' + d.id + ':' + i, false, [el('span', '', label)], [trialCard(tr, 'answer:' + d.id + ':' + i)], 'eval-answer');
  });
  return [el('div', 'label', L.evals.answers), ...items];
}
function runDetailBox(d) {
  const trials = asList(d.trials).filter(Boolean);
  const running = d.status === 'running';
  const rows = resultRows(trials);
  // Un detalle sin recuento (formato anterior) lo calcula aquí con la misma función que el servidor.
  d.criteria ??= criteriaOf(trials);
  return el('div', 'eval-detail', undefined, [
    detailHead(d, trials), compareBlock(d),
    d.comparison ? comparisonRow(d.comparison, L.evals.before, L.evals.after) : null,
    running && d.current ? activeAttempt(d, 'eval-status') : null,
    !trials.length && !d.current ? el('div', 'small', running ? L.evals.starting : L.evals.noTrials) : null,
    diagnosisBox(d, rows), ...runFeedback(d, trials), resultsTable(rows, d), ...answers(d, trials)
  ]);
}
`;
