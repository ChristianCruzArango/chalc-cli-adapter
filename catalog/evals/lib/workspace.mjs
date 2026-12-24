// workspace.mjs — copia temporal aislada y neutralización de personalizaciones (spec 044, R13, R14).
// Responsabilidad ÚNICA: copiar el proyecto a una carpeta temporal sin tocar el repo original (excluyendo
// `.git`, `node_modules` y `.chalc/evals-out`, materializando enlaces internos y descartando externos/rotos),
// escribir `setup.files` de forma segura y retirar la personalización evaluada en la copia para línea base.
// Razón de cambio: reglas de aislamiento, copia o neutralización por tipo de personalización.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { copyFile, lstat, mkdir, mkdtemp, readdir, realpath, rm, stat, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import {
  FORBIDDEN_KEYS,
  cmp,
  inspectRegularDir,
  readSafeFile,
  realDirInsideRoot,
  realPathInsideRoot,
  resolveInsideRoot,
  writeAtomicFile
} from './fsutil.mjs';
import { parseJsoncObject } from './jsonc.mjs';
import { LAYOUT } from './layout.mjs';

const START = '<!-- chalc:start -->';
const END = '<!-- chalc:end -->';
const MAX_COPY_DEPTH = 32;
const MAX_COPY_FILES = 20000;
const RM_OPTS = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 };
const WIN_RESERVED_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;
const MCP_KEY_BY_PATH = new Map(Object.values(LAYOUT).map((entry) => [entry.mcpFile.join('/'), entry.mcpKey]));

export const shouldSkip = (name, rel) => name === '.git' || name === 'node_modules' || rel === '.chalc/evals-out';

export function isPortableRelPath(relPath) {
  if (typeof relPath !== 'string' || !relPath || relPath.includes('\0')) return false;
  for (const segment of relPath.split(/[\\/]/)) {
    if (!segment || segment.includes(':') || WIN_RESERVED_RE.test(segment)) return false;
  }
  return true;
}

// Copia un enlace simbólico solo si su destino real queda dentro de `root`; materializa su contenido.
async function copySymlinkEntry(root, entry, state) {
  const realTarget = await realPathInsideRoot(root, entry.src);
  if (!realTarget) return;
  let info;
  try { info = await stat(realTarget); } catch { return; }
  if (info.isFile()) {
    await copyFile(realTarget, entry.dst);
    state.copied += 1;
    return;
  }
  if (info.isDirectory() && entry.depth < state.maxDepth && !entry.ancestors.has(realTarget)) {
    await mkdir(entry.dst, { recursive: true });
    state.dirs.push({
      src: realTarget,
      dst: entry.dst,
      rel: entry.rel,
      depth: entry.depth + 1,
      ancestors: new Set([...entry.ancestors, realTarget])
    });
  }
}

// Copia una entrada del proyecto dentro de `destDir` si es archivo regular, carpeta regular o enlace interno.
async function copyTreeEntry(root, cur, name, state) {
  const childRel = cur.rel ? `${cur.rel}/${name}` : name;
  if (shouldSkip(name, childRel)) return;
  const childSrc = join(cur.src, name);
  const childDst = join(cur.dst, name);
  let info;
  try { info = await lstat(childSrc); } catch { return; }
  if (info.isSymbolicLink()) {
    await copySymlinkEntry(root, { src: childSrc, dst: childDst, rel: childRel, depth: cur.depth, ancestors: cur.ancestors }, state);
  } else if (info.isDirectory() && cur.depth < state.maxDepth) {
    await mkdir(childDst, { recursive: true });
    state.dirs.push({ src: childSrc, dst: childDst, rel: childRel, depth: cur.depth + 1, ancestors: new Set([...cur.ancestors, childSrc]) });
  } else if (info.isFile()) {
    await copyFile(childSrc, childDst);
    state.copied += 1;
  }
}

/**
 * Copia el contenido seguro de `root` en `destDir` de forma iterativa sin `.git`, `node_modules`
 * ni `.chalc/evals-out`; materializa enlaces simbólicos internos e ignora enlaces externos o rotos.
 */
export async function copyProjectInto(root, destDir, { maxDepth = MAX_COPY_DEPTH, maxFiles = MAX_COPY_FILES } = {}) {
  const realRoot = await realpath(root);
  await mkdir(destDir, { recursive: true });
  const stack = [{ src: realRoot, dst: destDir, rel: '', depth: 0, ancestors: new Set([realRoot]) }];
  const state = { copied: 0, dirs: [], maxDepth };
  while (stack.length && state.copied < maxFiles) {
    const cur = stack.pop();
    let names;
    try { names = (await readdir(cur.src)).sort(cmp); } catch { continue; }
    state.dirs = [];
    for (const name of names) {
      await copyTreeEntry(root, cur, name, state);
      if (state.copied >= maxFiles) break;
    }
    for (let i = state.dirs.length - 1; i >= 0; i -= 1) stack.push(state.dirs[i]);
  }
}

/** Crea una copia temporal aislada de `root` y devuelve `{ dir, cleanup }`. */
export async function copyProject(root, opts) {
  const dir = await mkdtemp(join(tmpdir(), 'chalc-eval-ws-'));
  const cleanup = () => rm(dir, RM_OPTS);
  try {
    await copyProjectInto(root, dir, opts);
    return { dir, cleanup };
  } catch (err) {
    await cleanup().catch(() => {});
    throw err;
  }
}

// Escribe atómicamente dentro de `dir`, incluso para archivos en la raíz de `dir` (donde `dirname(full) === dir`).
export function writeInsideDir(dir, full, content, options) {
  const base = resolve(dir);
  const parent = dirname(resolve(full));
  const anchor = parent === base ? dirname(base) : base;
  return writeAtomicFile(anchor, parent, basename(full), content, options);
}

/** Escribe el mapa `setup.files` dentro de `dir` validando rutas portables (sin escapes, enlaces ni nombres reservados). */
export async function writeSetupFiles(dir, files) {
  if (!files || typeof files !== 'object' || Array.isArray(files)) return { ok: true };
  for (const [relPath, content] of Object.entries(files)) {
    if (typeof content !== 'string' || !isPortableRelPath(relPath)) return { ok: false, reason: 'unsafe' };
    const full = resolveInsideRoot(dir, relPath);
    if (!full) return { ok: false, reason: 'unsafe' };
    const written = await writeInsideDir(dir, full, content);
    if (!written) return { ok: false, reason: 'unsafe' };
  }
  return { ok: true };
}

function resolveItemPaths(dir, paths) {
  const resolved = [];
  for (const rel of paths) {
    if (typeof rel !== 'string') return null;
    const norm = rel.replace(/\\/g, '/');
    const full = resolveInsideRoot(dir, norm);
    if (!full) return null;
    resolved.push({ rel: norm, full });
  }
  return resolved;
}

// R40: una carpeta de skill enlazada dentro de `dir` se retira junto con su carpeta real.
// Devuelve qué borrar (`null` si no es seguro): un enlace que sale de `dir` o está roto no se toca.
async function skillRemovals(dir, folder) {
  let info;
  try { info = await lstat(folder); } catch (err) {
    return err.code === 'ENOENT' ? {} : null;
  }
  if (info.isSymbolicLink()) {
    const realDir = await realDirInsideRoot(dir, folder);
    return realDir ? { realDir, link: folder } : null;
  }
  return (await inspectRegularDir(dir, folder)).status === 'ok' ? { realDir: folder } : null;
}

// Se comprueban todas las carpetas antes de borrar: el enlace y su carpeta real pueden venir en cualquier orden.
async function neutralizeSkills(dir, entries) {
  const base = resolve(dir);
  const removals = [];
  for (const { full } of entries) {
    const folder = basename(full) === 'SKILL.md' ? dirname(full) : full;
    const found = resolve(folder) === base ? null : await skillRemovals(dir, folder);
    if (!found) return { ok: false, reason: 'unsafe' };
    removals.push(found);
  }
  for (const { realDir, link } of removals) {
    if (realDir) await rm(realDir, RM_OPTS);
    if (link) await unlink(link);
  }
  return { ok: true };
}

async function neutralizeRegularFiles(dir, entries) {
  for (const { full } of entries) {
    let info;
    try { info = await lstat(full); } catch (err) {
      if (err.code === 'ENOENT') continue;
      return { ok: false, reason: 'unsafe' };
    }
    if (!info.isFile() || !(await realPathInsideRoot(dir, full))) return { ok: false, reason: 'unsafe' };
    await rm(full, { force: true, maxRetries: 10, retryDelay: 100 });
  }
  return { ok: true };
}

async function neutralizeMcp(dir, id, entries) {
  if (entries.some(({ rel }) => rel.endsWith('.toml'))) return { ok: false, reason: 'unsupported' };
  if (typeof id !== 'string' || !id || FORBIDDEN_KEYS.has(id)) return { ok: false, reason: 'unsafe' };
  for (const { rel, full } of entries) {
    const read = await readSafeFile(dir, full);
    if (read.status === 'unsafe') return { ok: false, reason: 'unsafe' };
    if (read.status === 'missing') continue;
    const parsed = parseJsoncObject(read.text);
    if (!parsed) return { ok: false, reason: 'invalid' };
    const key = MCP_KEY_BY_PATH.get(rel) || (Object.hasOwn(parsed, 'mcpServers') ? 'mcpServers' : 'servers');
    const servers = parsed[key];
    if (servers && typeof servers === 'object' && !Array.isArray(servers) && Object.hasOwn(servers, id)) {
      delete servers[id];
      if (!(await writeInsideDir(dir, full, JSON.stringify(parsed, null, 2)))) {
        return { ok: false, reason: 'unsafe' };
      }
    }
  }
  return { ok: true };
}

function keepManagedBlockOnly(text) {
  const norm = text.replace(/\r\n/g, '\n');
  const from = norm.indexOf(START);
  const to = norm.indexOf(END);
  if (from < 0 || to < from || norm.indexOf(START, from + START.length) >= 0 || norm.indexOf(END, to + END.length) >= 0) {
    return '';
  }
  return `${norm.slice(from, to + END.length)}\n`;
}

async function neutralizeInstructions(dir, entries) {
  for (const { full } of entries) {
    const read = await readSafeFile(dir, full);
    if (read.status === 'unsafe') return { ok: false, reason: 'unsafe' };
    if (read.status === 'missing') continue;
    const kept = keepManagedBlockOnly(read.text);
    if (!(await writeInsideDir(dir, full, kept))) return { ok: false, reason: 'unsafe' };
  }
  return { ok: true };
}

/** Retira la personalización `item` dentro de la copia `dir` para correr la línea base (R14). */
export async function neutralize(dir, item) {
  if (!item || typeof item.kind !== 'string' || !Array.isArray(item.paths) || !item.paths.length) {
    return { ok: false, reason: 'invalid' };
  }
  const entries = resolveItemPaths(dir, item.paths);
  if (!entries) return { ok: false, reason: 'unsafe' };
  if (item.kind === 'skill') return neutralizeSkills(dir, entries);
  if (item.kind === 'agent' || item.kind === 'command') return neutralizeRegularFiles(dir, entries);
  if (item.kind === 'mcp') return neutralizeMcp(dir, item.id, entries);
  if (item.kind === 'instructions') return neutralizeInstructions(dir, entries);
  return { ok: false, reason: 'unsupported' };
}
