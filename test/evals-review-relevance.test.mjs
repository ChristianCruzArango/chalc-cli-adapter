// Spec 044 (evals de las personalizaciones), Bloque 1 — tests Red de los hallazgos de revisión
// sobre relevancia y registro de equipamiento (R2b, R2c, R2d, R4b).
//
// Contratos fijados por estos tests:
// - R2b (enlaces simbólicos y varios asistentes):
//   * `.chalc/evals/equipped.json` ACUMULA entradas al equipar distintos asistentes en el mismo proyecto
//     (clave única `kind:id:path`); re-equipar el mismo asistente actualiza sin duplicar.
//   * Una skill del catálogo equipada en una ruta (p. ej. `.agents/skills/clean-code`) y enlazada por
//     symlink desde otra (`.claude/skills/clean-code -> ../../.agents/skills/clean-code`) coincide por
//     ruta real (`realpath`) y se clasifica como `catalog-generic` (`relevant: false`); editarla la
//     pasa a `catalog-modified` (`relevant: true`).
//   * Cuando un mismo elemento existe en varias ubicaciones (p. ej. `.claude/skills/clean-code` y
//     `.chalc/skills/clean-code`, o `.mcp.json` y `.codex/config.toml`), es `catalog-generic` si todas
//     sus copias coinciden con lo emitido y `catalog-modified` en cuanto UNA copia difiera.
//   * Al equipar `cursor`, las reglas generadas `.cursor/rules/chalc-skill-*.mdc` tampoco salen relevantes.
// - R2c (MCP conservado):
//   * La huella de un MCP en `equipped.json` refleja la configuración que chalc emitiría para ese target
//     desde el catálogo (incluyendo ajustes del target como `type: 'stdio'` en Copilot), NO la copia del
//     usuario que `mergeMcpServers` conservó en disco sin `--force`.
//   * Por tanto, si el usuario ya tenía `next-devtools` modificado antes de equipar sin `force`, sale
//     `catalog-modified`; si se equipó limpio (claude, copilot, codex), sale `catalog-generic`.
// - R2d (sin registro `equipped.json` o corrupto):
//   * Aun con `equipped === null`, se siguen reconociendo como genéricos:
//     - instrucciones con únicamente el bloque gestionado (`<!-- chalc:start -->…<!-- chalc:end -->`) → `instructions-managed`,
//     - comandos `chalc-*` con `MANAGED_MARK` (tanto `kind: 'command'` como `kind: 'skill'` en
//       `.claude/skills/chalc-*/SKILL.md` o `.agents/skills/chalc-*/SKILL.md`) → `managed-command`,
//     - skills cuya carpeta contiene un archivo regular `.chalc-managed` → `catalog-generic`.
//   * Todo lo demás (skills sin `.chalc-managed`, MCP, agentes, instrucciones con texto propio) → `own`.
// - R4b (identidad `kind:id` en overrides):
//   * En `evals/relevance.json`, una entrada sin `:` (`"x"`) aplica a todos los elementos con `id === 'x'`
//     (compatible con lo aprobado); una entrada calificada (`"skill:x"`, `"mcp:x"`) aplica solo a ese `kind` e `id`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { START, END, MANAGED_MARK } from '../lib/targetkit/formats.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { loadRoles } from '../lib/roles.mjs';
import { EQUIPPED_REL, readEquipped } from '../catalog/evals/lib/equipped.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { classify, updateOverrides } from '../catalog/evals/lib/relevance.mjs';

const HASH_A = 'a'.repeat(64);
const item = (kind, id, path) => ({ kind, id, name: id, description: '', path, assistants: ['claude'] });

// Proyecto Next.js + Jest: las reglas equipan skills globales (incluida `clean-code`) y el MCP `next-devtools`.
async function nextProject(t, prefix) {
  const dir = await tempDir(t, prefix);
  await writeFiles(dir, {
    'package.json': JSON.stringify({
      name: 'demo-review',
      dependencies: { next: '^15.0.0' },
      scripts: { test: 'jest' },
      devDependencies: { jest: '^29.0.0' }
    }, null, 2)
  });
  return dir;
}

async function classifyProject(dir) {
  const equipped = await readEquipped(dir);
  const items = await inventory(dir);
  return { equipped, items, classified: await classify(items, { root: dir, equipped }) };
}

test('R2b: skill equipada por antigravity y enlazada en .claude/skills (symlink) sale catalog-generic y detecta ediciones', async (t) => {
  const dir = await nextProject(t, 'chalc-044-rev-symlink-');
  await equipForSpec(dir, 'lite', 'antigravity', { specLang: 'es' });

  assert.ok(existsSync(join(dir, '.agents', 'skills', 'clean-code', 'SKILL.md')));
  await mkdir(join(dir, '.claude', 'skills'), { recursive: true });
  // Regla Windows 7: 'junction' en win32 (sin privilegios) con destino absoluto; enlace relativo exacto en POSIX.
  const linkTarget = process.platform === 'win32'
    ? join(dir, '.agents', 'skills', 'clean-code')
    : '../../.agents/skills/clean-code';
  await symlink(linkTarget, join(dir, '.claude', 'skills', 'clean-code'), 'junction');

  const { classified } = await classifyProject(dir);
  const cleanCode = classified.find((entry) => entry.kind === 'skill' && entry.id === 'clean-code');
  assert.ok(cleanCode, 'clean-code debe aparecer en el inventario');
  assert.deepEqual(cleanCode.assistants, ['antigravity', 'claude']);
  assert.deepEqual(
    [cleanCode.origin, cleanCode.relevant, cleanCode.reason],
    ['catalog-generic', false, 'catalog-generic'],
    'un enlace simbólico hacia la skill equipada del catálogo debe clasificarse como catalog-generic'
  );

  // Editar el destino real debe reflejarse inmediatamente como catalog-modified.
  const realSkillFile = join(dir, '.agents', 'skills', 'clean-code', 'SKILL.md');
  await writeFile(realSkillFile, `${await readFile(realSkillFile, 'utf8')}\n- Regla local del proyecto.\n`, 'utf8');

  const afterEdit = (await classifyProject(dir)).classified.find((entry) => entry.kind === 'skill' && entry.id === 'clean-code');
  assert.deepEqual(
    [afterEdit.origin, afterEdit.relevant, afterEdit.reason],
    ['catalog-modified', true, 'catalog-modified']
  );
});

test('R2b: equipar claude y luego codex acumula equipped.json (sin duplicar), nada de chalc sale relevante y editar una copia marca catalog-modified', async (t) => {
  const dir = await nextProject(t, 'chalc-044-rev-claude-codex-');
  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });
  await equipForSpec(dir, 'lite', 'codex', { specLang: 'es' });

  const equipped = await readEquipped(dir);
  assert.ok(equipped, 'debe existir equipped.json tras equipar dos asistentes');

  // equipped.json debe acumular entradas de ambos asistentes (clave única kind:id:path).
  const hasEntry = (kind, id, path) => equipped.items.some((e) => e.kind === kind && e.id === id && e.path === path);
  assert.ok(hasEntry('skill', 'clean-code', '.claude/skills/clean-code'), 'debe conservar skill clean-code de claude');
  assert.ok(hasEntry('skill', 'clean-code', '.chalc/skills/clean-code'), 'debe añadir skill clean-code de codex');
  assert.ok(hasEntry('command', 'chalc-live', '.claude/skills/chalc-live/SKILL.md'), 'debe conservar chalc-live de claude');
  assert.ok(hasEntry('command', 'chalc-live', '.agents/skills/chalc-live/SKILL.md'), 'debe añadir chalc-live de codex');
  assert.ok(hasEntry('mcp', 'next-devtools', '.mcp.json'), 'debe conservar next-devtools de claude');
  assert.ok(hasEntry('mcp', 'next-devtools', '.codex/config.toml'), 'debe añadir next-devtools de codex');

  const roles = await loadRoles();
  assert.ok(roles.length > 0);
  for (const role of roles) {
    assert.ok(hasEntry('agent', role.id, `.claude/agents/${role.id}.md`), `debe conservar agente ${role.id} de claude`);
  }

  // Re-equipar el mismo asistente sigue sin duplicar entradas ni alterar el registro acumulado.
  await equipForSpec(dir, 'lite', 'codex', { specLang: 'es' });
  const equippedAgain = await readEquipped(dir);
  const fullKeys = equippedAgain.items.map((e) => `${e.kind}:${e.id}:${e.path}`);
  assert.equal(new Set(fullKeys).size, fullKeys.length, 'no debe duplicar entradas por kind:id:path');
  assert.deepEqual(equippedAgain, equipped, 're-equipar codex sin cambios debe mantener equipped.json idéntico');

  // Nada de lo escrito por chalc puede salir relevante.
  const { classified } = await classifyProject(dir);
  assert.deepEqual(
    classified.filter((entry) => entry.relevant).map((entry) => `${entry.kind}:${entry.id}:${entry.origin}`),
    [],
    'ningún elemento escrito por chalc tras equipar claude + codex debe salir relevante'
  );

  // Confirmar que las piezas de ambos targets están presentes en el inventario y son genéricas.
  for (const [kind, id] of [
    ['skill', 'clean-code'],
    ['skill', 'chalc-live'],
    ['skill', 'chalc-spec'],
    ['skill', 'chalc-teams'],
    ['mcp', 'next-devtools'],
    ['instructions', 'CLAUDE.md'],
    ['instructions', 'AGENTS.md'],
    ...roles.map((r) => ['agent', r.id])
  ]) {
    const found = classified.find((entry) => entry.kind === kind && entry.id === id);
    assert.ok(found, `falta ${kind}:${id} en el inventario`);
    assert.equal(found.origin, 'catalog-generic', `${kind}:${id} debe ser catalog-generic`);
    assert.equal(found.relevant, false, `${kind}:${id} no debe ser relevante`);
  }

  // Editar UNA sola copia secundaria (.chalc/skills/clean-code/SKILL.md) debe marcar el item como catalog-modified.
  const codexSkill = join(dir, '.chalc', 'skills', 'clean-code', 'SKILL.md');
  await writeFile(codexSkill, `${await readFile(codexSkill, 'utf8')}\n- Ajuste solo en copia de codex.\n`, 'utf8');

  const afterSkillEdit = (await classifyProject(dir)).classified.find((e) => e.kind === 'skill' && e.id === 'clean-code');
  assert.deepEqual(
    [afterSkillEdit.origin, afterSkillEdit.relevant, afterSkillEdit.reason],
    ['catalog-modified', true, 'catalog-modified']
  );

  // Editar también la copia secundaria del MCP en `.codex/config.toml` (sin tocar `.mcp.json`) → catalog-modified.
  const tomlPath = join(dir, '.codex', 'config.toml');
  const tomlEdited = (await readFile(tomlPath, 'utf8')).replace(/^args\s*=\s*\[(.*)\]$/m, 'args = [$1, "--solo-codex"]');
  await writeFile(tomlPath, tomlEdited, 'utf8');

  const afterMcpEdit = (await classifyProject(dir)).classified.find((e) => e.kind === 'mcp' && e.id === 'next-devtools');
  assert.deepEqual(
    [afterMcpEdit.origin, afterMcpEdit.relevant, afterMcpEdit.reason],
    ['catalog-modified', true, 'catalog-modified']
  );
});

test('R2b: equipar claude y luego cursor acumula equipped.json, nada de chalc sale relevante y editar una copia marca catalog-modified', async (t) => {
  const dir = await nextProject(t, 'chalc-044-rev-claude-cursor-');
  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });
  await equipForSpec(dir, 'lite', 'cursor', { specLang: 'es' });

  const { equipped, classified } = await classifyProject(dir);
  assert.ok(equipped);

  const hasEntry = (kind, id, path) => equipped.items.some((e) => e.kind === kind && e.id === id && e.path === path);
  assert.ok(hasEntry('skill', 'clean-code', '.claude/skills/clean-code'));
  assert.ok(hasEntry('skill', 'clean-code', '.chalc/skills/clean-code'));
  assert.ok(hasEntry('command', 'chalc-live', '.claude/skills/chalc-live/SKILL.md'));
  assert.ok(hasEntry('command', 'chalc-live', '.cursor/commands/chalc-live.md'));
  assert.ok(hasEntry('mcp', 'next-devtools', '.mcp.json'));
  assert.ok(hasEntry('mcp', 'next-devtools', '.cursor/mcp.json'));

  // Nada de lo escrito por chalc (incluidas las reglas .cursor/rules/chalc-skill-*.mdc) debe salir relevante.
  assert.deepEqual(
    classified.filter((entry) => entry.relevant).map((entry) => `${entry.kind}:${entry.id}:${entry.origin}`),
    [],
    'ningún elemento escrito por chalc tras equipar claude + cursor debe salir relevante'
  );

  // La regla .mdc de clean-code generada por Cursor aparece en el inventario (R1) como catalog-generic.
  const mdcRule = classified.find((e) => e.kind === 'instructions' && e.id === '.cursor/rules/chalc-skill-clean-code.mdc');
  assert.ok(mdcRule, 'debe aparecer .cursor/rules/chalc-skill-clean-code.mdc en el inventario');
  assert.equal(mdcRule.origin, 'catalog-generic');
  assert.equal(mdcRule.relevant, false);

  // Editar una copia de la skill en `.chalc/skills/clean-code/SKILL.md` → catalog-modified.
  const cursorSkill = join(dir, '.chalc', 'skills', 'clean-code', 'SKILL.md');
  await writeFile(cursorSkill, `${await readFile(cursorSkill, 'utf8')}\n- Ajuste solo en .chalc/skills.\n`, 'utf8');

  const afterEdit = (await classifyProject(dir)).classified.find((e) => e.kind === 'skill' && e.id === 'clean-code');
  assert.deepEqual(
    [afterEdit.origin, afterEdit.relevant, afterEdit.reason],
    ['catalog-modified', true, 'catalog-modified']
  );
});

test('R2c: MCP del catálogo modificado por el usuario antes de equipar sin force sale catalog-modified; equipado limpio en claude, copilot y codex sale catalog-generic', async (t) => {
  // Caso 1: el proyecto ya trae `next-devtools` con args personalizados antes de equipar (sin force).
  const keptDir = await nextProject(t, 'chalc-044-rev-mcp-kept-');
  const userServer = { command: 'npx', args: ['-y', 'mi-fork-next-devtools@9.9.9'] };
  await writeFiles(keptDir, {
    '.mcp.json': JSON.stringify({ mcpServers: { 'next-devtools': userServer } }, null, 2)
  });

  await equipForSpec(keptDir, 'lite', 'claude', { specLang: 'es' });

  // Verificar que chalc conservó la configuración del usuario en disco.
  const onDisk = JSON.parse(await readFile(join(keptDir, '.mcp.json'), 'utf8'));
  assert.deepEqual(onDisk.mcpServers['next-devtools'], userServer, 'chalc debe conservar el MCP modificado sin force');

  const { classified } = await classifyProject(keptDir);
  const keptMcp = classified.find((entry) => entry.kind === 'mcp' && entry.id === 'next-devtools');
  assert.ok(keptMcp, 'next-devtools debe aparecer en el inventario');
  assert.deepEqual(
    [keptMcp.origin, keptMcp.relevant, keptMcp.reason],
    ['catalog-modified', true, 'catalog-modified'],
    'un MCP modificado por el usuario y conservado al equipar debe seguir clasificándose como catalog-modified'
  );

  // Caso 2: equipado limpio en claude, copilot (que añade `type: 'stdio'`) y codex (TOML) → catalog-generic.
  for (const target of ['claude', 'copilot', 'codex']) {
    const cleanDir = await nextProject(t, `chalc-044-rev-mcp-clean-${target}-`);
    await equipForSpec(cleanDir, 'lite', target, { specLang: 'es' });

    if (target === 'copilot') {
      const vscodeMcp = JSON.parse(await readFile(join(cleanDir, '.vscode', 'mcp.json'), 'utf8'));
      assert.equal(vscodeMcp.servers['next-devtools'].type, 'stdio', 'copilot debe emitir type: stdio');
    }

    const cleanClassified = (await classifyProject(cleanDir)).classified;
    const cleanMcp = cleanClassified.find((entry) => entry.kind === 'mcp' && entry.id === 'next-devtools');
    assert.ok(cleanMcp, `next-devtools debe aparecer tras equipar ${target}`);
    assert.deepEqual(
      [cleanMcp.origin, cleanMcp.relevant, cleanMcp.reason],
      ['catalog-generic', false, 'catalog-generic'],
      `next-devtools equipado limpio en ${target} debe ser catalog-generic`
    );
  }
});

test('R2d: sin equipped.json (ausente o corrupto) reconoce bloque gestionado, chalc-* con marca (también como skill) y skill con .chalc-managed; lo demás es own', async (t) => {
  const dir = await tempDir(t, 'chalc-044-rev-no-equipped-');
  await writeFiles(dir, {
    'CLAUDE.md': `${START}\n## Chalc\n${END}\n`,
    'AGENTS.md': `# Guía del equipo\n\n${START}\n## Chalc\n${END}\n`,
    '.cursor/commands/chalc-live.md': `<!-- ${MANAGED_MARK}: generado por chalc -->\n\nLevanta el tablero.\n`,
    '.claude/skills/chalc-live/SKILL.md': `---\nname: chalc-live\n---\n\n<!-- ${MANAGED_MARK}: generado por chalc -->\n\nLevanta el tablero.\n`,
    '.claude/skills/chalc-propio/SKILL.md': '---\nname: chalc-propio\n---\n\n# Comando propio sin marca\n',
    '.claude/skills/clean-code/SKILL.md': '---\nname: clean-code\n---\n\n# Clean Code\n',
    '.claude/skills/clean-code/.chalc-managed': `${MANAGED_MARK} — generado por chalc\n`,
    '.claude/skills/mi-skill/SKILL.md': '---\nname: mi-skill\n---\n\n# Skill propia\n',
    '.claude/skills/falsa-marca/SKILL.md': '---\nname: falsa-marca\n---\n\n# Carpeta con subdirectorio .chalc-managed\n',
    '.mcp.json': JSON.stringify({ mcpServers: { 'next-devtools': { command: 'npx', args: ['-y', 'next-devtools-mcp@0.4.0'] } } }),
    '.claude/agents/revisor.md': '# Revisor\n'
  });
  // Regla Windows 6: un directorio llamado `.chalc-managed` no cuenta como archivo marcador.
  await mkdir(join(dir, '.claude', 'skills', 'falsa-marca', '.chalc-managed'), { recursive: true });

  const assertFallbackClassification = async (label) => {
    const equipped = await readEquipped(dir);
    assert.equal(equipped, null, `${label}: readEquipped debe devolver null`);
    const classified = await classify(await inventory(dir), { root: dir, equipped });
    const byKey = Object.fromEntries(classified.map((entry) => [`${entry.kind}:${entry.id}`, entry]));

    assert.deepEqual(
      [byKey['instructions:CLAUDE.md'].origin, byKey['instructions:CLAUDE.md'].relevant, byKey['instructions:CLAUDE.md'].reason],
      ['catalog-generic', false, 'instructions-managed'],
      `${label}: CLAUDE.md con solo bloque chalc`
    );
    assert.deepEqual(
      [byKey['instructions:AGENTS.md'].origin, byKey['instructions:AGENTS.md'].relevant, byKey['instructions:AGENTS.md'].reason],
      ['own', true, 'instructions-own'],
      `${label}: AGENTS.md con texto propio`
    );
    assert.deepEqual(
      [byKey['command:chalc-live'].origin, byKey['command:chalc-live'].relevant, byKey['command:chalc-live'].reason],
      ['catalog-generic', false, 'managed-command'],
      `${label}: comando chalc-live con MANAGED_MARK`
    );
    assert.deepEqual(
      [byKey['skill:chalc-live'].origin, byKey['skill:chalc-live'].relevant, byKey['skill:chalc-live'].reason],
      ['catalog-generic', false, 'managed-command'],
      `${label}: skill chalc-live con MANAGED_MARK`
    );
    assert.deepEqual(
      [byKey['skill:clean-code'].origin, byKey['skill:clean-code'].relevant, byKey['skill:clean-code'].reason],
      ['catalog-generic', false, 'catalog-generic'],
      `${label}: skill con archivo .chalc-managed`
    );

    // Todo lo demás debe clasificarse como propio.
    for (const key of ['skill:chalc-propio', 'skill:mi-skill', 'skill:falsa-marca', 'mcp:next-devtools', 'agent:revisor']) {
      assert.deepEqual(
        [byKey[key].origin, byKey[key].relevant, byKey[key].reason],
        ['own', true, 'own'],
        `${label}: ${key} debe ser own`
      );
    }
  };

  // Primero sin `equipped.json`.
  await assertFallbackClassification('sin equipped.json');

  // Después con `equipped.json` corrupto.
  await writeFiles(dir, { [EQUIPPED_REL]: '{ json corrupto' });
  await assertFallbackClassification('con equipped.json corrupto');
});

test('R4b: overrides en classify distinguen `kind:id` de `id` a secas cuando colisionan una skill y un MCP con el mismo id', async (t) => {
  const items = [
    item('skill', 'x', '.claude/skills/x/SKILL.md'),
    item('mcp', 'x', '.mcp.json')
  ];
  const byKey = (list) => Object.fromEntries(list.map((entry) => [`${entry.kind}:${entry.id}`, entry]));

  // `exclude: ['x']` (id a secas) excluye ambos tipos (compatible con el contrato aprobado).
  const bothExcluded = byKey(await classify(items, { equipped: null, overrides: { exclude: ['x'] } }));
  assert.deepEqual([bothExcluded['skill:x'].relevant, bothExcluded['skill:x'].reason], [false, 'override-exclude']);
  assert.deepEqual([bothExcluded['mcp:x'].relevant, bothExcluded['mcp:x'].reason], [false, 'override-exclude']);

  // `exclude: ['skill:x']` excluye SOLO la skill; el MCP sigue relevante.
  const onlySkillExcluded = byKey(await classify(items, { equipped: null, overrides: { exclude: ['skill:x'] } }));
  assert.deepEqual([onlySkillExcluded['skill:x'].relevant, onlySkillExcluded['skill:x'].reason], [false, 'override-exclude']);
  assert.deepEqual([onlySkillExcluded['mcp:x'].relevant, onlySkillExcluded['mcp:x'].reason], [true, 'own']);

  // `include: ['mcp:x']` incluye SOLO el MCP cuando ambos son genéricos; la skill sigue genérica.
  const equippedBoth = {
    version: 1,
    items: [
      { kind: 'skill', id: 'x', path: '.claude/skills/x', digest: HASH_A },
      { kind: 'mcp', id: 'x', path: '.mcp.json', digest: HASH_A }
    ]
  };
  const onlyMcpIncluded = byKey(await classify(items, {
    equipped: equippedBoth,
    overrides: { include: ['mcp:x'] },
    digestOfItem: () => HASH_A
  }));
  assert.deepEqual([onlyMcpIncluded['mcp:x'].relevant, onlyMcpIncluded['mcp:x'].reason], [true, 'override-include']);
  assert.deepEqual([onlyMcpIncluded['skill:x'].relevant, onlyMcpIncluded['skill:x'].reason], [false, 'catalog-generic']);

  // `updateOverrides` persiste claves calificadas `kind:id` sin pisar otras claves del mismo id.
  const root = await tempDir(t, 'chalc-044-rev-ovr-kind-');
  await updateOverrides(root, 'exclude', 'skill:x');
  const next = await updateOverrides(root, 'include', 'mcp:x');
  assert.deepEqual(next, { include: ['mcp:x'], exclude: ['skill:x'] });
});
