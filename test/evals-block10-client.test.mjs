// Spec 044, T30. Cliente real de la página con DOM y respuestas HTTP simulados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LABELS } from '../catalog/live/lib/labels.mjs';
import { client } from './helpers/evals-client.mjs';

const key = 'skill:notas';
const item = { kind: 'skill', id: 'notas', name: 'Notas', evalFiles: [], candidates: [] };
const summary = { own: { skill: 7, agent: 1, instructions: 2, hook: 0, command: 0, mcp: 0 }, generic: 12, withEvals: 2 };
const view = (data, runs = []) => ({ evals: { summary, relevant: [{ ...item, ...data }], generic: [], runs } });
const cases = ['uno', 'dos'].map(name => ({ name, prompt: 'Escribe <script>', expected: 'resultado', expectations: ['revisa'], files: { 't.txt': '<b>' } }));
// R41: las aprobaciones y la revisión viven en una ventana modal; estos ayudantes la localizan en el DOM simulado.
const tagged = (ui, cls, root) => ui.nodes(root).filter(n => n.className?.split(' ').includes(cls));
const dialog = ui => ui.nodes().find(n => n.attributes?.role === 'dialog');
const title = ui => ui.nodes(dialog(ui)).find(n => n.id === 'eval-modal-title').textContent;
const within = (ui, root, label) => ui.nodes(root).find(n => n.tag === 'button' && n.textContent === label);
const tiles = ui => tagged(ui, 'eval-tile').map(n => n.children.slice(1).map(k => k.textContent));
const preview = { status: 400, data: { error: 'needs-approval', revision: 'abc', plan: { runs: 1, assistant: 'claude', costEstimate: 0.25 } } };
for (const lang of ['es', 'en']) test('R29–R30: resumen, aprobación explícita y selección persistente ' + lang, async () => {
  const l = LABELS[lang].evals;
  const ui = client(lang, view({}), (url, body) => {
    if (url.endsWith('/review')) return { data: { cases, revision: 'abc' } };
    if (url.endsWith('/author') && !body.confirm) return preview;
    return { data: { ok: true } };
  });
  // R41: el resumen ya no es una frase sino indicadores (propias con su desglose, genéricas y con evals).
  if (lang === 'es') assert.deepEqual(tiles(ui).slice(0, 3), [['10', '7 skills · 1 agente · 2 instrucciones'], ['12', l.tileGenericHint], ['2', 'de 10 tuyas']]);
  assert.ok(ui.button(l.authorAi).className.includes('primary'));
  await ui.click(l.authorAi);
  assert.deepEqual(ui.calls, [['/evals/author', { id: key }]]);
  // R41: el coste va destacado y redondeado en la ventana modal («≈ $0,25»), no con cuatro decimales.
  assert.equal(tagged(ui, 'eval-cost-value', dialog(ui))[0].textContent, lang === 'es' ? '≈ $0,25' : '≈ $0.25');
  await ui.click(l.confirmAi);
  assert.deepEqual(ui.calls.at(-1), ['/evals/author', { id: key, confirm: true, revision: 'abc' }]);
  assert.equal(dialog(ui), undefined);
  const next = view({ proposals: [{ n: 1, cases: ['uno', 'dos'] }] });
  ui.render(next);
  await ui.click(l.review);
  for (const term of ['uno','dos','Escribe <script>', 'resultado', 'revisa', 't.txt', '<b>']) assert.ok(ui.text().includes(term));
  const boxes = ui.nodes().filter(n => n.type === 'checkbox');
  boxes[0].checked = false;
  boxes[0].change();
  ui.render(next);
  assert.equal(ui.nodes(dialog(ui)).find(n => n.type === 'checkbox'), boxes[0], 'la ventana sobrevive al repintado');
  await ui.click(l.acceptSelected);
  assert.deepEqual(ui.calls.at(-1), ['/evals/accept', { id: key, n: 1, revision: 'abc', names: ['dos'] }]);
  await ui.click(l.review);
  await ui.click(l.discard);
  assert.deepEqual(ui.calls.at(-1), ['/evals/discard', { id: key, n: 1, revision: 'abc' }]);
});

test('R32, R33: diagnóstico prioritario, evidencia, crítica y candidato probado con su número', async () => {
  const l = LABELS.es.evals;
  const run = { id: 'run', target: item, status: 'done', passRate: 1, progress: { done: 1, total: 1 }, evalFile: 'x',
    diagnosis: { verdict: 'fail', findings: [{ id: 'a', code: 'empeora', text: 'prueba' }] },
    trials: [{ outcome: 'fail', variant: 'with', results: [{ kind: 'expectation', text: 'Debe citar', status: 'fail', detail: '<evidencia>' }],
      critique: [{ text: 'vaga', reason: 'sin criterio' }] }] };
  const next = view({ evalFiles: ['x'], candidates: [1, 2], candidateChanges: { 1: 1, 2: 1 }, improvements: [{ n: 1, rationale: 'explicación', diff: [{ path: 'archivo', diff: '+línea' }] }] }, [run]);
  const ui = client('es', next, url => url.endsWith('.json') ? { data: run } : preview);
  await ui.click(l.detail);
  const box = tagged(ui, 'eval-detail')[0];
  for (const term of ['✖ No cumple', 'Debe citar', '<evidencia>', 'vaga', 'sin criterio']) assert.ok(ui.text(box).includes(term), term);
  // R41: el diagnóstico ya no lista cada hallazgo crudo; agrupa las expectativas por causa, un renglón con su recuento.
  const groups = tagged(ui, 'eval-groups', box)[0].children;
  assert.equal(groups.length, 1);
  assert.match(groups[0].children[1].textContent, /^1 de 1 /);
  const improve = tagged(ui, 'eval-improve', box)[0];
  assert.ok(improve.children[0].className.includes('primary'));
  await improve.children[0].click();
  assert.deepEqual(ui.calls.at(-1), ['/evals/improve-ai', { id: key, runId: 'run' }]);
  assert.equal(title(ui), 'Mejorar Notas con IA');
  await within(ui, dialog(ui), l.dismiss).click();
  await ui.click(l.close);
  // R41: el motivo y el diff de la copia se leen en «Ver mejora», y desde ahí se prueba ese candidato.
  assert.ok(!ui.text().includes('explicación'));
  await ui.click(l.viewImprovement);
  for (const term of ['explicación', 'archivo\n+línea', 'Candidato #1']) assert.ok(ui.text(dialog(ui)).includes(term), term);
  await within(ui, dialog(ui), l.runCandidate).click();
  assert.deepEqual(ui.calls.at(-1), ['/evals/plan', { file: 'x', candidate: 1 }]);
});

test('R34: revisión de consultas, recuento, progreso y descripción final', async () => {
  const l = LABELS.es.evals;
  const batch = { n: 2, queries: [{ query: 'activa', should: true }, { query: 'cercana', should: false }] };
  const ui = client('es', view({ batches: [batch] }), () => ({ ...preview, data: { ...preview.data, plan: { runs: 192, rewrites: 3 } } }));
  for (const term of ['activa','cercana']) assert.ok(ui.text().includes(term));
  await ui.click(l.optimize);
  assert.deepEqual(ui.calls[0], ['/evals/optimize', { id: key, queries: 2 }]);
  assert.match(ui.text(), /192.*3/);
  const first = { description: 'anterior', iteration: 0, train: 0.7, test: 0.5 };
  const best = { description: 'siguiente', iteration: 1, train: 0.9, test: 1 };
  ui.render(view({ optimize: { status: 'done', n: 2, history: [first, best], best } }));
  for (const term of ['70 %','50 %','90 %','100 %','anterior','siguiente']) assert.ok(ui.text().includes(term), term);
});

test('R29, R35: aviso al fallar y estilos incluidos en el documento sin HTML de la propuesta', async () => {
  const { pageHtml } = await import(new URL('../catalog/live/lib/page.mjs', import.meta.url).href);
  const html = pageHtml('es');
  // R41: el diagnóstico se pinta agrupado (`.eval-groups`) y las aprobaciones en una ventana modal.
  for (const selector of ['.eval-groups', '.eval-proposal', '.eval-optimization', '.eval-check blockquote', '.eval-modal', '.eval-backdrop']) assert.ok(html.includes(selector), selector);
  const l = LABELS.es.evals;
  const ui = client('es', view({}), () => ({ status: 400, data: { error: 'no-assistant' } }));
  await ui.click(l.activate);
  assert.deepEqual(ui.calls, [['/evals/queries', { id: key }]]);
  assert.ok(ui.text().includes(l.noAssistant));
  assert.equal(ui.button(l.confirmAi), undefined);
  ui.render(view({ ai: { status: 'failed', reason: 'invalid-queries' } }));
  assert.ok(ui.text().includes(LABELS.es.evalErrors['invalid-queries']));
});

test('R30: revisar todos los casos, validar una selección vacía y confirmar todos', async () => {
  const l = LABELS.en.evals;
  const proposed = [{ ...cases[0], checks: [{ kind: 'diff-empty' }] }];
  const state = view({ proposals: [{ n: 3, cases: ['uno'] }] });
  const ui = client('en', state, url => url.endsWith('review') ? { data: { cases: proposed, revision: 'r' } } : { data: { ok: true } });
  assert.ok(ui.text().includes('Proposal #3 · uno'));
  await ui.click(l.review);
  // R41: la ventana titula con el nombre del elemento y dice cada comprobación en lenguaje llano, sin su tipo crudo.
  assert.equal(title(ui), 'Proposal #3 for Notas');
  assert.ok(ui.text(dialog(ui)).includes('• ' + LABELS.en.evalRowText['diff-empty']));
  assert.ok(!ui.text().includes('diff-empty'));
  const box = ui.nodes(dialog(ui)).find(n => n.type === 'checkbox');
  assert.equal(box.tag, 'input');
  assert.equal(box.checked, true);
  box.checked = false;
  box.change();
  await ui.click(l.acceptSelected);
  assert.equal(ui.calls.length, 1);
  assert.ok(ui.text().includes(l.noCases));
  await ui.click(l.acceptAll);
  assert.deepEqual(ui.calls.at(-1), ['/evals/accept', { id: key, n: 3, revision: 'r' }]);
  assert.ok(ui.text().includes(l.accepted));
  assert.equal(dialog(ui), undefined);
});

test('R34: confirma el lote y explica estados pendientes, errores y empate', async () => {
  const l = LABELS.es.evals;
  const batch = { n: 2, queries: [{ query: 'pedido', should: true }, { query: 'otra', should: false }] };
  const state = view({ batches: [batch] });
  const ui = client('es', state, (_,body) => body.confirm ? { status: 202, data: { ok: true } }
    : { ...preview, data: { ...preview.data, plan: { runs: 192, rewrites: 3, assistant: 'claude' } } });
  for (const term of ['Consultas #2 (2)', l.triggerYes + ' · pedido', l.triggerNo + ' · otra']) assert.ok(ui.text().includes(term),term);
  await ui.click(l.optimize);
  // R41: título llano con el nombre (nunca la clave cruda), los pasos de lo que pasará y el coste destacado.
  const box = dialog(ui);
  assert.equal(title(ui), 'Optimizar la activación de Notas');
  assert.ok(!ui.text(box).includes(key));
  assert.deepEqual(tagged(ui, 'eval-steps', box)[0].children[1].children.map(n => n.textContent), LABELS.es.evalSteps.optimize);
  assert.equal(tagged(ui, 'eval-cost-value', box)[0].textContent, l.unknown);
  for (const term of ['Hasta 192 ejecuciones y 3 reescrituras', l.hooksWarning]) assert.ok(ui.text(box).includes(term),term);
  await ui.click(l.confirmAi);
  assert.deepEqual(ui.calls.at(-1), ['/evals/optimize', { id: key, queries: 2, revision: 'abc', confirm: true }]);
  const score = { iteration: 0, description: 'vieja', train: 0.75, test: 0.25 };
  ui.render(view({ optimize: { status: 'running', history: [score] } }));
  assert.ok(ui.text().includes(l.working));
  assert.ok(ui.text().includes('Iteración 0 · Ajuste 75 % · Prueba 25 %'));
  assert.ok(!ui.text().includes(l.noGain));
  ui.render(view({ optimize: { status: 'done', history: [score], best: score, n: null } }));
  for (const term of [l.noGain, 'Antes · vieja', 'Después · vieja']) assert.ok(ui.text().includes(term),term);
  assert.ok(!ui.text().includes(l.working));
  for (const [reason, msg] of [['spawn-failed', l.unavailable], ['unknown-item', l.invalidItem], ['unsafe', l.unsafe], ['bad', l.actionError]]) {
    ui.render(view({ ai: { status: 'failed', reason } }));
    assert.ok(ui.text().includes(msg),reason);
  }
});

test('R33: aplicar la versión explicada pide su propio diff y las mejoras no activan la optimización para agentes', async () => {
  const l = LABELS.en.evals;
  const data = { kind: 'agent', evalFiles: ['x'], candidates: [1,2], candidateChanges: { 1: 1, 2: 1 },
    improvements: [{ n: 1, rationale: 'falta A', diff: [{ path: 'a.md', diff: '+Añadido' }], truncated: true }] };
  const ui = client('en', view(data), () => ({ ...preview, data: { ...preview.data, diff: [] } }));
  assert.equal(ui.button(l.activate), undefined);
  // R41: con evals, «Crear evals con IA» queda como acción secundaria del menú «⋯», nunca como principal.
  assert.equal(ui.button(l.authorAi), within(ui, tagged(ui, 'eval-menu')[0], l.authorAi));
  assert.ok(!ui.button(l.authorAi).className.includes('primary'));
  // R41: el motivo y el diff de la mejora se leen en la ventana «Ver mejora»; aplicar desde ahí usa ese número.
  await ui.click(l.viewImprovement);
  assert.equal(title(ui), 'Proposed improvement for Notas');
  for (const phrase of [l.partialDiff, 'a.md\n+Añadido', l.rationale, 'falta A', 'Candidate #1']) assert.ok(ui.text(dialog(ui)).includes(phrase),phrase);
  await within(ui, dialog(ui), l.apply).click();
  assert.deepEqual(ui.calls[0], ['/evals/apply', { id: 'agent:notas', n: 1 }]);
  assert.equal(ui.button(l.confirmApply), undefined);
});

test('R29, R30, R35: la revisión mantiene la selección y no confunde aprobar, descartar y cerrar', async () => {
  const l = LABELS.en.evals;
  const proposals = [{ n: 4, cases: ['uno','dos'] }];
  const board = view({ proposals });
  board.evals.summary = { ...summary, own: {} };
  const error = { status: 409, data: { error: 'stale-preview' } };
  let response = error;
  const ui = client('en', board, () => response);
  // R41: el resumen son indicadores; sin propias el primero marca 0 y no lleva desglose.
  assert.deepEqual(tiles(ui).slice(0, 3), [['0'], ['12', l.tileGenericHint], ['2', 'of 0 yours']]);
  assert.ok(ui.text().includes('Proposal #4 · uno, dos'));
  await ui.click(l.review);
  assert.deepEqual(ui.calls[0], ['/evals/review',{ id: key, n: 4 }]);
  assert.ok(ui.text().includes(l.stale));
  assert.equal(dialog(ui), undefined);
  response = { data: { revision: 'rev', cases } };
  await ui.click(l.review);
  // R41: la revisión se abre en una ventana modal titulada con el nombre, no con la clave cruda.
  assert.equal(dialog(ui).attributes['aria-modal'], 'true');
  assert.equal(title(ui), 'Proposal #4 for Notas');
  assert.ok(!ui.text(dialog(ui)).includes(key));
  assert.ok(ui.button(l.acceptAll).className.includes('primary'));
  for (const row of tagged(ui, 'eval-proposal')) {
    assert.deepEqual(row.children.map(n => n.tag), ['label','p','div','ul','div']);
    assert.equal(row.children[2].className, 'small');
    assert.equal(row.children[2].textContent, l.expected + ' · resultado');
    assert.equal(ui.nodes(row).find(n => n.tag === 'li').textContent, 'revisa');
    assert.equal(ui.nodes(row).find(n => n.tag === 'code').textContent, 't.txt');
    assert.equal(ui.nodes(row).find(n => n.tag === 'pre').className, 'eval-diff');
  }
  const [one, two] = ui.nodes().filter(n => n.type === 'checkbox');
  one.checked = false; one.change();
  one.checked = true; one.change();
  two.checked = false; two.change();
  response = error;
  const selection = ui.button(l.acceptSelected);
  await selection.click();
  assert.deepEqual(ui.calls.at(-1)[1].names, ['uno']);
  assert.ok(ui.text().includes(l.stale));
  assert.ok(dialog(ui), 'un rechazo no cierra la ventana');
  await within(ui, dialog(ui), l.dismiss).click();
  assert.equal(dialog(ui), undefined);
  await selection.click();
  assert.equal(ui.calls.length, 3);
  assert.equal(ui.button(l.acceptAll), undefined);
});

test('R35: nunca se confirma una respuesta incompleta y los fallos informan del motivo', async () => {
  const l = LABELS.es.evals;
  for (const data of [{ error: 'needs-approval', plan: {} }, { error: 'needs-approval', revision: 'x' }, { ...preview.data, error: 'no-assistant' }]) {
    const ui = client('es', view({}), () => ({ status: 400, data }));
    await ui.click(l.authorAi);
    assert.equal(ui.button(l.confirmAi), undefined);
    assert.equal(dialog(ui), undefined);
    assert.deepEqual(tagged(ui,'eval-msg').map(n => n.className), ['eval-msg fail']);
  }
  const ui = client('es', view({}), (_, body) => body.confirm ? { status: 400, data: { error: 'spawn-failed' } } : preview);
  await ui.click(l.authorAi);
  // R41: ventana modal con título llano, pasos, coste destacado, datos del asistente y las acciones al final.
  const box = dialog(ui);
  assert.ok(ui.button(l.confirmAi).className.includes('primary'));
  assert.equal(title(ui), 'Crear evals con IA para Notas');
  assert.ok(!ui.text(box).includes(key));
  assert.deepEqual(tagged(ui, 'eval-steps', box)[0].children[1].children.map(n => n.textContent), LABELS.es.evalSteps.author);
  assert.equal(tagged(ui, 'eval-cost-value', box)[0].textContent, '≈ $0,25');
  assert.equal(tagged(ui, 'eval-facts', box)[0].textContent, 'Asistente: Claude · ' + l.calls + ': ' + l.callsOne);
  assert.equal(box.children.at(-1).className, 'eval-modal-actions');
  assert.deepEqual(box.children.at(-1).children.map(n => n.textContent), [l.dismiss, l.confirmAi]);
  assert.ok(!ui.text().includes(l.hooksWarning));
  await ui.click(l.confirmAi);
  assert.ok(ui.text().includes(l.unavailable));
});

test('R32, R33: hallazgos con id y sin id, veredicto de diagnóstico y elegibilidad de la mejora', async () => {
  const l = LABELS.es.evals;
  const findings = [{ code: 'solo-con', id: 'check' }, { code: 'eval-mal-planteada', id: '*' }, { code: 'desconocido', id: 'ignorado' }];
  const run = { status: 'done', target: item, id: 'r', evalFile: 'x', passRate: 0, progress: { done: 0, total: 0 },
    diagnosis: { verdict: 'pass', findings }, trials: [{ variant: 'with', outcome: 'pass',
      critique: [{ text: 'criterio', reason: 'aclarar' }],
      results: [{ kind: 'expectation', status: 'pass', text: 'Comprobado', detail: 'cita' },
        { kind: 'expectation', status: 'unsupported', text: 'sin juez' }] }] };
  for (const [change, visible] of [
    [{}, false], [{ diagnosis: { verdict: 'fail', findings: [] } }, true],
    [{ diagnosis: undefined, passRate: 0.25 }, true], [{ diagnosis: undefined, passRate: null }, false],
    [{ diagnosis: undefined, passRate: 1 }, false], [{ diagnosis: undefined, target: { ...item, id: 'otro' } }, false],
    [{ diagnosis: undefined, target: { ...item, kind: 'agent' } }, false], [{ status: 'cancelled', diagnosis: { verdict: 'fail' } }, false]
  ]) {
    const record = { ...run, ...change };
    const ui = client('es', view({}, [record]), () => ({ data: record }));
    await ui.click(l.detail);
    assert.equal(Boolean(ui.button(l.improveAi)), visible);
    if (visible) assert.ok(ui.button(l.improveAi).className.includes('primary'));
    if (visible) assert.equal(tagged(ui,'eval-improve')[0].children[1].textContent, l.improveAiHelp);
    if (Object.keys(change).length) {
      // Sin hallazgos de eval mal planteada ni expectativas agrupables no hay renglones de diagnóstico.
      assert.equal(tagged(ui,'eval-groups').length,0);
      assert.equal(tagged(ui,'eval-diagnosis').length,visible ? 1 : 0);
      continue;
    }
    // R41: el diagnóstico agrupa por causa; una expectativa cumplida sin línea base no da renglón, y queda el aviso
    // de eval mal planteada. Los hallazgos por comprobación («check · …») y los códigos desconocidos ya no se listan.
    const box = tagged(ui,'eval-diagnosis')[0];
    assert.equal(box.children[0].textContent, l.diagnosis);
    const lines = tagged(ui,'eval-groups',box)[0].children;
    assert.deepEqual(lines.map(line => line.children.map(n => n.textContent)), [[l.diagnosis, LABELS.es.evalFindings['eval-mal-planteada']]]);
    assert.ok(!ui.text(box).includes('check') && !ui.text(box).includes('ignorado'));
    assert.match(ui.text(), /✔ Cumple/);
    assert.equal(tagged(ui,'eval-critique')[0].textContent,l.critique+' · criterio · aclarar');
    // R41: la expectativa medida va en la tabla (texto, ✔ con, — sin, evidencia plegada); la no medible sigue en el intento.
    const row = ui.nodes(tagged(ui,'eval-table',tagged(ui,'eval-detail')[0])[0]).find(n => n.tag === 'tbody').children[0];
    assert.equal(row.children[0].children[0].textContent,'Comprobado');
    assert.deepEqual(row.children.slice(1, 3).map(n => n.children[0].textContent), ['✔', '—']);
    const evidence = tagged(ui,'eval-evidence',row)[0];
    assert.equal(evidence.tag,'details');
    assert.deepEqual(ui.nodes(evidence).filter(n => n.tag === 'blockquote').map(n => n.textContent), ['con: cita']);
    const checks = tagged(ui,'eval-check');
    assert.equal(checks.length,1);
    assert.equal(checks[0].children.length,1);
    assert.ok(ui.text(checks[0]).includes('sin juez'));
  }
});

test('R33, R34: solo se habilita el candidato medible de la versión ganadora y el lote empieza plegado', async () => {
  const l = LABELS.es.evals;
  const first = { iteration: 0, description: 'antes', train: 0.5, test: 0.75 };
  const best = { iteration: 1, description: 'después', train: 1, test: 1 };
  const optimize = { status: 'done', n: 2, history: [first, null, best], best };
  const batches = [{ n: 1, queries: [{ query: 'Prueba', should: false }] }];
  const props = { optimize, batches, evalFiles: ['x'], candidates: [2], candidateChanges: { 2: 1 } };
  const ui = client('es',view(props), () => preview);
  const group = tagged(ui, 'eval-optimization')[0];
  assert.deepEqual(group.children.slice(0,4).map(n => [n.tag,n.textContent]), [
    ['div','Iteración 0 · Ajuste 50 % · Prueba 75 %'],['div','Iteración 1 · Ajuste 100 % · Prueba 100 %'],
    ['p','Antes · antes'],['p','Después · después']
  ]);
  const actions = tagged(ui, 'eval-candidate')[0];
  assert.equal(actions.children[0].tag,'b');
  assert.equal(actions.children[0].textContent,'Candidato #2');
  assert.equal(actions.children[1].className,'eval-row');
  assert.equal(actions.children[1].children[0].tag,'span');
  assert.ok(actions.children[1].children[1].className.includes('primary'));
  const fold = ui.nodes().find(n => n.tag === 'details' && ui.text(n).includes('Consultas #1'));
  assert.equal(fold.open,false);
  assert.equal(fold.children[0].children[0].tag,'b');
  assert.equal(fold.children[1].children[0].tag,'ol');
  assert.equal(fold.children[1].children[0].className,'small');
  assert.equal(fold.children[1].children[0].children[0].tag,'li');
  assert.ok(ui.button(l.optimize).className.includes('primary'));
  for (const change of [{ candidateChanges: { 2: 0 } }, { candidates: [] }, { candidateChanges: undefined }]) {
    ui.render(view({ ...props,...change }));
    assert.equal(tagged(ui,'eval-candidate').length,0);
  }
});

test('R32: veredicto de un intento mixto y solicitud que termina en otra tarjeta', async () => {
  const l = LABELS.es.evals;
  const run = { status: 'done', id: 'x', evalFile: 'x', target: item, passRate: 1, progress: { done: 1, total: 1 },
    trials: [{ variant: 'with', outcome: 'pass', critique: [null], results: [
      { id: '1', kind: 'diff-empty', status: 'pass' }, { id: '2', kind: 'expectation', status: 'pass', text: 'cita', detail: 'datos' }
    ] }] };
  const initial = view({ evalFiles: ['x'] }, [run]);
  const ui = client('es',initial,(url,body) => {
    if (url.endsWith('.json')) return { data: run };
    if (url.endsWith('/lint')) return { data: { ok: true } };
    if (url.endsWith('/plan')) return { data: { revision: 'p' } };
    return body?.confirm ? { status: 202, data: { ok: true } } : preview;
  });
  // R41: la cabecera explica para qué sirve la sección; el aviso de tokens llega con la confirmación de cada prueba.
  assert.equal(tagged(ui,'eval-help')[0].textContent,l.intro);
  await ui.click(l.detail);
  assert.equal(tagged(ui,'eval-critique').length,0);
  assert.equal(tagged(ui,'eval-check')[0].textContent, '✔ ' + LABELS.es.evalPass['diff-empty']);
  // R41: la expectativa medida ya no se repite en el intento; va en la tabla con su ✔ y su evidencia.
  assert.equal(tagged(ui,'eval-check').length, 1);
  const rows = ui.nodes(tagged(ui,'eval-table',tagged(ui,'eval-detail')[0])[0]).find(n => n.tag === 'tbody').children;
  const graded = rows.find(row => row.children[0].children[0].textContent === 'cita');
  assert.equal(graded.children[1].children[0].textContent, '✔');
  assert.equal(ui.nodes(graded).find(n => n.tag === 'blockquote').textContent, 'con: datos');
  await ui.click(l.run);
  await ui.click(l.confirmRun);
  assert.deepEqual(ui.calls.at(-1),['/evals/run',{ file: 'x', revision: 'p', confirm: true }]);
  await ui.click(l.activate);
  await ui.click(l.confirmAi);
  assert.ok(ui.text().includes(l.working));
  initial.evals.relevant.push({ ...item, id: 'other', ai: { status: 'done' } });
  ui.render(initial);
  assert.ok(!ui.text().includes(l.working));
  await ui.click(l.lint);
  assert.ok(ui.text().includes(l.lintOk));
});
