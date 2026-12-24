// Spec 044, R42, R44 y R45 (brief 44). Refuerzo del formulario de evals a mano: límites justos de cada campo, partición y
// referencias en la ida y vuelta, qué eval se abre solo para leer y qué pasa si el disco cambia entre medias. Sin IA.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createManualEval, evalOfForm, formOfEval, loadManualForm, saveManualEval } from '../catalog/evals/lib/manual.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const SKILL = { kind: 'skill', id: 'notas' };
const AGENT = { kind: 'agent', id: 'revisor' };
const FILE = 'evals/notas/caso.eval.yaml';
const READ_ONLY = { ok: false, reason: 'read-only' };
const form = (extra = {}) => ({
  name: 'caso', prompt: 'Prepara el resumen', expected: 'Lista', expectations: ['Cita el número'], files: [], checks: [],
  usesTarget: true, baseline: true, trials: 1, ...extra
});
const codes = (extra, item = SKILL) => {
  const res = evalOfForm(item, form(extra));
  return res.ok ? [] : res.errors.map((e) => [e.field, e.code, e.index].filter((v) => v !== undefined).join(':'));
};

async function project(t, files = {}) {
  const root = await tempDir(t, 'chalc-044-manualm-');
  await writeFiles(root, {
    '.chalc.json': '{"target":"claude"}', '.claude/skills/notas/SKILL.md': '---\nname: notas\ndescription: x\n---\nx',
    '.claude/agents/revisor.md': '---\nname: revisor\ndescription: x\n---\nx', ...files
  });
  return root;
}
const jsonEval = (extra = {}, item = SKILL) => JSON.stringify({ ...evalOfForm(item, form()).doc, ...extra });

// ── Validación ────────────────────────────────────────────────────────────────────────────────────
test('R42: el tamaño justo de cada campo se admite', () => {
  const content = 'x'.repeat(64 * 1024);
  const full = {
    name: 'a'.repeat(60), prompt: 'x'.repeat(4000), expected: 'x'.repeat(2000), expectations: Array.from({ length: 10 }, () => 'x'.repeat(300)),
    files: Array.from({ length: 10 }, (_, i) => ({ path: `f${i}.txt`, content })), checks: Array.from({ length: 10 }, () => ({ kind: 'output-contains', value: 'x'.repeat(1000) })),
    referenceGood: 'x'.repeat(4000), referenceBad: 'y'.repeat(4000), split: 'test'
  };
  assert.deepEqual(codes(full), []);
  assert.deepEqual(codes({ checks: [{ kind: 'output-contains', value: 'x'.repeat(1001) }], referenceGood: 'x'.repeat(4001) }), ['checks:too-long:0', 'referenceGood:too-long']);
});

test('R42: un campo de otro tipo es un error de ese campo, no un fallo', () => {
  assert.deepEqual(codes({ name: 5 }), ['name:required']);
  assert.deepEqual(codes({ prompt: 5 }), ['prompt:required']);
  assert.deepEqual(codes({ expected: undefined }), ['expected:invalid']);
  assert.deepEqual(codes({ expectations: 'x', files: null, checks: {} }), ['expectations:invalid', 'files:invalid', 'checks:invalid']);
  assert.deepEqual(codes({ expectations: ['bien', 7] }), ['expectations:required:1']);
  assert.deepEqual(codes({ files: [null, { path: 'a', content: 5 }, { path: 'a.txt', content: 'x\0' }, { path: 5, content: 'x' }, { path: '__proto__', content: 'x' }] }),
    ['files:invalid:0', 'files:invalid:1', 'files:invalid:2', 'files:unsafe-path:3', 'files:unsafe-path:4']);
  assert.deepEqual(codes({ checks: [null, 'x', { value: 'x' }] }), ['checks:invalid-check:0', 'checks:invalid-check:1', 'checks:invalid-check:2']);
  for (const extra of [{ referenceGood: 5 }, { referenceBad: null }, { split: 'dev' }, { split: null }, { baseline: 'sí' }, { usesTarget: undefined }]) {
    const [field] = Object.keys(extra);
    assert.deepEqual(codes(extra), [`${field === 'usesTarget' ? 'baseline' : field}:invalid`], JSON.stringify(extra));
  }
});

test('R42: una orden escondida en una comprobación se rechaza la lleve en el campo que la lleve', () => {
  const plain = { kind: 'output-contains', value: 'x' };
  for (const extra of [{ kind: 'command' }, { command: 'ls' }, { commands: ['ls'] }, { allow: ['ls'] }, { setup: {} }, { run: 'ls' }]) {
    assert.deepEqual(codes({ checks: [{ ...plain, ...extra }] }), ['checks:command-not-allowed:0'], JSON.stringify(extra));
  }
});

test('R42: dos archivos distintos no se confunden y el repetido se señala en su fila', () => {
  const file = (path) => ({ path, content: 'x' });
  assert.deepEqual(codes({ files: [file('a.txt'), file('b.txt')] }), []);
  assert.deepEqual(codes({ files: [file('a.txt'), file('b.txt'), file('b.txt')] }), ['files:invalid:2']);
});

test('R42: si la eval no se puede construir se dice en el formulario', () => {
  assert.deepEqual(codes({}, { kind: 'agent', id: ' ' }), ['name:invalid']);
  const files = Array.from({ length: 10 }, (_, i) => ({ path: `f${i}.txt`, content: '\u0001'.repeat(64 * 1024) }));
  assert.deepEqual(codes({ files }), ['files:too-long'], 'el archivo final tiene su propio tope');
});

// ── Construir y volver ────────────────────────────────────────────────────────────────────────────
test('R44, R45: la partición y las referencias solo aparecen en la eval si se rellenaron', () => {
  const doc = (extra) => evalOfForm(SKILL, form(extra)).doc;
  const plain = doc();
  assert.deepEqual([Object.hasOwn(plain, 'split'), Object.hasOwn(plain.cases[0], 'reference')], [false, false]);
  assert.equal(Object.hasOwn(doc({ referenceGood: '  ', referenceBad: '' }).cases[0], 'reference'), false);
  assert.deepEqual(doc({ referenceGood: 'buena', referenceBad: ' ' }).cases[0].reference, { good: 'buena' });
  assert.deepEqual(doc({ referenceBad: 'mala' }).cases[0].reference, { bad: 'mala' });
  assert.equal(doc({ split: 'train' }).split, 'train');
});

test('R42: las comprobaciones se numeran desde 1 y conservan su orden', () => {
  const { doc } = evalOfForm(SKILL, form({ checks: [{ kind: 'output-contains', value: 'a' }, { kind: 'file-exists', value: 'b.txt' }] }));
  assert.deepEqual(doc.cases[0].checks.map((check) => check.id), ['uses-target', 'check-1', 'check-2']);
});

test('R42, R44, R45: ida y vuelta con partición, referencias y texto con símbolos', () => {
  const checks = [{ kind: 'output-not-contains', value: 'a\\b (c|d)* [x] {2}^$ .-/?\nfin' }];
  for (const extra of [{}, { split: 'train' }, { split: 'test', trials: 3 }, { referenceGood: 'buena' }, { referenceBad: 'mala' }, { expected: '' }, { checks }]) {
    const source = form(extra);
    assert.deepEqual(formOfEval(evalOfForm(SKILL, source).doc, SKILL), { ok: true, form: source }, JSON.stringify(extra));
  }
});

test('R42: una eval escrita a mano que deja los valores por defecto también se puede editar', () => {
  const { doc } = evalOfForm(SKILL, form({ expected: '', baseline: false }));
  const { baseline, ...rest } = doc;
  assert.equal(formOfEval(rest, SKILL).ok, true, 'sin baseline');
  assert.equal(formOfEval({ ...doc, setup: {} }, SKILL).ok, true, 'sin archivos');
  assert.equal(formOfEval({ ...doc, cases: [{ ...doc.cases[0], expected: '' }] }, SKILL).ok, true, 'respuesta esperada vacía');
  assert.equal(formOfEval({ ...doc, cases: [{ ...doc.cases[0], checks: [{ ...doc.cases[0].checks[0], id: 'otro-id' }] }] }, SKILL).ok, true, 'otro id de comprobación');
});

test('R42: lo que el formulario perdería al guardar se abre solo para leer', () => {
  const { doc } = evalOfForm(SKILL, form({ referenceGood: 'buena' }));
  const [only] = doc.cases;
  const withCheck = (check) => ({ ...doc, cases: [{ ...only, checks: [...only.checks, check] }] });
  const cases = [
    'texto', [], { ...doc, cases: 'x' }, { ...doc, cases: [] }, { ...doc, cases: ['x'] }, { ...doc, cases: [{ ...only, checks: undefined }] }, { ...doc, cases: [{ ...only, checks: 'x' }] },
    withCheck(null), withCheck('x'), withCheck({ id: 'a', kind: 'output-matches', pattern: 5 }), withCheck({ id: 'a', kind: 'output-matches', pattern: '^(?![\\s\\S]*a.b)' }),
    withCheck({ id: 'a', kind: 'output-matches', pattern: '^(?![\\s\\S]*ab' }), withCheck({ id: 'a', kind: 'output-matches', pattern: 'ab)' }), withCheck({ id: 'a', kind: 'file-matches', path: 'a.txt', pattern: '^(?![\\s\\S]*ab)' }),
    { ...doc, setup: { files: 'x' } }, { ...doc, setup: { files: {}, otro: 1 } }, { ...doc, split: 'dev' }, { ...doc, nota: 'x' },
    { ...doc, cases: [{ ...only, reference: { good: 'buena', bad: 5 } }] }, { ...doc, cases: [{ ...only, reference: { otra: 'x' } }] }, { ...doc, cases: [{ ...only, expected: 5 }] }
  ];
  for (const value of cases) assert.deepEqual(formOfEval(value, SKILL), READ_ONLY, JSON.stringify(value).slice(-160));
});

// ── Crear ─────────────────────────────────────────────────────────────────────────────────────────
test('R42: crear en una carpeta enlazada o para un id que no es una carpeta se rechaza sin escribir', async (t) => {
  const root = await project(t);
  const outside = await tempDir(t, 'chalc-044-out-');
  await mkdir(join(root, 'evals'));
  await symlink(outside, join(root, 'evals', 'notas'), 'junction');
  const unsafe = { ok: false, reason: 'unsafe-path' };
  assert.deepEqual(await createManualEval({ root, item: SKILL, shared: false, form: form() }), unsafe);
  assert.deepEqual(await readdir(outside), []);
  assert.deepEqual(await createManualEval({ root, item: { kind: 'agent', id: '../fuera' }, shared: false, form: form() }), unsafe);
  assert.deepEqual(await readdir(join(root, 'evals')), ['notas']);
});

test('R42: un nombre que solo cambia en las mayúsculas ya existe', async (t) => {
  const root = await project(t, { 'evals/notas/CASO.eval.yaml': 'name: x\n' });
  assert.deepEqual(await createManualEval({ root, item: SKILL, shared: false, form: form() }), { ok: false, errors: [{ field: 'name', code: 'exists' }] });
  assert.deepEqual(await readdir(join(root, 'evals', 'notas')), ['CASO.eval.yaml']);
});

// ── Abrir y guardar ───────────────────────────────────────────────────────────────────────────────
test('R42: el elemento se reconoce por su tipo e id, o por el id si no hay dos iguales', async (t) => {
  const file = 'evals/x/caso.eval.json';
  const agent = (target) => ({ [file]: jsonEval({ target }, AGENT) });
  const idOf = async (files) => (await loadManualForm({ root: await project(t, files), file })).id;
  assert.equal(await idOf(agent('agent:revisor')), 'agent:revisor');
  assert.equal(await idOf(agent('revisor')), 'agent:revisor');
  assert.equal(await idOf(agent('nadie')), '');
  assert.equal(await idOf(agent(5)), '');
  assert.equal(await idOf({ ...agent('revisor'), '.claude/skills/revisor/SKILL.md': '---\nname: revisor\ndescription: x\n---\nx' }), '', 'con dos candidatos no se adivina');
});

test('R42: una eval de un elemento que ya no existe se abre solo para leer y no se guarda', async (t) => {
  const file = 'evals/x/caso.eval.json';
  const root = await project(t, { [file]: jsonEval({ target: 'skill:borrada' }) });
  assert.deepEqual(await loadManualForm({ root, file }), { ok: true, id: '', readonly: true });
  const revision = createHash('sha256').update(await readFile(join(root, file))).digest('hex');
  assert.deepEqual(await saveManualEval({ root, file, form: form(), revision }), READ_ONLY);
});

test('R42: un archivo ilegible, con claves prohibidas o enorme no rompe el tablero', async (t) => {
  const file = 'evals/x/caso.eval.json';
  for (const [text, expected] of [['{roto', { ok: true, id: '', readonly: true }], ['{"__proto__":{}}', { ok: true, id: '', readonly: true }], ['[]', { ok: true, id: '', readonly: true }],
    [`"${'x'.repeat(1024 * 1024)}"`, { ok: false, reason: 'invalid-file' }]]) {
    assert.deepEqual(await loadManualForm({ root: await project(t, { [file]: text }), file }), expected, text.slice(0, 20));
  }
  const root = await project(t);
  await writeFiles(root, { 'fuera.eval.json': jsonEval(), 'evals/notas/nota.json': jsonEval() });
  for (const bad of [undefined, null, 7, [FILE], '', 'fuera.eval.json', 'evals/../fuera.eval.json', 'evals/notas/nota.json']) assert.deepEqual(await loadManualForm({ root, file: bad }), { ok: false, reason: 'invalid-file' });
});

test('R42: el terminal y el tablero guardan texto con acentos con la misma huella', async (t) => {
  const root = await project(t);
  await createManualEval({ root, item: SKILL, shared: false, form: form({ prompt: 'Prepara el año nuevo ñ €' }) });
  const { revision } = await loadManualForm({ root, file: FILE });
  assert.equal(revision, createHash('sha256').update(await readFile(join(root, ...FILE.split('/')))).digest('hex'));
});

test('R42: con la huella vieja no se guarda aunque el formulario sea válido, y el archivo queda como estaba', async (t) => {
  const root = await project(t);
  const full = join(root, ...FILE.split('/'));
  await createManualEval({ root, item: SKILL, shared: false, form: form() });
  const { revision } = await loadManualForm({ root, file: FILE });
  const other = (await readFile(full, 'utf8')).replace('Cita el número', 'Otra persona');
  await writeFile(full, other);
  assert.deepEqual(await saveManualEval({ root, file: FILE, form: form({ prompt: 'Mío' }), revision }), { ok: false, reason: 'stale-preview' });
  assert.equal(await readFile(full, 'utf8'), other);
});
