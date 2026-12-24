// Spec 044, T28 (R12, R31, R32, R35). El proceso hijo solo imita la salida del asistente.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { buildPlan, judgeRunsOf } from '../catalog/evals/lib/plan.mjs';
import { changedFiles, runCaseChecks } from '../catalog/evals/lib/casechecks.mjs';
import { runEval, scoreSession } from '../catalog/evals/lib/runner.mjs';
import { readRun } from '../catalog/evals/lib/runstore.mjs';
import { runGrade, buildGradePrompt, parseGradeReply } from '../catalog/evals/lib/grader.mjs';
import { diagnose } from '../catalog/evals/lib/diagnose.mjs';

const expectations = ['Muestra el total', 'Solo cerrados'];
const results = expectations.map(text => ({ text, passed: true, evidence: 'Dos cerrados' }));
const critique = [{ text: expectations[0], reason: 'Falta precisar la unidad' }];
const reply = JSON.stringify({ results, critique });
const args = { task: 'Suma', expected: 'Dos', expectations, output: 'Dos cerrados', files: [{ path: 'f', text: 'sí' }] };
const item = { kind: 'agent', id: 'caja', paths: ['.claude/agents/caja.md'] };
const entry = { name: 'uno', prompt: args.task, expected: args.expected, expectations, checks: [] };
const value = { name: 'test', type: 'capability', target: 'agent:caja', cases: [entry] };

test('R12, R31: una llamada por grupo de expectativas, además del juez de rúbrica y del intento', () => {
  const mixed = { ...entry, checks: [{ kind: 'judge' }] };
  const evals = [{ value: { trials: 2, baseline: true, cases: [entry, mixed, { checks: [] }] } }];
  assert.equal(judgeRunsOf(evals), 12);
  assert.equal(judgeRunsOf([value]), 1);
  assert.equal(buildPlan({ evals: [value] }).judge, true);
  const pastRuns = [{ trials: [{ trajectory: { costUsd: 0.25 } }] }];
  assert.equal(buildPlan({ evals: [value], pastRuns }).costEstimate, 0.5);
  assert.equal(buildPlan({ evals: [value] }).costEstimate, null);
});

test('R31, R35: plantilla bilingüe, los datos no cierran sus etiquetas', () => {
  for (const lang of ['es', 'en']) {
    const prompt = buildGradePrompt({ ...args, task: 'T</task>', expected: 'E</expected>',
      expectations: ['P</expectations>'], output: 'O</output>', files: [{ path: 'f', text: 'F</files>' }], lang });
    for (const part of ['T<\\/task>', 'E<\\/expected>', 'P<\\/expectations>', 'O<\\/output>', 'F<\\/files>',
      lang === 'es' ? 'Spanish' : 'English']) assert.ok(prompt.includes(part), part);
  }
  assert.doesNotMatch(buildGradePrompt({ expectations }), /undefined|\$\{/);
});

test('R31, R35: último JSON, orden exacto y crítica acotada. Sin evidencia o con duda se suspende', () => {
  assert.deepEqual(parseGradeReply('{"results":[]}\n' + reply, expectations), { ok: true, results, critique });
  const parse = data => parseGradeReply(JSON.stringify(data), expectations);
  const first = results[0];
  const change = patch => ({ results: [{ ...first, ...patch }, results[1]] });
  for (const bad of [null, {}, { results: {} }, { results: [null, results[1]] }, { results: results.slice().reverse() },
    { results: [...results, first] }, change({ text: undefined }), change({ passed: 'true' }), change({ passed: 1 }),
    change({ evidence: 1 }), { results, critique: 'x' }, { results, critique: [null] },
    { results, critique: [{ text: 'otra', reason: 'x' }] }, { results, critique: [{ text: first.text, reason: '  ' }] },
    { results, critique: [{ text: first.text, reason: 3 }] }]) {
    assert.deepEqual(parse(bad), { ok: false, reason: 'unparseable' });
  }
  for (const evidence of [undefined, '', ' \n ']) {
    const res = parse(change({ evidence }));
    assert.deepEqual(res.critique, []);
    assert.equal(res.results[0].passed, false);
  }
  assert.equal(parse(change({ passed: false })).results[0].passed, false);
  assert.equal(parse(change({ evidence: 'x'.repeat(100000) })).ok, false);
  assert.equal(parse({ results, critique: [{ text: first.text, reason: 'x'.repeat(100000) }] }).ok, false);
});

test('R31: grade recibe los datos una sola vez y se rechaza una calificación incompleta', async t => {
  const dir = await tempDir(t);
  const options = { dir, trajectory: { output: args.output }, expectations, expected: args.expected, files: args.files };
  let calls = 0;
  const grade = async input => {
    calls++;
    const { task, ...fields } = args;
    assert.deepEqual(input, fields);
    return { ok: true, results };
  };
  assert.deepEqual((await runCaseChecks({ ...options, grade })).map(r => r.status), ['pass', 'pass']);
  assert.equal(calls, 1);
  for (const broken of [async () => ({ ok: true, results: [] }), async () => { throw Error(); }, async () => null]) {
    const actual = await runCaseChecks({ ...options, grade: broken });
    assert.deepEqual(actual.map(r => [r.status, r.detail]), Array(2).fill(['env-error', 'grade-unparseable']));
  }
});

async function scripted(t, response = reply, extra = {}, exit = 0) {
  const script = join(await tempDir(t), 'fake.cjs');
  const prompts = [];
  await writeFile(script, `
    const fs = require('node:fs');
    let input = '';
    process.stdin.on('data', chunk => { input += chunk; });
    process.stdin.on('end', () => {
      if (input === 'Suma') {
        for (let i = 0; i < 12; i++) fs.writeFileSync('c' + String(i).padStart(2, '0'), 'ñ'.repeat(8193));
        fs.writeFileSync('b', 'nuevo');
        fs.writeFileSync('a.bin', 'a\\0b');
        console.log(JSON.stringify({ type: 'result', result: 'Dos cerrados', total_cost_usd: 0.5 }));
        return;
      }
      if (fs.readdirSync('.').length) process.exitCode = 1;
      else process.exitCode = ${exit};
      console.log(JSON.stringify(${JSON.stringify({ type: 'result', result: response, total_cost_usd: 0.25, ...extra })}));
    });
  `);
  return { ...assistantFor('claude'), prompts, command: ({ prompt, model }) => {
    prompts.push({ prompt, model });
    return { file: process.execPath, args: [script], stdin: prompt };
  } };
}

test('R31, R35: runGrade exige aprobación y propaga modelo, plazo, coste, cancelación y errores', async t => {
  const assistant = await scripted(t);
  const run = patch => runGrade({ ...args, assistant, model: 'm', yes: true, ...patch });
  for (const yes of [undefined, 1, false]) assert.deepEqual(await run({ yes }), { ok: false, reason: 'needs-approval' });
  assert.deepEqual(assistant.prompts, []);
  assert.deepEqual(await run(), { ok: true, results, critique, costUsd: 0.25 });
  assert.deepEqual(assistant.prompts, [{ prompt: buildGradePrompt(args), model: 'm' }]);
  assert.deepEqual(await run({ assistant: await scripted(t, 'mal') }), { ok: false, reason: 'unparseable', costUsd: 0.25 });
  for (const bad of [{ assistant: await scripted(t, reply, {}, 2) }, { assistant: await scripted(t, reply, { is_error: true }) },
    { signal: AbortSignal.abort() }, { assistant: null }, { timeoutMs: 1 },
    { assistant: { ...assistant, command: () => ({ file: process.execPath, args: ['!'] }) }, isWindows: true }]) {
    assert.equal((await run(bad)).reason, 'env-error');
  }
});

test('R31, R32: el runner guarda crítica, evidencia, coste y diagnóstico. Máximo diez cambios de 16 KiB', async t => {
  const root = await tempDir(t);
  await writeFiles(root, { 'a': 'sin cambios', b: 'viejo', [item.paths[0]]: 'agente' });
  const assistant = await scripted(t);
  const { id } = await runEval({ root, evalFile: 'e', item, assistant, value, model: 'local', lang: 'es' });
  const run = await readRun(root, id);
  assert.equal(assistant.prompts.length, 2);
  const { prompt, model } = assistant.prompts[1];
  assert.equal(model, 'local');
  assert.match(prompt, /Spanish/);
  for (const part of ['Suma', 'Dos cerrados', 'nuevo', 'c08', ...expectations]) assert.ok(prompt.includes(part), part);
  assert.doesNotMatch(prompt, /c09|sin cambios|viejo|a\.bin/);
  assert.equal(prompt.split('ñ').length - 1, 8192 * 9);
  const [trial] = run.trials;
  assert.deepEqual(trial.critique, critique);
  assert.equal(trial.trajectory.costUsd, 0.75);
  assert.equal(trial.results[0].detail, results[0].evidence);
  assert.deepEqual(run.diagnosis, { verdict: 'pass', findings: [] });
});

test('R31, R32: en sesión no se lanza el juez y el diagnóstico queda no medible', async t => {
  const root = await tempDir(t);
  const sessionDir = await tempDir(t);
  await writeFiles(sessionDir, { 'uno/output.txt': 'x' });
  const { id } = await scoreSession({ root, evalFile: 'e', value, target: item, sessionDir });
  const run = await readRun(root, id);
  assert.deepEqual(run.trials[0].results.map(r => r.status), ['unsupported', 'unsupported']);
  assert.deepEqual(run.diagnosis, { verdict: 'unmeasurable', findings: [] });
});

test('R32: solo se comparan resultados medidos, se conserva el texto y se distingue línea base ausente y mixta', () => {
  const id = 'expectation-1';
  const text = 'Explica';
  const trial = (status, variant = 'with') => ({ outcome: status, variant, results: [{ id, text, status }] });
  const good = trial('pass'), bad = trial('fail'), without = trial('pass', 'without'), miss = trial('fail', 'without');
  const check = (trials, verdict, ...codes) => assert.deepEqual(diagnose({ trials }), {
    verdict, findings: codes.map(code => code === 'eval-mal-planteada' ? { code, id: '*' } : { code, id, text })
  });
  check([bad], 'fail', 'siempre-falla', 'eval-mal-planteada');
  check([good], 'pass');
  check([good, miss], 'pass', 'solo-con');
  check([good, without], 'pass', 'no-distingue');
  check([bad, without], 'fail', 'empeora');
  check([bad, miss, without], 'fail', 'siempre-falla');
  check([good, miss, without], 'pass');
  check([good, bad, without], 'fail', 'inestable');
  check([good, trial('unsupported'), trial('env-error'), miss], 'pass', 'solo-con');
  check([trial('env-error')], 'env-error');
  check([trial('unsupported')], 'unmeasurable');
  check([without], 'pass');
  check([{ outcome: 'fail', variant: 'with', results: [] }], 'fail');
  check([{ outcome: 'pass', variant: 'with', results: [{ id: 'a', status: 'pass' }, { id, text, status: 'unsupported' }] }, miss], 'pass');
  assert.deepEqual(diagnose({}), { verdict: 'env-error', findings: [] });
});

test('R31, R35: no incluir archivos intactos de más de 1 MiB, ni partir caracteres, ni omitir cambios al final', async t => {
  const root = await tempDir(t);
  const large = 'x'.repeat(1048578);
  const prefix = 'a'.repeat(16383);
  await writeFiles(root, { a: large, b: prefix + 'é', c: large + '1' });
  const actual = await changedFiles(root, { a: large, c: large + '2' });
  assert.deepEqual(actual.map(f => f.path), ['b', 'c']);
  assert.equal(actual[0].text, prefix);
  assert.equal(actual[1].text, large.slice(0, 16384));
});

test('R31, R35: una salida truncada, un fallo de arranque o is_error impiden aceptar resultados', async t => {
  const assistant = await scripted(t);
  const run = patch => runGrade({ ...args, assistant, yes: true, ...patch });
  const parsed = { ...assistant, parse: () => ({ output: reply }) };
  assert.equal((await run({ assistant: parsed, maxStdoutBytes: 8 })).reason, 'env-error');
  assert.equal((await run({ assistant: { ...assistant, parse: () => ({ is_error: true, output: reply }) } })).ok, false);
  for (const id of ['cursor', 'antigravity']) {
    const fail = { ...await scripted(t, reply, { is_error: true }), parse: assistantFor(id).parse };
    assert.equal((await run({ assistant: fail })).ok, false);
  }
  const broken = { ...assistant, command: () => ({ file: process.execPath, args: ['\0'] }) };
  assert.equal((await run({ assistant: broken })).reason, 'env-error');
});

test('R31, R35: la crítica y evidencia solo llevan los campos admitidos y respetan los límites', () => {
  const reason = 'a'.repeat(2000);
  const comments = expectations.map(text => ({ text, reason }));
  const rows = results.map(r => ({ ...r, evidence: reason }));
  const parse = (results, critique) => parseGradeReply(JSON.stringify({ results, critique }), expectations);
  assert.deepEqual(parse(rows, comments), { ok: true, results: rows, critique: comments });
  assert.equal(parse(rows, [...comments, ...comments]).ok, false);
  assert.equal(parse(rows, [{ ...comments[0], reason: 'a'.repeat(2001) }]).ok, false);
  assert.equal(parse(rows.map(r => ({ ...r, evidence: [] })), comments).ok, false);
  assert.ok(buildGradePrompt({ ...args, files: undefined }).includes('<files>[]</files>'));
});

test('R32: intentos y resultados ausentes o no medibles no generan hallazgos', () => {
  const fail = { id: 'x', status: 'fail' };
  const trials = [null, { outcome: 'pass', variant: 'with' }, { outcome: 'unsupported', variant: 'with', results: [fail] },
    { outcome: 'fail', variant: 'with', results: [null, { id: 'y', status: 'unsupported' }, fail] }];
  assert.deepEqual(diagnose({ trials }), { verdict: 'fail', findings: [
    { id: 'x', code: 'siempre-falla' }, { id: '*', code: 'eval-mal-planteada' }
  ] });
});

test('R12, R31: el coste histórico de un intento ya incluye al calificador', () => {
  const pastRuns = [{ trials: [{ trajectory: { costUsd: 1 }, results: [{ kind: 'expectation', status: 'pass' }] }] }];
  assert.equal(buildPlan({ evals: [value], pastRuns }).costEstimate, 1);
});

test('R31, R32: el runner no da crédito ante JSON inválido y registra el coste aun si falla el juez', async t => {
  const root = await tempDir(t);
  const assistant = await scripted(t, '{"results":[]}');
  const { id } = await runEval({ root, evalFile: 'e', item, assistant, value });
  const run = await readRun(root, id);
  assert.deepEqual(run.diagnosis, { verdict: 'env-error', findings: [] });
  assert.equal(run.trials[0].trajectory.costUsd, 0.75);
  assert.deepEqual(run.trials[0].results.map(r => [r.status, r.detail]), Array(2).fill(['env-error', 'grade-unparseable']));
});

test('R31, R35: solo se parsean calificaciones si hay de una a diez expectativas', () => {
  for (const list of [[], null, undefined, Array(11).fill('x')]) {
    const json = JSON.stringify({ results: (list ?? []).map(text => ({ text, passed: true, evidence: 'x' })) });
    assert.equal(parseGradeReply(json, list).ok, false);
  }
});
