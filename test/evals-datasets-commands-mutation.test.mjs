// Spec 044, R44–R46 y R49 (brief 44). Refuerzo de las órdenes `split`, `check-refs`, `label` y `candidate`: qué argumentos se
// aceptan, qué se dice en cada resultado y que sin `--yes` nunca se llama al asistente. El asistente es un script local.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createCandidate } from '../catalog/evals/lib/candidates.mjs';
import { comparisonLines } from '../catalog/evals/lib/candidatecmd.mjs';
import { textOf } from '../catalog/evals/lib/i18n.mjs';
import { cli, EXP, fakeAssistant, fileOf, ITEM, putRun, runId, setsProject, yaml } from './helpers/evals-sets.mjs';

const T = textOf('es');
const D = T.datasets;
const TRAIN = fileOf('mejora');
const TEST = fileOf('prueba');
const GRADES = `const good = input.includes('BUENA');
  const results = ${JSON.stringify(EXP)}.map((text, i) => ({ text, passed: good || i === 0, evidence: 'cita' }));
  return { type: 'result', result: JSON.stringify({ results, critique: [] }), total_cost_usd: 0.25 };`;

async function usageFor(root, assistant, list) {
  for (const args of list) {
    const out = await cli(root, assistant, ...args);
    assert.deepEqual([out.code, out.text], [1, T.usage], args.join(' '));
  }
}

// ── split ─────────────────────────────────────────────────────────────────────────────────────────
test('R44: `split` cambia la eval nombrada y dice su partición y sus intentos', async (t) => {
  const root = await setsProject(t, { [TRAIN]: yaml('mejora', 'train'), 'evals/notas/otra.eval.json': '{"name":"x"}', [TEST]: yaml('prueba', 'test'), [fileOf('mala')]: 'name: x\n' });
  assert.deepEqual(await cli(root, undefined, 'split', 'notas', 'mejora', 'test'), { code: 0, lines: [D.splitSet(TRAIN, D.splitNames.test, 3)], text: D.splitSet(TRAIN, D.splitNames.test, 3) });
  assert.equal((await cli(root, undefined, 'split', 'notas', 'prueba', 'train')).text, D.splitSet(TEST, D.splitNames.train, 1));
  assert.ok((await readFile(join(root, ...TRAIN.split('/')), 'utf8')).includes('split: test'));
  for (const name of ['falta', 'mala', 'mejora.eval.yaml']) assert.deepEqual([(await cli(root, undefined, 'split', 'notas', name, 'train')).text, (await cli(root, undefined, 'split', 'notas', name, 'train')).code], [D.splitUnknown(name), 1]);
  await usageFor(root, undefined, [['split'], ['split', 'notas'], ['split', 'notas', 'mejora'], ['split', 'notas', 'mejora', 'dev'], ['split', 'notas', 'mejora', 'test', 'x'], ['split', '', 'mejora', 'test'], ['split', 'notas', '', 'test']]);
  assert.deepEqual([(await cli(root, undefined, 'split', 'nadie', 'mejora', 'test')).code, (await cli(root, undefined, 'split', 'nadie', 'mejora', 'test')).text], [1, T.unknownItem('nadie')]);
});

// ── check-refs ────────────────────────────────────────────────────────────────────────────────────
test('R45: `check-refs` sin --yes enseña el plan con su coste y no llama a la IA', async (t) => {
  const { assistant, prompts } = await fakeAssistant(t, GRADES);
  const root = await setsProject(t, { [TEST]: yaml('prueba', 'test', { reference: { good: 'BUENA', bad: 'MALA' } }), [TRAIN]: yaml('mejora', 'train'), [fileOf('rota')]: '\t- : [' });
  const plan = await cli(root, assistant, 'check-refs', TEST);
  assert.deepEqual([plan.code, plan.lines], [0, [T.planHeader('claude'), D.refsPlan(2), T.planCost(T.costUnknown), T.planConfirm]]);
  await putRun(root, 1, { trials: [{ outcome: 'pass', trajectory: { costUsd: 0.5 } }] });
  assert.ok((await cli(root, assistant, 'check-refs', TEST)).lines.includes(T.planCost('$1.0000')), 'dos llamadas al coste medio');
  for (const [file, text] of [[TRAIN, D.refsNone], [fileOf('rota'), D.refsInvalid], ['../x', D.refsInvalid], [fileOf('falta'), D.refsInvalid]]) {
    assert.deepEqual([(await cli(root, assistant, 'check-refs', file, '--yes')).text, (await cli(root, assistant, 'check-refs', file)).code], [text, 1], file);
  }
  await usageFor(root, assistant, [['check-refs'], ['check-refs', '--yes'], ['check-refs', TEST, '--no'], ['check-refs', TEST, 'x'], ['check-refs', TEST, '--yes', 'x'], ['check-refs', TEST, '--assistant']]);
  assert.deepEqual(await prompts(), []);
});

test('R45: `check-refs --yes` dice caso a caso si la eval distingue, y el coste', async (t) => {
  const { assistant, prompts } = await fakeAssistant(t, GRADES);
  const root = await setsProject(t, { [TEST]: yaml('prueba', 'test', { reference: { good: 'BUENA', bad: 'MALA' } }), [TRAIN]: yaml('mejora', 'train', { reference: { good: 'otra' } }) });
  const ok = await cli(root, assistant, 'check-refs', TEST, '--yes');
  assert.deepEqual([ok.code, ok.lines], [0, [D.refsOk('prueba'), D.refsCost('$0.5000')]]);
  const bad = await cli(root, assistant, 'check-refs', TRAIN, '--yes');
  assert.deepEqual([bad.code, bad.lines], [1, [D.refsBad('mejora'), D.refsWeak(EXP[1], D.refsReasons['good-fails']), D.refsCost('$0.2500')]]);
  assert.equal((await prompts()).length, 3);
});

test('R45: `check-refs` no culpa al archivo de la eval si lo que falla es el calificador', async (t) => {
  const { assistant } = await fakeAssistant(t, "return { type: 'result', result: 'nada', total_cost_usd: 0.1 };");
  const root = await setsProject(t, { [TEST]: yaml('prueba', 'test', { reference: { good: 'BUENA' } }), [TRAIN]: `${yaml('mejora', 'train', { reference: { good: 'BUENA' } })}otro: 1\n` });
  const run = async (tool, file = TEST) => { const out = await cli(root, tool, 'check-refs', file, '--yes'); return [out.code, out.text]; };
  assert.deepEqual(await run(assistant), [1, T.proposalErrors.unparseable]);
  const broken = await run({ ...assistant, command: () => ({ file: join(root, 'no-existe'), args: [], stdin: '' }) });
  assert.equal(broken[0], 1);
  assert.ok(broken[1].startsWith(T.proposalErrors['env-error']), broken[1]);
  assert.deepEqual(await run(assistant, TRAIN), [1, D.refsInvalid], 'aquí sí es el archivo');
});

// ── label ─────────────────────────────────────────────────────────────────────────────────────────
const result = (n, status) => ({ id: `expectation-${n}`, kind: 'expectation', status, text: `texto ${n}` });
const trial = (extra = {}) => ({ case: 'mejora', variant: 'with', attempt: 1, output: 'salida', results: Array.from({ length: 10 }, (_, i) => result(i + 1, i % 2 ? 'fail' : 'pass')), ...extra });
const lastLabel = async (root) => JSON.parse((await readFile(join(root, 'evals', 'notas', 'labels.jsonl'), 'utf8')).trimEnd().split('\n').at(-1));

test('R46: `label` guarda el veredicto del intento elegido y dice el acuerdo', async (t) => {
  const root = await setsProject(t, { [TRAIN]: yaml('mejora', 'train') });
  await putRun(root, 1, { trials: [trial(), trial({ variant: 'without', output: 'sin' }), trial({ attempt: 12, output: 'doce' })] });
  const say = (...args) => cli(root, undefined, 'label', runId(1), 'mejora', ...args);
  assert.deepEqual([(await say('1', 'yes')).text, (await say('2', 'no')).text], [D.labelSaved(1, 100), D.labelSaved(2, 50)]);
  assert.deepEqual([(await lastLabel(root)).ai, (await lastLabel(root)).human], ['fail', 'pass']);
  assert.equal((await say('10', 'yes', '--note', 'bien', '--variant', 'without')).code, 0);
  assert.deepEqual([(await lastLabel(root)).output, (await lastLabel(root)).note], ['sin', 'bien']);
  assert.equal((await say('1', 'yes', '--attempt', '12')).code, 0);
  assert.equal((await lastLabel(root)).output, 'doce');
  assert.deepEqual([(await say('1', 'yes', '--attempt', '3')).text, (await say('1', 'yes', '--attempt', '3')).code], [D.labelFailed, 1]);
});

test('R46: `label` avisa del juez poco fiable solo cuando lo es', async (t) => {
  const root = await setsProject(t, { [TRAIN]: yaml('mejora', 'train') });
  await putRun(root, 1, { trials: [trial()] });
  const outs = [];
  for (let n = 1; n <= 10; n++) outs.push(await cli(root, undefined, 'label', runId(1), 'mejora', String(n), n <= 7 ? 'yes' : 'no'));
  assert.equal(outs[8].text, D.labelSaved(9, 78));
  assert.deepEqual([outs[9].code, outs[9].lines], [0, [D.labelSaved(10, 70), D.judgeUnreliable]]);
});

test('R46: `label` con argumentos que no valen enseña el uso y no guarda nada', async (t) => {
  const root = await setsProject(t, { [TRAIN]: yaml('mejora', 'train') });
  await putRun(root, 1, { trials: [trial()] });
  const base = [runId(1), 'mejora', '1', 'yes'];
  const change = (i, value) => base.map((arg, k) => (k === i ? value : arg));
  await usageFor(root, undefined, [[], base.slice(0, 2), base.slice(0, 3), change(0, 'x'), change(1, ''), ...['0', '11', '1a', 'a1', '100', ''].map((n) => change(2, n)), change(3, 'sí'),
    ...[['--otra', 'x'], ['--note'], ['--variant', 'x'], ['--variant', ''], ...['0', '100', '1a', 'a1', ''].map((n) => ['--attempt', n])].map((more) => [...base, ...more])].map((args) => ['label', ...args]));
  assert.equal(existsSync(join(root, 'evals', 'notas', 'labels.jsonl')), false);
});

// ── candidate ─────────────────────────────────────────────────────────────────────────────────────
test('R44: la comparación dice lo que falta medir y avisa según el veredicto', () => {
  const side = (before, after) => ({ before, after });
  const line = (...values) => D.splitComparison(...values.map((v) => (v === null ? '—' : T.candidateRate(v))));
  assert.deepEqual(comparisonLines(T, { train: null, test: null, verdict: 'none' }), []);
  assert.deepEqual(comparisonLines(T, { train: side(0, 0.666), test: side(0.5, 1), verdict: 'general' }), [line(0, 67, 50, 100)]);
  assert.deepEqual(comparisonLines(T, { train: side(0, 1), test: null, verdict: 'untested' }), [line(0, 100, null, null), D.untested]);
  assert.deepEqual(comparisonLines(T, { train: null, test: side(0, 1), verdict: 'none' }), [line(null, null, 0, 100)]);
  assert.deepEqual(comparisonLines(T, { train: side(0, 1), test: side(1, 1), verdict: 'not-general' }), [line(0, 100, 100, 100), D.notGeneral]);
});

const RUNS = `if (input.includes('<expectations>')) { ${GRADES.replace("input.includes('BUENA')", 'true')} } return { type: 'result', result: 'hecho', num_turns: 1, total_cost_usd: 0.1 };`;
const evals = () => ({ [TRAIN]: yaml('mejora', 'train').replace('baseline: true', 'baseline: false'), [TEST]: yaml('prueba', 'test').replace('baseline: true', 'baseline: false').replace('trials: 3', 'trials: 1') });

test('R44, R49: `candidate` sin --yes da el plan; con argumentos, candidato o evals que no valen se rechaza', async (t) => {
  const { assistant, prompts } = await fakeAssistant(t, RUNS);
  const root = await setsProject(t, evals());
  assert.deepEqual([(await cli(root, assistant, 'candidate', 'notas', '1')).text, (await cli(root, assistant, 'candidate', 'notas', '1')).code], [T.candidateUnsafe, 1], 'aún no hay candidato');
  assert.equal((await createCandidate(root, ITEM)).n, 1);
  const plan = await cli(root, assistant, 'candidate', 'notas', '1');
  assert.equal(plan.code, 0);
  assert.deepEqual(plan.lines.slice(0, 2), [T.planCandidate(1), T.planHeader('claude', null)]);
  assert.ok(plan.lines.includes(D.planSplits({ train: { cases: 1, trials: 1 }, test: { cases: 1, trials: 1 } })) && plan.lines.includes(T.planJudge(2)), plan.text);
  assert.equal(plan.lines.at(-1), T.planConfirm);
  await usageFor(root, assistant, [['candidate'], ['candidate', 'notas'], ...['0', '6', '11', '1a', 'a1'].map((n) => ['candidate', 'notas', n]), ['candidate', 'notas', '1', 'x'], ['candidate', 'notas', '1', '--yes', 'x'], ['candidate', '', '1']]);
  assert.deepEqual([(await cli(root, assistant, 'candidate', 'nadie', '1')).text, (await cli(root, assistant, 'candidate', 'nadie', '1')).code], [T.unknownItem('nadie'), 1]);
  await rm(join(root, 'evals'), { recursive: true });
  assert.deepEqual([(await cli(root, assistant, 'candidate', 'notas', '1', '--yes')).text, (await cli(root, assistant, 'candidate', 'notas', '1')).code], [D.candidateNoEvals, 1]);
  assert.deepEqual(await prompts(), []);
});

test('R44: `candidate --yes` corre cada eval una vez y dice qué original falta para comparar', async (t) => {
  const { assistant } = await fakeAssistant(t, RUNS);
  const root = await setsProject(t, evals());
  await createCandidate(root, ITEM);
  const first = await cli(root, assistant, 'candidate', 'notas', '1', '--yes');
  assert.equal(first.code, 0, first.text);
  assert.deepEqual(first.lines.filter((line) => line.startsWith('Probando')), [D.candidateRunning(TRAIN, 1, 2), D.candidateRunning(TEST, 2, 2)]);
  assert.ok(first.lines.includes(D.candidateMissing([TRAIN, TEST])), first.text);
  assert.ok(first.lines.includes(T.tools.validFor(T.tools.names.claude)), first.text);
  for (const file of [TRAIN, TEST]) assert.equal((await cli(root, assistant, 'run', file, '--yes')).code <= 1, true);
  const second = await cli(root, assistant, 'candidate', 'notas', '1', '--yes');
  assert.ok(!second.text.includes(D.candidateMissing([TRAIN, TEST])) && !second.lines.some((line) => line.startsWith('Sin corrida')), second.text);
  assert.ok(second.lines.some((line) => line.startsWith('En casos de mejora')), second.text);
});
