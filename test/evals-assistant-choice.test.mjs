// Spec 044, R50 y R51 (brief 43, T63–T66). Qué asistentes hay instalados, elegir uno por acción y no mezclar
// corridas de asistentes distintos. Los binarios son archivos temporales: ninguno llama a una IA.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { basename, delimiter, join } from 'node:path';
import { IS_WINDOWS, FILE, ID, SKILL, binDir, cli, evalText, graded, liveBin, project, skillText, userHome } from './helpers/evals-tools.mjs';
import { tempDir } from './helpers/tmpdir.mjs';
import { findBinary } from '../catalog/evals/lib/assistantbin.mjs';
import { availableAssistants, installedAdapter } from '../catalog/evals/lib/available.mjs';
import { ASSISTANT_IDS, assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { candidateComparison } from '../catalog/evals/lib/generalize.mjs';
import { sameGrader } from '../catalog/evals/lib/graders.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';
import { inventory, itemLocations } from '../catalog/evals/lib/inventory.mjs';
import { trainSelection } from '../catalog/evals/lib/trainruns.mjs';
import { visibleTo } from '../catalog/evals/lib/visibility.mjs';
import { candidateSides } from '../catalog/live/lib/datasetview.mjs';

const T = MESSAGES.es.tools;
const envOf = async (t, ...dirs) => ({ PATH: dirs.join(delimiter), CHALC_HOME: await userHome(t) });
const runsOf = async (root) => {
  const dir = join(root, '.chalc', 'evals-out', 'runs');
  const names = await readdir(dir).catch(() => []);
  return Promise.all(names.filter((n) => n.endsWith('.json')).map(async (n) => JSON.parse(await readFile(join(dir, n), 'utf8'))));
};

// ── R50 ───────────────────────────────────────────────────────────────────────────────────────────
test('R50: findBinary encuentra el binario sin ejecutarlo y da su ruta absoluta', async (t) => {
  const dir = await binDir(t, 'codex');
  const found = await findBinary('codex', { env: { PATH: dir } });
  assert.equal(basename(found).toLowerCase(), IS_WINDOWS ? 'codex.exe' : 'codex');
  assert.equal(await findBinary('claude', { env: { PATH: dir } }), null);
  assert.equal(await findBinary('codex', { env: {} }), null);
});

test('R50: en Windows usa Path y PATHEXT, sin aceptar el script sin extensión', async (t) => {
  const dir = await tempDir(t, 'chalc-044-win-');
  await writeFile(join(dir, 'codex'), '');
  assert.equal(await findBinary('codex', { env: { Path: dir, PATHEXT: '.EXE;.CMD' }, isWindows: true }), null);
  await writeFile(join(dir, 'codex.CMD'), '');
  assert.equal(await findBinary('codex', { env: { Path: dir, PATHEXT: '.EXE;.CMD' }, isWindows: true }), join(dir, 'codex.CMD'));
});

test('R50: una carpeta con el nombre del binario no cuenta', async (t) => {
  const dir = await tempDir(t, 'chalc-044-dir-');
  await mkdir(join(dir, IS_WINDOWS ? 'claude.exe' : 'claude'));
  assert.equal(await findBinary('claude', { env: { PATH: dir } }), null);
});

test('R50: un repo clonado no puede colar un binario: entradas vacías, relativas o dentro del proyecto', async (t) => {
  const root = await project(t);
  const local = join(root, 'node_modules', '.bin');
  await mkdir(local, { recursive: true });
  const name = IS_WINDOWS ? 'claude.exe' : 'claude';
  for (const dir of [root, local]) await writeFile(join(dir, name), '', { mode: 0o755 });
  const find = (PATH) => findBinary('claude', { env: { PATH }, root });
  for (const PATH of ['', '.', `${delimiter}`, './node_modules/.bin', 'node_modules/.bin', root, local]) assert.equal(await find(PATH), null, PATH);
  const outside = await tempDir(t, 'chalc-044-out-');
  await symlink(local, join(outside, 'bin'), 'junction');
  assert.equal(await find(join(outside, 'bin')), null, 'tampoco a través de un enlace');
  const good = await binDir(t, 'claude');
  // En Windows la extensión sale de PATHEXT, en mayúsculas.
  assert.equal((await find([local, good].join(delimiter))).toLowerCase(), join(good, name).toLowerCase(), 'sigue buscando en el resto');
});

test('R50: availableAssistants dice equipado e instalado, sin rutas', async (t) => {
  const root = await project(t, { target: 'codex' });
  const list = await availableAssistants(root, { target: 'codex', env: { PATH: await binDir(t, 'claude') } });
  assert.deepEqual(list.map((a) => a.id), ASSISTANT_IDS);
  assert.deepEqual(list.filter((a) => a.installed).map((a) => a.id), ['claude']);
  assert.deepEqual(list.filter((a) => a.equipped).map((a) => a.id), ['codex']);
  for (const a of list) assert.deepEqual(Object.keys(a).sort(), ['equipped', 'id', 'installed']);
});

test('R50: el asistente se lanza por su ruta absoluta', async (t) => {
  const root = await project(t);
  const dir = await binDir(t, 'claude');
  const adapter = await installedAdapter(root, 'claude', { env: { PATH: dir } });
  assert.equal(adapter.command({ prompt: 'x' }).file, await findBinary('claude', { env: { PATH: dir } }));
  assert.deepEqual(adapter.command({ prompt: 'x' }).args, assistantFor('claude').command({ prompt: 'x' }).args);
  assert.equal(await installedAdapter(root, 'codex', { env: { PATH: dir } }), null);
});

test('R50: la orden assistants lista cada asistente y el estado del proveedor', async (t) => {
  const root = await project(t, { target: 'codex' });
  const res = await cli(root, await envOf(t, await binDir(t, 'claude')), 'assistants');
  assert.equal(res.code, 0);
  for (const id of ASSISTANT_IDS) assert.ok(res.text.includes(T.names[id]), id);
  assert.ok(res.text.includes(T.missing(T.names.codex)), res.text);
  assert.ok(res.text.includes('chalc config-ia'), res.text);
});

// ── R51: elegir ───────────────────────────────────────────────────────────────────────────────────
test('R51: visibleTo coincide con la disposición de cada asistente', async (t) => {
  const root = await project(t, { files: {
    '.chalc/skills/otra/SKILL.md': skillText(), '.agents/skills/comun/SKILL.md': skillText(),
    '.claude/agents/revisor.md': 'x', 'AGENTS.md': 'propias', 'CLAUDE.md': 'propias', '.mcp.json': '{"mcpServers":{"db":{"command":"x"}}}'
  } });
  const items = await inventory(root);
  const seen = async (kind, id) => {
    const item = items.find((i) => i.kind === kind && i.id === id);
    return visibleTo({ ...item, paths: await itemLocations(root, item) });
  };
  assert.deepEqual(await seen('skill', 'notas'), ['claude']);
  assert.deepEqual(await seen('skill', 'otra'), ['codex', 'copilot', 'cursor']);
  assert.deepEqual(await seen('skill', 'comun'), ['antigravity', 'codex']);
  assert.deepEqual(await seen('agent', 'revisor'), ['claude']);
  assert.deepEqual(await seen('mcp', 'db'), ['claude']);
  assert.deepEqual(await seen('instructions', 'CLAUDE.md'), ['claude']);
  assert.deepEqual(await seen('instructions', 'AGENTS.md'), ['antigravity', 'codex', 'copilot', 'cursor']);
});

const ORDERS = [['run', FILE], ['candidate', ID, '1'], ['author', ID], ['improve', ID, '--ai'], ['check-refs', FILE], ['queries', ID], ['optimize', ID, '--queries', '1']];
const QUERIES = JSON.stringify({ item: SKILL, queries: Array.from({ length: 16 }, (_, i) => ({ query: `consulta ${i}`, should: i < 8 })) });
const FAILED = {
  id: '20261223-120000-abcxyz', status: 'done', target: SKILL, assistant: 'claude', evalFile: FILE, passRate: 0,
  startedAt: '2026-12-23T12:00:00.000Z', finishedAt: '2026-12-23T12:01:00.000Z', progress: { done: 1, total: 1 },
  trials: [{ case: 'caso', variant: 'with', attempt: 1, outcome: 'fail', output: 'x', results: [], trajectory: {} }]
};
const runPath = (id) => `.chalc/evals-out/runs/${id}.json`;
const READY = {
  '.chalc/evals-out/candidates/skill.notas/1/.claude/skills/notas/SKILL.md': skillText('después'),
  '.chalc/evals-out/proposals/skill.notas/queries-1.json': QUERIES, [runPath(FAILED.id)]: JSON.stringify(FAILED)
};

test('R51: las siete órdenes admiten --assistant; desconocido o no instalado se rechaza sin gastar', async (t) => {
  const root = await project(t, { files: READY });
  const env = await envOf(t, await binDir(t, 'claude'));
  for (const order of ORDERS) {
    const name = order.join(' ');
    const plan = await cli(root, env, ...order, '--assistant', 'claude');
    assert.equal(plan.code, 0, `${name}: ${plan.text}`);
    for (const [id, text] of [['fantasma', T.unknown('fantasma')], ['__proto__', T.unknown('__proto__')], ['codex', T.missingChosen(T.names.codex)]]) {
      const res = await cli(root, env, ...order, '--yes', '--assistant', id);
      assert.equal(res.code, 1, `${name} ${id}`);
      assert.ok(res.text.includes(text), `${name}: ${res.text}`);
    }
    assert.deepEqual(await cli(root, env, ...order, '--assistant'), { code: 1, text: MESSAGES.es.usage }, name);
  }
  assert.deepEqual((await runsOf(root)).map((r) => r.id), [FAILED.id]);
});

test('R51: para correr, un asistente que no ve la skill se rechaza y se explica; para redactar sí vale', async (t) => {
  const root = await project(t, { files: READY });
  const env = await envOf(t, await binDir(t, 'claude', 'codex'));
  for (const order of [ORDERS[0], ORDERS[1], ORDERS[6]]) {
    const res = await cli(root, env, ...order, '--assistant', 'codex');
    assert.equal(res.code, 1, order[0]);
    assert.ok(res.text.includes('.chalc/skills'), res.text);
  }
  for (const order of ORDERS.slice(2, 6)) assert.equal((await cli(root, env, ...order, '--assistant', 'codex')).code, 0, order[0]);
});

test('R50, R51: sin el equipado, el plan avisa con la alternativa y --yes no cambia solo', async (t) => {
  const root = await project(t, { target: 'codex', dir: '.chalc/skills' });
  const env = await envOf(t, await binDir(t, 'claude'));
  const plan = await cli(root, env, 'author', ID);
  assert.equal(plan.code, 0);
  assert.ok(plan.text.includes(T.missing('Codex')) && plan.text.includes('--assistant claude'), plan.text);
  for (const order of [['author', ID], ['run', FILE], ['check-refs', FILE]]) {
    const res = await cli(root, env, ...order, '--yes');
    assert.equal(res.code, 1);
    assert.ok(res.text.includes(T.missing('Codex')), res.text);
  }
  assert.deepEqual(await runsOf(root), []);
});

test('R51: la corrida registra el asistente elegido y dice para quién vale', { skip: IS_WINDOWS }, async (t) => {
  const root = await project(t, { target: 'claude', dir: '.chalc/skills', files: { [FILE]: evalText({ baseline: false }) } });
  const answer = `(input) => input.includes('<expectations>') ? ${JSON.stringify(graded())} : 'cita el 1'`;
  const codex = await liveBin(t, 'codex', answer);
  const res = await cli(root, await envOf(t, codex.dir), 'run', FILE, '--yes', '--assistant', 'codex');
  assert.equal(res.code, 0, res.text);
  assert.ok(res.text.includes(T.validFor('Codex')), res.text);
  const [run] = await runsOf(root);
  assert.deepEqual([run.assistant, run.grader, run.status], ['codex', 'codex', 'done']);
});

// ── R51: no mezclar ───────────────────────────────────────────────────────────────────────────────
test('R51: la comparación de un candidato no mezcla asistentes', async (t) => {
  const other = 'evals/notas/otro.eval.yaml';
  const run = (id, assistant, evalFile, before, after, finishedAt) => ({ [runPath(id)]: JSON.stringify({
    ...FAILED, id, assistant, evalFile, candidate: 1, finishedAt, comparison: { before, after, delta: after - before } }) });
  const root = await project(t, { files: {
    [FILE]: evalText({ split: 'train' }), [other]: evalText({ split: 'test', name: 'otro' }),
    ...run('20261223-120001-aaaaaa', 'claude', FILE, 0, 1, '2026-12-23T12:03:00.000Z'),
    ...run('20261223-120002-bbbbbb', 'codex', other, 0, 1, '2026-12-23T12:02:00.000Z')
  } });
  const newest = await candidateComparison(root, SKILL, 1);
  assert.deepEqual([newest.verdict, newest.test, newest.train.after], ['untested', null, 1]);
  const codex = await candidateComparison(root, SKILL, 1, { assistant: 'codex' });
  assert.deepEqual([codex.train, codex.test.after], [null, 1]);
});

test('R51: «Mejorar con IA» junta solo fallos del mismo asistente', async (t) => {
  const other = 'evals/notas/otro.eval.yaml';
  const at = (id, assistant, evalFile, finishedAt) => ({ [runPath(id)]: JSON.stringify({ ...FAILED, id, assistant, evalFile, finishedAt }) });
  const root = await project(t, { files: {
    [FILE]: evalText({ split: 'train' }), [other]: evalText({ split: 'train', name: 'otro' }),
    ...at('20261223-120001-aaaaaa', 'claude', FILE, '2026-12-23T12:03:00.000Z'),
    ...at('20261223-120002-bbbbbb', 'codex', other, '2026-12-23T12:02:00.000Z')
  } });
  assert.deepEqual((await trainSelection(root, SKILL)).runIds, ['20261223-120001-aaaaaa']);
  assert.deepEqual((await trainSelection(root, SKILL, '20261223-120002-bbbbbb')).runIds, ['20261223-120002-bbbbbb']);
});

test('R51, R52: en el tablero, antes y después de un candidato salen de un solo asistente; una corrida antigua se compara con su asistente', () => {
  const other = 'evals/notas/otro.eval.yaml';
  const item = { ...SKILL, sets: { files: { [FILE]: { split: 'train' }, [other]: { split: 'test' } } } };
  const run = (assistant, evalFile, finishedAt) => ({ status: 'done', target: SKILL, candidate: 1, assistant, evalFile, finishedAt, comparison: { before: 0, after: 1 } });
  const sides = candidateSides(item, 1, [run('codex', other, '2026-12-23T12:02:00.000Z'), run('claude', FILE, '2026-12-23T12:03:00.000Z')]);
  assert.deepEqual([sides.verdict, sides.test], ['untested', null]);
  assert.equal(candidateSides(item, 1, []), null);
  assert.equal(sameGrader({ assistant: 'claude' }, 'claude'), true);
  assert.equal(sameGrader({ assistant: 'claude' }, 'claude:opus'), true);
  assert.equal(sameGrader({ assistant: 'claude' }, 'openrouter:m'), false);
  assert.equal(sameGrader({ assistant: 'claude', grader: 'openrouter:a' }, 'openrouter:b'), false);
  assert.equal(sameGrader({ assistant: 'claude', grader: 'openrouter:a' }, undefined), true, 'sin nada que calificar no influye');
});
