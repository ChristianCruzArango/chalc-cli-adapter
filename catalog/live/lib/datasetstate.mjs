// datasetstate.mjs — los conjuntos de datos de un elemento en el estado del tablero (spec 044, R44–R48).
// Responsabilidad ÚNICA: leer particiones, etiquetas, referencias e importación de un elemento y anotar en el
// detalle de una corrida lo que el usuario ya opinó. Razón de cambio: qué se enseña de los conjuntos de datos.
//
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.

import { listEvalFiles, readEvalFile } from '../../evals/lib/evalfile.mjs';
import { lintProjectEval } from '../../evals/lib/evallint.mjs';
import { importStatus } from '../../evals/lib/importstore.mjs';
import { MAX_LABEL_OUTPUT, latestJudge, readLabels } from '../../evals/lib/labels.mjs';
import { referenceCalls, referenceState } from '../../evals/lib/references.mjs';
import { IMPORT_BUDGET_MS } from '../../evals/lib/sessionimport.mjs';
import { isSplit, splitOf } from '../../evals/lib/splits.mjs';

const list = (value) => (Array.isArray(value) ? value : []);

/** `{ train, test, labels, judge, partitioned, files }`. `values` son las evals válidas: archivo → contenido. */
export async function datasetsOf(root, item, values, { withRefs }) {
  const sets = { train: 0, test: 0, labels: 0, partitioned: false, files: {} };
  for (const [file, value] of Object.entries(values)) {
    const split = splitOf(value);
    sets[split] += 1;
    sets.partitioned ||= isSplit(value.split);
    sets.files[file] = { split, references: referenceCalls(value) };
    const state = withRefs && sets.files[file].references ? await referenceState(root, file) : null;
    if (!state) continue;
    sets.files[file].refs = ['ok', 'env-error'].includes(state.status) ? state.status : 'eval-mal-planteada';
    const weak = list(state.cases).flatMap((c) => list(c?.weak)).filter((row) => typeof row?.text === 'string').slice(0, 10);
    if (weak.length) sets.files[file].weak = weak;
  }
  const labels = await readLabels(root, item);
  return { ...sets, labels: labels.length, judge: latestJudge(labels) };
}

/** El avance de la importación. Una que dejó de avanzar más allá de su plazo se da por fallida. */
export async function importedOf(root, item) {
  const status = await importStatus(root, item);
  const age = Date.now() - Date.parse(status?.startedAt);
  return status?.status === 'running' && !(age < IMPORT_BUDGET_MS + 60_000) ? { ...status, status: 'failed', reason: 'failed' } : status;
}

/** Anota en `run` la partición de su eval y, en cada expectativa, si el usuario estuvo de acuerdo. */
export async function annotateRun(root, run) {
  if ((await listEvalFiles(root)).includes(run.evalFile)) {
    const read = await readEvalFile(root, run.evalFile);
    if (read.ok && !(await lintProjectEval(root, read.value, run.evalFile)).length && isSplit(read.value.split)) run.split = read.value.split;
  }
  const { kind, id } = run.target || {};
  const labels = await readLabels(root, { kind, id });
  if (!labels.length) return;
  const known = new Map(labels.map((label) => [JSON.stringify([label.expectation, label.output, label.ai]), label.human]));
  for (const trial of list(run.trials)) {
    if (typeof trial?.output !== 'string') continue;
    for (const result of list(trial.results)) {
      const human = result?.kind === 'expectation' && known.get(JSON.stringify([result.text, trial.output.slice(0, MAX_LABEL_OUTPUT), result.status]));
      if (human) result.agree = human === result.status;
    }
  }
}
