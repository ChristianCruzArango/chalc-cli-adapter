// importstore.mjs — los lotes de episodios importados (spec 044, R47). Responsabilidad ÚNICA: guardar y leer
// un lote en `.chalc/evals-out/imports/` y convertir en eval o en etiqueta el episodio que el usuario acepta.
// Razón de cambio: el formato del lote o en qué se convierte un episodio.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { join } from 'node:path';
import { publish, safePath } from './author.mjs';
import { inspectJsonValue } from './evalfile.mjs';
import { inspectDirChain, readSafeFile, writeAtomicFile } from './fsutil.mjs';
import { appendLabel } from './labels.mjs';
import { createManualEval } from './manual.mjs';
import { trialsFor } from './splits.mjs';

const MAX_BATCH_BYTES = 16 * 1024 * 1024;
const MAX_BATCHES = 20;
const VERDICTS = { good: 'pass', bad: 'fail' };
const DESTINATIONS = ['train', 'test', 'dev'];
const reject = (reason) => ({ ok: false, reason });
const text = (value) => typeof value === 'string';
const optional = (value, allowed) => value === null || allowed.includes(value);

function importDir(root, item) {
  if (!['skill', 'agent'].includes(item?.kind) || !safePath(item.id) || item.id.includes('/')) return null;
  return join(root, '.chalc', 'evals-out', 'imports', `${item.kind}.${item.id}`);
}

const validEpisode = (e) => e !== null && typeof e === 'object' && [e.prompt, e.output, e.at, e.source].every(text)
  && (e.reaction === null || text(e.reaction)) && optional(e.suggested, ['pass', 'fail']) && DESTINATIONS.includes(e.split)
  && optional(e.decided ?? null, [...DESTINATIONS, 'discard']);

/** Guarda un lote nuevo con el primer número libre, sin sobrescribir. */
export async function saveBatch(root, item, batch) {
  const dir = importDir(root, item);
  if (!dir) return reject('unsafe-path');
  const content = JSON.stringify({ item: { kind: item.kind, id: item.id }, ...batch });
  if (Buffer.byteLength(content) > MAX_BATCH_BYTES) return reject('too-large');
  for (let n = 1; n <= MAX_BATCHES; n += 1) {
    const result = await publish(root, dir, `${n}.json`, content);
    if (result === 'written') return { ok: true, n };
    if (result === 'unsafe') return reject('unsafe-path');
  }
  return reject('limit');
}

/** El lote `n`, con solo los episodios bien formados, o `null`. El archivo no es de confianza. */
export async function loadBatch(root, item, n) {
  const dir = importDir(root, item);
  if (!dir || !Number.isInteger(n) || n < 1 || n > MAX_BATCHES || (await inspectDirChain(root, dir)).status !== 'ok') return null;
  const read = await readSafeFile(root, join(dir, `${n}.json`), MAX_BATCH_BYTES);
  let batch;
  try { batch = JSON.parse(read.text); } catch { return null; }
  if (!Array.isArray(batch?.episodes) || inspectJsonValue(batch) || batch.item?.kind !== item.kind || batch.item.id !== item.id) return null;
  const queries = (list) => (Array.isArray(list) ? list.filter(text) : []);
  return {
    ...batch, episodes: batch.episodes.filter(validEpisode),
    activation: { used: queries(batch.activation?.used), unused: queries(batch.activation?.unused) }
  };
}

/** El estado de la importación que enseña el tablero, o `null`. */
export async function importStatus(root, item) {
  const dir = importDir(root, item);
  if (!dir || (await inspectDirChain(root, dir)).status !== 'ok') return null;
  const read = await readSafeFile(root, join(dir, 'status.json'), 64 * 1024);
  try {
    const status = JSON.parse(read.text);
    return text(status?.status) ? status : null;
  } catch { return null; }
}

export async function saveImportStatus(root, item, status) {
  const dir = importDir(root, item);
  if (!dir || (await inspectDirChain(root, dir, { create: true })).status !== 'ok') return false;
  return writeAtomicFile(root, dir, 'status.json', JSON.stringify(status));
}

// El episodio queda marcado para no ofrecerlo dos veces.
async function markDecided(root, item, n, { batch, episode, decided }) {
  episode.decided = decided;
  await writeAtomicFile(root, importDir(root, item), `${n}.json`, JSON.stringify(batch));
  const status = await importStatus(root, item);
  if (status?.n === n) await saveImportStatus(root, item, { ...status, pending: batch.episodes.filter((e) => !e.decided).length });
}

async function toLabel({ root, item, verdict, expectations, note = '', now }, episode) {
  const [expectation] = Array.isArray(expectations) ? expectations : [];
  if (!text(expectation) || !expectation.trim()) return { ok: false, errors: [{ field: 'expectations', code: 'required' }] };
  if (expectation.length > 300) return { ok: false, errors: [{ field: 'expectations', index: 0, code: 'too-long' }] };
  const saved = await appendLabel({ root, item, label: { expectation, output: episode.output, ai: null, human: VERDICTS[verdict], note, split: 'dev' }, now });
  return saved.ok ? { ok: true, labels: saved.count } : saved;
}

function toEval({ root, item, shared, verdict, split, name, prompt, expectations }, episode) {
  return createManualEval({
    root, item, shared, form: {
      name, prompt: prompt ?? episode.prompt, expected: '', expectations, files: [], checks: [],
      usesTarget: true, baseline: true, trials: trialsFor(split), split,
      [verdict === 'good' ? 'referenceGood' : 'referenceBad']: episode.output
    }
  });
}

/**
 * Decide el episodio `k` (desde 1) del lote `n`: `verdict` good | bad | discard y `split` train | test | dev.
 * Un caso crea una eval cuyas expectativas escribe el usuario; `dev` añade una etiqueta de calibración.
 */
export async function acceptEpisode(options) {
  const { root, item, n, k, verdict, split } = options;
  const batch = await loadBatch(root, item, n);
  if (!batch) return reject('no-import');
  const episode = Number.isInteger(k) ? batch.episodes[k - 1] : undefined;
  if (!episode) return reject('no-episode');
  if (episode.decided) return reject('already-decided');
  if (verdict === 'discard') {
    await markDecided(root, item, n, { batch, episode, decided: 'discard' });
    return { ok: true, discarded: true };
  }
  if (!Object.hasOwn(VERDICTS, String(verdict)) || !DESTINATIONS.includes(split)) return reject('invalid-decision');
  const res = await (split === 'dev' ? toLabel : toEval)(options, episode);
  if (res.ok) await markDecided(root, item, n, { batch, episode, decided: split });
  return res;
}
