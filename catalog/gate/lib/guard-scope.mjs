// guard-scope.mjs — el alcance de escritura de cada rol. Responsabilidad ÚNICA: dado el evento
// de una herramienta que escribe, decir si el rol que la usa puede tocar ese archivo. Razón de cambio: cómo se
// compara una ruta con el contrato de un rol.
//
// Este archivo lo emite chalc dentro de `.chalc/gate/lib/`. No edites aquí: ajusta `.chalc/gate.json`.
//
// Claude Code manda `agent_type` (el nombre del subagente) en cada evento que ocurre dentro de uno: con eso se
// sabe QUIÉN escribe. Qué puede escribir sale de `role-scopes.json`, que chalc genera desde los contratos al
// equipar: un rol cerrado (todo prohibido salvo lo suyo) lleva la lista de lo que escribe; uno abierto, los patrones
// que tiene prohibidos (spec 049, R8). Sin ese archivo, o si no se entiende, no hay veredicto: la guarda nunca rompe
// el turno.
//
// Cubre las herramientas de escritura, no Bash: un `sed -i` o un `cat >` no pasan por aquí. Eso lo detecta después
// la evidencia del portón, que deja de valer en cuanto cambia el código. Por eso tampoco estorba a las herramientas
// de chalc: el portón o las sondas, lanzados por Bash, siguen escribiendo la evidencia que un rol no puede editar.

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { isPlainObject } from './data.mjs';
import { inScope } from './pathglob.mjs';
import { RULES } from './rules.mjs';

/** Dónde deja chalc el alcance: `{ rolCerrado: [ruta exacta, …], rolAbierto: { forbidden: [patrón, …] } }`. */
export const SCOPES_REL = '.chalc/gate/role-scopes.json';

// Qué campo de cada herramienta dice el archivo que escribe.
const WRITE_FIELDS = Object.freeze({ Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' });

/** El parche de Codex: UNA acción que toca varios archivos. `guard-adapt.mjs` deja sus rutas en `file_paths`. */
export const PATCH_TOOL = 'apply_patch';

/** Las herramientas de escritura que mira esta regla: el `matcher` del hook tiene que cubrirlas. */
export const WRITE_TOOLS = Object.freeze(Object.keys(WRITE_FIELDS));

// El alcance de `role` tal como está en el archivo, o null si no aparece.
async function scopeFor(root, role) {
  try {
    const scopes = JSON.parse(await readFile(join(root, ...SCOPES_REL.split('/')), 'utf8'));
    return isPlainObject(scopes) && Object.hasOwn(scopes, role) ? scopes[role] : null;
  } catch { return null; }
}

// ¿Prohíbe este alcance ABIERTO la ruta? Sin distinguir mayúsculas: en macOS y Windows es el mismo archivo.
function forbids(scope, rel) {
  const patterns = Array.isArray(scope?.forbidden) ? scope.forbidden.filter((pattern) => typeof pattern === 'string') : [];
  return inScope(rel.toLowerCase(), patterns.map((pattern) => pattern.toLowerCase()));
}

// La regla que incumple escribir `rel` con ese alcance, o ''.
function brokenRule(scope, rel) {
  if (Array.isArray(scope)) return scope.includes(rel) ? '' : RULES.guardRoleWrite;
  return forbids(scope, rel) ? RULES.guardRoleForbidden : '';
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

// Las rutas que escribe el evento; ninguna si no es de escritura o no se entiende.
function writtenPaths(event) {
  const input = event?.tool_input;
  const paths = event?.tool_name === PATCH_TOOL ? input?.file_paths : [input?.[WRITE_FIELDS[event?.tool_name]]];
  return Array.isArray(paths) ? paths.filter((path) => typeof path === 'string') : [];
}

// La regla que incumple escribir `path` con ese alcance, o ''. `top` es la raíz ya resuelta.
function ruleFor(scope, path, top) {
  const file = resolve(top, path);
  return brokenRule(scope, relative(equippedRoot(file, top), file).split(sep).join('/'));
}

/** `deny` si un rol cerrado escribe fuera de lo suyo, o uno abierto en lo que tiene prohibido; null si la acción no es de esta regla o está permitida. Con varias rutas, basta una fuera. */
export async function scopeVerdict(event, { root }) {
  const role = event?.agent_type;
  const paths = writtenPaths(event);
  if (typeof role !== 'string' || !paths.length) return null;
  const scope = await scopeFor(root, role);
  if (!scope) return null;
  const top = resolve(root);
  for (const path of paths) {
    const rule = ruleFor(scope, path, top);
    if (rule) return { decision: 'deny', rule, data: { role, path } };
  }
  return null;
}
