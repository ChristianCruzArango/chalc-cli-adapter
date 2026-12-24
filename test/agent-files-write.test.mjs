// Spec 050, bloque C — escribir los agentes sin pisar nada del usuario ni salir del proyecto (R13, R15).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentFile, writeAgentFiles } from '../lib/targetkit/agentfiles.mjs';
import { roleText } from '../lib/targetkit.mjs';
import { loadRoles } from '../lib/roles.mjs';
import { t as text } from '../lib/i18n.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const CATALOG = fileURLToPath(new URL('../catalog', import.meta.url));
const TARGETS = ['codex', 'copilot', 'cursor', 'antigravity'];
const roles = (await loadRoles()).filter((role) => ['revisor', 'desarrollador'].includes(role.id));

// Un proyecto vacío, sus avisos y la escritura de los agentes de `target`.
async function project(t) {
  const base = await tempDir(t, 'chalc-agent-files-');
  const dir = join(base, 'proj');
  const outside = join(base, 'fuera');
  await mkdir(dir);
  await mkdir(outside);
  const warn = t.mock.method(console, 'warn', () => {});
  const write = (target, list = roles) => writeAgentFiles(dir, CATALOG, target, { roles: list, skills: ['clean-code'], specLang: 'es' });
  return { dir, outside, write, warnings: () => warn.mock.calls.map((call) => call.arguments[0]) };
}
const at = (dir, target, id = 'revisor') => join(dir, ...agentFile(target, id).split('/'));
async function put(file, content) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

test('R13: cada rol se escribe con el mismo texto que recibe Claude Code, y volver a equipar da lo mismo', async (t) => {
  const { dir, write, warnings } = await project(t);
  for (const target of TARGETS) {
    assert.deepEqual(await write(target), roles.map((role) => agentFile(target, role.id)));
    for (const role of roles) {
      const content = await readFile(at(dir, target, role.id), 'utf8');
      const instructions = (await roleText(CATALOG, role, { skills: ['clean-code'], specLang: 'es' })).text;
      if (target === 'codex') assert.equal(JSON.parse(/^developer_instructions = (.*)$/m.exec(content)[1]), instructions);
      else assert.ok(content.endsWith(`\n\n${instructions}`), `${target}/${role.id}`);
      await write(target);
      assert.equal(await readFile(at(dir, target, role.id), 'utf8'), content);
    }
  }
  assert.deepEqual(warnings(), []);
});

test('R13: un archivo del usuario sin la marca se deja intacto y se avisa; los demás se escriben', async (t) => {
  for (const mine of ['mío', '', 'No uses la marca chalc:managed en este archivo.\n']) {
    for (const target of TARGETS) {
      const { dir, write, warnings } = await project(t);
      await put(at(dir, target), mine);
      const before = warnings().length;
      assert.deepEqual(await write(target), [agentFile(target, 'desarrollador')], target);
      assert.equal(await readFile(at(dir, target), 'utf8'), mine);
      assert.deepEqual(warnings().slice(before), [`  ! ${text('kitAgentKept', agentFile(target, 'revisor'))}`]);
      t.mock.restoreAll();
    }
  }
});

test('R13: uno con la marca se regenera, también con fin de línea de Windows', async (t) => {
  const { dir, write } = await project(t);
  for (const target of TARGETS) {
    await write(target);
    const fresh = await readFile(at(dir, target), 'utf8');
    const old = fresh.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
    await writeFile(at(dir, target), `${old}\r\nviejo\r\n`);
    assert.equal((await write(target)).length, 2, target);
    assert.equal(await readFile(at(dir, target), 'utf8'), fresh);
  }
});

test('R13: una carpeta en el sitio del archivo, o un archivo en el de la carpeta, se deja y se avisa', async (t) => {
  const { dir, write, warnings } = await project(t);
  await mkdir(at(dir, 'cursor'), { recursive: true });
  assert.deepEqual(await write('cursor'), [agentFile('cursor', 'desarrollador')]);
  await put(join(dir, '.codex', 'agents'), 'mío');
  assert.deepEqual(await write('codex'), []);
  assert.equal(await readFile(join(dir, '.codex', 'agents'), 'utf8'), 'mío');
  assert.deepEqual(warnings(), [agentFile('cursor', 'revisor'), '.codex/agents'].map((path) => `  ! ${text('kitAgentKept', path)}`));
});

test('R13: ninguna carpeta del camino que sea un enlace se sigue; se avisa una sola vez', async (t) => {
  for (const target of TARGETS) {
    const [top, sub] = agentFile(target, 'revisor').split('/');
    for (const linked of [[top], [top, sub]]) {
      const { dir, outside, write, warnings } = await project(t);
      await mkdir(dirname(join(dir, ...linked)), { recursive: true });
      await symlink(outside, join(dir, ...linked), 'junction');
      const before = warnings().length;
      assert.deepEqual(await write(target), []);
      assert.deepEqual(await readdir(outside), [], `${target}: ${linked.join('/')}`);
      assert.deepEqual(warnings().slice(before), [`  ! ${text('kitAgentLink', linked.join('/'))}`]);
      t.mock.restoreAll();
    }
  }
});

test('R13: un archivo que es un enlace no se sigue, aunque su destino lleve la marca o no exista', { skip: process.platform === 'win32' }, async (t) => {
  const { dir, outside, write, warnings } = await project(t);
  const victim = join(outside, 'victima.md');
  await writeFile(victim, '# chalc:managed\n<!-- chalc:managed -->\n');
  for (const target of TARGETS) {
    for (const [id, destination] of [['revisor', victim], ['desarrollador', join(outside, `nuevo-${target}`)]]) {
      await mkdir(dirname(at(dir, target, id)), { recursive: true });
      await symlink(destination, at(dir, target, id));
    }
    assert.deepEqual(await write(target), []);
  }
  assert.equal(await readFile(victim, 'utf8'), '# chalc:managed\n<!-- chalc:managed -->\n');
  assert.deepEqual(await readdir(outside), ['victima.md']);
  assert.equal(warnings().length, TARGETS.length * 2);
});

test('R13: un rol con un id que escapa se rechaza antes de escribir nada', async (t) => {
  const { dir, write } = await project(t);
  await assert.rejects(write('codex', [roles[0], { ...roles[0], id: '../../fuera' }]));
  assert.equal(existsSync(join(dir, '.codex')), false);
});
