// plancode.mjs — el plan contra el código real. Responsabilidad ÚNICA: leer las listas «Código que se toca» y
// «Código nuevo» de `plan.md` y decir cuáles de sus rutas no cuadran con el repo. Razón de cambio: qué se le
// exige al plan sobre los archivos que nombra.
//
// Este archivo lo emite chalc dentro de `.chalc/gate/lib/`. No edites aquí: ajusta `.chalc/gate.json`.
//
// Por qué existe: un plan que decía «se modifica `src/pagos/CuponService.java`» en un repo sin ese archivo
// pasaba el control sin aviso, y el error aparecía al implementar. Aquí se ve antes de aprobar.
//
// SOLO LECTURA, y solo DENTRO del repo: una ruta absoluta, con `..` o que pasa por un enlace se rechaza por
// su forma, sin consultar el disco de fuera. Sin IA: si la ruta es la ADECUADA lo juzga el rol `analista`.

import { lstat, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { RULES } from './rules.mjs';
import { linesOf } from './specparse.mjs';

// Los encabezados de las dos listas, en los dos idiomas de las plantillas y a cualquier nivel.
const HEADINGS = {
  touched: /^\s*#{1,6}\s+(?:código que se toca|code to change)\s*:?\s*$/i,
  created: /^\s*#{1,6}\s+(?:código nuevo|new code)\s*:?\s*$/i
};
const HEADING = /^\s*#/;
const BULLET = /^\s*[-*]\s+(.*)$/;
// Una lista vacía se declara, no se deja en blanco: así se distingue «no hay» de «no se rellenó».
const NONE = /^(?:ninguno|ninguna|none)\.?$/i;
// La ruta va entre acentos graves, al inicio de la viñeta; lo que siga es una nota.
const CODE = /^`([^`]+)`/;
// El marcador de la plantilla: `<ruta/al/archivo>`.
const MARKER = /[<>]/;

const sectionOf = (line = 0) => ({ line, none: false, entries: [], unfilled: [] });

function readBullet(section, content, line) {
  if (NONE.test(content.trim())) { section.none = true; return; }
  const path = CODE.exec(content)?.[1].trim().replace(/^\.\//, '') || '';
  if (!path || MARKER.test(path)) section.unfilled.push(line);
  else section.entries.push({ path, line });
}

/**
 * Las dos listas del plan: { touched, created }, cada una { line, none, entries: [{ path, line }], unfilled: [línea] }.
 * `line` es la de su encabezado (0 si falta) y `none` dice que se declaró vacía con `- ninguno`.
 */
export function planCode(plan) {
  const found = { touched: sectionOf(), created: sectionOf() };
  let current = null;
  linesOf(plan ?? '').forEach((raw, index) => {
    const opened = Object.keys(HEADINGS).find((key) => HEADINGS[key].test(raw));
    if (opened) { current = found[opened] = sectionOf(index + 1); return; }
    if (HEADING.test(raw)) { current = null; return; }
    const bullet = current && BULLET.exec(raw);
    if (bullet) readBullet(current, bullet[1], index + 1);
  });
  return found;
}

// ¿La ruta apunta fuera del repo por su FORMA? Absoluta (POSIX, unidad de Windows o UNC) o con `..`.
const segmentsOf = (path) => path.split(/[\\/]+/).filter((part) => part && part !== '.');
const leavesRepo = (path) => /^(?:[\\/]|[A-Za-z]:)/.test(path) || segmentsOf(path).includes('..');

const statOrNull = async (read, path) => { try { return await read(path); } catch { return null; } };

// Qué hay en `path`: 'outside' si algún tramo es un enlace (podría llevar fuera del repo), 'file', 'other'
// (una carpeta u otra cosa) o 'missing'. Se pregunta tramo a tramo con `lstat`, que no sigue enlaces.
async function kindOf(root, path) {
  let current = root;
  for (const part of segmentsOf(path)) {
    current = join(current, part);
    const info = await statOrNull(lstat, current);
    if (!info) return 'missing';
    if (info.isSymbolicLink()) return 'outside';
  }
  // Un directorio no falla al leerse en Windows: se pregunta si es archivo, no se espera el error.
  return (await statOrNull(stat, current))?.isFile() ? 'file' : 'other';
}

// El problema de una ruta según su lista, o null. `started`: la implementación pudo empezar (ver abajo).
async function entryRule(root, section, path, started) {
  if (leavesRepo(path)) return RULES.planCodeOutside;
  const kind = await kindOf(root, path);
  if (kind === 'outside') return RULES.planCodeOutside;
  if (section === 'touched') return kind === 'file' ? null : RULES.planCodeNotFound;
  return kind === 'missing' || started ? null : RULES.planCodeExists;
}

async function sectionProblems(root, file, { name, section, started }) {
  const at = (line, rule, data) => ({ file, line, rule, data });
  if (!section.line) return started ? [] : [at(1, RULES.planCodeSectionMissing, { section: name })];
  const found = section.unfilled.map((line) => at(line, RULES.planCodeUnfilled, { section: name }));
  const empty = !section.none && !section.entries.length && !section.unfilled.length;
  if (empty) found.push(at(section.line, RULES.planCodeUnfilled, { section: name }));
  for (const { path, line } of section.entries) {
    const rule = await entryRule(root, name, path, started);
    if (rule) found.push(at(line, rule, { path }));
  }
  return found.sort((a, b) => a.line - b.line);
}

/**
 * Los problemas del plan de `{ dir, files, seal, approved }` (lo que junta `specFacts`) contra el repo `root`.
 *
 * A QUÉ SPECS SE LES EXIGE (compatibilidad con las aprobadas antes de que existiera la sección):
 * - Sello VIGENTE (aprobada tal cual está): no se comprueba nada. El usuario aprobó ese plan contra el repo de
 *   entonces, y desde ese momento la implementación crea lo «nuevo» y puede mover lo que «se toca»: volver a
 *   mirar el disco bloquearía a media feature una spec que no cambió.
 * - Sello ANTERIOR (aprobada alguna vez y editada después): la sección no se exige, y que lo «nuevo» ya exista
 *   no es un problema, porque la implementación pudo empezar. Lo que el plan sí declare se comprueba.
 * - Sin sello (nunca aprobada): se exige todo. Es el único momento en que el plan se puede corregir gratis.
 */
export async function planCodeProblems(root, { dir, files, seal = null, approved = false }) {
  const plan = files?.['plan.md'];
  if (!dir || plan === null || plan === undefined || approved) return [];
  const { touched, created } = planCode(plan);
  const file = `${dir}/plan.md`;
  const started = Boolean(seal);
  return [
    ...await sectionProblems(root, file, { name: 'touched', section: touched, started }),
    ...await sectionProblems(root, file, { name: 'created', section: created, started })
  ];
}
