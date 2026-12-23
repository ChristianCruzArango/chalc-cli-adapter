// R2 — el nivel de un rol llega a Claude Code como `model:` en su frontmatter.
//
// `team.json` ya decía el nivel (`alto`, `medio`…), pero el subagente nativo corría con el modelo de la sesión.
// El mapeo nivel → modelo vive en `catalog/team/lib/config.mjs` (valores por defecto) y el usuario lo cambia en
// `models` de `.chalc/team.json`; vacío o `inherit` = no se escribe `model:`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MODELS, TIERS, modelFor } from '../catalog/team/lib/config.mjs';
import { loadRoles } from '../lib/roles.mjs';
import { roleLines, writeRole } from '../lib/targetkit.mjs';
import { emitTeamConfig } from '../lib/teamconfig.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { raisedModel } from '../catalog/team/lib/dispatch.mjs';
import { TEXT } from '../catalog/team/lib/i18n.mjs';
import { appendEvent } from '../catalog/team/lib/ledger.mjs';
import { specFiles, team, writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const CATALOG = fileURLToPath(new URL('../catalog', import.meta.url));
const roleOf = async (id) => (await loadRoles()).find((role) => role.id === id);

async function withTeam(t, team) {
  const dir = await tempDir(t, 'chalc-model-');
  if (team !== undefined) {
    await mkdir(join(dir, '.chalc'), { recursive: true });
    await writeFile(join(dir, '.chalc', 'team.json'), typeof team === 'string' ? team : JSON.stringify(team), 'utf8');
  }
  return dir;
}
// Las líneas del frontmatter de `id` recién escrito en `dir`.
async function frontOf(dir, id) {
  const file = await writeRole(dir, CATALOG, await roleOf(id), { specLang: 'es' });
  const lines = (await readFile(file, 'utf8')).split('\n');
  return lines.slice(1, lines.indexOf('---', 1));
}
const modelLine = async (dir, id) => (await frontOf(dir, id)).filter((line) => line.startsWith('model:'));

test('R2: every tier has a default model, in one place', () => {
  assert.deepEqual(DEFAULT_MODELS, { economico: 'haiku', medio: 'sonnet', alto: 'opus' });
  assert.deepEqual(Object.keys(DEFAULT_MODELS), [...TIERS]);
  assert.ok(Object.isFrozen(DEFAULT_MODELS));
});

test('R2: the model of a role comes from its tier; what the user sets wins; empty or inherit turns it off', () => {
  const cases = [
    [{}, 'desarrollador', 'sonnet'], [{}, 'revisor', 'opus'], [null, 'revisor', 'opus'],
    [{ roles: { revisor: { tier: 'economico' } } }, 'revisor', 'haiku'],
    [{ models: { alto: ' claude-opus-5-6 ' } }, 'revisor', 'claude-opus-5-6'],
    [{ models: { alto: 'x' } }, 'desarrollador', 'sonnet'],
    [{ models: { alto: '' } }, 'revisor', ''], [{ models: { alto: '  ' } }, 'revisor', ''],
    [{ models: { alto: 'inherit' } }, 'revisor', ''], [{ models: { alto: ' inherit ' } }, 'revisor', ''],
    [{ models: { alto: 7 } }, 'revisor', 'opus'], [{ models: { alto: null } }, 'revisor', 'opus'], [{ models: null }, 'revisor', 'opus']
  ];
  for (const [raw, role, model] of cases) assert.equal(modelFor(raw, role), model, JSON.stringify([raw, role]));
});

test('R2: a given tier wins over the one configured for the role', () => {
  assert.equal(modelFor({}, 'desarrollador', 'alto'), 'opus');
  assert.equal(modelFor({ models: { alto: 'inherit' } }, 'desarrollador', 'alto'), '');
});

test('R2: without team.json the Claude Code agent carries the default model of its tier, after the tools', async (t) => {
  const dir = await withTeam(t);
  const front = await frontOf(dir, 'desarrollador');
  assert.deepEqual(front.map((line) => line.split(':')[0]), ['name', 'description', 'tools', 'model']);
  assert.equal(front.at(-1), 'model: sonnet');
  for (const role of (await loadRoles()).filter((r) => r.id !== 'desarrollador')) assert.deepEqual(await modelLine(dir, role.id), ['model: opus'], role.id);
});

test('R2: team.json changes the model or turns it off; a broken one falls back to the defaults', async (t) => {
  assert.deepEqual(await modelLine(await withTeam(t, { models: { alto: 'claude-opus-5-6' } }), 'revisor'), ['model: claude-opus-5-6']);
  for (const off of ['', 'inherit']) {
    const front = await frontOf(await withTeam(t, { models: { alto: off } }), 'revisor');
    assert.deepEqual(front.map((line) => line.split(':')[0]), ['name', 'description', 'tools'], off);
  }
  assert.deepEqual(await modelLine(await withTeam(t, '{ roto'), 'revisor'), ['model: opus']);
});

test('R2: a model that YAML would misread is quoted, and cannot add lines to the frontmatter', async (t) => {
  const front = await frontOf(await withTeam(t, { models: { alto: 'x: y\ntools: Edit' } }), 'revisor');
  assert.equal(front.length, 4);
  assert.equal(front.at(-1), 'model: "x: y\\ntools: Edit"');
});

test('R2: a new team.json shows the mapping; equipping again keeps the user\'s one and applies it', async (t) => {
  const dir = await withTeam(t);
  await emitTeamConfig(dir);
  const file = join(dir, '.chalc', 'team.json');
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).models, { ...DEFAULT_MODELS });

  const mine = { models: { alto: 'inherit', medio: 'haiku' } };
  await writeFile(file, JSON.stringify(mine), 'utf8');
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'x' }), 'utf8');
  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });
  const agent = (id) => readFile(join(dir, '.claude', 'agents', `${id}.md`), 'utf8');
  assert.match(await agent('desarrollador'), /^model: haiku$/m);
  assert.doesNotMatch((await agent('revisor')).split('---')[1], /^model:/m);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), mine);
});

test('R2: the other assistants receive no model', async () => {
  const lines = await roleLines(CATALOG, await roleOf('revisor'), { specLang: 'es' });
  assert.equal(lines.some((line) => /^model:/m.test(line)), false);
});

// El archivo del rol fija el modelo del nivel CONFIGURADO. Si la spec se relanza con el nivel siguiente, quien
// despacha tiene que decirlo o el relanzamiento correría con el mismo modelo que ya falló.
test('R2: a relaunch with a higher tier names its model, only for a native launcher with a Claude Code agent', async (t) => {
  const root = await tempDir(t, 'chalc-model-raised-');
  const launch = { launcher: 'nativo', tier: 'alto' };
  assert.equal(raisedModel(root, {}, 'desarrollador', launch), '', 'sin agente de Claude Code');
  await writeFiles(root, { '.claude/agents/desarrollador.md': 'x' });
  assert.equal(raisedModel(root, {}, 'desarrollador', launch), 'opus');
  assert.equal(raisedModel(root, { models: { alto: 'inherit' } }, 'desarrollador', launch), '');
  assert.equal(raisedModel(root, {}, 'desarrollador', { ...launch, tier: 'medio' }), '');
  assert.equal(raisedModel(root, {}, 'desarrollador', { ...launch, launcher: 'comando' }), '');
  assert.equal(TEXT.es.launchModel('opus').includes('`opus`') && TEXT.en.launchModel('opus').includes('`opus`'), true);
});

test('R2: `dispatch` prints that model on a relaunch, and nothing about it on a normal dispatch', async (t) => {
  const root = await tempDir(t, 'chalc-model-dispatch-');
  const spec = 'specs/027-checkout';
  await writeFiles(root, {
    ...specFiles('027-checkout', { touches: ['src/**'] }), '.chalc/gate.json': JSON.stringify({ language: 'es', spec: { dir: 'specs' } }),
    '.chalc/roles/desarrollador.md': 'rol', '.claude/agents/desarrollador.md': 'x'
  });
  for (const event of [{ type: 'feature_opened', feature: 'pagos', agent: 'claude' }, { type: 'spec_added', feature: 'pagos', spec }, { type: 'scheduled', spec, wave: 1 },
    { type: 'started', spec, worktree: root, branch: 'b', launcher: 'nativo', tier: 'medio', base: 'b0' }]) await appendEvent(root, event);
  const dispatch = () => team(root, 'dispatch', '--spec', spec, '--role', 'desarrollador', '--root', root);

  const normal = await dispatch();
  assert.deepEqual([normal.code, normal.text.includes('modelo `')], [0, false], normal.text);
  await appendEvent(root, { type: 'relaunched', spec, tier: 'alto' });
  const raised = await dispatch();
  assert.deepEqual([raised.code, raised.text.includes(TEXT.es.launchModel('opus'))], [0, true], raised.text);
});
