// Spec 044 (evals de las personalizaciones), Bloque 1 — tests Red de la revisión 7: marcas de chalc con registro,
// configuraciones anidadas sin límite y caracteres de formato invisibles (R2o, R2p, R27d).
//
// Contratos fijados por estos tests:
// - R2o: con un registro válido, un elemento cuyo `tipo:id` no figura en el registro es PROPIO aunque lleve marcas de
//   chalc: skill copiada de una del catálogo (arrastra `.chalc-managed`), regla `.cursor/rules/chalc-*.mdc` con la marca
//   y texto propio, comando `chalc-*` con `chalc:managed`. Controles: la skill del catálogo intacta sigue genérica, y
//   SIN registro la copia con marca sigue genérica (límite conocido R2d).
// - R2p: una config MCP anidada a miles de niveles (JSON y TOML) no aborta `inventory` (texto ni --json) y el MCP
//   registrado queda como modificado.
// - R27d: `sanitizeTerminal` y `stringifySafeJson` escapan la categoría Unicode Cf y U+2028/U+2029; fuera del plano
//   básico como `\u{hhhhh}` en texto; el JSON sigue siendo válido y conserva los valores.

import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { sanitizeTerminal, stringifySafeJson } from '../catalog/evals/lib/sanitize.mjs';
import { main } from '../catalog/evals/evals.mjs';

async function runCli(root, ...args) {
  const lines = [];
  const code = await main({
    argv: ['node', 'evals.mjs', ...args],
    cwd: root,
    write: (line) => lines.push(line),
    launch: async () => null
  });
  return { code, text: lines.join('\n') };
}

async function equipped(t, prefix, target) {
  const root = await tempDir(t, prefix);
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'r7', scripts: { test: 'node --version' } }));
  await equipForSpec(root, 'lite', target, { specLang: 'es' });
  return root;
}

async function itemsOf(root) {
  const r = await runCli(root, 'inventory', '--json');
  assert.equal(r.code, 0, r.text);
  return JSON.parse(r.text).items;
}

const find = (items, kind, id) => items.find((item) => item.kind === kind && item.id === id);

test('R2o: con registro, una skill propia copiada de clean-code (arrastra .chalc-managed) es propia y relevante', async (t) => {
  const root = await equipped(t, 'chalc-r7-skill-', 'claude');
  const skills = join(root, '.claude', 'skills');
  await cp(join(skills, 'clean-code'), join(skills, 'reglas-equipo'), { recursive: true });
  await writeFile(join(skills, 'reglas-equipo', 'SKILL.md'), '---\nname: reglas-equipo\ndescription: reglas propias\n---\nNuestras reglas\n');
  const items = await itemsOf(root);
  const own = find(items, 'skill', 'reglas-equipo');
  assert.ok(own, 'la skill copiada aparece');
  assert.equal(own.origin, 'own');
  assert.equal(own.relevant, true);
  const generic = find(items, 'skill', 'clean-code');
  assert.equal(generic.relevant, false, 'control: clean-code intacta sigue genérica');
});

test('R2o: control — SIN registro, la copia con .chalc-managed sigue genérica (límite conocido R2d)', async (t) => {
  const root = await equipped(t, 'chalc-r7-noreg-', 'claude');
  const skills = join(root, '.claude', 'skills');
  await cp(join(skills, 'clean-code'), join(skills, 'reglas-equipo'), { recursive: true });
  await rm(join(root, '.chalc', 'evals', 'equipped.json'));
  const items = await itemsOf(root);
  assert.equal(find(items, 'skill', 'reglas-equipo').relevant, false);
});

test('R2o: con registro, una regla chalc-*.mdc con la marca y texto propio y un comando chalc-* con chalc:managed son propios', async (t) => {
  const root = await equipped(t, 'chalc-r7-cursor-', 'cursor');
  const rules = join(root, '.cursor', 'rules');
  await cp(join(rules, 'chalc-skill-clean-code.mdc'), join(rules, 'chalc-api.mdc'));
  await writeFile(join(rules, 'chalc-api.mdc'), `${await readFile(join(rules, 'chalc-api.mdc'), 'utf8')}\nReglas propias de nuestra API.\n`);
  await writeFiles(root, { '.cursor/commands/chalc-mio.md': '<!-- chalc:managed -->\nComando propio del equipo.\n' });
  const items = await itemsOf(root);
  const rule = items.find((item) => item.path === '.cursor/rules/chalc-api.mdc');
  assert.ok(rule, 'la regla copiada aparece');
  assert.equal(rule.relevant, true, `regla: ${JSON.stringify(rule)}`);
  const command = find(items, 'command', 'chalc-mio');
  assert.ok(command, 'el comando aparece');
  assert.equal(command.relevant, true, `comando: ${JSON.stringify(command)}`);
  const generic = items.find((item) => item.path === '.cursor/rules/chalc-skill-clean-code.mdc');
  assert.equal(generic.relevant, false, 'control: la regla del catálogo intacta sigue genérica');
});

const deepArray = (depth) => `${'['.repeat(depth)}${']'.repeat(depth)}`;

async function registerMcp(root, id, path) {
  const file = join(root, '.chalc', 'evals', 'equipped.json');
  const data = JSON.parse(await readFile(file, 'utf8'));
  data.items.push({ kind: 'mcp', id, path, digest: 'x' });
  await writeFile(file, JSON.stringify(data));
}

test('R2p: un .mcp.json anidado 5000 niveles no aborta inventory y el MCP queda modificado', async (t) => {
  const root = await equipped(t, 'chalc-r7-deep-json-', 'claude');
  await writeFile(join(root, '.mcp.json'), `{"mcpServers":{"zz":{"command":"npx","x":${deepArray(5000)}}}}`);
  await registerMcp(root, 'zz', '.mcp.json');
  const text = await runCli(root, 'inventory');
  assert.equal(text.code, 0, text.text);
  const item = find(await itemsOf(root), 'mcp', 'zz');
  assert.ok(item, 'el MCP aparece');
  assert.equal(item.origin, 'catalog-modified');
  assert.equal(item.relevant, true);
});

test('R2p: un .codex/config.toml con una cabecera de 5000 segmentos no aborta inventory', async (t) => {
  const root = await equipped(t, 'chalc-r7-deep-toml-', 'codex');
  const header = ['mcp_servers', 'zz', ...Array.from({ length: 5000 }, () => 'a')].join('.');
  await writeFiles(root, { '.codex/config.toml': `[mcp_servers.zz]\ncommand = "npx"\n\n[${header}]\nk = 1\n` });
  await registerMcp(root, 'zz', '.codex/config.toml');
  const text = await runCli(root, 'inventory');
  assert.equal(text.code, 0, text.text);
  const json = await runCli(root, 'inventory', '--json');
  assert.equal(json.code, 0, json.text);
  const item = find(JSON.parse(json.text).items, 'mcp', 'zz');
  assert.ok(item, 'el MCP aparece');
  assert.equal(item.relevant, true);
});

const CF_SAMPLES = ['\u00ad', '\u061c', '\u180e', '\u2060', '\u2061', '\u2064', '\ufeff', '\u2028', '\u2029'];

test('R27d: sanitizeTerminal escapa Cf, U+2028/U+2029 y las etiquetas fuera del plano básico', () => {
  for (const ch of CF_SAMPLES) {
    const code = ch.charCodeAt(0).toString(16).padStart(4, '0');
    assert.equal(sanitizeTerminal(`a${ch}b`), `a\\u${code}b`, `U+${code}`);
  }
  assert.equal(sanitizeTerminal('a\u{e0041}b'), 'a\\u{e0041}b');
  assert.equal(sanitizeTerminal('chalc-live'), 'chalc-live');
  assert.equal(sanitizeTerminal('ñandú 😀'), 'ñandú 😀', 'los caracteres visibles no se tocan');
});

test('R27d: stringifySafeJson escapa Cf y U+2028/U+2029 y conserva los valores al parsear', () => {
  const value = { id: `chalc${CF_SAMPLES.join('')}\u{e0041}-live`, ok: 'ñandú 😀' };
  const json = stringifySafeJson(value, 2);
  // eslint-disable-next-line no-misleading-character-class
  assert.equal(/[\p{Cf}\u2028\u2029]/u.test(json), false, json);
  assert.deepEqual(JSON.parse(json), value);
});
