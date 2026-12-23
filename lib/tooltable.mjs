// lib/tooltable.mjs — la tabla de herramientas por lenguaje (spec 011, R1, R2, R7).
// Responsabilidad ÚNICA: cargar el catálogo de stacks y resolver uno contra un repo.
// Razón de cambio: el modelo de la tabla y de dónde salen sus hechos.
//
// Antes, esto que ahora son siete archivos de datos vivía como código en `lib/gatedetect.mjs` Y,
// otra vez, como prosa en `catalog/skills/mutation-testing/SKILL.md`. La spec 007 pidió en R20 que
// ambas coincidieran, pero R20 era una obligación dirigida a quien edita: se cumplía a mano, y a
// mano se rompía. Ahora hay una sola fila de la que nacen las dos.
//
// La carga es genérica a propósito: este módulo no conoce ninguno de los siete stacks. Si los
// conociera, el problema estaría movido de sitio y no resuelto — añadir un lenguaje volvería a ser
// tocar código (R3).

import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORMATS } from '../catalog/gate/lib/mutation.mjs';
import { resolve as resolveRule } from './toolrules.mjs';
import { managerOf, rewriteCommands } from './pkgmanager.mjs';
import { signalFiles } from './signalfiles.mjs';
import { t } from './i18n.mjs';

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '..');

// La tabla vive en el catálogo, junto a lo demás que chalc proyecta al repo del usuario: skills,
// métodos, agentes, portón y advisor. El conocimiento de stacks es material, no lógica.
export const TOOLS_DIR = join(ROOT, 'catalog', 'tools');

// Los stacks declarados, ordenados por prioridad. Un archivo corrupto se descarta en vez de tumbar
// la carga: un lenguaje con una errata no puede dejar sin equipar a los otros seis. Se avisa, porque
// es un bug del catálogo y callarlo dejaba el stack sin portón sin que nadie lo notara.
export async function loadToolTable(dir = TOOLS_DIR) {
  let files;
  try { files = await readdir(dir); } catch { return []; }

  const stacks = [];
  for (const file of files.filter((f) => f.endsWith('.json'))) {
    try { stacks.push(JSON.parse(await readFile(join(dir, file), 'utf8'))); } catch (e) { console.warn(`  ! ${t('catalogBadJson', join(dir, file), e.message)}`); }
  }
  return stacks.sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity));
}

// El stack de un repo: el primero cuyas señales de raíz encajan. `ctx` viene de `detectContext`, el
// mismo que usa el resto de chalc — las señales se miran en la RAÍZ, sin escanear en profundidad.
export function resolveStack(stacks, ctx) {
  return stacks.find((stack) =>
    (stack.detect?.files || []).some((name) => ctx.hasFile(name)) ||
    (stack.detect?.globs || []).some((pattern) => ctx.glob(pattern))) || null;
}

// Concatena las fuentes de texto que un stack declara, para que sus reglas `bySignal` busquen en
// ellas. Cuáles son es dato del stack, no conocimiento de este módulo.
async function readSignals(projectPath, stack) {
  const signals = {};
  for (const [name, sources] of Object.entries(stack.signals || {})) {
    const parts = [];
    for (const source of sources) {
      for (const file of await signalFiles(projectPath, source)) {
        try { parts.push(await readFile(file, 'utf8')); } catch { /* ausente o ilegible */ }
      }
    }
    signals[name] = parts.join('\n');
  }
  return signals;
}

// Las reglas `jsonField` de un stack, también las que van dentro de un `firstOf` (spec 018).
const jsonRules = (rules) => rules.flatMap((rule) => (rule?.rule === 'firstOf' ? jsonRules(rule.rules || []) : [rule]));

// Los JSON del repo que las reglas `jsonField` necesitan leer.
async function readJson(projectPath, stack) {
  const json = {};
  // El archivo donde el proyecto declara su gestor de paquetes (spec 027, R1) se lee como otro JSON más.
  const managerField = stack.packageManagers?.field && { rule: 'jsonField', file: stack.packageManagers.field.file };
  for (const rule of jsonRules([stack.test, stack.build, stack.mutation, managerField])) {
    if (rule?.rule !== 'jsonField' || json[rule.file]) continue;
    try { json[rule.file] = JSON.parse(await readFile(join(projectPath, rule.file), 'utf8')); } catch { json[rule.file] = null; }
  }
  return json;
}

// Aplica las reglas del stack a un repo. Devuelve { test, build, mutation }: `test` es cadena (vacía si no
// se pudo determinar) y `mutation` es el bloque o `null`.
//
// Un campo sin resolver queda vacío A PROPÓSITO (R2 de la spec 007): el portón lo marca como
// pendiente y bloquea. Un comando inventado se ve mucho peor — falla en silencio o, peor, aprueba.
//
// `nodeVer` decide qué versión de la herramienta se nombra en el comando de instalación (spec 047, R3): la
// del Node con que corre chalc, que es con el que se va a instalar. Inyectable en tests.
export async function resolveTools(stack, projectPath, ctx, { nodeVer = process.version } = {}) {
  const input = {
    nodeVer,
    json: await readJson(projectPath, stack),
    signals: await readSignals(projectPath, stack),
    deps: ctx.deps,
    entries: ctx.entries
  };

  const mutation = resolveRule(stack.mutation, input);
  const tools = {
    test: resolveRule(stack.test, input) ?? '',
    // Compilación (spec 018): un stack sin nada que compilar —o sin `build` en su tabla— la deja vacía, y
    // el portón la da por «no aplica». No es pendiente: no falta nada.
    build: resolveRule(stack.build, input) ?? { command: '' },
    mutation: mutation ? gateFieldsOf(mutation) : null,
    // Lo que sirve para EQUIPAR el repo y el portón no usa (spec 027): qué temporales deja la herramienta y,
    // si lleva archivo de configuración, cuál y con qué contenido.
    equip: { ignore: mutation?.ignore || [], configFile: mutation?.configFile || '', config: mutation?.config || '' }
  };
  // Con el gestor de paquetes del proyecto (spec 027, R2): cada repo recibe los comandos del suyo.
  return rewriteCommands(tools, managerOf(stack.packageManagers, { json: input.json, hasFile: ctx.hasFile }));
}

// Campos que existen para la SKILL o para EQUIPAR, y no para el portón. `setup` es la prosa que explica cómo
// hacer que la herramienta escriba su reporte donde el portón lo lee; `ignore`, `configFile` y `config` dicen
// qué dejar en el repo (spec 027). En `.chalc/gate.json` serían ruido: claves que el portón no usa y que el
// usuario acabaría editando sin efecto.
const NOT_FOR_GATE = new Set(['setup', 'ignore', 'configFile', 'config']);

const gateFieldsOf = (mutation) =>
  Object.fromEntries(Object.entries(mutation).filter(([key]) => !NOT_FOR_GATE.has(key)));

// ¿Sabe el portón leer este formato de reporte? La verdad está en su registro de parsers, no en una
// copia. Cualquier lista aparte sería la tercera fuente que esta spec vino a quitar (R7).
export const parserFor = (format) => FORMATS.includes(format);
