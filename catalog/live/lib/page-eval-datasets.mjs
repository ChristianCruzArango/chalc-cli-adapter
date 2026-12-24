// Spec 044, R44–R49. Conjuntos de datos en el cliente del tablero: chips de la tarjeta, partición de cada
// caso, comprobación de referencias, «¿De acuerdo?» y prueba de un candidato en todos los casos. Como texto.
import { generalization, mean, side } from '../../evals/lib/generalize.mjs';
import { candidateSides, setsSummary } from './datasetview.mjs';
import { EVAL_IMPORT } from './page-eval-import.mjs';

const VIEW = [mean, side, generalization, setsSummary, candidateSides].map(String).join('\n');

export const EVAL_DATASETS = VIEW + EVAL_IMPORT + String.raw`
function chip(text, help, cls) {
  const node = el('span', 'pill ' + (cls || ''), text);
  if (help) node.title = help;
  return node;
}
function judgeChip(item, state) {
  const j = item.sets.judge || {};
  const labels = { none: L.evalSets.judgeNone, few: L.evalSets.judgeFew, ok: L.evalSets.judgeOk, unreliable: L.evalSets.judgeBad };
  const help = evalText(L.evalSets.judgeHelp, { agreement: evalRate(j.agreement), tpr: evalRate(j.tpr), tnr: evalRate(j.tnr) });
  return chip(labels[state], help, state === 'unreliable' ? 'warn' : state === 'ok' ? 'ok' : 'mute');
}
function setsRow(item) {
  const s = setsSummary(item);
  if (!s) return null;
  const refs = { ok: [L.evalSets.refsOk, 'ok'], bad: [L.evalSets.refsBad, 'warn'], error: [L.evalSets.refsError, 'warn'] }[s.refs];
  return el('div', 'eval-sets', undefined, [
    chip(evalText(L.evalSets.train, { n: s.train }), L.evalSets.trainHelp), chip(evalText(L.evalSets.test, { n: s.test }), L.evalSets.testHelp),
    chip(s.labels === 1 ? L.evalSets.labelOne : evalText(L.evalSets.labels, { n: s.labels }), L.evalSets.labelsHelp),
    judgeChip(item, s.judge), refs ? chip(refs[0], '', refs[1]) : null
  ]);
}
function choice(options, value, cls, label) {
  const node = el('select', 'eval-input ' + (cls || ''), undefined, options.map(([id, text]) => {
    const option = el('option', '', text);
    option.value = id;
    return option;
  }));
  node.value = value;
  node.setAttribute('aria-label', label);
  return node;
}
const splitOptions = () => [['train', L.evalSets.splitTrain], ['test', L.evalSets.splitTest]];
function splitSelect(value, onChange) {
  const node = choice(splitOptions(), value, 'eval-split', L.evalSets.split);
  node.title = L.evalSets.testHelp;
  node.addEventListener('change', () => onChange(node.value));
  return node;
}
async function changeSplit(file, split) {
  const r = await evalsPost('split', { file, split });
  if (!r.ok) evalsError(r); else evalsNotify(L.evalSets.splitSaved, false);
  await evalsRefresh();
}
// Controles de una eval de la lista: su partición y, si trae respuestas de referencia, comprobarla.
function setControls(file, data) {
  if (!data) return [];
  return [splitSelect(data.split, (split) => changeSplit(file, split)),
    data.references ? evalsBtn(L.evalSets.checkRefs, () => askSets('check-refs', { file }), 'sm') : null];
}
function weakRefs(data) {
  return asList(data?.weak).map((w) => el('div', 'small warn', '«' + w.text + '»: ' + (w.reason === 'good-fails' ? L.evalSets.goodFails : L.evalSets.badPasses)));
}
async function askSets(kind, payload) {
  const r = await evalsPost(kind, payload);
  if (r.data?.error !== 'needs-approval' || !r.data.plan || !r.data.revision) return evalsError(r);
  preview({ kind, payload, plan: r.data.plan, revision: r.data.revision, tools: r.data.tools });
}
async function launchSets(c) {
  const r = await evalsPost(c.kind, { ...c.payload, confirm: true, revision: c.revision });
  if (!r.ok) return evalsError(r);
  evalsNotify(c.kind === 'candidate' ? L.evalSets.runAllStarted : L.evalSets.refsStarted, false);
  await evalsRefresh();
}
function splitPlan(splits) {
  if (!splits) return null;
  const part = (template, s) => evalText(template, { ...s, unit: s.trials === 1 ? L.evalSets.trialOne : L.evalSets.trialMany });
  return el('div', 'eval-facts', part(L.evalSets.planTrain, splits.train) + ' · ' + part(L.evalSets.planTest, splits.test));
}
function setsConfirmation(c) {
  const p = c.plan;
  const all = c.kind === 'candidate';
  const title = all ? evalText(L.evalSets.runAllTitle, { n: c.payload.n, item: itemLabel(c.payload.id) })
    : evalText(L.evalSets.refsTitle, { eval: evalName(c.payload.file) });
  const facts = [workerFact(c), (all ? L.evals.executions : L.evals.calls) + ': ' + p.runs,
    all ? L.evals.judge + ': ' + (p.judgeRuns || 0) : null];
  return showModal(title, [
    el('p', '', all ? L.evalSets.runAllHelp : L.evalSets.refsHelp), costBlock(p.costEstimate, p.costPartial),
    el('div', 'eval-facts', facts.filter(Boolean).join(' · ')), toolFields(c), splitPlan(p.splits),
    all ? el('p', 'eval-note', L.evals.hooksWarning + ' ' + L.evals.commands) : null,
    modalActions(confirmButton(c, all ? L.evals.confirmRun : L.evals.confirmAi))
  ]);
}
// «En casos de mejora: antes X → después Y · En casos nuevos: antes X → después Y», con su aviso.
function sidesBlock(sides) {
  if (!sides) return null;
  const line = (template, s) => s ? el('div', '', evalText(template, { before: evalRate(s.before), after: evalRate(s.after) })) : null;
  return el('div', 'eval-sides', undefined, [line(L.evalSets.sideTrain, sides.train), line(L.evalSets.sideTest, sides.test),
    sides.verdict === 'not-general' ? el('div', 'warn', L.evalSets.notGeneral) : null,
    sides.verdict === 'untested' ? el('div', 'small mute', L.evalSets.untested) : null]);
}
// Una mejora que no generaliza solo se aplica marcando la casilla.
function forceBox(c, confirm) {
  if (c.comparison?.verdict !== 'not-general') return null;
  confirm.disabled = true;
  const { box, node } = toggle(L.evalSets.applyAnyway, false);
  box.addEventListener('change', () => { c.force = box.checked; confirm.disabled = !box.checked; });
  return node;
}
async function sendLabel(d, trial, result, agree) {
  const { attempt, variant } = trial;
  const r = await evalsPost('label', { runId: d.id, case: trial.case, variant, attempt, expectation: result.id, agree });
  if (!r.ok) return evalsError(r);
  await openRunDetail(d.id);
}
// Se pregunta por el primer intento medido con el elemento: su evidencia es la que se muestra en la fila.
function agreeNode(d, row) {
  if (row.kind !== 'expectation' || d.status !== 'done') return null;
  const graded = (tr) => trialResults(tr).find((r) => r.id === row.id && r.kind === 'expectation' && measured(r.status));
  const trials = asList(d.trials).filter((tr) => tr && tr.case === row.case && tr.variant === 'with' && typeof tr.output === 'string');
  const trial = trials.find(graded);
  if (!trial) return null;
  const result = graded(trial);
  const button = (label, agree) => {
    const b = evalsBtn(label, () => sendLabel(d, trial, result, agree), 'sm' + (result.agree === agree ? ' on' : ''));
    b.setAttribute('aria-pressed', String(result.agree === agree));
    return b;
  };
  const ask = trials.length > 1 ? evalText(L.evalSets.agreeAttempt, { n: trial.attempt }) : L.evalSets.agree;
  const node = el('div', 'eval-agree', undefined, [el('span', 'small mute', ask + ' ' + markOf(result.status)), button(L.evalSets.agreeYes, true), button(L.evalSets.agreeNo, false)]);
  node.title = L.evalSets.agreeHelp;
  return node;
}
`;
