// digest.mjs — huellas deterministas de carpetas y configuraciones (spec 044, R2). Responsabilidad ÚNICA:
// calcular el sha256 estable de un árbol de archivos y de un valor JSON con claves ordenadas. Razón de cambio:
// cómo se calcula la huella de un elemento equipado.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { digestOf } from '../../gate/lib/integrity.mjs';

const UTF8_STRICT = new TextDecoder('utf-8', { fatal: true });
const MAX_JSON_DEPTH = 64;
const MAX_TREE_FILES = 5000;
const MAX_TREE_BYTES = 20 * 1024 * 1024;

// Texto UTF-8 válido: normaliza CRLF vía `digestOf`. Binario no UTF-8: huella directa sobre los bytes.
function fileDigest(bytes) {
  try {
    return digestOf(UTF8_STRICT.decode(bytes));
  } catch {
    return createHash('sha256').update(bytes).digest('hex');
  }
}

// Serializa de forma determinista acotando la profundidad (R2p); devuelve null si supera MAX_JSON_DEPTH.
function serializeStable(value, depth) {
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  if (depth >= MAX_JSON_DEPTH) return null;
  if (Array.isArray(value)) {
    const items = [];
    for (const entry of value) {
      const part = serializeStable(entry, depth + 1);
      if (part === null) return null;
      items.push(part);
    }
    return `[${items.join(',')}]`;
  }
  const pairs = [];
  for (const key of Object.keys(value).sort()) {
    if (value[key] === undefined) continue;
    const part = serializeStable(value[key], depth + 1);
    if (part === null) return null;
    pairs.push(`${JSON.stringify(key)}:${part}`);
  }
  return `{${pairs.join(',')}}`;
}

/** Serializa un valor JSON ordenando las claves de forma determinista, o null si supera el límite de profundidad (R2p). */
export const stableJson = (value) => serializeStable(value, 0);

/** Huella sha256 de una configuración JSON, independiente del orden de sus claves, o null si no es verificable (R2p). */
export function configDigest(value) {
  const serialized = stableJson(value);
  return serialized === null ? null : digestOf(serialized);
}

// Lista las rutas relativas (con '/') de todos los archivos regulares dentro de `rootDir` de forma
// iterativa (sin recursión ni `push(...array)`). Usa `lstat` para no seguir enlaces simbólicos internos
// y terminar siempre ante ciclos (R2e); la carpeta raíz `rootDir` sí puede ser un enlace simbólico
// (`readdir` la sigue). Devuelve null si supera MAX_TREE_FILES archivos o MAX_TREE_BYTES en total (R2q).
async function regularFilesOf(rootDir) {
  const stack = [''];
  const found = [];
  let totalBytes = 0;
  while (stack.length) {
    const rel = stack.pop();
    const current = rel ? join(rootDir, ...rel.split('/')) : rootDir;
    let names;
    try { names = await readdir(current); } catch { continue; }
    for (const name of names) {
      const childRel = rel ? `${rel}/${name}` : name;
      let info;
      try { info = await lstat(join(current, name)); } catch { continue; }
      if (info.isDirectory()) { stack.push(childRel); continue; }
      if (!info.isFile()) continue;
      totalBytes += info.size;
      if (found.length >= MAX_TREE_FILES || totalBytes > MAX_TREE_BYTES) return null;
      found.push(childRel);
    }
  }
  return found;
}

/**
 * Huella sha256 del árbol `dir`: concatena en orden lexicográfico `ruta\nhuella(contenido)` de cada
 * archivo regular (normalizando CRLF en texto UTF-8 y por bytes en binarios) y aplica sha256 al
 * resultado. Si supera los límites del árbol (R2q) o algún archivo es ilegible (R2h) devuelve null.
 */
export async function treeDigest(dir) {
  const files = await regularFilesOf(dir);
  if (files === null) return null;
  files.sort();
  const entries = [];
  for (const rel of files) {
    let bytes;
    try { bytes = await readFile(join(dir, ...rel.split('/'))); } catch { return null; }
    entries.push(`${rel}\n${fileDigest(bytes)}`);
  }
  return digestOf(entries.join('\n'));
}
