// Spec 050, bloque E — lo que la prueba real en Antigravity (CLI 1.6.4, 2026-12-24) corrigió (R7, R14, R16, R17):
// - sin `tools:` un agente propio solo lee: ningún rol podía escribir ni correr comandos;
// - la línea `hooks:` del agente se resuelve desde la carpeta DEL AGENTE, no desde la raíz;
// - el comando del hook corre desde la carpeta del archivo de hooks, no desde la raíz.
// Con lo que se emitía, la guarda no llegaba a cargarse.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { cp, mkdir } from 'node:fs/promises';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rootFor } from '../catalog/gate/guard.mjs';
import { SCOPES_REL } from '../catalog/gate/lib/guard-scope.mjs';
import { ROLE_HOOKS_DIR, guardCommand, roleGuardCommand, roleHookFile, roleHookLine, runsRoleGuard, withHookLine, withRoleHook, withoutHookLine, withoutRoleHook } from '../lib/guardhooks.mjs';
import { loadRoles, isClosedRole } from '../lib/roles.mjs';
import { agentFile, renderAgent } from '../lib/targetkit/agentfiles.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const GATE = fileURLToPath(new URL('../catalog/gate', import.meta.url));
const GUARD_REL = '.chalc/gate/guard.mjs';
const LEGACY_LINE = 'hooks: [.agents/hooks/revisor.json]';
const legacyEntry = () => ({ PreToolUse: [{ matcher: 'write_file|edit_file', hooks: [{ type: 'command', command: guardCommand('antigravity', 'revisor'), timeout: 10 }] }] });
const commandOf = (file) => file['chalc-guard'].PreToolUse[0].hooks[0].command;

// ── E1: la línea del agente ──────────────────────────────────────────────────────────────────────

test('R16: la línea `hooks:` nombra el archivo del rol visto desde la carpeta del agente', () => {
  assert.equal(roleHookLine('revisor'), 'hooks: [../hooks/revisor.json]');
  const [, ref] = /^hooks: \[(.+)\]$/.exec(roleHookLine('seguridad'));
  assert.equal(posix.join(posix.dirname(agentFile('antigravity', 'seguridad')), ref), roleHookFile('seguridad'));
});

test('R16: la línea que se emitía antes, que Antigravity no resolvía, se cambia por la buena y se quita igual', () => {
  for (const eol of ['\n', '\r\n']) {
    const old = ['---', 'name: revisor', LEGACY_LINE, '---', '', 'texto', ''].join(eol);
    const good = old.replace(LEGACY_LINE, roleHookLine('revisor'));
    assert.equal(withHookLine(old, 'revisor'), good);
    assert.equal(withHookLine(good, 'revisor'), good);
    assert.equal(withoutHookLine(old, 'revisor'), withoutHookLine(good, 'revisor'));
    assert.equal(withoutHookLine(old, 'revisor').includes('hooks:'), false);
  }
  // La de otro rol, o la misma en el cuerpo, no es la suya.
  const other = `---\nname: x\n${LEGACY_LINE}\n---\n`;
  assert.equal(withHookLine(other, 'analista'), null);
  assert.equal(withoutHookLine(other, 'analista'), other);
  const inBody = `---\nname: x\n---\n${LEGACY_LINE}\n`;
  assert.equal(withoutHookLine(inBody, 'revisor'), inBody);
});

// ── E2: el comando del hook y la raíz ────────────────────────────────────────────────────────────

test('R16: el comando del hook llega a la guarda desde la carpeta de los hooks, con su rol', () => {
  assert.equal(roleGuardCommand('revisor'), 'node ../../.chalc/gate/guard.mjs --from antigravity --role revisor');
  const [, script] = roleGuardCommand('revisor').split(' ');
  assert.equal(posix.join(ROLE_HOOKS_DIR, script), GUARD_REL);
  assert.equal(commandOf(withRoleHook({}, 'revisor').settings), roleGuardCommand('revisor'));
  for (const bad of ['a b', 'a;b', '../x', '', 'a"b']) assert.throws(() => roleGuardCommand(bad), Error, bad);
});

test('R16: un archivo con el comando de antes, que no encontraba la guarda, se actualiza y se quita como propio', () => {
  const old = { lint: { Stop: [] }, 'chalc-guard': legacyEntry() };
  assert.equal(runsRoleGuard(old, 'revisor'), false, 'el de antes no protege: no cuenta como guarda puesta');
  const { settings, changed } = withRoleHook(old, 'revisor');
  assert.equal(changed, true);
  assert.equal(commandOf(settings), roleGuardCommand('revisor'));
  assert.deepEqual(settings.lint, { Stop: [] });
  assert.equal(runsRoleGuard(settings, 'revisor'), true);
  assert.deepEqual(withoutRoleHook(old, 'revisor'), { settings: { lint: { Stop: [] } }, changed: true });
  // El de antes de OTRO rol, o uno ajeno con ese nombre, sigue sin ser suyo.
  assert.equal(withRoleHook(old, 'analista'), null);
  assert.deepEqual(withoutRoleHook(old, 'analista'), { settings: old, changed: false });
});

test('R17: la raíz es el proyecto donde está instalada la guarda, no la carpeta desde la que corre el hook', () => {
  const root = resolve('proyecto');
  const script = join(root, '.chalc', 'gate', 'guard.mjs');
  const cwd = join(root, '.agents', 'hooks');
  for (const from of ['antigravity', 'codex', 'copilot']) assert.equal(rootFor(from, { env: {}, cwd, script }), root, from);
  // Otro asistente puede heredar la variable de una sesión de Claude Code que lo lanzó: no es su proyecto.
  assert.equal(rootFor('antigravity', { env: { CLAUDE_PROJECT_DIR: resolve('otro') }, cwd, script }), root);
  // Fuera de un proyecto equipado (el catálogo, una copia suelta) no hay de dónde deducirla: la carpeta actual.
  for (const loose of [join(root, 'catalog', 'gate', 'guard.mjs'), join(root, '.chalc', 'otra', 'guard.mjs'), join(root, 'gate', 'guard.mjs'), '']) {
    assert.equal(rootFor('antigravity', { env: {}, cwd, script: loose }), cwd, loose);
  }
  // Claude Code no cambia: su variable y, sin ella, la carpeta actual.
  assert.equal(rootFor('claude', { env: { CLAUDE_PROJECT_DIR: root }, cwd, script }), root);
  assert.equal(rootFor('claude', { env: {}, cwd, script }), cwd);
});

function run(cwd, command, event) {
  const [, ...args] = command.split(' ');
  return new Promise((done) => {
    const child = spawn(process.execPath, args, { cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: '' }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.on('close', (code) => done({ code, out }));
    child.stdin.end(JSON.stringify(event));
  });
}

// El evento tal como lo mandó Antigravity en la prueba real: ruta absoluta, y `cwd` del agente en la raíz.
const agyEvent = (root, name, args) => ({ hookEventName: 'PreToolUse', cwd: root, workspacePaths: [root], toolCall: { id: '1', name, args } });

test('R16: el hook tal como se emite, lanzado desde su carpeta, deniega lo ajeno y deja pasar lo propio', async (t) => {
  const made = join(await tempDir(t, 'chalc-agy-real-'), 'repo');
  await writeFiles(made, { [SCOPES_REL]: '{"revisor":[".chalc/review.md"]}', '.chalc/gate.json': '{"language":"es"}' });
  await cp(GATE, join(made, '.chalc', 'gate'), { recursive: true });
  await mkdir(join(made, ...ROLE_HOOKS_DIR.split('/').filter(Boolean)), { recursive: true });
  // La misma forma de ruta en los dos lados: la que el sistema da por canónica.
  const root = realpathSync.native(made);
  const hooksDir = join(root, ...ROLE_HOOKS_DIR.split('/').filter(Boolean));
  const command = commandOf(withRoleHook({}, 'revisor').settings);

  const denied = await run(hooksDir, command, agyEvent(root, 'write_file', { Path: join(root, 'src', 'x.ts'), Content: 'hola' }));
  assert.equal(denied.code, 0);
  const answer = JSON.parse(denied.out);
  assert.equal(answer.decision, 'deny');
  assert.ok(answer.reason.includes('revisor'), answer.reason);

  const own = await run(hooksDir, command, agyEvent(root, 'write_file', { Path: join(root, '.chalc', 'review.md'), Content: 'x\n', Append: true }));
  assert.deepEqual(own, { code: 0, out: '' });
  const shell = await run(hooksDir, command, agyEvent(root, 'run_command', { CommandLine: 'ls src', WaitMsBeforeAsync: 5000 }));
  assert.deepEqual(shell, { code: 0, out: '' });
});

// ── E3: las herramientas del agente ──────────────────────────────────────────────────────────────

const agent = (role) => renderAgent('antigravity', { role, description: 'd', text: 'texto\n', model: '', code: 'es' });
const toolsLine = (content) => content.split('\n').slice(1, content.split('\n').indexOf('---', 1)).find((line) => line.startsWith('tools:'));
const ANTIGRAVITY = ['read_file', 'write_file', 'edit_file', 'run_command', 'manage_task', 'invoke_subagent'];

test('R14: el agente de Antigravity declara las herramientas de su contrato, con los nombres de Antigravity', () => {
  const reviewer = { id: 'revisor', tools: ['Read', 'Grep', 'Glob', 'Bash', 'Write'], writes: ['.chalc/review.md'], forbiddenWrites: ['**'] };
  assert.equal(toolsLine(agent(reviewer)), 'tools: [read_file, run_command, manage_task, write_file]');
  const worker = { id: 'desarrollador', tools: ['Read', 'Grep', 'Glob', 'Bash', 'Write', 'Edit'], writes: ['**'], forbiddenWrites: [] };
  assert.equal(toolsLine(agent(worker)), 'tools: [read_file, run_command, manage_task, write_file, edit_file]');
});

test('R7: quien coordina sin escribir nada puede lanzar a los demás roles', () => {
  const leader = { id: 'lider', tools: ['Read', 'Grep', 'Glob', 'Bash'], writes: [], forbiddenWrites: ['**'] };
  assert.equal(toolsLine(agent(leader)), 'tools: [read_file, run_command, manage_task, invoke_subagent]');
});

test('R14: lo que no tiene equivalente no se inventa, y sin herramientas no hay línea', () => {
  const odd = { id: 'raro', tools: ['WebFetch', 'constructor', '__proto__', 'toString', 'Read', 7, null], writes: ['x'], forbiddenWrites: [] };
  assert.equal(toolsLine(agent(odd)), 'tools: [read_file]');
  for (const tools of [undefined, [], ['WebFetch']]) assert.equal(toolsLine(agent({ id: 'raro', tools, writes: ['x'] })), undefined);
});

test('R14: en el catálogo, todo rol lleva sus herramientas y quien solo revisa o coordina no edita', async () => {
  for (const role of await loadRoles()) {
    const names = /^tools: \[(.+)\]$/.exec(toolsLine(agent(role)) || '')?.[1].split(', ') || [];
    assert.ok(names.includes('read_file') && names.includes('run_command'), role.id);
    assert.deepEqual(names.filter((name) => !ANTIGRAVITY.includes(name)), [], role.id);
    assert.equal(names.includes('edit_file'), !isClosedRole(role), role.id);
    assert.equal(names.includes('invoke_subagent'), !(role.writes || []).length, role.id);
  }
});
