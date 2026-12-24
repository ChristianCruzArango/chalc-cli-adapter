// reviewclean.mjs — quien revisa no escribe (spec 050, R1–R5). Responsabilidad ÚNICA: decir qué cambió en una
// carpeta de trabajo respecto del commit que se entregó. Razón de cambio: qué cuenta como un cambio de la revisión.
//
// Este archivo lo emite chalc dentro de `.chalc/team/lib/`. No edites aquí: se regenera al equipar el repo.
//
// Es la garantía que no depende de ningún asistente: da igual con qué herramienta se escribió el cambio (un
// editor, un `sed -i`, otro asistente sin guarda), aquí se ve lo que quedó en disco. Lo que el proyecto ignora en
// git no cuenta: ahí dejan sus resultados las herramientas de chalc.

import { git } from './git.mjs';

/** El rol con el que queda registrada una revisión que tocó lo que no debía: no es de nadie que revise. */
export const SCOPE_ROLE = 'alcance';

/** Lo único que escribe quien revisa: su bitácora. Ruta exacta: nada que se le parezca pasa. */
export const REVIEW_LOG = '.chalc/review.md';
/**
 * Lo que escriben las herramientas de chalc mientras se revisa (el tablero, la memoria, el portón, las sondas, la
 * medición, la evidencia): no es de quien revisa, y lo que importa de ello ya lo protege la huella del paquete.
 * Una entrada que acaba en `/` es una carpeta; las demás, un archivo exacto.
 */
export const TOOL_PATHS = Object.freeze([
  '.chalc/live.json', '.chalc/activity.jsonl', '.chalc/usage.json', '.chalc/usage.lock/', '.chalc/memory/state.json',
  '.chalc/team/ledger.jsonl', '.chalc/team/status.json', '.chalc/team/orders/',
  '.chalc/design-out/', '.chalc/probe-out/', '.chalc/evidence/', '.chalc/evals-out/',
  '.chalc/gate.md', '.chalc/gate.state.json'
]);
const ofTool = (path) => TOOL_PATHS.some((own) => (own.endsWith('/') ? path.startsWith(own) : path === own));
const allowed = (path) => path === REVIEW_LOG || ofTool(path);
// El commit viene del registro, que es un archivo: solo un identificador puede llegar a git.
const COMMIT = /^[0-9a-f]{7,64}$/i;
// Sin poder preguntarle a git no se sabe qué cambió, y eso no es «nada cambió».
const UNKNOWN = Object.freeze(['.']);

const pathsOf = (out) => out.split('\0').filter(Boolean);

/** Las rutas que cambiaron en `worktree` desde el commit `head` (modificadas, borradas, nuevas o ya commiteadas), ordenadas. */
export function reviewChanges(worktree, head) {
  if (typeof head !== 'string' || !COMMIT.test(head)) return [...UNKNOWN];
  const tracked = git(worktree, ['diff', '--name-only', '--no-renames', '-z', head, '--']);
  const fresh = git(worktree, ['ls-files', '--others', '--exclude-standard', '-z']);
  if (!tracked.ok || !fresh.ok) return [...UNKNOWN];
  return [...new Set([...pathsOf(tracked.out), ...pathsOf(fresh.out)])].filter((path) => !allowed(path)).sort();
}
