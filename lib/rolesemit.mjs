// lib/rolesemit.mjs — las instrucciones de cada rol dentro del repo equipado (spec 034, R2).
// Responsabilidad ÚNICA: escribir `.chalc/roles/<rol>.md` y el alcance de los roles cerrados, que lee la guarda.
// Razón de cambio: dónde viven, dentro del repo, los datos de los roles.
//
// Cada asistente recibe los roles a su manera (`.claude/agents/`, un bloque en AGENTS.md…). Esta copia no es de
// ninguno: es la que nombra la orden de despacho, para que un rol lanzado con OTRO agente lea lo mismo.

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closedScopes, loadRoles } from './roles.mjs';
import { SCOPES_REL } from '../catalog/gate/lib/guard-scope.mjs';
import { roleText } from './targetkit/roles.mjs';

const CATALOG = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'catalog');

/** Dónde quedan las instrucciones de `id`, con '/'. */
export const roleFileRel = (id) => `.chalc/roles/${id}.md`;

async function writeRel(projectPath, rel, text) {
  const dest = join(projectPath, ...rel.split('/'));
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, text, 'utf8');
  return rel;
}

/** Escribe las instrucciones de todos los roles y el alcance de los cerrados en `projectPath`. Devuelve { written }. */
export async function emitRoles(projectPath, { skills = [], specLang = '' } = {}) {
  const roles = await loadRoles();
  const written = [];
  for (const role of roles) {
    const { text } = await roleText(CATALOG, role, { skills, specLang });
    written.push(await writeRel(projectPath, roleFileRel(role.id), text));
  }
  written.push(await writeRel(projectPath, SCOPES_REL, `${JSON.stringify(closedScopes(roles), null, 2)}\n`));
  return { written };
}
