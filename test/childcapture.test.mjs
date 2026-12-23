// R3 — capturar la salida de un proceso hijo con tope de tiempo y sin credenciales. Se inyecta un spawn falso,
// salvo en los dos casos que comprueban un proceso real (node, sin red).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { envValue } from './helpers/envkey.mjs';
import { captureOutput } from '../lib/childcapture.mjs';
import { MAX_CHILD_OUTPUT, portable } from '../lib/proc.mjs';

const STEP = { command: 'npm', args: ['audit', '--json'] };
function fake(act) {
  const calls = [];
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough() });
  const spawnFn = (...args) => { calls.push(args); setImmediate(() => act(child)); return child; };
  return { spawnFn, calls, child };
}

test('R3: devuelve el código y la salida entera, con los caracteres partidos entre trozos', async () => {
  const bytes = Buffer.from('{"a":"ñ"}');
  const { spawnFn } = fake((child) => {
    child.stdout.write(bytes.subarray(0, 7));
    child.stdout.write(bytes.subarray(7));
    setImmediate(() => child.emit('close', 1));
  });
  assert.deepEqual(await captureOutput(STEP, { cwd: '.', timeoutMs: 60000, spawnFn }), { code: 1, stdout: '{"a":"ñ"}' });
});

test('R3: se lanza sin shell, en el proyecto y sin credenciales', async () => {
  const { spawnFn, calls } = fake((child) => child.emit('close', 0));
  process.env.CHALC_API_KEY = 'sk-x';
  try { await captureOutput(STEP, { cwd: 'proyecto', timeoutMs: 60000, spawnFn }); } finally { delete process.env.CHALC_API_KEY; }
  const [command, args, options] = calls[0];
  const expected = portable(STEP.command, STEP.args);
  assert.deepEqual([command, args], [expected[0], expected[1]]);
  assert.equal(options.cwd, 'proyecto');
  assert.equal(options.shell, undefined);
  assert.equal(options.windowsHide, true);
  assert.equal(options.detached, process.platform !== 'win32');
  assert.deepEqual(options.stdio, ['ignore', 'pipe', 'ignore']);
  assert.equal(envValue(options.env, 'CHALC_API_KEY'), undefined);
  assert.ok(envValue(options.env, 'PATH'));
});

test('R3: si el programa no existe, no hay salida y no lanza', async () => {
  const { spawnFn } = fake((child) => child.emit('error', new Error('ENOENT')));
  assert.deepEqual(await captureOutput(STEP, { cwd: '.', timeoutMs: 60000, spawnFn }), { code: -1, stdout: '' });
});

test('R3: una salida desbocada se corta y no cuenta', async () => {
  const { spawnFn, child } = fake((it) => it.stdout.write('x'.repeat(MAX_CHILD_OUTPUT + 1)));
  assert.deepEqual(await captureOutput(STEP, { cwd: '.', timeoutMs: 60000, spawnFn }), { code: -1, stdout: '' });
  assert.equal(child.stdout.destroyed, true);
});

test('R3: al pasar el tope de tiempo se mata el proceso y no cuenta lo que dijo', async (t) => {
  const dir = await tempDir(t, 'chalc-capture-');
  const script = join(dir, 'lento.mjs');
  await writeFile(script, 'process.stdout.write("{}"); setInterval(() => {}, 1000);\n');
  let child;
  const { spawn } = await import('node:child_process');
  const spawnFn = (...args) => { child = spawn(...args); return child; };
  const closed = () => new Promise((res) => (child.exitCode !== null || child.signalCode !== null ? res() : child.once('exit', res)));
  assert.deepEqual(await captureOutput({ command: 'node', args: [script] }, { cwd: dir, timeoutMs: 300, spawnFn }), { code: -1, stdout: '' });
  await closed();
  assert.ok(child.exitCode !== null || child.signalCode !== null);
});

test('R3: un proceso real entrega su salida', async (t) => {
  const dir = await tempDir(t, 'chalc-capture-');
  assert.deepEqual(await captureOutput({ command: 'node', args: ['--version'] }, { cwd: dir, timeoutMs: 60000 }).then((r) => [r.code, r.stdout.trim().startsWith('v')]), [0, true]);
});
