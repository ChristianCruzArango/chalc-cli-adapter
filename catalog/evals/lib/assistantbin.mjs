// assistantbin.mjs — encontrar el binario de un asistente (spec 044, R50). Responsabilidad ÚNICA: buscarlo en el
// `PATH` SIN ejecutarlo y sin fiarse del proyecto: se ignoran las entradas vacías o relativas y todo lo que caiga
// dentro del repo, también a través de un enlace. Un repo clonado no puede colar un `claude`.
// Razón de cambio: las reglas de búsqueda de binarios.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { constants } from 'node:fs';
import { access, realpath, stat } from 'node:fs/promises';
import { delimiter, extname, isAbsolute, join, resolve } from 'node:path';
import { envValue } from './childenv.mjs';
import { isRealInsideRoot } from './fsutil.mjs';

const IS_WINDOWS = process.platform === 'win32';
const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD';

const realOf = async (path) => { try { return await realpath(path); } catch { return null; } };

async function isExecutable(file, isWindows) {
  try {
    if (!(await stat(file)).isFile()) return false;
    await access(file, isWindows ? constants.F_OK : constants.X_OK);
    return true;
  } catch { return false; }
}

// En Windows el script sin extensión que deja npm es para otra shell: solo valen las de PATHEXT.
function fileNames(bin, env, isWindows) {
  if (!isWindows) return [bin];
  const exts = (envValue(env, 'PATHEXT') || DEFAULT_PATHEXT).split(';').map((ext) => ext.trim()).filter(Boolean);
  const own = extname(bin).toLowerCase();
  return own && exts.some((ext) => ext.toLowerCase() === own) ? [bin] : exts.map((ext) => bin + ext);
}

function searchDirs(env, isWindows) {
  const dirs = envValue(env, 'PATH').split(delimiter);
  return (isWindows ? dirs.map((dir) => dir.replace(/^"(.*)"$/, '$1')) : dirs).filter((dir) => dir && isAbsolute(dir));
}

async function outsideProject(path, roots) {
  const real = await realOf(path);
  return real !== null && !roots.some((root) => isRealInsideRoot(root, real) || isRealInsideRoot(root, resolve(path)));
}

/** Ruta absoluta de `bin` en el `PATH` de `env`, o `null`. Con `root`, nada de dentro del proyecto cuenta. */
export async function findBinary(bin, { env = process.env, root, isWindows = IS_WINDOWS } = {}) {
  if (typeof bin !== 'string' || !bin.trim()) return null;
  const roots = root ? [resolve(root), await realOf(root)].filter(Boolean) : [];
  const files = isAbsolute(bin) ? [bin]
    : searchDirs(env, isWindows).flatMap((dir) => fileNames(bin, env, isWindows).map((name) => join(dir, name)));
  for (const file of files) {
    if (await isExecutable(file, isWindows) && await outsideProject(file, roots)) return file;
  }
  return null;
}
