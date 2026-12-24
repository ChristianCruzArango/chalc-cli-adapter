// fsutil.mjs — utilidades compartidas de archivos regulares y rutas seguras (spec 044).
// Responsabilidad ÚNICA: lectura y escritura atómica segura dentro de la raíz del proyecto (compatible
// con Windows y sin escapes por enlaces simbólicos), comparador estable y claves prohibidas.
// Razón de cambio: reglas comunes de acceso seguro a archivos en el subsistema de evals.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';

export const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
// R2i: rechaza letras de unidad (`D:…`, `c:/…`), UNC (`\\server\…`, `//server/…`) y absolutas (`/…`, `\…`) en cualquier plataforma.
const UNSAFE_PATH_RE = /^(?:[A-Za-z]:|[\\/])/;
const NOFOLLOW_READ = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
const NOFOLLOW_APPEND = constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0);
const DIR_MISSING = Object.freeze({ status: 'missing', realDir: null });
const DIR_UNSAFE = Object.freeze({ status: 'unsafe', realDir: null });
const FILE_MISSING = Object.freeze({ status: 'missing', text: null });
const FILE_UNSAFE = Object.freeze({ status: 'unsafe', text: null });
const OPEN_MISSING = Object.freeze({ status: 'missing', handle: null, size: 0 });
const OPEN_UNSAFE = Object.freeze({ status: 'unsafe', handle: null, size: 0 });

/** Comparador lexicográfico estable e independiente de la configuración regional. */
export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Lee `fullPath` como UTF-8 solo si es un archivo regular; devuelve null si falta, es directorio o falla.
 * Usada por `equipped.mjs` y pruebas congeladas (`evals-block1-mutation.test.mjs`).
 */
export async function readRegularFile(fullPath) {
  try {
    if (!(await stat(fullPath)).isFile()) return null;
    return await readFile(fullPath, 'utf8');
  } catch {
    return null;
  }
}

/** Resuelve `relPath` dentro de `root` (o una raíz sintética si `root` está vacío) verificando con `relative()` que no escapa (R2g, R2i). */
export function resolveInsideRoot(root, relPath) {
  if (typeof relPath !== 'string' || !relPath || UNSAFE_PATH_RE.test(relPath)) return null;
  const normalized = relPath.replace(/\\/g, '/');
  const base = root ? resolve(root) : '/_';
  const full = root ? resolve(base, normalized) : posix.resolve(base, normalized);
  const rel = (root ? relative(base, full) : posix.relative(base, full)).replace(/\\/g, '/');
  return rel && rel !== '..' && !rel.startsWith('../') ? full : null;
}

/** Comprueba que `realTarget` (ya canonizado con `realpath`) queda estrictamente dentro de `realRoot`. */
export function isRealInsideRoot(realRoot, realTarget) {
  const rel = relative(realRoot, realTarget);
  return Boolean(rel) && !isAbsolute(rel) && rel.split(sep)[0] !== '..';
}

/**
 * Resuelve la ruta real de `targetPath` y confirma que queda estrictamente dentro de `realpath(root)` (R1b).
 * Admite enlaces simbólicos internos al proyecto y rechaza los que apunten fuera. Devuelve la ruta real o null.
 */
export async function realPathInsideRoot(root, targetPath) {
  if (!root || !targetPath) return null;
  try {
    const [realRoot, realTarget] = await Promise.all([realpath(root), realpath(targetPath)]);
    return isRealInsideRoot(realRoot, realTarget) ? realTarget : null;
  } catch {
    return null;
  }
}

/**
 * Resuelve la ruta real de `dirPath` y confirma que es una carpeta existente estrictamente dentro de
 * `realpath(root)` (admite enlaces internos al proyecto y rechaza los que salgan fuera; R2n).
 */
export async function realDirInsideRoot(root, dirPath) {
  const realDir = await realPathInsideRoot(root, dirPath);
  if (!realDir) return null;
  try { return (await stat(realDir)).isDirectory() ? realDir : null; } catch { return null; }
}

/** true si el tramo existente más cercano de `path` es un archivo: Windows da `ENOENT` donde POSIX da `ENOTDIR`. */
export async function hangsFromFile(path) {
  const parent = dirname(path);
  if (parent === path) return false;
  try { return (await lstat(parent)).isFile(); } catch { return hangsFromFile(parent); }
}

/**
 * Verifica con `lstat` y `realpath` que `dirPath` sea una carpeta real (en `lstat`, enlaces simbólicos
 * y no-directorios devuelven `isDirectory() === false`) estrictamente dentro de `realpath(root)`.
 * Devuelve `{ status: 'ok' | 'missing' | 'unsafe', realDir }`.
 */
export async function inspectRegularDir(root, dirPath) {
  let info;
  try { info = await lstat(dirPath); } catch (err) {
    return err.code === 'ENOENT' && !await hangsFromFile(dirPath) ? DIR_MISSING : DIR_UNSAFE;
  }
  if (!info.isDirectory()) return DIR_UNSAFE;
  const realDir = await realPathInsideRoot(root, dirPath);
  return realDir ? { status: 'ok', realDir } : DIR_UNSAFE;
}

async function openRead(root, fullPath, followLinks) {
  let info;
  try { info = await lstat(fullPath); } catch (err) {
    return err.code === 'ENOENT' || err.code === 'ENOTDIR' ? OPEN_MISSING : OPEN_UNSAFE;
  }
  if (!info.isFile() && !(followLinks && info.isSymbolicLink())) return OPEN_UNSAFE;
  const realFile = await realPathInsideRoot(root, fullPath);
  if (!realFile) return OPEN_UNSAFE;
  let handle;
  try {
    handle = await open(realFile, NOFOLLOW_READ);
    const fdStat = await handle.stat();
    if (!fdStat.isFile()) { await handle.close(); return OPEN_UNSAFE; }
    return { status: 'ok', handle, size: fdStat.size };
  } catch {
    await handle?.close();
    return OPEN_UNSAFE;
  }
}

async function hasOpenedFile(opened) {
  if (opened.status !== 'ok') return false;
  await opened.handle.close();
  return true;
}

async function readOpenedFile(opened, maxBytes = Infinity) {
  if (opened.status !== 'ok') return opened.status === 'missing' ? FILE_MISSING : FILE_UNSAFE;
  try {
    if (opened.size > maxBytes) return FILE_UNSAFE;
    return { status: 'ok', text: await opened.handle.readFile('utf8') };
  } catch {
    return FILE_UNSAFE;
  } finally {
    await opened.handle.close();
  }
}

/**
 * Abre `fullPath` en solo lectura solo si es un archivo regular (en `lstat`, enlaces simbólicos y
 * no-regulares devuelven `isFile() === false`) dentro de `realpath(root)`, con `O_NOFOLLOW` y `fstat`.
 * Devuelve `{ status: 'ok', handle, size }` o `{ status: 'missing' | 'unsafe', handle: null, size: 0 }`.
 */
export async function openSafeRead(root, fullPath) {
  return openRead(root, fullPath, false);
}

/** Comprueba de forma segura (`lstat`, `realpath` dentro de `root`, `O_NOFOLLOW`, `fstat`) que `fullPath` es un archivo regular legible. */
export async function isSafeFile(root, fullPath) {
  return hasOpenedFile(await openRead(root, fullPath, false));
}

/**
 * Lee `fullPath` como UTF-8 solo si es un archivo regular dentro de `realpath(root)`, abriéndolo con
 * `O_NOFOLLOW` cuando el sistema lo soporta y comprobando `fstat`.
 * Devuelve `{ status: 'ok' | 'missing' | 'unsafe', text }`.
 */
export async function readSafeFile(root, fullPath, maxBytes) {
  return readOpenedFile(await openRead(root, fullPath, false), maxBytes);
}

/**
 * Comprueba que `fullPath` es un archivo regular legible dentro de `realpath(root)`, siguiendo enlaces
 * simbólicos internos al proyecto y abriendo la ruta real con `O_NOFOLLOW` y `fstat` (R1b, R1j).
 */
export async function isProjectFile(root, fullPath) {
  return hasOpenedFile(await openRead(root, fullPath, true));
}

/**
 * Lee `fullPath` como UTF-8 para personalizaciones del proyecto: sigue enlaces simbólicos cuyo destino
 * real queda dentro de `realpath(root)`, abre la ruta real con `O_NOFOLLOW` y comprueba `fstat` (R1b, R1j).
 * Devuelve `{ status: 'ok' | 'missing' | 'unsafe', text }`.
 */
export async function readProjectFile(root, fullPath, { maxBytes, followLinks = true } = {}) {
  return readOpenedFile(await openRead(root, fullPath, followLinks), maxBytes);
}

// Comprueba cada segmento, incluso si la carpeta ya existe. Un enlace intermedio a otra
// carpeta del mismo proyecto tampoco sirve para leer o escribir candidatos (R20, R21).
export async function inspectDirChain(root, dirPath, { create = false } = {}) {
  const base = resolve(root);
  const full = resolve(dirPath);
  if (!isRealInsideRoot(base, full)) return DIR_UNSAFE;
  let cur = base;
  let step;
  for (const part of relative(base, full).split(sep)) {
    cur = join(cur, part);
    step = await inspectRegularDir(root, cur);
    if (create && step.status === 'missing') {
      try { await mkdir(cur); } catch { /* si ya existe o falló, la verificación siguiente decide */ }
      step = await inspectRegularDir(root, cur);
    }
    if (step.status !== 'ok') return step;
  }
  return step;
}

async function ensureRegularDir(root, dirPath) {
  const checked = await inspectRegularDir(root, dirPath);
  return checked.status === 'missing' ? inspectDirChain(root, dirPath, { create: true }) : checked;
}

// Comprueba con `lstat` que `targetPath` no existe aún o es un archivo regular (nunca enlace ni carpeta).
async function isSafeTargetFile(targetPath) {
  try {
    return (await lstat(targetPath)).isFile();
  } catch (err) {
    return err.code === 'ENOENT';
  }
}

// Re-verifica antes del `rename` que la carpeta sigue siendo la misma y el destino no es enlace ni no-regular.
async function isSafeRenameTarget(root, dirPath, realDir, targetPath) {
  const dir = await inspectRegularDir(root, dirPath);
  if (dir.status !== 'ok' || dir.realDir !== realDir) return false;
  return isSafeTargetFile(targetPath);
}

/**
 * Escribe `fileName` dentro de `dirPath` (bajo `root`) de forma atómica y segura: crea un archivo
 * temporal impredecible en la misma carpeta (`flag: 'wx'`), re-verifica destino y aplica `rename`.
 * Borra el temporal si cualquier paso falla. Devuelve true si escribió, false si se abortó por seguridad.
 */
export async function writeAtomicFile(root, dirPath, fileName, content, { mode, exclusive = false } = {}) {
  const dir = exclusive ? await inspectDirChain(root, dirPath, { create: true }) : await ensureRegularDir(root, dirPath);
  if (dir.status !== 'ok') return false;
  const targetPath = join(dir.realDir, fileName);
  const tmpPath = join(dir.realDir, `.${fileName}.${randomBytes(12).toString('hex')}.tmp`);
  try {
    await writeFile(tmpPath, content, { flag: 'wx', mode });
    if (!(await isSafeRenameTarget(root, dirPath, dir.realDir, targetPath))) {
      await unlink(tmpPath);
      return false;
    }
    if (exclusive) {
      // Publicar el archivo completo solo si el nombre sigue libre, incluso entre procesos.
      await link(tmpPath, targetPath);
      await unlink(tmpPath).catch(() => {});
    } else {
      await rename(tmpPath, targetPath);
    }
    return true;
  } catch {
    await unlink(tmpPath).catch(() => {});
    return false;
  }
}

/**
 * Añade `content` a `fileName` dentro de `dirPath` (bajo `root`) solo si la carpeta es regular y el archivo
 * es regular (o nuevo) dentro de `realpath(root)`, abriendo con `O_NOFOLLOW` y comprobando `fstat` (R10b).
 */
export async function appendSafeFile(root, dirPath, fileName, content) {
  const dir = await ensureRegularDir(root, dirPath);
  if (dir.status !== 'ok') return false;
  const targetPath = join(dir.realDir, fileName);
  // Pre-chequeo con `lstat` para plataformas sin `O_NOFOLLOW` (regla Windows 7).
  if (!(await isSafeTargetFile(targetPath))) return false;
  let handle;
  try {
    handle = await open(targetPath, NOFOLLOW_APPEND);
    if (!(await handle.stat()).isFile() || !(await realPathInsideRoot(root, targetPath))) return false;
    await handle.writeFile(content);
    return true;
  } catch {
    return false;
  } finally {
    await handle?.close();
  }
}
