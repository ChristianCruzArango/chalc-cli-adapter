// Spec 044, R50–R53 (brief 43, T64, T69, T70). Asistentes y proveedor en el tablero: estado sin rutas ni key,
// acciones POST con la elección validada y selectores del diálogo de aprobación sobre el DOM simulado.

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { FILE, ID, KEY, SKILL, binDir, board, openrouter, project, userHome } from './helpers/evals-tools.mjs';
import { client } from './helpers/evals-client.mjs';
import { defaultSpawnRun } from '../catalog/live/lib/evalsactions.mjs';
import { aiToolsOf } from '../catalog/live/lib/evalstools.mjs';
import { LABELS } from '../catalog/live/lib/labels.mjs';
import { buildState } from '../catalog/live/server.mjs';

const T = (lang) => LABELS[lang].evalTools;

test('R50, R53: el estado dice qué hay instalado y configurado, sin rutas ni key', async (t) => {
  const root = await project(t, { target: 'codex' });
  const bin = await binDir(t, 'claude');
  const home = await userHome(t, openrouter());
  const tools = await aiToolsOf(root, { PATH: bin, CHALC_HOME: home });
  assert.deepEqual(tools.assistants.find((a) => a.id === 'codex'), { id: 'codex', equipped: true, installed: false });
  assert.deepEqual(tools.provider, { status: 'ok', id: 'openrouter', label: 'OpenRouter', model: 'acme/modelo-1', host: 'openrouter.ai', local: false });
  const text = JSON.stringify(tools);
  for (const secret of [KEY, KEY.slice(0, 8), bin, home, root]) assert.ok(!text.includes(secret), secret);
  assert.deepEqual((await aiToolsOf(root, { PATH: '', CHALC_HOME: await userHome(t) })).provider, { status: 'none' });
  const previous = process.env.CHALC_HOME;
  process.env.CHALC_HOME = home;
  try {
    const state = await buildState(root);
    assert.equal(state.evals.tools.provider.status, 'ok');
    assert.ok(!JSON.stringify(state).includes(KEY));
  } finally {
    if (previous === undefined) delete process.env.CHALC_HOME; else process.env.CHALC_HOME = previous;
  }
});

test('R51, R52: las acciones validan la elección, la enseñan en el plan y la pasan al terminal', async (t) => {
  const root = await project(t);
  const env = { PATH: await binDir(t, 'claude', 'codex'), CHALC_HOME: await userHome(t, openrouter()) };
  const { post, spawned } = board(root, env);
  const plain = await post('author', { id: ID });
  assert.equal(plain.body.plan.assistant, 'claude');
  assert.deepEqual([plain.body.tools.runs, plain.body.tools.missing, plain.body.tools.provider.status], [false, false, 'ok']);
  const chosen = await post('author', { id: ID, assistant: 'codex' });
  assert.equal(chosen.body.plan.assistant, 'codex');
  assert.equal((await post('author', { id: ID, assistant: 'codex', confirm: true, revision: plain.body.revision })).status, 409, 'otra elección es otro plan');
  assert.equal((await post('author', { id: ID, assistant: 'codex', confirm: true, revision: chosen.body.revision })).status, 202);
  const provider = await post('author', { id: ID, provider: true });
  assert.deepEqual([provider.body.plan.assistant, provider.body.plan.costEstimate, provider.body.tools.usesProvider], ['openrouter', null, true]);
  assert.equal((await post('author', { id: ID, provider: true, confirm: true, revision: provider.body.revision })).status, 202);
  assert.equal((await post('check-refs', { file: FILE, provider: true, confirm: true })).status, 202);
  const run = await post('plan', { file: FILE, provider: true });
  assert.deepEqual([run.status, run.body.assistant, run.body.tools.runs], [200, 'claude', true]);
  assert.equal((await post('run', { file: FILE, provider: true, confirm: true, revision: run.body.revision })).status, 202);
  assert.deepEqual(spawned, [['author', ID, '--assistant', 'codex', '--yes'], ['author', ID, '--provider', '--yes'],
    ['check-refs', FILE, '--provider', '--yes'], ['run', FILE, '--yes', '--provider']]);
  assert.ok(!JSON.stringify([plain, chosen, provider, run]).includes(KEY));
});

test('R51, R53: elecciones inválidas se rechazan sin lanzar nada, y una key en la petición no sirve', async (t) => {
  const root = await project(t);
  const env = { PATH: await binDir(t, 'claude', 'codex'), CHALC_HOME: await userHome(t) };
  const { post, spawned } = board(root, env);
  const error = async (action, body) => (await post(action, { ...body, confirm: true })).body;
  assert.equal((await error('author', { id: ID, assistant: 'fantasma' })).error, 'unknown-assistant');
  assert.equal((await error('author', { id: ID, assistant: 5 })).error, 'unknown-assistant');
  assert.equal((await error('author', { id: ID, assistant: 'cursor' })).error, 'assistant-missing');
  const hidden = await error('run', { file: FILE, assistant: 'codex' });
  assert.deepEqual([hidden.error, hidden.assistant, hidden.where], ['not-visible', 'codex', '.chalc/skills']);
  const none = await error('author', { id: ID, provider: true, apiKey: KEY, baseURL: 'https://evil.example', model: 'x' });
  assert.deepEqual([none.error, none.status], ['no-provider', 'none']);
  assert.equal((await error('author', { id: ID, provider: 'openrouter' })).error, 'no-provider');
  assert.deepEqual(spawned, []);
});

test('R52: sin asistente instalado, el plan lo dice y el proveedor sigue disponible', async (t) => {
  const root = await project(t);
  const { post } = board(root, { PATH: '', CHALC_HOME: await userHome(t, openrouter()) });
  assert.equal((await post('author', { id: ID })).body.tools.missing, true);
  assert.equal((await post('author', { id: ID, provider: true })).body.tools.missing, false);
  assert.equal((await post('plan', { file: FILE, provider: true })).body.tools.missing, true, 'correr sigue necesitando un asistente');
});

test('R53: la key solo llega al CLI de evals cuando la orden usa el proveedor', async (t) => {
  const root = await project(t, { files: { '.chalc/evals.mjs': '' } });
  const seen = [];
  const real = (file, args, options) => { seen.push(options.env); const child = new EventEmitter(); child.unref = () => {}; setImmediate(() => child.emit('spawn')); return child; };
  await defaultSpawnRun(['run', FILE, '--yes'], root, real, { A: '1', CHALC_API_KEY: KEY });
  await defaultSpawnRun(['author', ID, '--provider', '--yes'], root, real, { A: '1', CHALC_API_KEY: KEY });
  assert.deepEqual(seen, [{ A: '1' }, { A: '1', CHALC_API_KEY: KEY }]);
});

// ── cliente ───────────────────────────────────────────────────────────────────────────────────────
const PROVIDER = { status: 'ok', id: 'openrouter', label: 'OpenRouter', model: 'acme/m', host: 'openrouter.ai', local: false };
const LIST = [{ id: 'claude', installed: true, equipped: false }, { id: 'codex', installed: false, equipped: true }];
function view(tools, extra = {}) {
  const item = { ...SKILL, name: 'notas', evals: 1, evalFiles: [FILE], lastRun: null, candidates: [], ...extra };
  return { evals: { relevant: [item], generic: [], runs: [], ...(tools && { tools }) } };
}
const dialog = (ui) => ui.nodes().find((n) => n.attributes?.role === 'dialog');
const selects = (ui) => ui.nodes(dialog(ui)).filter((n) => n.tag === 'select');
const option = (select, value) => select.children.find((o) => o.value === value);

test('R50: si falta el equipado, se dice antes de pulsar nada, con la alternativa', () => {
  for (const lang of ['es', 'en']) {
    const ui = client(lang, view({ assistants: LIST, provider: { status: 'none' } }), () => ({ data: {} }));
    const text = ui.text();
    assert.ok(text.includes(T(lang).missing.replace('{assistant}', 'Codex')), text);
    assert.ok(text.includes('Claude'), text);
    assert.ok(text.includes('chalc config-ia'), text);
    const ready = client(lang, view({ assistants: LIST.map((a) => ({ ...a, installed: true })), provider: PROVIDER }), () => ({ data: {} }));
    assert.ok(!ready.text().includes(T(lang).missing.replace('{assistant}', 'Codex')));
    assert.ok(ready.text().includes('OpenRouter'));
    assert.ok(!ready.nodes().some((n) => n.type === 'password'));
  }
});

const toolsFor = (body, runs) => ({ assistants: LIST.map((a) => ({ ...a, visible: a.id !== 'claude' || !runs })), provider: PROVIDER, runs,
  assistant: body.assistant ?? 'codex', usesProvider: body.provider === true, missing: !body.assistant && (runs || !body.provider) });

test('R51, R52: el diálogo de IA cambia de herramienta, recalcula el plan y confirma lo elegido', async () => {
  const ui = client('es', view(null, { evalFiles: [], evals: 0 }), (url, body) => (body.confirm ? { data: { ok: true } } : { status: 400, data: {
    error: 'needs-approval', plan: { assistant: body.provider ? 'openrouter' : 'codex', runs: 2, costEstimate: null }, revision: `r${ui?.calls.length}`, tools: toolsFor(body, false) } }));
  await ui.click(LABELS.es.evals.authorAi);
  const confirm = () => ui.button(LABELS.es.evals.confirmAi);
  assert.equal(confirm().disabled, true, 'sin asistente instalado no se confirma');
  const [select] = selects(ui);
  assert.equal(option(select, 'codex').disabled, true);
  select.value = 'provider';
  await select.change();
  assert.deepEqual(ui.calls.at(-1), ['/evals/author', { id: ID, provider: true }]);
  assert.ok(ui.text(dialog(ui)).includes('acme/m') && ui.text(dialog(ui)).includes('openrouter.ai'), ui.text(dialog(ui)));
  assert.ok(!confirm().disabled);
  await ui.click(LABELS.es.evals.confirmAi);
  assert.deepEqual(ui.calls.at(-1)[1], { id: ID, provider: true, confirm: true, revision: ui.calls.at(-1)[1].revision });
});

test('R51, R52: al correr se elige quién corre y quién califica; lo que no ve el elemento queda inactivo', async () => {
  const ui = client('es', view(null), (url, body) => (url.endsWith('/run') ? { status: 202, data: { ok: true } }
    : body.assistant === 'claude' ? { status: 400, data: { error: 'not-visible', assistant: 'claude', where: '.claude/skills' } }
      : { data: { assistant: 'codex', runs: 1, cases: 1, trials: 1, costEstimate: null, revision: 'r', tools: { ...toolsFor(body, true), missing: false } } }));
  await ui.click(LABELS.es.evals.run);
  assert.deepEqual(ui.calls.at(-1)[1], { file: FILE });
  const [who, grader] = selects(ui);
  assert.equal(option(who, 'claude').disabled, true);
  assert.equal(option(who, 'provider'), undefined, 'un API de texto no corre evals');
  assert.ok(ui.text(dialog(ui)).includes(T('es').textOnly));
  grader.value = 'provider';
  await grader.change();
  assert.deepEqual(ui.calls.at(-1)[1], { file: FILE, provider: true });
  const again = selects(ui)[0];
  again.value = 'claude';
  await again.change();
  assert.ok(ui.text(dialog(ui)).includes('.claude/skills'), 'el motivo se ve en el diálogo');
  assert.equal(selects(ui)[0].value, 'codex', 'y el selector vuelve a lo aprobable');
  await ui.click(LABELS.es.evals.confirmRun);
  assert.deepEqual(ui.calls.at(-1), ['/evals/run', { file: FILE, provider: true, revision: 'r', confirm: true }]);
});

test('R51: la tarjeta dice para qué asistente vale el resultado', () => {
  const run = { id: '20261223-120000-abcxyz', target: SKILL, evalFile: FILE, assistant: 'codex', grader: 'openrouter:acme/m', status: 'done', progress: { done: 1, total: 1 },
    passRate: 1, startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), criteria: { source: 'checks', with: { passed: 1, total: 1 }, without: { passed: 0, total: 0 } } };
  const ui = client('es', view(null, { lastRun: run }), () => ({ data: {} }));
  assert.ok(ui.text().includes(T('es').validFor.replace('{assistant}', 'Codex')), ui.text());
});
