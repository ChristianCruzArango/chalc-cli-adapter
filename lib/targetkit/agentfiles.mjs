// lib/targetkit/agentfiles.mjs — cada rol como agente propio de Codex, Copilot, Cursor y Antigravity (spec 050, R7,
// R8, R13, R14). Responsabilidad ÚNICA: el archivo de agente de cada asistente. Razón de cambio: cómo define un
// asistente sus agentes de proyecto. El de Claude Code lo escribe `writeRole` (roles.mjs).
//
// Formatos y rutas de la documentación oficial de cada uno (2026-12-23). El de Antigravity, probado en vivo con su
// CLI 1.6.4 (2026-12-24); los demás, leídos y no probados. Las
// instrucciones son las mismas que recibe Claude Code (`roleText`); AGENTS.md solo nombra a cada rol y dice dónde leerlas.
//
// No se pisa nada del usuario: un archivo sin la marca de chalc se deja como está, y nunca se escribe a través de un
// enlace, que podría llevar fuera del proyecto.

import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { modelFor, readTeamConfig } from '../../catalog/team/lib/config.mjs';
import { assertSafeId } from '../ids.mjs';
import { t } from '../i18n.mjs';
import { writeProjectFile } from '../projectfs.mjs';
import { isClosedRole } from '../roles.mjs';
import { readJson } from '../guardfile.mjs';
import { roleHookFile, roleHookLine, runsRoleGuard } from '../guardhooks.mjs';
import { MANAGED_MARK, tomlString, yamlScalar } from './formats.mjs';
import { blockText } from './blocktext.mjs';
import { roleText } from './roles.mjs';

const TOML_MARK = `# ${MANAGED_MARK}`;
const MARKDOWN_MARK = `<!-- ${MANAGED_MARK}`;

function codexAgent({ role, description, text, model, code }) {
  return [
    `${TOML_MARK}: ${blockText(code).managedNote}`,
    `name = ${tomlString(role.id)}`,
    `description = ${tomlString(description)}`,
    ...(model ? [`model = ${tomlString(model)}`] : []),
    `developer_instructions = ${tomlString(text)}`,
    ''
  ].join('\n');
}

// `extra`: las líneas de frontmatter que solo entiende ese asistente; `hooks`, las que activan su guarda.
const markdownAgent = (extra = () => []) => ({ role, description, text, model, code, hooks = [] }) => [
  '---',
  `name: ${yamlScalar(role.id)}`,
  `description: ${yamlScalar(description)}`,
  ...(model ? [`model: ${yamlScalar(model)}`] : []),
  ...extra(role),
  ...hooks,
  '---', '',
  `${MARKDOWN_MARK}: ${blockText(code).managedNote} -->`, '',
  text
].join('\n');

// Quien no puede escribir código va sin `edit`; `execute` le hace falta para correr chalc y firmar en su bitácora.
// Quien no escribe NADA, ni bitácora, solo coordina: necesita `agent` para lanzar a los demás. Sale del contrato.
const coordinates = (role) => !(role.writes || []).length;
const copilotTools = (role) => (isClosedRole(role) ? [`tools: [read, search, execute${coordinates(role) ? ', agent' : ''}]`] : []);

// Antigravity: sin `tools:` un agente propio recibe solo un conjunto mínimo de lectura, y ningún rol podría escribir
// ni correr comandos. Los nombres son los de su documentación para migrar agentes de Claude Code, probados en vivo; lo
// que no tiene equivalente no se emite, porque un nombre mal escrito cuelga el agente. Quien coordina lanza a los
// demás con `invoke_subagent`.
const ANTIGRAVITY_TOOLS = Object.freeze({
  Read: ['read_file'], Grep: ['read_file'], Glob: ['read_file'],
  Bash: ['run_command', 'manage_task'], Write: ['write_file'], Edit: ['edit_file']
});
function antigravityTools(role) {
  const own = (Array.isArray(role.tools) ? role.tools : []).flatMap((tool) => (Object.hasOwn(ANTIGRAVITY_TOOLS, tool) ? ANTIGRAVITY_TOOLS[tool] : []));
  const names = [...new Set(own)];
  return names.length ? [`tools: [${[...names, ...(coordinates(role) ? ['invoke_subagent'] : [])].join(', ')}]`] : [];
}

// Cursor no lleva `readonly: true`: también quita la shell que cambia estado, y quien revisa no podría firmar en
// `.chalc/review.md`. Ahí y en Antigravity, lo que garantiza la revisión es `team.mjs verdict`.
const FORMATS = {
  codex: { folder: '.codex/agents', extension: '.toml', mark: TOML_MARK, render: codexAgent },
  copilot: { folder: '.github/agents', extension: '.agent.md', mark: MARKDOWN_MARK, render: markdownAgent(copilotTools) },
  cursor: { folder: '.cursor/agents', extension: '.md', mark: MARKDOWN_MARK, render: markdownAgent() },
  antigravity: { folder: '.agents/agents', extension: '.md', mark: MARKDOWN_MARK, render: markdownAgent(antigravityTools) }
};

/** Los asistentes cuyos agentes escribe este módulo. */
export const AGENT_FILE_TARGETS = Object.keys(FORMATS);

/** Dónde lee `target` el agente del rol `id`, con '/'. Lanza si `id` no es un identificador simple. */
export const agentFile = (target, id) => `${FORMATS[target].folder}/${assertSafeId(id, 'role id')}${FORMATS[target].extension}`;

/** Las líneas `agent     <archivo>` del plan de `target`. */
export const agentPlanLines = (target, roles = []) => roles.map((role) => `agent     ${agentFile(target, role.id)}`);

/** El contenido del agente en el formato de `target`: `agent` es { role, description, text, model, code }. */
export const renderAgent = (target, agent) => FORMATS[target].render(agent);

/** El agente del rol en `target`, con el modelo de su nivel en `config`, sin escribir en disco: `{ path, content }`. `hooks`: las líneas que activan su guarda. */
export async function renderRoleAgent(CATALOG, target, role, { config = {}, skills = [], specLang = '', hooks = [] } = {}) {
  const { code, text } = await roleText(CATALOG, role, { skills, specLang });
  const model = modelFor(config, role.id, undefined, target);
  return { path: agentFile(target, role.id), content: renderAgent(target, { role, description: role.summary[code], text, model, code, hooks }) };
}

const lstatOrNull = (path) => lstat(path).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });

// La marca cuenta solo al principio de una línea: un texto del usuario que la nombra no lo convierte en archivo de chalc.
async function isOurs(path, mark) {
  const content = await readFile(path, 'utf8').catch(() => '');
  return content.split('\n').some((line) => line.startsWith(mark));
}

// Por qué no se puede escribir `rel`: { key, path } del aviso, o null si se puede. Se mira tramo a tramo con `lstat`,
// que no sigue enlaces; un tramo que no existe deja libre el resto.
async function writeProblem(projectPath, rel, mark) {
  const parts = rel.split('/');
  for (let depth = 1; depth <= parts.length; depth += 1) {
    const path = parts.slice(0, depth).join('/');
    const stats = await lstatOrNull(join(projectPath, path));
    if (!stats) return null;
    if (stats.isSymbolicLink()) return { key: 'kitAgentLink', path };
    if (depth < parts.length ? !stats.isDirectory() : !stats.isFile()) return { key: 'kitAgentKept', path };
  }
  return await isOurs(join(projectPath, rel), mark) ? null : { key: 'kitAgentKept', path: rel };
}

/** ¿Existe el agente del rol `id` de `target`, lo escribió chalc y se llega a él sin enlaces? */
export async function ownsAgentFile(projectPath, target, id) {
  const rel = agentFile(target, id);
  // Primero las carpetas: con un archivo en el sitio de una, mirar el agente daría ENOTDIR.
  if (await writeProblem(projectPath, rel, FORMATS[target].mark)) return false;
  return await lstatOrNull(join(projectPath, rel)) !== null;
}

// Las líneas de frontmatter que activan la guarda del rol `id` en `target`: las usa quien escribe el agente y quien
// calcula su huella (los evals), para que coincidan. Volver a equipar no apaga la guarda de Antigravity (spec 050, R16): si el rol tiene su archivo de hooks, su agente
// lo sigue nombrando. Ponerla y quitarla es de `guardtargets.mjs`.
export async function agentHookLines(projectPath, target, id) {
  if (target !== 'antigravity') return [];
  return runsRoleGuard(await readJson(projectPath, roleHookFile(id)), id) ? [roleHookLine(id)] : [];
}

/**
 * Escribe cada rol como agente de `target` en `projectPath`, con el modelo de su nivel si hay uno declarado. Lo que no
 * se puede escribir se deja intacto y se avisa, una vez por ruta. Devuelve las rutas escritas.
 */
export async function writeAgentFiles(projectPath, CATALOG, target, { roles = [], skills = [], specLang = '' } = {}) {
  const files = roles.map((role) => ({ role, rel: agentFile(target, role.id) }));
  const config = await readTeamConfig(projectPath);
  const written = [];
  const notices = new Set();
  for (const { role, rel } of files) {
    const problem = await writeProblem(projectPath, rel, FORMATS[target].mark);
    if (problem) { notices.add(t(problem.key, problem.path)); continue; }
    const hooks = await agentHookLines(projectPath, target, role.id);
    const { content } = await renderRoleAgent(CATALOG, target, role, { config, skills, specLang, hooks });
    if ((await writeProjectFile(projectPath, join(projectPath, rel), content)).ok) written.push(rel);
  }
  for (const notice of notices) console.warn(`  ! ${notice}`);
  return written;
}
