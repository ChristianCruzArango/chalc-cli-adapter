// Spec 044, R42 y R43. Formulario modal para crear o editar una eval a mano y campo de archivos de
// contexto de «Crear evals con IA». El servidor valida; aquí solo se ayuda y se muestra cada error en su campo.
export const EVAL_FORM = String.raw`
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,59}$/;
function emptyForm(item) {
  const usesTarget = item?.kind === 'skill' || item?.kind === 'agent';
  return { name: '', prompt: '', expected: '', expectations: [''], files: [], checks: [], usesTarget, baseline: true, trials: 1 };
}
async function openEvalForm(key, file) {
  if (!file) return renderForm({ id: key, form: emptyForm(itemOf(key)), errors: [] });
  const r = await evalsPost('form', { file });
  if (!r.ok || !r.data) return evalsError(r);
  const names = { item: itemLabel(r.data.id), eval: evalName(file), file };
  if (r.data.readonly) {
    return showModal(evalText(L.evalForm.editTitle, names), [el('p', 'eval-note', evalText(L.evalForm.readonly, names)), modalActions()]);
  }
  renderForm({ id: r.data.id, file, revision: r.data.revision, form: r.data.form, errors: [] });
}
function input(tag, value, cls) {
  const node = el(tag, 'eval-input ' + (cls || ''));
  if (tag === 'input') node.type = 'text';
  node.value = value ?? '';
  return node;
}
const formErrors = L['evalForm'].errors; // un mapa de códigos, no una etiqueta suelta
const fieldErrors = (s, name, index) => s.errors
  .filter((e) => e.field === name && (index === undefined || e.index === undefined || e.index === index))
  .map((e) => el('div', 'eval-field-error', formErrors[e.code] || formErrors.invalid));
function field(label, help, kids) {
  return el('div', 'eval-field', undefined, [el('label', 'eval-field-label', label), help ? el('div', 'eval-field-help', help) : null, ...kids]);
}
// Una fila repetible (expectativa, archivo o comprobación) con su botón para quitarla.
function listRow(s, list, index, controls) {
  const remove = evalsBtn(L.evalForm.remove, () => { syncForm(s); s.form[list].splice(index, 1); s.errors = []; renderForm(s); }, 'sm');
  return el('div', 'eval-field-row', undefined, [el('div', 'eval-field-stack', undefined, controls), remove]);
}
function addButton(s, list, label, value) {
  if (s.form[list].length >= 10) return null;
  return evalsBtn(label, () => { syncForm(s); s.form[list].push(value); renderForm(s); }, 'sm');
}
function liveHint(node, check) {
  const hint = el('div', 'eval-field-warn', check(node.value));
  node.addEventListener('input', () => { hint.textContent = check(node.value); });
  return hint;
}
function textFields(s, item) {
  const F = L.evalForm, f = s.form, refs = s.refs;
  refs.name = input('input', f.name, 'mono');
  refs.prompt = input('textarea', f.prompt);
  refs.prompt.rows = 4;
  refs.expected = input('textarea', f.expected);
  refs.expected.rows = 3;
  refs.expected.maxLength = 2000;
  const named = (text) => item?.kind === 'skill' && text.toLowerCase().includes(item.id.toLowerCase()) ? F.namesTarget : '';
  return [
    field(F.name, F.nameHelp, [refs.name, liveHint(refs.name, (v) => !v || NAME_RE.test(v) ? '' : F.errors['invalid-name']), ...fieldErrors(s, 'name')]),
    field(F.prompt, F.promptHelp, [refs.prompt, liveHint(refs.prompt, named), ...fieldErrors(s, 'prompt')]),
    field(F.expected, F.expectedHelp, [refs.expected, ...fieldErrors(s, 'expected')])
  ];
}
// R44 y R45: opcionales. Sin indicar la partición, el caso cuenta como de prueba.
function datasetFields(s) {
  const f = s.form, refs = s.refs;
  refs.split = choice([['', L.evalSets.splitUnset], ...splitOptions()], f.split || '', 'eval-form-split', L.evalSets.split);
  const area = (value) => { const node = input('textarea', value, 'eval-reference'); node.rows = 3; node.maxLength = 4000; return node; };
  refs.referenceGood = area(f.referenceGood);
  refs.referenceBad = area(f.referenceBad);
  return [
    field(L.evalSets.split, L.evalSets.splitHelp, [refs.split, ...fieldErrors(s, 'split')]),
    field(L.evalSets.references, L.evalSets.referencesHelp, []),
    el('div', 'eval-options', undefined, [
      field(L.evalSets.referenceGood, '', [refs.referenceGood, ...fieldErrors(s, 'referenceGood')]),
      field(L.evalSets.referenceBad, '', [refs.referenceBad, ...fieldErrors(s, 'referenceBad')])])
  ];
}
function listFields(s) {
  const F = L.evalForm, f = s.form, refs = s.refs;
  refs.expectations = f.expectations.map((text) => input('input', text));
  refs.files = f.files.map((file) => ({ path: input('input', file.path, 'mono'), content: input('textarea', file.content, 'mono') }));
  refs.checks = f.checks.map((check) => {
    const kind = el('select', 'eval-input', undefined, Object.entries(F.kinds).map(([value, label]) => {
      const option = el('option', '', label);
      option.value = value;
      return option;
    }));
    kind.value = check.kind;
    return { kind, value: input('input', check.value) };
  });
  for (const file of refs.files) { file.path.placeholder = F.path; file.content.placeholder = F.content; file.content.rows = 3; }
  for (const check of refs.checks) check.value.placeholder = F.value;
  return [
    field(F.expectations, F.expectationsHelp + ' ' + F.example, [
      ...refs.expectations.flatMap((node, i) => [listRow(s, 'expectations', i, [node]), ...fieldErrors(s, 'expectations', i)]),
      addButton(s, 'expectations', F.addExpectation, '')]),
    field(F.files, F.filesHelp, [
      ...refs.files.flatMap((file, i) => [listRow(s, 'files', i, [file.path, file.content]), ...fieldErrors(s, 'files', i)]),
      addButton(s, 'files', F.addFile, { path: '', content: '' })]),
    field(F.checks, F.checksHelp, [
      ...refs.checks.flatMap((check, i) => [listRow(s, 'checks', i, [el('div', 'eval-field-row', undefined, [check.kind, check.value])]), ...fieldErrors(s, 'checks', i)]),
      addButton(s, 'checks', F.addCheck, { kind: 'output-contains', value: '' })])
  ];
}
function toggle(label, checked) {
  const box = el('input');
  box.type = 'checkbox';
  box.checked = checked;
  return { box, node: el('label', 'eval-toggle', undefined, [box, el('span', '', label)]) };
}
function optionFields(s, item) {
  const F = L.evalForm, f = s.form, refs = s.refs;
  const uses = item?.kind === 'skill' || item?.kind === 'agent'
    ? toggle(evalText(F.usesTarget, { subject: L.evalSubject[item.kind] }), f.usesTarget) : null;
  const baseline = toggle(F.baseline, f.baseline);
  refs.usesTarget = uses?.box;
  refs.baseline = baseline.box;
  refs.trials = el('select', 'eval-input', undefined, [1, 2, 3].map((n) => { const option = el('option', '', String(n)); option.value = String(n); return option; }));
  refs.trials.value = String(f.trials);
  return [
    uses ? uses.node : null,
    el('div', 'eval-options', undefined, [
      el('div', 'eval-field', undefined, [baseline.node, el('div', 'eval-field-help', F.baselineHelp), ...fieldErrors(s, 'baseline')]),
      field(F.trials, F.trialsHelp, [refs.trials, ...fieldErrors(s, 'trials')])])
  ];
}
// Los valores viven en los controles: se leen al guardar y antes de añadir o quitar una fila.
function syncForm(s) {
  const refs = s.refs, f = s.form;
  f.name = refs.name.value.trim();
  f.prompt = refs.prompt.value;
  f.expected = refs.expected.value;
  f.expectations = refs.expectations.map((node) => node.value);
  f.files = refs.files.map((file) => ({ path: file.path.value.trim(), content: file.content.value }));
  f.checks = refs.checks.map((check) => ({ kind: check.kind.value, value: check.value.value }));
  if (refs.usesTarget) f.usesTarget = refs.usesTarget.checked;
  f.baseline = refs.baseline.checked;
  f.trials = Number(refs.trials.value) || 1;
  for (const key of ['split', 'referenceGood', 'referenceBad']) {
    if (refs[key].value.trim()) f[key] = refs[key].value; else delete f[key];
  }
}
function renderForm(s) {
  const F = L.evalForm;
  const item = itemOf(s.id);
  s.refs = {};
  const names = { item: itemLabel(s.id), eval: s.file ? evalName(s.file) : '' };
  const box = showModal(evalText(s.file ? F.editTitle : F.title, names), [
    s.notice ? el('p', 'eval-msg fail', s.notice) : null,
    ...textFields(s, item), ...listFields(s), ...optionFields(s, item), ...datasetFields(s),
    ...fieldErrors(s, 'form'),
    el('div', 'eval-modal-actions', undefined, [el('span', 'small mute', F.noCost), evalsBtn(L.evals.dismiss, closeModal),
      evalsBtn(F.save, () => saveEvalForm(s), 'primary')])
  ], 'form');
  if (s.refs.name.focus && !s.file) s.refs.name.focus();
  return box;
}
async function saveEvalForm(s) {
  const F = L.evalForm;
  syncForm(s);
  const body = s.file ? { file: s.file, form: s.form, revision: s.revision } : { id: s.id, form: s.form };
  const r = await evalsPost(s.file ? 'edit' : 'create', body);
  if (r.ok && r.data?.file) {
    closeModal();
    evalsNotify(evalText(F.saved, { file: r.data.file }), false);
    return evalsRefresh();
  }
  const code = r.data?.error;
  s.errors = code === 'invalid-form' ? asList(r.data.errors) : [];
  const notices = { 'invalid-form': F.review, 'stale-preview': F.stale, 'read-only': evalText(F.readonly, { file: s.file }) };
  s.notice = Object.hasOwn(notices, code) ? notices[code] : aiError(code, r.data);
  renderForm(s);
}
// R43: archivos de contexto elegidos por el usuario. Cada cambio pide de nuevo el plan (1 o 2 llamadas y su huella).
function contextField(c) {
  const l = L.evals;
  const paths = asList(c.payload.context);
  const entry = input('input', '', 'mono');
  entry.placeholder = 'src/…';
  entry.setAttribute('list', 'eval-context-tree');
  const options = el('datalist', '', undefined, asList(c.tree).filter((path) => !paths.includes(path)).map((path) => {
    const option = el('option');
    option.value = path;
    return option;
  }));
  options.id = 'eval-context-tree';
  const add = evalsBtn(l.contextAdd, () => changeContext(c, [...paths, entry.value.trim()]));
  entry.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); add.click(); } });
  const chips = paths.map((path) => el('span', 'eval-chip', undefined, [el('code', '', path),
    evalsBtn('✕', () => changeContext(c, paths.filter((other) => other !== path)), 'eval-x')]));
  return field(l.contextLabel, l.contextHelp, [
    chips.length ? el('div', 'eval-chips', undefined, chips) : null,
    paths.length < 10 ? el('div', 'eval-field-row', undefined, [entry, options, add]) : null,
    c.contextError ? el('div', 'eval-field-error', l.contextInvalid) : null
  ]);
}
async function changeContext(c, context) {
  if (evalsUi.confirm !== c) return;
  const clean = [...new Set(context.filter(Boolean))].slice(0, 10);
  const { context: replaced, ...payload } = c.payload; // conserva la herramienta elegida
  if (clean.length) payload.context = clean;
  const r = await evalsPost('author', payload);
  if (r.data?.error === 'invalid-context') return preview({ ...c, contextError: true });
  if (r.data?.error !== 'needs-approval' || !r.data.plan || !r.data.revision) return evalsError(r);
  preview({ kind: 'author', payload, plan: r.data.plan, revision: r.data.revision, tree: r.data.tree, tools: r.data.tools });
}
`;
