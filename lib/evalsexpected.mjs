// lib/evalsexpected.mjs — huellas esperadas de lo que escribiría cada asistente soportado al equipar
// (spec 044, R2k). Responsabilidad ÚNICA: calcular en memoria las huellas de los demás asistentes
// reutilizando los renderizadores reales de `lib/targetkit/*` y `targets/*`, sin escribir en disco.
// Razón de cambio: que un asistente añada o cambie un artefacto proyectado por chalc.

import { TARGET_LAYOUT } from './targetfiles.mjs';
import { renderCommands } from './targetkit/commands.mjs';
import { tomlMcpServers } from './targetkit/formats.mjs';
import { AGENT_FILE_TARGETS, agentHookLines, renderRoleAgent } from './targetkit/agentfiles.mjs';
import { renderRole, roleModel } from './targetkit/roles.mjs';
import { formatMcpServer } from '../targets/copilot.mjs';
import { renderSkillRules } from '../targets/cursor.mjs';
import { readTeamConfig } from '../catalog/team/lib/config.mjs';
import { digestOf } from '../catalog/gate/lib/integrity.mjs';
import { configDigest, treeDigest } from '../catalog/evals/lib/digest.mjs';
import { realDirInsideRoot, resolveInsideRoot } from '../catalog/evals/lib/fsutil.mjs';
import { parseTomlMcpConfig } from '../catalog/evals/lib/toml.mjs';

const TARGETS = Object.keys(TARGET_LAYOUT);

function expectedMcpConfig(target, mcp) {
  if (TARGET_LAYOUT[target].mcpFormat === 'toml') {
    return parseTomlMcpConfig(tomlMcpServers([mcp]))[mcp.id];
  }
  return target === 'copilot' ? formatMcpServer(mcp.server) : mcp.server;
}

async function expectedSkills(projectPath, targetName, skills) {
  const ownDir = TARGET_LAYOUT[targetName].skillsDir.join('/');
  const otherDirs = [...new Set(Object.values(TARGET_LAYOUT).map((layout) => layout.skillsDir.join('/')))]
    .filter((dir) => dir !== ownDir);
  const entries = [];
  for (const id of skills) {
    const dir = resolveInsideRoot(projectPath, `${ownDir}/${id}`);
    const realDir = dir ? await realDirInsideRoot(projectPath, dir) : null;
    if (!realDir) continue;
    const digest = await treeDigest(realDir);
    if (!digest) continue;
    for (const otherDir of otherDirs) {
      entries.push({ kind: 'skill', id, path: `${otherDir}/${id}`, digest });
    }
  }
  return entries;
}

function expectedCommands(targetName, specLang) {
  const entries = [];
  for (const target of TARGETS) {
    if (target === targetName) continue;
    for (const cmd of renderCommands(target, specLang)) {
      entries.push({ kind: 'command', id: cmd.id, path: cmd.path, digest: digestOf(cmd.content) });
    }
  }
  return entries;
}

async function expectedAgents(projectPath, targetName, { catalogDir, roles, skills, specLang }) {
  if (targetName === 'claude') return [];
  const entries = [];
  for (const role of roles) {
    if (!role?.summary) continue;
    const rendered = await renderRole(catalogDir, role, { skills, specLang, model: await roleModel(projectPath, role.id) });
    entries.push({ kind: 'agent', id: role.id, path: rendered.path, digest: digestOf(rendered.content) });
  }
  return entries;
}

// Los roles como agentes de los demás asistentes (spec 050). También los del equipado: chalc no pisa un agente del
// usuario con el nombre de un rol, así que la huella sale de lo que chalc escribiría y nunca de lo que hay en disco.
async function expectedAgentFiles(projectPath, { catalogDir, roles, skills, specLang }) {
  const config = await readTeamConfig(projectPath);
  const entries = [];
  for (const target of AGENT_FILE_TARGETS) {
    for (const role of roles) {
      if (!role?.summary) continue;
      // Con la guarda instalada el agente lleva la línea que la activa (spec 050, R16): la huella también.
      const hooks = await agentHookLines(projectPath, target, role.id);
      const { path, content } = await renderRoleAgent(catalogDir, target, role, { config, skills, specLang, hooks });
      entries.push({ kind: 'agent', id: role.id, path, digest: digestOf(content) });
    }
  }
  return entries;
}

async function expectedCursorRules(targetName, { catalogDir, skills, specLang }) {
  if (targetName === 'cursor' || !skills.length) return [];
  const rules = await renderSkillRules({ CATALOG: catalogDir, skills, specLang });
  return rules.map((rule) => ({
    kind: 'instructions',
    id: rule.id,
    path: rule.path,
    digest: digestOf(rule.content)
  }));
}

function expectedMcps(targetName, mcps) {
  const entries = [];
  for (const mcp of mcps) {
    if (!mcp.server) continue;
    for (const target of TARGETS) {
      if (target === targetName) continue;
      const entry = {
        kind: 'mcp',
        id: mcp.id,
        path: TARGET_LAYOUT[target].mcpFile.join('/'),
        digest: configDigest(expectedMcpConfig(target, mcp))
      };
      if (mcp.mcpKind) entry.mcpKind = mcp.mcpKind;
      entries.push(entry);
    }
  }
  return entries;
}

/**
 * Calcula las huellas esperadas para todos los asistentes distintos de `targetName` sin escribir en disco.
 */
export async function expectedForOtherTargets(projectPath, { targetName, skills = [], mcps = [], roles = [], specLang = '', catalogDir }) {
  const uniqueSkills = [...new Set(skills)];
  return [
    ...await expectedSkills(projectPath, targetName, uniqueSkills),
    ...expectedCommands(targetName, specLang),
    ...await expectedAgents(projectPath, targetName, { catalogDir, roles, skills: uniqueSkills, specLang }),
    ...await expectedAgentFiles(projectPath, { catalogDir, roles, skills: uniqueSkills, specLang }),
    ...await expectedCursorRules(targetName, { catalogDir, skills: uniqueSkills, specLang }),
    ...expectedMcps(targetName, mcps)
  ];
}
