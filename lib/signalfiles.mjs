// lib/signalfiles.mjs — los archivos de una fuente de señal de la tabla de herramientas (spec 048, R3).
// Responsabilidad ÚNICA: convertir una ruta, fija o con `*`, en los archivos del proyecto que nombra.
// Razón de cambio: qué patrones admite una fuente de señal.
//
// Existe porque un `.csproj` se llama como el proyecto: `pyproject.toml` se puede nombrar, `MiApp.csproj` no.
// No es un glob general, a propósito: solo `*` dentro de un tramo, sin `**`. Una señal es una pista sobre el
// stack, no un inventario del repo, y no debe poder recorrerlo entero.

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

// Cuántos archivos puede aportar UN patrón.
export const MAX_SIGNAL_FILES = 20;

// Un tramo con `*` como expresión regular anclada: `*` es «cualquier texto», lo demás es literal.
const literal = (text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
const patternOf = (segment) => new RegExp(`^${segment.split('*').map(literal).join('.*')}$`);

// Los nombres de `dir` que encajan con `segment` y pasan el filtro, ordenados. Una carpeta ilegible no tiene
// ninguno. `keep` recibe la entrada del sistema: un enlace simbólico no es ni archivo ni carpeta, así que no
// se sigue y nada se lee fuera del proyecto.
async function namesIn(dir, segment, keep) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return []; }
  const pattern = patternOf(segment);
  return entries.filter((entry) => keep(entry) && pattern.test(entry.name)).map((entry) => entry.name).sort();
}

// Las rutas de todos los `dirs` que encajan con `segment`.
async function matching(dirs, segment, keep) {
  const found = [];
  for (const dir of dirs) {
    for (const name of await namesIn(dir, segment, keep)) found.push(join(dir, name));
  }
  return found;
}

/**
 * Los archivos que nombra `source` dentro de `projectPath`. Sin `*` es esa ruta, exista o no (quien lee decide
 * qué hacer si falta). Con `*` se expande tramo a tramo, con un tope de MAX_SIGNAL_FILES.
 */
export async function signalFiles(projectPath, source) {
  if (!source.includes('*')) return [join(projectPath, ...source.split('/'))];
  const segments = source.split('/');
  const last = segments.pop();
  let dirs = [projectPath];
  for (const segment of segments) dirs = await matching(dirs, segment, (entry) => entry.isDirectory());
  return (await matching(dirs, last, (entry) => entry.isFile())).slice(0, MAX_SIGNAL_FILES);
}
