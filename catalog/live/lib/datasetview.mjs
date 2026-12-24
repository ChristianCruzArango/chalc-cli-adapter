// datasetview.mjs — qué se enseña de los conjuntos de datos, sin DOM (spec 044, R44–R48). Responsabilidad
// ÚNICA: resumir particiones, juez y referencias de una tarjeta y comparar un candidato por partición.
// Razón de cambio: los criterios de esa lectura.
//
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.
//
// Estas funciones viajan DENTRO de la página (`page-eval-datasets.mjs` las inserta con `toString()`): solo se
// llaman entre sí, y a `generalization`, por su nombre.

import { generalization } from '../../evals/lib/generalize.mjs';

/** Los chips de la tarjeta: cuántos casos y etiquetas hay, y el estado del juez y de las referencias. */
export function setsSummary(item) {
  const sets = item.sets;
  if (!sets) return null;
  const { count, unreliable } = sets.judge || { count: 0 };
  const states = Object.values(sets.files || {}).map(file => file.refs).filter(Boolean);
  return {
    train: sets.train, test: sets.test, labels: sets.labels,
    judge: unreliable ? 'unreliable' : !count ? 'none' : count < 10 ? 'few' : 'ok',
    refs: !states.length ? 'none' : states.includes('eval-mal-planteada') ? 'bad' : states.includes('env-error') ? 'error' : 'ok'
  };
}

/**
 * Antes y después del candidato `n` en casos de mejora y de prueba, según la última corrida de cada eval. Solo las del
 * asistente de la corrida más reciente: dos asistentes no se promedian (R51).
 */
export function candidateSides(item, n, runs) {
  const latest = new Map();
  const usable = [];
  for (const run of runs) {
    if (run.status !== 'done' || run.candidate !== n || !run.comparison) continue;
    if (run.target.kind !== item.kind || run.target.id !== item.id || !item.sets?.files[run.evalFile]) continue;
    usable.push(run);
  }
  const newest = usable.reduce((best, run) => (!best || run.finishedAt > best.finishedAt ? run : best), null);
  for (const run of usable) {
    if (run.assistant !== newest.assistant) continue;
    const known = latest.get(run.evalFile);
    if (!known || run.finishedAt > known.finishedAt) latest.set(run.evalFile, run);
  }
  const rows = [...latest.values()].map(run => ({ split: item.sets.files[run.evalFile].split, ...run.comparison }));
  const sides = generalization(rows);
  return sides.train || sides.test ? sides : null;
}
