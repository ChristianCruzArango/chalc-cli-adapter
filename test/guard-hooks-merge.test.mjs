// Spec 050, bloque D — la fusión pura del hook en los archivos de Codex y Antigravity (R16). Lo ajeno no se pisa; lo
// de chalc se reconoce por el comando que lanza; quitar deja lo demás como estaba.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CODEX_HOOKS, guardCommand, roleHookFile, roleHookLine, runsRoleGuard, withCodexHook, withHookLine, withRoleHook, withoutCodexHook, withoutHookLine, withoutRoleHook } from '../lib/guardhooks.mjs';

const CODEX = { type: 'command', command: 'node .chalc/gate/guard.mjs --from codex' };
const GROUP = { matcher: 'Bash|apply_patch', hooks: [CODEX] };
const LINT = { type: 'command', command: 'lint' };
const ROLE = 'node .chalc/gate/guard.mjs --from antigravity --role revisor';
const ENTRY = { PreToolUse: [{ matcher: 'write_file|edit_file', hooks: [{ type: 'command', command: ROLE, timeout: 10 }] }] };
const frozen = (value) => { for (const inner of Object.values(value ?? {})) if (typeof inner === 'object') frozen(inner); return Object.freeze(value); };

test('R16: el comando es fijo, y el rol solo entra si es un identificador simple', () => {
  assert.equal(CODEX_HOOKS, '.codex/hooks.json');
  assert.equal(guardCommand('codex'), CODEX.command);
  assert.equal(guardCommand('antigravity', 'revisor'), ROLE);
  for (const role of ['a b', 'a;rm', '../x', '$(x)', 'A', '-x']) {
    assert.throws(() => guardCommand('antigravity', role), Error, role);
    assert.throws(() => roleHookFile(role), Error, role);
  }
  assert.equal(roleHookFile('revisor'), '.agents/hooks/revisor.json');
  assert.equal(roleHookLine('revisor'), 'hooks: [.agents/hooks/revisor.json]');
});

test('R16: en Codex se añade un grupo al final, sin tocar lo ajeno ni la entrada', () => {
  assert.deepEqual(withCodexHook({}), { settings: { hooks: { PreToolUse: [GROUP] } }, changed: true });
  const user = frozen({ version: 1, hooks: { Stop: [LINT], PreToolUse: [{ matcher: 'Bash', hooks: [LINT] }, null, 7] } });
  const { settings, changed } = withCodexHook(user);
  assert.equal(changed, true);
  assert.deepEqual(settings, { version: 1, hooks: { Stop: [LINT], PreToolUse: [{ matcher: 'Bash', hooks: [LINT] }, null, 7, GROUP] } });
  assert.deepEqual(withCodexHook(settings), { settings, changed: false });
  assert.deepEqual(withoutCodexHook(settings), { settings: user, changed: true });
});

test('R16: el hook de Codex se reconoce por su comando aunque el usuario cambie el grupo; lo que se le parece es ajeno', () => {
  const tuned = { hooks: { PreToolUse: [{ matcher: 'apply_patch', hooks: [LINT, CODEX] }] } };
  assert.deepEqual(withCodexHook(tuned), { settings: tuned, changed: false });
  assert.deepEqual(withoutCodexHook(tuned), { settings: { hooks: { PreToolUse: [{ matcher: 'apply_patch', hooks: [LINT] }] } }, changed: true });
  const alike = { hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: `${CODEX.command} --x` }, { type: 'prompt', command: CODEX.command }, null] }, { hooks: 'x' }, { matcher: 'x' }] } };
  assert.deepEqual(withoutCodexHook(alike), { settings: alike, changed: false });
  assert.equal(withCodexHook(alike).settings.hooks.PreToolUse.length, 4);
});

test('R16: quitar lo único que había deja el objeto vacío; sin nada que quitar, no cambia', () => {
  assert.deepEqual(withoutCodexHook(withCodexHook({}).settings), { settings: {}, changed: true });
  assert.deepEqual(withoutCodexHook({ hooks: { Stop: [], PreToolUse: [GROUP] } }), { settings: { hooks: { Stop: [] } }, changed: true });
  for (const none of [{}, { hooks: {} }, { hooks: { PreToolUse: [] } }]) assert.deepEqual(withoutCodexHook(none), { settings: none, changed: false });
});

test('R16: una forma que no se entiende no se toca', () => {
  for (const odd of [null, undefined, [], 'x', 3, { hooks: [] }, { hooks: 'x' }, { hooks: { PreToolUse: {} } }]) {
    assert.equal(withCodexHook(odd), null, JSON.stringify(odd));
    assert.equal(withoutCodexHook(odd), null, JSON.stringify(odd));
  }
});

test('R16: en Antigravity cada rol lleva su archivo, con su rol en el comando', () => {
  assert.deepEqual(withRoleHook({}, 'revisor'), { settings: { 'chalc-guard': ENTRY }, changed: true });
  const user = frozen({ lint: { Stop: [] } });
  const { settings } = withRoleHook(user, 'revisor');
  assert.deepEqual(settings, { lint: { Stop: [] }, 'chalc-guard': ENTRY });
  assert.deepEqual(withRoleHook(settings, 'revisor'), { settings, changed: false });
  assert.deepEqual(withoutRoleHook(settings, 'revisor'), { settings: user, changed: true });
  assert.deepEqual(withoutRoleHook(user, 'revisor'), { settings: user, changed: false });
});

test('R16: un `chalc-guard` que no lanza la guarda de ESE rol no es de chalc', () => {
  const others = [{}, 'x', null, { PreToolUse: 'x' }, { PreToolUse: [{ hooks: [LINT] }] }, withRoleHook({}, 'analista').settings['chalc-guard']];
  for (const entry of others) {
    const file = { 'chalc-guard': entry };
    assert.equal(withRoleHook(file, 'revisor'), null, JSON.stringify(entry));
    assert.deepEqual(withoutRoleHook(file, 'revisor'), { settings: file, changed: false }, JSON.stringify(entry));
    assert.equal(runsRoleGuard(file, 'revisor'), false);
  }
  assert.equal(runsRoleGuard({ 'chalc-guard': ENTRY }, 'revisor'), true);
  for (const odd of [null, undefined, [], 'x', 3]) {
    assert.equal(withRoleHook(odd, 'revisor'), null);
    assert.equal(withoutRoleHook(odd, 'revisor'), null);
    assert.equal(runsRoleGuard(odd, 'revisor'), false);
  }
});

test('R16: la línea del agente entra al final de su frontmatter y sale sin dejar rastro', () => {
  for (const eol of ['\n', '\r\n']) {
    const agent = ['---', 'name: revisor', '---', '', 'texto', '---', 'más', ''].join(eol);
    const guarded = ['---', 'name: revisor', 'hooks: [.agents/hooks/revisor.json]', '---', '', 'texto', '---', 'más', ''].join(eol);
    assert.equal(withHookLine(agent, 'revisor'), guarded);
    assert.equal(withHookLine(guarded, 'revisor'), guarded);
    assert.equal(withoutHookLine(guarded, 'revisor'), agent);
    assert.equal(withoutHookLine(agent, 'revisor'), agent);
  }
});

test('R16: sin frontmatter, o con unos `hooks` del usuario, el agente no se toca', () => {
  for (const content of ['', 'texto', '---\nname: x\n', 'x\n---\n---\n', '---\nhooks: [mio.json]\n---\n']) {
    assert.equal(withHookLine(content, 'revisor'), null, JSON.stringify(content));
    assert.equal(withoutHookLine(content, 'revisor'), content, JSON.stringify(content));
  }
  const inBody = '---\nname: x\n---\nhooks: [.agents/hooks/revisor.json]\n';
  assert.equal(withoutHookLine(inBody, 'revisor'), inBody, 'en el cuerpo es texto');
});
