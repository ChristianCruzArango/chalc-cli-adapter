// journeyfile.mjs — el resultado del recorrido en disco (spec 049, R14). Responsabilidad ÚNICA: dónde se guarda,
// escribirlo sin salirse del worktree y leerlo solo si vale. Razón de cambio: la forma de ese archivo.
//
// Este archivo lo emite chalc dentro de `.chalc/team/lib/`. No edites aquí: se regenera al equipar el repo.
//
// Las ramas de las specs llegan a este worktree: una de ellas podría traer `.chalc/evidence` como un enlace a otra
// carpeta. Por eso no se sigue ninguno. Y al leer, un archivo roto o que se contradice es lo mismo que no tenerlo.

import { lstat, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const VERSION = 1;
const MAX_BYTES = 1024 * 1024;
const FOLDERS = Object.freeze(['.chalc', '.chalc/evidence']);
const at = (dir, rel) => join(dir, ...rel.split('/'));

/** El archivo del recorrido de `feature`, relativo a su worktree de integración. Su nombre no lleva rutas ni puntos. */
export function journeyRel(feature) {
  const slug = feature.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+/, '').slice(0, 60);
  return `.chalc/evidence/${['journey', slug].filter(Boolean).join('-')}.json`;
}

// Una carpeta de verdad, creada si falta. Un enlace, aunque lleve a una carpeta, no lo es.
async function ownFolder(path) {
  const found = await lstat(path).catch(() => null);
  if (!found) await mkdir(path);
  else if (!found.isDirectory()) throw new Error(`not a folder: ${path}`);
}

/** Quita de `dir` el recorrido anterior de `feature` y deja lista su carpeta. Devuelve si se puede escribir ahí. */
export async function clearJourney(dir, feature) {
  try {
    for (const folder of FOLDERS) await ownFolder(at(dir, folder));
    await rm(at(dir, journeyRel(feature)), { force: true });
    return true;
  } catch { return false; }
}

/** Guarda `result` ({ feature, commit, failures, specs }) en `dir`. Devuelve si pudo. */
export async function saveJourney(dir, result) {
  if (!await clearJourney(dir, result.feature)) return false;
  // `wx`: el archivo se crea aquí; si algo lo puso entre medias, no se escribe a través de él.
  await writeFile(at(dir, journeyRel(result.feature)), JSON.stringify({ version: VERSION, ...result }, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  return true;
}

const validProbe = (probe) => typeof probe?.name === 'string' && typeof probe.ok === 'boolean';
const validSpec = (spec) => Array.isArray(spec?.probes) && spec.probes.every(validProbe);
const failuresIn = (specs) => specs.flatMap((spec) => spec.probes).filter((probe) => !probe.ok).length;

/** El recorrido guardado de `feature` en `dir`, o null si no hay uno que se pueda leer y sea coherente. */
export async function readJourney(dir, feature) {
  try {
    const file = at(dir, journeyRel(feature));
    if ((await stat(file)).size > MAX_BYTES) return null;
    const saved = JSON.parse(await readFile(file, 'utf8'));
    const valid = saved.version === VERSION && saved.feature === feature && typeof saved.commit === 'string' && saved.specs.every(validSpec);
    return valid && saved.failures === failuresIn(saved.specs) ? saved : null;
  } catch { return null; }
}
