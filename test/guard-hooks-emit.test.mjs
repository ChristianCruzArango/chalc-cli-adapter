// Spec 050, bloque D — la guarda de Codex y Antigravity en disco (R16). Solo se escribe donde se entiende lo que hay,
// nunca a través de un enlace, y quitarla borra lo que chalc creó.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { disableHooks, enableHooks, HOOK_TARGETS } from '../lib/guardtargets.mjs';
import { CODEX_HOOKS, roleHookFile, roleHookLine, withCodexHook, withRoleHook } from '../lib/guardhooks.mjs';
import { disableGuard, enableGuard } from '../lib/guardemit.mjs';
import { agentFile, writeAgentFiles } from '../lib/targetkit/agentfiles.mjs';
import { closedScopes, loadRoles } from '../lib/roles.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const CATALOG = fileURLToPath(new URL('../catalog', import.meta.url));
const roles = await loadRoles();
const CLOSED = Object.keys(closedScopes(roles));
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const at = (dir, rel) => join(dir, ...rel.split('/'));
const read = (dir, rel) => readFile(at(dir, rel), 'utf8');
async function put(dir, rel, content) {
  await mkdir(dirname(at(dir, rel)), { recursive: true });
  await writeFile(at(dir, rel), content);
}
const project = (t) => tempDir(t, 'chalc-guard-hooks-');
const equipAgents = (dir) => writeAgentFiles(dir, CATALOG, 'antigravity', { roles, skills: [], specLang: 'es' });
const codex = (status, file = CODEX_HOOKS) => ({ status, file, kept: status === 'invalid' ? [file] : [] });
const agy = (status, kept = []) => ({ status, file: '.agents/hooks/', kept });

test('R16: los asistentes con archivo de hooks propio', () => {
  assert.deepEqual(HOOK_TARGETS, ['codex', 'antigravity']);
});

test('R16: en Codex se crea el archivo, no se repite, y quitarla lo borra; el .gitignore no se toca', async (t) => {
  const dir = await project(t);
  assert.deepEqual(await disableHooks(dir, 'codex'), codex('absent'));
  assert.deepEqual(await enableHooks(dir, 'codex'), codex('added'));
  assert.equal(await read(dir, CODEX_HOOKS), json(withCodexHook({}).settings));
  assert.deepEqual(await enableHooks(dir, 'codex'), codex('unchanged'));
  assert.equal(existsSync(join(dir, '.gitignore')), false);
  assert.deepEqual(await disableHooks(dir, 'codex', { dryRun: true }), codex('removed'));
  assert.equal(existsSync(at(dir, CODEX_HOOKS)), true, 'en dry-run no se borra');
  assert.deepEqual(await disableHooks(dir, 'codex'), codex('removed'));
  assert.equal(existsSync(at(dir, CODEX_HOOKS)), false);
});

test('R16: lo que el usuario tenía en el archivo de Codex vuelve a quedar como estaba', async (t) => {
  const dir = await project(t);
  const mine = json({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'lint' }] }] } });
  await put(dir, CODEX_HOOKS, mine);
  await enableHooks(dir, 'codex');
  assert.equal(JSON.parse(await read(dir, CODEX_HOOKS)).hooks.PreToolUse.length, 1);
  await disableHooks(dir, 'codex');
  assert.equal(await read(dir, CODEX_HOOKS), mine);
});

test('R16: un archivo ilegible, una carpeta en su lugar o un archivo en el de la carpeta no se tocan', async (t) => {
  for (const content of ['{ roto', '[]', '', 'null', '{"hooks":[]}']) {
    const dir = await project(t);
    await put(dir, CODEX_HOOKS, content);
    for (const act of [enableHooks, disableHooks]) assert.deepEqual(await act(dir, 'codex'), codex('invalid'), content);
    assert.equal(await read(dir, CODEX_HOOKS), content);
  }
  const folder = await project(t);
  await mkdir(at(folder, CODEX_HOOKS), { recursive: true });
  const file = await project(t);
  await writeFile(join(file, '.codex'), 'x');
  for (const dir of [folder, file]) for (const act of [enableHooks, disableHooks]) assert.deepEqual(await act(dir, 'codex'), codex('invalid'));
  assert.equal(await readFile(join(file, '.codex'), 'utf8'), 'x');
});

test('R16: no se escribe a través de un enlace en el lugar del archivo', { skip: process.platform === 'win32' }, async (t) => {
  const dir = await project(t);
  const outside = join(await project(t), 'fuera.json');
  await writeFile(outside, '{}');
  await mkdir(join(dir, '.codex'));
  for (const target of [outside, join(dirname(outside), 'no-existe.json')]) {
    await symlink(target, at(dir, CODEX_HOOKS));
    for (const act of [enableHooks, disableHooks]) assert.deepEqual(await act(dir, 'codex'), codex('invalid'));
    await rm(at(dir, CODEX_HOOKS));
  }
  assert.deepEqual(await readdir(dirname(outside)), ['fuera.json']);
  assert.equal(await readFile(outside, 'utf8'), '{}');
});

test('R16: ni a través de una carpeta enlazada, exista o no el archivo al otro lado; tampoco en `.claude/`', async (t) => {
  for (const content of [null, '{}']) {
    const dir = await project(t);
    const outside = await project(t);
    for (const [folder, name] of [['.codex', 'hooks.json'], ['.claude', 'settings.local.json']]) {
      await symlink(outside, join(dir, folder), 'junction');
      if (content) await writeFile(join(outside, name), content);
    }
    const before = (await readdir(outside)).sort();
    for (const act of [enableHooks, disableHooks]) assert.deepEqual(await act(dir, 'codex'), codex('invalid'));
    for (const act of [enableGuard, disableGuard]) assert.equal(await act(dir), 'invalid');
    assert.deepEqual((await readdir(outside)).sort(), before);
    for (const name of before) assert.equal(await readFile(join(outside, name), 'utf8'), '{}');
    await rm(join(dir, '.codex'));
    await rm(join(dir, '.claude'));
  }
});

test('R16: en Antigravity cada rol cerrado lleva su hook y su agente lo nombra; los abiertos no', async (t) => {
  const dir = await project(t);
  await equipAgents(dir);
  const fresh = await read(dir, agentFile('antigravity', 'revisor'));
  assert.deepEqual(await disableHooks(dir, 'antigravity'), agy('absent'));
  assert.deepEqual(await enableHooks(dir, 'antigravity'), agy('added'));
  assert.deepEqual((await readdir(join(dir, '.agents', 'hooks'))).sort(), CLOSED.map((id) => `${id}.json`).sort());
  for (const role of roles) {
    const lines = (await read(dir, agentFile('antigravity', role.id))).split('\n');
    assert.equal(lines.includes(roleHookLine(role.id)), CLOSED.includes(role.id), role.id);
  }
  assert.equal(await read(dir, roleHookFile('revisor')), json(withRoleHook({}, 'revisor').settings));
  assert.deepEqual(await enableHooks(dir, 'antigravity'), agy('unchanged'));

  // Volver a equipar sin `--guard` no desconecta la guarda.
  const guarded = await read(dir, agentFile('antigravity', 'revisor'));
  await equipAgents(dir);
  assert.equal(await read(dir, agentFile('antigravity', 'revisor')), guarded);

  assert.deepEqual(await disableHooks(dir, 'antigravity', { dryRun: true }), agy('removed'));
  assert.equal(await read(dir, agentFile('antigravity', 'revisor')), guarded);
  assert.deepEqual(await disableHooks(dir, 'antigravity'), agy('removed'));
  assert.deepEqual(await readdir(join(dir, '.agents', 'hooks')), []);
  assert.equal(await read(dir, agentFile('antigravity', 'revisor')), fresh);
});

test('R16: un agente que falta o que es del usuario, o un hook ilegible, se deja y se dice cuál; los demás se activan', async (t) => {
  const dir = await project(t);
  await equipAgents(dir);
  const mine = '---\nname: revisor\n---\nmío\n';
  await writeFile(at(dir, agentFile('antigravity', 'revisor')), mine);
  await rm(at(dir, agentFile('antigravity', 'lider')));
  await put(dir, roleHookFile('analista'), '{ roto');
  const guardedByUser = (await read(dir, agentFile('antigravity', 'seguridad'))).replace('---\n', '---\nhooks: [mio.json]\n');
  await writeFile(at(dir, agentFile('antigravity', 'seguridad')), guardedByUser);
  const kept = [agentFile('antigravity', 'revisor'), agentFile('antigravity', 'lider'), roleHookFile('analista'), agentFile('antigravity', 'seguridad')];
  const { status, kept: found } = await enableHooks(dir, 'antigravity');
  assert.equal(status, 'added');
  assert.deepEqual([...found].sort(), kept.sort());
  assert.deepEqual((await readdir(join(dir, '.agents', 'hooks'))).sort(), ['analista.json', 'endurecedor.json']);
  assert.equal(await read(dir, agentFile('antigravity', 'revisor')), mine);
  assert.equal(await read(dir, agentFile('antigravity', 'seguridad')), guardedByUser);
  assert.deepEqual(await disableHooks(dir, 'antigravity'), agy('removed', [roleHookFile('analista')]));
  assert.equal(await read(dir, roleHookFile('analista')), '{ roto');
});

// Mirar el agente antes que sus carpetas daba ENOTDIR y tumbaba `--no-guard` en un proyecto ajeno a Antigravity.
test('R16: con un archivo en el sitio de `.agents` ni activar ni quitar fallan, y no se toca', async (t) => {
  const dir = await project(t);
  await writeFile(join(dir, '.agents'), 'x');
  assert.deepEqual(await enableHooks(dir, 'antigravity'), agy('invalid', CLOSED.map((id) => agentFile('antigravity', id))));
  assert.deepEqual(await disableHooks(dir, 'antigravity'), agy('invalid', CLOSED.map(roleHookFile)));
  assert.equal(await readFile(join(dir, '.agents'), 'utf8'), 'x');
});

test('R16: sin ningún agente de chalc no se activa nada en Antigravity', async (t) => {
  const dir = await project(t);
  assert.deepEqual(await enableHooks(dir, 'antigravity'), agy('invalid', CLOSED.map((id) => agentFile('antigravity', id))));
  assert.deepEqual(await readdir(dir), []);
});
