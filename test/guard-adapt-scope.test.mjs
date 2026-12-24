// Spec 050, bloque D — el alcance de escritura de cada rol, con el formato de cada asistente (R16, R17, R18). La misma
// acción da la misma decisión venga de quien venga, y la guarda que ya corre desde `.claude/` no tropieza con un
// evento de otro. La entrada es un dato no confiable: cada caso malicioso tiene el suyo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { guardAnswer, guardEvent } from '../catalog/gate/guard.mjs';
import { scopeVerdict, SCOPES_REL } from '../catalog/gate/lib/guard-scope.mjs';
import { MESSAGES } from '../catalog/gate/lib/i18n.mjs';
import { RULES } from '../catalog/gate/lib/rules.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const LOG = '.chalc/review.md';
const SCOPES = { revisor: [LOG], desarrollador: { forbidden: ['.chalc/evidence/**', '.chalc/gate.md'] } };
const SILENT = { stdout: '', code: 0 };
const patch = (...lines) => ['*** Begin Patch', ...lines, '*** End Patch'].join('\n');
const update = (path) => [`*** Update File: ${path}`, '@@', '-a', '+b'];

// La misma escritura como la manda cada asistente: el evento y las opciones con las que se llama a la guarda.
const AS = {
  claude: (role, path) => [{ tool_name: 'Edit', tool_input: { file_path: path }, agent_type: role }, {}],
  copilot: (role, path) => [{ tool_name: 'Edit', tool_input: { file_path: path }, agent_type: role, agent_id: '1' }, { from: 'copilot' }],
  codex: (role, path) => [{ tool_name: 'apply_patch', tool_input: { command: patch(...update(path)) }, agent_type: role }, { from: 'codex' }],
  antigravity: (role, path) => [{ toolCall: { id: '1', name: 'edit_file', args: { Path: path } } }, { from: 'antigravity', role }]
};

async function repo(t) {
  const root = join(await tempDir(t, 'chalc-guard-adapt-'), 'repo');
  await writeFiles(root, { [SCOPES_REL]: JSON.stringify(SCOPES), '.chalc/gate.json': JSON.stringify({ language: 'es' }) });
  return root;
}
const ask = (root, [event, options]) => guardAnswer(JSON.stringify(event), { root, ...options });
const reasonOf = ({ stdout }) => { const out = JSON.parse(stdout); return out.reason ?? out.hookSpecificOutput.permissionDecisionReason; };
const roleWrite = (path, role = 'revisor') => MESSAGES.es[RULES.guardRoleWrite]({ role, path });
const codex = (root, lines, role = 'revisor') => ask(root, [{ tool_name: 'apply_patch', tool_input: { command: patch(...lines) }, agent_type: role }, { from: 'codex' }]);

test('R18: la misma acción da la misma decisión y el mismo motivo con el formato de cada asistente', async (t) => {
  const root = await repo(t);
  const outside = join(root, '..', 'fuera.ts');
  const denied = ['src/x.ts', '../fuera.ts', outside, './.chalc/review.md/../../src/x.ts', '.CHALC/Review.md', '.chalc/review.md.js'];
  for (const [name, as] of Object.entries(AS)) {
    for (const path of denied) {
      const answer = await ask(root, as('revisor', path));
      assert.equal(answer.code, 0);
      assert.equal(reasonOf(answer), roleWrite(path), `${name} ${path}`);
    }
    for (const path of [LOG, `./${LOG}`, join(root, '.chalc', 'review.md')]) assert.deepEqual(await ask(root, as('revisor', path)), SILENT, `${name} ${path}`);
    assert.equal(reasonOf(await ask(root, as('desarrollador', '.CHALC/Gate.md'))), MESSAGES.es[RULES.guardRoleForbidden]({ role: 'desarrollador', path: '.CHALC/Gate.md' }), name);
    assert.deepEqual(await ask(root, as('desarrollador', 'src/x.ts')), SILENT, name);
  }
});

test('R17: sin rol, o con uno que no está en los contratos, no se bloquea', async (t) => {
  const root = await repo(t);
  for (const [name, as] of Object.entries(AS)) {
    for (const role of [undefined, '', 'Explore', '__proto__', 'constructor', 'toString', '../revisor']) assert.deepEqual(await ask(root, as(role, 'src/x.ts')), SILENT, `${name} ${role}`);
  }
});

test('R16: un parche que toca lo permitido Y algo más se deniega, y el motivo nombra lo de fuera', async (t) => {
  const root = await repo(t);
  const code = update('src/x.ts');
  const log = update(LOG);
  for (const lines of [[...log, ...code], [...code, ...log], [...log, '*** Add File: src/x.ts', '+1'], [...log, '*** Delete File: src/x.ts']]) {
    assert.equal(reasonOf(await codex(root, lines)), roleWrite('src/x.ts'), lines.join('|'));
  }
  assert.deepEqual(await codex(root, log), SILENT);
});

test('R16: mover un archivo hacia la bitácora, o la bitácora fuera, se deniega', async (t) => {
  const root = await repo(t);
  assert.equal(reasonOf(await codex(root, ['*** Update File: src/x.ts', `*** Move to: ${LOG}`, '@@', '+b'])), roleWrite('src/x.ts'));
  assert.equal(reasonOf(await codex(root, [`*** Update File: ${LOG}`, '*** Move to: src/x.ts', '@@', '+b'])), roleWrite('src/x.ts'));
});

test('R16: con CRLF se deniega igual, y una cabecera dentro del contenido no cuenta', async (t) => {
  const root = await repo(t);
  const crlf = { tool_name: 'apply_patch', tool_input: { command: patch(...update(LOG), ...update('src/x.ts')).replace(/\n/g, '\r\n') }, agent_type: 'revisor' };
  assert.equal(reasonOf(await ask(root, [crlf, { from: 'codex' }])), roleWrite('src/x.ts'));
  assert.deepEqual(await codex(root, [`*** Update File: ${LOG}`, '@@', '+*** Update File: src/x.ts', ' *** Add File: src/y.ts']), SILENT);
});

test('R16: el alcance de una lista de rutas es el de cada una; una lista que no lo es no se juzga', async (t) => {
  const root = await repo(t);
  const event = (file_paths) => ({ tool_name: 'apply_patch', tool_input: { file_paths }, agent_type: 'revisor' });
  assert.deepEqual(await scopeVerdict(event([LOG, 'a', 'b']), { root }), { decision: 'deny', rule: RULES.guardRoleWrite, data: { role: 'revisor', path: 'a' } });
  for (const paths of [[LOG], [], undefined, 'src/x.ts', [7, null]]) assert.equal(await scopeVerdict(event(paths), { root }), null, JSON.stringify(paths));
  // El campo de lista es solo del parche: en una herramienta de Claude Code no significa nada.
  assert.equal(await scopeVerdict({ tool_name: 'Write', tool_input: { file_paths: ['src/x.ts'] }, agent_type: 'revisor' }, { root }), null);
});

test('R16: una ruta con barras invertidas se compara como en Windows', { skip: process.platform !== 'win32' }, async (t) => {
  const root = await repo(t);
  for (const [name, as] of Object.entries(AS)) {
    assert.deepEqual(await ask(root, as('revisor', '.chalc\\review.md')), SILENT, name);
    assert.equal(reasonOf(await ask(root, as('revisor', '.chalc\\..\\src\\x.ts'))), roleWrite('.chalc\\..\\src\\x.ts'), name);
  }
});

test('R19: donde el hook no sabe preguntar, el commit normal pasa (lo miden los hooks de git) y el push se deniega', async (t) => {
  const root = await repo(t);
  const run = (command) => JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: root });
  const answer = (permissionDecision, reason) => ({ stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason: reason } }), code: 0 });
  const push = MESSAGES.es[RULES.guardGitPush]({ command: 'git push' });
  const commit = MESSAGES.es[RULES.guardGitCommit]({ command: 'git commit -m x' });
  for (const from of ['codex', 'copilot']) {
    assert.deepEqual(await guardAnswer(run('git commit -m x'), { root, from }), SILENT, from);
    assert.deepEqual(await guardAnswer(run('git push'), { root, from }), answer('deny', push), from);
    // Lo que ya se denegaba en Claude Code se sigue denegando: saltarse los hooks o forzar el push.
    for (const hard of ['git commit --no-verify -m x', 'git push --force']) assert.equal(JSON.parse((await guardAnswer(run(hard), { root, from })).stdout).hookSpecificOutput.permissionDecision, 'deny', `${from} ${hard}`);
    assert.deepEqual(await guardAnswer(run('ls'), { root, from }), SILENT, from);
  }
  // Claude Code sí pregunta, las dos cosas, como siempre.
  for (const from of ['claude', undefined]) {
    assert.deepEqual(await guardAnswer(run('git commit -m x'), { root, from }), answer('ask', commit), String(from));
    assert.deepEqual(await guardAnswer(run('git push'), { root, from }), answer('ask', push), String(from));
  }
});

test('R17: una entrada ilegible o un asistente desconocido no bloquean', async (t) => {
  const root = await repo(t);
  const [write] = AS.claude('revisor', 'src/x.ts');
  for (const from of [undefined, 'claude', 'codex', 'copilot', 'antigravity']) {
    for (const stdin of ['', '{{{', 'null', '3', '[]', '"x"', '{}', '{"tool_name":7,"tool_input":7}', '{"toolCall":7}']) {
      assert.deepEqual(await guardAnswer(stdin, { root, from, role: 'revisor' }), SILENT, `${from} ${stdin}`);
    }
  }
  for (const from of ['cursor', '', '__proto__', null]) assert.deepEqual(await guardAnswer(JSON.stringify(write), { root, from }), SILENT, String(from));
});

test('R18: la guarda de `.claude/` no bloquea ni falla con un evento que tiene la forma de otro asistente', async (t) => {
  const root = await repo(t);
  const others = [
    { toolName: 'edit', toolArgs: '{"path":"src/x.ts"}', agentType: 'revisor' },
    { toolName: 'bash', toolArgs: { command: 'git push' }, agentType: 'revisor' },
    AS.codex('revisor', 'src/x.ts')[0], AS.antigravity('revisor', 'src/x.ts')[0]
  ];
  for (const event of others) {
    assert.equal(await guardEvent(JSON.stringify(event), { root }), null, JSON.stringify(event));
    assert.deepEqual(await guardAnswer(JSON.stringify(event), { root }), SILENT);
  }
});

test('R16: la guarda no escribe nada en el proyecto', async (t) => {
  const root = await repo(t);
  const before = (await readdir(root, { recursive: true })).sort();
  for (const as of Object.values(AS)) await ask(root, as('revisor', 'src/x.ts'));
  assert.deepEqual((await readdir(root, { recursive: true })).sort(), before);
});
