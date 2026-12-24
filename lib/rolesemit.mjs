// lib/rolesemit.mjs — las instrucciones de cada rol dentro del repo equipado (spec 034, R2).
// Responsabilidad ÚNICA: escribir `.chalc/roles/<rol>.md` y el alcance de escritura de cada uno, que lee la guarda.
// Razón de cambio: dónde viven, dentro del repo, los datos de los roles.
//
// Cada asistente recibe los roles a su manera (`.claude/agents/`, un bloque en AGENTS.md…). Esta copia no es de
// ninguno: es la que nombra la orden de despacho, para que un rol lanzado con OTRO agente lea lo mismo.

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRoles, roleScopes } from './roles.mjs';
import { SCOPES_REL } from '../catalog/gate/lib/guard-scope.mjs';
import { writeProjectFile } from './projectfs.mjs';
import { roleText } from './targetkit/roles.mjs';

const CATALOG = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'catalog');

/** Dónde quedan las instrucciones de `id`, con '/'. */
export const roleFileRel = (id) => `.chalc/roles/${id}.md`;

/** Escribe las instrucciones de todos los roles y su alcance de escritura en `projectPath`. Devuelve { written }. */
export async function emitRoles(projectPath, { skills = [], specLang = '' } = {}) {
  const roles = await loadRoles();
  const written = [];
  // Una ruta insegura (enlace hacia fuera) no se escribe ni entra en el manifiesto de integridad.
  const writeRel = async (rel, text) => {
    const res = await writeProjectFile(projectPath, join(projectPath, ...rel.split('/')), text);
    if (res.ok) written.push(rel);
  };
  for (const role of roles) {
    const { text } = await roleText(CATALOG, role, { skills, specLang });
    await writeRel(roleFileRel(role.id), text);
  }
  await writeRel(SCOPES_REL, `${JSON.stringify(roleScopes(roles), null, 2)}\n`);
  return { written };
}
