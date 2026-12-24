// Spec 044, R39. Solo órdenes explícitas sobre archivos de la skill evaluada.
import { stat } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { isProjectFile, realDirInsideRoot, realPathInsideRoot } from './fsutil.mjs';
import { isPortableRelPath } from './workspace.mjs';

export const MAX_ALLOW = 10;
const COMMAND = /^(?:python3?(?: -I)?|node|bash|sh) ((?:\.\/)?(?:(?:\.(?:agents|claude|github|chalc)\/)?skills\/([\p{L}\p{N}_.-]+))\/[\p{L}\p{N}_.\/-]+)(?: \*)?$/u;

export function allowedScript(command, target) {
  if (typeof command !== 'string' || command.includes('..')) return null;
  const match = COMMAND.exec(command);
  if (!match || (target !== match[2] && target !== 'skill:' + match[2])) return null;
  const path = match[1].replace(/^\.\//, '');
  if (!isPortableRelPath(path) || path.split('/').some(part => part.endsWith('.'))) return null;
  const folder = path.split('/').slice(0, path.startsWith('skills/') ? 2 : 3).join('/');
  return { folder, path };
}

// Un archivo de ejemplo no puede convertirse en la orden aprobada, tampoco por diferencias de caja.
export function lintAllow({ allow, target, setup }, add) {
  if (allow === undefined) return;
  if (!Array.isArray(allow) || allow.length > MAX_ALLOW) return add('allow', 'invalid-value');
  const files = new Set(Object.keys(setup?.files ?? {}).map(path =>
    posix.normalize(path.replaceAll('\\', '/')).normalize().toLowerCase()));
  for (const [i, command] of allow.entries()) {
    const script = allowedScript(command, target);
    if (!script || files.has(script.path.normalize().toLowerCase())) add('allow[' + i + ']', 'invalid-value');
  }
}

// La carpeta completa puede ser un alias interno. Sus archivos deben permanecer dentro de ella.
export async function scriptFile(root, script) {
  if (!script) return null;
  const folder = await realDirInsideRoot(root, join(root, script.folder));
  if (!folder || !await isProjectFile(root, join(folder, 'SKILL.md'))) return null;
  const path = await realPathInsideRoot(folder, join(root, script.path));
  if (!path) return null;
  try { return (await stat(path)).isFile() ? path : null; } catch { return null; }
}

export async function lintScriptFiles(root, value, file) {
  const errors = [];
  for (const [i, command] of value.allow.entries()) {
    if (!await scriptFile(root, allowedScript(command, value.target))) {
      errors.push({ file, field: 'allow[' + i + ']', code: 'unsafe' });
    }
  }
  return errors;
}
