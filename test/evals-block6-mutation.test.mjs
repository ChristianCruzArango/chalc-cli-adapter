// Spec 044, bloque 6, T18. Casos límite de R20 y R21 detectados con Stryker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, link, readFile, readdir, rename, stat, symlink, truncate, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { applyCandidate, candidateDiff, compareRuns, createCandidate } from '../catalog/evals/lib/candidates.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';
import { readPastRuns } from '../catalog/evals/lib/plan.mjs';
import { runEval } from '../catalog/evals/lib/runner.mjs';

const POSIX = { skip: process.platform === 'win32' };
const SKILL = { kind: 'skill', id: 'x', paths: ['skills/x/SKILL.md'] };
const RULES = { kind: 'instructions', id: 'AGENTS.md', paths: ['AGENTS.md'] };
const YES = { confirm: true };
const UNSAFE = { ok: false, reason: 'unsafe' };
const FILE = 'evals/x/a.eval.json';
const VALUE = {
  type: 'capability', name: 'prueba', target: 'skill:x', timeout: 30, baseline: true,
  cases: [{ name: 'a', prompt: 'P', checks: [{ id: 'ok', kind: 'output-contains', text: 'nuevo' }] }]
};

async function project(t) {
  const root = await tempDir(t, 'chalc-b6-');
  await writeFiles(root, {
    'skills/x/SKILL.md': 'igual\nviejo\nfin\n',
    'skills/x/util/old': 'sobra',
    'AGENTS.md': 'reglas'
  });
  return root;
}

async function cli(root, args, assistant) {
  const lines = [];
  const code = await main({ cwd: root, argv: ['node', 'evals.mjs', ...args], assistant, env: {}, write: (s) => lines.push(s) });
  return { code, lines };
}

test('R20, R21: altas, bajas y cambios ordenados, sin tocar archivos ajenos a la skill', async (t) => {
  const root = await project(t);
  const c = await createCandidate(root, SKILL);
  assert.deepEqual(c, { ok: true, n: 1, dir: '.chalc/evals-out/candidates/skill.x/1' });
  const dir = join(root, c.dir);
  assert.deepEqual(await candidateDiff(root, SKILL, 1), []);
  await writeFiles(dir, {
    'skills/x/SKILL.md': 'igual\nnuevo\nfin\n',
    'skills/x/0/sub': 'a\nb',
    'AGENTS.md': 'inyectado'
  });
  await unlink(join(dir, 'skills', 'x', 'util', 'old'));
  const diff = [
    { path: 'skills/x/0/sub', status: 'added', diff: '+a\n+b' },
    { path: 'skills/x/SKILL.md', status: 'modified', diff: '-viejo\n+nuevo' },
    { path: 'skills/x/util/old', status: 'removed', diff: '-sobra' }
  ];
  assert.deepEqual(await candidateDiff(root, SKILL, 1), diff);
  assert.deepEqual(await applyCandidate(root, SKILL, 1, YES), { ok: true, applied: diff.map((change) => change.path) });
  assert.equal(await readFile(join(root, 'AGENTS.md'), 'utf8'), 'reglas');
  assert.equal(await readFile(join(root, 'skills', 'x', '0', 'sub'), 'utf8'), 'a\nb');
  await assert.rejects(readFile(join(root, 'skills', 'x', 'util', 'old')), { code: 'ENOENT' });
  assert.deepEqual(await applyCandidate(root, SKILL, 1, YES), { ok: true, applied: [] });
});

test('R20: varias ubicaciones, tipos e id con subcarpetas se conservan por separado', async (t) => {
  const root = await project(t);
  for (const [kind, paths] of [
    ['command', ['.claude/commands/ns/x.md', '.cursor/commands/ns/x.md']],
    ['agent', ['.github/agents/ns/x.agent.md']],
    ['hook', ['.claude/settings.json']],
    ['mcp', ['.mcp.json']]
  ]) {
    const item = { kind, id: 'ns/x', paths };
    await writeFiles(root, Object.fromEntries(paths.map((p) => [p, p])));
    const c = await createCandidate(root, item);
    assert.deepEqual(c, { ok: true, n: 1, dir: `.chalc/evals-out/candidates/${kind}.ns/x/1` });
    for (const path of paths) {
      const file = join(root, c.dir, path);
      assert.equal(await readFile(file, 'utf8'), path);
      await writeFile(file, 'otro');
    }
    assert.deepEqual(await applyCandidate(root, item, 1, YES), { ok: true, applied: paths });
    for (const path of paths) assert.equal(await readFile(join(root, path), 'utf8'), 'otro');
  }
});

test('R21: sin confirmación booleana o con número inválido se conserva el archivo de la raíz', async (t) => {
  const root = await project(t);
  const c = await createCandidate(root, RULES);
  await writeFile(join(root, c.dir, 'AGENTS.md'), 'cambio');
  for (const opts of [undefined, null, { confirm: false }, { confirm: 1 }, { confirm: 'true' }]) {
    assert.deepEqual(await applyCandidate(root, RULES, 1, opts), { ok: false, reason: 'needs-approval' });
  }
  for (const n of ['1', 0, 1.5, 6, '../1', 4]) {
    assert.equal(await candidateDiff(root, RULES, n), null);
    assert.deepEqual(await applyCandidate(root, RULES, n, YES), UNSAFE);
  }
  assert.equal(await readFile(join(root, 'AGENTS.md'), 'utf8'), 'reglas');
  assert.deepEqual(await applyCandidate(root, RULES, 1, YES), { ok: true, applied: ['AGENTS.md'] });
  assert.equal(await readFile(join(root, 'AGENTS.md'), 'utf8'), 'cambio');
});

test('R21: solo se aceptan identificadores, tipos y ubicaciones portables del elemento', async (t) => {
  const root = await project(t);
  await writeFiles(root, { '.chalc/evals-out/old': 'dato' });
  for (const id of ['x/../x', 'a/./b', 'x//y', 'a/', 'D:x', 'd/CON', 'a/b.', 'b /c', 'ns\\x', 'x/.GiT', 'a\0b', '']) {
    assert.deepEqual(await createCandidate(root, { ...RULES, id }), UNSAFE, id);
  }
  for (const invalid of [
    null, { ...RULES, kind: 'otro' }, { ...RULES, kind: 'skill' },
    { ...SKILL, paths: [] }, { ...SKILL, paths: null }, { ...SKILL, paths: ['skills/x/util/old'] },
    { ...RULES, paths: Array(5001).fill('AGENTS.md') },
    ...['missing', './AGENTS.md', 'skills/../AGENTS.md', '.chalc/evals-out/old', 'skills'].map((p) => ({ ...RULES, paths: [p] }))
  ]) {
    assert.deepEqual(await createCandidate(root, invalid), UNSAFE);
    assert.deepEqual(await applyCandidate(root, invalid, 1, YES), UNSAFE);
  }
  assert.deepEqual(await readdir(join(root, '.chalc', 'evals-out')), ['old']);
});

test('R21: dos reservas simultáneas dan números distintos y no pisan la propuesta anterior', async (t) => {
  const root = await project(t);
  const first = await createCandidate(root, RULES);
  await writeFile(join(root, first.dir, 'AGENTS.md'), 'privado');
  const results = await Promise.all(Array.from({ length: 4 }, () => createCandidate(root, RULES)));
  assert.deepEqual(results.map((r) => r.n).sort(), [2, 3, 4, 5]);
  assert.equal(await readFile(join(root, first.dir, 'AGENTS.md'), 'utf8'), 'privado');
  assert.deepEqual(await cli(root, ['improve', 'AGENTS.md']), { code: 1, lines: [MESSAGES.en.candidateLimit] });
});

test('R20: diff de inserciones y eliminaciones contiguas a texto repetido', async (t) => {
  const root = await project(t);
  const { dir } = await createCandidate(root, RULES);
  for (const [a, b, diff] of [
    ['x\ny', 'x\nx\ny', '+x'], ['x\nx\ny', 'x\ny', '-x'],
    ['a', 'a\nb', '+b'], ['a\nb', 'a', '-b'], ['a\nb\nc', 'x\ny\nc', '-a\n-b\n+x\n+y']
  ]) {
    await writeFile(join(root, 'AGENTS.md'), a);
    await writeFile(join(root, dir, 'AGENTS.md'), b);
    assert.deepEqual(await candidateDiff(root, RULES, 1), [{ path: 'AGENTS.md', status: 'modified', diff }]);
  }
});

test('R20: conserva bytes binarios, limita el texto del diff y acota la suma del árbol', async (t) => {
  const root = await project(t);
  const { dir } = await createCandidate(root, SKILL);
  const file = join(root, dir, 'skills', 'x', 'data');
  for (const data of [Buffer.from([255]), Buffer.from([0]), Buffer.alloc(256 * 1024 + 1, 65)]) {
    await writeFile(file, data);
    const digest = createHash('sha256').update(data).digest('hex');
    assert.deepEqual(await candidateDiff(root, SKILL, 1), [{ path: 'skills/x/data', status: 'added', diff: `+sha256 ${digest}` }]);
  }
  await truncate(file, 256 * 1024);
  assert.equal((await candidateDiff(root, SKILL, 1))[0].diff, '+' + 'A'.repeat(256 * 1024));
  await truncate(file, 20 * 1024 * 1024);
  assert.deepEqual(await applyCandidate(root, SKILL, 1, YES), UNSAFE);
  const raw = Buffer.from([0, 254, 13, 10, 255]);
  await writeFile(file, raw);
  assert.equal((await applyCandidate(root, SKILL, 1, YES)).ok, true);
  assert.deepEqual(await readFile(join(root, 'skills', 'x', 'data')), raw);
});

test('R21: una carpeta en vez de archivo o viceversa se detecta antes de escribir', async (t) => {
  const root = await project(t);
  for (const [a, b] of [['z', 'z/sub'], ['w/sub', 'w']]) {
    await writeFiles(root, { [`skills/x/${a}`]: 'intacto' });
    const { dir, n } = await createCandidate(root, SKILL);
    await writeFile(join(root, dir, 'skills', 'x', 'SKILL.md'), 'otro');
    await rename(join(root, dir, 'skills', 'x', a[0]), join(root, dir, 'respaldo'));
    await writeFiles(join(root, dir), { [`skills/x/${b}`]: 'reemplazo' });
    assert.equal(await candidateDiff(root, SKILL, n), null);
    assert.deepEqual(await applyCandidate(root, SKILL, n, YES), UNSAFE);
    assert.equal(await readFile(join(root, 'skills', 'x', 'SKILL.md'), 'utf8'), 'igual\nviejo\nfin\n');
  }
});

test('R21: un enlace intermedio al propio proyecto tampoco es una carpeta de candidatos', POSIX, async (t) => {
  const root = await project(t);
  const { dir } = await createCandidate(root, SKILL);
  await writeFile(join(root, dir, 'skills', 'x', 'SKILL.md'), 'cambio');
  const base = join(root, '.chalc', 'evals-out');
  await rename(base, join(root, 'otro'));
  await symlink(join(root, 'otro'), base);
  assert.deepEqual(await createCandidate(root, SKILL), UNSAFE);
  assert.equal(await candidateDiff(root, SKILL, 1), null);
  assert.deepEqual(await applyCandidate(root, SKILL, 1, YES), UNSAFE);
  assert.equal(await readFile(join(root, 'skills', 'x', 'SKILL.md'), 'utf8'), 'igual\nviejo\nfin\n');
});

test('R21: rechaza ancestros enlazados en ambos lados y enlaces duros o simbólicos en la propuesta', POSIX, async (t) => {
  const root = await project(t);
  const { dir } = await createCandidate(root, SKILL);
  const cand = join(root, dir);
  for (const base of [root, cand]) {
    const from = join(base, 'skills');
    const to = join(base, 'alias');
    await rename(from, to);
    await symlink(to, from);
    assert.deepEqual(await applyCandidate(root, SKILL, 1, YES), UNSAFE);
    await unlink(from);
    await rename(to, from);
  }
  const extra = join(cand, 'skills', 'x', 'enlace');
  for (const create of [link, symlink]) {
    await create(join(root, 'AGENTS.md'), extra);
    assert.equal(await candidateDiff(root, SKILL, 1), null);
    assert.deepEqual(await applyCandidate(root, SKILL, 1, YES), UNSAFE);
    await unlink(extra);
  }
  await unlink(join(cand, 'skills', 'x', 'SKILL.md'));
  assert.deepEqual(await applyCandidate(root, SKILL, 1, YES), UNSAFE);
});

test('R20, R21: los scripts mantienen el permiso de ejecución y un nombre no portable invalida la propuesta', POSIX, async (t) => {
  const root = await project(t);
  const script = join('skills', 'x', 'util', 'old');
  await chmod(join(root, script), 0o700);
  const { dir } = await createCandidate(root, SKILL);
  assert.equal((await stat(join(root, dir, script))).mode & 0o777, 0o700);
  await writeFile(join(root, dir, script), 'nuevo');
  assert.equal((await applyCandidate(root, SKILL, 1, YES)).ok, true);
  assert.equal((await stat(join(root, script))).mode & 0o777, 0o700);
  await writeFile(join(root, dir, 'skills', 'x', 'a:b'), 'no');
  assert.deepEqual(await applyCandidate(root, SKILL, 1, YES), UNSAFE);
});

test('R20: la comparación conserva el signo, el cero y los datos desconocidos', () => {
  assert.deepEqual(compareRuns({ passRate: 0.75 }, { passRate: 0.25 }), { before: 0.75, after: 0.25, delta: -0.5 });
  assert.deepEqual(compareRuns({ passRate: 0 }, {}), { before: 0, after: null, delta: null });
  assert.deepEqual(compareRuns(undefined, null), { before: null, after: null, delta: null });
  assert.deepEqual(compareRuns({ passRate: '1' }, { passRate: Infinity }), { before: null, after: null, delta: null });
});

test('R20, R21, R27: el CLI distingue errores y escapa controles en el diff', async (t) => {
  const root = await project(t);
  const msg = MESSAGES.en;
  for (const args of [['improve'], ['improve', 'otro'], ['apply', 'x'], ['apply', 'x', '1', '--yes=x'],
    ['apply', 'x', '01', '--yes'], ['apply', 'x', '2'], ['apply', 'x', '2', '--yes'], ['apply', 'otro', '1'],
    ['apply', 'x', '1', '--yes', 'otra'], ['run', FILE, '--candidate', '6', '--yes']]) {
    assert.equal((await cli(root, args)).code, 1);
  }
  await writeFiles(root, { '.claude/commands/x.md': 'mismo id' });
  assert.equal((await cli(root, ['improve', 'x'])).code, 1);
  assert.equal((await cli(root, ['improve', 'skill:x'])).code, 0);
  const args = ['apply', 'skill:x', '1'];
  assert.deepEqual(await cli(root, args), { code: 0, lines: [msg.candidateUnchanged, msg.applyNeedsYes] });
  const target = join(root, '.chalc', 'evals-out', 'candidates', 'skill.x', '1', 'skills', 'x', 'SKILL.md');
  await writeFile(target, 'igual\n\x1b[31m\u202e\nfin\n');
  assert.deepEqual(await cli(root, args), {
    code: 0,
    lines: [`${msg.candidateStatuses.modified} skills/x/SKILL.md`, '-viejo\n+\\x1b[31m\\u202e', msg.applyNeedsYes]
  });
  await unlink(target);
  assert.deepEqual(await cli(root, [...args, '--yes']), { code: 1, lines: [msg.candidateUnsafe] });
});

test('R20: run --candidate conserva la aprobación, aísla with y muestra la última tasa de la misma eval', async (t) => {
  const root = await project(t);
  const tools = await tempDir(t);
  const fake = join(tools, 'fake.cjs');
  await writeFile(fake, [
    "const fs = require('node:fs'), path = require('node:path');",
    "const has = name => fs.existsSync(path.join('skills', 'x', name));",
    "console.log(!has('SKILL.md') ? 'sin' : has('extra') && !has('util/old') ? 'nuevo' : 'viejo');"
  ].join('\n'));
  let calls = 0;
  const assistant = {
    id: 'fake',
    command() { calls += 1; return { file: process.execPath, args: [fake] }; },
    parse(lines) { return { output: lines[0] }; }
  };
  const past = {
    status: 'done', finishedAt: '2026-04-02', target: { kind: 'skill', id: 'x' },
    assistant: 'fake', evalFile: FILE, passRate: 0.25
  };
  const variants = [{}, { finishedAt: '2026-04-01' }, { status: 'cancelled' }, { evalFile: 'otro' },
    { target: { kind: 'mcp', id: 'x' } }, { target: { kind: 'skill', id: 'y' } }, { assistant: 'otro' }];
  for (const [i, variant] of variants.entries()) {
    const run = i === 0 ? past : { ...past, passRate: 0, finishedAt: '2026-04-03', ...variant };
    await writeFiles(root, { [`.chalc/evals-out/runs/prev${i}.json`]: JSON.stringify(run) });
  }
  await writeFiles(root, { [FILE]: JSON.stringify(VALUE) });
  const args = ['run', FILE, '--candidate', '1'];
  const { dir } = await createCandidate(root, SKILL);
  await writeFile(join(root, dir, 'skills', 'x', 'extra'), 'añadido');
  await unlink(join(root, dir, 'skills', 'x', 'util', 'old'));
  const preview = await cli(root, args, assistant);
  assert.equal(preview.code, 0);
  assert.ok(preview.lines.includes(MESSAGES.en.planCandidate(1)));
  assert.ok(preview.lines.includes(MESSAGES.en.planConfirm));
  assert.equal((await cli(root, ['run', FILE, '--candidate', '2', '--yes'], assistant)).code, 1);
  assert.equal(calls, 0);
  const result = await cli(root, [...args, '--yes'], assistant);
  assert.equal(result.code, 0);
  assert.equal(calls, 2);
  const run = (await readPastRuns(root, 'fake')).find((r) => r.candidate === 1);
  assert.deepEqual(run.trials.map((trial) => [trial.variant, trial.output]), [['with', 'nuevo'], ['without', 'sin']]);
  assert.deepEqual(run.comparison, { before: 0.25, after: 1, delta: 0.75 });
  assert.equal(result.lines.at(-1), MESSAGES.en.candidateComparison('25%', '100%', '+75 percentage points'));
  assert.equal(await readFile(join(root, 'skills', 'x', 'util', 'old'), 'utf8'), 'sobra');
  await assert.rejects(stat(join(root, 'skills', 'x', 'extra')), { code: 'ENOENT' });
});

test('R20, R21: un candidato inválido o un original enlazado no disparan la ejecución', POSIX, async (t) => {
  const root = await project(t);
  const assistant = { id: 'fake', command: () => assert.fail('no debe lanzarse') };
  const opts = { root, assistant, item: SKILL, evalFile: FILE, value: VALUE, candidate: 1 };
  assert.deepEqual(await runEval(opts), { id: null, reason: 'unsafe' });
  await createCandidate(root, SKILL);
  await rename(join(root, 'skills'), join(root, 'alias'));
  await symlink(join(root, 'alias'), join(root, 'skills'));
  assert.deepEqual(await runEval(opts), { id: null, reason: 'unsafe' });
});

test('R21: un cambio de mayúsculas nunca borra el archivo que acaba de escribirse', async (t) => {
  const root = await project(t);
  const { dir } = await createCandidate(root, SKILL);
  const rel = join('skills', 'x', 'util');
  const original = join(root, rel, 'old');
  const alias = join(root, rel, 'OLD');
  const same = await stat(alias).then(() => true, () => false);
  await unlink(join(root, dir, rel, 'old'));
  await writeFile(join(root, dir, rel, 'OLD'), 'nuevo');
  const res = await applyCandidate(root, SKILL, 1, YES);
  if (same) {
    assert.deepEqual(res, UNSAFE);
    assert.equal(await readFile(original, 'utf8'), 'sobra');
  } else {
    assert.equal(res.ok, true);
    assert.equal(await readFile(alias, 'utf8'), 'nuevo');
  }
});

test('R20, R21: topes inclusivos de rutas y bytes sin duplicar una misma ubicación', async (t) => {
  const root = await project(t);
  const many = { ...RULES, paths: Array(5000).fill('AGENTS.md') };
  const { dir } = await createCandidate(root, many);
  const path = join(root, dir, 'AGENTS.md');
  await truncate(path, 20 * 1024 * 1024);
  assert.equal((await candidateDiff(root, many, 1))[0].status, 'modified');
  await truncate(path, 20 * 1024 * 1024 + 1);
  assert.equal(await candidateDiff(root, RULES, 1), null);
  assert.deepEqual(await createCandidate(root, { ...RULES, id: 'x'.repeat(4097) }), UNSAFE);
});

test('R21: un fallo al escribir no se comunica como éxito ni borra otros archivos', {
  skip: process.platform === 'win32' || process.getuid?.() === 0
}, async (t) => {
  const root = await project(t);
  const { dir } = await createCandidate(root, SKILL);
  await writeFile(join(root, dir, 'skills', 'x', 'SKILL.md'), 'cambio');
  await unlink(join(root, dir, 'skills', 'x', 'util', 'old'));
  const folder = join(root, 'skills', 'x');
  await chmod(folder, 0o500);
  try {
    assert.deepEqual(await applyCandidate(root, SKILL, 1, YES), UNSAFE);
    assert.equal(await readFile(join(folder, 'util', 'old'), 'utf8'), 'sobra');
  } finally {
    await chmod(folder, 0o700);
  }
  const parent = join(root, '.chalc', 'evals-out', 'candidates', 'skill.x');
  await chmod(parent, 0o500);
  try {
    assert.deepEqual(await createCandidate(root, SKILL), UNSAFE);
  } finally {
    await chmod(parent, 0o700);
  }
});

test('R21: si no se puede leer una subcarpeta, se rechaza toda la propuesta', {
  skip: process.platform === 'win32' || process.getuid?.() === 0
}, async (t) => {
  const root = await project(t);
  const { dir } = await createCandidate(root, SKILL);
  const folder = join(root, 'skills', 'x', 'util');
  await chmod(folder, 0o000);
  try {
    assert.deepEqual(await createCandidate(root, SKILL), UNSAFE);
    assert.equal(await candidateDiff(root, SKILL, 1), null);
    assert.deepEqual(await applyCandidate(root, SKILL, 1, YES), UNSAFE);
  } finally {
    await chmod(folder, 0o700);
  }
  await unlink(join(root, dir, 'skills', 'x', 'util', 'old'));
  await chmod(folder, 0o500);
  try {
    assert.deepEqual(await applyCandidate(root, SKILL, 1, YES), UNSAFE);
  } finally {
    await chmod(folder, 0o700);
  }
});
