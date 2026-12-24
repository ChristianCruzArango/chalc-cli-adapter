// Spec 044, Bloque 3, T11 — almacén de corridas con progreso incremental, fuera de git (R19).
//
// Contrato (plan.md, «Contrato del bloque 3») sobre `catalog/evals/lib/runstore.mjs`:
// - `createRun(root, { target: { kind, id }, evalFile, assistant, total, now? })` → `{ ok, id, rel }`;
//   escribe `.chalc/evals-out/runs/<id>.json` con `{ id, target, evalFile, assistant, status: 'running',
//   startedAt, finishedAt: null, passRate: null, progress: { done: 0, total }, trials: [] }`.
// - `recordTrial(root, id, trial)` → `{ ok }`; `trial = { case, attempt, variant: 'with'|'without', outcome,
//   results, output, trajectory }`; añade el intento y sube `progress.done`; `output` guardada hasta 256 KiB.
// - `finishRun(root, id, { status, now? })` → `{ ok }`; `status` done|cancelled|failed, `finishedAt`, `passRate`
//   = aprobados / (aprobados + fallidos) de la variante `with` (null si no hay intentos válidos).
// - `readRun(root, id)` → el objeto o null. Ids fuera del formato `AAAAMMDD-HHMMSS-xxxxxx` → `{ ok: false }` / null.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { createRun, recordTrial, finishRun, readRun } from '../catalog/evals/lib/runstore.mjs';
import { latestRunsById } from '../catalog/evals/lib/runs.mjs';

const NO_WIN = { skip: process.platform === 'win32' };
const NOW = () => new Date('2026-12-22T10:30:05.000Z');
const LATER = () => new Date('2026-12-22T10:31:00.000Z');
const TARGET = { kind: 'skill', id: 'release-notes' };

const trial = (attempt, variant, outcome, output = 'ok') => ({
  case: 'tipica', attempt, variant, outcome,
  results: [{ id: 'c1', kind: 'output-contains', status: outcome === 'pass' ? 'pass' : 'fail', detail: '' }],
  output, trajectory: { output, skills: null, tools: null, turns: null, durationMs: 10 }
});

test('R19: createRun crea la corrida «running» con progreso 0/total y un id con formato fijo', async (t) => {
  const root = await tempDir(t, 'chalc-044-rs-');
  const run = await createRun(root, { target: TARGET, evalFile: 'evals/release-notes/typical.eval.yaml', assistant: 'claude', total: 4, now: NOW });
  assert.equal(run.ok, true);
  assert.match(run.id, /^20261222-103005-[a-z0-9]{6}$/);
  assert.equal(run.rel, `.chalc/evals-out/runs/${run.id}.json`);
  const saved = JSON.parse(await readFile(join(root, run.rel), 'utf8'));
  assert.deepEqual(saved, {
    id: run.id, target: TARGET, evalFile: 'evals/release-notes/typical.eval.yaml', assistant: 'claude',
    status: 'running', startedAt: '2026-12-22T10:30:05.000Z', finishedAt: null, passRate: null,
    progress: { done: 0, total: 4 }, trials: []
  });
  const other = await createRun(root, { target: TARGET, evalFile: 'x', assistant: 'claude', total: 1, now: NOW });
  assert.notEqual(other.id, run.id, 'dos corridas en el mismo segundo no se pisan');
});

test('R19: cada intento se guarda al momento (progreso incremental) y finishRun calcula la tasa de la variante with', async (t) => {
  const root = await tempDir(t, 'chalc-044-rs-prog-');
  const { id } = await createRun(root, { target: TARGET, evalFile: 'e', assistant: 'codex', total: 5, now: NOW });
  const steps = [trial(1, 'with', 'pass'), trial(2, 'with', 'fail'), trial(3, 'with', 'env-error'), trial(4, 'with', 'pass'), trial(1, 'without', 'fail')];
  for (const [i, step] of steps.entries()) {
    assert.deepEqual(await recordTrial(root, id, step), { ok: true });
    const now = await readRun(root, id);
    assert.equal(now.progress.done, i + 1);
    assert.equal(now.trials.length, i + 1);
    assert.equal(now.status, 'running');
  }
  assert.deepEqual(await finishRun(root, id, { status: 'done', now: LATER }), { ok: true });
  const done = await readRun(root, id);
  assert.equal(done.status, 'done');
  assert.equal(done.finishedAt, '2026-12-22T10:31:00.000Z');
  assert.equal(done.passRate, 2 / 3);
  assert.deepEqual(done.trials[4], steps[4]);
  const latest = await latestRunsById(root);
  assert.deepEqual(latest.get('skill:release-notes'), { finishedAt: '2026-12-22T10:31:00.000Z', passRate: 2 / 3 }, 'el inventario del bloque 1 ve la corrida');
});

test('R19, R10: sin intentos válidos la tasa es desconocida (null), no 0; cancelar queda registrado', async (t) => {
  const root = await tempDir(t, 'chalc-044-rs-null-');
  const { id } = await createRun(root, { target: TARGET, evalFile: 'e', assistant: 'cursor', total: 2, now: NOW });
  await recordTrial(root, id, trial(1, 'with', 'env-error'));
  await recordTrial(root, id, trial(1, 'without', 'pass'));
  await finishRun(root, id, { status: 'cancelled', now: LATER });
  const run = await readRun(root, id);
  assert.equal(run.status, 'cancelled');
  assert.equal(run.passRate, null);
});

test('R19: la salida de cada intento se guarda acotada a 256 KiB', async (t) => {
  const root = await tempDir(t, 'chalc-044-rs-big-');
  const { id } = await createRun(root, { target: TARGET, evalFile: 'e', assistant: 'claude', total: 1, now: NOW });
  await recordTrial(root, id, trial(1, 'with', 'pass', 'x'.repeat(1024 * 1024)));
  const run = await readRun(root, id);
  assert.ok(run.trials[0].output.length <= 256 * 1024, `${run.trials[0].output.length}`);
});

test('R19: ids fuera de formato se rechazan sin tocar el disco', async (t) => {
  const root = await tempDir(t, 'chalc-044-rs-id-');
  for (const bad of ['../../x', '20261222-103005-ABCDEF', 'x', '20261222-103005-abc/de', '']) {
    assert.equal((await recordTrial(root, bad, trial(1, 'with', 'pass'))).ok, false, bad);
    assert.equal((await finishRun(root, bad, { status: 'done' })).ok, false, bad);
    assert.equal(await readRun(root, bad), null, bad);
  }
  const { ok } = await finishRun(root, '20261222-103005-abcdef', { status: 'done' });
  assert.equal(ok, false, 'una corrida que no existe no se crea al terminarla');
  await assert.rejects(readdir(join(root, '.chalc')), { code: 'ENOENT' });
});

test('R19: si .chalc/evals-out/runs es un enlace que sale del proyecto, no se escribe fuera', NO_WIN, async (t) => {
  const root = await tempDir(t, 'chalc-044-rs-link-');
  const outside = await tempDir(t, 'chalc-044-rs-out-');
  const { id } = await createRun(root, { target: TARGET, evalFile: 'e', assistant: 'claude', total: 1, now: NOW });
  await rm(join(root, '.chalc', 'evals-out', 'runs'), { recursive: true, force: true });
  await symlink(outside, join(root, '.chalc', 'evals-out', 'runs'));
  const again = await createRun(root, { target: TARGET, evalFile: 'e', assistant: 'claude', total: 1, now: NOW });
  assert.equal(again.ok, false);
  assert.equal((await recordTrial(root, id, trial(1, 'with', 'pass'))).ok, false);
  assert.deepEqual(await readdir(outside), []);
});
