// trainruns.mjs — qué corridas puede leer «Mejorar con IA» (spec 044, R33, R44). Responsabilidad ÚNICA:
// elegir la corrida terminada de un elemento y, si sus evals están particionadas, admitir solo las de casos
// de mejora: los de prueba quedan apartados para saber si la mejora generaliza.
// Razón de cambio: las reglas de selección de corridas para mejorar.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { itemEvals } from './itemevals.mjs';
import { readPastRuns } from './plan.mjs';
import { isValidRunId, readRun } from './runstore.mjs';

const MAX_RUN_BYTES = 64 * 1024 * 1024;
const matches = (run, item) => run?.status === 'done' && run.target?.kind === item.kind && run.target.id === item.id;
const failed = (run) => Array.isArray(run.trials) && run.trials.some((trial) => trial?.outcome === 'fail');
const newest = (a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt);

/** La corrida terminada `id` del elemento o, sin id, la más reciente. `null` si no hay. */
export async function finishedRun(root, item, id) {
  if (id !== undefined) {
    const run = await readRun(root, id, MAX_RUN_BYTES);
    return matches(run, item) && run.id === id ? id : null;
  }
  const runs = await readPastRuns(root, null, (run, name) =>
    matches(run, item) && isValidRunId(run.id) && name === run.id + '.json');
  runs.sort(newest);
  return runs[0]?.id ?? null;
}

// La última corrida con fallos del original (sin candidato) de cada eval de mejora, todas del mismo asistente (R51):
// el de `assistant` o, sin él, el de la más reciente que tenga fallos.
async function failingTrainRuns(root, item, files, assistant) {
  const runs = await readPastRuns(root, null, (run, name) => matches(run, item) && run.candidate === undefined
    && isValidRunId(run.id) && name === run.id + '.json' && files.has(run.evalFile));
  const latest = new Map();
  for (const run of runs.sort(newest)) {
    const key = JSON.stringify([run.assistant, run.evalFile]);
    if (!latest.has(key)) latest.set(key, run);
  }
  const failing = [...latest.values()].filter(failed);
  const { assistant: wanted } = assistant ?? failing[0] ?? {};
  return failing.filter((run) => run.assistant === wanted);
}

/**
 * Con evals particionadas: `{ ok, runIds }` solo de casos de mejora con fallos, o `{ ok: false, reason }`
 * (`test-run`, `no-train-run`, `no-run`). Sin ninguna eval particionada devuelve `null`: rige la regla anterior.
 */
export async function trainSelection(root, item, id) {
  const evals = await itemEvals(root, item);
  if (!evals.some((entry) => entry.declared)) return null;
  const files = new Set(evals.filter((entry) => entry.split === 'train').map((entry) => entry.file));
  if (id === undefined) {
    const failing = await failingTrainRuns(root, item, files);
    return failing.length ? { ok: true, runIds: failing.map((run) => run.id) } : { ok: false, reason: 'no-train-run' };
  }
  const run = await readRun(root, id, MAX_RUN_BYTES);
  if (run?.id !== id || run.status !== 'done') return { ok: false, reason: 'no-run' };
  if (!files.has(run.evalFile)) return { ok: false, reason: 'test-run' };
  const failing = await failingTrainRuns(root, item, files, { assistant: run.assistant });
  return { ok: true, runIds: [id, ...failing.filter((other) => other.id !== id).map((other) => other.id)] };
}

/** Las corridas que alimentan la mejora: `{ ok, partitioned, runIds }` o `{ ok: false, reason }`. */
export async function improvementRuns(root, item, id) {
  const selection = await trainSelection(root, item, id);
  if (selection) return { ...selection, partitioned: true };
  const runId = await finishedRun(root, item, id);
  return runId ? { ok: true, partitioned: false, runIds: [runId] } : { ok: false, reason: 'no-run' };
}
