// R3 — con la guarda activa, un rol que solo revisa no puede escribir fuera de su bitácora.
//
// `forbiddenWrites: ["**"]` era una convención: el rol tiene `Write` para `.chalc/review.md` y nada le impedía
// usarla en otro archivo. Claude Code manda `agent_type` en los eventos de un subagente, así que la guarda
// (`PreToolUse`) sabe quién escribe y compara la ruta con el contrato. Lo que se escribe por Bash sigue siendo
// detección (la evidencia del portón), no prevención.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { guardEvent } from '../catalog/gate/guard.mjs';
import { SCOPES_REL, WRITE_TOOLS, scopeVerdict } from '../catalog/gate/lib/guard-scope.mjs';
import { GUARDED_TOOLS } from '../catalog/gate/lib/guard-rules.mjs';
import { RULES } from '../catalog/gate/lib/rules.mjs';
import { MESSAGES } from '../catalog/gate/lib/i18n.mjs';
import { integrityProblems } from '../catalog/gate/lib/integrity.mjs';
import { emitRoles } from '../lib/rolesemit.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { closedScopes, loadRoles, roleScopes } from '../lib/roles.mjs';
import { withGuard, withoutGuard, GUARD_COMMAND, GUARD_MATCHER } from '../lib/guardsettings.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const ALLOW = null;
const SCOPES = { revisor: ['.chalc/review.md'], lider: [] };
const deny = (role, path) => ({ decision: 'deny', rule: RULES.guardRoleWrite, data: { role, path } });
const event = (agent_type, file_path, tool_name = 'Write') => ({ agent_type, tool_name, tool_input: { file_path, content: 'x' } });

async function repo(t, files = {}) {
  const base = await tempDir(t, 'chalc-scope-');
  const root = join(base, 'repo');
  await writeFiles(root, { [SCOPES_REL]: JSON.stringify(SCOPES), '.chalc/gate.json': JSON.stringify({ language: 'es' }), ...files });
  return { base, root };
}

test('R3: the closed roles are the ones whose contract forbids everything else, with what they may write', async () => {
  const roles = await loadRoles();
  assert.deepEqual(closedScopes(roles), {
    analista: ['.chalc/review.md'], lider: [], seguridad: ['.chalc/review.md'], revisor: ['.chalc/review.md'], endurecedor: ['.chalc/review.md']
  });
  assert.deepEqual(closedScopes([{ id: 'a' }, { id: 'b', forbiddenWrites: ['src/**'], writes: ['x'] }, { id: 'c', forbiddenWrites: ['**'] }]), { c: [] });
  // La guarda compara rutas exactas: un comodín en un rol cerrado no se entendería.
  assert.equal(Object.values(closedScopes(roles)).flat().some((path) => path.includes('*')), false);
});

test('R3: equipping leaves the scopes next to the guard, covered by the integrity manifest', async (t) => {
  const dir = await tempDir(t, 'chalc-scope-emit-');
  assert.ok((await emitRoles(dir, { specLang: 'es' })).written.includes(SCOPES_REL));
  assert.deepEqual(JSON.parse(await readFile(join(dir, ...SCOPES_REL.split('/')), 'utf8')), roleScopes(await loadRoles()));

  const full = await tempDir(t, 'chalc-scope-equip-');
  await writeFiles(full, { 'package.json': '{"name":"x"}' });
  await equipForSpec(full, 'lite', 'claude', { specLang: 'es' });
  assert.deepEqual(await integrityProblems(full), []);
  await equipForSpec(full, 'lite', 'claude', { specLang: 'es' });
  assert.deepEqual(await integrityProblems(full), [], 'y al volver a equipar');
  await writeFiles(full, { [SCOPES_REL]: '{}' });
  assert.deepEqual(await integrityProblems(full), [{ file: SCOPES_REL, reason: 'altered' }]);
});

test('R3: a review role writes its log and nothing else, with any writing tool', async (t) => {
  const { root } = await repo(t);
  const log = join(root, '.chalc', 'review.md');
  const code = join(root, 'src', 'a.js');
  assert.deepEqual(WRITE_TOOLS, ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
  for (const tool of ['Write', 'Edit', 'MultiEdit']) {
    assert.equal(await scopeVerdict(event('revisor', log, tool), { root }), ALLOW, tool);
    assert.deepEqual(await scopeVerdict(event('revisor', code, tool), { root }), deny('revisor', code), tool);
  }
  const notebook = { agent_type: 'revisor', tool_name: 'NotebookEdit', tool_input: { notebook_path: code } };
  assert.deepEqual(await scopeVerdict(notebook, { root }), deny('revisor', code));
  assert.deepEqual(await scopeVerdict(event('lider', log), { root }), deny('lider', log));
});

test('R3: a relative path counts from the root, and `..` or a look-alike does not get through', async (t) => {
  const { root } = await repo(t);
  assert.equal(await scopeVerdict(event('revisor', '.chalc/review.md'), { root }), ALLOW);
  for (const path of ['.chalc/../src/a.js', 'src/.chalc/review.md', '.chalc/review.md.js', '.chalc/gate.json', '../otro/.chalc/review.md']) {
    assert.deepEqual(await scopeVerdict(event('revisor', path), { root }), deny('revisor', path), path);
  }
});

test('R3: in the worktree of a spec, outside the root, its own log is allowed and its code is not', async (t) => {
  const { base, root } = await repo(t);
  const wt = join(base, 'repo.chalc-wt', '027');
  await writeFiles(root, { '.git/worktrees/027/HEAD': 'ref: refs/heads/chalc/027\n' });
  await writeFiles(wt, { '.chalc/gate.mjs': '', '.git': `gitdir: ${join(root, '.git', 'worktrees', '027')}\n` });
  assert.equal(await scopeVerdict(event('revisor', join(wt, '.chalc', 'review.md')), { root }), ALLOW);
  const code = join(wt, 'src', 'a.js');
  assert.deepEqual(await scopeVerdict(event('revisor', code), { root }), deny('revisor', code));
  const nested = join(wt, 'src', '.chalc', 'review.md');
  assert.deepEqual(await scopeVerdict(event('revisor', nested), { root }), deny('revisor', nested));
});

test('R3: the log of ANOTHER equipped repo on disk is not this role\'s to write', async (t) => {
  const { base, root } = await repo(t);
  await writeFiles(root, { '.git/HEAD': 'ref: refs/heads/main\n' });
  const cases = {
    'sin-git': {},
    'repo-propio': { '.git/HEAD': 'ref: refs/heads/main\n' },
    'worktree-ajeno': { '.git': `gitdir: ${join(base, 'otro', '.git', 'worktrees', 'x')}\n` },
    'git-ilegible': { '.git': 'no es un enlace\n' }
  };
  await writeFiles(join(base, 'otro'), { '.git/worktrees/x/HEAD': 'x\n' });
  for (const [name, files] of Object.entries(cases)) {
    const other = join(base, name);
    await writeFiles(other, { '.chalc/gate.mjs': '', ...files });
    const log = join(other, '.chalc', 'review.md');
    assert.deepEqual(await scopeVerdict(event('revisor', log), { root }), deny('revisor', log), name);
  }
});

test('R3: whoever is not a closed role, and whatever does not write, is not this rule\'s business', async (t) => {
  const { root } = await repo(t);
  const code = join(root, 'src', 'a.js');
  for (const who of [undefined, 'desarrollador', 'Explore', 'toString', '', 7]) assert.equal(await scopeVerdict(event(who, code), { root }), ALLOW, String(who));
  assert.equal(await scopeVerdict(event('revisor', code, 'Read'), { root }), ALLOW);
  assert.equal(await scopeVerdict(event('revisor', undefined), { root }), ALLOW);
  assert.equal(await scopeVerdict({ agent_type: 'revisor', tool_name: 'Write' }, { root }), ALLOW);
  for (const nothing of [null, undefined, 3]) assert.equal(await scopeVerdict(nothing, { root }), ALLOW);
});

test('R3: without scopes, or with a file that cannot be read as such, the guard stays silent', async (t) => {
  for (const content of [null, '{ roto', '[]', 'null', '{"revisor":"x"}']) {
    const { root } = await repo(t, { [SCOPES_REL]: content ?? '' });
    assert.equal(await scopeVerdict(event('revisor', 'src/a.js'), { root }), ALLOW, String(content));
  }
  assert.equal(await scopeVerdict(event('revisor', 'src/a.js'), { root: await tempDir(t, 'chalc-scope-none-') }), ALLOW);
});

test('R3: the guard answers the hook with a deny that names the role and the file, in the project language', async (t) => {
  const { root } = await repo(t);
  const out = await guardEvent(JSON.stringify(event('revisor', 'src/a.js')), { root });
  assert.deepEqual(out, { hookSpecificOutput: {
    hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: MESSAGES.es[RULES.guardRoleWrite]({ role: 'revisor', path: 'src/a.js' })
  } });
  for (const lang of ['es', 'en']) {
    const text = MESSAGES[lang][RULES.guardRoleWrite]({ role: 'revisor', path: 'src/a.js' });
    for (const piece of ['`revisor`', '`src/a.js`', '.chalc/review.md']) assert.ok(text.includes(piece), `${lang}: ${piece}`);
  }
  assert.equal(await guardEvent(JSON.stringify(event('revisor', '.chalc/review.md')), { root }), null);
  const push = await guardEvent(JSON.stringify({ agent_type: 'revisor', tool_name: 'Bash', tool_input: { command: 'git push' } }), { root });
  assert.equal(push.hookSpecificOutput.permissionDecision, 'ask', 'las demás reglas siguen valiendo para un rol');
});

// La guarda que ya estaba instalada no escuchaba las herramientas de escritura.
const hook = { type: 'command', command: GUARD_COMMAND };
const OLD = 'Bash|Read|Grep|Glob|NotebookRead';

test('R3: the hook listens to the writing tools, and enabling it again upgrades the matcher of a previous version', () => {
  for (const tool of WRITE_TOOLS) assert.ok(GUARDED_TOOLS.includes(tool) && GUARD_MATCHER.split('|').includes(tool), tool);
  const lint = { type: 'command', command: 'lint' };
  const before = withGuard({}).settings;
  before.hooks.PreToolUse = [{ matcher: 'Write', hooks: [lint] }, { matcher: OLD, hooks: [lint, hook] }];
  const { settings, changed } = withGuard(before);
  assert.equal(changed, true);
  assert.deepEqual(settings.hooks.PreToolUse, [{ matcher: 'Write', hooks: [lint] }, { matcher: GUARD_MATCHER, hooks: [lint, hook] }]);
  assert.deepEqual(withGuard(settings), { settings, changed: false });
});

test('R3: with the current guard already there, the group of a previous version is not left behind twice', () => {
  const current = { matcher: GUARD_MATCHER, hooks: [hook] };
  const both = withGuard({ hooks: { PreToolUse: [{ matcher: OLD, hooks: [hook] }, current] } }).settings;
  assert.deepEqual(both.hooks.PreToolUse, [current]);
});

test('R3: removing the guard also removes the one of a previous version', () => {
  assert.deepEqual(withoutGuard({ hooks: { PreToolUse: [{ matcher: OLD, hooks: [hook] }] } }), { settings: {}, changed: true });
  const other = { hooks: { PreToolUse: [{ matcher: OLD, hooks: [{ type: 'command', command: 'lint' }] }] } };
  assert.deepEqual(withoutGuard(other), { settings: other, changed: false });
});
