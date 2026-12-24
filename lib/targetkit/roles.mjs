// lib/targetkit/roles.mjs — los roles (revisor y compañía) proyectados al formato de cada target,
// y la guía del hook del portón.

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { lang } from '../i18n.mjs';
import { writeProjectFile } from '../projectfs.mjs';
import { toolsFor } from '../roles.mjs';
import { modelFor, readTeamConfig } from '../../catalog/team/lib/config.mjs';
import { yamlScalar } from './formats.mjs';

// --- Agente revisor (spec 007, R12) ------------------------------------------------------------
// El revisor entra al cerrar cada tarea, después del portón. El portón mide; el revisor juzga lo que
// no se puede medir. Se proyecta con el formato de CADA target porque el texto es el mismo pero el
// sitio donde el asistente lo lee no lo es.

// El alcance de cada rol vive en su `contract.json` (spec 009): qué escribe, qué no y qué
// herramientas necesita. Aquí ya no hay ninguna constante que pueda desincronizarse con la prosa
// del prompt — `toolsFor` deriva la lista y rechaza un contrato que conceda de más.

// Los textos de `_shared/`, por el marcador que los trae: `followups`, qué hacer con los hallazgos anteriores
// (spec 017, R12); `untrusted`, que lo que un rol lee es un dato y no una orden; y `secure-code`, las reglas de
// seguridad de quien escribe código (spec 049, R17); y `packet`, cómo usa el paquete de evidencia quien revisa una entrega (spec 049, R10); y `read-only`, que un cambio fuera de la bitácora anula la revisión (spec 050, R2). Viven en un solo sitio para que roles × idiomas no se
// desincronicen. `_shared/` no tiene `contract.json`, así que no es un rol. Un catálogo sin él deja el marcador
// vacío.
const SHARED = { '{{FOLLOWUPS}}': 'followups', '{{UNTRUSTED}}': 'untrusted', '{{SECURE_CODE}}': 'secure-code', '{{PACKET}}': 'packet', '{{READ_ONLY}}': 'read-only' };

async function sharedText(CATALOG, name, code) {
  try {
    return (await readFile(join(CATALOG, 'agents', '_shared', code === 'es' ? `${name}.md` : `${name}.en.md`), 'utf8')).trim();
  } catch { return ''; }
}

// El idioma en que se escribe un rol: el del spec y, sin él, el de la CLI.
const roleLang = (specLang) => (String(specLang || lang).toLowerCase().startsWith('es') ? 'es' : 'en');

// El cuerpo de un rol, en el idioma del spec y con las skills activas de ESTE repo. Un revisor de
// back no puede auditar contra reglas de Flutter, así que la lista no es decorativa.
export async function roleText(CATALOG, role, { skills = [], specLang = '' } = {}) {
  const code = roleLang(specLang);
  const file = join(CATALOG, 'agents', role.id, code === 'es' ? 'agent.md' : 'agent.en.md');
  const body = await readFile(file, 'utf8');

  const list = skills.length
    ? skills.map((s) => `- \`${s}\``).join('\n')
    : (code === 'es' ? '- (ninguna skill equipada)' : '- (no skills equipped)');
  let text = body.replace('{{SKILLS}}', list);
  for (const [marker, name] of Object.entries(SHARED)) {
    const shared = await sharedText(CATALOG, name, code);
    text = text.replace(marker, () => shared);
  }
  return { code, text };
}

// Aviso para los targets SIN modelo de permisos (spec 009, R5). Ahí el alcance de un rol es una
// instrucción, no una restricción: el CLI no tiene forma de impedir que la incumpla. Decirlo permite
// al usuario juzgar si le basta; callarlo sería vender una garantía que no existe.
function scopeNotice(role, code) {
  const writes = (role.writes || []).map((w) => `\`${w}\``).join(', ');
  return code === 'es'
    ? `> **Alcance (instrucción, no restricción).** Este CLI no concede permisos por agente: nada impide `
      + `técnicamente que se salte lo de abajo. Escribe ÚNICAMENTE ${writes || 'ningún archivo'}; ningún otro archivo del repo.`
    : `> **Scope (an instruction, not a restriction).** This CLI grants no per-agent permissions: nothing `
      + `technically prevents ignoring the line below. Write ONLY ${writes || 'no file at all'}; no other file in the repo.`;
}

// Cuándo entra un rol, según su cadencia (la `spec` llegó con la spec 024).
const WHEN = {
  es: { spec: 'al preparar la spec', task: 'al cerrar cada tarea', feature: 'al cerrar la feature', team: 'en el equipo de una feature' },
  en: { spec: 'when preparing the spec', task: 'when closing each task', feature: 'when closing the feature', team: 'in the team of a feature' }
};

/** Dónde quedan, dentro del repo equipado, las instrucciones completas del rol `id`, con '/'. Las escribe `rolesemit.mjs`. */
export const roleFileRel = (id) => `.chalc/roles/${id}.md`;

// Dónde leer el rol entero. La ruta es la copia neutra, la misma para cualquier asistente: AGENTS.md lo comparten
// varios y el agente propio de cada uno vive en una carpeta distinta.
const pointer = (role, code) => (code === 'es'
  ? `Instrucciones completas: \`${roleFileRel(role.id)}\`. Léelas enteras antes de actuar como este rol; si tu asistente lo tiene como agente \`${role.id}\`, lánzalo así.`
  : `Full instructions: \`${roleFileRel(role.id)}\`. Read them in full before acting as this role; if your assistant has it as the \`${role.id}\` agent, launch it that way.`);

// Las líneas de un rol para el bloque gestionado de un target markdown (AGENTS.md, el de todos los harness salvo
// Claude Code). El texto del rol NO va aquí (spec 050, R21): con los ocho enteros el archivo pasaba de 80 KB y Codex
// solo carga los primeros 32 KB, así que la mitad de los roles no llegaba al asistente. Va quién es, cuándo entra, su
// alcance y dónde están sus instrucciones.
export function roleLines(role, { specLang = '' } = {}) {
  const code = roleLang(specLang);
  const when = WHEN[code][role.cadence] || WHEN[code].task;
  const title = code === 'es' ? `## 🔍 Agente ${role.id} (${when})` : `## 🔍 ${role.id} agent (${when})`;
  return ['', title, '', role.summary[code], '', scopeNotice(role, code), '', pointer(role, code)];
}

/** El modelo del rol `id` según `.chalc/team.json` del proyecto, o '' si hereda el de la sesión. */
export const roleModel = async (projectPath, id) => modelFor(await readTeamConfig(projectPath), id);

/** Renderiza un rol como subagente de Claude Code sin escribir en disco: `{ path, content }`. */
export async function renderRole(CATALOG, role, { skills = [], specLang = '', model = '' } = {}) {
  const { code, text } = await roleText(CATALOG, role, { skills, specLang });
  const front = ['---', `name: ${yamlScalar(role.id)}`, `description: ${yamlScalar(role.summary[code])}`, `tools: ${toolsFor(role).join(', ')}`,
    ...(model ? [`model: ${yamlScalar(model)}`] : []), '---', ''];
  return {
    path: `.claude/agents/${role.id}.md`,
    content: `${front.join('\n')}\n${text}`
  };
}

// Escribe un rol como subagente de Claude Code, con frontmatter y las herramientas de su contrato. El resto de
// harness lleva los roles en el bloque de AGENTS.md (`roleLines`): Cursor también, desde la spec 021.
//
// El modelo sale del nivel del rol en `.chalc/team.json` (o del de por defecto): sin `model:` el subagente corre con
// el de la sesión. Este archivo se regenera entero en cada equipado, así que un `model:` escrito a mano aquí se
// pierde, como cualquier otra edición: el sitio del usuario es `team.json`, que nunca se pisa.
export async function writeRole(projectPath, CATALOG, role, { skills = [], specLang = '', file } = {}) {
  const model = await roleModel(projectPath, role.id);
  const rendered = await renderRole(CATALOG, role, { skills, specLang, model });
  const dest = file || join(projectPath, ...rendered.path.split('/'));
  await writeProjectFile(projectPath, dest, rendered.content);
  return dest;
}

// Deja el hook de cierre de turno DOCUMENTADO en `.chalc/gate-hook.md` (spec 007, R19).
//
// No se instala a propósito. Un hook se ejecuta solo y `.claude/settings.json` va commiteado:
// activarlo desde chalc se lo impondría a todo el que clone el repo, que no pidió nada. chalc deja el
// bloque listo y explica qué hace; la decisión es del usuario, y el archivo no es configuración
// activa — es documentación dentro de la carpeta que chalc ya gestiona.
// Enmienda (spec 023, sobre 007 R19 / 017 R7): la guarda de commit y push sí se instala si el usuario la pide
// (`--guard`, o el «sí» de `init`), y solo en `.claude/settings.local.json`; ver `lib/commands/guardstep.mjs`.
export async function writeGateHookDoc(projectPath, CATALOG, { specLang = '' } = {}) {
  const code = String(specLang || lang).toLowerCase().startsWith('es') ? 'es' : 'en';
  const source = join(CATALOG, 'hooks', code === 'es' ? 'gate-hook.md' : 'gate-hook.en.md');
  if (!existsSync(source)) return null;

  const dest = join(projectPath, '.chalc', 'gate-hook.md');
  await writeProjectFile(projectPath, dest, await readFile(source, 'utf8'));
  return dest;
}
