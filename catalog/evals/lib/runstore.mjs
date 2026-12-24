// runstore.mjs — almacén seguro de corridas de evals con progreso incremental (spec 044, R19).
// Responsabilidad ÚNICA: crear, actualizar por intento, cerrar y leer registros JSON de corridas
// en `.chalc/evals-out/runs/<id>.json` con escrituras atómicas y sin seguir enlaces simbólicos.
// Razón de cambio: formato o ubicación de los archivos de corrida.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { compareRuns } from './candidates.mjs';
import { runCosts } from './costs.mjs';
import { diagnose } from './diagnose.mjs';
import { briefText } from './evalsummary.mjs';
import { inspectRegularDir, readSafeFile, writeAtomicFile } from './fsutil.mjs';

const RUNS_SEGMENTS = ['.chalc', 'evals-out', 'runs'];
const RUN_ID_RE = /^\d{8}-\d{6}-[a-z0-9]{6}$/;
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const MAX_TRIAL_OUTPUT_BYTES = 256 * 1024;
const VALID_FINISH_STATUS = new Set(['done', 'cancelled', 'failed']);

const pad2 = (n) => String(n).padStart(2, '0');
const runsDir = (root) => join(root, ...RUNS_SEGMENTS);
export const isValidRunId = (id) => typeof id === 'string' && RUN_ID_RE.test(id);

function makeRunId(date) {
  const stamp = `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}-${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}`;
  const bytes = randomBytes(6);
  let suffix = '';
  for (const byte of bytes) suffix += ID_ALPHABET[byte % ID_ALPHABET.length];
  return `${stamp}-${suffix}`;
}

// Acota un texto a `MAX_TRIAL_OUTPUT_BYTES` bytes UTF-8 sin partir un carácter multibyte por la mitad.
function capOutput(value) {
  if (typeof value !== 'string') return value;
  if (Buffer.byteLength(value, 'utf8') <= MAX_TRIAL_OUTPUT_BYTES) return value;
  const buf = Buffer.from(value, 'utf8');
  let end = MAX_TRIAL_OUTPUT_BYTES;
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end -= 1;
  return buf.subarray(0, end).toString('utf8');
}

function sanitizeTrial(trial) {
  const next = { ...trial, output: capOutput(trial.output) };
  if (trial.trajectory && typeof trial.trajectory === 'object') {
    next.trajectory = { ...trial.trajectory, output: capOutput(trial.trajectory.output) };
  }
  return next;
}

// Verifica que los segmentos `.chalc`, `.chalc/evals-out` y `.chalc/evals-out/runs` sean carpetas regulares.
async function hasRegularRunsAncestors(root, requireAll) {
  let cur = root;
  for (const seg of RUNS_SEGMENTS) {
    cur = join(cur, seg);
    const checked = await inspectRegularDir(root, cur);
    if (checked.status === 'unsafe') return false;
    if (checked.status === 'missing') return !requireAll;
  }
  return true;
}

function computeWithPassRate(trials) {
  let passed = 0;
  let valid = 0;
  for (const item of trials) {
    if (item?.variant !== 'with') continue;
    if (item.outcome === 'pass') { passed += 1; valid += 1; }
    else if (item.outcome === 'fail') { valid += 1; }
  }
  return valid > 0 ? passed / valid : null;
}

/**
 * Crea una nueva corrida en estado `running` y progreso `0/total` en `.chalc/evals-out/runs/<id>.json`.
 * Devuelve `{ ok, id, rel }`.
 */
export async function createRun(root, { target, evalFile, evalLabel, assistant, grader, total, now, candidate } = {}) {
  if (!(await hasRegularRunsAncestors(root, false))) return { ok: false, id: null, rel: null };
  const date = typeof now === 'function' ? now() : new Date();
  const id = makeRunId(date);
  const rel = `.chalc/evals-out/runs/${id}.json`;
  const run = {
    id,
    target,
    evalFile,
    evalLabel: briefText(evalLabel),
    candidate,
    assistant,
    grader,
    status: 'running',
    startedAt: date.toISOString(),
    finishedAt: null,
    passRate: null,
    progress: { done: 0, total },
    trials: []
  };
  const ok = await writeAtomicFile(root, runsDir(root), `${id}.json`, JSON.stringify(run, null, 2));
  return ok ? { ok: true, id, rel } : { ok: false, id: null, rel: null };
}

/**
 * Lee el registro de una corrida por su id validado. Devuelve el objeto o `null` si no existe,
 * el id es inválido o la ruta no es segura.
 */
export async function readRun(root, id, maxBytes) {
  if (!isValidRunId(id)) return null;
  if (!(await hasRegularRunsAncestors(root, true))) return null;
  const read = await readSafeFile(root, join(runsDir(root), `${id}.json`), maxBytes);
  if (read.status !== 'ok') return null;
  try {
    const parsed = JSON.parse(read.text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// R19: publicar el intento antes de preparar la copia, sin adelantar el contador de terminados.
export async function startTrial(root, id, meta, now) {
  const run = await readRun(root, id);
  if (run?.status !== 'running') return { ok: false };
  run.current = { ...meta, startedAt: now().toISOString() };
  const ok = await writeAtomicFile(root, runsDir(root), `${id}.json`, JSON.stringify(run, null, 2));
  return { ok };
}

/**
 * Añade un intento a una corrida existente, acotando su salida a 256 KiB y actualizando
 * `progress.done` con escritura atómica. Devuelve `{ ok }`.
 */
export async function recordTrial(root, id, trial) {
  const run = await readRun(root, id);
  if (!run || !Array.isArray(run.trials)) return { ok: false };
  delete run.current;
  const trials = [...run.trials, sanitizeTrial(trial)];
  const next = {
    ...run,
    ...runCosts(trials),
    progress: { done: trials.length, total: run.progress?.total ?? trials.length },
    trials
  };
  const ok = await writeAtomicFile(root, runsDir(root), `${id}.json`, JSON.stringify(next, null, 2));
  return { ok };
}

/**
 * Cierra una corrida existente con estado `done | cancelled | failed`, marca `finishedAt` y calcula
 * `passRate` sobre los intentos válidos (`pass`/`fail`) de la variante `with` (o `null` si no hay).
 */
export async function finishRun(root, id, { status, now, previous } = {}) {
  if (!VALID_FINISH_STATUS.has(status)) return { ok: false };
  const run = await readRun(root, id);
  if (!run || !Array.isArray(run.trials)) return { ok: false };
  const date = typeof now === 'function' ? now() : new Date();
  delete run.current;
  const next = {
    ...run,
    status,
    finishedAt: date.toISOString(),
    ...runCosts(run.trials),
    passRate: computeWithPassRate(run.trials),
    diagnosis: diagnose(run)
  };
  if (run.candidate !== undefined && status === 'done') next.comparison = compareRuns(previous, next);
  const ok = await writeAtomicFile(root, runsDir(root), `${id}.json`, JSON.stringify(next, null, 2));
  return { ok };
}
