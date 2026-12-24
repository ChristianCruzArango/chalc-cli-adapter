// Spec 044, T26. El adaptador observa el archivo real cuando va a arrancar cada intento.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { runEval, scoreSession } from '../catalog/evals/lib/runner.mjs';
import { createRun, finishRun, readRun, recordTrial } from '../catalog/evals/lib/runstore.mjs';
import * as store from '../catalog/evals/lib/runstore.mjs';
import { createCandidate } from '../catalog/evals/lib/candidates.mjs';

const item = { kind: 'skill', id: 'report', paths: ['skills/report/SKILL.md'] };
const evalFile = 'evals/report/t.eval.json';
const meta = { case: 'Notas', attempt: 1, variant: 'with' };
const value = { name: 'Publicar', trials: 2, baseline: true, cases: [{ name: meta.case, prompt: 'P', checks: [
  { kind: 'skill-used', id: 'x', skill: 'report', used: false }, { kind: 'output-matches', id: 'y', pattern: '\\S' }
] }] };
const now = () => new Date('2026-12-18T00:00:00.000Z');
const assistant = { id: 'fake', command: () => ({ file: process.execPath, args: ['--version'] }),
  parse: () => ({ output: 'respuesta', skills: [] }) };
function snapshot(root) {
  const dir = join(root, '.chalc', 'evals-out', 'runs');
  return JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]), 'utf8'));
}

test('R19, R22c: se publica cada intento antes del asistente con reloj propio y el resultado del anterior', async (t) => {
  const root = await tempDir(t);
  await writeFiles(root, { [item.paths[0]]: 'test' });
  const states = [];
  let time = 0;
  const command = () => { states.push(snapshot(root)); return assistant.command(); };
  const { id } = await runEval({ root, evalFile, value, item, assistant: { ...assistant, command },
    now: () => new Date(now().getTime() + 1000 * time++) });
  assert.equal(states.length, 4);
  for (const [i, state] of states.entries()) {
    assert.deepEqual(state.target, { kind: 'skill', id: 'report' });
    assert.equal(state.evalLabel, value.name);
    assert.deepEqual(state.current, { case: meta.case, variant: i < 2 ? 'with' : 'without', attempt: i % 2 + 1,
      startedAt: new Date(now().getTime() + (i + 1) * 1000).toISOString() });
    assert.deepEqual(state.progress, { done: i, total: 4 });
    assert.deepEqual(state.trials.map((tr) => tr.outcome), Array(i).fill('pass'));
    assert.equal(state.status, 'running');
  }
  const saved = await readRun(root, id);
  assert.equal(saved.status, 'done');
  assert.equal(saved.progress.done, 4);
  assert.ok(!Object.hasOwn(saved, 'current'));
  assert.equal(saved.trials[0].results[0].used, false);
  assert.equal(saved.trials[0].results[1].pattern, '\\S');
});

test('R19: el almacén retira current al registrar y también al cancelar sin resultado', async (t) => {
  const root = await tempDir(t);
  const { id } = await createRun(root, { total: 2, now });
  assert.deepEqual(await store.startTrial(root, 'invalid', meta, now), { ok: false });
  assert.deepEqual(await store.startTrial(root, id, meta, now), { ok: true });
  assert.deepEqual((await readRun(root, id)).current, { ...meta, startedAt: now().toISOString() });
  await recordTrial(root, id, { ...meta, outcome: 'fail' });
  assert.ok(!Object.hasOwn(await readRun(root, id), 'current'));
  await store.startTrial(root, id, { ...meta, attempt: 2 }, now);
  await finishRun(root, id, { status: 'cancelled', now });
  assert.ok(!Object.hasOwn(await readRun(root, id), 'current'));
  assert.deepEqual(await store.startTrial(root, id, meta, now), { ok: false });
});

test('R19: una excepción del adaptador o una cancelación no dejan un intento ficticio', async (t) => {
  for (const cancel of [true, false]) {
    const root = await tempDir(t);
    const ac = new AbortController();
    const command = () => {
      if (!cancel) throw new Error('boom');
      ac.abort();
      return assistant.command();
    };
    const running = runEval({ root, evalFile, value, item, assistant: { ...assistant, command }, signal: ac.signal });
    if (cancel) await running;
    else await assert.rejects(running, /boom/);
    const saved = snapshot(root);
    assert.equal(saved.status, cancel ? 'cancelled' : 'failed');
    assert.ok(!Object.hasOwn(saved, 'current'));
    assert.deepEqual(saved.trials, []);
  }
});

test('R19, R22c: la puntuación de sesión informa del caso mientras comprueba los archivos', async (t) => {
  const root = await tempDir(t);
  const sessionDir = await tempDir(t);
  await writeFiles(sessionDir, { 'Notas/ok': 'yes' });
  let during;
  const one = { name: 'Notas', get checks() {
    during = snapshot(root);
    return [{ kind: 'file-exists', path: 'ok', id: 'yes' }];
  } };
  const { id } = await scoreSession({ root, evalFile, value: { name: 'Sesión', cases: [one] }, sessionDir, target: item, now });
  assert.deepEqual(during.current, { ...meta, startedAt: now().toISOString() });
  assert.equal(during.assistant, 'session');
  assert.equal(during.evalLabel, 'Sesión');
  const saved = await readRun(root, id);
  assert.ok(!Object.hasOwn(saved, 'current'));
  assert.equal(saved.status, 'done');
  assert.equal(saved.trials[0].results[0].path, 'ok');
  assert.deepEqual(saved.trials[0].trajectory, { output: null, skills: null, agents: null, tools: null, turns: null,
    durationMs: null, usage: null, costUsd: null, faults: [] });
});

test('R20: la referencia es el original aunque haya una prueba más reciente de otra copia', async (t) => {
  const root = await tempDir(t);
  await writeFiles(root, { [item.paths[0]]: 'texto' });
  await createCandidate(root, item);
  const past = { assistant: assistant.id, target: item, status: 'done', evalFile };
  await writeFiles(root, {
    '.chalc/evals-out/runs/c.json': JSON.stringify({ ...past, finishedAt: '2026-01-12', status: 'cancelled', passRate: 0 }),
    '.chalc/evals-out/runs/d.json': JSON.stringify({ ...past, finishedAt: ['2026-01-13'], passRate: 0 }),
    '.chalc/evals-out/runs/a.json': JSON.stringify({ ...past, finishedAt: '2026-01-10', passRate: 0.5 }),
    '.chalc/evals-out/runs/b.json': JSON.stringify({ ...past, finishedAt: '2026-01-11', passRate: 0, candidate: 2 })
  });
  const { id } = await runEval({ root, evalFile, value: { ...value, trials: 1, baseline: false }, item, assistant, candidate: 1 });
  assert.deepEqual((await readRun(root, id)).comparison, { before: 0.5, after: 1, delta: 0.5 });
});

test('R19: una sesión con carpetas faltantes sigue avanzando y cierra incluso ante una excepción', async (t) => {
  const root = await tempDir(t);
  const sessionDir = await tempDir(t);
  await writeFiles(sessionDir, { 'A/ok': 'yes', 'B/ok': 'no',
    '.chalc-session.json': JSON.stringify({ cases: { B: { ok: 'no' } } }) });
  const cases = ['A', 'B', 'C'].map((name) => ({ name, checks: [{ kind: 'file-unchanged', id: 'x', path: 'ok' }] }));
  const { id } = await scoreSession({ root, sessionDir, target: item, evalFile, now, value: { cases, setup: { files: { ok: 'yes' } } } });
  const saved = await readRun(root, id);
  assert.deepEqual(saved.trials.map((tr) => tr.outcome), ['pass', 'pass', 'env-error']);
  assert.deepEqual(saved.trials[2].results, [{ id: 'session', kind: 'env', detail: 'missing-case-dir', status: 'env-error' }]);
  const failedRoot = await tempDir(t);
  const broken = { name: 'A', get checks() { throw new Error('boom'); } };
  await assert.rejects(scoreSession({ root: failedRoot, sessionDir, target: item, evalFile, now, value: { cases: [broken] } }), /boom/);
  const failed = snapshot(failedRoot);
  assert.equal(failed.status, 'failed');
  assert.ok(!Object.hasOwn(failed, 'current'));
});
