// capture.mjs — la memoria se llena sola al cerrar una tarea (spec 015, R6, R11–R13). Responsabilidad
// ÚNICA: convertir lo que el ciclo dejó escrito en entradas de memoria. Razón de cambio: qué se
// aprende de una tarea.
//
// Este archivo lo emite chalc dentro de `.chalc/memory/lib/`. No edites aquí: se regenera al equipar.
//
// chalc no le pide al modelo que guarde nada: lee lo que ya existe. Las reglas aprendidas salen de
// las entradas de los roles en `.chalc/review.md`; las decisiones, de las supresiones que aceptó el
// portón. Cada captura guarda solo lo que no había guardado: capturar dos veces lo mismo sumaría una
// «vez vista» que no ocurrió. Las reglas ya capturadas se recuerdan por su HUELLA, no por la fecha del
// encabezado: esa hora la escribe un agente, y si pone la de su reloj con una `Z` la entrada parece
// anterior a la última captura y no entraría nunca. La fecha de la corrida del portón la escribe una
// máquina: las decisiones sí siguen yendo por fecha.

import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { allReviews } from '../../next/lib/review.mjs';
import { parseGateState } from '../../next/lib/state.mjs';
import { currentTask } from '../../next/lib/tasks.mjs';
import { headCommit } from '../../gate/lib/changed.mjs';
import { loadConfig } from '../../gate/lib/config.mjs';
import { activeSpecFile } from '../../gate/lib/spec.mjs';
import { STATE_REL as GATE_STATE_REL } from '../../gate/lib/evidence.mjs';
import { textOf } from '../../gate/lib/data.mjs';
import { compactIfNeeded, readMemory, remember } from './store.mjs';
import { sharedRoot } from './sharedroot.mjs';
import { conceptsIn, learnSynonym, loadConcepts, normalizePhrase } from './concepts.mjs';

const STATE_REL = '.chalc/memory/state.json';
const REF = /[\w./-]+\.\w+(?=:\d+|\b)/g;
// Tope de huellas recordadas: a 16 caracteres cada una, el estado no pasa de unas decenas de KB.
export const MAX_SEEN = 2000;

// La huella de una línea de la bitácora: la entrada que la trae (fecha, commit y rol de su encabezado) y
// lo que dice. Va por LÍNEA y no por entrada entera: corregir una línea mal escrita —o añadir otra— no
// vuelve a contar las demás reglas de esa entrada.
const printOf = (review, parts) => createHash('sha256')
  .update(JSON.stringify([review.date, review.commit, review.role, ...parts])).digest('hex').slice(0, 16);

// Un JSON de estado, o {} si falta, está roto o no es un objeto.
async function jsonAt(path) {
  try {
    const value = JSON.parse((await textOf(path)) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

// Lo que se sabe de capturas anteriores. Dos archivos, que fuera de un worktree son el mismo:
// - el de ESTA carpeta dice hasta cuándo capturó (`capturedUntil`: las decisiones del portón, que es de
//   cada worktree) y si ya captura por huella (`version: 2`);
// - el del repo principal guarda las huellas (`seen`), como el almacén: la bitácora viaja con la rama, y
//   sin esto la entrada que ya contó un worktree volvía a contar en cada carpeta a la que llegaba.
//
// Cómo se migra y qué pasa si el estado se pierde (nunca se duplica en masa):
// - `legacy`: estado antiguo, solo `capturedUntil`. La primera vez, lo fechado hasta esa marca se da por
//   ya capturado (así decidía la versión anterior) y solo se marca; desde entonces manda la huella.
// - `lost`: no hay lista de huellas (estado ilegible, borrado, carpeta recién clonada). Lo que el
//   almacén ya tiene con esa clave se da por capturado y solo se marca: se prefiere no contar una
//   repetición real a sumarle una «vez vista» a toda la memoria.
async function loadState(root) {
  const local = await jsonAt(join(root, STATE_REL));
  const shared = await jsonAt(join(sharedRoot(root), STATE_REL));
  const since = Date.parse(typeof local.capturedUntil === 'string' ? local.capturedUntil : '') || 0;
  const known = Array.isArray(shared.seen);
  const legacy = local.version !== 2 && since > 0;
  return { since, legacy, lost: !known && !legacy, seen: new Set(known ? shared.seen.filter((p) => typeof p === 'string') : []) };
}

// Deja el estado: las huellas en el repo principal y la marca de tiempo en esta carpeta. Cada archivo se
// relee justo antes de escribirlo y se le añade lo suyo: si son el mismo, el segundo paso conserva el
// primero. Al llegar al tope salen primero las huellas de lo que ya no está en la bitácora actual.
async function saveState(root, state, { now, current }) {
  const inLog = new Set(current);
  const seen = [...[...state.seen].filter((print) => !inLog.has(print)), ...inLog].slice(-MAX_SEEN);
  const write = async (path, fields) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify({ ...await jsonAt(path), ...fields }, null, 2) + '\n', 'utf8');
  };
  await write(join(sharedRoot(root), STATE_REL), { seen });
  await write(join(root, STATE_REL), { version: 2, capturedUntil: now.toISOString() });
}

// El id de un concepto escrito por un rol. Si el rol usó un sinónimo («money»), es el concepto al que
// pertenece; si usó una palabra que nadie conocía, es un concepto nuevo.
function conceptId(raw, concepts) {
  const known = conceptsIn(raw, concepts);
  return known.length === 1 ? known[0] : normalizePhrase(raw).replace(/ /g, '-');
}

// La clave de una regla: sus palabras normalizadas, una a una. La misma regla con otra puntuación o
// mayúsculas es la misma regla.
const slug = (text) => normalizePhrase(text).replace(/ /g, '-').slice(0, 80);

// Dónde se aprendió: la spec vigente y la tarea que se está cerrando, con su marca `[bug]`.
async function originOf(root) {
  const { config } = await loadConfig(root);
  // La spec ACTIVA (spec 036): en el worktree de una spec, la suya, no la de número más alto.
  const spec = await activeSpecFile(root, config.spec?.dir || 'specs', 'tasks.md');
  const task = currentTask(spec?.text || '');
  return {
    spec: spec?.dir ? basename(spec.dir) : '',
    task: (task.match(/\b(T\d+[a-z]?)\b/) || [, ''])[1],
    bug: /\[bug\]/i.test(task)
  };
}

// Cada línea de regla de la bitácora, entendida (`rule`) o no (`line`), con su huella.
async function logItems(root) {
  const items = [];
  for (const review of allReviews(await textOf(join(root, '.chalc/review.md')))) {
    for (const rule of review.learned) items.push({ print: printOf(review, [rule.concept, rule.text]), review, rule });
    for (const line of review.unreadLearned) items.push({ print: printOf(review, [line]), review, line });
  }
  return items;
}

// Las líneas que ninguna captura anterior marcó, una vez cada una.
function freshOf(items, seen) {
  const done = new Set(seen);
  return items.filter((item) => !done.has(item.print) && done.add(item.print));
}

// Las reglas nuevas como entradas de memoria. Las que el estado da por ya capturadas (ver `loadState`)
// no salen: quedan marcadas y nada más.
async function ruleEntries(root, items, { state, origin, commit }) {
  const concepts = await loadConcepts(root);
  const stored = state.lost ? new Set((await readMemory(root)).entries.map((e) => e.key)) : new Set();
  const entries = [];
  for (const { review, rule } of items) {
    const concept = conceptId(rule.concept, concepts);
    const title = rule.text.split(' — ')[0].trim();
    const key = `${concept}:${slug(title)}`;
    if (stored.has(key) || (state.legacy && review.date <= state.since)) continue;
    for (const synonym of rule.synonyms) await learnSynonym(root, concept, synonym);
    entries.push({
      key, kind: origin.bug ? 'bug' : 'rule', concepts: [concept], title,
      detail: rule.text, files: [...new Set(rule.text.match(REF) || [])], commit,
      origin: { spec: origin.spec, task: origin.task, role: review.role }
    });
  }
  return entries;
}

// Las supresiones aceptadas por la corrida del portón, si es posterior a `since`.
async function decisionEntries(root, { since, origin, commit }) {
  const state = parseGateState(await textOf(join(root, GATE_STATE_REL)));
  if (!state.exists || state.date <= since) return [];
  const concepts = await loadConcepts(root);
  return state.suppressions.map((s) => ({
    key: `decision:${s.rule}:${s.file}`, kind: 'decision', concepts: conceptsIn(`${s.reason} ${s.file}`, concepts),
    title: `${s.rule} aceptado en ${s.file}: ${s.reason}`, detail: s.reason, files: [s.file], commit,
    origin: { spec: origin.spec, task: origin.task, role: 'gate' }
  }));
}

// Captura lo nuevo desde la última vez. Devuelve cuántas reglas y decisiones guardó, y en `rejected` las
// líneas que querían ser regla aprendida y no se entendieron. `warned` lo pasa quien MUESTRA ese aviso:
// solo entonces la línea se da por avisada; si no, se repetiría en cada captura o no la vería nadie.
export async function capture(root, { now = new Date(), warned = false } = {}) {
  const state = await loadState(root);
  const context = { state, since: state.since, origin: await originOf(root), commit: (await headCommit(root)).slice(0, 10) };
  const items = await logItems(root);
  const fresh = freshOf(items, state.seen);

  const rules = await ruleEntries(root, fresh.filter((item) => item.rule), context);
  const decisions = await decisionEntries(root, context);
  for (const entry of [...rules, ...decisions]) await remember(root, entry, { now });

  const current = items.filter((item) => item.rule || warned || state.seen.has(item.print)).map((item) => item.print);
  await saveState(root, state, { now, current });
  await compactIfNeeded(root);
  return { rules: rules.length, decisions: decisions.length, rejected: fresh.filter((item) => item.line).map((item) => item.line) };
}
