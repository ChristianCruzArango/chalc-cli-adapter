// Spec 044, R29–R35. Cliente del tablero. Las propuestas y citas se dibujan como texto.
import { formatAIError } from '../../evals/lib/i18n.mjs';

export const EVAL_AI = formatAIError.toString() + String.raw`
function aiError(code, job) {
  const l = L.evals;
  if (code === 'env-error') return formatAIError(L.evalErrors, job?.detail, job?.timeoutMs);
  if (Object.hasOwn(L.evalErrors, code)) return L.evalErrors[code];
  if (Object.hasOwn(L.evalSetErrors, code)) return L.evalSetErrors[code];
  if (Object.hasOwn(L.evalToolErrors, code)) return toolMessage(code, job);
  if (['missing-cli', 'spawn-failed'].includes(code)) return l.unavailable;
  if (['not-relevant', 'unknown-item', 'ambiguous-item'].includes(code)) return l.invalidItem;
  if (code === 'unsafe' && job?.cause === 'link-outside') return l.unsafeOutside;
  return code === 'unsafe' ? l.actionError + ' ' + l.unsafe : l.actionError;
}
async function askAI(action, id, fields) {
  const payload = { id, ...fields };
  const r = await evalsPost(action, payload);
  if (r.data?.error !== 'needs-approval' || !r.data.plan || !r.data.revision) return evalsError(r);
  preview({ kind: action, payload, plan: r.data.plan, revision: r.data.revision, tree: r.data.tree, tools: r.data.tools });
}
async function launchAI(c) {
  const r = await evalsPost(c.kind, { ...c.payload, confirm: true, revision: c.revision });
  if (!r.ok) return evalsError(r);
  evalsNotify(L.evals.working, false);
  await evalsRefresh();
}
async function reviewCases(id, n) {
  const r = await evalsPost('review', { id, n });
  if (!r.ok) return evalsError(r);
  const selected = new Set(r.data.cases.map(row => row.name));
  preview({ ...r.data, kind: 'review', id, n, selected });
}
function casePreview(row, c) {
  const { selected } = c;
  const box = el('input');
  box.type = 'checkbox';
  box.checked = selected.has(row.name);
  box.addEventListener('change', () => box.checked ? selected.add(row.name) : selected.delete(row.name));
  const name = el('label', '', undefined, [box, el('b', '', row.name)]);
  const files = Object.entries(row.files).map(([path, content]) =>
    el('div', '', undefined, [el('code', '', path), el('pre', 'eval-diff', content)]));
  return el('div', 'eval-proposal', undefined, [
    row.split ? el('div', 'eval-proposal-head', undefined, [name, splitSelect(row.split, (split) => { (c.splits ??= {})[row.name] = split; })]) : name,
    el('p', '', row.prompt), el('div', 'small', L.evals.expected + ' · ' + row.expected),
    el('ul', '', undefined, row.expectations.map(s => el('li', '', s))),
    ...['good', 'bad'].filter((kind) => row.reference?.[kind]).map((kind) => el('div', 'small', L.evalSets.verdict + ' ' + L.evalSets[kind].toLowerCase() + ' · ' + row.reference[kind])),
    ...files, ...asList(row.checks).map(k => el('div', 'small', '• ' + checkLabel(k, L.evalRowText)))
  ]);
}
async function decideCases(c, action, names) {
  if (evalsUi.confirm !== c) return;
  if (names && !names.length) return evalsNotify(L.evals.noCases, true);
  const r = await evalsPost(action, { id: c.id, n: c.n, revision: c.revision, names, ...(action === 'accept' && c.splits && { splits: c.splits }) });
  if (!r.ok) return evalsError(r);
  closeModal();
  evalsNotify(action === 'accept' ? L.evals.accepted : '', false);
  await evalsRefresh();
}
function activationBatch(id, batch) {
  const l = L.evals;
  const queries = batch.queries.map(q => el('li', '', (q.should ? l.triggerYes : l.triggerNo) + ' · ' + q.query));
  return fold('queries:' + id + ':' + batch.n, false, [el('b', '', l.batch + ' #' + batch.n + ' (' + queries.length + ')')], [
    el('ol', 'small', undefined, queries),
    evalsBtn(l.optimize, () => askAI('optimize', id, { queries: batch.n }), 'primary')
  ]);
}
function candidateButtons(item, id, n) {
  if (!asList(item.candidates).includes(n) || !item.candidateChanges?.[n]) return null;
  const rows = asList(item.evalFiles).map(file => el('div', 'eval-row', undefined, [
    el('span', '', evalName(file, item.evalInfo?.[file])),
    evalsBtn(L.evals.runCandidate, () => askPlanRun(file, n), 'primary')
  ]));
  return el('div', 'eval-candidate', undefined, [
    el('b', '', L.evals.candidate + ' #' + n), sidesBlock(candidateSides(item, n, lastView.evals.runs)), ...rows,
    el('div', 'eval-actions', undefined, [item.sets && rows.length > 1 ? evalsBtn(L.evalSets.runAll, () => askSets('candidate', { id, n })) : null,
      evalsBtn(L.evals.apply, () => askCandidate(id, [n]))])
  ]);
}
function optimization(item, id, job) {
  const history = asList(job.history).filter(Boolean);
  const l = L.evals;
  return el('div', 'eval-optimization', undefined, [
    ...history.map(p => el('div', 'small', evalText(l.rates, { iteration: p.iteration, train: evalRate(p.train), test: evalRate(p.test) }))),
    job.best ? el('p', '', l.before + ' · ' + history[0]?.description) : null,
    job.best ? el('p', '', l.after + ' · ' + job.best.description) : null,
    job.best && !job.n ? el('div', 'small', l.noGain) : candidateButtons(item, id, job.n)
  ]);
}
// Avisos de la tarjeta: propuestas por revisar, trabajos de IA y activación. Las acciones van en el pie y el menú.
function aiRows(item, id, action) {
  const l = L.evals;
  const rows = [];
  for (const [i, p] of asList(item.proposals).entries()) {
    rows.push(el('div', 'eval-notice', undefined, [
      el('span', '', l.proposal + ' #' + p.n + ' · ' + p.cases.join(', ')),
      i || action !== 'review' ? evalsBtn(l.review, () => reviewCases(id, p.n), 'sm') : null
    ]));
  }
  for (const job of [item.ai, item.optimize]) {
    if (job?.status === 'failed') rows.push(el('div', 'eval-err', aiError(job.reason, job)));
  }
  if (item.kind === 'skill') {
    for (const batch of asList(item.batches)) rows.push(activationBatch(id, batch));
    if (item.optimize) rows.push(optimization(item, id, item.optimize));
  }
  return rows;
}
`;
