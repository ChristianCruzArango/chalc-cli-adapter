// Spec 044, Bloque 3 (T8–T11) — pruebas complementarias y de mutación sobre
// `casechecks.mjs`, `stats.mjs` y `runstore.mjs` (R10, R15, R17, R18, R19).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { snapshotDir, runCaseChecks, caseOutcome } from '../catalog/evals/lib/casechecks.mjs';
import { passAtK, passPowK, caseStats, nonDiscriminating } from '../catalog/evals/lib/stats.mjs';
import { createRun, recordTrial, finishRun, readRun } from '../catalog/evals/lib/runstore.mjs';

const NO_WIN = { skip: process.platform === 'win32' };
const NOW = () => new Date('2026-12-22T10:30:05.000Z');
const LATER = () => new Date('2026-12-22T10:31:00.000Z');
const TARGET = { kind: 'skill', id: 'demo' };

const byId = (results) => Object.fromEntries(results.map((r) => [r.id, r]));

// ── stats.mjs ───────────────────────────────────────────────────────────────────────────────────────

test('R18: passAtK y passPowK — bordes de parámetros inválidos y límites exactos', () => {
  assert.equal(passAtK(5, 0, 1), 0);
  assert.equal(passAtK(5, 2, 5), 1, 'k igual a n es válido');
  assert.equal(passAtK(5, 0, 5), 0, 'k igual a n con c = 0 devuelve 0');
  assert.equal(passAtK(5, 2, 3), 1 - (3 * 2 * 1) / (5 * 4 * 3), 'n - c === k entra en el bucle');
  assert.equal(passAtK(5, -1, 1), null);
  assert.equal(passAtK(5, 6, 1), null);
  assert.equal(passAtK(5, 2, 0), null);
  assert.equal(passAtK(5, 2, -1), null);
  assert.equal(passAtK(5.5, 2, 1), null);
  assert.equal(passAtK(5, 2.5, 1), null);
  assert.equal(passAtK(5, 2, 1.5), null);

  assert.equal(passPowK(4, 0, 2), 0);
  assert.equal(passPowK(4, -1, 1), null);
  assert.equal(passPowK(4, 5, 1), null);
  assert.equal(passPowK(4, 2, 0), null);
  assert.equal(passPowK(4, 2, 6), 0.5 ** 6, 'k > n es válido en passPowK');
});

test('R18: caseStats — solo cuenta env-error como error de entorno y valor por defecto k = 1', () => {
  const s = caseStats(['pass', 'unsupported', 'unsupported', 'fail']);
  assert.equal(s.trials, 2);
  assert.equal(s.passed, 1);
  assert.equal(s.envErrors, 0, 'unsupported no cuenta como env-error');
  assert.equal(s.passRate, 0.5);
  assert.equal(s.passAtK, 0.5);
  assert.equal(s.passPowK, 0.5);
  assert.equal(s.flaky, true);
  assert.deepEqual(nonDiscriminating(null, []), []);
  assert.deepEqual(nonDiscriminating([[{ id: 'a', status: 'pass' }]], null), []);
});

// ── runstore.mjs ────────────────────────────────────────────────────────────────────────────────────

test('R19: runstore — validación estricta de ids, estados de cierre y fechas por defecto', async (t) => {
  const root = await tempDir(t, 'chalc-044-rs-mut-');
  const created = await createRun(root, { target: TARGET, evalFile: 'evals/demo/a.eval.yaml', assistant: 'claude', total: 2 });
  assert.equal(created.ok, true);
  assert.match(created.id, /^\d{8}-\d{6}-[a-z0-9]{6}$/);

  // Prefijo o sufijo extra sobre un id con formato válido se rechazan (anclas ^ y $).
  for (const bad of [`x${created.id}`, `${created.id}x`, null, 123, { toString: () => created.id }]) {
    assert.equal(await readRun(root, bad), null);
    assert.deepEqual(await recordTrial(root, bad, { case: 'c', attempt: 1, variant: 'with', outcome: 'pass', results: [], output: 'ok' }), { ok: false });
    assert.deepEqual(await finishRun(root, bad, { status: 'done' }), { ok: false });
  }

  // Estados inválidos en finishRun se rechazan sin alterar la corrida.
  for (const badStatus of ['running', 'unknown', '', undefined]) {
    assert.deepEqual(await finishRun(root, created.id, { status: badStatus, now: LATER }), { ok: false });
  }
  assert.equal((await readRun(root, created.id)).status, 'running');

  // Cierre con `failed` y fecha por defecto (`now` omitido).
  assert.deepEqual(await finishRun(root, created.id, { status: 'failed' }), { ok: true });
  const finished = await readRun(root, created.id);
  assert.equal(finished.status, 'failed');
  assert.equal(finished.passRate, null);
  assert.ok(Number.isFinite(Date.parse(finished.finishedAt)));
});

test('R19: runstore — recorte UTF-8 a 256 KiB en output y trajectory.output sin corromper multibyte', async (t) => {
  const root = await tempDir(t, 'chalc-044-rs-cap-');
  const { id } = await createRun(root, { target: TARGET, evalFile: 'e', assistant: 'claude', total: 3, now: NOW });

  // Exactamente 256 KiB ASCII se conserva íntegro.
  const exact = 'a'.repeat(256 * 1024);
  assert.deepEqual(await recordTrial(root, id, {
    case: 'c1', attempt: 1, variant: 'with', outcome: 'pass', results: [],
    output: exact, trajectory: { output: exact, skills: null, tools: null, turns: null, durationMs: 1 }
  }), { ok: true });

  // Cadena multibyte donde el byte 256*1024 cae en un byte de continuación (0x80..0xbf).
  const multibyte = `a${'á'.repeat(131073)}`;
  assert.deepEqual(await recordTrial(root, id, {
    case: 'c2', attempt: 2, variant: 'with', outcome: 'pass', results: [],
    output: multibyte, trajectory: { output: multibyte, skills: null, tools: null, turns: null, durationMs: 2 }
  }), { ok: true });

  // Salida no cadena y sin trajectory.
  assert.deepEqual(await recordTrial(root, id, {
    case: 'c3', attempt: 3, variant: 'with', outcome: 'unsupported', results: [], output: null, trajectory: null
  }), { ok: true });

  const run = await readRun(root, id);
  assert.equal(run.trials[0].output.length, 256 * 1024);
  assert.equal(run.trials[0].trajectory.output.length, 256 * 1024);
  assert.ok(Buffer.byteLength(run.trials[1].output, 'utf8') <= 256 * 1024);
  assert.ok(!run.trials[1].output.includes('\uFFFD'), 'no debe partir un carácter UTF-8 multibyte');
  assert.ok(Buffer.byteLength(run.trials[1].trajectory.output, 'utf8') <= 256 * 1024);
  assert.ok(!run.trials[1].trajectory.output.includes('\uFFFD'));
  assert.equal(run.trials[2].output, null);
  assert.equal(run.trials[2].trajectory, null);
});

test('R19: runstore — archivos JSON corruptos, no-objeto, sin progress y ancestros enlazados', async (t) => {
  const root = await tempDir(t, 'chalc-044-rs-bad-');
  const runsPath = join(root, '.chalc', 'evals-out', 'runs');
  await mkdir(runsPath, { recursive: true });

  const brokenId = '20261222-103005-broken';
  const arrayId = '20261222-103005-arrays';
  const nullId = '20261222-103005-nullid';
  const primId = '20261222-103005-primid';
  const noProgId = '20261222-103005-noprog';
  await writeFile(join(runsPath, `${brokenId}.json`), '{roto');
  await writeFile(join(runsPath, `${arrayId}.json`), '[]');
  await writeFile(join(runsPath, `${nullId}.json`), 'null');
  await writeFile(join(runsPath, `${primId}.json`), '"texto"');
  await writeFile(join(runsPath, `${noProgId}.json`), JSON.stringify({ id: noProgId, trials: [] }));

  assert.equal(await readRun(root, brokenId), null);
  assert.equal(await readRun(root, arrayId), null);
  assert.equal(await readRun(root, nullId), null);
  assert.equal(await readRun(root, primId), null);
  assert.equal(await readRun(root, '20261222-103005-absent'), null);

  // Corrida sin `progress` inicializa total con trials.length al grabar intento.
  assert.deepEqual(await recordTrial(root, noProgId, {
    case: 'c', attempt: 1, variant: 'with', outcome: 'pass', results: [], output: 'ok'
  }), { ok: true });
  assert.deepEqual((await readRun(root, noProgId)).progress, { done: 1, total: 1 });
});

test('R19: runstore — rechaza enlaces simbólicos en ancestros internos (.chalc/evals-out)', NO_WIN, async (t) => {
  const root = await tempDir(t, 'chalc-044-rs-anc-');
  await mkdir(join(root, 'interno', 'runs'), { recursive: true });
  await mkdir(join(root, '.chalc'), { recursive: true });
  await symlink(join(root, 'interno'), join(root, '.chalc', 'evals-out'));
  const res = await createRun(root, { target: TARGET, evalFile: 'e', assistant: 'claude', total: 1, now: NOW });
  assert.deepEqual(res, { ok: false, id: null, rel: null });
  await writeFile(join(root, 'interno', 'runs', '20261222-103005-abcdef.json'), '{"id":"20261222-103005-abcdef","trials":[]}');
  assert.equal(await readRun(root, '20261222-103005-abcdef'), null);

  // Cuando `.chalc/evals-out/runs` es un archivo regular (no carpeta), `createRun` también falla.
  await rm(join(root, '.chalc', 'evals-out'));
  await mkdir(join(root, '.chalc', 'evals-out'), { recursive: true });
  await writeFile(join(root, '.chalc', 'evals-out', 'runs'), 'no-dir');
  assert.deepEqual(await createRun(root, { target: TARGET, evalFile: 'e', assistant: 'claude', total: 1, now: NOW }), {
    ok: false, id: null, rel: null
  });
});

// ── casechecks.mjs ──────────────────────────────────────────────────────────────────────────────────

test('R15: snapshotDir — límites de profundidad, cantidad de archivos, rutas inexistentes y archivo como raíz', async (t) => {
  const dir = await tempDir(t, 'chalc-044-cc-snap-');
  await writeFiles(dir, {
    'f1.txt': '1',
    'f2.txt': '2',
    'f3.txt': '3',
    'a/b/c/d/e/f/g/h/ok.txt': 'prof8',
    'a/b/c/d/e/f/g/h/i/too-deep.txt': 'prof9'
  });

  // Ruta que no existe o archivo regular en vez de carpeta → {}.
  assert.deepEqual(await snapshotDir(join(dir, 'no-existe')), {});
  assert.deepEqual(await snapshotDir(join(dir, 'f1.txt')), {});

  // Profundidad: 8 entra, 9 queda fuera.
  const full = await snapshotDir(dir);
  assert.equal(full['a/b/c/d/e/f/g/h/ok.txt'], 'prof8');
  assert.equal(Object.hasOwn(full, 'a/b/c/d/e/f/g/h/i/too-deep.txt'), false);

  // Límite de archivos acota el recorrido determinista.
  const limited = await snapshotDir(dir, { maxFiles: 2 });
  assert.equal(Object.keys(limited).length, 2);
});

test('R15: comprobaciones de archivo — vacío, > 1 MiB, directorio, escapando del proyecto y diff por borrado/reemplazo', async (t) => {
  const dir = await tempDir(t, 'chalc-044-cc-files-');
  const big = `${'x'.repeat(1024 * 1024)}COLA`;
  await writeFiles(dir, {
    'vacio.txt': '',
    'grande.txt': big,
    'docs/sub/nota.md': 'contenido inicial',
    'extra.txt': 'borrable'
  });
  const initial = await snapshotDir(dir);

  const checks = [
    { id: 'empty-exists', kind: 'file-exists', path: 'vacio.txt' },
    { id: 'empty-contains', kind: 'file-contains', path: 'vacio.txt', text: '' },
    { id: 'empty-miss', kind: 'file-contains', path: 'vacio.txt', text: 'algo' },
    { id: 'dir-as-file', kind: 'file-contains', path: 'docs', text: 'x' },
    { id: 'big-head', kind: 'file-contains', path: 'grande.txt', text: 'xxxx' },
    { id: 'big-tail', kind: 'file-contains', path: 'grande.txt', text: 'COLA' },
    { id: 'nested-ok', kind: 'file-unchanged', path: 'docs/sub/nota.md' },
    { id: 'outside', kind: 'file-exists', path: '../fuera.txt' },
    { id: 'outside-unch', kind: 'file-unchanged', path: '../fuera.txt' },
    { id: 'not-in-init', kind: 'file-unchanged', path: 'nuevo.txt' },
    { id: 'bad-regex-file', kind: 'file-matches', path: 'vacio.txt', pattern: '[sin-cerrar' },
    { id: 'file-match-fail', kind: 'file-matches', path: 'docs/sub/nota.md', pattern: '^NO$' }
  ];
  const res = byId(await runCaseChecks({ dir, initial, trajectory: {}, checks }));
  assert.equal(res['empty-exists'].status, 'pass');
  assert.equal(res['empty-contains'].status, 'pass');
  assert.equal(res['empty-miss'].status, 'fail');
  assert.equal(res['empty-miss'].detail, 'vacio.txt');
  assert.equal(res['dir-as-file'].status, 'fail');
  assert.equal(res['big-head'].status, 'pass');
  assert.equal(res['big-tail'].status, 'fail', 'file-contains solo lee hasta 1 MiB');
  assert.equal(res['nested-ok'].status, 'pass');
  assert.equal(res.outside.status, 'fail');
  assert.equal(res['outside-unch'].status, 'fail');
  assert.equal(res['not-in-init'].status, 'fail');
  assert.equal(res['bad-regex-file'].status, 'env-error');
  assert.equal(res['bad-regex-file'].detail, 'regex');
  assert.equal(res['file-match-fail'].status, 'fail');
  assert.equal(res['file-match-fail'].detail, 'docs/sub/nota.md');

  // diff-empty falla ante modificación sola, borrado solo y reemplazo (mismo número de claves).
  await writeFile(join(dir, 'extra.txt'), 'alterado');
  const diffMod = await runCaseChecks({ dir, initial, trajectory: {}, checks: [{ id: 'd', kind: 'diff-empty' }] });
  assert.equal(diffMod[0].status, 'fail');
  assert.equal(diffMod[0].detail, 'extra.txt');

  await rm(join(dir, 'extra.txt'));
  const diffDel = await runCaseChecks({ dir, initial, trajectory: {}, checks: [{ id: 'd', kind: 'diff-empty' }] });
  assert.equal(diffDel[0].status, 'fail');
  assert.equal(diffDel[0].detail, 'diff');

  await writeFile(join(dir, 'reemplazo.txt'), 'borrable');
  const diffSwap = await runCaseChecks({ dir, initial, trajectory: {}, checks: [{ id: 'd', kind: 'diff-empty' }] });
  assert.equal(diffSwap[0].status, 'fail');
  assert.equal(diffSwap[0].detail, 'reemplazo.txt');

  // file-unchanged con initial null falla limpiamente.
  const noInit = await runCaseChecks({ dir, initial: null, trajectory: {}, checks: [{ id: 'u', kind: 'file-unchanged', path: 'vacio.txt' }] });
  assert.equal(noInit[0].status, 'fail');
});

test('R15: enlaces simbólicos en directorios ancestros internos se rechazan', NO_WIN, async (t) => {
  const dir = await tempDir(t, 'chalc-044-cc-anc-');
  await writeFiles(dir, { 'docs/real.md': 'SECRETO' });
  await symlink(join(dir, 'docs'), join(dir, 'alias'));
  const res = byId(await runCaseChecks({
    dir,
    initial: await snapshotDir(dir),
    trajectory: {},
    checks: [
      { id: 'ex', kind: 'file-exists', path: 'alias/real.md' },
      { id: 'ct', kind: 'file-contains', path: 'alias/real.md', text: 'SECRETO' },
      { id: 'mt', kind: 'file-matches', path: 'alias/real.md', pattern: 'SECRETO' },
      { id: 'un', kind: 'file-unchanged', path: 'alias/real.md' }
    ]
  }));
  assert.equal(res.ex.status, 'fail');
  assert.equal(res.ct.status, 'fail');
  assert.equal(res.mt.status, 'fail');
  assert.equal(res.un.status, 'fail');
});

test('R15, R17, R10: regex (borde 1000, flags y/v/i, sintaxis rota), trayectoria inválida y tipo desconocido', async (t) => {
  const dir = await tempDir(t, 'chalc-044-cc-re-');
  const traj = { output: 'Hola PM-101', skills: ['a'], tools: ['Read'], turns: Number.NaN, durationMs: Number.POSITIVE_INFINITY };
  const checks = [
    { id: 'len1000', kind: 'output-matches', pattern: 'a'.repeat(1000) },
    { id: 'flagY', kind: 'output-matches', pattern: 'PM', flags: 'yi' },
    { id: 'flagV', kind: 'output-matches', pattern: 'PM', flags: 'v' },
    { id: 'flagBadType', kind: 'output-matches', pattern: 'PM', flags: 123 },
    { id: 'badPat', kind: 'output-matches', pattern: '[roto' },
    { id: 'badTurns', kind: 'max-turns', max: 5 },
    { id: 'badTime', kind: 'max-time', seconds: 5 },
    { id: 'unknown', kind: 'inventado' },
    { id: 'judge', kind: 'judge', scoring: 'binary' }
  ];
  const res = byId(await runCaseChecks({ dir, initial: {}, trajectory: traj, checks }));
  assert.equal(res.len1000.status, 'fail', '1000 caracteres es válido (no env-error)');
  assert.equal(res.flagY.status, 'pass', 'flag y se ignora y flag i se conserva');
  assert.equal(res.flagV.status, 'env-error');
  assert.equal(res.flagBadType.status, 'env-error');
  assert.equal(res.badPat.status, 'env-error');
  assert.equal(res.badPat.detail, 'regex');
  assert.equal(res.badTurns.status, 'unsupported');
  assert.equal(res.badTurns.detail, 'turns');
  assert.equal(res.badTime.status, 'unsupported');
  assert.equal(res.badTime.detail, 'durationMs');
  assert.equal(res.unknown.status, 'unsupported');
  assert.equal(res.unknown.detail, 'unknown-kind');
  assert.equal(res.judge.status, 'unsupported');
  assert.equal(res.judge.detail, 'judge');

  // trajectory nulo o sin campos devuelve unsupported con sus detalles.
  const noTraj = byId(await runCaseChecks({
    dir, initial: {}, trajectory: null, checks: [
      { id: 'o', kind: 'output-contains', text: 'x' },
      { id: 'm', kind: 'output-matches', pattern: 'x' },
      { id: 's', kind: 'skill-used', skill: 'a' },
      { id: 't', kind: 'tool-called', tool: 'Read' },
      { id: 'n', kind: 'max-turns', max: 1 },
      { id: 'd', kind: 'max-time', seconds: 1 }
    ]
  }));
  assert.equal(noTraj.o.detail, 'output');
  assert.equal(noTraj.m.detail, 'output');
  assert.equal(noTraj.s.detail, 'skills');
  assert.equal(noTraj.t.detail, 'tools');
  assert.equal(noTraj.n.detail, 'turns');
  assert.equal(noTraj.d.detail, 'durationMs');

  assert.equal(caseOutcome(null), 'unsupported');
});

test('R15, R17: comando — limpia NODE_TEST_CONTEXT, captura stderr, acota salida a 1 MiB y valida regex de output', async (t) => {
  const dir = await tempDir(t, 'chalc-044-cc-cmd-');
  await writeFiles(dir, {
    'env.js': 'process.stdout.write(JSON.stringify({ ctx: process.env.NODE_TEST_CONTEXT ?? null, hasPath: Object.keys(process.env).some((k) => k.toUpperCase() === "PATH") }));\n',
    'err.js': 'process.stderr.write("aviso-por-stderr\\n");\n',
    'big.js': 'process.stdout.write("A".repeat(1024 * 1024) + "MARCA_FINAL");\n'
  });

  const res = byId(await runCaseChecks({
    dir, initial: {}, trajectory: {}, checks: [
      { id: 'env', kind: 'command', run: 'node env.js', output: '"ctx":null,"hasPath":true' },
      { id: 'err', kind: 'command', run: 'node err.js', output: 'aviso-por-stderr' },
      { id: 'bigHead', kind: 'command', run: 'node big.js', output: '^AAAA' },
      { id: 'bigTail', kind: 'command', run: 'node big.js', output: 'MARCA_FINAL' },
      { id: 'badOutRe', kind: 'command', run: 'node err.js', output: '[roto' }
    ]
  }));
  assert.equal(res.env.status, 'pass', 'NODE_TEST_CONTEXT debe retirarse y el resto del entorno conservarse');
  assert.equal(res.err.status, 'pass', 'stderr debe capturarse en output');
  assert.equal(res.bigHead.status, 'pass');
  assert.equal(res.bigTail.status, 'fail', 'la salida del comando se acota a 1 MiB');
  assert.equal(res.bigTail.detail, 'output');
  assert.equal(res.badOutRe.status, 'env-error');
  assert.equal(res.badOutRe.detail, 'regex');
});

test('R15: comando que vence el plazo mata también al proceso nieto (árbol completo en POSIX)', NO_WIN, async (t) => {
  const dir = await tempDir(t, 'chalc-044-cc-tree-');
  const pidFile = join(dir, 'grandchild.pid');
  await writeFiles(dir, {
    'nieto.js': 'setInterval(() => {}, 1000);\n',
    'padre.js': [
      "import { spawn } from 'node:child_process';",
      "import { writeFileSync } from 'node:fs';",
      "const child = spawn(process.execPath, ['nieto.js'], { stdio: 'inherit' });",
      "writeFileSync('grandchild.pid', String(child.pid));",
      'setInterval(() => {}, 1000);'
    ].join('\n')
  });

  const [result] = await runCaseChecks({
    dir,
    initial: {},
    trajectory: {},
    timeoutMs: 600,
    checks: [{ id: 'tree', kind: 'command', run: 'node padre.js' }]
  });
  assert.equal(result.status, 'fail');
  assert.equal(result.detail, 'timeout');

  const grandchildPid = Number((await readFile(pidFile, 'utf8')).trim());
  assert.ok(Number.isInteger(grandchildPid) && grandchildPid > 0);
  // El proceso nieto fue terminado junto con el grupo de procesos. Un proceso recién matado puede seguir visible
  // unos instantes (zombi hasta que init lo recoge): se espera a que desaparezca, con plazo, en vez de mirar una vez.
  const alive = () => { try { process.kill(grandchildPid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; } };
  const deadline = Date.now() + 10000;
  while (alive() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  assert.equal(alive(), false, 'el proceso nieto sigue vivo tras el plazo');
});
