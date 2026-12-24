// lib/targetkit.mjs — utilidades compartidas por los targets (Codex, Antigravity, Cursor, Copilot…).

import { lstat, readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { assertSafeId } from './ids.mjs';
import { t } from './i18n.mjs';
import { copyIntoProject, ensureProjectDir, fallbackRoot, readProjectRegularFile, recordProjectSkip, removeProjectPath, resolveProjectDir, writeProjectFile } from './projectfs.mjs';
import { safeParseProjectJson, safeStringifyProjectJson, warnTooDeep } from './safemerge.mjs';
import { renderMutationSkill } from './toolskill.mjs';
import { readJsonOrKeep, backupBeforeReplace } from './userdata.mjs';
import { skillDir } from './userstore.mjs';
import { riskyFrontmatterKeys } from './skillsource/risk.mjs';
import { hashDir } from './install.mjs';
import { START, END, MANAGED_MARK, frontmatterValue } from './targetkit/formats.mjs';
import { roleLines } from './targetkit/roles.mjs';
import { blockText } from './targetkit/blocktext.mjs';
import { contentLang } from './contentlang.mjs';
export { blockText } from './targetkit/blocktext.mjs';
export { START, END, TOML_START, TOML_END, MANAGED_MARK, writeManagedBlock, removeManagedBlock, tomlMcpServers, yamlScalar, mdc } from './targetkit/formats.mjs';
export { roleText, roleLines, writeRole, writeGateHookDoc } from './targetkit/roles.mjs';
export { planLabel, planNote, methodPlanLine } from './targetkit/plan.mjs';
export { LIVE_COMMAND, liveCommandFile, writeLiveCommand } from './targetkit/livecommand.mjs';
export { SPEC_COMMAND, specCommandFile, writeSpecCommand } from './targetkit/speccommand.mjs';
export { commandPlanLines, writeCommands } from './targetkit/commands.mjs';

// Skills globales que SIEMPRE deben aplicarse (regla global.json). Si vienen equipadas, el bloque del
// asistente abre con un mandato prominente: que no queden como un bullet más entre 18 skills.
export const MANDATORY_SKILLS = ['clean-code', 'minimal-implementation', 'solid-principles', 'modular-architecture'];

// Referencia a docs/architecture.md en el archivo del asistente: lo apunta a leer la arquitectura
// acordada ANTES de crear/mover archivos. Devuelve null si el doc no existe (no inventa la referencia).
export function architectureBlock(projectPath, name = '', specLang = '') {
  if (!existsSync(join(projectPath, 'docs', 'architecture.md'))) return null;
  const tx = blockText(specLang);
  return tx.architecture + (name ? tx.agreedArchitecture(name) : '') + tx.architectureBody;
}

// Bloque de "Principios obligatorios (siempre)" para el archivo del asistente. Devuelve null si el
// proyecto no trae las skills globales (no inventa el mandato donde no corresponde). Bilingüe.
export function mandatoryPrinciplesBlock(skills = [], specLang = '') {
  if (MANDATORY_SKILLS.filter((s) => skills.includes(s)).length < 2) return null;
  return blockText(specLang).principles.join('\n');
}

// Lee name + description del frontmatter de un SKILL.md del catálogo.
export async function readSkillMeta(CATALOG, id) {
  id = assertSafeId(id, 'skill id');
  const f = join(skillDir(CATALOG, id), 'SKILL.md');
  let name = id, description = '';
  if (existsSync(f)) {
    const fm = (await readFile(f, 'utf8')).match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (fm) {
      name = frontmatterValue(fm[1], 'name') || name;
      description = frontmatterValue(fm[1], 'description');
    }
  }
  return { id, name, description };
}

// Copia los skills (contenido real) a una carpeta neutra del proyecto.
//
// `tools` (spec 011, R9) trae el stack del repo y lo que la tabla resolvió para él. Con eso, la
// skill `mutation-testing` llega ATERRIZADA —su comando, su reporte, su instalación— en vez de con
// una tabla de nueve lenguajes de los que ocho no aplican. Sin `tools`, se copia tal cual: las demás
// skills no llevan marcadores y no deben tocarse.
// Lo que se va a copiar al proyecto ¿es lo que quedó bloqueado? El hash esperado sale del manifiesto
// de la skill (instaladas) o de `skills-lock.json` (las del catálogo sin manifiesto). Si no coincide,
// alguien cambió la skill después de instalarla: se avisa, no se bloquea —el mantenedor puede estar
// editándola—, y el test de sincronía del lock obliga a registrarlo antes de publicar.
async function verifySkill(CATALOG, id) {
  const src = skillDir(CATALOG, id);
  let expected = '';
  try { expected = JSON.parse(await readFile(join(src, '.chalc-skill.json'), 'utf8')).contentSha256 || ''; } catch {
    try { expected = JSON.parse(await readFile(join(dirname(CATALOG), 'skills-lock.json'), 'utf8')).builtins?.[id]?.contentSha256 || ''; } catch { /* sin lock */ }
  }
  if (expected && expected !== await hashDir(src)) {
    console.warn(`  ! ${t('kitSkillHashMismatch', id)}`);
  }
  await warnRiskyThirdParty(src, id);
}

// S6: una skill de TERCEROS (con manifiesto de instalación) que declara `allowed-tools` o `hooks` amplía lo
// que el asistente hace sin preguntar en el repo: se avisa cada vez que se copia. Las del catálogo propio,
// revisadas en este repo, no llevan manifiesto y no generan ruido.
async function warnRiskyThirdParty(src, id) {
  if (!existsSync(join(src, '.chalc-skill.json'))) return;
  const keys = await riskyFrontmatterKeys(src);
  if (keys.length) console.warn(`  ! ${t('instRiskyFrontmatter', id, keys.join(', '))}`);
}

// Marca de lo que chalc genera. Lo que la lleva es de chalc y se reemplaza al equipar; lo que no,
// puede ser del usuario y se respalda antes de tocarlo.
const SKILL_MARK_FILE = '.chalc-managed';

// Copia cada skill del catálogo LIMPIA (sin mezclar con lo que hubiera). Una carpeta homónima que no
// lleva la marca de chalc es del usuario: se respalda en `.chalc/backups/` antes de reemplazarla.
// La nota de la marca va en el idioma del spec: vive en el repo del usuario (spec 022, C2).
export async function copySkills(CATALOG, skills, destDir, { tools = null, specLang = '', projectPath = dirname(dirname(destDir)) } = {}) {
  if (!skills.length) return;
  const root = existsSync(projectPath) ? projectPath : fallbackRoot(destDir);
  if (!(await ensureProjectDir(root, destDir)).ok) return;
  for (const skill of skills) {
    const s = assertSafeId(skill, 'skill id');
    const dest = join(destDir, s);
    const existing = await lstat(dest).catch(() => null);
    if (existing) {
      if (existing.isDirectory() && (await readProjectRegularFile(root, join(dest, SKILL_MARK_FILE))).status !== 'ok') {
        await backupBeforeReplace(root, dest, 'notOursSkill');
      }
      if (!(await removeProjectPath(root, dest)).ok) continue;
    }
    await verifySkill(CATALOG, s);
    await copyIntoProject(root, skillDir(CATALOG, s), dest);
    await renderSkillInPlace(root, dest, tools);
    await writeProjectFile(root, join(dest, SKILL_MARK_FILE), `${MANAGED_MARK} — ${blockText(specLang).managedNote}\n`);
  }
}

// Una skill puede traer `SKILL.template.md`: entonces su `SKILL.md` se DERIVA de la tabla de
// herramientas para el stack de este repo (spec 011, R9).
//
// La plantilla y el documento conviven a propósito. `SKILL.md` está commiteado ya renderizado —con
// la tabla completa y sin marcadores— porque el catálogo no es solo material de reparto: es también
// lo que se lee al desarrollar chalc, donde `mutation-testing` es una skill activa. Un archivo lleno
// de `{{MARCADORES}}` sería inservible ahí. Un test verifica que los dos no puedan divergir.
//
// Una plantilla RENDERIZADA no viaja al repo del usuario: allí solo confundiría. Sin `tools` no hay render y
// la skill se copia tal cual, plantilla incluida (spec 022, C13: se retira por diseño, no por convención).
async function renderSkillInPlace(projectPath, skillPath, tools) {
  const template = join(skillPath, 'SKILL.template.md');
  if (!tools) return;
  const tpl = await readProjectRegularFile(projectPath, template);
  if (tpl.status !== 'ok') return;
  await writeProjectFile(projectPath, join(skillPath, 'SKILL.md'), renderMutationSkill(tpl.text, tools));
  await removeProjectPath(projectPath, template);
}

// Copia el scaffold de cada método (p. ej. specs/ del SDD) al proyecto, sin sobrescribir lo del usuario.
export async function copyMethodScaffolds(methods, projectPath) {
  for (const me of methods || []) {
    if (me.scaffoldDir && existsSync(me.scaffoldDir)) {
      await copyIntoProject(projectPath, me.scaffoldDir, projectPath, { overwrite: false });
    }
  }
}

// Lee JSON existente del proyecto respetando anidamiento extremo (no se toca) y sintaxis rota (se respalda).
async function readSafeProjectJson(root, file, fallback) {
  const current = await readProjectRegularFile(root, file);
  if (current.status === 'unsafe') { recordProjectSkip(current.rel, current.reason); return { status: 'skip', value: null, rel: current.rel }; }
  if (current.status === 'missing') return { status: 'ok', value: fallback, rel: current.rel };
  const parsed = safeParseProjectJson(current.text);
  if (parsed.status === 'too-deep') { warnTooDeep(current.rel); return { status: 'skip', value: null, rel: current.rel }; }
  return { status: 'ok', value: parsed.status === 'ok' ? parsed.value : await readJsonOrKeep(file, fallback), rel: current.rel };
}

// Fusiona JSON existente (no pisa otras claves). Uno ilegible se respalda; anidamiento extremo se deja intacto.
export async function mergeJson(file, mutate, { root = fallbackRoot(file) } = {}) {
  const loaded = await readSafeProjectJson(root, file, {});
  if (loaded.status !== 'ok') return;
  let json = loaded.value;
  if (!json || typeof json !== 'object' || Array.isArray(json)) json = {};
  try { mutate(json); } catch (err) {
    if (err instanceof RangeError) { warnTooDeep(loaded.rel); return; }
    throw err;
  }
  const serialized = safeStringifyProjectJson(json);
  if (serialized.status !== 'ok') { warnTooDeep(loaded.rel); return; }
  await writeProjectFile(root, file, serialized.text);
}

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Añade los servidores MCP del catálogo a `file` (clave `key`) SIN pisar uno que el usuario ya
// configuró con el mismo id: ese conserva su env, sus tokens y sus rutas. Con `force` se reemplaza.
export async function mergeMcpServers(file, mcps, { key = 'mcpServers', force = false, root = fallbackRoot(file) } = {}) {
  const kept = [];
  await mergeJson(file, (j) => {
    j[key] = j[key] || {};
    for (const m of mcps) {
      const current = j[key][m.id];
      if (current && !force && !sameJson(current, m.server)) { kept.push(m.id); continue; }
      j[key][m.id] = m.server;
    }
  }, { root });
  for (const id of kept) console.warn(`  ! ${t('kitMcpKept', file, id)}`);
  return kept;
}

// `generatedAt` solo cambia cuando cambia el CONTENIDO: reescribirlo en cada ejecución ensuciaba el diff
// del repo con un manifiesto que decía exactamente lo mismo.
export async function writeManifest(projectPath, target, equipment) {
  const file = join(projectPath, '.chalc.json');
  const body = manifestBody(target, equipment);
  const loaded = await readSafeProjectJson(projectPath, file, null);
  if (loaded.status !== 'ok') return;
  const previous = loaded.value;
  if (previous && JSON.stringify({ ...previous, generatedAt: undefined }) === JSON.stringify({ ...body, generatedAt: undefined })) return;
  await writeProjectFile(projectPath, file, JSON.stringify({ ...body, generatedAt: new Date().toISOString() }, null, 2) + '\n');
}

// La arquitectura acordada, tal como se guarda: el nombre (que es lo que se muestra) y el id si se sabe.
const architectureOf = (architecture) => (architecture?.name
  ? { ...(architecture.id ? { id: assertSafeId(architecture.id, 'architecture id') } : {}), name: String(architecture.name) }
  : null);

// `lang` y `architecture` (spec 018, R6): lo que re-equipar necesita para no cambiar el idioma ni perder
// la arquitectura acordada. El idioma se guarda normalizado (`es`/`en`), como lo usa el resto de chalc.
function manifestBody(target, { stacks, skills, mcps, methods, specLang = '', architecture = null }) {
  const agreed = architectureOf(architecture);
  return {
    lang: contentLang(specLang),
    ...(agreed ? { architecture: agreed } : {}),
    target: assertSafeId(target, 'target'),
    stacks: stacks.map((s) => assertSafeId(s.id, 'stack id')),
    skills: skills.map((s) => assertSafeId(s, 'skill id')),
    mcp: mcps.map((m) => assertSafeId(m.id, 'MCP id')),
    methods: methods.map((m) => {
      const id = assertSafeId(m.id, 'method id');
      const mode = m.mode && m.mode !== 'default' ? assertSafeId(m.mode, 'method mode id') : '';
      return mode ? `${id}:${mode}` : id;
    })
  };
}

// Borra archivos con prefijo gestionado de una carpeta (para no dejar reglas obsoletas).
// Retira las reglas que chalc dejó en una corrida anterior. Una con el prefijo pero SIN la marca de
// chalc puede ser del usuario (o de una versión antigua): se respalda antes de retirarla.
export async function cleanPrefixed(dir, prefix, ext, { projectPath = dirname(dirname(dir)) } = {}) {
  const safeDir = await resolveProjectDir(projectPath, dir);
  if (!safeDir) return;
  for (const f of await readdir(safeDir)) {
    if (!f.startsWith(prefix) || !f.endsWith(ext)) continue;
    const file = join(dir, f);
    const cur = await readProjectRegularFile(projectPath, file);
    if (cur.status === 'ok' && !cur.text.includes(MANAGED_MARK)) await backupBeforeReplace(projectPath, file, 'notOursRule');
    await removeProjectPath(projectPath, file);
  }
}

// --- Bloque gestionado de los targets markdown --------------------------------------------------
// Codex, Antigravity, Cursor y Copilot construyen el mismo bloque (en AGENTS.md); lo que cambia entre ellos es
// dónde quedan sus skills y cómo escribe cada uno sus servidores MCP. La etapa de duplicación de la
// spec 012 lo señaló: diecisiete líneas idénticas entre los tres.
//
// Lo que queda en cada target es lo que de verdad lo distingue. Lo que se comparte es esto, que no
// es una decisión de ningún target sino del formato del bloque de chalc.

// Lo que todo bloque de chalc lleva igual, sea cual sea el target: delante, los principios
// obligatorios y la arquitectura acordada; detrás, los servidores MCP y las reglas de cada método.
// Entre medias cada target pone sus skills a su manera (Claude las carga solo; el resto, por ruta).
export function blockSections({ projectPath, skills = [], mcps = [], methods = [], architecture = null, specLang = '' }) {
  const head = [];
  const principles = mandatoryPrinciplesBlock(skills, specLang);
  if (principles) head.push('', principles);
  const archRef = architectureBlock(projectPath, architecture?.name, specLang);
  if (archRef) head.push('', archRef);
  const tail = [];
  if (mcps.length) tail.push('', `### ${blockText(specLang).mcpServers}`, ...mcps.map((m) => `- \`${m.id}\` — ${m.description || ''}`));
  for (const me of methods) tail.push('', me.rulesText.trim());
  return { head, tail };
}

// `skillsDir`: dónde quedaron las skills en ESTE target (Antigravity las lee de `.agents/skills`).
export async function chalcBlock(CATALOG, {
  projectPath, skills = [], mcps = [], methods = [], roles = [], architecture = null, specLang = '', skillsDir = '.chalc/skills'
} = {}) {
  const tx = blockText(specLang);
  const metas = await Promise.all(skills.map((s) => readSkillMeta(CATALOG, s)));
  const { head, tail } = blockSections({ projectPath, skills, mcps, methods, architecture, specLang });
  const lines = [START, '## ⚙️ Chalc', ...head];
  if (metas.length) {
    lines.push('', `### ${tx.skillsAvailable}`, tx.readWhenNeeded,
      ...metas.map((m) => `- **${m.name}** — ${m.description} → \`${skillsDir}/${m.id}/SKILL.md\``));
  }
  lines.push(...tail);
  // Los roles de revisión: aquí no hay subagentes, así que van como secciones del mismo bloque, con
  // el aviso de que su alcance es una instrucción y no una restricción (spec 009, R5).
  for (const role of roles) lines.push(...await roleLines(CATALOG, role, { skills, specLang }));
  lines.push(END);
  return lines.join('\n');
}
