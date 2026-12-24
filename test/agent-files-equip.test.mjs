// Spec 050, bloque C — equipar de verdad cada asistente: sus agentes con modelo (R7), el aviso de los niveles sin
// modelo (R8) y que lo que ya se emitía no cambia (R15).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { modelsNotice } from '../lib/commands/equip.mjs';
import { agentFile } from '../lib/targetkit/agentfiles.mjs';
import { chalcBlock, writeRole } from '../lib/targetkit.mjs';
import { TARGET_LAYOUT } from '../lib/targetfiles.mjs';
import { loadRoles } from '../lib/roles.mjs';
import { DICT, t as text } from '../lib/i18n.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const CATALOG = fileURLToPath(new URL('../catalog', import.meta.url));
const TARGETS = ['codex', 'copilot', 'cursor', 'antigravity'];
const roles = await loadRoles();

async function projectWith(t, team) {
  const dir = await tempDir(t, 'chalc-agent-equip-');
  if (team) {
    await mkdir(join(dir, '.chalc'));
    await writeFile(join(dir, '.chalc', 'team.json'), JSON.stringify(team));
  }
  return dir;
}
const options = (projectPath, over = {}) => ({
  projectPath, CATALOG, skills: ['clean-code'], mcps: [{ id: 'fs', description: 'd', server: { command: 'npx' } }],
  methods: [], stacks: [], architecture: null, specLang: 'es', roles, dryRun: false, ...over
});
async function apply(target, dir, over) {
  const mod = await import(new URL(`../targets/${target}.mjs`, import.meta.url).href);
  return mod.apply(options(dir, over));
}
// { ruta con '/': contenido } de todo lo que hay en `dir`, salvo la fecha del manifiesto.
async function tree(dir) {
  const found = {};
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath ?? entry.path, entry.name);
    found[relative(dir, file).split(sep).join('/')] = (await readFile(file, 'utf8')).replace(/"generatedAt": ".*"/, '');
  }
  return found;
}
const modelOf = (content) => /^model\s*[:=]\s*(.*)$/m.exec(content.split('\ndeveloper_instructions')[0])?.[1];

test('R7: cada rol se escribe como agente del asistente con el modelo de su nivel', async (t) => {
  for (const target of TARGETS) {
    const dir = await projectWith(t, { models: { alto: 'de-claude', [target]: { alto: 'grande', medio: 'mediano' } } });
    await apply(target, dir);
    for (const role of roles) {
      const content = await readFile(join(dir, ...agentFile(target, role.id).split('/')), 'utf8');
      assert.equal(modelOf(content)?.replace(/"/g, ''), role.id === 'desarrollador' ? 'mediano' : 'grande', `${target}/${role.id}`);
    }
  }
});

test('R8: sin modelo declarado, o con uno que no es un identificador, no se escribe ninguno', async (t) => {
  for (const target of ['codex', 'copilot', 'cursor']) {
    for (const team of [null, { models: { alto: 'de-claude', [target]: { alto: 'x"\ntools = "y', medio: 'inherit' } } }]) {
      const dir = await projectWith(t, team);
      await apply(target, dir);
      for (const role of roles) assert.equal(modelOf(await readFile(join(dir, ...agentFile(target, role.id).split('/')), 'utf8')), undefined, `${target}/${role.id}`);
    }
  }
});

test('R8: al equipar se dice una vez qué niveles heredan el modelo de la sesión y dónde se declaran', async (t) => {
  const log = t.mock.method(console, 'log', () => {});
  const said = async (target, team, list = roles) => {
    log.mock.resetCalls();
    await modelsNotice(await projectWith(t, team), list, target);
    return log.mock.calls.map((call) => call.arguments[0]);
  };
  const codex = await said('codex', null);
  assert.equal(codex.length, 1);
  assert.ok(codex[0].includes(text('modelsInherited', 'codex', 'economico, medio, alto')));
  assert.ok((await said('cursor', { models: { cursor: { alto: 'x' } } }))[0].includes(text('modelsInherited', 'cursor', 'economico, medio')));
  for (const quiet of [await said('claude', null), await said('antigravity', null), await said('codex', null, []), await said('otro', null),
    await said('codex', { models: { codex: { economico: 'a', medio: 'b', alto: 'c' } } })]) assert.deepEqual(quiet, []);
  for (const code of ['es', 'en']) {
    const message = DICT[code].modelsInherited('codex', 'medio');
    for (const piece of ['medio', 'models.codex', '.chalc/team.json']) assert.ok(message.includes(piece), `${code}: ${piece}`);
  }
});

test('R8: equipar por el camino real avisa una sola vez', async (t) => {
  const { equipForSpec } = await import(new URL('../lib/commands/equip.mjs', import.meta.url).href);
  const dir = await projectWith(t);
  await writeFile(join(dir, 'package.json'), '{"name":"x"}');
  const log = t.mock.method(console, 'log', () => {});
  await equipForSpec(dir, 'lite', 'codex', { specLang: 'es' });
  const said = log.mock.calls.filter((call) => String(call.arguments[0]).includes('models.codex'));
  assert.equal(said.length, 1);
  assert.ok(existsSync(join(dir, '.codex', 'agents', 'revisor.toml')));
});

test('R13: el plan anuncia cada agente, y en seco no se escribe', async (t) => {
  for (const target of TARGETS) {
    const dir = await projectWith(t);
    const { plan } = await apply(target, dir, { dryRun: true });
    assert.deepEqual(plan.filter((line) => line.startsWith('agent')), roles.map((role) => `agent     ${agentFile(target, role.id)}`), target);
    assert.deepEqual(await readdir(dir), []);
  }
});

test('R15: lo que ya se emitía para cada asistente sale igual; solo se añaden los agentes', async (t) => {
  for (const target of TARGETS) {
    const dir = await projectWith(t);
    const bare = await projectWith(t);
    await apply(target, dir);
    await apply(target, bare, { roles: [] });
    const [full, before] = [await tree(dir), await tree(bare)];
    const agents = roles.map((role) => agentFile(target, role.id));
    assert.deepEqual(Object.keys(full).sort(), [...Object.keys(before), ...agents].sort(), target);
    for (const file of Object.keys(before).filter((name) => name !== 'AGENTS.md')) assert.equal(full[file], before[file], `${target}: ${file}`);
    const block = await chalcBlock(CATALOG, { ...options(dir), skillsDir: TARGET_LAYOUT[target].skillsDir.join('/') });
    assert.equal(full['AGENTS.md'], `${block}\n`, target);
  }
});

test('R15: Claude Code sigue recibiendo solo lo suyo, con el mismo archivo por rol', async (t) => {
  const dir = await projectWith(t);
  await apply('claude', dir);
  const files = await tree(dir);
  for (const role of roles) {
    const file = await writeRole(dir, CATALOG, role, { skills: ['clean-code'], specLang: 'es' });
    assert.equal(files[`.claude/agents/${role.id}.md`], await readFile(file, 'utf8'));
  }
  for (const folder of ['.codex/', '.cursor/', '.agents/', '.github/']) assert.equal(Object.keys(files).some((file) => file.startsWith(folder)), false, folder);
});

test('R15: un proyecto ya equipado sin agentes los recibe al re-equipar y conserva lo del usuario', async (t) => {
  for (const target of TARGETS) {
    const dir = await projectWith(t);
    await writeFile(join(dir, 'AGENTS.md'), '# Mis reglas\n');
    await apply(target, dir, { roles: [] });
    await apply(target, dir);
    assert.ok((await readFile(join(dir, 'AGENTS.md'), 'utf8')).startsWith('# Mis reglas\n'), target);
    assert.ok(existsSync(join(dir, ...agentFile(target, 'revisor').split('/'))), target);
  }
});
