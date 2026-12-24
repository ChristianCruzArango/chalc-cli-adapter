// generalize.mjs — ¿la mejora de un candidato generaliza? (spec 044, R44). Responsabilidad ÚNICA: comparar el
// antes y el después de un candidato por separado en los casos de mejora y en los de prueba, y dar el veredicto.
// Razón de cambio: cómo se decide que una mejora generaliza.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { itemEvals } from './itemevals.mjs';
import { readPastRuns } from './plan.mjs';

// `mean`, `side` y `generalization` viajan también dentro de la página del tablero: no usan nada más.
export function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function side(rows, split) {
  const measured = rows.filter((row) => row.split === split && Number.isFinite(row.before) && Number.isFinite(row.after));
  if (!measured.length) return null;
  const before = mean(measured.map((row) => row.before));
  const after = mean(measured.map((row) => row.after));
  return { before, after, delta: after - before, evals: measured.length };
}

/**
 * `rows`: `[{ split, before, after }]`, una por eval. Veredicto: `general` (sube en ambos), `not-general`
 * (sube en mejora y no en prueba), `untested` (sube en mejora, sin medir en prueba) o `none`.
 */
export function generalization(rows) {
  const train = side(rows, 'train');
  const test = side(rows, 'test');
  let verdict = 'none';
  if (train && train.delta > 0) verdict = !test ? 'untested' : test.delta > 0 ? 'general' : 'not-general';
  return { train, test, verdict };
}

/**
 * La comparación del candidato `n` con la última corrida terminada de cada eval del elemento. Solo cuenta las de un
 * asistente: `assistant` o, sin él, el de la corrida más reciente del candidato (R51).
 */
export async function candidateComparison(root, item, n, { assistant } = {}) {
  const evals = await itemEvals(root, item);
  const runs = await readPastRuns(root, null, (run) => run?.status === 'done' && run.candidate === n
    && run.target?.kind === item.kind && run.target.id === item.id && typeof run.finishedAt === 'string');
  const newest = runs.reduce((best, run) => (!best || run.finishedAt > best.finishedAt ? run : best), null);
  const wanted = assistant ?? newest?.assistant;
  const latest = new Map();
  for (const run of runs) {
    if (run.assistant !== wanted) continue;
    const known = latest.get(run.evalFile);
    if (!known || run.finishedAt > known.finishedAt) latest.set(run.evalFile, run);
  }
  const rows = [];
  for (const entry of evals) {
    const comparison = latest.get(entry.file)?.comparison;
    if (comparison) rows.push({ file: entry.file, split: entry.split, before: comparison.before, after: comparison.after });
  }
  return { ...generalization(rows), files: rows, ...(wanted && { assistant: wanted }) };
}
