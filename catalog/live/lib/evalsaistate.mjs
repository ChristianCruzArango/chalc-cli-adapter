// evalsaistate.mjs — propuestas y trabajos de IA de un elemento en el estado del tablero (spec 044, R29–R35).
// Responsabilidad ÚNICA: leer de `.chalc/evals-out/` lo que está por revisar o en marcha.
// Razón de cambio: qué se enseña de ese trabajo.
//
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { progressOf } from '../../evals/lib/aiplan.mjs';
import { loadProposal, proposalDir } from '../../evals/lib/author.mjs';
import { inspectJsonValue } from '../../evals/lib/evalfile.mjs';
import { inspectDirChain } from '../../evals/lib/fsutil.mjs';
import { sanitizeTerminal } from '../../evals/lib/sanitize.mjs';
import { loadQueries } from '../../evals/lib/triggeropt.mjs';
import { importedOf } from './datasetstate.mjs';

const text = (value) => typeof value === 'string' ? value : '';

// R48: con todos sus casos ya guardados en evals/, una propuesta no tiene nada pendiente.
function isAccepted(cases, evalFiles) {
  const saved = new Set(evalFiles.map((file) => file.split('/').at(-1).replace(/\.eval\.(?:yaml|json)$/, '')));
  return cases.every((c) => saved.has(c.name));
}

async function proposalsOf(root, entry) {
  const dir = proposalDir(root, entry);
  if (!dir || (await inspectDirChain(root, dir)).status !== 'ok') return;
  const files = new Set(await readdir(dir).catch(() => []));
  for (let n = 1; n <= 20; n++) {
    if (files.has(n + '.json') && !files.has(n + '.discarded')) {
      const result = await loadProposal(root, entry, n);
      if (result.ok && !isAccepted(result.cases, entry.evalFiles)) (entry.proposals ??= []).push({ n, cases: result.cases.map(c => c.name) });
    }
    if (files.has('queries-' + n + '.json')) {
      const result = await loadQueries(root, entry, n);
      if (result.ok) (entry.batches ??= []).push({ n, queries: result.queries });
    }
  }
}

/** Añade a `entry` lo que haya en las carpetas de `stores`. */
export async function aiData(root, entry, stores) {
  if (stores.has('proposals')) await proposalsOf(root, entry);
  const imported = stores.has('imports') ? await importedOf(root, entry) : null;
  if (imported) entry.imported = imported;
  for (const name of ['ai', 'optimize']) {
    if (!stores.has(name)) continue;
    const data = await progressOf(root, entry, name);
    if (!text(data?.status) || inspectJsonValue(data)) continue;
    if (data.reason === 'env-error') data.detail = sanitizeTerminal(text(data.detail));
    entry[name] = data;
  }
}

/** Las carpetas que existen en `.chalc/evals-out/`. */
export async function aiStores(root) {
  const dir = await inspectDirChain(root, join(root, '.chalc/evals-out'));
  return new Set(dir.status === 'ok' ? await readdir(dir.realDir).catch(() => []) : []);
}
