// Spec 050, bloque D — la guarda entiende a cada asistente (R16, R17, R19). `guard-adapt.mjs` traduce el evento de
// un asistente a la forma que ya entienden las reglas, y la denegación a la forma que ESE asistente entiende. Puro.
import test from 'node:test';
import assert from 'node:assert/strict';
import { adapterFor } from '../catalog/gate/lib/guard-adapt.mjs';
import { patchPaths } from '../catalog/gate/lib/guard-patch.mjs';
import { WRITE_TOOLS } from '../catalog/gate/lib/guard-scope.mjs';

const patch = (...lines) => ['*** Begin Patch', ...lines, '*** End Patch'].join('\n');
const codexPatch = (command, extra = {}) => ({ tool_name: 'apply_patch', tool_input: { command }, agent_type: 'revisor', cwd: '/x', ...extra });
const agy = (name, args) => ({ toolCall: { id: '1', name, args }, stepIdx: 1, conversationId: 'b', rootConversationId: 'a', hookEventName: 'PreToolUse' });
const claudeDeny = (reason) => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });

test('R17: solo hay adaptador para los asistentes conocidos', () => {
  for (const name of ['claude', 'codex', 'copilot', 'antigravity']) assert.equal(typeof adapterFor(name)?.read, 'function', name);
  for (const name of ['cursor', 'CODEX', '', undefined, null, '__proto__', 'constructor', 'toString']) assert.equal(adapterFor(name), null, String(name));
});

test('R16: el evento de Claude Code y el de Copilot pasan tal cual', () => {
  const event = { tool_name: 'Write', tool_input: { file_path: 'a' }, agent_type: 'revisor', cwd: '/x' };
  for (const name of ['claude', 'copilot']) assert.equal(adapterFor(name).read(event, {}), event, name);
});

test('R16: un parche de Codex se lee como la lista de archivos que toca, con quién lo manda', () => {
  const event = codexPatch(patch('*** Update File: a.md', '@@', '-x', '+y', '*** Add File: src/b.js', '+z'));
  assert.deepEqual(adapterFor('codex').read(event, {}), { tool_name: 'apply_patch', tool_input: { file_paths: ['a.md', 'src/b.js'] }, agent_type: 'revisor', cwd: '/x' });
  const shell = { tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: '/x' };
  assert.equal(adapterFor('codex').read(shell, {}), shell, 'un comando pasa igual que en Claude Code');
});

test('R17: un parche de Codex sin rutas reconocibles no se reconoce', () => {
  for (const command of ['', 'hola', patch(), patch('*** Update File:'), 7, null, undefined, ['*** Update File: a']]) {
    assert.equal(adapterFor('codex').read(codexPatch(command), {}), null, String(command));
  }
  assert.equal(adapterFor('codex').read({ tool_name: 'apply_patch' }, {}), null);
});

test('R16: en Antigravity la escritura lleva la ruta de `args.Path` y el rol que da el comando', () => {
  for (const name of ['write_file', 'edit_file']) {
    assert.deepEqual(adapterFor('antigravity').read(agy(name, { Path: 'src/a.js' }), { role: 'revisor' }), { tool_name: 'Write', tool_input: { file_path: 'src/a.js' }, agent_type: 'revisor' }, name);
  }
  assert.ok(WRITE_TOOLS.includes('Write'));
});

test('R17: en Antigravity, otra herramienta, una ruta que no es texto o la falta de rol no se reconocen', () => {
  const { read } = adapterFor('antigravity');
  for (const event of [agy('run_command', { Path: 'a' }), agy('toString', { Path: 'a' }), agy('write_file', {}), agy('write_file', { Path: 7 }), agy('write_file', { path: 'a' }), agy('write_file', null), { toolCall: null }, {}]) {
    assert.equal(read(event, { role: 'revisor' }), null, JSON.stringify(event));
  }
  for (const role of [undefined, '']) assert.equal(read(agy('write_file', { Path: 'a' }), { role }), null, String(role));
});

test('R17: lo que no es un objeto no se reconoce en ningún asistente', () => {
  for (const name of ['claude', 'codex', 'copilot', 'antigravity']) {
    for (const event of [null, undefined, 3, 'x', [], true]) assert.equal(adapterFor(name).read(event, { role: 'revisor' }), null, `${name} ${JSON.stringify(event)}`);
  }
});

test('R19: cada asistente recibe la denegación en su forma, siempre con código 0', () => {
  for (const name of ['claude', 'codex', 'copilot']) assert.deepEqual(adapterFor(name).deny('no «x»'), { stdout: claudeDeny('no «x»'), code: 0 }, name);
  assert.deepEqual(adapterFor('antigravity').deny('no «x»'), { stdout: '{"decision":"deny","reason":"no «x»"}', code: 0 });
});

test('R19: en Antigravity un código distinto de 0 dejaría pasar: nunca se devuelve, diga lo que diga el motivo', () => {
  for (const reason of ['', 'x', undefined, 'a\nb', '"}']) {
    assert.equal(adapterFor('antigravity').deny(reason).code, 0);
    assert.equal(adapterFor('antigravity').ask(reason).code, 0);
    assert.equal(JSON.parse(adapterFor('antigravity').deny(reason).stdout).decision, 'deny');
  }
});

test('R19: solo Claude Code sabe preguntar; donde «ask» deja pasar, preguntar es denegar', () => {
  assert.deepEqual(JSON.parse(adapterFor('claude').ask('¿?').stdout), { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: '¿?' } });
  assert.equal(adapterFor('claude').ask('¿?').code, 0);
  for (const name of ['codex', 'copilot', 'antigravity']) assert.deepEqual(adapterFor(name).ask('¿?'), adapterFor(name).deny('¿?'), name);
});

// ── el parche de Codex ────────────────────────────────────────────────────────────────────────────

test('R16: del parche salen todas las rutas: las que cambia, añade, borra y adonde mueve', () => {
  const text = patch('*** Update File: a.js', '*** Move to: b/c d.js', '@@ fn()', ' x', '*** Add File: e.js', '+1', '*** Delete File: f.js');
  assert.deepEqual(patchPaths(text), ['a.js', 'b/c d.js', 'e.js', 'f.js']);
  assert.deepEqual(patchPaths(text.replace(/\n/g, '\r\n')), ['a.js', 'b/c d.js', 'e.js', 'f.js'], 'con fin de línea de Windows');
  assert.deepEqual(patchPaths(patch('*** Delete File: f.js', '*** Delete File: f.js')), ['f.js'], 'sin repetir');
});

test('R17: el contenido del parche que parece una cabecera no lo es', () => {
  const text = patch('*** Add File: a.md', '+*** Update File: no1', '*** Update File: b.md', '@@', '-*** Delete File: no2', '+*** Move to: no3', ' *** Update File: no4', 'x *** Add File: no5');
  assert.deepEqual(patchPaths(text), ['a.md', 'b.md']);
});

// Codex tolera espacio delante de una cabecera donde espera una; dentro de un `Update File` ese espacio es contexto.
test('R16: una cabecera sangrada fuera de un «Update File» cuenta: no sirve para esconder un archivo', () => {
  assert.deepEqual(patchPaths(patch('*** Add File: .chalc/review.md', '+x', '  *** Update File: src/x.ts', '@@', '+y')), ['.chalc/review.md', 'src/x.ts']);
  assert.deepEqual(patchPaths(patch('*** Delete File: a', '\t*** Add File: b', '+y')), ['a', 'b']);
  assert.deepEqual(patchPaths(patch('  *** Delete File: a')), ['a']);
});

test('R16: un separador raro dentro de la ruta no esconde la cabecera, y los espacios de delante son de la ruta', () => {
  for (const odd of ['\r', '\u2028', '\u2029']) assert.deepEqual(patchPaths(patch(`*** Add File: src/x${odd}.ts`)), [`src/x${odd}.ts`]);
  assert.deepEqual(patchPaths(patch('*** Add File:  .chalc/review.md  ')), [' .chalc/review.md']);
});
