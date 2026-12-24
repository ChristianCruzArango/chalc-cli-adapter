// splits.mjs — partición de los casos de eval en mejora y prueba (spec 044, R44). Responsabilidad ÚNICA:
// decir a qué partición pertenece una eval, cuántos intentos le tocan por defecto, repartir casos nuevos de
// forma estable y cambiar la partición de una eval ya escrita. Razón de cambio: las reglas de la partición.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { createHash } from 'node:crypto';
import { basename, dirname } from 'node:path';
import { serializeEval } from './draft.mjs';
import { inspectJsonValue, listEvalFiles, parseYamlSubset } from './evalfile.mjs';
import { lintEval } from './evallint.mjs';
import { cmp, readSafeFile, resolveInsideRoot, writeAtomicFile } from './fsutil.mjs';

export const SPLITS = ['train', 'test'];
const MAX_EVAL_BYTES = 1024 * 1024;
const TRAIN_SHARE = 0.6;
const MIN_PER_SIDE = 2;

export const isSplit = (value) => SPLITS.includes(value);

/** La partición de una eval: `train` solo si lo declara; todo lo demás es un caso de prueba. */
export const splitOf = (value) => (value?.split === 'train' ? 'train' : 'test');

/** Intentos por defecto: los casos de prueba se repiten para medir la varianza. */
export const trialsFor = (split) => (split === 'test' ? 3 : 1);

const digest = (name) => createHash('sha256').update(String(name), 'utf8').digest('hex');

/** Reparte nombres 60/40 según su huella: el mismo conjunto da el mismo reparto en cualquier orden. */
export function assignSplits(names) {
  const ordered = [...new Set(names)].sort((a, b) => cmp(digest(a), digest(b)) || cmp(a, b));
  const total = ordered.length;
  let train = Math.max(1, Math.round(total * TRAIN_SHARE));
  if (total >= 2 * MIN_PER_SIDE) train = Math.min(Math.max(train, MIN_PER_SIDE), total - MIN_PER_SIDE);
  return Object.fromEntries(ordered.map((name, index) => [name, index < train ? 'train' : 'test']));
}

function parse(file, text) {
  if (file.endsWith('.json')) {
    try {
      const value = JSON.parse(text);
      return inspectJsonValue(value) ? null : value;
    } catch { return null; }
  }
  const parsed = parseYamlSubset(text);
  return parsed.ok ? parsed.value : null;
}

// Los intentos acompañan a la partición solo si seguían en el valor por defecto de la anterior.
function movedTrials(value, split) {
  const current = Number.isInteger(value.trials) ? value.trials : 1;
  const previous = isSplit(value.split) ? trialsFor(value.split) : 1;
  return current === previous ? trialsFor(split) : current;
}

/** Cambia la partición de una eval del listado de `evals/`, de forma atómica. */
export async function setEvalSplit({ root, file, split }) {
  if (!isSplit(split)) return { ok: false, reason: 'invalid-split' };
  if (typeof file !== 'string' || !(await listEvalFiles(root)).includes(file)) return { ok: false, reason: 'invalid-file' };
  const full = resolveInsideRoot(root, file);
  const read = full ? await readSafeFile(root, full, MAX_EVAL_BYTES) : { status: 'unsafe' };
  if (read.status !== 'ok') return { ok: false, reason: 'invalid-file' };
  const value = parse(file, read.text);
  if (!value || lintEval(value, file).length) return { ok: false, reason: 'invalid-eval' };
  const next = { ...value, split, trials: movedTrials(value, split) };
  const content = file.endsWith('.json') ? `${JSON.stringify(next, null, 2)}\n` : serializeEval(next);
  // Segunda lectura justo antes de escribir: no se pisa una edición hecha entre tanto.
  if ((await readSafeFile(root, full, MAX_EVAL_BYTES)).text !== read.text) return { ok: false, reason: 'stale-preview' };
  const written = await writeAtomicFile(root, dirname(full), basename(full), content);
  return written ? { ok: true, file, split, trials: next.trials } : { ok: false, reason: 'unsafe-path' };
}
