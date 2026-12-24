// hooks.mjs — ubicaciones y clasificación de hooks de proyecto (spec 044, R1e, R1h, R2f, R2i, R2r).
// Responsabilidad ÚNICA: declarar los archivos de hooks soportados y determinar si todos los comandos
// declarados para un evento de hook de Claude pertenecen a la lista blanca exacta de herramientas de chalc
// (chalc nunca escribe hooks de Cursor). Razón de cambio: archivos o comandos oficiales de hooks de chalc.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { parseJsoncObject } from './jsonc.mjs';

export const HOOK_FILES = ['.claude/settings.json', '.claude/settings.local.json'];
export const CURSOR_HOOKS_FILE = '.cursor/hooks.json';

// R2i: lista blanca exacta de los 4 comandos de chalc (con `/` o `\`, sin metacaracteres ni `..`).
const CHALC_HOOK_COMMANDS = new Set([
  'node .chalc/gate/guard.mjs',
  'node .chalc/gate/record.mjs',
  'node .chalc/gate.mjs --fast',
  'node .chalc/live/record.mjs'
]);

const isChalcHook = (hook) => hook.type === 'command'
  && CHALC_HOOK_COMMANDS.has(hook.command.replace(/\\/g, '/'));

// Devuelve true si hay comandos y todos son de chalc, false si no hay comandos, o null si hay alguno ajeno/inválido.
function checkGroups(groups) {
  try {
    const hooks = groups.flatMap((group) => group.hooks || []);
    return hooks.every(isChalcHook) ? hooks.length > 0 : null;
  } catch {
    return null;
  }
}

// R1h, R2r: lee y parsea (JSONC) cada archivo de hooks como mucho una vez por corrida usando `cache`.
async function hooksFromFile(rel, readTextFn, cache) {
  if (cache?.has(rel)) return cache.get(rel);
  let hooks = null;
  try {
    const parsed = parseJsoncObject(await readTextFn(rel));
    if (parsed?.hooks && typeof parsed.hooks === 'object' && !Array.isArray(parsed.hooks)) {
      hooks = parsed.hooks;
    }
  } catch {
    hooks = null;
  }
  cache?.set(rel, hooks);
  return hooks;
}

/**
 * R2f, R2i, R2r: un evento de hook es gestionado si TODOS sus comandos (en `settings.json` y
 * `settings.local.json`) están en la lista blanca de chalc y existe al menos uno.
 */
export async function isManagedHook(eventId, readTextFn, cache = null) {
  let found = false;
  for (const rel of HOOK_FILES) {
    const hooks = await hooksFromFile(rel, readTextFn, cache);
    if (!hooks || !Object.hasOwn(hooks, eventId)) continue;
    const result = checkGroups(hooks[eventId]);
    if (result === null) return false;
    found = found || result;
  }
  return found;
}
