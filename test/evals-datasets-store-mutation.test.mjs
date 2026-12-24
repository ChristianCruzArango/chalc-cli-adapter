// Spec 044, R47 (brief 44). Refuerzo de la importación completa: plazo, límite y estado mientras corre; el lote guardado,
// que no es de confianza al releerlo; y las órdenes del terminal. HOME temporal y sesiones sintéticas, sin IA.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { AGENT, at, importProject, review } from './helpers/evals-import.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';
import { readEvalFile } from '../catalog/evals/lib/evalfile.mjs';
import { textOf } from '../catalog/evals/lib/i18n.mjs';
import { isDay, isLimit } from '../catalog/evals/lib/importcmd.mjs';
import { acceptEpisode, importStatus, loadBatch, saveBatch, saveImportStatus } from '../catalog/evals/lib/importstore.mjs';
import { readLabels } from '../catalog/evals/lib/labels.mjs';

const T = textOf('es');
const D = T.datasets;
const OUT = '.chalc/evals-out';
const FOLDER = `${OUT}/imports/agent.revisor`;
const EPISODE = { at: at(1), source: 'agent', prompt: 'Revisa A', output: 'Respuesta A', reaction: null, suggested: null, split: 'train', decided: null };
const batchOf = (...episodes) => ({ assistant: 'claude', episodes, activation: { used: [], unused: [] } });
const prompts = async (root, n = 1) => (await loadBatch(root, AGENT, n)).episodes.map((e) => e.prompt);

async function linkedOutside(t, root, path) {
  const outside = await tempDir(t, 'chalc-044-outside-');
  const link = join(root, ...path.split('/'));
  await mkdir(dirname(link), { recursive: true });
  await symlink(outside, link, 'junction');
  return outside;
}

// ── Lectura de varias sesiones ────────────────────────────────────────────────────────────────────
test('R47: los episodios de varias sesiones se ordenan por fecha y se cuentan todas las líneas', async (t) => {
  const { root, session, run } = await importProject(t);
  await session('nueva.jsonl', [...review(1, 'uno', 'R', 'bien'), ...review(9, 'cuatro', 'R')], 0);
  await session('vieja.jsonl', [...review(5, 'dos', 'R'), ...review(7, 'tres', 'R')], 50);
  const res = await run();
  assert.deepEqual(res, { ok: true, n: 1, total: 4, positive: 1, negative: 0, unlabeled: 3, stats: { files: 2, lines: 9, skipped: 0, timedOut: false } });
  assert.deepEqual(await prompts(root), ['uno', 'dos', 'tres', 'cuatro']);
});

test('R47: al reunir el límite no se abren más sesiones, y de más se quedan las recientes', async (t) => {
  const { root, session, run } = await importProject(t);
  await session('nueva.jsonl', review(9, 'nueva', 'R'), 0);
  await session('media.jsonl', [...review(1, 'primera', 'R'), ...review(5, 'media', 'R')], 50);
  await session('vieja.jsonl', review(0, 'vieja', 'R'), 90);
  assert.equal((await run({ limit: 1 })).stats.files, 1);
  assert.equal((await run({ limit: 2 })).stats.files, 2);
  assert.deepEqual(await prompts(root, 2), ['media', 'nueva']);
});

test('R47: si el plazo se agota a mitad, se guarda lo leído y no se siguen abriendo archivos', async (t) => {
  const { root, session, run } = await importProject(t);
  await session('a.jsonl', review(9, 'leída', 'R'), 0);
  await session('b.jsonl', review(5, 'a medias', 'R'), 50);
  await session('c.jsonl', review(1, 'ni se abre', 'R'), 90);
  const seen = [];
  let late = 0;
  const real = Date.now;
  t.mock.method(Date, 'now', () => real() + late);
  const res = await run({ budgetMs: 60_000, onProgress: ({ file }) => { seen.push(file); if (file === 2) late = 120_000; } });
  assert.deepEqual([res.ok, res.total, res.stats.timedOut], [true, 1, true]);
  assert.deepEqual(seen, [1, 2]);
  assert.deepEqual(await prompts(root), ['leída']);
  assert.equal((await importStatus(root, AGENT)).timedOut, true);
});

test('R47: una sesión que desaparece a mitad no impide leer las demás', async (t) => {
  const { session, run } = await importProject(t);
  const gone = await session('a.jsonl', review(9, 'perdida', 'R'), 0);
  await session('b.jsonl', review(5, 'queda', 'R'), 50);
  const res = await run({ onProgress: ({ file }) => (file === 1 ? rm(gone) : undefined) });
  assert.deepEqual([res.ok, res.total, res.stats.files], [true, 1, 1]);
});

test('R47: de las peticiones con y sin la skill se guardan 50 de cada, las más recientes', async (t) => {
  const { root, session, run } = await importProject(t, { '.claude/skills/notas/SKILL.md': '---\nname: notas\ndescription: x\n---\nx\n' });
  const item = { kind: 'skill', id: 'notas' };
  const asks = (from, n) => Array.from({ length: n }, (_, i) => ({ type: 'user', timestamp: at(from + i), message: { content: `p${from + i}` } }));
  const uses = [{ type: 'user', timestamp: at(500), message: { content: 'usa' } }, { type: 'assistant', timestamp: at(500), message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'notas' } }, { type: 'text', text: 'ok' }] } }];
  await session('nueva.jsonl', [...asks(100, 30), ...uses], 0);
  await session('vieja.jsonl', asks(0, 30), 50);
  assert.equal((await run({ item })).ok, true);
  const { activation } = await loadBatch(root, item, 1);
  assert.deepEqual([activation.unused.length, activation.unused[0], activation.unused.at(-1), activation.used], [50, 'p10', 'p129', ['usa']]);
});

// ── Estado ────────────────────────────────────────────────────────────────────────────────────────
test('R47: el tablero ve por qué archivo va la importación y cómo terminó', async (t) => {
  const { root, session, run } = await importProject(t);
  const now = () => new Date(at(30));
  const statuses = [];
  assert.equal(await importStatus(root, AGENT), null);
  assert.equal((await run({ now })).reason, 'no-episodes');
  assert.deepEqual(await importStatus(root, AGENT), { status: 'failed', startedAt: at(30), reason: 'no-episodes' });
  await session('a.jsonl', review(1, 'P', 'R', 'mal'));
  await run({ now, onProgress: async () => { statuses.push(await importStatus(root, AGENT)); } });
  assert.deepEqual(statuses, [{ status: 'running', startedAt: at(30), file: 1, files: 1, episodes: 0 }]);
  assert.deepEqual(await importStatus(root, AGENT), {
    status: 'done', startedAt: at(30), n: 1, total: 1, pending: 1, positive: 0, negative: 1, unlabeled: 0, timedOut: false
  });
});

test('R47: un fallo inesperado termina como fallida, no a medias', async (t) => {
  const { root, session, run } = await importProject(t);
  await session('a.jsonl', review(1, 'P', 'R'));
  assert.deepEqual(await run({ onProgress: () => { throw new Error('inesperado'); } }), { ok: false, reason: 'failed' });
  assert.equal((await importStatus(root, AGENT)).status, 'failed');
});

test('R47: si la carpeta de resultados es un enlace hacia fuera no se escribe ni se lee nada en ella', async (t) => {
  const { root, session, run } = await importProject(t);
  await session('a.jsonl', review(1, 'P', 'R'));
  const outside = await linkedOutside(t, root, OUT);
  assert.deepEqual(await run(), { ok: false, reason: 'unsafe-path' });
  assert.deepEqual(await readdir(outside), []);
  await writeFiles(outside, { 'imports/agent.revisor/status.json': '{"status":"done"}', 'imports/agent.revisor/1.json': JSON.stringify({ item: AGENT, ...batchOf(EPISODE) }) });
  assert.equal(await importStatus(root, AGENT), null);
  assert.equal(await loadBatch(root, AGENT, 1), null);
});

test('R47: un estado que no se entiende se ignora', async (t) => {
  const { root } = await importProject(t);
  for (const text of ['', '{roto', 'null', '7', '{}', '{"status":1}']) {
    await writeFiles(root, { [`${FOLDER}/status.json`]: text });
    assert.equal(await importStatus(root, AGENT), null, text);
  }
});

// ── Lote guardado ─────────────────────────────────────────────────────────────────────────────────
const BAD_ITEMS = [null, undefined, { kind: 'mcp', id: 'x' }, { kind: 'agent', id: '../x' }, { kind: 'agent', id: 'a/b' }, { kind: 'agent' }, { kind: 'agent', id: 'x.' }];

test('R47: un elemento con un id que no sirve de carpeta no se guarda ni se lee', async (t) => {
  const { root } = await importProject(t);
  for (const item of BAD_ITEMS) {
    const name = JSON.stringify(item);
    assert.deepEqual(await saveBatch(root, item, batchOf(EPISODE)), { ok: false, reason: 'unsafe-path' }, name);
    assert.deepEqual([await saveImportStatus(root, item, { status: 'done' }), await importStatus(root, item), await loadBatch(root, item, 1)], [false, null, null], name);
  }
});

test('R47: hay sitio para 20 importaciones, sin pisar ninguna', async (t) => {
  const { root } = await importProject(t);
  for (let n = 1; n <= 20; n += 1) assert.deepEqual(await saveBatch(root, AGENT, batchOf({ ...EPISODE, prompt: `P${n}` })), { ok: true, n });
  assert.deepEqual(await saveBatch(root, AGENT, batchOf(EPISODE)), { ok: false, reason: 'limit' });
  assert.deepEqual([await prompts(root, 1), await prompts(root, 20)], [['P1'], ['P20']]);
  await writeFiles(root, { [`${FOLDER}/21.json`]: JSON.stringify({ item: AGENT, ...batchOf(EPISODE) }), [`${FOLDER}/0.json`]: JSON.stringify({ item: AGENT, ...batchOf(EPISODE) }) });
  for (const n of [0, 21, 1.5, '1', undefined]) assert.equal(await loadBatch(root, AGENT, n), null, String(n));
});

test('R47: un lote enorme, o un número ocupado por una carpeta, se rechaza con su motivo', async (t) => {
  const { root } = await importProject(t);
  assert.deepEqual(await saveBatch(root, AGENT, batchOf({ ...EPISODE, output: 'x'.repeat(16 * 1024 * 1024) })), { ok: false, reason: 'too-large' });
  await mkdir(join(root, ...FOLDER.split('/'), '1.json'), { recursive: true });
  assert.deepEqual(await saveBatch(root, AGENT, batchOf(EPISODE)), { ok: false, reason: 'unsafe-path' });
});

test('R47: al releer un lote solo valen los episodios bien formados', async (t) => {
  const { root } = await importProject(t);
  const bad = [
    null, 'x', 7, ...['prompt', 'output', 'at', 'source'].map((field) => ({ ...EPISODE, [field]: 5 })),
    { ...EPISODE, reaction: 5 }, { ...EPISODE, reaction: undefined }, { ...EPISODE, suggested: 'quizá' }, { ...EPISODE, split: 'otra' }, { ...EPISODE, decided: 'nunca' }
  ];
  const good = [
    EPISODE, { ...EPISODE, prompt: 'B', reaction: 'bien', suggested: 'pass', split: 'dev', decided: 'discard' },
    { ...EPISODE, prompt: 'C', suggested: 'fail', split: 'test', decided: undefined }, { ...EPISODE, prompt: 'D', decided: 'dev' }
  ];
  await saveBatch(root, AGENT, batchOf(...bad, ...good));
  assert.deepEqual(await prompts(root), ['Revisa A', 'B', 'C', 'D']);
});

test('R47: las activaciones que no son texto se quitan, y sin ellas las listas van vacías', async (t) => {
  const { root } = await importProject(t);
  await saveBatch(root, AGENT, { ...batchOf(EPISODE), activation: { used: ['a', 7, null], unused: 'x' } });
  assert.deepEqual((await loadBatch(root, AGENT, 1)).activation, { used: ['a'], unused: [] });
  await saveBatch(root, AGENT, { episodes: [EPISODE] });
  assert.deepEqual((await loadBatch(root, AGENT, 2)).activation, { used: [], unused: [] });
});

test('R47: un lote de otro elemento, sin elemento o con claves prohibidas no se lee', async (t) => {
  const { root } = await importProject(t);
  const batch = batchOf(EPISODE);
  const texts = [
    { ...batch, item: { kind: 'skill', id: 'revisor' } }, { ...batch, item: { kind: 'agent', id: 'otro' } }, batch, { item: AGENT }
  ].map((value) => JSON.stringify(value));
  for (const text of [...texts, `{"__proto__":{},"item":${JSON.stringify(AGENT)},"episodes":[]}`, '{roto']) {
    await writeFiles(root, { [`${FOLDER}/1.json`]: text });
    assert.equal(await loadBatch(root, AGENT, 1), null, text.slice(0, 60));
  }
});

// ── Decidir ───────────────────────────────────────────────────────────────────────────────────────
async function withBatch(t, ...episodes) {
  const ctx = await importProject(t);
  await saveBatch(ctx.root, AGENT, batchOf(EPISODE, { ...EPISODE, prompt: 'Revisa B' }, ...episodes));
  const accept = (fields) => acceptEpisode({ root: ctx.root, item: AGENT, shared: false, n: 1, k: 1, ...fields });
  return { ...ctx, accept };
}

test('R47: lo pendiente solo baja en el estado de la importación que se está revisando', async (t) => {
  const { root, accept } = await withBatch(t);
  assert.equal((await accept({ verdict: 'discard' })).ok, true);
  assert.equal(await importStatus(root, AGENT), null, 'sin estado no se inventa uno');
  await saveImportStatus(root, AGENT, { status: 'done', n: 2, pending: 9 });
  assert.equal((await accept({ k: 2, verdict: 'discard' })).ok, true);
  assert.deepEqual(await importStatus(root, AGENT), { status: 'done', n: 2, pending: 9 });
});

test('R47: una etiqueta de calibración pide una expectativa de hasta 300 caracteres', async (t) => {
  const { root, accept } = await withBatch(t);
  const label = (expectations, extra) => accept({ verdict: 'good', split: 'dev', expectations, ...extra });
  const required = { ok: false, errors: [{ field: 'expectations', code: 'required' }] };
  for (const nothing of [undefined, 'texto suelto', [], [''], ['  '], [7]]) assert.deepEqual(await label(nothing), required, JSON.stringify(nothing));
  assert.deepEqual(await label(['x'.repeat(301)]), { ok: false, errors: [{ field: 'expectations', index: 0, code: 'too-long' }] });
  assert.deepEqual(await label(['x'], { note: 'n'.repeat(501) }), { ok: false, reason: 'invalid-label' });
  assert.deepEqual((await loadBatch(root, AGENT, 1)).episodes[0].decided, null, 'un rechazo no decide el episodio');
  assert.deepEqual(await label(['x'.repeat(300)]), { ok: true, labels: 1 });
  const [saved] = await readLabels(root, AGENT);
  assert.deepEqual([saved.human, saved.ai, saved.note, saved.split], ['pass', null, '', 'dev']);
});

test('R47: el caso creado mide el uso del agente y se compara con no tenerlo', async (t) => {
  const { root, accept } = await withBatch(t);
  const { file } = await accept({ verdict: 'good', split: 'train', name: 'caso', expectations: ['Dice si aprueba'] });
  const { value } = await readEvalFile(root, file);
  assert.equal(value.baseline, true);
  assert.deepEqual(value.cases[0].checks.map((check) => check.kind), ['agent-used']);
  assert.equal(value.cases[0].expected, undefined, 'sin respuesta esperada no se inventa una');
});

// ── Órdenes ───────────────────────────────────────────────────────────────────────────────────────
test('R47: una fecha tiene que existir y venir como AAAA-MM-DD; el límite va de 1 a 1000', () => {
  for (const day of ['2026-01-31', '2024-02-29']) assert.equal(isDay(day), true, day);
  for (const day of ['2026-02-30', '2026-13-01', '2026-1-1', ' 2026-01-01', '2026-01-01T00', 'x2026-01-01', '', null, 20260101, ['2026-01-01']]) assert.equal(isDay(day), false, String(day));
  for (const n of [1, 1000]) assert.equal(isLimit(n), true);
  for (const n of [0, 1001, -1, 1.5, '5', NaN, null]) assert.equal(isLimit(n), false, String(n));
});

test('R47: import-sessions rechaza opciones mal escritas sin leer nada', async (t) => {
  const { cli, root } = await importProject(t);
  for (const args of [['--limit', '5'], ['-x'], ['revisor', '--limit'], ['revisor', '--limit', '1001'], ['revisor', '--limit', '5x'], ['revisor', '--limit', 'x5'], ['revisor', '--limit', '0'],
    ['revisor', '--assistant'], ['revisor', '--limite', '2026-01-01'], ['revisor', '--since', 'x2026-01-01']]) {
    assert.deepEqual(await cli('import-sessions', ...args), { code: 1, lines: [T.usage], text: T.usage }, args.join(' '));
  }
  const unknown = await cli('import-sessions', 'fantasma');
  assert.deepEqual([unknown.code, unknown.lines.length], [1, 1]);
  assert.equal(await importStatus(root, AGENT), null);
});

test('R47: import-sessions avisa de lo que no leyó y dice cómo seguir', async (t) => {
  const { cli, session } = await importProject(t);
  await session('a.jsonl', review(1, 'P', 'R'));
  const clean = await cli('import-sessions', 'revisor', '--limit', '1000');
  assert.equal(clean.code, 0, clean.text);
  assert.ok(clean.lines.includes(D.importReview('agent:revisor', 1)), clean.text);
  assert.ok(!clean.lines.includes(D.importSkipped(0)) && !clean.lines.includes(D.importTimedOut), 'nada que avisar');
  await session('b.jsonl', ['x'.repeat(1024 * 1024 + 1)]);
  const partial = await cli('import-sessions', 'revisor', '--limit', '12');
  assert.ok(partial.lines.includes(D.importSkipped(1)), partial.text);
  let late = 0;
  const real = Date.now;
  t.mock.method(Date, 'now', () => { late += 200_000; return real() + late; });
  assert.ok((await cli('import-sessions', 'revisor')).lines.includes(D.importTimedOut));
});

test('R47: import-accept enseña cada episodio en una línea, con su día, su sugerencia y lo decidido', async (t) => {
  const long = { ...EPISODE, prompt: `mucho \n\n  espacio ${'x'.repeat(300)}`, output: 'salida', reaction: 'mal', suggested: 'fail', split: 'test', decided: 'dev' };
  const { cli } = await withBatch(t, long);
  const { code, lines } = await cli('import-accept', 'revisor', '1');
  assert.equal(code, 0);
  assert.equal(lines.length, 12, 'cuatro líneas por episodio');
  assert.equal(lines[0], D.episode(1, '2026-11-01', D.suggested.none, D.decided.none(D.splitNames.train)));
  assert.ok(lines[3].endsWith(': —'), 'sin reacción se dice');
  assert.equal(lines[8], D.episode(3, '2026-11-01', D.suggested.fail, D.decided.dev()));
  assert.ok(lines[9].includes(': mucho espacio x'));
  assert.equal(lines[9].split(': ')[1].length, 160);
  assert.deepEqual([lines[10].split(': ')[1], lines[11].split(': ')[1]], ['salida', 'mal']);
});

test('R47: import-accept rechaza números, veredictos y opciones que no entiende', async (t) => {
  const { cli, root } = await withBatch(t);
  const ok = ['--to', 'train', '--case', 'a', '--expect', 'x'];
  for (const args of [['revisor', '0'], ['revisor', '21'], ['revisor', '1x'], ['revisor', 'x1'], ['revisor', '201'], ['revisor', ''], ['revisor', '1', '0', 'good', ...ok],
    ['revisor', '1', '1x', 'good', ...ok], ['revisor', '1', 'x1', 'good', ...ok], ['revisor', '1', '10000', 'good', ...ok], ['revisor', '1', '1', 'bien', ...ok],
    ['revisor', '1', '1', 'good', ...ok, '--to', 'test'], ['revisor', '1', '1', 'good', ...ok, '--otra', 'x'], ['revisor', '1', '1', 'good', ...ok, '--expect'], ['revisor', '1', '1', 'good', ...ok, 'toString', 'x']]) {
    assert.deepEqual((await cli('import-accept', ...args)).lines, [T.usage], args.join(' '));
  }
  assert.equal((await cli('import-accept', 'fantasma', '1')).code, 1);
  assert.deepEqual((await cli('import-accept', 'revisor', '2')).lines, [D.importErrors['no-import']]);
  assert.deepEqual((await cli('import-accept', 'revisor', '19')).lines, [D.importErrors['no-import']]);
  assert.deepEqual((await cli('import-accept', 'revisor', '1', '12', 'discard')).lines, [D.importErrors['no-episode']]);
  assert.deepEqual(await prompts(root), ['Revisa A', 'Revisa B']);
});

test('R47: import-accept decide con el encargo editado, la nota y todas las expectativas', async (t) => {
  const { cli, root } = await withBatch(t, { ...EPISODE, prompt: 'Revisa C' });
  const made = await cli('import-accept', 'revisor', '1', '1', 'good', '--to', 'test', '--case', 'a', '--prompt', 'Editado', '--expect', 'uno', '--expect', 'dos');
  assert.deepEqual(made.lines, [T.evalWritten('evals/revisor/a.eval.yaml'), D.importVersioned]);
  const [made1] = (await readEvalFile(root, 'evals/revisor/a.eval.yaml')).value.cases;
  assert.deepEqual([made1.prompt, made1.expectations.map((e) => e.text ?? e)], ['Editado', ['uno', 'dos']]);
  const label = await cli('import-accept', 'revisor', '1', '2', 'bad', '--to', 'dev', '--expect', 'uno', '--note', 'por esto');
  assert.deepEqual(label.lines, [D.importLabelled(1), D.importVersioned]);
  assert.equal((await readLabels(root, AGENT))[0].note, 'por esto');
  assert.deepEqual(await cli('import-accept', 'revisor', '1', '3', 'discard'), { code: 0, lines: [D.importDiscarded], text: D.importDiscarded });
});

test('R47: import-accept nombra el campo que falla y, si es una lista, cuál de sus filas', async (t) => {
  const { cli } = await withBatch(t);
  const missing = await cli('import-accept', 'revisor', '1', '1', 'good', '--to', 'train', '--case', 'a');
  assert.deepEqual([missing.code, missing.lines], [1, [T.createErrors.required(T.createFields.expectations)]]);
  const long = await cli('import-accept', 'revisor', '1', '1', 'good', '--to', 'train', '--case', 'a', '--expect', 'bien', '--expect', 'x'.repeat(301));
  assert.deepEqual(long.lines, [T.createErrors['too-long'](T.createFields.expectations, 2)]);
});
