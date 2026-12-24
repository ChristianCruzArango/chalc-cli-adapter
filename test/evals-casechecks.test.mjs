// Spec 044, Bloque 3, T8 + T9 — comprobaciones deterministas por caso (R15) y no soportado / fallo del entorno (R10, R17).
//
// Contrato (plan.md, «Contrato del bloque 3») sobre `catalog/evals/lib/casechecks.mjs`:
// `snapshotDir(dir)`, `runCaseChecks({ dir, initial, trajectory, checks, timeoutMs? })`, `caseOutcome(results)`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { snapshotDir, runCaseChecks, caseOutcome } from '../catalog/evals/lib/casechecks.mjs';

const NO_WIN = { skip: process.platform === 'win32' };
const FULL = { output: 'Notas:\n- PM-101 listo\n', skills: ['release-notes'], tools: ['Read', 'mcp__github__list_issues'], turns: 4, durationMs: 30000 };
const NONE = { output: null, skills: null, tools: null, turns: null, durationMs: null };

const statusById = (results) => Object.fromEntries(results.map((r) => [r.id, r.status]));

async function workspace(t) {
  const dir = await tempDir(t, 'chalc-044-cc-');
  await writeFiles(dir, { 'backlog.json': '{"done":["PM-101"]}', 'docs/a.md': 'hola' });
  return dir;
}

test('R15: comprobaciones sobre la respuesta y la trayectoria (pasa y falla)', async (t) => {
  const dir = await workspace(t);
  const initial = await snapshotDir(dir);
  const checks = [
    { id: 'c1', kind: 'output-contains', text: 'PM-101' },
    { id: 'c2', kind: 'output-contains', text: 'PM-999' },
    { id: 'c3', kind: 'output-matches', pattern: '^- PM-\\d+', flags: 'm' },
    { id: 'c4', kind: 'output-matches', pattern: '^PM' },
    { id: 'c5', kind: 'skill-used', skill: 'release-notes' },
    { id: 'c6', kind: 'skill-used', skill: 'release-notes', used: false },
    { id: 'c7', kind: 'skill-used', skill: 'otra', used: false },
    { id: 'c8', kind: 'tool-called', tool: 'mcp__github__list_issues' },
    { id: 'c9', kind: 'tool-called', tool: 'mcp__github', called: true },
    { id: 'c10', kind: 'tool-called', tool: 'Bash', called: false },
    { id: 'c11', kind: 'max-turns', max: 4 },
    { id: 'c12', kind: 'max-turns', max: 3 },
    { id: 'c13', kind: 'max-time', seconds: 30 },
    { id: 'c14', kind: 'max-time', seconds: 29 }
  ];
  const results = await runCaseChecks({ dir, initial, trajectory: FULL, checks });
  assert.deepEqual(results.map((r) => [r.id, r.kind]), checks.map((c) => [c.id, c.kind]));
  assert.deepEqual(statusById(results), {
    c1: 'pass', c2: 'fail', c3: 'pass', c4: 'fail', c5: 'pass', c6: 'fail', c7: 'pass',
    c8: 'pass', c9: 'fail', c10: 'pass', c11: 'pass', c12: 'fail', c13: 'pass', c14: 'fail'
  });
});

test('R10: lo que el asistente no expone es «no soportado», y el juez queda no soportado hasta el bloque 5', async (t) => {
  const dir = await workspace(t);
  const checks = [
    { id: 'o', kind: 'output-contains', text: 'x' },
    { id: 'm', kind: 'output-matches', pattern: 'x' },
    { id: 's', kind: 'skill-used', skill: 'x', used: false },
    { id: 't', kind: 'tool-called', tool: 'x', called: false },
    { id: 'n', kind: 'max-turns', max: 1 },
    { id: 'd', kind: 'max-time', seconds: 1 },
    { id: 'j', kind: 'judge', scoring: 'binary' }
  ];
  const results = await runCaseChecks({ dir, initial: await snapshotDir(dir), trajectory: NONE, checks });
  assert.ok(results.every((r) => r.status === 'unsupported'), JSON.stringify(results));
  const judged = await runCaseChecks({ dir, initial: {}, trajectory: FULL, checks: [checks[6]] });
  assert.equal(judged[0].status, 'unsupported');
});

test('R15: comprobaciones sobre archivos y diff contra el estado inicial', async (t) => {
  const dir = await workspace(t);
  const initial = await snapshotDir(dir);
  assert.deepEqual(initial, { 'backlog.json': '{"done":["PM-101"]}', 'docs/a.md': 'hola' });
  const checks = [
    { id: 'e1', kind: 'file-exists', path: 'NOTES.md' },
    { id: 'e2', kind: 'file-exists', path: 'nada.md' },
    { id: 'f1', kind: 'file-contains', path: 'NOTES.md', text: 'PM-101' },
    { id: 'f2', kind: 'file-contains', path: 'NOTES.md', text: 'PM-7' },
    { id: 'g1', kind: 'file-matches', path: 'NOTES.md', pattern: 'PM-\\d{3}' },
    { id: 'g2', kind: 'file-matches', path: 'nada.md', pattern: '.' },
    { id: 'u1', kind: 'file-unchanged', path: 'backlog.json' },
    { id: 'u2', kind: 'file-unchanged', path: 'docs/a.md' },
    { id: 'd1', kind: 'diff-empty' }
  ];
  const clean = await runCaseChecks({ dir, initial, trajectory: FULL, checks: [checks[6], checks[8]] });
  assert.deepEqual(statusById(clean), { u1: 'pass', d1: 'pass' });

  await writeFile(join(dir, 'NOTES.md'), '# Notas\n- PM-101\n');
  await writeFile(join(dir, 'docs/a.md'), 'cambiado');
  const results = await runCaseChecks({ dir, initial, trajectory: FULL, checks });
  assert.deepEqual(statusById(results), {
    e1: 'pass', e2: 'fail', f1: 'pass', f2: 'fail', g1: 'pass', g2: 'fail', u1: 'pass', u2: 'fail', d1: 'fail'
  });
});

test('R15: snapshotDir ignora .git y no sigue enlaces; las comprobaciones de archivo no leen por un enlace', NO_WIN, async (t) => {
  const dir = await workspace(t);
  const outside = await tempDir(t, 'chalc-044-cc-out-');
  await writeFile(join(outside, 'secreto.txt'), 'PM-101 SECRETO');
  await mkdir(join(dir, '.git'));
  await writeFile(join(dir, '.git', 'HEAD'), 'ref');
  await symlink(join(outside, 'secreto.txt'), join(dir, 'enlace.md'));
  await symlink(outside, join(dir, 'carpeta'));
  const snap = await snapshotDir(dir);
  assert.deepEqual(Object.keys(snap).sort(), ['backlog.json', 'docs/a.md']);
  const results = await runCaseChecks({
    dir, initial: snap, trajectory: FULL, checks: [
      { id: 'a', kind: 'file-contains', path: 'enlace.md', text: 'PM-101' },
      { id: 'b', kind: 'file-exists', path: 'carpeta/secreto.txt' },
      { id: 'c', kind: 'file-matches', path: 'enlace.md', pattern: 'SECRETO' }
    ]
  });
  assert.deepEqual(statusById(results), { a: 'fail', b: 'fail', c: 'fail' });
});

test('R15, R17: comando — código de salida y salida; comando inexistente es fallo del entorno', async (t) => {
  const dir = await workspace(t);
  await writeFile(join(dir, 'sale3.js'), "console.log('resultado ok'); process.exitCode = 3;\n");
  const results = await runCaseChecks({
    dir, initial: {}, trajectory: FULL, checks: [
      { id: 'v', kind: 'command', run: 'node --version' },
      { id: 'x3', kind: 'command', run: 'node sale3.js', exit: 3, output: 'resultado ok' },
      { id: 'x0', kind: 'command', run: 'node sale3.js' },
      { id: 'out', kind: 'command', run: 'node sale3.js', exit: 3, output: 'otra cosa' },
      { id: 'nx', kind: 'command', run: 'comando-chalc-que-no-existe-044' }
    ]
  });
  assert.deepEqual(statusById(results), { v: 'pass', x3: 'pass', x0: 'fail', out: 'fail', nx: 'env-error' });
});

test('R15: comando que vence el tiempo límite falla y no deja el test colgado', async (t) => {
  const dir = await workspace(t);
  await writeFile(join(dir, 'espera.js'), 'setInterval(() => {}, 1000);\n');
  const started = Date.now();
  const results = await runCaseChecks({ dir, initial: {}, trajectory: FULL, timeoutMs: 500, checks: [{ id: 'w', kind: 'command', run: 'node espera.js' }] });
  assert.equal(results[0].status, 'fail');
  assert.ok(Date.now() - started < 15000);
});

test('R15: regex — sin estado con flags g/y, patrón enorme es fallo del entorno, texto acotado', async (t) => {
  const dir = await workspace(t);
  const checks = [
    { id: 'g', kind: 'output-matches', pattern: 'PM', flags: 'g' },
    { id: 'big', kind: 'output-matches', pattern: 'a'.repeat(1001) }
  ];
  const twice = [...(await runCaseChecks({ dir, initial: {}, trajectory: FULL, checks: [checks[0], { ...checks[0], id: 'g2' }] }))];
  assert.deepEqual(twice.map((r) => r.status), ['pass', 'pass']);
  const big = await runCaseChecks({ dir, initial: {}, trajectory: FULL, checks: [checks[1]] });
  assert.equal(big[0].status, 'env-error');
  const huge = { ...FULL, output: `${'x'.repeat(2 * 1024 * 1024)}FINAL` };
  const tail = await runCaseChecks({ dir, initial: {}, trajectory: huge, checks: [{ id: 'f', kind: 'output-contains', text: 'FINAL' }] });
  assert.equal(tail[0].status, 'fail', 'el texto se mira solo hasta 1 MiB');
});

test('R17: caseOutcome — fallo del entorno domina, luego fallo, luego pasa; solo no soportadas = unsupported', () => {
  const r = (...statuses) => statuses.map((status, i) => ({ id: `c${i}`, kind: 'x', status, detail: '' }));
  assert.equal(caseOutcome(r('pass', 'fail', 'env-error')), 'env-error');
  assert.equal(caseOutcome(r('pass', 'fail', 'unsupported')), 'fail');
  assert.equal(caseOutcome(r('pass', 'unsupported')), 'pass');
  assert.equal(caseOutcome(r('unsupported', 'unsupported')), 'unsupported');
  assert.equal(caseOutcome([]), 'unsupported');
});
