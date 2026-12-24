// Target: Cursor
//   - AGENTS.md                              (instrucciones del proyecto, estándar agents.md; bloque gestionado — spec 021)
//   - .cursor/rules/chalc-skill-<id>.mdc     (alwaysApply:false: puntero al skill, se carga por su description)
//   - .cursor/mcp.json                       (servidores MCP, clave "mcpServers")
//   - .chalc/skills/<id>/                    (skills copiados)
//   - .cursor/agents/<rol>.md                (cada rol como agente propio, con el modelo de su nivel)
//   - .chalc.json                            (manifiesto)
//
// Cursor lee AGENTS.md (documentación oficial): principios, arquitectura, métodos y roles van ahí, como en el
// resto de harness. En `.cursor/rules/` queda solo lo que AGENTS.md no sabe hacer: una regla por skill que Cursor
// carga cuando su descripción aplica. Las reglas `chalc-*.mdc` de versiones anteriores se retiran; las del usuario,
// no.

import { join } from 'node:path';
import { ensureProjectDir, writeProjectFile } from '../lib/projectfs.mjs';
import * as kit from '../lib/targetkit.mjs';
import { agentPlanLines } from '../lib/targetkit/agentfiles.mjs';
import { applyAgentsTarget } from '../lib/targetkit/agentstarget.mjs';

export const label = 'Cursor';

const rulesDirOf = (projectPath) => join(projectPath, '.cursor', 'rules');

/** Renderiza las reglas `.cursor/rules/chalc-skill-<id>.mdc` sin escribir en disco: `[{ id, path, content }]`. */
export async function renderSkillRules({ CATALOG, skills = [], specLang = '' }) {
  const metas = await Promise.all(skills.map((s) => kit.readSkillMeta(CATALOG, s)));
  const text = kit.blockText(specLang);
  return metas.map((m) => {
    const path = `.cursor/rules/chalc-skill-${m.id}.mdc`;
    return {
      id: path,
      path,
      content: kit.mdc({
        description: m.description || m.name,
        alwaysApply: false,
        body: text.skillRuleBody(m.name, m.id)
      })
    };
  });
}

// Una regla por skill, que se carga por su description cuando aplica (el cuerpo apunta al contenido real).
async function writeSkillRules({ projectPath, CATALOG, skills, specLang }) {
  for (const rule of await renderSkillRules({ CATALOG, skills, specLang })) {
    await writeProjectFile(projectPath, join(projectPath, ...rule.path.split('/')), rule.content);
  }
}

// Quita las reglas chalc de una corrida anterior (no las del usuario).
async function cleanOldRules({ projectPath }) {
  const rulesDir = rulesDirOf(projectPath);
  if (!(await ensureProjectDir(projectPath, rulesDir)).ok) return;
  await kit.cleanPrefixed(rulesDir, 'chalc-', '.mdc', { projectPath });
}

const plan = ({ skills, mcps, methods, roles = [] }) => [
  ...skills.map((s) => `skill     .cursor/rules/chalc-skill-${s}.mdc  (+ .chalc/skills/${s})`),
  ...agentPlanLines('cursor', roles),
  ...methods.map((me) => kit.methodPlanLine(me)),
  ...mcps.map((m) => `mcp       .cursor/mcp.json  ::  ${m.id}`),
  'rules     AGENTS.md',
  ...kit.commandPlanLines('cursor'),
  'manifest  .chalc.json'
];

export const apply = (opts) => applyAgentsTarget('cursor', opts, { plan, beforeSkills: cleanOldRules, afterCommand: writeSkillRules });
