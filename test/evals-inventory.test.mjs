// Spec 044 (evals de las personalizaciones), Bloque 1, T2 — inventario de personalizaciones del proyecto (R1).
//
// Contrato fijado por estos tests:
// - `catalog/evals/lib/inventory.mjs` exporta `inventory(root)` → `Promise<Item[]>`, ordenado
//   lexicográficamente por `kind` (`agent`, `command`, `hook`, `instructions`, `mcp`, `skill`) y luego por `id`.
// - `Item = { kind: 'skill'|'mcp'|'agent'|'command'|'hook'|'instructions', id, name, description, path, assistants: string[] }`
//   con `path` relativo usando `/` y `assistants` ordenado alfabéticamente sin duplicados.
// - Precedencia de ubicaciones para deduplicar skills con el mismo id (gana el `path` del primero y se unen `assistants`):
//     1. `.claude/skills/<id>/SKILL.md`  → claude
//     2. `.agents/skills/<id>/SKILL.md`  → antigravity
//     3. `.chalc/skills/<id>/SKILL.md`   → codex, copilot, cursor
//     4. `.github/skills/<id>/SKILL.md`  → copilot
//     5. `skills/<id>/SKILL.md`          → [] (neutro del proyecto)
// - Precedencia para deduplicar MCP por id:
//     `.mcp.json` (claude) → `.agents/mcp_config.json` (antigravity) → `.codex/config.toml` (codex)
//     → `.vscode/mcp.json` (copilot) → `.cursor/mcp.json` (cursor).
// - Instrucciones (`CLAUDE.md`, `AGENTS.md`, `.github/copilot-instructions.md`, `.github/instructions/*.instructions.md`):
//   su `id` es su ruta relativa con `/`, `name` es ese mismo nombre/ruta.
// - `catalog/evals/lib/layout.mjs` exporta `LAYOUT` (copia autónoma para el árbol emitido de evals)
//   y debe coincidir con `TARGET_LAYOUT` de `lib/targetfiles.mjs` en skillsDir, mcpFile, mcpKey, rulesFile y mcpFormat.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { TARGET_LAYOUT } from '../lib/targetfiles.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { LAYOUT } from '../catalog/evals/lib/layout.mjs';

test('R1: un proyecto vacío devuelve un inventario vacío', async (t) => {
  const root = await tempDir(t, 'chalc-044-inv-empty-');
  assert.deepEqual(await inventory(root), []);
});

test('R1: escanea skills en las 5 ubicaciones, lee name/description del frontmatter con fallback y deduplica por precedencia', async (t) => {
  const root = await tempDir(t, 'chalc-044-inv-skills-');
  await writeFiles(root, {
    // Misma skill en dos ubicaciones: debe quedarse un solo item con path de `.claude/skills` y ambos asistentes.
    '.claude/skills/notas-version/SKILL.md': [
      '---',
      'name: Notas de versión',
      'description: Genera las notas de publicación a partir de las specs.',
      '---',
      '# Notas'
    ].join('\n'),
    '.agents/skills/notas-version/SKILL.md': [
      '---',
      'name: Notas duplicadas',
      'description: Copia en agents.',
      '---',
      '# Copia'
    ].join('\n'),
    // Skill solo en `.agents/skills` sin frontmatter → fallback al nombre de carpeta.
    '.agents/skills/sin-frontmatter/SKILL.md': '# Solo cuerpo sin frontmatter\n',
    // Skill en `.chalc/skills` (compartida por codex, copilot y cursor).
    '.chalc/skills/arquitectura-local/SKILL.md': '---\nname: arquitectura-local\ndescription: "Guía: capas internas"\n---\n',
    // Skill en `.github/skills` (copilot).
    '.github/skills/copilot-helper/SKILL.md': '---\nname: Copilot Helper\ndescription: Ayuda para PRs\n---\n',
    // Skill en `skills/` en la raíz del proyecto.
    'skills/dominio-pagos/SKILL.md': '---\nname: Dominio Pagos\ndescription: Reglas del dominio de pagos\n---\n'
  });

  const items = await inventory(root);
  assert.equal(items.length, 5);
  assert.ok(items.every((item) => item.kind === 'skill'));
  assert.deepEqual(
    items.map((item) => item.id),
    ['arquitectura-local', 'copilot-helper', 'dominio-pagos', 'notas-version', 'sin-frontmatter'],
    'las skills deben venir ordenadas por id'
  );

  const dup = items.find((item) => item.id === 'notas-version');
  assert.deepEqual(dup, {
    kind: 'skill',
    id: 'notas-version',
    name: 'Notas de versión',
    description: 'Genera las notas de publicación a partir de las specs.',
    path: '.claude/skills/notas-version/SKILL.md',
    assistants: ['antigravity', 'claude']
  });

  const fallback = items.find((item) => item.id === 'sin-frontmatter');
  assert.deepEqual(fallback, {
    kind: 'skill',
    id: 'sin-frontmatter',
    name: 'sin-frontmatter',
    description: '',
    path: '.agents/skills/sin-frontmatter/SKILL.md',
    assistants: ['antigravity']
  });

  const chalcSkill = items.find((item) => item.id === 'arquitectura-local');
  assert.equal(chalcSkill.path, '.chalc/skills/arquitectura-local/SKILL.md');
  assert.equal(chalcSkill.description, 'Guía: capas internas');
  assert.deepEqual(chalcSkill.assistants, ['codex', 'copilot', 'cursor']);

  const ghSkill = items.find((item) => item.id === 'copilot-helper');
  assert.deepEqual(ghSkill.assistants, ['copilot']);

  const rootSkill = items.find((item) => item.id === 'dominio-pagos');
  assert.equal(rootSkill.path, 'skills/dominio-pagos/SKILL.md');
  assert.deepEqual(rootSkill.assistants, []);
});

test('R1: escanea servidores MCP de los 5 asistentes (JSON y TOML de Codex sin duplicar sub-tablas)', async (t) => {
  const root = await tempDir(t, 'chalc-044-inv-mcp-');
  await writeFiles(root, {
    '.mcp.json': JSON.stringify({
      mcpServers: {
        'erp-api': { command: 'node', args: ['erp.js'] },
        compartido: { command: 'npx', args: ['-y', 'shared-mcp'] }
      }
    }),
    '.vscode/mcp.json': JSON.stringify({
      servers: { 'copilot-db': { type: 'stdio', command: 'node', args: ['db.js'] } }
    }),
    '.cursor/mcp.json': JSON.stringify({
      mcpServers: {
        'cursor-tool': { command: 'node', args: ['cursor.js'] },
        compartido: { command: 'npx', args: ['-y', 'shared-mcp'] }
      }
    }),
    '.agents/mcp_config.json': JSON.stringify({
      mcpServers: { 'agy-search': { command: 'node', args: ['search.js'] } }
    }),
    '.codex/config.toml': [
      'model = "gpt-5"',
      '',
      '[mcp_servers.codex-docs]',
      'command = "node"',
      'args = ["docs.js"]',
      '',
      '[mcp_servers.codex-docs.env]',
      'TOKEN = "abc"',
      ''
    ].join('\n')
  });

  const items = await inventory(root);
  assert.ok(items.every((item) => item.kind === 'mcp'));
  assert.deepEqual(
    items.map((item) => item.id),
    ['agy-search', 'codex-docs', 'compartido', 'copilot-db', 'cursor-tool', 'erp-api'],
    'un item por servidor MCP y sin crear items falsos por sub-tablas TOML como .env'
  );

  assert.deepEqual(items.find((i) => i.id === 'erp-api'), {
    kind: 'mcp', id: 'erp-api', name: 'erp-api', description: '', path: '.mcp.json', assistants: ['claude']
  });
  assert.deepEqual(items.find((i) => i.id === 'copilot-db'), {
    kind: 'mcp', id: 'copilot-db', name: 'copilot-db', description: '', path: '.vscode/mcp.json', assistants: ['copilot']
  });
  assert.deepEqual(items.find((i) => i.id === 'cursor-tool'), {
    kind: 'mcp', id: 'cursor-tool', name: 'cursor-tool', description: '', path: '.cursor/mcp.json', assistants: ['cursor']
  });
  assert.deepEqual(items.find((i) => i.id === 'agy-search'), {
    kind: 'mcp', id: 'agy-search', name: 'agy-search', description: '', path: '.agents/mcp_config.json', assistants: ['antigravity']
  });
  assert.deepEqual(items.find((i) => i.id === 'codex-docs'), {
    kind: 'mcp', id: 'codex-docs', name: 'codex-docs', description: '', path: '.codex/config.toml', assistants: ['codex']
  });
  assert.deepEqual(items.find((i) => i.id === 'compartido'), {
    kind: 'mcp', id: 'compartido', name: 'compartido', description: '', path: '.mcp.json', assistants: ['claude', 'cursor']
  });
});

test('R1: escanea agentes, comandos, hooks e instrucciones y ordena el resultado por kind y luego id', async (t) => {
  const root = await tempDir(t, 'chalc-044-inv-all-');
  await writeFiles(root, {
    '.claude/agents/auditor.md': '---\nname: Auditor de negocio\ndescription: Revisa reglas fiscales\n---\n# Auditor\n',
    '.github/agents/qa-bot.agent.md': '---\nname: QA Bot\ndescription: Comprueba regresiones\n---\n# QA\n',
    '.cursor/commands/desplegar.md': '# Desplegar\nPasos de despliegue.\n',
    '.github/prompts/resumen.prompt.md': '---\ndescription: Resume el cambio actual\n---\nResume el diff.\n',
    '.claude/settings.json': JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo ok' }] }],
        Stop: [{ hooks: [{ type: 'command', command: 'echo bye' }] }]
      }
    }),
    'CLAUDE.md': '# Reglas Claude\n',
    'AGENTS.md': '# Reglas compartidas\n',
    '.github/copilot-instructions.md': '# Reglas Copilot\n',
    '.github/instructions/api.instructions.md': '---\napplyTo: "src/api/**"\n---\n# Reglas API\n',
    '.claude/skills/mi-skill/SKILL.md': '---\nname: Mi Skill\ndescription: Hace algo útil\n---\n',
    '.mcp.json': JSON.stringify({ mcpServers: { ventas: { command: 'node', args: ['ventas.js'] } } })
  });

  const items = await inventory(root);
  const summary = items.map((i) => `${i.kind}:${i.id}`);
  assert.deepEqual(summary, [
    'agent:auditor',
    'agent:qa-bot',
    'command:desplegar',
    'command:resumen',
    'hook:PreToolUse',
    'hook:Stop',
    'instructions:.github/copilot-instructions.md',
    'instructions:.github/instructions/api.instructions.md',
    'instructions:AGENTS.md',
    'instructions:CLAUDE.md',
    'mcp:ventas',
    'skill:mi-skill'
  ]);

  assert.deepEqual(items.find((i) => i.kind === 'agent' && i.id === 'auditor'), {
    kind: 'agent', id: 'auditor', name: 'Auditor de negocio', description: 'Revisa reglas fiscales',
    path: '.claude/agents/auditor.md', assistants: ['claude']
  });
  assert.deepEqual(items.find((i) => i.kind === 'agent' && i.id === 'qa-bot'), {
    kind: 'agent', id: 'qa-bot', name: 'QA Bot', description: 'Comprueba regresiones',
    path: '.github/agents/qa-bot.agent.md', assistants: ['copilot']
  });
  assert.deepEqual(items.find((i) => i.kind === 'command' && i.id === 'desplegar'), {
    kind: 'command', id: 'desplegar', name: 'desplegar', description: '',
    path: '.cursor/commands/desplegar.md', assistants: ['cursor']
  });
  assert.deepEqual(items.find((i) => i.kind === 'command' && i.id === 'resumen'), {
    kind: 'command', id: 'resumen', name: 'resumen', description: 'Resume el cambio actual',
    path: '.github/prompts/resumen.prompt.md', assistants: ['copilot']
  });
  assert.deepEqual(items.find((i) => i.kind === 'hook' && i.id === 'PreToolUse'), {
    kind: 'hook', id: 'PreToolUse', name: 'PreToolUse', description: '',
    path: '.claude/settings.json', assistants: ['claude']
  });
  assert.deepEqual(items.find((i) => i.kind === 'instructions' && i.id === 'CLAUDE.md'), {
    kind: 'instructions', id: 'CLAUDE.md', name: 'CLAUDE.md', description: '',
    path: 'CLAUDE.md', assistants: ['claude']
  });
  assert.deepEqual(items.find((i) => i.kind === 'instructions' && i.id === 'AGENTS.md'), {
    kind: 'instructions', id: 'AGENTS.md', name: 'AGENTS.md', description: '',
    path: 'AGENTS.md', assistants: ['antigravity', 'codex', 'copilot', 'cursor']
  });
  assert.deepEqual(items.find((i) => i.kind === 'instructions' && i.id === '.github/copilot-instructions.md'), {
    kind: 'instructions', id: '.github/copilot-instructions.md', name: '.github/copilot-instructions.md',
    description: '', path: '.github/copilot-instructions.md', assistants: ['copilot']
  });
  assert.deepEqual(items.find((i) => i.kind === 'instructions' && i.id === '.github/instructions/api.instructions.md'), {
    kind: 'instructions', id: '.github/instructions/api.instructions.md', name: '.github/instructions/api.instructions.md',
    description: '', path: '.github/instructions/api.instructions.md', assistants: ['copilot']
  });
});

test('R1: un JSON corrupto o un directorio llamado `SKILL.md` (o `CLAUDE.md`) no rompe el inventario', async (t) => {
  const root = await tempDir(t, 'chalc-044-inv-resilient-');
  await writeFiles(root, {
    '.mcp.json': '{ json roto',
    '.vscode/mcp.json': 'null',
    '.cursor/mcp.json': '[]',
    '.claude/settings.json': '{ tampoco sirve',
    '.claude/skills/valida/SKILL.md': '---\nname: Valida\ndescription: Sigue viva\n---\n'
  });
  // Regla Windows 6: un directorio no falla al leerse en Windows; el inventario debe comprobar stat().isFile().
  await mkdir(join(root, '.claude', 'skills', 'trampa', 'SKILL.md'), { recursive: true });
  await mkdir(join(root, '.claude', 'agents', 'directorio.md'), { recursive: true });
  await mkdir(join(root, 'CLAUDE.md'), { recursive: true });

  const items = await inventory(root);
  assert.deepEqual(items, [{
    kind: 'skill',
    id: 'valida',
    name: 'Valida',
    description: 'Sigue viva',
    path: '.claude/skills/valida/SKILL.md',
    assistants: ['claude']
  }]);
});

test('R1: `catalog/evals/lib/layout.mjs` coincide con `TARGET_LAYOUT` de `lib/targetfiles.mjs` en los 5 asistentes', () => {
  assert.deepEqual(Object.keys(LAYOUT).sort(), Object.keys(TARGET_LAYOUT).sort());
  for (const assistant of Object.keys(TARGET_LAYOUT)) {
    const expected = TARGET_LAYOUT[assistant];
    const actual = LAYOUT[assistant];
    assert.deepEqual(actual.skillsDir, expected.skillsDir, `${assistant}.skillsDir`);
    assert.deepEqual(actual.mcpFile, expected.mcpFile, `${assistant}.mcpFile`);
    assert.equal(actual.mcpKey, expected.mcpKey, `${assistant}.mcpKey`);
    assert.deepEqual(actual.rulesFile, expected.rulesFile, `${assistant}.rulesFile`);
    assert.equal(actual.mcpFormat ?? null, expected.mcpFormat ?? null, `${assistant}.mcpFormat`);
  }
});
