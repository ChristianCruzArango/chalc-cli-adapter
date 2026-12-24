// lib/targetkit/agentstarget.mjs — la secuencia de equipado de los targets que leen AGENTS.md (spec 022, C1).
// Responsabilidad ÚNICA: los pasos comunes (skills → scaffold de métodos → bloque → AGENTS.md → comandos →
// agentes de los roles → servidores MCP → manifiesto), parametrizados por la fila de TARGET_LAYOUT. Razón de cambio: qué
// hace chalc al equipar un harness. Antes cada target repetía la secuencia y cualquiera podía olvidar un paso.
//
// Lo que distingue a cada target entra por `hooks`:
//   plan(opts)            → su plan, si no le vale el de por defecto
//   beforeSkills(opts)    → antes de copiar skills (Cursor retira sus reglas viejas)
//   afterCommand(opts)    → tras el comando `chalc-live` (Cursor escribe una regla por skill)
//   legacyFiles           → archivos de versiones anteriores que pierden SOLO el bloque de chalc
//   mcpServers(mcps)      → cómo quiere el harness cada servidor (Copilot añade `type: stdio`)

import { join } from 'node:path';
import { readProjectRegularFile } from '../projectfs.mjs';
import { exceedsTomlDepth, warnTooDeep } from '../safemerge.mjs';
import { TARGET_LAYOUT } from '../targetfiles.mjs';
import { copySkills, copyMethodScaffolds, chalcBlock, mergeMcpServers, writeManifest } from '../targetkit.mjs';
import { TOML_START, TOML_END, writeManagedBlock, removeManagedBlock, tomlMcpServers } from './formats.mjs';
import { methodPlanLine } from './plan.mjs';
import { agentPlanLines, writeAgentFiles } from './agentfiles.mjs';
import { commandPlanLines, writeCommands } from './commands.mjs';

const rel = (parts) => parts.join('/');

/** El plan de por defecto: lo que dice la fila del layout, en el orden de siempre. */
export function defaultPlan(target, { skills, mcps, methods, roles = [] }) {
  const layout = TARGET_LAYOUT[target];
  return [
    ...skills.map((s) => `skill     ${rel(layout.skillsDir)}/${s}`),
    ...agentPlanLines(target, roles),
    ...mcps.map((m) => `mcp       ${rel(layout.mcpFile)}  ::  ${m.id}`),
    ...methods.map((me) => methodPlanLine(me)),
    `rules     ${rel(layout.rulesFile)}`,
    ...commandPlanLines(target),
    'manifest  .chalc.json'
  ];
}

// MCP en TOML (Codex): sin parser (cero dependencias), bloque gestionado con comentarios #; lo del usuario
// (model, profiles…) no se toca. En JSON: se fusiona bajo la clave del layout sin pisar lo del usuario.
async function writeMcp(projectPath, layout, servers, force) {
  const file = join(projectPath, ...layout.mcpFile);
  if (layout.mcpFormat === 'toml') {
    const current = await readProjectRegularFile(projectPath, file);
    if (current.status === 'ok' && exceedsTomlDepth(current.text)) {
      warnTooDeep(rel(layout.mcpFile));
      return;
    }
    const block = [TOML_START, tomlMcpServers(servers).trimEnd(), TOML_END].join('\n');
    await writeManagedBlock(file, block, { start: TOML_START, end: TOML_END, root: projectPath });
    return;
  }
  await mergeMcpServers(file, servers, { key: layout.mcpKey, force, root: projectPath });
}

/** Equipa `target` (una fila de TARGET_LAYOUT que lee AGENTS.md) con las opciones de `apply`. */
export async function applyAgentsTarget(target, opts, hooks = {}) {
  const layout = TARGET_LAYOUT[target];
  const { projectPath, CATALOG, skills, mcps, methods, stacks, architecture, specLang, dryRun, tools = null, roles = [], force = false } = opts;
  const plan = hooks.plan ? hooks.plan(opts) : defaultPlan(target, opts);
  if (dryRun) return { plan, written: false };

  await hooks.beforeSkills?.(opts);
  await copySkills(CATALOG, skills, join(projectPath, ...layout.skillsDir), { tools, specLang, projectPath });
  // Scaffold de los métodos (specs/ del SDD): contenido del proyecto, va con cualquier asistente.
  await copyMethodScaffolds(methods, projectPath);

  const block = await chalcBlock(CATALOG, { projectPath, skills, mcps, methods, roles, architecture, specLang, skillsDir: rel(layout.skillsDir) });
  await writeManagedBlock(join(projectPath, ...layout.rulesFile), block, { root: projectPath });
  // Los comandos explícitos: el tablero (spec 021, R9) y la spec (spec 024, R20).
  await writeCommands(projectPath, target, specLang);
  // Cada rol, además, como agente propio del asistente, con el modelo de su nivel (spec 050, R7, R13).
  await writeAgentFiles(projectPath, CATALOG, target, { roles, skills, specLang });
  // Stryker disable next-line ArrayDeclaration: quitar el bloque de un archivo inexistente no escribe nada
  for (const legacy of hooks.legacyFiles || []) await removeManagedBlock(join(projectPath, ...legacy), { root: projectPath });
  await hooks.afterCommand?.(opts);

  if (mcps.length) await writeMcp(projectPath, layout, hooks.mcpServers ? hooks.mcpServers(mcps) : mcps, force);

  await writeManifest(projectPath, target, { stacks, skills, mcps, methods, specLang, architecture });
  return { plan, written: true };
}
