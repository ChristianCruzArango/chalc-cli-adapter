// lib/projectfs.mjs — puerta única de escritura, creación de carpetas y borrado dentro de la raíz del proyecto
// (spec 045, R1–R4, R6). Responsabilidad ÚNICA: impedir que equipar escriba, cree carpetas o borre fuera del
// proyecto o siguiendo enlaces simbólicos, registrando las rutas saltadas sin abortar.

import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { constants as FS, existsSync } from 'node:fs';
import { chmod, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

const DRIVE_RE = /^[A-Za-z]:/;
const UNC_RE = /^(?:\\\\|\/\/)/;
const TRAVERSAL_RE = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
const NOFOLLOW_APPEND = FS.O_WRONLY | FS.O_APPEND | FS.O_CREAT | (FS.O_NOFOLLOW ?? 0);
const NOFOLLOW_READ = FS.O_RDONLY | (FS.O_NOFOLLOW ?? 0);
const warningStore = new AsyncLocalStorage();
const lstatOrNull = (p) => lstat(p).catch(() => null);
const statOrNull = (p) => stat(p).catch(() => null);
const realpathOrNull = (p) => realpath(p).catch(() => null);

/** Registra una ruta omitida por seguridad si hay un colector activo; devuelve true si había colector. */
export function recordProjectSkip(rel, reason) {
  const skipped = warningStore.getStore();
  if (!skipped) return false;
  if (rel && !skipped.has(rel)) skipped.set(rel, reason);
  return true;
}

/** Ejecuta `fn` con un colector de avisos de rutas omitidas; si ya hay uno activo, lo reutiliza. */
export async function runWithEquipWarnings(fn, onSkipped) {
  if (warningStore.getStore()) return fn();
  const skipped = new Map();
  try { return await warningStore.run(skipped, fn); }
  finally { if (onSkipped) for (const [rel, reason] of skipped) onSkipped(rel, reason); }
}

function fail(rel, reason) {
  const cleanRel = String(rel || '').replace(/\\/g, '/');
  if (cleanRel) recordProjectSkip(cleanRel, reason);
  return { ok: false, rel: cleanRel, reason };
}

/** Rechaza rutas con unidad ajena (o letra de unidad en POSIX) y rutas UNC cuando la raíz no lo es. */
export function isForeignPrefix(base, target, platform = process.platform) {
  if (UNC_RE.test(target) && !UNC_RE.test(base)) return true;
  if (!DRIVE_RE.test(target)) return false;
  if (platform !== 'win32') return true;
  return !DRIVE_RE.test(base) || target.slice(0, 2).toLowerCase() !== base.slice(0, 2).toLowerCase();
}

// Valida léxicamente que `absPath` quede dentro de `root` (sin `..`, sin otra unidad, sin UNC).
function validatePath(root, absPath, allowRoot = false) {
  if (typeof root !== 'string' || !root || typeof absPath !== 'string' || !absPath || absPath.includes('\0')) {
    return { ok: false, rel: '', reason: 'invalid-path' };
  }
  const base = resolve(root);
  if (isForeignPrefix(base, absPath)) return { ok: false, rel: absPath.replace(/\\/g, '/'), reason: 'outside-root' };
  const tail = absPath.startsWith(root) ? absPath.slice(root.length) : absPath;
  const full = resolve(base, absPath);
  const rel = relative(base, full).replace(/\\/g, '/');
  if (TRAVERSAL_RE.test(tail)) return { ok: false, rel, reason: 'path-traversal' };
  if (!rel) return allowRoot ? { ok: true, base, full, rel: '' } : { ok: false, rel: '.', reason: 'root-path' };
  if (rel === '..' || rel.startsWith('../') || isAbsolute(rel) || DRIVE_RE.test(rel)) {
    return { ok: false, rel, reason: 'outside-root' };
  }
  return { ok: true, base, full, rel };
}

function isInsideReal(realRoot, candidate, allowSame = true) {
  const rel = relative(realRoot, candidate).replace(/\\/g, '/');
  if (!rel) return allowSame;
  return !isAbsolute(rel) && !DRIVE_RE.test(rel) && rel !== '..' && !rel.startsWith('../');
}

// Resuelve un enlace simbólico de carpeta: solo vale si apunta a una carpeta existente DENTRO del proyecto.
async function resolveInternalLinkDir(realRoot, linkPath) {
  const resolved = await realpathOrNull(linkPath);
  if (!resolved) return { ok: false, reason: 'broken-symlink' };
  if (!isInsideReal(realRoot, resolved)) return { ok: false, reason: 'symlink-outside' };
  const target = await statOrNull(resolved);
  return target?.isDirectory() ? { ok: true, dir: resolved } : { ok: false, reason: 'not-directory' };
}

// Avanza un segmento de carpeta desde `cur`: si falta y `create` es true, la crea y revalida con `lstat`/`realpath`.
async function stepDirSegment(realRoot, cur, segment, create) {
  const next = join(cur, segment);
  let info = await lstatOrNull(next);
  if (!info) {
    if (!create) return { ok: false, missing: true, reason: 'missing' };
    await mkdir(next).catch(() => {});
    info = await lstatOrNull(next);
    if (!info || !info.isDirectory()) return { ok: false, reason: 'mkdir-failed' };
  }
  if (info.isSymbolicLink()) return resolveInternalLinkDir(realRoot, next);
  if (!info.isDirectory()) return { ok: false, reason: 'not-directory' };
  const resolved = await realpathOrNull(next);
  return resolved && isInsideReal(realRoot, resolved) ? { ok: true, dir: resolved } : { ok: false, reason: 'outside-root' };
}

async function walkDir(realRoot, relDir, create) {
  let cur = realRoot;
  for (const segment of relDir ? relDir.split('/').filter(Boolean) : []) {
    const step = await stepDirSegment(realRoot, cur, segment, create);
    if (!step.ok) return step;
    cur = step.dir;
  }
  return { ok: true, dir: cur };
}

async function resolveRealRoot(base) {
  const realRoot = await realpathOrNull(base);
  if (!realRoot) return null;
  return (await statOrNull(realRoot))?.isDirectory() ? realRoot : null;
}

async function resolveTarget(root, absPath, create = false) {
  const valid = validatePath(root, absPath, false);
  if (!valid.ok) return { ok: false, rel: valid.rel, reason: valid.reason };
  const realRoot = await resolveRealRoot(valid.base);
  if (!realRoot) return { ok: false, rel: valid.rel, reason: 'missing-root' };
  const parentRel = relative(valid.base, dirname(valid.full)).replace(/\\/g, '/');
  const dir = await walkDir(realRoot, parentRel, create);
  if (!dir.ok) return { ok: false, missing: dir.missing, rel: valid.rel, reason: dir.reason };
  return { ok: true, realRoot, realDir: dir.dir, name: basename(valid.full), rel: valid.rel };
}

async function checkRegularTarget(targetPath) {
  const info = await lstatOrNull(targetPath);
  if (!info) return { ok: true, exists: false };
  if (info.isSymbolicLink()) return { ok: false, reason: 'symlink' };
  if (!info.isFile()) return { ok: false, reason: 'not-regular-file' };
  return { ok: true, exists: true };
}

// Escritura atómica en la misma carpeta real: temporal exclusivo + permisos opcionales + revalidación + rename.
async function writeAtomic({ realRoot, realDir, name }, content, mode) {
  const targetPath = join(realDir, name);
  const tmpPath = join(realDir, `.${name}.${randomBytes(12).toString('hex')}.tmp`);
  try {
    await writeFile(tmpPath, content, { flag: 'wx' });
    if (mode !== undefined && process.platform !== 'win32') await chmod(tmpPath, mode);
    const dirNow = await realpathOrNull(realDir);
    const targetCheck = dirNow === realDir && isInsideReal(realRoot, dirNow)
      ? await checkRegularTarget(targetPath)
      : { ok: false, reason: 'outside-root' };
    if (!targetCheck.ok) {
      await unlink(tmpPath).catch(() => {});
      return targetCheck;
    }
    await rename(tmpPath, targetPath);
    return { ok: true };
  } catch {
    await unlink(tmpPath).catch(() => {});
    return { ok: false, reason: 'write-failed' };
  }
}

// Añadido seguro con `O_NOFOLLOW` + `fstat` (en Windows el pre-chequeo `lstat` cubre la falta de `O_NOFOLLOW`).
async function appendRegular({ realRoot, realDir, name }, content, mode) {
  const targetPath = join(realDir, name);
  const check = await checkRegularTarget(targetPath);
  if (!check.ok) return check;
  let handle;
  try {
    handle = await open(targetPath, NOFOLLOW_APPEND);
    const fdStat = await handle.stat();
    const realTarget = await realpathOrNull(targetPath);
    if (!fdStat.isFile() || !realTarget || !isInsideReal(realRoot, realTarget, false)) {
      return { ok: false, reason: 'not-regular-file' };
    }
    await handle.writeFile(content);
    if (mode !== undefined && process.platform !== 'win32') await handle.chmod(mode);
    return { ok: true };
  } catch {
    return { ok: false, reason: 'append-failed' };
  } finally {
    await handle?.close().catch(() => {});
  }
}

/** Escribe, añade (`append`) o crea en exclusiva (`overwrite: false`) dentro de `root`. Nunca lanza. */
export async function writeProjectFile(root, absPath, content, { append = false, mode, overwrite = true } = {}) {
  const target = await resolveTarget(root, absPath, true);
  if (!target.ok) return fail(target.rel, target.reason);
  const check = await checkRegularTarget(join(target.realDir, target.name));
  if (!check.ok) return fail(target.rel, check.reason);
  if (!overwrite && check.exists) return { ok: true };
  if (!overwrite) return writeFile(join(target.realDir, target.name), content, { flag: 'wx', mode })
    .then(() => ({ ok: true }), () => fail(target.rel, 'write-failed'));
  const written = append ? await appendRegular(target, content, mode) : await writeAtomic(target, content, mode);
  return written.ok ? { ok: true } : fail(target.rel, written.reason);
}

async function resolveDir(root, absPath, create) {
  const valid = validatePath(root, absPath, true);
  if (!valid.ok) return { ok: false, rel: valid.rel, reason: valid.reason };
  const realRoot = await resolveRealRoot(valid.base);
  if (!realRoot) return { ok: false, rel: valid.rel || '.', reason: 'missing-root' };
  const dir = await walkDir(realRoot, valid.rel, create);
  return dir.ok ? { ok: true, dir: dir.dir } : { ok: false, rel: valid.rel || '.', reason: dir.reason };
}

/** Crea las carpetas que falten hasta `absPath` dentro de `root` sin atravesar enlaces externos. Nunca lanza. */
export async function ensureProjectDir(root, absPath) {
  const res = await resolveDir(root, absPath, true);
  return res.ok ? { ok: true } : fail(res.rel, res.reason);
}

/** Devuelve la ruta real de `absPath` si existe y es carpeta dentro de `root`, o null si falta o es insegura. */
export async function resolveProjectDir(root, absPath) {
  const res = await resolveDir(root, absPath, false);
  return res.ok ? res.dir : null;
}

// Borra un enlace simbólico o junction sin tocar nunca su destino.
async function removeSymlinkOnly(targetPath) {
  try { await unlink(targetPath); return true; } catch {
    try { await rmdir(targetPath); return true; } catch { return false; }
  }
}

/** Borra `absPath` dentro de `root`: un enlace se borra a sí mismo y nunca su destino. Nunca lanza. */
export async function removeProjectPath(root, absPath) {
  const target = await resolveTarget(root, absPath, false);
  if (!target.ok) return target.missing ? { ok: true } : fail(target.rel, target.reason);
  const targetPath = join(target.realDir, target.name);
  const info = await lstatOrNull(targetPath);
  if (!info) return { ok: true };
  if (info.isSymbolicLink()) return (await removeSymlinkOnly(targetPath)) ? { ok: true } : fail(target.rel, 'remove-failed');
  try {
    if (info.isDirectory()) await rm(targetPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    else await unlink(targetPath);
    return { ok: true };
  } catch { return fail(target.rel, 'remove-failed'); }
}

/** Lee `absPath` como UTF-8 solo si es archivo regular dentro de `root` (sin seguir enlaces). Nunca lanza. */
export async function readProjectRegularFile(root, absPath) {
  const target = await resolveTarget(root, absPath, false);
  if (!target.ok) return { status: target.missing ? 'missing' : 'unsafe', text: null, rel: target.rel, reason: target.missing ? '' : target.reason };
  const targetPath = join(target.realDir, target.name);
  const check = await checkRegularTarget(targetPath);
  if (!check.ok) return { status: 'unsafe', text: null, rel: target.rel, reason: check.reason };
  if (!check.exists) return { status: 'missing', text: null, rel: target.rel, reason: '' };
  let handle;
  try {
    handle = await open(targetPath, NOFOLLOW_READ);
    if (!(await handle.stat()).isFile()) return { status: 'unsafe', text: null, rel: target.rel, reason: 'not-regular-file' };
    return { status: 'ok', text: await handle.readFile('utf8'), rel: target.rel, reason: '' };
  } catch { return { status: 'unsafe', text: null, rel: target.rel, reason: 'read-failed' }; }
  finally { await handle?.close().catch(() => {}); }
}

async function copyEntry(ctx, childRel) {
  const srcPath = join(ctx.srcDir, childRel);
  const destPath = join(ctx.destDir, childRel);
  const srcInfo = await statOrNull(srcPath);
  if (!srcInfo) return;
  if (srcInfo.isDirectory()) {
    const subDir = await ensureProjectDir(ctx.root, destPath);
    if (subDir.ok) ctx.stack.push(childRel);
    else ctx.skipped.push(subDir);
    return;
  }
  if (!ctx.overwrite) {
    const current = await readProjectRegularFile(ctx.root, destPath);
    if (current.status !== 'missing') {
      if (current.status === 'unsafe') ctx.skipped.push(fail(current.rel, current.reason));
      return;
    }
  }
  const content = await readFile(srcPath).catch(() => null);
  if (content === null) return;
  const res = await writeProjectFile(ctx.root, destPath, content);
  if (!res.ok) ctx.skipped.push(res);
}

/** Copia `srcDir` dentro de `destDir` bajo `root` archivo a archivo con `writeProjectFile`. */
export async function copyIntoProject(root, srcDir, destDir, { overwrite = true } = {}) {
  const baseDir = await ensureProjectDir(root, destDir);
  if (!baseDir.ok) return { ok: false, skipped: [baseDir] };
  const ctx = { root, srcDir, destDir, overwrite, skipped: [], stack: [''] };
  while (ctx.stack.length) {
    const sub = ctx.stack.pop();
    const entries = await readdir(sub ? join(srcDir, sub) : srcDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) await copyEntry(ctx, sub ? join(sub, entry.name) : entry.name);
  }
  return { ok: ctx.skipped.length === 0, skipped: ctx.skipped };
}

/** Ancestro existente más profundo de la carpeta padre de `absPath`, para llamadas sin `root` explícito. */
export function fallbackRoot(absPath) {
  let cur = dirname(resolve(absPath));
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return cur;
}
