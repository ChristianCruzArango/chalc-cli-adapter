// lib/guardfile.mjs — un archivo JSON de configuración del usuario, leído y cambiado sin pisar nada (spec 023, R4;
// spec 050, R16). Responsabilidad ÚNICA: decir si se puede tocar y aplicarle un cambio puro. Razón de cambio: qué
// cuenta como «no se puede tocar». Qué se cambia lo deciden `guardsettings.mjs` y `guardhooks.mjs`.
//
// Toda la E/S pasa por `projectfs.mjs`: no se sigue ningún enlace —ni el archivo ni sus carpetas—, que en un repo
// clonado podría llevar la escritura fuera del proyecto. Un JSON demasiado profundo tampoco se toca.

import { join } from 'node:path';
import { readProjectRegularFile, removeProjectPath, writeProjectFile } from './projectfs.mjs';
import { safeParseProjectJson, safeStringifyProjectJson, warnTooDeep } from './safemerge.mjs';

export const MISSING = Symbol('missing');

/** Cómo acabó un cambio: el archivo cambió, ya estaba así, o no se puede tocar. */
export const UPDATE = Object.freeze({ changed: 'changed', same: 'same', invalid: 'invalid' });

const at = (projectPath, rel) => join(projectPath, ...rel.split('/'));

/** El JSON de `rel` (con '/'); MISSING si no existe y se puede crear; null si no se puede leer o hay un enlace. */
export async function readJson(projectPath, rel) {
  const file = await readProjectRegularFile(projectPath, at(projectPath, rel));
  if (file.status === 'missing') return MISSING;
  if (file.status !== 'ok') return null;
  const parsed = safeParseProjectJson(file.text);
  if (parsed.status === 'too-deep') { warnTooDeep(rel); return null; }
  return parsed.status === 'ok' ? parsed.value : null;
}

// Escribe el objeto, o borra el archivo si quedó vacío. Devuelve si se pudo.
async function store(projectPath, rel, settings) {
  const path = at(projectPath, rel);
  if (!Object.keys(settings).length) return (await removeProjectPath(projectPath, path)).ok;
  const serialized = safeStringifyProjectJson(settings);
  if (serialized.status !== 'ok') { warnTooDeep(rel); return false; }
  return (await writeProjectFile(projectPath, path, serialized.text)).ok;
}

/**
 * Aplica `change(objeto)` → `{ settings, changed }`, o null si no entiende su forma, al archivo `rel`. Un objeto que
 * queda vacío borra el archivo. Con `dryRun` dice qué pasaría sin escribir. Devuelve un estado de `UPDATE`.
 */
export async function updateJson(projectPath, rel, change, { dryRun = false } = {}) {
  const current = await readJson(projectPath, rel);
  const result = change(current === MISSING ? {} : current);
  if (!result) return UPDATE.invalid;
  if (!result.changed) return UPDATE.same;
  if (dryRun) return UPDATE.changed;
  return await store(projectPath, rel, result.settings) ? UPDATE.changed : UPDATE.invalid;
}
