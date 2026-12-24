// Spec 050, bloque D — la guarda como proceso, con `--from` y `--role` (R16–R19). Lo que ve el asistente: la salida
// estándar y el código. Nunca sale con otro que 0: en unos asistentes bloquearía por error y en otros dejaría pasar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { guardOptions } from '../catalog/gate/guard.mjs';
import { MAX_STDIN, readStdin } from '../catalog/gate/lib/stdin.mjs';
import { SCOPES_REL } from '../catalog/gate/lib/guard-scope.mjs';
import { MESSAGES } from '../catalog/gate/lib/i18n.mjs';
import { RULES } from '../catalog/gate/lib/rules.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const GUARD = fileURLToPath(new URL('../catalog/gate/guard.mjs', import.meta.url));
const REASON = MESSAGES.es[RULES.guardRoleWrite]({ role: 'revisor', path: 'src/x.ts' });

async function repo(t, name = 'repo') {
  const root = join(await tempDir(t, 'chalc-guard-proc-'), name);
  await writeFiles(root, { [SCOPES_REL]: '{"revisor":[".chalc/review.md"]}', '.chalc/gate.json': '{"language":"es"}' });
  return root;
}

function run(root, args, event, projectDir = '') {
  return new Promise((done) => {
    const child = spawn(process.execPath, [GUARD, ...args], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('close', (code) => done({ code, out, err }));
    child.stdin.end(typeof event === 'string' ? event : JSON.stringify(event));
  });
}
const codexWrite = { tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Add File: src/x.ts\n+1\n*** End Patch' }, agent_type: 'revisor' };
const agyWrite = { toolCall: { name: 'write_file', args: { Path: 'src/x.ts' } } };

test('R16: las opciones de la línea de comandos', () => {
  assert.deepEqual(guardOptions([]), { from: 'claude', role: '' });
  assert.deepEqual(guardOptions(['--from', 'antigravity', '--role', 'revisor']), { from: 'antigravity', role: 'revisor' });
  assert.deepEqual(guardOptions(['--role', 'lider', '--from', 'codex']), { from: 'codex', role: 'lider' });
  assert.deepEqual(guardOptions(['--from']), { from: '', role: '' }, 'un --from sin valor no es Claude Code: no se sabe quién llama');
});

test('R16, R19: como proceso deniega en la forma de cada asistente y sale con 0', async (t) => {
  const root = await repo(t);
  const codex = await run(root, ['--from', 'codex'], codexWrite);
  assert.deepEqual(codex, { code: 0, err: '', out: JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: REASON } }) });
  assert.deepEqual(await run(root, ['--from', 'antigravity', '--role', 'revisor'], agyWrite), { code: 0, err: '', out: JSON.stringify({ decision: 'deny', reason: REASON }) });
});

test('R17: como proceso calla y sale con 0 ante lo que no reconoce', async (t) => {
  const root = await repo(t);
  const cases = [[['--from', 'cursor'], codexWrite], [['--from'], codexWrite], [['--from', 'codex'], '{{{'], [['--from', 'antigravity'], agyWrite], [[], agyWrite], [[], codexWrite]];
  for (const [args, event] of cases) assert.deepEqual(await run(root, args, event), { code: 0, out: '', err: '' }, args.join(' '));
});

// Codex lanzado desde una sesión de Claude Code hereda su entorno: esa raíz no es la suya.
test('R16: fuera de Claude Code la raíz es la carpeta del hook, no `CLAUDE_PROJECT_DIR`', async (t) => {
  const root = await repo(t);
  const other = await tempDir(t, 'chalc-guard-otro-');
  assert.equal(JSON.parse((await run(root, ['--from', 'codex'], codexWrite, other)).out).hookSpecificOutput.permissionDecision, 'deny');
  const claude = { tool_name: 'Write', tool_input: { file_path: 'src/x.ts' }, agent_type: 'revisor' };
  assert.equal((await run(root, [], claude, other)).out, '', 'en Claude Code manda la variable, como siempre');
  assert.equal(JSON.parse((await run(other, [], claude, root)).out).hookSpecificOutput.permissionDecision, 'deny');
});

test('R17: una entrada gigante se lee entera pero cuenta como vacía', async () => {
  assert.equal(MAX_STDIN, 64 * 1024 * 1024);
  assert.equal(await readStdin(Readable.from(['abc', 'de']), 5), 'abcde');
  let read = 0;
  const chunks = function* chunks() { for (const chunk of ['abc', 'def', 'g']) { read += 1; yield chunk; } };
  assert.equal(await readStdin(Readable.from(chunks()), 5), '');
  assert.equal(read, 3, 'quien escribe no se encuentra la tubería cerrada');
});
