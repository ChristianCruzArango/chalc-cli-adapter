// Spec 044, T26b. Se prueba el script que recibe el navegador con el DOM y el transporte simulados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { client } from './helpers/evals-client.mjs';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { buildTypicalDraft } from '../catalog/evals/lib/draft.mjs';
import { parseYamlSubset } from '../catalog/evals/lib/evalfile.mjs';
import { runEval, scoreSession } from '../catalog/evals/lib/runner.mjs';
import { readRun } from '../catalog/evals/lib/runstore.mjs';
import { evalsStateOf, runDetail } from '../catalog/live/lib/evalsstate.mjs';
import { pageHtml, LABELS } from '../catalog/live/lib/page.mjs';

const agent = { kind: 'agent', id: 'revisor-experto' };
const skill = { kind: 'skill', id: 'validar-informe' };
const evalFile = 'evals/revisor-experto/typical.eval.yaml';
const start = new Date(2026, 11, 22, 18, 32);
const run = { id: '20261222-183200-abcdef', evalFile, evalLabel: 'Petición típica: ' + agent.id, target: agent,
  assistant: 'claude', status: 'done', startedAt: start.toISOString(), finishedAt: new Date(+start + 60000).toISOString(),
  passRate: 0, progress: { done: 2, total: 2 } };
const use = { id: 'agent-used', kind: 'agent-used', agent: agent.id, status: 'fail', detail: agent.id };
const activate = { kind: 'skill-used', id: 'activate', skill: skill.id, status: 'fail' };
const answer = { id: 'has-response', kind: 'output-matches', pattern: '\\S', status: 'pass' };
const trial = { case: 'Petición', variant: 'with', attempt: 1, outcome: 'fail', output: 'OK', results: [use, answer], trajectory: { costUsd: 0.55 } };
const base = { ...trial, variant: 'without' };
const error = (detail) => ({ ...trial, outcome: 'env-error', results: [{ id: 'assistant-fault', kind: 'env', status: 'env-error', detail }] });
// Un grupo puede traer subgrupos (tipos de comprobación, códigos de error): se aplanan sus textos.
const texts = (label) => (typeof label === 'string' ? [label] : Object.values(label).flatMap(texts));
const inside = (ui, cls, root) => ui.nodes(root).filter((n) => n.className?.split(' ').includes(cls));
const first = (ui, cls, root) => inside(ui, cls, root)[0];

async function show(data, lang = 'es', item = data.target) {
  const { trials, ...summary } = data;
  const relevant = item ? [{ evalFiles: [evalFile], lastRun: summary, candidates: [1], ...item }] : [];
  const ui = client(lang, { evals: { relevant, generic: [], runs: [summary] } }, (url) =>
    ({ data: url === '/evals/improve' ? { dir: 'copy/2', n: 2 } : data }));
  await ui.click(LABELS[lang].evals.detail);
  const box = first(ui, 'eval-detail');
  assert.ok(box, ui.text());
  return { ui, box, text: ui.text(box), why: first(ui, 'eval-why', box), hints: first(ui, 'eval-hints', box) };
}

test('R22d, R10, R17: el mismo veredicto destacado en tarjeta, fila, detalle e intento, también con tasa parcial', async () => {
  // R41: la tarjeta lo dice con su estado de color y la fila de la tabla con una pastilla; detalle e intento, con el veredicto.
  for (const [passRate, outcome, cls, phrase, en, card, pill] of [
    [1, 'pass', 'ok', '✔ Cumple', '✔ Pass', ['t-ok', 'pass'], 'pass'],
    [0, 'fail', 'fail', '✖ No cumple', '✖ Fail', ['t-fail', 'fail'], 'fail'],
    [0.5, 'fail', 'fail', '✖ No cumple', '✖ Fail', ['t-fail', 'fail'], 'fail'],
    [null, 'unsupported', 'warn', '◌ No medible con este asistente', '◌ Not measurable with this assistant', ['t-mute', 'unmeasured'], 'unmeasured'],
    [null, 'env-error', 'warn', '⚠ No se pudo ejecutar: Not logged in', '⚠ Could not run: Not logged in', ['t-warn', 'error'], 'env-error']
  ]) {
    const envError = outcome === 'env-error' ? 'assistant-error: Not logged in' : undefined;
    const tr = envError ? error(envError) : { ...trial, outcome, results: [{ ...use, status: outcome }] };
    const trials = passRate === 0.5 ? [tr, { ...trial, outcome: 'pass', attempt: 2, results: [answer] }] : [tr];
    for (const lang of ['es', 'en']) {
      const { ui, box } = await show({ ...run, passRate, envError, trials }, lang);
      for (const node of [first(ui, 'eval-detail-head', box), first(ui, 'eval-trial')]) {
        const v = first(ui, 'eval-verdict', node);
        assert.ok(v && inside(ui, cls, node).includes(v), cls);
        assert.equal(v.textContent, lang === 'es' ? phrase : en);
      }
      const state = first(ui, 'eval-state', first(ui, 'eval-card'));
      assert.ok(state.className.split(' ').includes(card[0]), card[0]);
      assert.equal(state.children[1].textContent, LABELS[lang].evalStates[card[1]]);
      const row = first(ui, 'eval-run');
      assert.equal(first(ui, 'pill', row.children[3]).textContent, LABELS[lang].evalRunStates[pill]);
      if (envError) assert.ok(ui.text(row).includes('Not logged in'), 'la fila dice el motivo');
      assert.equal(first(ui, 'eval-detail-head', box).children[0].children[0], first(ui, 'eval-verdict', box));
      assert.equal(first(ui, 'eval-trial').children[0], first(ui, 'eval-verdict', first(ui, 'eval-trial')));
      // La tasa parcial ya no es de intentos sino de lo que se cumplió: 1 de 2 comprobaciones.
      if (passRate === 0.5) assert.match(ui.text(first(ui, 'eval-compare', box)), /1\/2 \(50 ?%\)/);
    }
  }
});

test('R14, R22d, R23c: la captura del agente explica el fallo, contrapone la base y confirma Mejorar antes del POST', async () => {
  const { ui, box, text, why, hints } = await show({ ...run, trials: [{ ...trial, autoDraft: true, output: 'x'.repeat(601) }, base] });
  assert.equal(first(ui, 'eval-meta', box).textContent, 'Petición típica · agente revisor-experto · Claude · 22/12 18:32 · 1 min · $1,10');
  assert.doesNotMatch(text, /agent-used|has-response|claude|undefined|\\S/);
  assert.ok(box.children.indexOf(why) < box.children.indexOf(hints));
  assert.ok(box.children.indexOf(hints) < box.children.indexOf(first(ui, 'eval-answer', box)));
  assert.match(ui.text(why), /Por qué.*No delegó en el agente revisor-experto.*Sin el agente tampoco delegó/);
  const checks = ui.nodes(first(ui, 'eval-trial')).filter((n) => n.tag === 'li');
  // R41: los ids internos no se muestran, ni siquiera como título.
  assert.equal(checks.length, 2);
  assert.ok(ui.nodes(box).every((n) => !/agent-used|has-response/.test(String(n.title ?? ''))));
  assert.match(checks[0].textContent, /^✖ .*delegó/);
  assert.match(checks[0].className, /\bfail\b/);
  assert.match(checks[1].textContent, /^✔ .*respondió/i);
  assert.match(checks[1].className, /\bok\b/);
  assert.match(ui.text(hints), /Qué mejorar.*borrador automático.*setup\.files.*Claude no eligió revisor-experto.*descripción.*no distingue.*pasa con y sin revisor-experto/);
  // R41: «Un 0 %» solo se dice cuando de verdad no se cumplió nada; aquí se cumple 1 de 2.
  assert.doesNotMatch(ui.text(hints), /Un 0 %/);
  const nothing = await show({ ...run, trials: [{ ...trial, results: [use] }] });
  assert.match(nothing.ui.text(nothing.hints), /Un 0 %.*lee la respuesta/);
  assert.match(ui.text(hints), /que responda algo/);
  const improve = ui.nodes(hints).find((n) => n.tag === 'button');
  assert.equal(improve.textContent, 'Mejorar');
  await improve.click();
  assert.equal(ui.calls.length, 1);
  assert.match(ui.text(), /Crea una copia \(#2\).*El original no cambia.*agent\.revisor-experto\/2/);
  await ui.click('Crear copia');
  assert.deepEqual(ui.calls[1], ['/evals/improve', { id: 'agent:revisor-experto', confirm: true }]);
  assert.match(ui.text(), /copy\/2/);
});

test('R22d, R41: cada fallo tiene una causa concreta y ningún resultado enseña su id', async () => {
  const results = [activate, { kind: 'file-contains', path: 'NOTES.md', text: 'PM-101' },
    { kind: 'command', run: 'npm test', detail: 'exit 1' }, { kind: 'command', run: 'check', detail: 'timeout' },
    { kind: 'command', run: 'build', detail: 'output' }, { kind: 'output-contains', text: '<img>$&' },
    { kind: 'tool-called', called: false, tool: 'Write' }, { kind: 'agent-used', used: false, agent: 'otro' },
    { kind: 'file-matches', path: 'README', pattern: 'abc' }, { kind: 'file-exists', path: 'PLAN' },
    { kind: 'file-unchanged', path: 'config' }, { kind: 'output-matches', pattern: 'abc' },
    { kind: 'max-turns', max: 3, detail: '5' }, { kind: 'max-time', seconds: 15, detail: '18000' },
    { kind: 'judge', detail: 'Faltan ejemplos' }, { kind: 'diff-empty' }, { kind: 'timeout' },
    { ...answer, status: 'fail' }, { kind: 'tool-called', tool: 'Read' }, { kind: 'constructor' },
    { kind: 'agent-used', status: 'unsupported', agent: 'editor' }
  ].map((r, i) => ({ status: 'fail', ...r, id: 'raw-' + i }));
  const { ui, why, text } = await show({ ...run, target: skill, trials: [{ ...trial, results }] });
  assert.doesNotMatch(text, /raw-|undefined|constructor|\[object/);
  for (const s of ['La skill validar-informe no se activó', 'El archivo NOTES.md no contiene “PM-101”',
    'El comando `npm test` terminó con código 1', '`check`', '`build`', '“<img>$&”', 'Usó la herramienta Write',
    'Delegó en el agente otro', 'README', 'PLAN', 'config', 'abc', '3 turnos', '15 s', 'Faltan ejemplos',
    'Hubo cambios', 'Se agotó el tiempo', 'No respondió', 'No usó la herramienta Read']) assert.ok(ui.text(why).includes(s), s);
  assert.doesNotMatch(ui.text(why), /editor/);
  const checks = ui.nodes(first(ui, 'eval-trial')).filter((n) => n.tag === 'li');
  // R41: una línea por resultado y ningún id interno, ni siquiera como título.
  assert.equal(checks.length, results.length);
  assert.ok(ui.nodes().every((n) => !/raw-/.test(String(n.title ?? ''))));
  assert.match(checks.at(-1).textContent, /^◌ .*editor/);
  assert.match(checks.at(-1).className, /\bwarn\b/);
  assert.equal(inside(ui, 'fail', first(ui, 'eval-trial')).filter((n) => n.tag === 'li').length, results.length - 1);
});

test('R14, R18, R23c: comparación por caso, intento e id, sin atribuir al original el fallo de la base', async () => {
  const positive = { ...trial, results: [activate, answer] };
  const negative = { ...base, results: [answer, { ...activate, status: 'pass' }] };
  const { ui, why, hints } = await show({ ...run, target: skill, trials: [
    positive, { ...negative, case: 'B', results: [activate] }, { ...negative, attempt: 2, results: [activate, answer] }, negative
  ] });
  assert.match(ui.text(why), /Sin la skill sí se activó/);
  assert.doesNotMatch(ui.text(why), /tampoco/);
  assert.match(ui.text(hints), /no distingue/);
  assert.match(ui.text(), /Sin la skill sí respondió igual/);
  const mixed = await show({ ...run, target: skill, passRate: 0.5, trials: [positive, negative,
    { ...positive, attempt: 2, outcome: 'pass', results: [{ ...activate, status: 'pass' }, { ...answer, status: 'unsupported' }] }] });
  assert.doesNotMatch(mixed.text, /no distingue|Un 0 %/);
  const onlyBase = await show({ ...run, passRate: 1, trials: [{ ...trial, outcome: 'pass', results: [answer] }, base] });
  assert.equal(onlyBase.why, undefined);
  assert.doesNotMatch(onlyBase.text, /no eligió|Un 0 %/);
  assert.equal(onlyBase.ui.nodes(onlyBase.hints).some((n) => n.tag === 'button'), false);
});

test('R23c, R27: activación indebida, omisión, caso de otro agente y deduplicación de pistas', async () => {
  const near = { ...trial, case: 'near-miss-1', results: [{ ...activate, used: false }] };
  for (const [lang, msg, title] of [['es', 'La skill se activa donde no debe: acota su descripción.', 'Qué mejorar'],
    ['en', 'The skill activates when it should not', 'What to improve']]) {
    const { ui, hints, why } = await show({ ...run, assistant: 'codex', target: skill, trials: [near, { ...near, attempt: 2 }] }, lang);
    assert.equal(ui.text(hints).split(msg).length, 2);
    assert.ok(ui.text(hints).includes(title));
    assert.match(ui.text(why), lang === 'es' ? /La skill validar-informe se activó/ : /validar-informe skill activated/);
    assert.doesNotMatch(ui.text(hints), /no eligió|did not choose|Claude/);
    assert.ok(ui.nodes(hints).some((n) => n.tag === 'button'));
  }
  const wrong = await show({ ...run, target: skill, trials: [{ ...trial, results: [use, { ...activate, skill: 'unrelated' }] }] });
  assert.doesNotMatch(wrong.text, /no eligió/);
  const en = await show({ ...run, assistant: 'codex', target: skill, trials: [{ ...trial, results: [activate] }] }, 'en', null);
  assert.match(en.ui.text(en.hints), /Codex did not choose validar-informe/);
  assert.equal(en.ui.nodes(en.hints).some((n) => n.tag === 'button'), false);
});

test('R17, R23c: los errores del entorno orientan sin culpar al agente ni inventar 0 %', async () => {
  for (const [reason, es, en] of [
    ['assistant-error: Not logged in · Please run /login', /Inicia sesión.*claude \/login/, /Sign in.*claude \/login/],
    ['sin sesión', /Inicia sesión/, /Sign in/], ['spawn claude ENOENT', /Instala el asistente.*modo sesión/, /Install the assistant.*session mode/],
    ['command not found', /Instala el asistente/, /Install the assistant/], ['exit 2', /entorno/, /environment/]
  ]) {
    for (const lang of ['es', 'en']) {
      const { ui, box, hints, text } = await show({ ...run, passRate: null, trials: [error(reason)] }, lang);
      assert.ok(first(ui, 'eval-verdict', box).textContent.includes(reason.replace('assistant-error: ', '')));
      assert.match(ui.text(hints), lang === 'es' ? es : en);
      assert.doesNotMatch(text, /assistant-error|assistant-fault|0 ?%|no eligió|did not choose/);
      assert.ok(!ui.nodes(hints).some((n) => n.tag === 'button'));
    }
  }
});

test('R22d, R23c: no anticipar diagnósticos en curso o cancelados, ni por intentos no observables', async () => {
  for (const status of ['running', 'cancelled']) {
    const { ui, hints, box } = await show({ ...run, status, passRate: null, trials: [trial] });
    assert.equal(hints, undefined);
    assert.equal(inside(ui, 'fail', first(ui, 'eval-detail-head', box)).length, 0, 'sin veredicto de fallo en la cabecera');
  }
  const { hints, text } = await show({ ...run, passRate: null, trials: [{ ...trial, outcome: 'unsupported', results: [{ ...use, status: 'unsupported' }] }] });
  assert.equal(hints, undefined);
  assert.doesNotMatch(text, /0 %|No cumple|no eligió/);
});

test('R22d, R27: colores de la página y etiquetas completas en ambos idiomas', () => {
  const html = pageHtml('es');
  for (const [cls, color] of [['ok', 'stamp'], ['fail', 'pen'], ['warn', 'tape']]) {
    assert.ok(html.includes('.' + cls + '{color:var(--' + color + ')'));
  }
  assert.doesNotMatch(html, /innerHTML/);
  for (const [name, group] of Object.entries(LABELS.es).filter(([k]) => k.startsWith('eval'))) {
    assert.deepEqual(Object.keys(group).sort(), Object.keys(LABELS.en[name]).sort());
    for (const lang of ['es', 'en']) for (const label of Object.values(LABELS[lang][name]).flatMap(texts)) assert.ok(label.trim());
  }
});

const automatic = (lang) => parseYamlSubset(buildTypicalDraft({ ...agent, description: 'Preparar informes de ventas' }, lang)).value;
const fake = { id: 'claude', command: () => ({ file: process.execPath, args: ['--version'] }),
  parse: () => ({ output: 'OK', agents: [], costUsd: 0.55 }) };

test('R19, R23c: el runner y el modo sesión guardan el indicador, sin exponer el encargo ni releer una eval editada', async (t) => {
  const root = await tempDir(t);
  const sessionDir = await tempDir(t);
  const value = automatic('en');
  value.baseline = false;
  value.cases.push({ ...value.cases[0], name: 'manual', prompt: 'Cita: ' + value.cases[0].prompt });
  await writeFiles(root, { [evalFile]: buildTypicalDraft(agent, 'es') });
  await writeFiles(sessionDir, { 'typical-request/notes': 'test', 'manual/notes': 'test' });
  for (const { id } of [
    await runEval({ root, value, evalFile, item: agent, assistant: fake }),
    await scoreSession({ root, value, evalFile, target: agent, sessionDir })
  ]) {
    for (const saved of [await readRun(root, id), await runDetail(root, id)]) {
      assert.deepEqual(saved.trials.map((tr) => tr.autoDraft), [true, false]);
      assert.doesNotMatch(JSON.stringify(saved), /informes de ventas/);
    }
    assert.match((await show(await runDetail(root, id))).text, /borrador automático/);
  }
  assert.doesNotMatch(JSON.stringify(await evalsStateOf(root)), /autoDraft|informes de ventas/);
});

test('R19, R23c, R24: en corridas anteriores solo se reconoce el borrador del caso y la eval validados', async (t) => {
  const root = await tempDir(t);
  const record = { ...run, trials: [{ ...trial, case: 'typical-request' }, trial] };
  const read = async (yaml, patch = {}) => {
    await writeFiles(root, { [evalFile]: yaml, 'other.eval.yaml': yaml,
      ['.chalc/evals-out/runs/' + run.id + '.json']: JSON.stringify({ ...record, ...patch }) });
    return runDetail(root, run.id);
  };
  for (const lang of ['es', 'en']) {
    const yaml = buildTypicalDraft({ ...agent, description: 'Preparar informes de ventas' }, lang);
    const detail = await read(yaml);
    assert.equal(detail.trials[0].autoDraft, true);
    assert.ok(!detail.trials[1].autoDraft);
    assert.doesNotMatch(JSON.stringify(detail), /informes de ventas/);
    for (const data of [await read(yaml, { evalFile: 'other.eval.yaml' }), await read(yaml, { evalFile: 'evals/../other.eval.yaml' }),
      await read(yaml, { target: skill }), await read(yaml.replace('type: capability', 'type: garbage')),
      await read('[]'), await read(yaml.replace('typical-request', 'other')), await read(yaml.replace('prompt: "', 'prompt: "Custom ')),
      await read(yaml, { trials: [{ ...record.trials[0], autoDraft: false }] })]) {
      assert.ok(!data.trials[0].autoDraft);
    }
  }
});
