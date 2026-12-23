// Spec 049 (paquete de evidencia), B5 — refuerzo donde existe la guarda (R8, R22): quien desarrolla no escribe con las
// herramientas de escritura la evidencia que producen las herramientas de chalc. Un rol ABIERTO escribe en todas
// partes menos en lo que su contrato prohíbe; el archivo de una versión anterior sigue significando lo mismo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { guardEvent } from '../catalog/gate/guard.mjs';
import { SCOPES_REL, scopeVerdict } from '../catalog/gate/lib/guard-scope.mjs';
import { inScope as gateInScope } from '../catalog/gate/lib/pathglob.mjs';
import { inScope } from '../catalog/team/lib/scope.mjs';
import { RULES } from '../catalog/gate/lib/rules.mjs';
import { MESSAGES } from '../catalog/gate/lib/i18n.mjs';
import { closedScopes, loadRoles, openScopes, roleScopes } from '../lib/roles.mjs';
import { emitRoles } from '../lib/rolesemit.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const EVIDENCE = ['.chalc/evidence/**', '.chalc/probe-out/**', '.chalc/design-out/**', '.chalc/gate.state.json', '.chalc/gate.md', '.chalc/tdd.jsonl'];
const SCOPES = { revisor: ['.chalc/review.md'], desarrollador: { forbidden: [...EVIDENCE, 'docs/*.md'] } };
const event = (agent_type, file_path, tool_name = 'Write') => ({ agent_type, tool_name, tool_input: { file_path } });
const deny = (path) => ({ decision: 'deny', rule: RULES.guardRoleForbidden, data: { role: 'desarrollador', path } });

async function repo(t, scopes = SCOPES) {
  const root = join(await tempDir(t, 'chalc-forbidden-'), 'repo');
  await writeFiles(root, { [SCOPES_REL]: JSON.stringify(scopes), '.chalc/gate.json': JSON.stringify({ language: 'es' }) });
  return root;
}

test('R8: el contrato del desarrollador prohíbe la evidencia que producen las herramientas', async () => {
  const role = (await loadRoles()).find((r) => r.id === 'desarrollador');
  for (const path of EVIDENCE) assert.ok(role.forbiddenWrites.includes(path), path);
});

test('R22: un rol cerrado conserva su forma; uno abierto lleva lo que tiene prohibido; sin prohibidos, no sale', async () => {
  const roles = [{ id: 'a' }, { id: 'b', forbiddenWrites: ['src/**'], writes: ['x'] }, { id: 'c', forbiddenWrites: ['**', 'x'], writes: ['y'] }, { id: 'd', forbiddenWrites: [] }];
  assert.deepEqual(openScopes(roles), { b: { forbidden: ['src/**'] } });
  assert.deepEqual(roleScopes(roles), { c: ['y'], b: { forbidden: ['src/**'] } });
  const real = await loadRoles();
  assert.deepEqual(Object.keys(openScopes(real)).sort(), ['desarrollador', 'disenador', 'especificador']);
  // Ningún rol tiene prohibido algo que su contrato le manda escribir con esa misma ruta.
  for (const role of real.filter((r) => openScopes(real)[r.id])) for (const path of role.writes.filter((p) => !p.includes('*'))) assert.equal(inScope(path, role.forbiddenWrites), false, `${role.id}: ${path}`);
  assert.deepEqual({ ...closedScopes(real), ...openScopes(real) }, roleScopes(real));
});

test('R8: el rol abierto no escribe lo prohibido con ninguna herramienta de escritura, y lo demás sí', async (t) => {
  const root = await repo(t);
  for (const tool of ['Write', 'Edit', 'MultiEdit']) assert.deepEqual(await scopeVerdict(event('desarrollador', '.chalc/gate.state.json', tool), { root }), deny('.chalc/gate.state.json'), tool);
  const notebook = { agent_type: 'desarrollador', tool_name: 'NotebookEdit', tool_input: { notebook_path: '.chalc/evidence/a.ipynb' } };
  assert.deepEqual(await scopeVerdict(notebook, { root }), deny('.chalc/evidence/a.ipynb'));
  const no = ['.chalc/evidence/027.json', '.chalc/evidence/a/b.json', '.chalc/probe-out/results.json', '.chalc/design-out/measurements.json', '.chalc/gate.md', '.chalc/tdd.jsonl', 'src/../.chalc/tdd.jsonl', '.CHALC/Tdd.jsonl', 'docs/a.md', join(root, '.chalc', 'gate.md')];
  for (const path of no) assert.deepEqual(await scopeVerdict(event('desarrollador', path), { root }), deny(path), path);
  const yes = ['src/a.js', '.chalc/review.md', '.chalc/evidence.md', '.chalc/gate.md.bak', 'src/.chalc/gate.md', 'docs/a/b.md', '../otro/.chalc/gate.md', join(root, 'src', 'a.js')];
  for (const path of yes) assert.equal(await scopeVerdict(event('desarrollador', path), { root }), null, path);
  assert.equal(await scopeVerdict(event('desarrollador', '.chalc/gate.md', 'Read'), { root }), null);
  assert.equal(await scopeVerdict({ agent_type: 'desarrollador', tool_name: 'Bash', tool_input: { command: 'node .chalc/gate.mjs' } }, { root }), null, 'las herramientas de chalc, por Bash, siguen escribiendo');
});

test('R8: en el worktree de una spec vale la misma lista', async (t) => {
  const root = await repo(t);
  const wt = join(root, '..', 'repo.chalc-wt', '027');
  await writeFiles(root, { '.git/worktrees/027/HEAD': 'x\n' });
  await writeFiles(wt, { '.chalc/gate.mjs': '', '.git': `gitdir: ${join(root, '.git', 'worktrees', '027')}\n` });
  const path = join(wt, '.chalc', 'evidence', '027.json');
  assert.deepEqual(await scopeVerdict(event('desarrollador', path), { root }), deny(path));
  assert.equal(await scopeVerdict(event('desarrollador', join(wt, 'src', 'a.js')), { root }), null);
});

test('R22: con el archivo de una versión anterior, o uno que no se entiende, el rol abierto no se toca', async (t) => {
  const old = await repo(t, { revisor: ['.chalc/review.md'] });
  assert.equal(await scopeVerdict(event('desarrollador', '.chalc/gate.md'), { root: old }), null);
  assert.deepEqual(await scopeVerdict(event('revisor', 'src/a.js'), { root: old }), { decision: 'deny', rule: RULES.guardRoleWrite, data: { role: 'revisor', path: 'src/a.js' } });
  assert.equal(await scopeVerdict(event('revisor', '.chalc/review.md'), { root: old }), null);
  for (const scope of [{}, { forbidden: '.chalc/**' }, { forbidden: null }, { forbidden: [7, null] }, null, 'x']) {
    assert.equal(await scopeVerdict(event('desarrollador', '.chalc/gate.md'), { root: await repo(t, { desarrollador: scope }) }), null, JSON.stringify(scope));
  }
  for (const who of ['__proto__', 'constructor', 'Explore']) assert.equal(await scopeVerdict(event(who, '.chalc/gate.md'), { root: old }), null, who);
});

test('R8: la guarda contesta en el idioma del proyecto y dice quién escribe eso', async (t) => {
  const out = await guardEvent(JSON.stringify(event('desarrollador', '.chalc/gate.md')), { root: await repo(t) });
  assert.deepEqual(out.hookSpecificOutput, { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: MESSAGES.es[RULES.guardRoleForbidden]({ role: 'desarrollador', path: '.chalc/gate.md' }) });
  for (const lang of ['es', 'en']) for (const piece of ['`desarrollador`', '`x`']) assert.ok(MESSAGES[lang][RULES.guardRoleForbidden]({ role: 'desarrollador', path: 'x' }).includes(piece), `${lang} ${piece}`);
});

test('R22: al equipar queda el alcance de los cerrados y de los abiertos', async (t) => {
  const dir = await tempDir(t, 'chalc-forbidden-emit-');
  await emitRoles(dir, { specLang: 'es' });
  assert.deepEqual(JSON.parse(await readFile(join(dir, ...SCOPES_REL.split('/')), 'utf8')), roleScopes(await loadRoles()));
});

test('R8: el equipo y la guarda comparan rutas con la MISMA función', () => {
  assert.equal(inScope, gateInScope);
});
