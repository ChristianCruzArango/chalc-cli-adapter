// Spec 044, R33, R44 y R51 (brief 44). Refuerzo de los conjuntos de casos: qué evals son del elemento, cómo se cambia su
// partición, qué corridas pueden alimentar una mejora y cuáles se comparan con un candidato. Sin IA.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { candidateComparison, generalization, side } from '../catalog/evals/lib/generalize.mjs';
import { itemEvals, itemFolder } from '../catalog/evals/lib/itemevals.mjs';
import { assignSplits, isSplit, setEvalSplit, splitOf } from '../catalog/evals/lib/splits.mjs';
import { finishedRun, improvementRuns, trainSelection } from '../catalog/evals/lib/trainruns.mjs';
import { docOf, fileOf, ITEM, putRun, runId, setsProject, yaml } from './helpers/evals-sets.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const TRAIN = fileOf('mejora');
const TEST = fileOf('prueba');
const PARTED = { [TRAIN]: yaml('mejora', 'train'), [TEST]: yaml('prueba', 'test') };

// ── Reparto y cambio de partición ─────────────────────────────────────────────────────────────────
test('R44: el reparto da cuántos casos van a mejora según el total, y un nombre repetido cuenta una vez', () => {
  const train = (n) => Object.values(assignSplits(Array.from({ length: n }, (_, i) => `c${i}`))).filter((s) => s === 'train').length;
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 10, 20].map(train), [1, 1, 2, 2, 3, 4, 4, 6, 12]);
  assert.deepEqual(assignSplits(['a', 'a', 'b']), assignSplits(['b', 'a']));
  assert.deepEqual(assignSplits([]), {});
  assert.deepEqual([isSplit('train'), isSplit('test'), isSplit('dev'), isSplit(undefined)], [true, true, false, false]);
  assert.deepEqual([splitOf(null), splitOf(undefined), splitOf({ split: 'dev' })], ['test', 'test', 'test']);
});

test('R44: el reparto no sigue el orden alfabético: depende del nombre', () => {
  const names = Array.from({ length: 10 }, (_, i) => `c${i}`);
  const inTrain = names.filter((name) => assignSplits(names)[name] === 'train');
  assert.notDeepEqual(inTrain, names.slice(0, 6));
  assert.notDeepEqual(inTrain, names.slice(4));
});

test('R44: cambiar la partición mueve los intentos solo si eran los de por defecto', async (t) => {
  const root = await setsProject(t);
  await mkdir(join(root, 'evals', 'notas'), { recursive: true });
  const cases = [[undefined, 1, 'test', 3], [undefined, undefined, 'test', 3], [undefined, 3, 'train', 3], ['test', 3, 'train', 1], ['test', 1, 'train', 1], ['train', 1, 'test', 3], ['train', 3, 'test', 3], ['test', 5, 'train', 5]];
  for (const ext of ['yaml', 'json']) for (const [from, trials, to, expected] of cases) {
    const file = `evals/notas/caso.eval.${ext}`;
    const { trials: _, ...doc } = docOf('caso', from);
    const text = ext === 'json' ? JSON.stringify({ ...doc, ...(trials && { trials }) }) : yaml('caso', from).replace(/^trials: .*\n/m, trials ? `trials: ${trials}\n` : '');
    await writeFile(join(root, ...file.split('/')), text);
    assert.deepEqual(await setEvalSplit({ root, file, split: to }), { ok: true, file, split: to, trials: expected }, `${ext} ${from} ${trials} ${to}`);
    const saved = await readFile(join(root, ...file.split('/')), 'utf8');
    if (ext === 'json') assert.deepEqual([JSON.parse(saved).split, JSON.parse(saved).trials, saved.endsWith('}\n')], [to, expected, true]);
    else assert.ok(saved.includes(`split: ${to}`) && saved.includes(`trials: ${expected}`), saved);
  }
});

test('R44: una partición, un archivo o una eval que no valen se rechazan y el archivo no cambia', async (t) => {
  const bad = { 'evals/notas/rota.eval.json': '{roto', 'evals/notas/clave.eval.json': '{"__proto__":{}}', 'evals/notas/mala.eval.yaml': 'name: x\n', 'evals/notas/linea.eval.yaml': '\t- : [' };
  const root = await setsProject(t, { ...PARTED, ...bad, 'fuera.eval.yaml': yaml('fuera'), 'evals/notas/grande.eval.json': `${JSON.stringify(docOf('grande'))}${' '.repeat(1024 * 1024)}` });
  assert.deepEqual(await setEvalSplit({ root, file: TRAIN, split: 'dev' }), { ok: false, reason: 'invalid-split' });
  for (const file of [undefined, 5, 'fuera.eval.yaml', 'evals/notas/falta.eval.yaml', 'evals/notas/grande.eval.json']) {
    assert.deepEqual(await setEvalSplit({ root, file, split: 'test' }), { ok: false, reason: 'invalid-file' }, String(file));
  }
  for (const [file, text] of Object.entries(bad)) {
    assert.deepEqual(await setEvalSplit({ root, file, split: 'test' }), { ok: false, reason: 'invalid-eval' }, file);
    assert.equal(await readFile(join(root, ...file.split('/')), 'utf8'), text);
  }
});

// ── Evals del elemento ────────────────────────────────────────────────────────────────────────────
test('R44: solo cuentan las evals válidas de la carpeta del elemento que apuntan a él', async (t) => {
  const root = await setsProject(t, {
    ...PARTED, [fileOf('antigua')]: yaml('antigua'), [fileOf('corta')]: yaml('corta', 'train').replace('skill:notas', 'notas'),
    [fileOf('ajena')]: yaml('ajena', 'train', {}, { kind: 'skill', id: 'otra' }), [fileOf('mala')]: `${yaml('mala', 'train')}otro: 1\n`, [fileOf('rota')]: '\t- : [',
    [fileOf('mejora', 'otra')]: yaml('mejora', 'train'), [fileOf('dentro', 'notas/sub')]: yaml('dentro', 'train')
  });
  const found = await itemEvals(root, ITEM);
  assert.deepEqual(found.map(({ file, split, declared }) => [file, split, declared]), [
    [fileOf('antigua'), 'test', false], [fileOf('corta'), 'train', true], [TRAIN, 'train', true], [TEST, 'test', true]
  ]);
  assert.equal(found[2].value.name, 'mejora');
});

test('R44: si otro tipo comparte el id, la carpeta lleva el tipo', async (t) => {
  const agent = { '.claude/agents/notas.md': '---\nname: notas\ndescription: x\n---\nx' };
  const root = await setsProject(t, { ...agent, ...PARTED, [fileOf('mejora', 'skill.notas')]: yaml('mejora', 'train') });
  assert.equal(await itemFolder(root, ITEM), 'skill.notas');
  assert.equal(await itemFolder(root, { kind: 'agent', id: 'notas' }), 'agent.notas');
  assert.deepEqual((await itemEvals(root, ITEM)).map((e) => e.file), [fileOf('mejora', 'skill.notas')]);
  const another = await setsProject(t, { '.claude/agents/otro.md': '---\nname: otro\ndescription: x\n---\nx' });
  assert.equal(await itemFolder(another, ITEM), 'notas', 'otro elemento de otro tipo no comparte nada');
});

// ── Corridas para mejorar ─────────────────────────────────────────────────────────────────────────
test('R33: sin id se toma la corrida terminada más reciente del elemento, por su fecha', async (t) => {
  const root = await setsProject(t);
  assert.equal(await finishedRun(root, ITEM), null);
  await putRun(root, 1, {}, { minute: 30 });
  await putRun(root, 2, {}, { minute: 40 });
  await putRun(root, 3, {}, { minute: 20 });
  await putRun(root, 4, { status: 'running' }, { minute: 50 });
  await putRun(root, 5, { target: { kind: 'agent', id: 'notas' } }, { minute: 51 });
  await putRun(root, 6, { target: { kind: 'skill', id: 'otra' } }, { minute: 52 });
  await putRun(root, 7, { target: undefined }, { minute: 53 });
  await putRun(root, 8, {}, { minute: 54, name: runId(18) });
  await putRun(root, 9, { id: 'raro' }, { minute: 55, name: 'raro' });
  assert.equal(await finishedRun(root, ITEM), runId(2));
});

test('R33: con id solo vale una corrida terminada de ese elemento cuyo archivo es el suyo', async (t) => {
  const root = await setsProject(t);
  await putRun(root, 1);
  await putRun(root, 2, { status: 'failed' });
  await putRun(root, 3, { target: { kind: 'agent', id: 'notas' } });
  await putRun(root, 4, {}, { name: runId(14) });
  assert.equal(await finishedRun(root, ITEM, runId(1)), runId(1));
  for (const id of [runId(2), runId(3), runId(14), runId(9), '../x', null]) assert.equal(await finishedRun(root, ITEM, id), null, String(id));
});

test('R44: con partición se usa la última corrida con fallos de cada caso de mejora, del mismo asistente', async (t) => {
  const other = fileOf('otra');
  const root = await setsProject(t, { ...PARTED, [other]: yaml('otra', 'train'), [fileOf('sana')]: yaml('sana', 'train'), [fileOf('antigua')]: yaml('antigua') });
  await putRun(root, 1);
  await putRun(root, 2, { evalFile: other });
  await putRun(root, 3, { trials: [{ outcome: 'pass' }, { outcome: 'fail' }] });
  await putRun(root, 4, { evalFile: fileOf('sana') });
  await putRun(root, 5, { evalFile: fileOf('sana'), trials: [{ outcome: 'pass' }, null] });
  await putRun(root, 6, { evalFile: TEST });
  await putRun(root, 7, { candidate: 1 });
  await putRun(root, 8, { evalFile: other, assistant: 'codex' }, { minute: 0 });
  await putRun(root, 9, {}, { name: runId(19) });
  await putRun(root, 10, { evalFile: other, trials: 'x', assistant: 'cursor' });
  const all = { ok: true, runIds: [runId(3), runId(2)] };
  assert.deepEqual(await trainSelection(root, ITEM), all);
  assert.deepEqual(await improvementRuns(root, ITEM), { ...all, partitioned: true });
  assert.deepEqual(await trainSelection(root, ITEM, runId(2)), { ok: true, runIds: [runId(2), runId(3)] });
  assert.deepEqual(await trainSelection(root, ITEM, runId(1)), { ok: true, runIds: [runId(1), runId(3), runId(2)] }, 'la pedida va primero aunque no sea la última');
  assert.deepEqual(await trainSelection(root, ITEM, runId(8)), { ok: true, runIds: [runId(8)] }, 'solo las de su asistente');
});

test('R44: una corrida de prueba, sin terminar o que no existe se rechaza con su motivo', async (t) => {
  const root = await setsProject(t, PARTED);
  assert.deepEqual(await trainSelection(root, ITEM), { ok: false, reason: 'no-train-run' });
  await putRun(root, 1, { evalFile: TEST });
  await putRun(root, 2, { status: 'running' });
  await putRun(root, 3, {}, { name: runId(13) });
  assert.deepEqual(await improvementRuns(root, ITEM), { ok: false, reason: 'no-train-run', partitioned: true });
  assert.deepEqual(await trainSelection(root, ITEM, runId(1)), { ok: false, reason: 'test-run' });
  for (const id of [runId(2), runId(13), runId(9), 'x']) assert.deepEqual(await trainSelection(root, ITEM, id), { ok: false, reason: 'no-run' }, id);
});

test('R33: sin ninguna eval particionada rige la última corrida del elemento', async (t) => {
  const root = await setsProject(t, { [TRAIN]: yaml('mejora') });
  assert.equal(await trainSelection(root, ITEM), null);
  assert.deepEqual(await improvementRuns(root, ITEM), { ok: false, reason: 'no-run' });
  await putRun(root, 1, { trials: [] });
  assert.deepEqual(await improvementRuns(root, ITEM), { ok: true, partitioned: false, runIds: [runId(1)] });
});

// ── ¿Generaliza? ──────────────────────────────────────────────────────────────────────────────────
test('R44: lo no medido no entra en la media, y el veredicto necesita una subida de verdad', () => {
  const row = (split, before, after) => ({ split, before, after });
  assert.deepEqual(side([row('train', 0, 1), row('train', 0.5, 0.5), row('train', null, 1), row('train', 1, null), row('test', 1, 1)], 'train'), { before: 0.25, after: 0.75, delta: 0.5, evals: 2 });
  assert.equal(side([row('test', 0, 1), row('train', undefined, 1)], 'train'), null);
  const verdict = (...rows) => generalization(rows).verdict;
  assert.equal(verdict(row('train', 1, 0), row('test', 0, 1)), 'none');
  assert.equal(verdict(row('train', 0, 0), row('test', 0, 1)), 'none');
  assert.equal(verdict(row('test', 0, 1)), 'none');
  assert.equal(verdict(row('train', 0, 1), row('test', null, 1)), 'untested');
  assert.equal(verdict(row('train', 0, 1), row('test', 0, 0.1)), 'general');
});

test('R44, R51: un candidato se compara con su última corrida terminada de cada eval y de un solo asistente', async (t) => {
  const root = await setsProject(t, PARTED);
  const none = { train: null, test: null, verdict: 'none', files: [] };
  assert.deepEqual(await candidateComparison(root, ITEM, 1), none);
  const cmp = (before, after) => ({ candidate: 1, comparison: { before, after } });
  await putRun(root, 0, cmp(0, 0.7), { minute: 5 });
  await putRun(root, 1, cmp(0, 0.2), { minute: 30 });
  await putRun(root, 2, cmp(0, 1), { minute: 20 });
  await putRun(root, 3, { ...cmp(0, 0.5), evalFile: TEST }, { minute: 25 });
  const ok = await candidateComparison(root, ITEM, 1);
  assert.deepEqual([ok.verdict, ok.assistant, ok.train.after, ok.test.after], ['general', 'claude', 0.2, 0.5]);
  assert.deepEqual(ok.files, [{ file: TRAIN, split: 'train', before: 0, after: 0.2 }, { file: TEST, split: 'test', before: 0, after: 0.5 }]);
  // Nada de esto cuenta: otro candidato, otro elemento, sin terminar, sin fecha o de una eval que ya no está.
  await putRun(root, 4, { ...cmp(0, 0.9), candidate: 2 }, { minute: 40 });
  await putRun(root, 5, { ...cmp(0, 0.9), target: { kind: 'agent', id: 'notas' } }, { minute: 41 });
  await putRun(root, 6, { ...cmp(0, 0.9), target: { kind: 'skill', id: 'otra' } }, { minute: 42 });
  await putRun(root, 7, { ...cmp(0, 0.9), status: 'cancelled' }, { minute: 43 });
  await putRun(root, 8, { ...cmp(0, 0.9), finishedAt: 5 });
  await putRun(root, 9, { ...cmp(0, 0.9), target: null }, { minute: 44 });
  await putRun(root, 10, { ...cmp(0, 0.9), evalFile: fileOf('borrada') }, { minute: 10 });
  assert.deepEqual(await candidateComparison(root, ITEM, 1), ok);
  // Una corrida más reciente de otro asistente cambia la cuenta entera, salvo que se pida uno.
  await putRun(root, 11, { ...cmp(0.5, 0.4), assistant: 'codex' }, { minute: 50 });
  await putRun(root, 12, { candidate: 1, assistant: 'codex', evalFile: TEST }, { minute: 49 });
  const codex = await candidateComparison(root, ITEM, 1);
  assert.deepEqual([codex.assistant, codex.verdict, codex.files.map((row) => row.file)], ['codex', 'none', [TRAIN]]);
  assert.deepEqual(await candidateComparison(root, ITEM, 1, { assistant: 'claude' }), ok);
});

test('R44: una carpeta de evals enlazada hacia fuera no aporta evals ni se modifica', async (t) => {
  const root = await setsProject(t);
  const outside = await tempDir(t, 'chalc-044-sets-out-');
  await writeFile(join(outside, 'mejora.eval.yaml'), yaml('mejora', 'train'));
  await mkdir(join(root, 'evals'));
  await symlink(outside, join(root, 'evals', 'notas'), 'junction');
  assert.deepEqual(await itemEvals(root, ITEM), []);
  assert.equal((await setEvalSplit({ root, file: TRAIN, split: 'test' })).ok, false);
  assert.equal(await readFile(join(outside, 'mejora.eval.yaml'), 'utf8'), yaml('mejora', 'train'));
  assert.deepEqual(await readdir(outside), ['mejora.eval.yaml']);
});
