// Spec 044 (evals de las personalizaciones), Bloque 1 — flujo real de punta a punta:
// `equipForSpec` → `inventory(root)` → `classify(items, { root, equipped })` (R1, R2, R3).
//
// Regla de emparejamiento `item` ↔ `equipped.items` fijada para `classify`:
// 1. Para `item.kind === 'mcp'`:
//    empareja únicamente con `entry.kind === 'mcp' && entry.id === item.id` (nunca solo por `path`,
//    porque un mismo archivo MCP como `.mcp.json` o `.codex/config.toml` puede contener servidores
//    del catálogo y propios del proyecto). La huella actual se calcula con `digestOf` sobre el JSON
//    con claves ordenadas del objeto de configuración de ESE servidor leído del archivo (en
//    `.codex/config.toml`, la tabla `[mcp_servers.<id>]` y sus sub-tablas, nunca el texto crudo del
//    archivo TOML).
// 2. Para el resto de elementos (`skill`, `command`, `agent`, etc.):
//    empareja con una entrada de `equipped.items` con `entry.kind !== 'mcp'`, sea cual sea
//    `item.kind`, si:
//    - `item.path === entry.path` (p. ej. comandos `chalc-*` escritos en `.claude/skills/<id>/SKILL.md`
//      o `.agents/skills/<id>/SKILL.md`, que `inventory` devuelve con `kind: 'skill'` mientras
//      `equipped.json` los registra con `kind: 'command'`, así como agentes `.claude/agents/<id>.md`
//      y comandos `.cursor/commands/<id>.md`), o
//    - `item.path.startsWith(entry.path + '/')` (p. ej. skills del catálogo: `equipped.json` guarda la
//      carpeta `.claude/skills/<id>` o `.chalc/skills/<id>` —que incluye `.chalc-managed`— e `inventory`
//      devuelve `<carpeta>/SKILL.md`).
//    La huella actual se calcula según `entry.kind`: `treeDigest(join(root, entry.path))` si es `skill`,
//    o `digestOf(contenido UTF-8 de entry.path)` si es `command` o `agent`.
//    - Huella igual a `entry.digest` → `origin: 'catalog-generic'`, `relevant: false`.
//    - Huella distinta → `origin: 'catalog-modified'`, `relevant: true`.
// 3. Sin entrada coincidente en `equipped.items`:
//    instrucciones solo con bloque HTML `<!-- chalc:start -->…<!-- chalc:end -->` → `catalog-generic`
//    (`instructions-managed`); con texto fuera del bloque → `own` (`instructions-own`); comandos
//    `chalc-*` con `MANAGED_MARK` → `catalog-generic` (`managed-command`); resto → `own`, relevante.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { loadRoles } from '../lib/roles.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';

// Mismo proyecto Next.js + Jest que `evals-equipped.test.mjs`: equipa skills globales (incluida
// `mutation-testing` renderizada en sitio) y el MCP de catálogo `next-devtools`.
async function nextProject(t, prefix) {
  const dir = await tempDir(t, prefix);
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

async function classifyProject(dir, equipped) {
  const items = await inventory(dir);
  return classify(items, { root: dir, equipped });
}

test('R1, R2, R3: flujo real en target claude separa catálogo intacto (skills, comandos, roles, MCP) de lo propio y detecta ediciones', async (t) => {
  const dir = await nextProject(t, 'chalc-044-e2e-claude-');
  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });

  // Cada skill del catálogo equipada lleva su marcador `.chalc-managed` dentro de la carpeta.
  assert.ok(
    existsSync(join(dir, '.claude', 'skills', 'clean-code', '.chalc-managed')),
    'las skills del catálogo equipadas llevan .chalc-managed'
  );

  // Antes de clasificar: añadir una skill propia y texto propio en CLAUDE.md fuera del bloque gestionado.
  await writeFiles(dir, {
    '.claude/skills/notas-version/SKILL.md': [
      '---',
      'name: Notas de versión',
      'description: Genera las notas de publicación del proyecto a partir de las specs.',
      '---',
      '# Notas de versión',
      '',
      'Resume los cambios visibles para el usuario.'
    ].join('\n')
  });
  const claudeMdPath = join(dir, 'CLAUDE.md');
  const originalClaudeMd = await readFile(claudeMdPath, 'utf8');
  await writeFile(
    claudeMdPath,
    `# Reglas propias del equipo\n\nNunca borrar migraciones ya publicadas.\n\n${originalClaudeMd}`,
    'utf8'
  );

  const equipped = await readEquipped(dir);
  const classified = await classifyProject(dir, equipped);

  // Resultado global antes de las ediciones: exactamente {notas-version, CLAUDE.md}.
  const relevantIds = classified.filter((entry) => entry.relevant).map((entry) => entry.id).sort();
  assert.deepEqual(relevantIds, ['CLAUDE.md', 'notas-version']);

  // Skills de catálogo genéricas → no relevantes.
  for (const id of ['clean-code', 'solid-principles', 'modular-architecture']) {
    const entry = classified.find((item) => item.kind === 'skill' && item.id === id);
    assert.ok(entry, `debe aparecer la skill ${id} en el inventario`);
    assert.equal(entry.origin, 'catalog-generic', `${id} debe ser catalog-generic`);
    assert.equal(entry.relevant, false, `${id} no debe ser relevante`);
  }

  // Comandos chalc-* escritos como skills en `.claude/skills/<id>/SKILL.md` → no relevantes, catalog-generic.
  for (const id of ['chalc-live', 'chalc-spec', 'chalc-teams']) {
    const matches = classified.filter((item) => item.id === id);
    assert.equal(matches.length, 1, `debe aparecer una única entrada para ${id}`);
    assert.equal(matches[0].origin, 'catalog-generic', `${id} debe ser catalog-generic`);
    assert.equal(matches[0].relevant, false, `${id} no debe ser relevante`);
  }

  // Cada rol de `loadRoles()` en `.claude/agents/<id>.md` → no relevante.
  const roles = await loadRoles();
  assert.ok(roles.length > 0);
  for (const role of roles) {
    const agent = classified.find((item) => item.kind === 'agent' && item.id === role.id);
    assert.ok(agent, `debe aparecer el agente ${role.id} en el inventario`);
    assert.equal(agent.path, `.claude/agents/${role.id}.md`);
    assert.equal(agent.origin, 'catalog-generic', `el agente ${role.id} debe ser catalog-generic`);
    assert.equal(agent.relevant, false, `el agente ${role.id} no debe ser relevante`);
  }

  // MCP del catálogo intacto → catalog-generic, no relevante.
  const nextMcp = classified.find((item) => item.kind === 'mcp' && item.id === 'next-devtools');
  assert.ok(nextMcp, 'debe aparecer el MCP next-devtools');
  assert.equal(nextMcp.origin, 'catalog-generic');
  assert.equal(nextMcp.relevant, false);

  // Skill propia e instrucciones propias → own, relevantes.
  const notas = classified.find((item) => item.kind === 'skill' && item.id === 'notas-version');
  assert.ok(notas, 'debe aparecer notas-version');
  assert.equal(notas.origin, 'own');
  assert.equal(notas.relevant, true);

  const claudeDoc = classified.find((item) => item.kind === 'instructions' && item.id === 'CLAUDE.md');
  assert.ok(claudeDoc, 'debe aparecer CLAUDE.md');
  assert.equal(claudeDoc.origin, 'own');
  assert.equal(claudeDoc.relevant, true);
  assert.equal(claudeDoc.reason, 'instructions-own');

  // Editar `.claude/skills/clean-code/SKILL.md` (añadir una línea) y re-clasificar → catalog-modified, relevante.
  const cleanCodeFile = join(dir, '.claude', 'skills', 'clean-code', 'SKILL.md');
  await writeFile(cleanCodeFile, `${await readFile(cleanCodeFile, 'utf8')}\n- Regla local añadida por el equipo.\n`, 'utf8');

  const afterSkillEdit = await classifyProject(dir, equipped);
  const editedCleanCode = afterSkillEdit.find((item) => item.kind === 'skill' && item.id === 'clean-code');
  assert.equal(editedCleanCode.origin, 'catalog-modified');
  assert.equal(editedCleanCode.relevant, true);

  // Editar `args` de `next-devtools` en `.mcp.json` y re-clasificar → catalog-modified, relevante.
  const mcpPath = join(dir, '.mcp.json');
  const mcpConfig = JSON.parse(await readFile(mcpPath, 'utf8'));
  mcpConfig.mcpServers['next-devtools'].args = [...mcpConfig.mcpServers['next-devtools'].args, '--custom'];
  await writeFile(mcpPath, `${JSON.stringify(mcpConfig, null, 2)}\n`, 'utf8');

  const afterMcpEdit = await classifyProject(dir, equipped);
  const editedMcp = afterMcpEdit.find((item) => item.kind === 'mcp' && item.id === 'next-devtools');
  assert.equal(editedMcp.origin, 'catalog-modified');
  assert.equal(editedMcp.relevant, true);
});

test('R1, R2, R3: flujo real en target codex no marca relevante nada escrito por chalc y evalúa MCP desde el objeto TOML', async (t) => {
  const dir = await nextProject(t, 'chalc-044-e2e-codex-');
  await equipForSpec(dir, 'lite', 'codex', { specLang: 'es' });

  assert.ok(
    existsSync(join(dir, '.chalc', 'skills', 'clean-code', '.chalc-managed')),
    'las skills de catálogo en .chalc/skills llevan .chalc-managed'
  );

  const equipped = await readEquipped(dir);
  const classified = await classifyProject(dir, equipped);

  // Comprobar que el inventario encontró las 4 piezas escritas por chalc en Codex.
  assert.ok(classified.find((item) => item.kind === 'skill' && item.id === 'clean-code' && item.path === '.chalc/skills/clean-code/SKILL.md'));
  for (const id of ['chalc-live', 'chalc-spec', 'chalc-teams']) {
    const cmd = classified.find((item) => item.id === id && item.path === `.agents/skills/${id}/SKILL.md`);
    assert.ok(cmd, `debe aparecer ${id} en .agents/skills`);
    assert.equal(cmd.origin, 'catalog-generic');
    assert.equal(cmd.relevant, false);
  }
  const nextMcp = classified.find((item) => item.kind === 'mcp' && item.id === 'next-devtools' && item.path === '.codex/config.toml');
  assert.ok(nextMcp, 'debe aparecer next-devtools en .codex/config.toml');
  assert.equal(nextMcp.origin, 'catalog-generic');
  assert.equal(nextMcp.relevant, false);

  const agentsDoc = classified.find((item) => item.kind === 'instructions' && item.id === 'AGENTS.md');
  assert.ok(agentsDoc, 'debe aparecer AGENTS.md');
  assert.equal(agentsDoc.origin, 'catalog-generic');
  assert.equal(agentsDoc.relevant, false);

  // Ningún elemento escrito por chalc es relevante.
  assert.deepEqual(
    classified.filter((entry) => entry.relevant),
    [],
    'ningún elemento recién equipado por chalc en codex debe ser relevante'
  );

  // La huella del MCP en `.codex/config.toml` se compara contra la config del servidor leída del TOML,
  // no contra el texto del archivo: añadir ajustes externos al TOML no marca `next-devtools` como modificado.
  const tomlPath = join(dir, '.codex', 'config.toml');
  const tomlBase = await readFile(tomlPath, 'utf8');
  const tomlWithOtherSetting = `model = "gpt-5"\n\n${tomlBase}`;
  await writeFile(tomlPath, tomlWithOtherSetting, 'utf8');

  const afterUnrelatedToml = await classifyProject(dir, equipped);
  const mcpStillGeneric = afterUnrelatedToml.find((item) => item.kind === 'mcp' && item.id === 'next-devtools');
  assert.equal(mcpStillGeneric.origin, 'catalog-generic');
  assert.equal(mcpStillGeneric.relevant, false);

  // Cambiar `args` dentro de `[mcp_servers.next-devtools]` sí cambia la huella del servidor → catalog-modified.
  const tomlWithEditedMcp = tomlWithOtherSetting.replace(/^args\s*=\s*\[(.*)\]$/m, 'args = [$1, "--custom"]');
  assert.notEqual(tomlWithEditedMcp, tomlWithOtherSetting, 'debe haberse editado la línea args en .codex/config.toml');
  await writeFile(tomlPath, tomlWithEditedMcp, 'utf8');

  const afterMcpEdit = await classifyProject(dir, equipped);
  const mcpModified = afterMcpEdit.find((item) => item.kind === 'mcp' && item.id === 'next-devtools');
  assert.equal(mcpModified.origin, 'catalog-modified');
  assert.equal(mcpModified.relevant, true);
});

test('R1, R2, R3: flujo real en target cursor no marca relevante ningún elemento escrito por chalc', async (t) => {
  const dir = await nextProject(t, 'chalc-044-e2e-cursor-');
  await equipForSpec(dir, 'lite', 'cursor', { specLang: 'es' });

  const equipped = await readEquipped(dir);
  const classified = await classifyProject(dir, equipped);

  // Confirmar presencia real de skills, comandos, MCP e instrucciones escritos por Cursor.
  assert.ok(classified.find((item) => item.kind === 'skill' && item.id === 'clean-code' && item.path === '.chalc/skills/clean-code/SKILL.md'));
  for (const id of ['chalc-live', 'chalc-spec', 'chalc-teams']) {
    const cmd = classified.find((item) => item.kind === 'command' && item.id === id && item.path === `.cursor/commands/${id}.md`);
    assert.ok(cmd, `debe aparecer ${id} en .cursor/commands`);
  }
  assert.ok(classified.find((item) => item.kind === 'mcp' && item.id === 'next-devtools' && item.path === '.cursor/mcp.json'));
  assert.ok(classified.find((item) => item.kind === 'instructions' && item.id === 'AGENTS.md'));

  // Ningún elemento escrito por chalc es relevante.
  assert.deepEqual(
    classified.filter((entry) => entry.relevant),
    [],
    'ningún elemento recién equipado por chalc en cursor debe ser relevante'
  );
  for (const entry of classified) {
    assert.equal(entry.origin, 'catalog-generic', `${entry.kind}:${entry.id} debe ser catalog-generic`);
  }
});
