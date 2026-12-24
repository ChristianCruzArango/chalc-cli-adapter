// Spec 044, R41. Ventana modal del tablero de evals: aprobaciones (probar, IA, copia, aplicar), revisión
// de propuestas y vista de la mejora. Centrada, con foco atrapado y Esc para cerrar; todo como texto.
export const EVAL_MODAL = String.raw`
const setLayer = (node) => evalsUi.layer.replaceChildren(...[node].filter(Boolean));
function closeModal() {
  evalsUi.confirm = null;
  if (evalsUi.layer) setLayer(null);
  const back = evalsUi.returnFocus;
  evalsUi.returnFocus = null;
  if (back && back.focus) back.focus();
}
// Esc cierra y Tab da la vuelta dentro de la ventana.
function modalKey(ev, box) {
  if (ev.key === 'Escape') { ev.preventDefault(); return closeModal(); }
  if (ev.key !== 'Tab') return;
  const items = Array.from(box.querySelectorAll('button,input,textarea,select,summary')).filter((n) => !n.disabled);
  if (!items.length) return;
  const first = items[0];
  const final = items[items.length - 1];
  const inside = box.contains(document.activeElement);
  if (ev.shiftKey && (!inside || document.activeElement === first || document.activeElement === box)) { ev.preventDefault(); final.focus(); }
  else if (!ev.shiftKey && (!inside || document.activeElement === final)) { ev.preventDefault(); first.focus(); }
}
function showModal(title, kids, cls) {
  const heading = el('h3', 'eval-modal-title', title);
  heading.id = 'eval-modal-title';
  const x = evalsBtn('✕', closeModal, 'eval-x');
  x.title = L.evals.closeWindow;
  x.setAttribute('aria-label', L.evals.closeWindow);
  const box = el('div', 'eval-modal ' + (cls || ''), undefined, [el('div', 'eval-modal-head', undefined, [heading, x]), ...kids]);
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', heading.id);
  box.tabIndex = -1;
  const backdrop = el('div', 'eval-backdrop', undefined, [box]);
  backdrop.addEventListener('keydown', (ev) => modalKey(ev, box));
  if (!evalsUi.returnFocus) evalsUi.returnFocus = document.activeElement || null;
  setLayer(backdrop);
  if (box.focus) box.focus();
  return box;
}
function modalActions(...buttons) {
  return el('div', 'eval-modal-actions', undefined, [evalsBtn(L.evals.dismiss, closeModal), ...buttons]);
}
function stepList(kind, values) {
  return el('div', 'eval-steps', undefined, [el('div', 'label', L.evals.steps),
    el('ol', '', undefined, L.evalSteps[kind].map((step) => el('li', '', evalText(step, values || {}))))]);
}
// El coste, destacado: «≈ $0,90», «al menos $…» o «desconocido».
function costBlock(amount, partial) {
  const known = Number.isFinite(amount);
  const value = known ? (partial ? L.evalReport.atLeast + ' ' : '≈ ') + money(amount) : L.evals.unknown;
  return el('div', 'eval-cost', undefined, [
    el('span', 'eval-cost-label', L.evals.cost), el('strong', 'eval-cost-value' + (known ? '' : ' mute'), value),
    el('span', 'small mute', known ? L.evals.costHint : L.evals.costUnknownHint)
  ]);
}
function orderList(p) {
  if (!p.allow?.length) return null;
  return el('div', 'eval-orders', undefined, [
    el('div', 'label', L.evals.allowed), el('div', 'small', p.supportsAllow ? L.evalReport.permitted : L.evalReport.unsupportedAllow),
    ...p.allow.map((order) => el('div', 'mono small', order))
  ]);
}
function runConfirmation(c) {
  const p = c.plan;
  const item = asList(lastView.evals.relevant).find((i) => asList(i.evalFiles).includes(c.file));
  const names = { item: item ? item.name || item.id : L.evals.unknown, eval: evalName(c.file, item?.evalInfo?.[c.file]), n: p.candidate };
  const facts = [L.evals.assistant + ': ' + assistantName(p.assistant), p.model ? L.evals.model + ': ' + p.model : null,
    L.evals.cases + ': ' + p.cases, L.evals.trials + ': ' + p.trials, L.evals.executions + ': ' + p.runs,
    L.evals.baseline + ': ' + (p.withBaseline ? L.evals.yes : L.evals.no), L.evals.judge + ': ' + (p.judgeRuns || 0)];
  return showModal(evalText(p.candidate ? L.evals.titleRunCandidate : L.evals.titleRun, names), [
    stepList('run', p), costBlock(p.costEstimate, p.costPartial),
    el('div', 'eval-facts', facts.filter(Boolean).join(' · ')), toolFields(c), splitPlan(p.splits), el('div', 'mono small mute', c.file), orderList(p),
    el('p', 'eval-note', L.evals.hooksWarning + ' ' + L.evals.commands),
    modalActions(confirmButton(c, L.evals.confirmRun))
  ]);
}
function applyConfirmation(c) {
  const diffs = c.diff.length
    ? c.diff.map((d) => el('div', 'eval-diff-item', undefined, [
      el('div', 'mono small', d.path + ' [' + L.evalChanges[d.status] + ']'),
      d.diff ? el('pre', 'eval-diff', d.diff) : null]))
    : [el('div', 'mute small', L.evals.noDiff)];
  const confirm = c.diff.length ? evalsBtn(L.evals.confirmApply, () => approve(c), 'primary') : null;
  return showModal(evalText(L.evals.titleApply, { n: c.n, item: itemLabel(c.id) }), [
    stepList('apply'), sidesBlock(c.comparison), confirm ? forceBox(c, confirm) : null, el('div', 'label', L.evals.diffTitle), ...diffs,
    modalActions(confirm)
  ], 'wide');
}
function aiConfirmation(c) {
  const l = L.evals, p = c.plan;
  const optimize = c.kind === 'optimize';
  const author = c.kind === 'author';
  const calls = optimize ? evalText(l.budget, p) : l.calls + ': ' + (author ? (p.runs === 2 ? l.callsTwo : l.callsOne) : p.runs);
  const title = 'title' + c.kind.charAt(0).toUpperCase() + c.kind.slice(1);
  return showModal(evalText(l[title], { item: itemLabel(c.payload.id) }), [
    stepList(c.kind), costBlock(p.costEstimate),
    el('div', 'eval-facts', [workerFact(c), calls].join(' · ')), toolFields(c),
    author ? contextField(c) : null,
    optimize ? el('p', 'eval-note', l.hooksWarning) : null,
    modalActions(confirmButton(c, l.confirmAi))
  ]);
}
function caseReview(c) {
  const l = L.evals;
  const used = asList(c.context);
  return showModal(evalText(l.titleReview, { n: c.n, item: itemLabel(c.id) }), [
    used.length ? el('div', 'eval-facts', undefined, [el('b', '', l.contextUsed + ': '), el('span', 'mono', used.join(' · '))]) : null,
    ...c.cases.map((row) => casePreview(row, c)),
    modalActions(evalsBtn(l.discard, () => decideCases(c, 'discard')),
      evalsBtn(l.acceptSelected, () => decideCases(c, 'accept', [...c.selected])),
      evalsBtn(l.acceptAll, () => decideCases(c, 'accept'), 'primary'))
  ], 'wide');
}
// «Ver mejora»: el motivo y el diff de cada copia con cambios, y desde aquí probarla o aplicarla.
function improvementView(c) {
  const item = itemOf(c.id);
  const numbers = asList(item?.candidates).filter((n) => item.candidateChanges?.[n] > 0);
  const blocks = numbers.map((n) => {
    const change = asList(item.improvements).find((entry) => entry.n === n);
    return el('div', 'eval-proposal', undefined, [
      el('b', '', L.evals.candidate + ' #' + n + ' · ' + changeCount(item.candidateChanges[n])),
      change ? el('div', 'label', L.evals.rationale) : null, change ? el('p', '', change.rationale) : null,
      ...asList(change?.diff).map((d) => el('pre', 'eval-diff', d.path + '\n' + d.diff)),
      change?.truncated ? el('div', 'small', L.evals.partialDiff) : null,
      candidateButtons(item, c.id, n)
    ]);
  });
  return showModal(evalText(L.evals.titleView, { item: itemLabel(c.id) }), [...blocks, modalActions()], 'wide');
}
function confirmDialog(c) {
  if (c.kind === 'review') return caseReview(c);
  if (c.kind === 'view') return improvementView(c);
  if (c.kind === 'check-refs' || c.kind === 'candidate') return setsConfirmation(c);
  if (c.payload) return aiConfirmation(c);
  if (c.kind === 'run') return runConfirmation(c);
  if (c.kind === 'apply') return applyConfirmation(c);
  return showModal(evalText(L.evals.titleImprove, { item: c.item }), [
    stepList('improve'), el('p', 'small', copyGuide(c)),
    modalActions(evalsBtn(L.evals.confirmImprove, () => approve(c), 'primary'))
  ]);
}
`;
