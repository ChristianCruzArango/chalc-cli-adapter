// Spec 044, R30 y R35. Contexto acotado del elemento y del proyecto, sin seguir enlaces.
import { readdir } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';
import { cmp, inspectDirChain, readProjectFile, resolveInsideRoot } from './fsutil.mjs';
import { realItemPath } from './itemlinks.mjs';
import { isPortableRelPath, shouldSkip } from './workspace.mjs';

// El mismo filtro que la copia del runner. El presupuesto de visitas incluye carpetas vacías.
async function* regularFiles(root, start) {
  const pending = [start];
  let budget = 20000;
  while (pending.length) {
    const rel = pending.pop();
    const dir = join(root, rel);
    if (rel && (await inspectDirChain(root, dir)).status !== 'ok') continue;
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries.sort((a, b) => cmp(a.name, b.name))) {
      if (--budget < 0) return;
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (shouldSkip(entry.name.toLowerCase(), path.toLowerCase())) continue;
      if (entry.isFile()) yield path;
      else if (entry.isDirectory()) pending.push(path);
    }
  }
}

export async function projectTree(root, { max = 300 } = {}) {
  const paths = [];
  for await (const path of regularFiles(root, '')) paths.push(path);
  return paths.sort(cmp).slice(0, Math.max(0, max));
}

function isSource(path) {
  if (!isPortableRelPath(path) || path.includes('\\')) return false;
  const lower = path.toLowerCase();
  return !lower.startsWith('.chalc/evals-out/') && !lower.split('/').some(s => s === '..' || s === '.' || shouldSkip(s, lower));
}

// R40: un elemento enlazado dentro del proyecto se lee por su ruta real, sujeta al mismo filtro.
async function* sourcePaths(root, item) {
  for (const listed of item.paths ?? [item.path]) {
    if (!isSource(listed)) continue;
    const { ok, path } = await realItemPath(root, item.kind, listed);
    if (!ok || (path !== listed && !isSource(path))) continue;
    yield path;
    const folder = posix.basename(path) === 'SKILL.md' ? posix.dirname(path) : path;
    if (item.kind === 'skill' && folder !== '.') yield* regularFiles(root, folder);
  }
}

export async function itemSources(root, item, { maxFiles = 20, maxBytes = 64 * 1024 } = {}) {
  const sources = [];
  const seen = new Set();
  for await (const path of sourcePaths(root, item)) {
    if (sources.length >= maxFiles || maxBytes <= 0) break;
    if (seen.has(path)) continue;
    seen.add(path);
    const full = resolveInsideRoot(root, path);
    if (!full || (posix.dirname(path) !== '.' && (await inspectDirChain(root, dirname(full))).status !== 'ok')) continue;
    const { text } = await readProjectFile(root, full, { maxBytes, followLinks: false });
    if (text === null || text.includes('\0') || text.includes('\uFFFD')) continue;
    maxBytes -= Buffer.byteLength(text);
    sources.push({ path, text });
  }
  return sources.sort((a, b) => cmp(a.path, b.path));
}
