// overrides.mjs — lectura y actualización segura de `evals/relevance.json` (spec 044, R4, R4c–R4h).
// Responsabilidad ÚNICA: validar el esquema de `evals/relevance.json` y actualizar sus decisiones
// apoyándose en la E/S segura y atómica de `fsutil.mjs`. Razón de cambio: el formato o las reglas
// de negocio de overrides de relevancia.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { join } from 'node:path';
import { inspectRegularDir, readSafeFile, writeAtomicFile } from './fsutil.mjs';

export const RELEVANCE_REL = 'evals/relevance.json';
const overridesDir = (root) => join(root, 'evals');
const isStringList = (value) => Array.isArray(value) && value.every((entry) => typeof entry === 'string');

// R4h: objeto plano; `include` y `exclude` son opcionales y, si aparecen, deben ser listas de textos.
function parseOverrides(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  if (Object.hasOwn(parsed, 'include') && !isStringList(parsed.include)) return null;
  if (Object.hasOwn(parsed, 'exclude') && !isStringList(parsed.exclude)) return null;
  return {
    include: Object.hasOwn(parsed, 'include') ? [...parsed.include] : [],
    exclude: Object.hasOwn(parsed, 'exclude') ? [...parsed.exclude] : []
  };
}

/**
 * Inspecciona y lee `evals/relevance.json` comprobando seguridad de ruta (R4g) y esquema estricto (R4h).
 * Devuelve `{ status: 'ok' | 'missing' | 'invalid' | 'unsafe', overrides }`.
 */
export async function loadOverrides(root) {
  const dir = await inspectRegularDir(root, overridesDir(root));
  if (dir.status !== 'ok') return { status: dir.status, overrides: null };
  const file = await readSafeFile(root, join(dir.realDir, 'relevance.json'));
  if (file.status !== 'ok') return { status: file.status, overrides: null };
  const parsed = parseOverrides(file.text);
  return parsed ? { status: 'ok', overrides: parsed } : { status: 'invalid', overrides: null };
}

/**
 * Actualiza `evals/relevance.json` de forma segura y atómica (R4c, R4e, R4f, R4g, R4h).
 * Devuelve `{ status: 'ok' | 'invalid' | 'unsafe', overrides }`.
 */
export async function saveOverride(root, action, id, aliases = []) {
  const loaded = await loadOverrides(root);
  if (loaded.status === 'unsafe' || loaded.status === 'invalid') {
    return { status: loaded.status, overrides: null };
  }
  const current = loaded.overrides || { include: [], exclude: [] };
  const drop = new Set([id, ...aliases]);
  const include = current.include.filter((entry) => !drop.has(entry));
  const exclude = current.exclude.filter((entry) => !drop.has(entry));
  if (action === 'include') include.push(id);
  else if (action === 'exclude') exclude.push(id);
  const next = { include, exclude };
  const written = await writeAtomicFile(root, overridesDir(root), 'relevance.json', `${JSON.stringify(next, null, 2)}\n`);
  return written ? { status: 'ok', overrides: next } : { status: 'unsafe', overrides: null };
}

/** Lee `evals/relevance.json` en `root`, o null si falta, es inseguro o es inválido. */
export async function readOverrides(root) {
  return (await loadOverrides(root)).overrides;
}

/**
 * Actualiza `evals/relevance.json` incluyendo o excluyendo `id` sin duplicados ni contradicciones (R4c, R4e).
 * Si el archivo existe con contenido inválido o ruta insegura (R4f, R4g, R4h), lo deja intacto y devuelve null.
 */
export async function updateOverrides(root, action, id, aliases = []) {
  return (await saveOverride(root, action, id, aliases)).overrides;
}
