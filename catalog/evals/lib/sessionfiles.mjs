// sessionfiles.mjs — dónde guarda cada asistente las sesiones de un proyecto (spec 044, R47). Responsabilidad
// ÚNICA: listar los registros del proyecto, del más reciente al más antiguo, sin seguir enlaces.
// Razón de cambio: que un asistente cambie la ubicación de sus sesiones.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { lstat, readdir, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { cmp } from './fsutil.mjs';
import { openSession } from './sessionlines.mjs';

const MAX_FILES = 20_000;
const MAX_HEAD_BYTES = 256 * 1024;   // La primera línea de Codex trae sus instrucciones base (unos 20 KB).

/** El nombre de la carpeta de un proyecto en `~/.claude/projects`. */
export const claudeFolderName = (root) => root.replace(/[^A-Za-z0-9]/g, '-');

async function entriesOf(dir) {
  try { return await readdir(dir, { withFileTypes: true }); } catch { return []; }
}

// La ruta escrita y la real: el asistente anota la que tenía al arrancar.
async function rootPaths(root) {
  const full = resolve(root);
  return [...new Set([full, await realpath(full).catch(() => full)])];
}

async function withStats(paths, sinceMs) {
  const files = [];
  for (const path of paths) {
    const info = await lstat(path).catch(() => null);
    if (info?.isFile() && info.mtimeMs >= sinceMs) files.push({ path, bytes: info.size, mtimeMs: info.mtimeMs });
  }
  return files.sort((a, b) => b.mtimeMs - a.mtimeMs || cmp(a.path, b.path));
}

async function claudeFiles(root, home, sinceMs) {
  const paths = [];
  for (const path of await rootPaths(root)) {
    const dir = join(home, '.claude', 'projects', claudeFolderName(path));
    if (!(await lstat(dir).catch(() => null))?.isDirectory()) continue;
    for (const entry of await entriesOf(dir)) if (entry.isFile() && entry.name.endsWith('.jsonl')) paths.push(join(dir, entry.name));
  }
  return withStats([...new Set(paths)], sinceMs);
}

// `sessions/AAAA/MM/DD/*.jsonl`: profundidad y número de archivos acotados.
async function codexPaths(dir, depth = 0, found = []) {
  for (const entry of await entriesOf(dir)) {
    if (found.length >= MAX_FILES) break;
    const path = join(dir, entry.name);
    if (entry.isDirectory() && depth < 3) await codexPaths(path, depth + 1, found);
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) found.push(path);
  }
  return found;
}

async function codexCwd(path) {
  const handle = await openSession(path);
  if (!handle) return null;
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(MAX_HEAD_BYTES), 0, MAX_HEAD_BYTES, 0);
    const end = buffer.subarray(0, bytesRead).indexOf(0x0a);
    const meta = JSON.parse(buffer.subarray(0, end === -1 ? bytesRead : end).toString('utf8'));
    const cwd = meta?.payload?.cwd ?? meta?.cwd;
    return typeof cwd === 'string' && cwd ? resolve(cwd) : null;
  } catch { return null; } finally { await handle.close().catch(() => {}); }
}

async function codexFiles(root, home, sinceMs) {
  const fold = (path) => (process.platform === 'win32' ? path.toLowerCase() : path);
  const roots = new Set((await rootPaths(root)).map(fold));
  const files = [];
  for (const file of await withStats(await codexPaths(join(home, '.codex', 'sessions')), sinceMs)) {
    const cwd = await codexCwd(file.path);
    if (cwd && roots.has(fold(cwd))) files.push(file);
  }
  return files;
}

const LISTS = { claude: claudeFiles, codex: codexFiles };

/** Los registros del proyecto en ese asistente (`[{ path, bytes, mtimeMs }]`), o `null` si no está soportado. */
export async function sessionFiles({ root, home, assistant, sinceMs = 0 }) {
  return Object.hasOwn(LISTS, assistant) ? LISTS[assistant](root, home, sinceMs) : null;
}
