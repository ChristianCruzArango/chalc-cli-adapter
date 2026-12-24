// runs.mjs — acceso a datos de evals y corridas (spec 044, R5, R10c, R10d). Responsabilidad ÚNICA:
// leer de forma segura y acotada los archivos de eval de cada elemento (`evals/<id>/`), la última corrida
// registrada (`.chalc/evals-out/runs/`) y la cola de resultados (`results.jsonl`). Razón de cambio:
// almacenamiento y lectura de corridas o archivos de eval.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { inspectRegularDir, openSafeRead, readSafeFile, resolveInsideRoot } from './fsutil.mjs';

export const RESULTS_REL = '.chalc/evals-out/results.jsonl';
const RUNS_DIR_REL = ['.chalc', 'evals-out', 'runs'];
const MAX_COMPARE_RUNS = 10000;
const MAX_TAIL_BYTES = 64 * 1024 * 1024;
const CHUNK_BYTES = 64 * 1024;
const MAX_LINE_BYTES = 2 * 1024 * 1024;

function parseRunLine(text) {
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function flushLine(prefix, state) {
  if (!state.oversized) {
    const total = prefix.length + state.carryBytes;
    if (total > 0 && total <= MAX_LINE_BYTES) {
      const text = state.carry.length
        ? Buffer.concat([prefix, ...state.carry.reverse()]).toString('utf8')
        : prefix.toString('utf8');
      const parsed = parseRunLine(text);
      if (parsed) state.runs.push(parsed);
    }
  }
  state.carry.length = 0;
  state.carryBytes = 0;
  state.oversized = false;
}

function pushCarry(segment, state) {
  if (state.oversized || !segment.length) return;
  if (state.carryBytes + segment.length > MAX_LINE_BYTES) {
    state.oversized = true;
    state.carry.length = 0;
    state.carryBytes = 0;
    return;
  }
  state.carry.push(Buffer.from(segment));
  state.carryBytes += segment.length;
}

function consumeChunk(chunk, state) {
  let end = chunk.length;
  while (state.runs.length < MAX_COMPARE_RUNS) {
    const nl = end > 0 ? chunk.lastIndexOf(0x0a, end - 1) : -1;
    if (nl < 0) {
      pushCarry(chunk.subarray(0, end), state);
      return;
    }
    flushLine(chunk.subarray(nl + 1, end), state);
    end = nl;
  }
}

/**
 * R10c, R10d: lee las últimas `MAX_COMPARE_RUNS` líneas JSON válidas de `results.jsonl` leyendo por bloques
 * desde el final y acotando la ventana a los últimos 64 MB con memoria acotada. Si el archivo supera 64 MB,
 * descarta la primera línea parcial de la cola.
 */
export async function readRuns(root) {
  const opened = await openSafeRead(root, join(root, ...RESULTS_REL.split('/')));
  if (opened.status !== 'ok') return [];
  const windowStart = Math.max(0, opened.size - MAX_TAIL_BYTES);
  const truncated = windowStart > 0;
  const buf = Buffer.alloc(Math.min(CHUNK_BYTES, opened.size || 1));
  const state = { runs: [], carry: [], carryBytes: 0, oversized: false };
  let pos = opened.size;
  try {
    while (pos > windowStart && state.runs.length < MAX_COMPARE_RUNS) {
      const readStart = Math.max(windowStart, pos - buf.length);
      const { bytesRead } = await opened.handle.read(buf, 0, pos - readStart, readStart);
      if (bytesRead <= 0) break;
      pos = readStart;
      consumeChunk(buf.subarray(0, bytesRead), state);
    }
  } finally {
    await opened.handle.close();
  }
  if (!truncated && state.runs.length < MAX_COMPARE_RUNS && state.carryBytes > 0) {
    flushLine(Buffer.alloc(0), state);
  }
  return state.runs;
}

async function evalsRootInfo(root, cache) {
  if (cache?.has('root')) return cache.get('root');
  const dir = await inspectRegularDir(root, join(root, 'evals'));
  let top = null;
  if (dir.status === 'ok') {
    try { top = new Set(await readdir(dir.realDir)); } catch { top = new Set(); }
  }
  const info = { dir, top };
  cache?.set('root', info);
  return info;
}

/** Lista los archivos `.eval.yaml` / `.eval.json` regulares de `evals/<id>/` en orden estable (R5). */
export async function evalFilesFor(root, id, cache = null) {
  const { dir: evalsDir, top } = await evalsRootInfo(root, cache);
  if (evalsDir.status !== 'ok') return [];
  const firstSeg = String(id).split('/')[0];
  if (top && !top.has(firstSeg)) return [];
  const targetDir = resolveInsideRoot(evalsDir.realDir, id);
  if (!targetDir) return [];
  const checked = await inspectRegularDir(root, targetDir);
  if (checked.status !== 'ok') return [];
  let names = [];
  try { names = await readdir(checked.realDir); } catch { return []; }
  const found = [];
  for (const name of names) {
    if (!name.endsWith('.eval.yaml') && !name.endsWith('.eval.json')) continue;
    try {
      const info = await lstat(join(checked.realDir, name));
      if (info.isSymbolicLink() || !info.isFile()) continue;
    } catch { continue; }
    found.push(`evals/${id}/${name}`);
  }
  return found.sort();
}

/** Última corrida por elemento (`kind:id` o `id`), desempatando fechas iguales por nombre de archivo menor (R2h). */
export async function latestRunsById(root, { readdir: listDir = readdir } = {}) {
  const checked = await inspectRegularDir(root, join(root, ...RUNS_DIR_REL));
  if (checked.status !== 'ok') return new Map();
  let names = [];
  try { names = [...await listDir(checked.realDir)].sort(); } catch { return new Map(); }
  const best = new Map();
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const file = resolveInsideRoot(checked.realDir, name);
    if (!file) continue;
    const read = await readSafeFile(root, file);
    if (read.status !== 'ok') continue;
    let run;
    try { run = JSON.parse(read.text); } catch { continue; }
    rememberLatestRun(best, run);
  }
  return best;
}

// El tablero actualiza el mismo índice durante su única lectura acotada del historial.
export function rememberLatestRun(best, run) {
  const id = run?.target?.id;
  if (typeof id !== 'string' || typeof run.finishedAt !== 'string' || typeof run.passRate !== 'number') return;
  const kind = typeof run.target.kind === 'string' ? run.target.kind : '';
  const key = kind ? `${kind}:${id}` : id;
  const prev = best.get(key);
  if (!prev) { best.set(key, { finishedAt: run.finishedAt, passRate: run.passRate }); return; }
  const ts = Date.parse(run.finishedAt);
  const prevTs = Date.parse(prev.finishedAt);
  const newer = Number.isFinite(ts) && Number.isFinite(prevTs) ? ts > prevTs : run.finishedAt > prev.finishedAt;
  if (newer) best.set(key, { finishedAt: run.finishedAt, passRate: run.passRate });
}
