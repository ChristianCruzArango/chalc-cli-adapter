// Spec 044, revisión final. R7, R11, R12, R17 y R26–R28 fuera de los casos del test congelado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../catalog/evals/evals.mjs';
import { runCaseChecks } from '../catalog/evals/lib/casechecks.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';
import { renderEvalsCommand } from '../lib/targetkit/evalscommand.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const FILE = 'evals/x/test.eval.json';
const first = { name: 'uno', prompt: 'p', checks: [{ id: 't', kind: 'file-exists', path: 'TASK.md' }] };
const value = { name: 'x', type: 'regression', target: 'skill:x', cases: [first] };

async function session(root, ...args) {
  const lines = [];
  const code = await main({ cwd: root, argv: ['node', 'evals.mjs', 'session', ...args], write: line => lines.push(line) });
  assert.equal(code, 0, lines.join('\n'));
  return lines;
}

test('R12, R27: preparar muestra solo sus comandos, en orden y escapados, sin crear la salida', async t => {
  const root = await tempDir(t);
  const out = join(await tempDir(t), 'out');
  const setup = { commands: ['echo uno\x1b[2J', 'echo dos\nnode --version'] };
  const checks = [{ id: 'cmd', kind: 'command', run: 'echo tres' }];
  await writeFiles(root, { [FILE]: JSON.stringify({ ...value, setup, cases: [{ ...first, checks }] }) });
  const lines = await session(root, 'prepare', FILE, '--out', out);
  assert.deepEqual(lines, ['echo uno\\x1b[2J', 'echo dos\\x0anode --version', MESSAGES.en.sessionNeedsYes]);
  assert.equal(existsSync(out), false);
});

test('R12: el CLI entrega hasta el último comando y el aviso al redirigir una lista grande', async t => {
  const root = await tempDir(t);
  const out = join(await tempDir(t), 'out');
  const setup = { commands: ['echo ' + 'a'.repeat(800000), 'echo final'] };
  await writeFiles(root, { [FILE]: JSON.stringify({ ...value, setup }) });
  const cli = fileURLToPath(new URL('../catalog/evals/evals.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [cli, 'session', 'prepare', FILE, '--out', out],
    { cwd: root, encoding: 'utf8', timeout: 30000 });
  assert.equal(run.status, 0, run.stderr);
  assert.ok(run.stdout.endsWith('echo final\n' + MESSAGES.en.sessionNeedsYes + '\n'));
  assert.equal(existsSync(out), false);
});

test('R12: importar el módulo desde otro script no interpreta sus argumentos como aprobación', async t => {
  const root = await tempDir(t);
  const out = join(await tempDir(t), 'out');
  const cli = new URL('../catalog/evals/evals.mjs', import.meta.url);
  const script = 'evals.mjs.wrapper.mjs';
  await writeFiles(root, {
    [script]: 'import ' + JSON.stringify(cli.href) + ';\n',
    [FILE]: JSON.stringify({ ...value, setup: { commands: ['node --version'] } })
  });
  const run = spawnSync(process.execPath, [script, 'session', 'prepare', FILE, '--out', out, '--yes'],
    { cwd: root, encoding: 'utf8', timeout: 30000 });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, '');
  assert.equal(existsSync(out), false);
});

test('R11, R12, R27: preparar sin setup y puntuar con comandos en casos posteriores son decisiones independientes', async t => {
  const root = await tempDir(t);
  const dir = await tempDir(t);
  const cases = [first, ...['echo a\u202e', 'echo b\r'].map((run, i) => ({
    name: 'otro' + i, prompt: 'p', checks: [...first.checks, { id: 'cmd', kind: 'command', run }]
  }))];
  await writeFiles(root, { [FILE]: JSON.stringify({ ...value, cases }) });
  await session(root, 'prepare', FILE, '--out', dir);
  assert.ok(existsSync(join(dir, 'otro1', 'TASK.md')));
  const lines = await session(root, 'score', FILE, '--dir', dir);
  assert.deepEqual(lines, ['echo a\\u202e', 'echo b\\x0d', MESSAGES.en.sessionNeedsYes]);
  // Una ruta llamada --yes no es una autorización.
  assert.deepEqual(await session(root, 'score', FILE, '--dir', '--yes'), lines);
  assert.equal(existsSync(join(root, '.chalc', 'evals-out')), false);
});

test('R11, R12: una lista vacía permite preparar y los comandos de preparación no bloquean score', async t => {
  const root = await tempDir(t);
  const dir = await tempDir(t);
  await writeFiles(root, { [FILE]: JSON.stringify({ ...value, setup: { commands: [] } }) });
  await session(root, 'prepare', FILE, '--out', dir);
  assert.ok(existsSync(join(dir, 'uno', 'TASK.md')));
  await writeFiles(root, { [FILE]: JSON.stringify({ ...value, setup: { commands: ['node --version'] } }) });
  await session(root, 'score', FILE, '--dir', dir);
  assert.ok(existsSync(join(root, '.chalc', 'evals-out', 'runs')));
});

test('R7, R17: el plazo de regex cubre archivo, respuesta y salida de comando y permite continuar', async t => {
  const dir = await tempDir(t);
  const output = 'a'.repeat(40) + '!';
  const pattern = '^(a+)+$';
  await writeFiles(dir, { 'input.txt': output, 'print.cjs': "process.stdout.write(require('node:fs').readFileSync('input.txt'))" });
  const checks = [
    { id: 'f', kind: 'file-matches', path: 'input.txt', pattern },
    { id: 'o', kind: 'output-matches', pattern },
    { id: 'c', kind: 'command', run: 'node print.cjs', output: pattern },
    { id: 'ok', kind: 'output-matches', pattern: '!$' },
    { id: 'no', kind: 'command', run: 'node print.cjs', output: '^b' }
  ];
  const results = await runCaseChecks({ dir, trajectory: { output }, checks });
  assert.deepEqual(results.map(r => [r.status, r.detail]), [
    ['env-error', 'regex-timeout'], ['env-error', 'regex-timeout'], ['env-error', 'regex-timeout'],
    ['pass', ''], ['fail', 'output']
  ]);
});

test('R7, R13: entre dos regex se atiende una cancelación pendiente al vencer la primera', async () => {
  const controller = new AbortController();
  const check = { id: 'a', kind: 'output-matches', pattern: '^(a+)+$' };
  setImmediate(() => controller.abort());
  const results = await runCaseChecks({
    trajectory: { output: 'a'.repeat(40) + '!' }, signal: controller.signal, checks: [check, { ...check, id: 'b' }]
  });
  assert.deepEqual(results.map(r => [r.id, r.detail]), [['a', 'regex-timeout']]);
});

test('R7, R17: un error del motor distinto del plazo no se registra como regex-timeout', async t => {
  const original = RegExp.prototype.test;
  t.mock.method(RegExp.prototype, 'test', function (text) {
    if (text === 'fallo del motor') throw new RangeError();
    return original.call(this, text);
  });
  const checks = [{ id: 'r', kind: 'output-matches', pattern: 'motor' }];
  const [result] = await runCaseChecks({ trajectory: { output: 'fallo del motor' }, checks });
  assert.equal(result.status, 'env-error');
  assert.equal(result.detail, 'regex');
});

for (const [lang, file] of [['es', 'README.es.md'], ['en', 'README.md']]) {
  test('R12, R26–R28: ayuda y guías de sesión con aprobación por fase (' + lang + ')', async () => {
    const { sessionNeedsYes, usage } = MESSAGES[lang];
    assert.match(sessionNeedsYes, /--yes/);
    const guide = renderEvalsCommand('codex', lang).content;
    const readme = await readFile(new URL('../' + file, import.meta.url), 'utf8');
    for (const phase of ['prepare', 'score']) {
      assert.ok(usage.split(' | ').some(part => part.startsWith('session ' + phase) && part.includes('[--yes]')));
      for (const text of [guide, readme]) assert.ok(text.includes('node .chalc/evals.mjs session ' + phase));
    }
    for (const text of [guide, readme]) assert.match(text, /setup\.commands[\s\S]*?--yes/);
    assert.doesNotMatch(guide, /`node \.chalc\/evals\.mjs session [^`\n]*--yes/);
  });
}
