// Spec 044, R45, R46 y R52 (brief 44). Refuerzo de las referencias y de la calibración del juez: qué se califica y qué se
// guarda, qué etiqueta es válida, qué cuenta como acuerdo y qué ejemplos ve el calificador. El asistente es un script local.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { appendLabel, examplesFor, gradeExamples, judgeMetrics, labelFromRun, latestJudge, readLabels } from '../catalog/evals/lib/labels.mjs';
import { checkReferences, referenceCalls, referenceState, referenceVerdict } from '../catalog/evals/lib/references.mjs';
import { docOf, EXP, fakeAssistant, fileOf, ITEM, putRun, runId, setsProject, yaml } from './helpers/evals-sets.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const FILE = fileOf('caso');
const REFS = { good: 'BUENA', bad: 'MALA' };
const LABELS = ['evals', 'notas', 'labels.jsonl'];
const now = () => new Date('2026-12-01T10:00:00.000Z');

// La buena cumple las dos expectativas; la mala, solo la primera. Cada llamada cuesta 0,25.
const GRADES = `const good = input.includes('BUENA');
  const results = ${JSON.stringify(EXP)}.map((text, i) => ({ text, passed: good || i === 0, evidence: 'cita' }));
  return { type: 'result', result: JSON.stringify({ results, critique: [] }), total_cost_usd: 0.25 };`;

// ── Referencias ───────────────────────────────────────────────────────────────────────────────────
test('R45: solo se cuentan las referencias de casos con expectativas', () => {
  const c = (reference, expectations = EXP) => ({ reference, expectations });
  const calls = (...cases) => referenceCalls({ cases });
  assert.deepEqual([calls(c(REFS)), calls(c({ good: 'x' })), calls(c({ bad: 'x' }), c(REFS))], [2, 1, 3]);
  assert.deepEqual([calls(c(undefined)), calls(c({ good: 5 })), calls(c(REFS, [])), calls({ reference: REFS }), calls(null)], [0, 0, 0, 0, 0]);
  for (const value of [undefined, null, {}, { cases: 'x' }]) assert.equal(referenceCalls(value), 0);
});

test('R45: una mala que falla algo distingue; sin ninguna referencia no hay nada débil', () => {
  assert.deepEqual(referenceVerdict(EXP, null, null), { status: 'ok', weak: [] });
  assert.deepEqual(referenceVerdict(EXP, [], [{ text: EXP[0], passed: true }, { text: EXP[1], passed: false }]), { status: 'ok', weak: [] });
});

test('R45: comprobar califica cada caso con sus datos, suma el coste y guarda el resultado con su fecha', async (t) => {
  const doc = docOf('caso', 'test', { reference: REFS });
  const [only] = doc.cases;
  const file = 'evals/notas/caso.eval.json';
  const { expected, ...noExpected } = only;
  const cases = [only, { ...only, name: 'sin-refs', reference: undefined }, { ...noExpected, name: 'solo-buena', reference: { good: 'BUENA' } }];
  const root = await setsProject(t, { [file]: JSON.stringify({ ...doc, cases }) });
  const { assistant, prompts } = await fakeAssistant(t, GRADES);
  assert.equal(await referenceState(root, file), null, 'antes de comprobar no hay estado');
  const res = await checkReferences({ root, file, assistant, lang: 'es', yes: true, now });
  assert.deepEqual(res, { ok: true, status: 'ok', calls: 3, costUsd: 0.75, cases: [{ name: 'caso', status: 'ok', weak: [] }, { name: 'solo-buena', status: 'ok', weak: [] }] });
  const sent = await prompts();
  assert.equal(sent.length, 3);
  assert.ok(sent[0].includes('Prepara el resumen') && sent[0].includes('Una lista') && sent[0].includes(EXP[1]));
  assert.ok(!sent[0].includes('MALA') && sent[1].includes('MALA') && !sent[1].includes('BUENA'));
  const saved = await referenceState(root, file);
  assert.deepEqual([saved.file, saved.status, saved.calls, saved.costUsd, saved.grader, saved.checkedAt], [file, 'ok', 3, 0.75, 'claude', now().toISOString()]);
  await writeFile(join(root, ...file.split('/')), JSON.stringify({ ...doc, trials: 2 }));
  assert.equal(await referenceState(root, file), null, 'si la eval cambia, deja de valer');
});

test('R45: basta un caso mal planteado para que la eval lo esté', async (t) => {
  const doc = docOf('caso', 'test', { reference: REFS });
  const [only] = doc.cases;
  const file = 'evals/notas/caso.eval.json';
  const root = await setsProject(t, { [file]: JSON.stringify({ ...doc, cases: [{ ...only, reference: { good: 'otra' } }, { ...only, name: 'bien' }] }) });
  const { assistant } = await fakeAssistant(t, GRADES);
  const res = await checkReferences({ root, file, assistant, lang: 'es', yes: true, now });
  assert.deepEqual([res.status, res.cases.map((c) => c.status)], ['eval-mal-planteada', ['eval-mal-planteada', 'ok']]);
  assert.deepEqual(res.cases[0].weak, [{ text: EXP[1], reason: 'good-fails' }]);
});

test('R45: sin aprobación, sin referencias o con un archivo que no vale no se llama a la IA', async (t) => {
  const root = await setsProject(t, { [FILE]: yaml('caso', 'test'), [fileOf('mala')]: 'name: x\n', 'fuera.eval.yaml': yaml('fuera', 'test', { reference: REFS }) });
  const { assistant, prompts } = await fakeAssistant(t, GRADES);
  const check = (file, yes = true) => checkReferences({ root, file, assistant, lang: 'es', yes });
  for (const yes of [false, 'true', 1]) assert.deepEqual(await check(FILE, yes), { ok: false, reason: 'needs-approval' });
  assert.deepEqual(await check(FILE), { ok: false, reason: 'no-reference' });
  for (const file of [undefined, 5, 'fuera.eval.yaml', fileOf('mala'), fileOf('falta')]) assert.deepEqual(await check(file), { ok: false, reason: 'invalid-file' }, String(file));
  assert.equal(await referenceState(root, fileOf('mala')), null);
  assert.deepEqual(await prompts(), []);
});

test('R45: si la calificación falla se dice y queda guardado como fallo, con lo gastado', async (t) => {
  const root = await setsProject(t, { [FILE]: yaml('caso', 'test', { reference: REFS }) });
  const { assistant, prompts } = await fakeAssistant(t, `if (input.includes('MALA')) return { type: 'result', result: 'no es json', total_cost_usd: 0.5 }; ${GRADES}`);
  const res = await checkReferences({ root, file: FILE, assistant, lang: 'es', yes: true, now });
  assert.deepEqual([res.ok, typeof res.reason, Object.hasOwn(res, 'detail')], [false, 'string', true]);
  assert.ok((await prompts()).length >= 2);
  const saved = await referenceState(root, FILE);
  assert.deepEqual([saved.status, saved.cases], ['env-error', []]);
  assert.ok(saved.costUsd >= 0.75, String(saved.costUsd));
});

test('R45: si la carpeta de resultados sale del proyecto no se guarda ni se lee nada de allí', async (t) => {
  const root = await setsProject(t, { [FILE]: yaml('caso', 'test', { reference: { good: 'BUENA' } }) });
  const outside = await tempDir(t, 'chalc-044-refs-out-');
  await symlink(outside, join(root, '.chalc', 'evals-out'), 'junction');
  const { assistant } = await fakeAssistant(t, GRADES);
  assert.deepEqual(await checkReferences({ root, file: FILE, assistant, lang: 'es', yes: true, now }), { ok: false, reason: 'unsafe-path' });
  assert.equal(existsSync(join(outside, 'refs')), false);
  assert.equal(await referenceState(root, FILE), null);
});

// ── Etiquetas ─────────────────────────────────────────────────────────────────────────────────────
const label = (extra = {}) => ({ expectation: EXP[0], output: 'salida', ai: 'pass', human: 'pass', note: '', split: 'train', ...extra });
const minute = (n) => new Date(Date.UTC(2026, 11, 1, 10, n)).toISOString();

test('R46: una etiqueta con un campo que no vale se rechaza; en el límite justo se admite', async (t) => {
  const root = await setsProject(t);
  const put = (extra) => appendLabel({ root, item: ITEM, label: extra === null || typeof extra !== 'object' ? extra : label(extra), now });
  for (const bad of [null, undefined, 'x', { expectation: 5 }, { expectation: ' ' }, { expectation: 'x'.repeat(301) }, { output: 5 }, { human: undefined }, { human: null }, { ai: 'x' },
    { note: 5 }, { note: 'x'.repeat(501) }, { split: undefined }, { grader: 5 }, { grader: 'x'.repeat(301) }]) {
    assert.deepEqual(await put(bad), { ok: false, reason: 'invalid-label' }, JSON.stringify(bad)?.slice(0, 40));
  }
  assert.equal(existsSync(join(root, 'evals')), false, 'un rechazo no crea nada');
  for (const good of [{ expectation: 'x'.repeat(300), note: 'x'.repeat(500), grader: 'x'.repeat(300) }, { ai: null, split: 'dev' }, { ai: undefined, note: undefined, split: 'test' }]) assert.equal((await put(good)).ok, true);
  const saved = await readLabels(root, ITEM);
  assert.deepEqual(saved.map((l) => [l.ai, l.split, l.note.length, l.grader?.length]), [['pass', 'train', 500, 300], [null, 'dev', 0, undefined], [null, 'test', 0, undefined]]);
});

test('R46: se respeta la fecha dada si es una fecha; si no, se pone la de ahora', async (t) => {
  const root = await setsProject(t);
  for (const [i, at] of [minute(1), 'ayer', 5, undefined].entries()) await appendLabel({ root, item: ITEM, label: label({ output: `s${i}`, at }), now });
  assert.deepEqual((await readLabels(root, ITEM)).map((l) => l.at), [minute(1), now().toISOString(), now().toISOString(), now().toISOString()]);
});

test('R46: un elemento cuyo id no es un nombre de carpeta no guarda ni lee etiquetas', async (t) => {
  const root = await setsProject(t);
  for (const item of [undefined, {}, ...['.', '..', '../x', 'a/b', 'a\\b', '', 'a\0', 5].map((id) => ({ kind: 'skill', id }))]) {
    assert.deepEqual(await appendLabel({ root, item, label: label() }), { ok: false, reason: 'unsafe-path' }, JSON.stringify(item));
    assert.deepEqual(await readLabels(root, item), []);
  }
});

test('R46: añadir a un archivo sin salto final no une líneas, y las dañadas o vacías se ignoran', async (t) => {
  const line = JSON.stringify(label({ output: 'antigua', at: minute(1) }));
  const root = await setsProject(t, { [LABELS.join('/')]: `{roto\n\n${JSON.stringify({ ...label(), human: 'x' })}\n${line}` });
  assert.deepEqual(await appendLabel({ root, item: ITEM, label: label({ output: 'nueva' }), now }), { ok: true, count: 5 });
  assert.deepEqual((await readLabels(root, ITEM)).map((l) => l.output), ['antigua', 'nueva']);
  assert.ok((await readFile(join(root, ...LABELS), 'utf8')).includes(`${line}\n{`));
});

test('R46: cambiar de opinión sobre el mismo veredicto deja solo la última, al final', async (t) => {
  const root = await setsProject(t);
  const put = (extra) => appendLabel({ root, item: ITEM, label: label(extra), now });
  for (const extra of [{ human: 'fail' }, { output: 'otra' }, { expectation: EXP[1] }, { ai: 'fail' }, { split: 'dev' }, { grader: 'codex' }, { human: 'pass', note: 'lo pensé mejor' }]) await put(extra);
  const saved = await readLabels(root, ITEM);
  assert.equal(saved.length, 6, 'otra salida, expectativa, veredicto, partición o juez es otro veredicto');
  assert.deepEqual([saved.at(-1).human, saved.at(-1).note, saved.filter((l) => l.human === 'fail').length], ['pass', 'lo pensé mejor', 0]);
});

test('R46: un archivo o una carpeta enlazados no se siguen', { skip: process.platform === 'win32' }, async (t) => {
  const outside = await tempDir(t, 'chalc-044-labels-out-');
  await writeFile(join(outside, 'labels.jsonl'), `${JSON.stringify(label())}\n`);
  const linkedFile = await setsProject(t, { [FILE]: yaml('caso') });
  await symlink(join(outside, 'labels.jsonl'), join(linkedFile, ...LABELS), 'file');
  const linkedDir = await setsProject(t);
  await mkdir(join(linkedDir, 'evals'));
  await symlink(outside, join(linkedDir, 'evals', 'notas'), 'dir');
  for (const root of [linkedFile, linkedDir]) {
    assert.deepEqual(await appendLabel({ root, item: ITEM, label: label() }), { ok: false, reason: 'unsafe-path' });
    assert.deepEqual(await readLabels(root, ITEM), []);
  }
  assert.equal(await readFile(join(outside, 'labels.jsonl'), 'utf8'), `${JSON.stringify(label())}\n`);
});

// ── Métricas y ejemplos ───────────────────────────────────────────────────────────────────────────
test('R46: con 10 etiquetas y justo el 80 % de acuerdo el juez aún es fiable', () => {
  const many = (hits) => Array.from({ length: 10 }, (_, i) => label({ human: i < hits ? 'pass' : 'fail' }));
  assert.deepEqual(judgeMetrics(many(8)), { count: 10, agreement: 0.8, tpr: 1, tnr: 0, unreliable: false });
  assert.equal(judgeMetrics(many(7)).unreliable, true);
  assert.equal(judgeMetrics(many(0).slice(0, 9)).unreliable, false);
});

test('R52: el acuerdo es el del juez más reciente; sin juez anotado, el de las antiguas', () => {
  const old = [label({ human: 'fail', at: minute(1) }), label({ at: minute(2) })];
  const codex = label({ grader: 'codex', at: minute(5) });
  const cursor = label({ grader: 'cursor', human: 'fail', at: minute(4) });
  assert.deepEqual(latestJudge([]), { count: 0, agreement: null, tpr: null, tnr: null, unreliable: false });
  assert.deepEqual([latestJudge(old).count, latestJudge(old).agreement, Object.hasOwn(latestJudge(old), 'grader')], [2, 0.5, false]);
  const mixed = latestJudge([...old, codex, cursor, label({ ai: null, grader: 'claude', at: minute(9) })]);
  assert.deepEqual([mixed.grader, mixed.count, mixed.agreement], ['codex', 1, 1]);
  assert.equal(latestJudge([codex, { ...cursor, at: minute(5) }]).grader, 'cursor', 'a igual fecha gana la guardada después');
  assert.equal(latestJudge([{ ...codex, at: minute(1) }, ...old]).count, 2);
});

test('R46: los ejemplos van de la discrepancia más reciente a la más antigua y respetan el tope', () => {
  const miss = (n, human, extra) => label({ expectation: `e${n}`, ai: human === 'pass' ? 'fail' : 'pass', human, at: minute(n), note: `n${n}`, ...extra });
  const labels = [miss(1, 'pass'), miss(2, 'pass'), miss(3, 'pass'), miss(4, 'fail'), label({ at: minute(9) }), miss(8, 'pass', { split: 'test' })];
  const names = (options) => gradeExamples(labels, options).map((e) => e.expectation);
  assert.deepEqual(names(), ['e4', 'e3', 'e2', 'e1']);
  assert.deepEqual(names({ max: 2 }), ['e4', 'e3'], 'una de cada');
  assert.deepEqual(names({ max: 3 }), ['e4', 'e3', 'e2']);
  assert.deepEqual(names({ max: 0 }), []);
  const oldBad = [miss(1, 'fail'), miss(2, 'pass'), miss(3, 'pass'), miss(4, 'pass')];
  assert.deepEqual(gradeExamples(oldBad, { max: 2 }).map((e) => e.expectation), ['e4', 'e1'], 'la mitad mala entra aunque sea la más antigua');
  assert.deepEqual(gradeExamples(labels, { max: 2 })[0], { expectation: 'e4', output: 'salida', verdict: 'fail', note: 'n4' });
  assert.deepEqual(gradeExamples([miss(1, 'pass', { at: undefined }), miss(2, 'pass')]).map((e) => e.expectation), ['e2', 'e1'], 'sin fecha es la más antigua');
});

test('R46: los ejemplos de un elemento salen de su archivo', async (t) => {
  const root = await setsProject(t);
  assert.deepEqual(await examplesFor(root, ITEM), []);
  await appendLabel({ root, item: ITEM, label: label({ human: 'fail', note: 'no' }), now });
  assert.deepEqual(await examplesFor(root, ITEM), [{ expectation: EXP[0], output: 'salida', verdict: 'fail', note: 'no' }]);
});

// ── Etiquetar desde una corrida ───────────────────────────────────────────────────────────────────
const graded = (id, status, extra) => ({ id, kind: 'expectation', status, text: `texto ${id}`, ...extra });
const trial = (extra = {}) => ({ case: 'caso', variant: 'with', attempt: 1, output: 'salida', results: [null, graded('expectation-1', 'pass'), graded('expectation-2', 'fail'), graded('expectation-3', 'unsupported'), graded('uses-target', 'pass', { kind: 'skill-used' })], ...extra });

test('R46: la etiqueta toma el veredicto del intento exacto y lo invierte si el usuario no está de acuerdo', async (t) => {
  const root = await setsProject(t, { [FILE]: yaml('caso', 'train') });
  await putRun(root, 1, { evalFile: FILE, grader: 'codex', trials: [null, trial({ case: 'otro', output: 'o1' }), trial({ variant: 'without', output: 'o2' }), trial({ attempt: 2, output: 'o3' }), trial()] });
  const from = (extra) => labelFromRun({ root, runId: runId(1), case: 'caso', variant: 'with', attempt: 1, expectation: 'expectation-1', agree: true, now, ...extra });
  const first = await from();
  assert.deepEqual(first.label, { expectation: 'texto expectation-1', output: 'salida', ai: 'pass', human: 'pass', note: '', split: 'train', at: now().toISOString(), grader: 'codex' });
  assert.deepEqual([first.count, first.metrics.agreement, first.metrics.grader], [1, 1, 'codex']);
  assert.deepEqual([(await from({ agree: false })).label.human, (await from({ expectation: 'expectation-2', agree: false, note: 'sí la cita' })).label.human], ['fail', 'pass']);
  assert.deepEqual([(await from({ case: 'otro' })).label.output, (await from({ variant: 'without' })).label.output, (await from({ attempt: 2 })).label.output], ['o1', 'o2', 'o3']);
  for (const bad of [{ agree: 'sí' }, { agree: undefined }, { runId: '../x' }, { case: 'falta' }, { variant: 'x' }, { attempt: 3 }, { expectation: 'expectation-3' }, { expectation: 'uses-target' }, { expectation: 'expectation-9' }, { note: 'x'.repeat(501) }]) {
    assert.deepEqual(await from(bad), { ok: false, reason: 'invalid-label' }, JSON.stringify(bad).slice(0, 50));
  }
});

test('R46: una corrida que no existe, no es la suya o está dañada no da etiquetas', async (t) => {
  const root = await setsProject(t, { [FILE]: yaml('caso', 'train') });
  const extra = { evalFile: FILE, trials: [trial()] };
  await putRun(root, 1, extra, { name: runId(11) });
  await putRun(root, 2, { ...extra, trials: 'x' });
  await putRun(root, 3, { ...extra, target: { kind: 'skill', id: '../fuera' } });
  await putRun(root, 4, { ...extra, target: null });
  await putRun(root, 5, { ...extra, trials: [trial({ output: 5 })] });
  await putRun(root, 6, { ...extra, trials: [trial({ results: 'x' })] });
  const reason = async (n) => (await labelFromRun({ root, runId: runId(n), case: 'caso', variant: 'with', attempt: 1, expectation: 'expectation-1', agree: true })).reason;
  for (const n of [11, 2, 3, 4, 9]) assert.equal(await reason(n), 'no-run', String(n));
  for (const n of [5, 6]) assert.equal(await reason(n), 'invalid-label', String(n));
});

test('R46: solo una eval válida que declare «mejora» deja usar la etiqueta como ejemplo', async (t) => {
  const root = await setsProject(t, {
    [FILE]: yaml('caso', 'train'), [fileOf('prueba')]: yaml('prueba', 'test'), [fileOf('nada')]: yaml('nada'), [fileOf('mala')]: `${yaml('mala', 'train')}otro: 1\n`
  });
  await writeFiles(root, { 'fuera.eval.yaml': yaml('fuera', 'train') });
  const splits = {};
  for (const [i, file] of [FILE, fileOf('prueba'), fileOf('nada'), fileOf('mala'), fileOf('falta'), 'fuera.eval.yaml'].entries()) {
    await putRun(root, i, { evalFile: file, trials: [trial()] });
    splits[file] = (await labelFromRun({ root, runId: runId(i), case: 'caso', variant: 'with', attempt: 1, expectation: 'expectation-1', agree: true })).label.split;
  }
  assert.deepEqual(Object.values(splits), ['train', 'test', 'test', 'test', 'test', 'test']);
});
