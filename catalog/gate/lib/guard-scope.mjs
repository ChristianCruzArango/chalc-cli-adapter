// guard-scope.mjs — el alcance de escritura de los roles que solo revisan. Responsabilidad ÚNICA: dado el evento
// de una herramienta que escribe, decir si el rol que la usa puede tocar ese archivo. Razón de cambio: cómo se
// compara una ruta con el contrato de un rol.
//
// Este archivo lo emite chalc dentro de `.chalc/gate/lib/`. No edites aquí: ajusta `.chalc/gate.json`.
//
// Claude Code manda `agent_type` (el nombre del subagente) en cada evento que ocurre dentro de uno: con eso se
// sabe QUIÉN escribe. Qué puede escribir sale de `role-scopes.json`, que chalc genera desde los contratos al
// equipar; ahí solo están los roles cerrados (todo prohibido salvo lo suyo). Sin ese archivo, o si no se
// entiende, no hay veredicto: la guarda nunca rompe el turno.
//
// Cubre las herramientas de escritura, no Bash: un `sed -i` o un `cat >` no pasan por aquí. Eso lo detecta después
// la evidencia del portón, que deja de valer en cuanto cambia el código.

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { isPlainObject } from './data.mjs';
import { RULES } from './rules.mjs';

/** Dónde deja chalc el alcance de los roles cerrados: `{ rol: [ruta exacta, …] }`. */
export const SCOPES_REL = '.chalc/gate/role-scopes.json';

// Qué campo de cada herramienta dice el archivo que escribe.
const WRITE_FIELDS = Object.freeze({ Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' });

/** Las herramientas de escritura que mira esta regla: el `matcher` del hook tiene que cubrirlas. */
export const WRITE_TOOLS = Object.freeze(Object.keys(WRITE_FIELDS));

// Lo que `role` puede escribir, o null si no es un rol cerrado.
async function allowedFor(root, role) {
  try {
    const scopes = JSON.parse(await readFile(join(root, ...SCOPES_REL.split('/')), 'utf8'));
    return isPlainObject(scopes) && Object.hasOwn(scopes, role) && Array.isArray(scopes[role]) ? scopes[role] : null;
  } catch { return null; }
}

// ¿`dir` es un worktree de ESTE repo? Su `.git` es un archivo que apunta a `<repo>/.git/worktrees/<nombre>`.
// Se comparan rutas reales: en Windows git escribe la larga y el temporal llega en formato corto.
function worktreeOf(dir, root) {
  try {
    const link = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(join(dir, '.git'), 'utf8'))?.[1];
    return Boolean(link) && realpathSync.native(dirname(dirname(resolve(dir, link)))) === realpathSync.native(join(root, '.git'));
  } catch { return false; }
}

// La raíz del repo equipado que contiene `file`: la del proyecto, o la del worktree de una spec, que vive en una
// carpeta hermana y lleva su propio portón. OTRO repo equipado del disco no cuenta: su bitácora no es de este
// rol. Sin ninguna, la del proyecto: la ruta queda fuera y se deniega.
function equippedRoot(file, root) {
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
    if (dir === root) return dir;
    if (existsSync(join(dir, '.chalc', 'gate.mjs')) && worktreeOf(dir, root)) return dir;
  }
  return root;
}

/** `deny` si un rol cerrado escribe fuera de lo suyo; null si la acción no es de esta regla o está permitida. */
export async function scopeVerdict(event, { root }) {
  const role = event?.agent_type;
  const path = event?.tool_input?.[WRITE_FIELDS[event?.tool_name]];
  if (typeof role !== 'string' || typeof path !== 'string') return null;
  const allowed = await allowedFor(root, role);
  if (!allowed) return null;
  const top = resolve(root);
  const file = resolve(top, path);
  const rel = relative(equippedRoot(file, top), file).split(sep).join('/');
  return allowed.includes(rel) ? null : { decision: 'deny', rule: RULES.guardRoleWrite, data: { role, path } };
}
