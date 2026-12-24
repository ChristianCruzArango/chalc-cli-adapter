// Spec 044 (evals de las personalizaciones), Bloque 1 — tests Red de la quinta revisión sobre
// proyectos legados con varios asistentes y reglas de Cursor sin registro (R2k, R2l).
//
// Contratos fijados por estos tests:
// - R2k (registro multi-asistente al equipar):
//   * Para cualquier par de asistentes distintos `(primero, segundo)` de
//     `{claude, codex, copilot, cursor, antigravity}`: equipar con `primero`, borrar
//     `.chalc/evals/equipped.json` (simula proyecto equipado antes de la spec 044) y equipar con
//     `segundo` → NINGÚN elemento escrito por chalc (agentes de rol en `.claude/agents/*.md`,
//     MCP del catálogo en `.mcp.json` / `.vscode/mcp.json` / `.codex/config.toml` /
//     `.cursor/mcp.json` / `.agents/mcp_config.json`, reglas `.cursor/rules/chalc-skill-*.mdc`,
//     comandos `chalc-*`, skills ni instrucciones solo con bloque gestionado) sale relevante.
//   * Control: editar a mano una copia legada (escrita por `primero`, fuera del target `segundo`)
//     de cada tipo —agente de rol, MCP en `.mcp.json`, MCP en `.vscode/mcp.json`, MCP en
//     `.codex/config.toml`, regla `.cursor/rules/chalc-skill-*.mdc` (conservando `MANAGED_MARK`),
//     skill (conservando `.chalc-managed`) y comando `chalc-*` (conservando `MANAGED_MARK`)—
//     hace que ese elemento pase a `origin: 'catalog-modified'`, `relevant: true`,
//     `reason: 'catalog-modified'`.
// - R2l (reglas de Cursor sin registro `equipped.json`):
//   * Sin `.chalc/evals/equipped.json` (ausente o `equipped: null`), una regla
//     `.cursor/rules/chalc-*.mdc` (p. ej. `.cursor/rules/chalc-skill-x.mdc`) que lleva
//     `MANAGED_MARK` (`<!-- chalc:managed -->`) se clasifica como `origin: 'catalog-generic'`,
//     `relevant: false` (tanto en LF como en CRLF vía `flipEol`).
//   * Sin la marca `MANAGED_MARK`, `.cursor/rules/chalc-skill-x.mdc` se clasifica como
//     `origin: 'own'`, `relevant: true`, `reason: 'instructions-own'`.
//   * Una regla propia cuyo nombre no empieza por `chalc-` (p. ej. `.cursor/rules/propia.mdc`)
//     sigue siendo `origin: 'own'`, `relevant: true` aunque contenga el texto de la marca.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { flipEol } from './helpers/eol.mjs';
import { MANAGED_MARK, mdc } from '../lib/targetkit/formats.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { loadRoles } from '../lib/roles.mjs';
import { EQUIPPED_REL, readEquipped } from '../catalog/evals/lib/equipped.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';

const ASSISTANTS = ['claude', 'codex', 'copilot', 'cursor', 'antigravity'];
const PAIR_CASES = ASSISTANTS.flatMap((first) => ASSISTANTS
  .filter((second) => second !== first)
  .map((second) => [first, second]));

const NEXT_PACKAGE_JSON = JSON.stringify({
  name: 'legacy-multi-proj',
  dependencies: { next: '^15.0.0' },
  scripts: { test: 'jest' },
  devDependencies: { jest: '^29.0.0' }
}, null, 2);

async function classifyProject(dir) {
  const equipped = await readEquipped(dir);
  const items = await inventory(dir);
  return { equipped, items, classified: await classify(items, { root: dir, equipped }) };
}

async function prepareLegacyBase(t, assistant) {
  const dir = await tempDir(t, `chalc-044-r2k-base-${assistant}-`);
  await writeFiles(dir, { 'package.json': NEXT_PACKAGE_JSON });
  await equipForSpec(dir, 'lite', assistant, { specLang: 'es' });
  await rm(join(dir, ...EQUIPPED_REL.split('/')));
  assert.equal(existsSync(join(dir, ...EQUIPPED_REL.split('/'))), false);
  return dir;
}

async function appendLine(filePath, extraLine) {
  const before = await readFile(filePath, 'utf8');
  await writeFile(filePath, `${before}\n${extraLine}\n`, 'utf8');
}

async function addCustomArgToJsonMcp(filePath, key, serverId) {
  const parsed = JSON.parse(await readFile(filePath, 'utf8'));
  assert.ok(parsed?.[key]?.[serverId], `debe existir ${key}.${serverId} en ${filePath}`);
  parsed[key][serverId].args = [...(parsed[key][serverId].args || []), '--custom-control'];
  await writeFile(filePath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
}

function assertCatalogModified(classified, kind, id, label) {
  const entry = classified.find((item) => item.kind === kind && item.id === id);
  assert.ok(entry, `${label}: debe aparecer ${kind}:${id} en el inventario`);
  assert.deepEqual(
    [entry.origin, entry.relevant, entry.reason],
    ['catalog-modified', true, 'catalog-modified'],
    `${label}: ${kind}:${id} editado debe salir catalog-modified`
  );
}

test('R2k: para todo par (primero, segundo) distinto, re-equipar sin equipped.json previo deja 0 elementos relevantes de chalc y editar copias legadas marca catalog-modified', async (t) => {
  const roles = await loadRoles();
  assert.ok(roles.length > 0, 'el catálogo debe definir roles');

  // Optimización para Windows/CI: equipar cada asistente `primero` una sola vez y copiar la carpeta
  // para cada `segundo` (25 equipados en total en lugar de 40+).
  const baseByFirst = new Map();
  for (const first of ASSISTANTS) {
    baseByFirst.set(first, await prepareLegacyBase(t, first));
  }

  // Conservamos copia de los 4 pares usados en los controles para no volver a equipar.
  const controlSeeds = new Map();
  const controlPairs = new Set(['claude->codex', 'copilot->claude', 'codex->claude', 'cursor->claude']);

  for (const [first, second] of PAIR_CASES) {
    await t.test(`R2k (${first} -> ${second}): nada de chalc sale relevante`, async (st) => {
      const pairDir = await tempDir(st, `chalc-044-r2k-${first}-${second}-`);
      await cp(baseByFirst.get(first), pairDir, { recursive: true });
      await equipForSpec(pairDir, 'lite', second, { specLang: 'es' });

      const pairKey = `${first}->${second}`;
      if (controlPairs.has(pairKey)) {
        const seedDir = await tempDir(t, `chalc-044-r2k-ctrl-${first}-${second}-`);
        await cp(pairDir, seedDir, { recursive: true });
        controlSeeds.set(pairKey, seedDir);
      }

      const { equipped, classified } = await classifyProject(pairDir);
      assert.ok(equipped, `${pairKey}: debe existir equipped.json tras equipar ${second}`);

      // Presencia real de elementos clave de chalc (skills, comandos, MCP, roles si aplica, reglas si aplica).
      assert.ok(classified.some((item) => item.kind === 'skill' && item.id === 'clean-code'), `${pairKey}: falta clean-code`);
      assert.ok(classified.some((item) => item.kind === 'mcp' && item.id === 'next-devtools'), `${pairKey}: falta next-devtools`);
      for (const cmdId of ['chalc-live', 'chalc-spec', 'chalc-teams']) {
        assert.ok(classified.some((item) => item.id === cmdId), `${pairKey}: falta ${cmdId}`);
      }
      if (first === 'claude' || second === 'claude') {
        for (const role of roles) {
          assert.ok(
            classified.some((item) => item.kind === 'agent' && item.id === role.id),
            `${pairKey}: falta agente de rol ${role.id}`
          );
        }
      }
      if (first === 'cursor' || second === 'cursor') {
        assert.ok(
          classified.some((item) => item.kind === 'instructions' && item.id === '.cursor/rules/chalc-skill-clean-code.mdc'),
          `${pairKey}: falta regla .cursor/rules/chalc-skill-clean-code.mdc`
        );
      }

      const relevant = classified
        .filter((item) => item.relevant)
        .map((item) => `${item.kind}:${item.id}:${item.origin}:${item.reason}`);
      assert.deepEqual(
        relevant,
        [],
        `${pairKey}: ningún elemento de chalc debe salir relevante tras equipar ${first} → borrar equipped.json → equipar ${second}`
      );
    });
  }

  await t.test('R2k (control): editar a mano una copia legada de cada tipo la marca catalog-modified', async (st) => {
    // 1) Agente de rol legado (`.claude/agents/revisor.md`) en par claude -> codex.
    const agentDir = await tempDir(st, 'chalc-044-r2k-edit-agent-');
    await cp(controlSeeds.get('claude->codex'), agentDir, { recursive: true });
    await appendLine(join(agentDir, '.claude', 'agents', 'revisor.md'), '- Nota propia del equipo.');
    assertCatalogModified((await classifyProject(agentDir)).classified, 'agent', 'revisor', 'agente legado');

    // 2) MCP legado en `.mcp.json` en par claude -> codex (sin tocar `.codex/config.toml`).
    const mcpJsonDir = await tempDir(st, 'chalc-044-r2k-edit-mcp-json-');
    await cp(controlSeeds.get('claude->codex'), mcpJsonDir, { recursive: true });
    await addCustomArgToJsonMcp(join(mcpJsonDir, '.mcp.json'), 'mcpServers', 'next-devtools');
    assertCatalogModified((await classifyProject(mcpJsonDir)).classified, 'mcp', 'next-devtools', 'MCP legado .mcp.json');

    // 3) MCP legado en `.vscode/mcp.json` en par copilot -> claude (sin tocar `.mcp.json`).
    const mcpVscodeDir = await tempDir(st, 'chalc-044-r2k-edit-mcp-vscode-');
    await cp(controlSeeds.get('copilot->claude'), mcpVscodeDir, { recursive: true });
    await addCustomArgToJsonMcp(join(mcpVscodeDir, '.vscode', 'mcp.json'), 'servers', 'next-devtools');
    assertCatalogModified((await classifyProject(mcpVscodeDir)).classified, 'mcp', 'next-devtools', 'MCP legado .vscode/mcp.json');

    // 4) MCP legado en `.codex/config.toml` en par codex -> claude (sin tocar `.mcp.json`).
    const mcpTomlDir = await tempDir(st, 'chalc-044-r2k-edit-mcp-toml-');
    await cp(controlSeeds.get('codex->claude'), mcpTomlDir, { recursive: true });
    const tomlPath = join(mcpTomlDir, '.codex', 'config.toml');
    const tomlBefore = await readFile(tomlPath, 'utf8');
    const tomlEdited = tomlBefore.replace(/^args\s*=\s*\[(.*)\]$/m, 'args = [$1, "--custom-control"]');
    assert.notEqual(tomlEdited, tomlBefore, 'debe haberse editado args en .codex/config.toml');
    await writeFile(tomlPath, tomlEdited, 'utf8');
    assertCatalogModified((await classifyProject(mcpTomlDir)).classified, 'mcp', 'next-devtools', 'MCP legado .codex/config.toml');

    // 5) Regla `.mdc` legada en `.cursor/rules/chalc-skill-clean-code.mdc` (conservando MANAGED_MARK) en par cursor -> claude.
    const ruleDir = await tempDir(st, 'chalc-044-r2k-edit-mdc-');
    await cp(controlSeeds.get('cursor->claude'), ruleDir, { recursive: true });
    const rulePath = join(ruleDir, '.cursor', 'rules', 'chalc-skill-clean-code.mdc');
    await appendLine(rulePath, '- Regla local añadida por el equipo.');
    assert.ok((await readFile(rulePath, 'utf8')).includes(MANAGED_MARK));
    assertCatalogModified(
      (await classifyProject(ruleDir)).classified,
      'instructions',
      '.cursor/rules/chalc-skill-clean-code.mdc',
      'regla .mdc legada'
    );

    // 6) Skill legada (`.claude/skills/clean-code/SKILL.md`, conservando `.chalc-managed`) en par claude -> codex.
    const skillDir = await tempDir(st, 'chalc-044-r2k-edit-skill-');
    await cp(controlSeeds.get('claude->codex'), skillDir, { recursive: true });
    await appendLine(join(skillDir, '.claude', 'skills', 'clean-code', 'SKILL.md'), '- Convención local del equipo.');
    assert.ok(existsSync(join(skillDir, '.claude', 'skills', 'clean-code', '.chalc-managed')));
    assertCatalogModified((await classifyProject(skillDir)).classified, 'skill', 'clean-code', 'skill legada');

    // 7) Comando legado (`.cursor/commands/chalc-live.md`, conservando MANAGED_MARK) en par cursor -> claude.
    const cmdDir = await tempDir(st, 'chalc-044-r2k-edit-cmd-');
    await cp(controlSeeds.get('cursor->claude'), cmdDir, { recursive: true });
    const cmdPath = join(cmdDir, '.cursor', 'commands', 'chalc-live.md');
    await appendLine(cmdPath, '- Paso local añadido.');
    assert.ok((await readFile(cmdPath, 'utf8')).includes(MANAGED_MARK));
    assertCatalogModified((await classifyProject(cmdDir)).classified, 'command', 'chalc-live', 'comando legado');
  });
});

test('R2l: sin registro equipped.json, .cursor/rules/chalc-*.mdc con MANAGED_MARK es genérica (LF y CRLF) y sin marca o sin prefijo chalc- es propia', async (t) => {
  const dir = await tempDir(t, 'chalc-044-r2l-cursor-rules-');
  const markedSkillRule = mdc({
    description: 'Skill X del catálogo',
    alwaysApply: false,
    body: 'Lee `.chalc/skills/x/SKILL.md`.'
  });
  const markedGeneralRule = flipEol(mdc({
    description: 'Regla general gestionada con CRLF',
    alwaysApply: false,
    body: 'Contenido generado por chalc.'
  }));
  const unmarkedChalcRule = [
    '---',
    'description: Regla editada o propia con prefijo chalc-',
    'alwaysApply: false',
    '---',
    '',
    'Instrucciones propias del equipo sin marca de chalc.',
    ''
  ].join('\n');
  const ownRuleMentioningMark = [
    '---',
    'description: Regla propia que menciona la marca en prosa',
    'alwaysApply: false',
    '---',
    '',
    `Nota propia sobre ${MANAGED_MARK}.`,
    ''
  ].join('\n');

  await writeFiles(dir, {
    '.cursor/rules/chalc-skill-x.mdc': markedSkillRule,
    '.cursor/rules/chalc-general.mdc': markedGeneralRule,
    '.cursor/rules/chalc-skill-propia.mdc': unmarkedChalcRule,
    '.cursor/rules/propia.mdc': ownRuleMentioningMark
  });

  assert.equal(await readEquipped(dir), null, 'no debe existir equipped.json en este escenario');
  const classified = await classify(await inventory(dir), { root: dir, equipped: null });
  const byId = Object.fromEntries(classified.map((item) => [item.id, item]));

  // Con marca de chalc → genérica y no relevante (LF y CRLF).
  assert.ok(byId['.cursor/rules/chalc-skill-x.mdc'], 'debe listar .cursor/rules/chalc-skill-x.mdc');
  assert.deepEqual(
    [byId['.cursor/rules/chalc-skill-x.mdc'].origin, byId['.cursor/rules/chalc-skill-x.mdc'].relevant],
    ['catalog-generic', false],
    'sin registro, .cursor/rules/chalc-skill-x.mdc con MANAGED_MARK debe ser catalog-generic y no relevante'
  );

  assert.ok(byId['.cursor/rules/chalc-general.mdc'], 'debe listar .cursor/rules/chalc-general.mdc');
  assert.deepEqual(
    [byId['.cursor/rules/chalc-general.mdc'].origin, byId['.cursor/rules/chalc-general.mdc'].relevant],
    ['catalog-generic', false],
    'sin registro, cualquier .cursor/rules/chalc-*.mdc con MANAGED_MARK (también en CRLF) debe ser catalog-generic'
  );

  // Sin marca → propia y relevante.
  assert.ok(byId['.cursor/rules/chalc-skill-propia.mdc'], 'debe listar .cursor/rules/chalc-skill-propia.mdc');
  assert.deepEqual(
    [
      byId['.cursor/rules/chalc-skill-propia.mdc'].origin,
      byId['.cursor/rules/chalc-skill-propia.mdc'].relevant,
      byId['.cursor/rules/chalc-skill-propia.mdc'].reason
    ],
    ['own', true, 'instructions-own'],
    'sin marca MANAGED_MARK, .cursor/rules/chalc-skill-propia.mdc debe ser propia'
  );

  // Sin prefijo `chalc-` → propia y relevante aunque mencione la marca.
  assert.ok(byId['.cursor/rules/propia.mdc'], 'debe listar .cursor/rules/propia.mdc');
  assert.deepEqual(
    [
      byId['.cursor/rules/propia.mdc'].origin,
      byId['.cursor/rules/propia.mdc'].relevant,
      byId['.cursor/rules/propia.mdc'].reason
    ],
    ['own', true, 'instructions-own'],
    'una regla que no empieza por chalc- sigue siendo propia aunque mencione la marca'
  );
});
