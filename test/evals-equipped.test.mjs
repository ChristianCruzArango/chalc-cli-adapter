// Spec 044 (evals de las personalizaciones), Bloque 1, T1 — registro de lo equipado al equipar (R2, R3, R25).
//
// Contrato fijado por estos tests:
// - `catalog/evals/lib/digest.mjs` exporta `treeDigest(dir)` → `Promise<string>` (sha256 hex de 64 caracteres):
//   calcula el sha256 de la concatenación ordenada por ruta relativa con `/` de `ruta + "\n" + digestOf(contenido)`
//   de cada archivo regular dentro de `dir` (usando `digestOf` de `catalog/gate/lib/integrity.mjs`, que normaliza CRLF).
// - Al equipar un proyecto (p. ej. vía `equipForSpec`), se escribe `.chalc/evals/equipped.json` con forma:
//     {
//       "version": 1,
//       "items": [
//         { "kind": "skill"|"mcp"|"agent"|"command", "id": "<id>", "path": "<ruta relativa con />", "digest": "<sha256 hex>", "mcpKind"?: "<kind del catálogo>" }
//       ]
//     }
//   * Para `skill`: `path` es la carpeta de la skill (p. ej. `.claude/skills/clean-code`) y `digest` = `treeDigest`
//     de lo que quedó escrito en el proyecto (tras el render de `copySkills`, no la carpeta del catálogo).
//   * Para `command`: comandos `chalc-*` escritos por chalc; `digest` = `digestOf(contenido del archivo)`.
//   * Para `agent`: roles/agentes escritos como archivo por chalc (p. ej. `.claude/agents/<id>.md`); `digest` = `digestOf(contenido)`.
//   * Para `mcp`: servidores MCP del catálogo equipados; `digest` = `digestOf(JSON.stringify(config con claves ordenadas))`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { flipEol } from './helpers/eol.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { loadRoles } from '../lib/roles.mjs';
import { digestOf } from '../catalog/gate/lib/integrity.mjs';
import { treeDigest } from '../catalog/evals/lib/digest.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHA256_RE = /^[0-9a-f]{64}$/;

// Serializa cualquier valor JSON ordenando las claves de objetos recursivamente, para que la huella de
// una configuración MCP no dependa del orden en que se escribieron las claves.
function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const pairs = Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`);
    return `{${pairs.join(',')}}`;
  }
  return JSON.stringify(value);
}

// Proyecto temporal mínimo con Next.js + Jest: las reglas equipan skills globales (incluida `mutation-testing`,
// que `copySkills` renderiza en sitio para Jest) y el MCP de catálogo `next-devtools`.
async function nextProject(t) {
  const dir = await tempDir(t, 'chalc-044-t1-');
  await writeFiles(dir, {
    'package.json': JSON.stringify({
      name: 'demo-evals',
      dependencies: { next: '^15.0.0' },
      scripts: { test: 'jest' },
      devDependencies: { jest: '^29.0.0' }
    }, null, 2)
  });
  return dir;
}

async function readEquipped(dir) {
  const file = join(dir, '.chalc', 'evals', 'equipped.json');
  assert.ok(existsSync(file), 'debe existir .chalc/evals/equipped.json tras equipar');
  return JSON.parse(await readFile(file, 'utf8'));
}

test('R2: `treeDigest` calcula una huella sha256 estable, insensible a CRLF y sensible a contenido y rutas', async (t) => {
  const dir = await tempDir(t, 'chalc-044-digest-');
  await writeFiles(dir, {
    'SKILL.md': '---\nname: demo\n---\n# Demo\n',
    'refs/guia.md': 'linea uno\nlinea dos\n'
  });

  const base = await treeDigest(dir);
  assert.match(base, SHA256_RE);
  assert.equal(await treeDigest(dir), base, 'la huella debe ser determinista');

  // Cambiar solo el fin de línea (checkout CRLF en Windows, regla 12) no cambia la huella.
  const guiaPath = join(dir, 'refs', 'guia.md');
  await writeFile(guiaPath, flipEol(await readFile(guiaPath, 'utf8')), 'utf8');
  assert.equal(await treeDigest(dir), base, 'CRLF y LF deben producir la misma huella');

  // Modificar contenido sí cambia la huella.
  await writeFile(guiaPath, 'linea uno\nlinea modificada\n', 'utf8');
  const edited = await treeDigest(dir);
  assert.notEqual(edited, base);

  // Renombrar un archivo (cambia su ruta relativa) también cambia la huella.
  await rename(guiaPath, join(dir, 'refs', 'otra.md'));
  assert.notEqual(await treeDigest(dir), edited);
});

test('R2, R3, R25: equipar escribe `.chalc/evals/equipped.json` con skills renderizadas, MCP, agentes y comandos', async (t) => {
  const dir = await nextProject(t);
  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });

  const equipped = await readEquipped(dir);
  assert.equal(equipped.version, 1);
  assert.ok(Array.isArray(equipped.items) && equipped.items.length > 0);

  // Todos los items tienen la forma esperada y rutas relativas con '/'.
  const allowedKinds = new Set(['skill', 'mcp', 'agent', 'command']);
  for (const item of equipped.items) {
    assert.ok(allowedKinds.has(item.kind), `kind inesperado: ${item.kind}`);
    assert.ok(typeof item.id === 'string' && item.id.length > 0);
    assert.ok(typeof item.path === 'string' && item.path.length > 0);
    assert.equal(item.path.includes('\\'), false, `ruta debe usar '/': ${item.path}`);
    assert.equal(item.path.startsWith('/'), false, `ruta debe ser relativa: ${item.path}`);
    assert.match(item.digest, SHA256_RE, `digest sha256 inválido para ${item.kind}:${item.id}`);
  }

  // Skills: huella recalculada de LO QUE QUEDÓ ESCRITO en el proyecto (no del catálogo).
  const skillItems = equipped.items.filter((item) => item.kind === 'skill');
  const cleanCode = skillItems.find((item) => item.id === 'clean-code');
  const mutation = skillItems.find((item) => item.id === 'mutation-testing');
  assert.ok(cleanCode, 'clean-code debe registrarse como skill equipada');
  assert.ok(mutation, 'mutation-testing debe registrarse como skill equipada');
  assert.equal(cleanCode.path, '.claude/skills/clean-code');
  assert.equal(mutation.path, '.claude/skills/mutation-testing');
  assert.equal(cleanCode.digest, await treeDigest(join(dir, '.claude', 'skills', 'clean-code')));
  assert.equal(mutation.digest, await treeDigest(join(dir, '.claude', 'skills', 'mutation-testing')));
  assert.notEqual(
    mutation.digest,
    await treeDigest(join(ROOT, 'catalog', 'skills', 'mutation-testing')),
    'mutation-testing se renderiza en sitio: su huella en equipped.json no debe ser la del catálogo'
  );

  // Comandos chalc-*: registrados con kind 'command' y huella de lo escrito.
  const commandItems = equipped.items.filter((item) => item.kind === 'command');
  for (const id of ['chalc-live', 'chalc-spec', 'chalc-teams']) {
    const cmd = commandItems.find((item) => item.id === id);
    assert.ok(cmd, `el comando ${id} debe aparecer en equipped.json`);
    assert.equal(cmd.path, `.claude/skills/${id}/SKILL.md`);
    assert.equal(cmd.digest, digestOf(await readFile(join(dir, ...cmd.path.split('/')), 'utf8')));
  }

  // Roles/agentes de Claude: registrados con kind 'agent' y huella del archivo en `.claude/agents/`.
  const agentItems = equipped.items.filter((item) => item.kind === 'agent');
  const expectedRoles = await loadRoles();
  assert.ok(expectedRoles.length > 0);
  for (const role of expectedRoles) {
    const agent = agentItems.find((item) => item.id === role.id);
    assert.ok(agent, `el agente ${role.id} debe aparecer en equipped.json`);
    assert.equal(agent.path, `.claude/agents/${role.id}.md`);
    assert.equal(agent.digest, digestOf(await readFile(join(dir, '.claude', 'agents', `${role.id}.md`), 'utf8')));
  }

  // MCP del catálogo: registrado con kind 'mcp' y huella = digestOf(JSON.stringify con claves ordenadas).
  const mcpItems = equipped.items.filter((item) => item.kind === 'mcp');
  const nextMcp = mcpItems.find((item) => item.id === 'next-devtools');
  assert.ok(nextMcp, 'el MCP next-devtools debe aparecer en equipped.json');
  assert.equal(nextMcp.path, '.mcp.json');
  const mcpFile = JSON.parse(await readFile(join(dir, '.mcp.json'), 'utf8'));
  assert.equal(nextMcp.digest, digestOf(stableJson(mcpFile.mcpServers['next-devtools'])));
});

test('R2, R25: equipar dos veces el mismo proyecto no duplica entradas en `equipped.json`', async (t) => {
  const dir = await nextProject(t);
  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });
  const first = await readEquipped(dir);

  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });
  const second = await readEquipped(dir);

  const keys = second.items.map((item) => `${item.kind}:${item.id}`);
  assert.equal(new Set(keys).size, keys.length, 'no debe haber entradas duplicadas por kind:id');
  assert.deepEqual(second, first, 're-equipar sin cambios produce el mismo equipped.json');
});

test('R2, R25: en otros targets (cursor) los comandos chalc-* y MCP también quedan registrados con sus rutas reales', async (t) => {
  const dir = await nextProject(t);
  await equipForSpec(dir, 'lite', 'cursor', { specLang: 'es' });

  const equipped = await readEquipped(dir);
  const liveCmd = equipped.items.find((item) => item.kind === 'command' && item.id === 'chalc-live');
  assert.ok(liveCmd, 'chalc-live debe quedar registrado en target cursor');
  assert.equal(liveCmd.path, '.cursor/commands/chalc-live.md');
  assert.equal(liveCmd.digest, digestOf(await readFile(join(dir, '.cursor', 'commands', 'chalc-live.md'), 'utf8')));

  const nextMcp = equipped.items.find((item) => item.kind === 'mcp' && item.id === 'next-devtools');
  assert.ok(nextMcp, 'next-devtools debe quedar registrado en target cursor');
  assert.equal(nextMcp.path, '.cursor/mcp.json');
  const mcpFile = JSON.parse(await readFile(join(dir, '.cursor', 'mcp.json'), 'utf8'));
  assert.equal(nextMcp.digest, digestOf(stableJson(mcpFile.mcpServers['next-devtools'])));
});
