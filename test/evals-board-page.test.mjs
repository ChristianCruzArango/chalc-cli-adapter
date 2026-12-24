// Spec 044, R41–R43 (T48, T50, T52). La página de evals sobre el DOM simulado: indicadores, tarjetas por tipo,
// ventana modal de aprobación, tabla de corridas, detalle, formulario de eval a mano y archivos de contexto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { client } from './helpers/evals-client.mjs';
import { LABELS } from '../catalog/live/lib/labels.mjs';

const NOW = Date.now();
const ago = (ms) => new Date(NOW - ms).toISOString();
const RUN = '20261223-073449-39g6kq';
const OLD = '20261222-225404-ab12cd';
const counts = (w, wt, wo, wot) => ({ source: 'expectations', with: { passed: w, total: wt }, without: { passed: wo, total: wot } });
const target = { kind: 'skill', id: 'validar-informe' };

function view() {
  const done = {
    id: RUN, target, evalFile: 'evals/validar-informe/commit.eval.yaml', evalLabel: 'commit-sin-veredicto', assistant: 'claude',
    status: 'done', progress: { done: 2, total: 2 }, passRate: 0, startedAt: ago(2 * 3600_000), finishedAt: ago(2 * 3600_000 - 60_000),
    diagnosis: { verdict: 'fail', findings: [] }, criteria: counts(6, 7, 2, 7), costUsd: 2.3418, costPartial: false
  };
  const old = {
    id: OLD, target, evalFile: 'evals/validar-informe/commit.eval.yaml', evalLabel: 'corrida-antigua', assistant: 'claude',
    status: 'done', progress: { done: 1, total: 1 }, passRate: 0, startedAt: ago(26 * 3600_000), finishedAt: ago(26 * 3600_000 - 1000)
  };
  const item = (kind, id, extra = {}) => ({ kind, id, name: id, evals: 0, evalFiles: [], lastRun: null, candidates: [], ...extra });
  return {
    evals: {
      summary: { own: { skill: 2, agent: 1, instructions: 1, mcp: 0, command: 0, hook: 0 }, generic: 22, withEvals: 1 },
      generic: [{ kind: 'skill', id: 'clean-code', name: 'clean-code', reason: 'catalog-generic' }],
      relevant: [
        item('instructions', 'CLAUDE.md'),
        item('skill', 'modern-web-guidance', { description: 'Recomendaciones actuales de la plataforma web.' }),
        item('agent', 'revisor-experto', { description: 'Revisa informes.' }),
        item('skill', 'validar-informe', { description: 'Valida una réplica.', evals: 1, evalFiles: [done.evalFile], lastRun: done,
          evalInfo: { [done.evalFile]: { label: 'commit-sin-veredicto', cases: 1, trials: 1, baseline: true, checks: [] } } })
      ],
      runs: [done, old]
    }
  };
}

const expectation = (i, status, detail) => ({ id: 'e' + i, kind: 'expectation', text: 'Expectativa ' + i, status, detail });
function detail() {
  const base = view().evals.runs[0];
  const results = (statuses) => [...statuses.map((s, i) => expectation(i, s, 'cita ' + i)),
    { id: 'uses-target', kind: 'skill-used', skill: 'validar-informe', used: true, status: statuses === WITH ? 'pass' : 'fail' }];
  return { ...base, trials: [
    { case: 'commit-sin-veredicto', attempt: 1, variant: 'with', outcome: 'fail', output: 'Respuesta con la skill', results: results(WITH), trajectory: {} },
    { case: 'commit-sin-veredicto', attempt: 1, variant: 'without', outcome: 'fail', output: 'Respuesta sin la skill', results: results(WITHOUT), trajectory: {} }
  ] };
}
const WITH = ['pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'fail'];
const WITHOUT = ['pass', 'pass', 'fail', 'fail', 'fail', 'fail', 'fail'];
const PLAN = { assistant: 'claude', queryCount: 0, runsPerQuery: 3, runs: 2, rewrites: 0, costEstimate: 0.9 };

function respond(overrides = {}) {
  return (url, body) => {
    const action = url.replace('/evals/', '');
    if (Object.hasOwn(overrides, action)) return overrides[action](body);
    if (url.startsWith('/evals/run/')) return { data: url.includes(OLD) ? { ...view().evals.runs[1], trials: [] } : detail() };
    if (action === 'author' && !body.confirm) return { status: 400, data: { error: 'needs-approval', plan: PLAN, revision: 'r1', tree: ['src/a.mjs', 'docs/b.md'] } };
    return { status: 202, data: { ok: true } };
  };
}
const withClass = (ui, cls, root) => ui.nodes(root).filter((n) => n.className?.split(' ').includes(cls));
const card = (ui, name) => withClass(ui, 'eval-card').find((c) => withClass(ui, 'eval-name', c)[0].textContent === name);
const dialog = (ui) => ui.nodes().find((n) => n.attributes?.role === 'dialog');
const buttonIn = (ui, root, label) => ui.nodes(root).find((n) => n.tag === 'button' && n.textContent === label);
const RAW_ID = /\b(?:skill|agent|instructions):[\w.-]+|uses-target/;

test('R41: el resumen son indicadores y «Validar evals» va en el encabezado', () => {
  for (const lang of ['es', 'en']) {
    const l = LABELS[lang].evals;
    const ui = client(lang, view(), respond());
    const tiles = withClass(ui, 'eval-tile');
    assert.equal(tiles.length, 4, lang);
    assert.match(ui.text(tiles[0]), new RegExp(l.tileOwn + ' 4 2 skills · 1 ' + LABELS[lang].evalKinds.agent));
    assert.match(ui.text(tiles[1]), new RegExp(l.tileGeneric + ' 22'));
    assert.match(ui.text(tiles[2]), new RegExp(l.tileWithEvals + ' 1'));
    assert.match(ui.text(tiles[3]), new RegExp(l.tileLastRun + ' .*2 h'));
    const head = withClass(ui, 'eval-head')[0];
    assert.ok(buttonIn(ui, head, l.lint), 'validar va en el encabezado');
    assert.ok(ui.text(head).includes(l.intro));
  }
});

test('R41: tarjetas agrupadas por tipo, con descripción, estado y una sola acción principal', () => {
  const l = LABELS.es.evals;
  const ui = client('es', view(), respond());
  const groups = withClass(ui, 'eval-group');
  assert.deepEqual(groups.map((g) => g.children[0].textContent), ['Skills · 2', 'Agentes · 1', 'Instrucciones · 1']);
  assert.deepEqual(withClass(ui, 'eval-name', groups[0]).map((n) => n.textContent), ['modern-web-guidance', 'validar-informe']);
  for (const node of withClass(ui, 'eval-card')) {
    assert.ok(withClass(ui, 'primary', node).length <= 1, 'una acción principal por tarjeta');
    assert.ok(withClass(ui, 'eval-desc', node)[0].textContent, 'toda tarjeta dice qué es');
  }
  const empty = card(ui, 'modern-web-guidance');
  assert.match(ui.text(empty), /Recomendaciones actuales/);
  assert.equal(withClass(ui, 'eval-state', empty)[0].children[1].textContent, 'Sin evals');
  assert.equal(withClass(ui, 'primary', empty)[0].textContent, l.authorAi);
  assert.ok(buttonIn(ui, withClass(ui, 'eval-card-foot', empty)[0], l.manual), '«Crear a mano» junto a la acción principal');
  const measured = card(ui, 'validar-informe');
  const state = withClass(ui, 'eval-state', measured)[0];
  assert.equal(state.children[1].textContent, 'Aporta +57 pts (con 86 % · sin 29 %)');
  assert.match(state.className, /\bt-ok\b/);
  assert.equal(withClass(ui, 'primary', measured)[0].textContent, l.improveAi, 'con fallos → mejorar con IA');
  // El menú «⋯» explica cada acción secundaria en una línea.
  const menu = withClass(ui, 'eval-menu', measured)[0];
  assert.equal(menu.tag, 'details');
  const items = withClass(ui, 'eval-menu-item', menu);
  assert.ok(items.length >= 5);
  for (const row of items) assert.ok(row.children[1].textContent.length > 10, row.children[0].textContent);
  assert.ok(buttonIn(ui, menu, l.manualNew) && buttonIn(ui, menu, l.draft) && buttonIn(ui, menu, l.activate) && buttonIn(ui, menu, l.exclude));
  assert.equal(buttonIn(ui, withClass(ui, 'eval-menu', card(ui, 'revisor-experto'))[0], l.activate), undefined, 'activación solo en skills');
  assert.doesNotMatch(ui.text(), RAW_ID);
});

test('R41: la aprobación es una ventana modal con título llano, pasos y coste; Esc la cierra', async () => {
  const l = LABELS.es.evals;
  const ui = client('es', view(), respond());
  assert.equal(dialog(ui), undefined);
  await buttonIn(ui, card(ui, 'modern-web-guidance'), l.authorAi).click();
  const box = dialog(ui);
  assert.ok(box, 'role="dialog"');
  assert.equal(box.attributes['aria-modal'], 'true');
  const title = ui.nodes(box).find((n) => n.id === box.attributes['aria-labelledby']);
  assert.equal(title.textContent, 'Crear evals con IA para modern-web-guidance');
  assert.equal(withClass(ui, 'eval-steps', box)[0].children[1].children.length, 3, 'qué pasará en tres pasos');
  assert.equal(withClass(ui, 'eval-cost-value', box)[0].textContent, '≈ $0,90');
  assert.ok(buttonIn(ui, box, l.confirmAi) && buttonIn(ui, box, l.dismiss));
  assert.doesNotMatch(ui.text(box), RAW_ID);
  // Sobrevive a un repintado sin rearmarse (no se pierde lo escrito ni el foco).
  ui.render(view());
  assert.equal(dialog(ui), box);
  const backdrop = withClass(ui, 'eval-backdrop')[0];
  let prevented = false;
  backdrop.keydown({ key: 'Escape', preventDefault() { prevented = true; } });
  assert.ok(prevented);
  assert.equal(dialog(ui), undefined);
  // Sin historial el coste se dice desconocido, no «$0».
  const unknown = client('es', view(), respond({ author: () => ({ status: 400, data: { error: 'needs-approval', plan: { ...PLAN, costEstimate: null }, revision: 'r' } }) }));
  await buttonIn(unknown, card(unknown, 'modern-web-guidance'), l.authorAi).click();
  assert.equal(withClass(unknown, 'eval-cost-value', dialog(unknown))[0].textContent, l.unknown);
});

test('R41: las corridas son una tabla con fecha relativa, estado en pastilla y la métrica de expectativas', () => {
  for (const lang of ['es', 'en']) {
    const l = LABELS[lang];
    const ui = client(lang, view(), respond());
    const table = withClass(ui, 'eval-table')[0];
    assert.equal(table.tag, 'table');
    assert.equal(ui.nodes(table).filter((n) => n.tag === 'th').length, 8);
    const rows = withClass(ui, 'eval-run', table);
    assert.equal(rows.length, 2);
    const time = ui.nodes(rows[0]).find((n) => n.tag === 'time');
    assert.match(time.textContent, /2 h/);
    assert.ok(time.title, 'la fecha absoluta queda de título');
    assert.ok(withClass(ui, 'pill', rows[0]).some((n) => n.textContent === l.evalRunStates.fail));
    const metric = withClass(ui, 'eval-metric', rows[0])[0];
    assert.match(metric.children[0].textContent, /86 ?% · .*29 ?% · \+57/);
    assert.deepEqual(metric.children.slice(1).map((n) => n.children[0].style.width), ['86%', '29%'], 'dos mini barras');
    assert.match(ui.text(rows[0]), /\$2[.,]34/);
    // Una corrida antigua sin datos de expectativas muestra «—», nunca «0 %».
    assert.equal(rows[1].children[4].children[0].textContent, '—');
    assert.doesNotMatch(ui.text(rows[1]), /\b0 ?%/);
    assert.doesNotMatch(ui.text(table), /✖ con|✖ with/);
  }
});

test('R41: el detalle compara con y sin en expectativas, agrupa el diagnóstico y no enseña ids crudos', async () => {
  const l = LABELS.es;
  const ui = client('es', view(), respond());
  await ui.button(l.evals.detail).click();
  const box = withClass(ui, 'eval-detail')[0];
  const rows = withClass(ui, 'eval-compare-row', box);
  assert.deepEqual(rows.map((r) => [r.children[0].textContent, r.children[2].textContent]),
    [['Con la skill', '6/7 (86 %)'], ['Sin la skill', '2/7 (29 %)']]);
  assert.equal(withClass(ui, 'eval-contrib', box)[0].textContent, 'La skill aporta +57 pts');
  assert.match(ui.text(box), /Con la skill se cumplen 6 de 7 expectativas\./);
  // Un renglón por causa: 4 aportan, 2 no distinguen, 1 falla siempre.
  const groups = withClass(ui, 'eval-groups', box)[0].children;
  assert.deepEqual(groups.map((g) => g.children[0].textContent), [l.evalTags.never, l.evalTags.same, l.evalTags.gain]);
  assert.match(groups[1].children[1].textContent, /^2 de 7 se cumplen también sin la skill: el caso es demasiado fácil\. Sugerencia:/);
  assert.match(groups[0].children[1].textContent, /^1 de 7 falla con y sin la skill/);
  // La tabla: texto, ✔/✖ con, ✔/✖ sin, etiqueta y evidencia desplegable.
  const table = withClass(ui, 'eval-table', box)[0];
  const body = ui.nodes(table).find((n) => n.tag === 'tbody').children;
  assert.equal(body.length, 8);
  assert.deepEqual(body[2].children.slice(1).map((c) => c.children[0].textContent), ['✔', '✖', l.evalTags.gain]);
  const evidence = withClass(ui, 'eval-evidence', body[2])[0];
  assert.equal(evidence.tag, 'details');
  assert.deepEqual(ui.nodes(evidence).filter((n) => n.tag === 'blockquote').map((n) => n.textContent), ['con: cita 2', 'sin: cita 2']);
  assert.equal(body[7].children[0].children[0].textContent, 'Usa la skill validar-informe');
  // «Ver respuesta con / sin», y «Mejorar con IA» con su explicación.
  const answers = withClass(ui, 'eval-answer', box);
  assert.deepEqual(answers.map((a) => ui.text(a.children[0]).trim()), ['Ver respuesta con la skill', 'Ver respuesta sin la skill']);
  assert.ok(ui.text(answers[1]).includes('Respuesta sin la skill'));
  const improve = withClass(ui, 'eval-improve', box)[0];
  assert.equal(improve.children[0].textContent, l.evals.improveAi);
  assert.equal(improve.children[1].textContent, l.evals.improveAiHelp);
  for (const node of ui.nodes(box)) {
    assert.doesNotMatch(String(node.textContent ?? ''), RAW_ID);
    assert.doesNotMatch(String(node.title ?? ''), RAW_ID);
  }
});

test('R41: el detalle de una corrida sin resultados medibles muestra «—» y no porcentajes', async () => {
  const ui = client('es', view(), respond());
  await ui.nodes().filter((n) => n.tag === 'button' && n.textContent === LABELS.es.evals.detail)[1].click();
  const box = withClass(ui, 'eval-detail')[0];
  assert.equal(withClass(ui, 'eval-compare-none', box)[0].textContent, '—');
  assert.doesNotMatch(ui.text(box), /\b0 ?%/);
});

const fields = (ui) => {
  const box = dialog(ui);
  const of = (tag) => ui.nodes(box).filter((n) => n.tag === tag);
  // El recorrido es por niveles: los desplegables se distinguen por sus opciones (intentos = 1, 2 y 3).
  const isTrials = (n) => n.children.length === 3 && n.children[0].value === '1';
  return {
    box, inputs: of('input').filter((n) => n.type === 'text'), areas: of('textarea'), checks: of('input').filter((n) => n.type === 'checkbox'),
    kinds: of('select').filter((n) => !isTrials(n) && !n.className.includes('eval-form-split')), trials: of('select').find(isTrials)
  };
};

test('R42: «Crear a mano» abre el formulario y guarda con POST /evals/create; los errores van junto a su campo', async () => {
  const l = LABELS.es;
  let attempt = 0;
  const ui = client('es', view(), respond({
    create: () => (attempt++ ? { status: 200, data: { ok: true, file: 'evals/modern-web-guidance/sin-commit.eval.yaml' } }
      : { status: 400, data: { error: 'invalid-form', errors: [{ field: 'name', code: 'exists' }, { field: 'expectations', index: 1, code: 'too-long' }] } })
  }));
  await buttonIn(ui, card(ui, 'modern-web-guidance'), l.evals.manual).click();
  let form = fields(ui);
  assert.equal(form.box.attributes.role, 'dialog');
  assert.equal(ui.nodes(form.box).find((n) => n.id === 'eval-modal-title').textContent, 'Nueva eval a mano para modern-web-guidance');
  assert.ok(ui.text(form.box).includes(l.evalForm.example), 'ejemplo bueno y malo de expectativa');
  assert.ok(ui.text(form.box).includes(l.evalForm.noCost));
  // Validación en vivo del nombre y aviso si el encargo nombra la skill.
  const [name] = form.inputs;
  name.value = 'Mal Nombre';
  name.input();
  assert.ok(ui.text(form.box).includes(l.evalForm.errors['invalid-name']));
  name.value = 'sin-commit';
  name.input();
  assert.ok(!ui.text(form.box).includes(l.evalForm.errors['invalid-name']));
  form.areas[0].value = 'Usa modern-web-guidance para esto';
  form.areas[0].input();
  assert.ok(ui.text(form.box).includes(l.evalForm.namesTarget));
  form.areas[0].value = 'Maqueta la portada';
  form.areas[1].value = 'Una portada accesible';
  form.inputs[1].value = 'Usa etiquetas semánticas';
  // Añadir una fila conserva lo ya escrito.
  await buttonIn(ui, form.box, l.evalForm.addExpectation).click();
  form = fields(ui);
  assert.deepEqual(form.inputs.map((n) => n.value), ['sin-commit', 'Usa etiquetas semánticas', '']);
  form.inputs[2].value = 'No usa tablas para maquetar';
  await buttonIn(ui, form.box, l.evalForm.addCheck).click();
  form = fields(ui);
  form.kinds[0].value = 'output-not-contains';
  form.inputs[3].value = '<table';
  form.trials.value = '2';
  form.checks.at(-1).checked = false;
  await buttonIn(ui, form.box, l.evalForm.save).click();
  assert.deepEqual(ui.calls.at(-1), ['/evals/create', { id: 'skill:modern-web-guidance', form: {
    name: 'sin-commit', prompt: 'Maqueta la portada', expected: 'Una portada accesible',
    expectations: ['Usa etiquetas semánticas', 'No usa tablas para maquetar'], files: [],
    checks: [{ kind: 'output-not-contains', value: '<table' }], usesTarget: true, baseline: false, trials: 2 } }]);
  // El servidor rechazó: cada error aparece una vez, la ventana sigue abierta y nada se perdió.
  form = fields(ui);
  const errors = withClass(ui, 'eval-field-error', form.box).map((n) => n.textContent);
  assert.deepEqual(errors, [l.evalForm.errors.exists, l.evalForm.errors['too-long']]);
  assert.equal(form.inputs[2].value, 'No usa tablas para maquetar');
  await buttonIn(ui, form.box, l.evalForm.save).click();
  assert.equal(dialog(ui), undefined, 'al guardar se cierra');
  assert.ok(ui.text().includes('evals/modern-web-guidance/sin-commit.eval.yaml'));
});

test('R42: «Editar» rellena el formulario, guarda con la huella y avisa si la eval cambió o no es representable', async () => {
  const l = LABELS.es;
  const file = 'evals/validar-informe/commit.eval.yaml';
  const form = { name: 'commit', prompt: 'P', expected: 'E', expectations: ['uno'], files: [{ path: 'a.txt', content: 'x' }],
    checks: [{ kind: 'file-exists', value: 'a.txt' }], usesTarget: true, baseline: true, trials: 1 };
  const ui = client('es', view(), respond({
    form: () => ({ status: 200, data: { id: 'skill:validar-informe', form, revision: 'huella-1' } }),
    edit: () => ({ status: 409, data: { error: 'stale-preview' } })
  }));
  await buttonIn(ui, card(ui, 'validar-informe'), l.evals.edit).click();
  assert.deepEqual(ui.calls.at(-1), ['/evals/form', { file }]);
  const open = fields(ui);
  assert.deepEqual(open.inputs.map((n) => n.value), ['commit', 'uno', 'a.txt', 'a.txt']);
  assert.equal(open.kinds[0].value, 'file-exists');
  open.areas[0].value = 'Encargo nuevo';
  await buttonIn(ui, open.box, l.evalForm.save).click();
  assert.deepEqual(ui.calls.at(-1), ['/evals/edit', { file, form: { ...form, prompt: 'Encargo nuevo' }, revision: 'huella-1' }]);
  assert.ok(ui.text(dialog(ui)).includes(l.evalForm.stale), 'conflicto: no se escribe y se avisa');
  // Solo lectura: sin campos ni botón de guardar, con el aviso de editar el archivo.
  const locked = client('es', view(), respond({ form: () => ({ status: 200, data: { id: 'skill:validar-informe', readonly: true } }) }));
  await buttonIn(locked, card(locked, 'validar-informe'), l.evals.edit).click();
  const box = dialog(locked);
  assert.ok(locked.text(box).includes('Edítala en el archivo ' + file));
  assert.equal(buttonIn(locked, box, l.evalForm.save), undefined);
  assert.equal(locked.nodes(box).filter((n) => n.tag === 'textarea').length, 0);
});

test('R43: el modal de «Crear evals con IA» admite archivos de contexto y los envía al confirmar', async () => {
  const l = LABELS.es.evals;
  const ui = client('es', view(), respond({
    author: (body) => {
      if (body.confirm) return { status: 202, data: { ok: true } };
      if (body.context?.includes('.env')) return { status: 400, data: { error: 'invalid-context', path: '.env' } };
      const plan = { ...PLAN, runs: body.context ? 1 : 2, context: body.context };
      return { status: 400, data: { error: 'needs-approval', plan, revision: body.context ? 'con' : 'sin', tree: ['src/a.mjs', 'docs/b.md'] } };
    }
  }));
  await buttonIn(ui, card(ui, 'modern-web-guidance'), l.authorAi).click();
  let box = dialog(ui);
  assert.ok(ui.text(box).includes(l.callsTwo), 'sin contexto: 2 llamadas');
  assert.ok(ui.text(box).includes(l.contextHelp));
  const options = ui.nodes(box).find((n) => n.tag === 'datalist').children.map((n) => n.value);
  assert.deepEqual(options, ['src/a.mjs', 'docs/b.md'], 'autocompletado desde el árbol');
  ui.nodes(box).find((n) => n.tag === 'input').value = 'src/a.mjs';
  await buttonIn(ui, box, l.contextAdd).click();
  assert.deepEqual(ui.calls.at(-1), ['/evals/author', { id: 'skill:modern-web-guidance', context: ['src/a.mjs'] }]);
  box = dialog(ui);
  assert.ok(ui.text(box).includes(l.callsOne), 'con contexto: 1 llamada');
  assert.deepEqual(withClass(ui, 'eval-chip', box).map((n) => n.children[0].textContent), ['src/a.mjs']);
  // Una ruta no admitida se dice en el campo y no cambia la lista.
  ui.nodes(box).find((n) => n.tag === 'input').value = '.env';
  await buttonIn(ui, box, l.contextAdd).click();
  box = dialog(ui);
  assert.ok(ui.text(box).includes(l.contextInvalid));
  assert.deepEqual(withClass(ui, 'eval-chip', box).map((n) => n.children[0].textContent), ['src/a.mjs']);
  await buttonIn(ui, box, l.confirmAi).click();
  assert.deepEqual(ui.calls.at(-1), ['/evals/author', { id: 'skill:modern-web-guidance', context: ['src/a.mjs'], confirm: true, revision: 'con' }]);
  assert.equal(dialog(ui), undefined);
});

test('R43: al revisar una propuesta se ven los archivos usados como contexto', async () => {
  const l = LABELS.es.evals;
  const data = view();
  data.evals.relevant[1].proposals = [{ n: 1, cases: ['notas'] }];
  const cases = [{ name: 'notas', prompt: 'Resume', expected: 'Resumen', expectations: ['Agrupa'], files: {}, checks: [{ id: 'c1', kind: 'file-exists', path: 'NOTAS.md' }] }];
  const ui = client('es', data, respond({ review: () => ({ status: 200, data: { cases, context: ['src/a.mjs', 'docs/b.md'], revision: 'r' } }) }));
  const owner = card(ui, 'modern-web-guidance');
  assert.equal(withClass(ui, 'primary', owner)[0].textContent, l.review, 'con propuesta pendiente, la acción principal es revisarla');
  await withClass(ui, 'primary', owner)[0].click();
  const box = dialog(ui);
  assert.equal(ui.nodes(box).find((n) => n.id === 'eval-modal-title').textContent, 'Propuesta #1 para modern-web-guidance');
  assert.match(ui.text(box), new RegExp(l.contextUsed + ': +src/a.mjs · docs/b.md'));
  assert.ok(ui.text(box).includes('Existe el archivo NOTAS.md'), 'las comprobaciones se leen en lenguaje llano');
  assert.doesNotMatch(ui.text(box), /"kind"|c1/);
});
