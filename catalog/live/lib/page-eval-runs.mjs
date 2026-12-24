// Spec 044, R22c y R41. Comprobaciones, progreso y tabla de corridas en el cliente del tablero.
import { EVAL_FEEDBACK } from './page-eval-feedback.mjs';
import { AI_TIMEOUT_MS } from '../../evals/lib/aitimeouts.mjs';

export const EVAL_RUNS = EVAL_FEEDBACK + String.raw`
// R22c. Las sustituciones son datos, incluso si contienen $&, llaves o etiquetas.
const evalText = (template, values) => template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? L.evals.unknown);
const negative = (check) => check.used === false || check.called === false;
function checkKind(check) {
  return check.kind === 'output-matches' && (!check.pattern || check.pattern === '\\S') ? 'response' : check.kind;
}
function checkText(check) {
  const kind = check.kind === 'command' && check.exit ? 'exit' : checkKind(check);
  const key = (negative(check) ? 'no-' : '') + kind;
  return Object.hasOwn(L.evalCheck, key) ? evalText(L.evalCheck[key], check) : L.evals.unknown;
}
function evalDescription(info) {
  const words = info.checks.map(checkText);
  if (info.truncated) words.push('…');
  if (info.baseline) words.push(L.evals.both);
  return words.join(' · ');
}
const markOf = (status) => status === 'pass' ? '✔' : status === 'fail' ? '✖' : evalStatus(status);
function resultWords(r) {
  const kind = checkKind(r);
  if (r.status !== 'pass' && r.status !== 'fail') return '';
  const labels = (r.status === 'pass') !== negative(r) ? L.evalPass : L.evalFail;
  return Object.hasOwn(labels, kind) ? labels[kind] : '';
}
function elapsed(start, end) {
  const seconds = Math.max(0, Math.floor((end - Date.parse(start)) / 1000));
  if (!Number.isFinite(seconds)) return '—';
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
const evalClocks = new Map();
function tickEvalClocks() {
  for (const [node, label] of evalClocks) node.textContent = label();
}
function attemptVariant(r) {
  const subject = L.evalSubject[r.target?.kind] || L.evalVerdict.customization;
  return r.current.variant === 'with' ? L.evals.withShort + ' ' + subject
    : [L.evals.withoutShort, subject, L.evals.baseNote].join(' ');
}
function clocked(cls, label) {
  const node = el('div', cls, label());
  evalClocks.set(node, label);
  return node;
}
function activeAttempt(r, cls) {
  const current = r.current;
  const title = evalText(L.evals.executing, { ...current, variant: attemptVariant(r) });
  const position = [r.progress.done + 1, L.words.of, r.progress.total].join(' ');
  return clocked(cls, () => [title, position, elapsed(current.startedAt, Date.now())].join(' · '));
}
// R41: «con la skill, intento 1 de 2 · 2:00», para la tarjeta y la fila de la corrida.
function stepText(r) {
  return evalText(L.evals.step, { variant: attemptVariant(r), n: r.progress.done + 1, total: r.progress.total,
    clock: elapsed(r.current.startedAt, Date.now()) });
}
const outcomeClass = (status) => status === 'pass' ? 'ok' : status === 'fail' ? 'fail' : 'warn';
const errorReason = (reason) => typeof reason === 'string' ? reason.replace(/^assistant-error: /, '').slice(0, 300) : '';
function reviewError(error) {
  if (!error || !['expectation', 'judge'].includes(error.kind)) return '';
  const ms = error.kind === 'expectation' ? ${AI_TIMEOUT_MS.grader} : ${AI_TIMEOUT_MS.judge};
  return formatAIError(L.evalErrors, error.detail, ms);
}
function verdict(status, error) {
  const cls = 'eval-verdict ' + outcomeClass(status);
  if (status === 'env-error') {
    const message = reviewError(error);
    if (message) return el('strong', cls, '⚠ ' + message);
    const detail = errorReason(error?.detail);
    return el('strong', cls, '⚠ ' + L.evals.cannotRun + (detail ? ': ' + detail : ''));
  }
  const label = measured(status) ? markOf(status) + ' ' + L.evalVerdict[status] : '◌ ' + L.evalVerdict.unsupported;
  return el('strong', cls, label);
}
function runVerdict(r) {
  if (!r || r.status === 'running' || r.status === 'cancelled') return null;
  if (r.diagnosis?.verdict) return verdict(r.diagnosis.verdict, runError(r));
  if (r.status !== 'failed' && Number.isFinite(r.passRate)) return verdict(r.passRate === 1 ? 'pass' : 'fail');
  const error = runError(r);
  return error || r.status === 'failed' ? verdict('env-error', error) : verdict('unsupported');
}
function checkRow(r) {
  if (r.kind === 'expectation') return el('li', 'eval-check ' + outcomeClass(r.status), undefined, [
    el('b', '', markOf(r.status) + ' ' + r.text), r.detail ? el('blockquote', '', r.status === 'env-error' ? reviewError(r) : r.detail) : null
  ]);
  const words = resultWords(r);
  const values = [r.skill, r.agent, r.tool, r.path, r.run, r.text, checkKind(r) !== 'response' && r.pattern].filter(Boolean);
  let label;
  if (r.status === 'unsupported') {
    const expectation = Object.hasOwn(L.evalCheck, r.kind) ? checkText(r) : '';
    label = ['◌ ' + L.evals.unsupported, expectation].filter(Boolean).join(' · ');
  } else if (r.status === 'env-error') {
    label = ['⚠ ' + L.evals['env-error'], r.run, reviewError(r) || errorReason(r.detail)].filter(Boolean).join(' · ');
  } else {
    if (r.detail && !values.includes(r.detail) && r.kind !== 'timeout') values.push(r.detail);
    label = [markOf(r.status) + ' ' + (words || evalStatus(r.status)), ...values].join(' · ');
  }
  const row = el('li', 'eval-check ' + outcomeClass(r.status), label);
  return row;
}
function outputNodes(output, key) {
  const preview = el('pre', 'small', L.evals.output + ': ' + output.slice(0, 600) + (output.length > 600 ? '…' : ''));
  if (output.length <= 600) return [preview];
  return [preview, fold(key, false, [el('span', '', L.evals.showMore)], [el('pre', 'small', output.slice(600))])];
}
function trialCard(tr, key) {
  const results = trialResults(tr);
  // R41: las expectativas medidas ya están en la tabla del detalle; aquí van las comprobaciones y lo no medido.
  const checks = results.filter((r) => r.kind !== 'expectation' || !measured(r.status)).map(checkRow);
  const error = results.find((r) => r.status === 'env-error');
  const output = typeof tr.output === 'string' ? tr.output : L.evals.unknown;
  const traj = tr.trajectory || {};
  const names = (v) => Array.isArray(v) ? v.join(', ') || '—' : L.evals.unknown;
  const tInfo = [
    L.evals.skills + ': ' + names(traj.skills), L.evals.agents + ': ' + names(traj.agents), L.evals.tools + ': ' + names(traj.tools),
    L.evals.turns + ': ' + (traj.turns ?? L.evals.unknown), L.kpi.time + ': ' + (traj.durationMs == null ? L.evals.unknown : dur(traj.durationMs)),
    L.evals.input + ': ' + (traj.usage?.input ?? L.evals.unknown),
    L.evals.outputTokens + ': ' + (traj.usage?.output ?? L.evals.unknown),
    L.evals.spent + ': ' + (Number.isFinite(traj.costUsd) ? '$' + traj.costUsd.toFixed(4) : L.evals.unknown)
  ].join(' · ');
  return el('div', 'eval-trial', undefined, [
    verdict(tr.outcome, error),
    el('div', 'small', [tr.case, evalStatus(tr.variant), '#' + tr.attempt].join(' · ')),
    checks.length ? el('div', 'label', L.evals.checks) : null,
    checks.length ? el('ul', '', undefined, checks) : null,
    ...asList(tr.critique).filter(Boolean).map(c => el('p', 'eval-critique', [L.evals.critique, c.text, c.reason].join(' · '))),
    ...outputNodes(output, key),
    el('div', 'small mono', L.evals.trajectory + ': ' + tInfo)
  ]);
}
function comparisonRow(c, before, after) {
  const delta = Number.isFinite(c.delta) ? Math.round(c.delta * 100) + ' ' + L.evals.points : L.evals.unknown;
  return el('div', 'small', [before + ' ' + evalRate(c.before), after + ' ' + evalRate(c.after), L.evals.delta + ' ' + delta].join(' · '));
}
function totalCost(trials) {
  const costs = trials.map((tr) => tr.trajectory?.costUsd).filter(Number.isFinite);
  if (!costs.length) return L.evals.unknown;
  const total = costs.reduce((sum, cost) => sum + cost, 0);
  const amount = total.toLocaleString(LANG, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return '$' + amount + (costs.length < trials.length ? ' ' + L.evals.partial : '');
}
function runHeader(d, trials) {
  const date = new Date(Date.parse(d.startedAt));
  const day = date.toLocaleDateString(LANG, { day: '2-digit', month: '2-digit' });
  const hour = date.toLocaleTimeString(LANG, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const start = Number.isFinite(+date) ? day + ' ' + hour : '—';
  const time = d.status === 'running' ? L.evals.running : dur(Date.parse(d.finishedAt) - date);
  const target = d.target?.id ? [L.evalKinds[d.target.kind], itemLabel(d.target.kind + ':' + d.target.id)].filter(Boolean).join(' ') : '';
  const name = evalName(d.evalFile, { label: d.evalLabel });
  const cost = 'costUsd' in d ? reportCost(d) : totalCost(trials);
  return [name, target || L.evals.unknown, assistantName(d.assistant), start, time, cost].join(' · ');
}
function reportCost(run) {
  const value = Number.isFinite(run.costUsd)
    ? (run.costPartial ? L.evalReport.atLeast + ' ' : '') + '$' + run.costUsd.toLocaleString(LANG, { minimumFractionDigits: 2, maximumFractionDigits: 4 })
    : L.evals.unknown;
  return L.evalReport.aiCost + ': ' + value;
}
const money = (n) => '$' + n.toLocaleString(LANG, { minimumFractionDigits: 2, maximumFractionDigits: n > 0 && n < 0.01 ? 4 : 2 });
const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
const RUN_PILLS = { running: 'current', pass: 'ok', fail: 'failed', 'env-error': 'warn', cancelled: 'mute', unmeasured: 'mute' };
function runProblem(r) {
  const error = runError(r);
  return reviewError(error) || errorReason(error?.detail) || L.evals.cannotRun;
}
function metricNode(run) {
  const gain = gainOf(run.criteria);
  if (!gain) return el('span', 'mute', '—');
  const tone = 't-' + toneOf(gain);
  const rates = { with: evalRate(gain.with), without: evalRate(gain.without) };
  const text = gain.delta === null ? evalText(L.evals.metricAlone, rates) : evalText(L.evals.metric, { ...rates, delta: signed(gain.delta) });
  return el('div', 'eval-metric', undefined, [el('div', 'eval-metric-text ' + tone, text),
    bar(Math.round(gain.with * 100), 'mini ' + tone), gain.without === null ? null : bar(Math.round(gain.without * 100), 'mini t-base')]);
}
function runningCell(r) {
  const step = r.current ? clocked('small', () => stepText(r)) : el('div', 'small', r.progress.done + '/' + r.progress.total);
  return el('div', 'eval-metric', undefined, [step, bar(pct(r.progress.done, r.progress.total), 'mini t-ink')]);
}
// Sin dato de coste, «—»; medido pero desconocido se dice; parcial lleva «≥» y la frase completa de título.
function runCost(r) {
  if (!('costUsd' in r)) return el('span', 'eval-cost-cell mute', '—');
  const known = Number.isFinite(r.costUsd);
  const cell = el('span', 'eval-cost-cell' + (known ? '' : ' mute'), known ? (r.costPartial ? '≥ ' : '') + money(r.costUsd) : L.evals.unknown);
  cell.title = reportCost(r);
  return cell;
}
function runCells(r, state) {
  const date = Date.parse(r.startedAt);
  const when = () => relativeTime(r.startedAt, Date.now(), { ...L.words, d: L.evals.d });
  const time = el('time', '', when());
  if (Number.isFinite(date)) time.title = new Date(date).toLocaleString(LANG);
  evalClocks.set(time, when);
  const pill = el('span', 'pill ' + RUN_PILLS[state], L.evalRunStates[state]);
  const running = state === 'running';
  const problem = state === 'env-error' ? el('div', 'small warn', runProblem(r)) : null;
  const result = running ? runningCell(r) : state === 'cancelled' ? el('span', 'mute', '—') : problem || metricNode(r);
  const actions = [running ? evalsBtn(L.evals.cancel, () => doCancel(r.id)) : null, evalsBtn(L.evals.detail, () => openRunDetail(r.id))];
  return [
    [time], [el('b', '', r.evalLabel || evalName(r.evalFile))],
    [el('span', 'pill', L.evalKinds[r.target.kind]), el('span', '', ' ' + itemLabel(r.target.kind + ':' + r.target.id))],
    [pill], [result], [runCost(r)],
    r.candidate ? [el('span', 'pill', '#' + r.candidate), copyComparison(r)] : [el('span', 'mute', '—')],
    [el('div', 'eval-actions', undefined, actions)]
  ];
}
function runRows(r) {
  const open = evalsUi.detail?.id === r.id;
  const cells = runCells(r, runState(r)).map((kids) => el('td', '', undefined, kids));
  const row = el('tr', 'eval-run' + (open ? ' open' : ''), undefined, cells);
  if (!open) return [row];
  const cell = el('td', '', undefined, [runDetailBox(evalsUi.detail)]);
  cell.colSpan = cells.length;
  return [row, el('tr', 'eval-detail-row', undefined, [cell])];
}
function runsTable(runs) {
  const columns = ['colDate', 'colEval', 'colItem', 'colState', 'colResult', 'colCost', 'colCandidate', 'colActions'];
  const head = el('tr', '', undefined, columns.map((key) => el('th', '', L.evals[key])));
  return el('div', 'eval-table-wrap', undefined, [el('table', 'eval-table', undefined, [
    el('thead', '', undefined, [head]), el('tbody', '', undefined, runs.flatMap(runRows))])]);
}
`;
