// candidates.mjs — ciclo de mejora de una personalización (spec 044, R20, R21).
// Solo las rutas del inventario delimitan la propuesta. Nunca se usan rutas de un
// manifiesto del candidato para decidir qué sobrescribir o quitar del proyecto.

import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { lstat, mkdir, opendir, unlink } from 'node:fs/promises';
import { dirname, join, posix, resolve } from 'node:path';
import { cmp, inspectDirChain, inspectRegularDir, openSafeRead, resolveInsideRoot } from './fsutil.mjs';
import { realItem } from './itemlinks.mjs';
import { copyProject, isPortableRelPath, writeInsideDir } from './workspace.mjs';

const STORE = '.chalc/evals-out/candidates';
const SLOTS = [1, 2, 3, 4, 5];
const KINDS = new Set(['skill', 'agent', 'command', 'instructions', 'hook', 'mcp']);
const MAX_ENTRIES = 5000;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_DIFF_BYTES = 256 * 1024;
const UNSAFE = Object.freeze({ ok: false, reason: 'unsafe' });

// Se conservan los id con subcarpetas. No se normalizan alias de rutas ni nombres
// que Windows interpretaría como otra entrada (puntos o espacios finales).
function validPath(rel) {
  return typeof rel === 'string' && rel.length <= 4096 && isPortableRelPath(rel) && !rel.includes('\\')
    && rel.split('/').every((part) => !/[. ]$/.test(part) && part.toLowerCase() !== '.git');
}

function candidateName(item) {
  if (!KINDS.has(item?.kind) || !validPath(item.id)) return null;
  return `${item.kind}.${item.id}`;
}

export function folderOf(item) {
  const name = candidateName(item);
  if (!name) return null;
  if (!Array.isArray(item.paths) || !item.paths.length || item.paths.length > MAX_ENTRIES) return null;
  for (const rel of item.paths) {
    if (!validPath(rel) || rel.toLowerCase().startsWith('.chalc/evals-out/')) return null;
    if (item.kind === 'skill' && !rel.endsWith('/SKILL.md')) return null;
  }
  return `${STORE}/${name}`;
}

// R40: un elemento enlazado dentro del proyecto se trata por su ruta real, que pasa las mismas reglas
// que una ruta del inventario. Se resuelve en cada operación: un enlace cambiado no se reutiliza.
export async function locateItem(root, item) {
  if (!folderOf(item)) return UNSAFE;
  const real = await realItem(resolve(root), item);
  return real.ok && !folderOf(real.item) ? UNSAFE : real;
}

// R23a: el sondeo solo necesita carpetas válidas. El plan y el diff vuelven a
// validar el árbol completo antes de usarlo. Sin almacén no se sondea cada id.
export async function candidateListing(root) {
  const store = await inspectDirChain(root, join(root, STORE));
  return async (item) => {
    const name = candidateName(item);
    if (store.status !== 'ok' || !name) return [];
    const folder = await inspectDirChain(store.realDir, join(store.realDir, name));
    if (folder.status !== 'ok') return [];
    const numbers = [];
    for (const n of SLOTS) {
      const dir = await inspectRegularDir(folder.realDir, join(folder.realDir, String(n)));
      if (dir.status === 'ok') numbers.push(n);
    }
    return numbers;
  };
}

async function collectFile(root, rel, tree) {
  const opened = await openSafeRead(root, join(root, rel));
  if (opened.status !== 'ok') return false;
  try {
    tree.bytes += opened.size;
    if (tree.bytes > MAX_BYTES) return false;
    const { mode, nlink } = await opened.handle.stat();
    if (nlink !== 1) return false;
    const data = await opened.handle.readFile();
    tree.files.set(rel, { data, mode: mode & 0o777 });
    return true;
  } finally {
    await opened.handle.close();
  }
}

// A diferencia de una foto para puntuar el diff, no se toleran lecturas parciales:
// omitir un archivo ilegible convertiría un error de lectura en una eliminación.
async function collectSkill(root, folder, tree) {
  const stack = [folder];
  while (stack.length) {
    const rel = stack.pop();
    const checked = await inspectRegularDir(root, join(root, rel));
    if (checked.status !== 'ok') return false;
    for await (const entry of await opendir(checked.realDir)) {
      tree.entries += 1;
      const path = `${rel}/${entry.name}`;
      if (tree.entries > MAX_ENTRIES || !validPath(path)) return false;
      if (entry.isDirectory()) stack.push(path);
      else if (!await collectFile(root, path, tree)) return false;
    }
  }
  return true;
}

async function readItem(root, item) {
  const tree = { files: new Map(), entries: 0, bytes: 0 };
  for (const rel of new Set(item.paths)) {
    const parent = dirname(join(root, rel));
    if (parent !== root && (await inspectDirChain(root, parent)).status !== 'ok') return null;
    if (item.kind === 'skill') {
      if (!await collectSkill(root, posix.dirname(rel), tree) || !tree.files.has(rel)) return null;
    } else if (!await collectFile(root, rel, tree)) return null;
  }
  return tree;
}

async function writeEntry(root, rel, entry) {
  const full = resolveInsideRoot(root, rel);
  const parent = dirname(full);
  if (parent !== root && (await inspectDirChain(root, parent, { create: true })).status !== 'ok') return false;
  return writeInsideDir(root, full, entry.data, { mode: entry.mode });
}

/** Reserva el número con mkdir exclusivo. Dos peticiones simultáneas no comparten candidato. */
export async function createCandidate(root, item) {
  const folder = folderOf(item);
  if (!folder) return UNSAFE;
  try {
    const real = await locateItem(root, item);
    if (!real.ok) return real;
    const original = await readItem(resolve(root), real.item);
    if (!original) return UNSAFE;
    const parent = await inspectDirChain(root, join(root, folder), { create: true });
    if (parent.status !== 'ok') return UNSAFE;
    for (const n of SLOTS) {
      const dir = join(parent.realDir, String(n));
      try { await mkdir(dir); } catch (err) {
        if (err.code === 'EEXIST') continue;
        return UNSAFE;
      }
      for (const [path, entry] of original.files) {
        if (!await writeEntry(dir, path, entry)) return UNSAFE;
      }
      return { ok: true, n, dir: `${folder}/${n}` };
    }
    return { ok: false, reason: 'limit' };
  } catch {
    return UNSAFE;
  }
}

async function readCandidate(root, item, n) {
  const folder = folderOf(item);
  if (!folder || !SLOTS.includes(n)) return null;
  const dir = await inspectDirChain(root, join(root, folder, String(n)));
  return dir.status === 'ok' ? readItem(dir.realDir, item) : null;
}

// En sistemas que no distinguen mayúsculas, el alta de FOO y la baja de foo
// podrían borrar el mismo archivo. Se comprueba el destino real antes de escribir.
async function canAdd(root, path) {
  const full = resolveInsideRoot(root, path);
  const parent = await inspectDirChain(root, dirname(full));
  if (parent.status !== 'ok') return parent.status === 'missing';
  try { await lstat(full); return false; } catch (err) { return err.code === 'ENOENT'; }
}

// Se comprueban ambos árboles completos antes de la primera escritura. Si una ruta
// pasa de archivo a carpeta (o al revés), no se intenta borrar recursivamente.
async function changesBetween(root, before, after) {
  const paths = new Set([...before.files.keys(), ...after.files.keys()]);
  const changes = [];
  for (const path of [...paths].sort(cmp)) {
    const old = before.files.get(path);
    const next = after.files.get(path);
    if (!old && !await canAdd(root, path)) return null;
    if (old && next && old.data.equals(next.data)) continue;
    const status = !old ? 'added' : !next ? 'removed' : 'modified';
    changes.push({ path, status, old, next });
  }
  return changes;
}

async function proposal(root, item, n) {
  try {
    const real = await locateItem(root, item);
    if (!real.ok) return real;
    const after = await readCandidate(root, real.item, n);
    if (!after) return UNSAFE;
    const before = await readItem(resolve(root), real.item);
    const changes = before && await changesBetween(root, before, after);
    return changes ? { ok: true, after, changes, item: real.item, aliases: real.aliases } : UNSAFE;
  } catch {
    return UNSAFE;
  }
}

// El diff suprime las líneas comunes de los extremos en tiempo lineal. Los binarios
// y archivos grandes se identifican por huella para no volcar su contenido al terminal.
function linesOf(entry) {
  if (!entry) return [];
  const { data } = entry;
  if (data.length > MAX_DIFF_BYTES || !isUtf8(data) || data.includes(0)) {
    return [`sha256 ${createHash('sha256').update(data).digest('hex')}`];
  }
  return data.toString('utf8').split('\n');
}

function lineDiff(old, next) {
  const left = linesOf(old);
  const right = linesOf(next);
  let start = 0;
  while (start < left.length && left[start] === right[start]) start += 1;
  while (left.length > start && right.length > start && left.at(-1) === right.at(-1)) {
    left.pop();
    right.pop();
  }
  return left.slice(start).map((line) => `-${line}`).concat(right.slice(start).map((line) => `+${line}`)).join('\n');
}

/** Devuelve los cambios en orden estable, o null si no se puede revisar la propuesta completa. */
export async function candidateDiff(root, item, n) {
  const candidate = await proposal(root, item, n);
  return candidate.ok ? describeChanges(candidate.changes) : null;
}

function describeChanges(changes) {
  return changes.map(({ path, status, old, next }) => ({ path, status, diff: lineDiff(old, next) }));
}

async function installChanges(root, changes) {
  for (const { path, next } of changes) {
    if (next && !await writeEntry(root, path, next)) return false;
  }
  for (const { path, next } of changes) {
    if (next) continue;
    const full = resolveInsideRoot(root, path);
    if ((await inspectDirChain(root, dirname(full))).status !== 'ok') return false;
    await unlink(full);
  }
  return true;
}

/** Solo una confirmación booleana explícita autoriza modificar el original. */
export async function applyCandidate(root, item, n, options) {
  if (options?.confirm !== true) return { ok: false, reason: 'needs-approval' };
  try {
    const candidate = await proposal(root, item, n);
    if (!candidate.ok) return candidate;
    // Validar la vista previa sobre los mismos bytes que se van a instalar.
    if (options.matchesDiff && !options.matchesDiff(describeChanges(candidate.changes))) {
      return { ok: false, reason: 'stale-preview' };
    }
    if (!await installChanges(resolve(root), candidate.changes)) return UNSAFE;
    return { ok: true, applied: candidate.changes.map(({ path }) => path) };
  } catch {
    return UNSAFE;
  }
}

// R40: la copia materializa los enlaces. Cada alias recibe los mismos cambios que la carpeta real.
async function installAliases(dir, changes, aliases) {
  for (const { from, to } of aliases) {
    const inside = changes.filter(({ path }) => path === to || path.startsWith(`${to}/`));
    const mirrored = inside.map((change) => ({ ...change, path: from + change.path.slice(to.length) }));
    if (!await installChanges(dir, mirrored)) return false;
  }
  return true;
}

/** Fija los mismos bytes para todos los intentos. La sustitución solo opera en copias nuevas. */
export async function candidateForTrials(root, item, n) {
  const candidate = await proposal(root, item, n);
  if (!candidate.ok) return null;
  return async () => {
    const copy = await copyProject(root);
    try {
      const before = await readItem(copy.dir, candidate.item);
      const changes = before && await changesBetween(copy.dir, before, candidate.after);
      if (changes && await installChanges(copy.dir, changes)
        && await installAliases(copy.dir, changes, candidate.aliases)) return copy;
    } catch { /* La copia incompleta no se entrega al asistente. */ }
    await copy.cleanup();
    return null;
  };
}

/** Tasas de acierto de las variantes con personalización. Desconocido no equivale a cero. */
export function compareRuns(before, after) {
  const a = Number.isFinite(before?.passRate) ? before.passRate : null;
  const b = Number.isFinite(after?.passRate) ? after.passRate : null;
  return { before: a, after: b, delta: a === null || b === null ? null : b - a };
}

// R33. El editor trabaja en un directorio nuevo. Para regresar, se lee solo el
// árbol del elemento, con las mismas garantías que al aplicar un candidato.
export async function editCandidate(root, listed, candidate, workspace, edit) {
  const real = await locateItem(root, listed);
  if (!real.ok) return real;
  const { item } = real;
  const before = await readCandidate(root, item, candidate.n);
  if (!before) return UNSAFE;
  for (const [path, entry] of before.files) {
    if (!await writeEntry(workspace, path, entry)) return UNSAFE;
  }
  const reply = await edit(item);
  if (!reply.ok) return reply;
  const checked = await inspectRegularDir(dirname(workspace), workspace);
  const dir = await inspectDirChain(root, join(root, folderOf(item), String(candidate.n)));
  if (checked.status !== 'ok' || dir.status !== 'ok') return UNSAFE;
  const after = await readItem(checked.realDir, item);
  const changes = after && await changesBetween(dir.realDir, before, after);
  if (!changes || changes.some(c => c.next?.data.length > 1024 * 1024)) return UNSAFE;
  for (const change of changes) {
    if (change.next) change.next.mode = change.old?.mode ?? 0o644;
  }
  if (!await installChanges(dir.realDir, changes)) return UNSAFE;
  return reply;
}
