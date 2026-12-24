// itemlinks.mjs — ruta real de un elemento enlazado dentro del proyecto (spec 044, R40).
// Responsabilidad ÚNICA: traducir las rutas del inventario a su ruta real cuando la carpeta de una skill
// o el archivo de un agente o comando es un enlace interno, y señalar los enlaces que salen del proyecto.
// Razón de cambio: qué partes de un elemento pueden ser un enlace.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { lstat, realpath, stat } from 'node:fs/promises';
import { dirname, posix, relative, resolve, sep } from 'node:path';
import { inspectDirChain, isRealInsideRoot, resolveInsideRoot } from './fsutil.mjs';

const FILE_KINDS = new Set(['agent', 'command']);
const UNSAFE = Object.freeze({ ok: false, reason: 'unsafe' });
const OUTSIDE = Object.freeze({ ok: false, reason: 'unsafe', cause: 'link-outside' });

// La parte del elemento que puede ser un enlace: la carpeta de la skill o el archivo del agente o comando.
function entryOf(kind, rel) {
  if (typeof rel !== 'string') return null;
  if (kind === 'skill' && posix.basename(rel) === 'SKILL.md' && posix.dirname(rel) !== '.') {
    return { rel: posix.dirname(rel), tail: '/SKILL.md', isDir: true };
  }
  return FILE_KINDS.has(kind) ? { rel, tail: '', isDir: false } : null;
}

// En un archivo solo él puede ser un enlace: las carpetas que lo contienen deben ser regulares.
async function isLinkedFile(root, full) {
  try { if (!(await lstat(full)).isSymbolicLink()) return false; } catch { return false; }
  const parent = dirname(full);
  return parent === resolve(root) || (await inspectDirChain(root, parent)).status === 'ok';
}

// En una skill vale el enlace de su carpeta o el de una carpeta superior. Sin enlaces la ruta no se
// reescribe: `realpath` puede devolver otra forma del mismo nombre (mayúsculas, nombres cortos).
async function isLinkedDir(root, full) {
  return (await inspectDirChain(root, full)).status === 'unsafe';
}

async function realEntry(root, full) {
  try { return await Promise.all([realpath(root), realpath(full)]); } catch { return null; }
}

async function isDirectory(path) {
  try { return (await stat(path)).isDirectory(); } catch { return false; }
}

/**
 * Ruta real de `rel`. Sin enlaces, o si el enlace está roto, devuelve `rel` tal cual y las comprobaciones
 * estrictas de quien lee deciden. `from` y `to` indican la parte enlazada y su destino.
 */
export async function realItemPath(root, kind, rel) {
  const same = { ok: true, path: rel };
  const entry = entryOf(kind, rel);
  const full = entry && resolveInsideRoot(root, entry.rel);
  if (!full || !await (entry.isDir ? isLinkedDir : isLinkedFile)(root, full)) return same;
  const resolved = await realEntry(root, full);
  if (!resolved) return same;
  const [realRoot, real] = resolved;
  if (!isRealInsideRoot(realRoot, real)) return OUTSIDE;
  const to = relative(realRoot, real).split(sep).join('/');
  if (to === entry.rel) return same;
  if (entry.isDir && !await isDirectory(real)) return UNSAFE;
  return { ok: true, path: to + entry.tail, from: entry.rel, to };
}

/** El elemento con sus rutas reales sin duplicar y los alias `{ from, to }` de cada enlace interno. */
export async function realItem(root, item) {
  const paths = new Set();
  const aliases = [];
  for (const rel of item.paths) {
    const found = await realItemPath(root, item.kind, rel);
    if (!found.ok) return found;
    paths.add(found.path);
    if (found.from) aliases.push({ from: found.from, to: found.to });
  }
  return { ok: true, item: { ...item, paths: [...paths] }, aliases };
}

/** Las rutas del inventario más sus rutas reales: en una copia materializada todas son carpetas reales. */
export async function withRealPaths(root, item) {
  if (!Array.isArray(item?.paths)) return item;
  const paths = new Set(item.paths);
  for (const rel of item.paths) {
    const found = await realItemPath(root, item.kind, rel);
    if (found.ok) paths.add(found.path);
  }
  return { ...item, paths: [...paths] };
}
