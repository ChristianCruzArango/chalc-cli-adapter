// references.mjs — comprobar una eval con sus respuestas de referencia (spec 044, R45). Responsabilidad ÚNICA:
// calificar SOLO `reference.good` y `reference.bad` de cada caso —sin correr el asistente sobre el encargo—,
// decidir si las expectativas las distinguen y guardar el resultado junto a la huella de la eval.
// Razón de cambio: qué debe cumplir una referencia o dónde se guarda el resultado.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { listEvalFiles, readEvalFile } from './evalfile.mjs';
import { lintEval } from './evallint.mjs';
import { inspectDirChain, readSafeFile, writeAtomicFile } from './fsutil.mjs';
import { runGrade } from './grader.mjs';
import { graderName } from './graders.mjs';

const KINDS = ['good', 'bad'];
const MAX_STATE_BYTES = 256 * 1024;
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const reject = (reason, extra) => ({ ok: false, reason, ...extra });
const refsDir = (root) => join(root, '.chalc', 'evals-out', 'refs');
const stateName = (file) => `${sha256(file).slice(0, 32)}.json`;
const revisionOf = (value) => sha256(JSON.stringify(value));
const referencesOf = (c) => KINDS.filter((kind) => typeof c?.reference?.[kind] === 'string' && c.expectations?.length);

/** Llamadas de calificación que hará `check-refs`: una por referencia de cada caso con expectativas. */
export function referenceCalls(value) {
  return (Array.isArray(value?.cases) ? value.cases : []).reduce((sum, c) => sum + referencesOf(c).length, 0);
}

/**
 * La buena debe cumplir todas las expectativas; la mala, fallar al menos una. `good` y `bad` son las filas
 * calificadas (`[{ text, passed }]`) o `null` si el caso no trae esa referencia.
 */
export function referenceVerdict(expectations, good, bad) {
  const weak = [];
  for (const row of good ?? []) if (!row.passed) weak.push({ text: row.text, reason: 'good-fails' });
  if (bad && bad.every((row) => row.passed)) for (const text of expectations) weak.push({ text, reason: 'bad-passes' });
  return { status: weak.length ? 'eval-mal-planteada' : 'ok', weak };
}

async function openEval(root, file) {
  if (typeof file !== 'string' || !(await listEvalFiles(root)).includes(file)) return null;
  const read = await readEvalFile(root, file);
  return read.ok && !lintEval(read.value, file).length ? read.value : null;
}

async function gradeCase(c, options) {
  const rows = {};
  let costUsd = null;
  for (const kind of referencesOf(c)) {
    const res = await runGrade({ ...options, task: c.prompt, expected: c.expected ?? '', expectations: c.expectations, output: c.reference[kind], files: [], yes: true });
    if (Number.isFinite(res.costUsd)) costUsd = (costUsd ?? 0) + res.costUsd;
    if (!res.ok) return { failure: res, costUsd };
    rows[kind] = res.results.map(({ text, passed }) => ({ text, passed }));
  }
  return { name: c.name, ...referenceVerdict(c.expectations, rows.good ?? null, rows.bad ?? null), costUsd };
}

/** Califica las referencias de la eval `file` y guarda el resultado. Devuelve `{ ok, status, cases, calls, costUsd }`. */
export async function checkReferences({ root, file, assistant, model, lang, timeoutMs, signal, yes, now = () => new Date() }) {
  if (yes !== true) return reject('needs-approval');
  const value = await openEval(root, file);
  if (!value) return reject('invalid-file');
  const calls = referenceCalls(value);
  if (!calls) return reject('no-reference');
  const save = (result) => writeAtomicFile(root, refsDir(root), stateName(file), JSON.stringify({ file, revision: revisionOf(value), calls, grader: graderName(assistant, model), checkedAt: now().toISOString(), ...result }));
  const cases = [];
  let costUsd = null;
  for (const c of value.cases) {
    if (!referencesOf(c).length) continue;
    const graded = await gradeCase(c, { assistant, model, lang, timeoutMs, signal });
    if (Number.isFinite(graded.costUsd)) costUsd = (costUsd ?? 0) + graded.costUsd;
    if (graded.failure) {
      // Desde el tablero no hay terminal donde leer el fallo: queda guardado para la tarjeta.
      await save({ status: 'env-error', cases: [], costUsd });
      return reject(graded.failure.reason, { detail: graded.failure.detail, timeoutMs: graded.failure.timeoutMs });
    }
    cases.push({ name: graded.name, status: graded.status, weak: graded.weak });
  }
  const status = cases.every((c) => c.status === 'ok') ? 'ok' : 'eval-mal-planteada';
  if (!await save({ status, cases, costUsd })) return reject('unsafe-path');
  return { ok: true, status, cases, calls, costUsd };
}

/** El último resultado guardado de `file`, o `null` si no hay o la eval cambió desde entonces. */
export async function referenceState(root, file) {
  const value = await openEval(root, file);
  if (!value || (await inspectDirChain(root, refsDir(root))).status !== 'ok') return null;
  const { text } = await readSafeFile(root, join(refsDir(root), stateName(file)), MAX_STATE_BYTES);
  try {
    const saved = JSON.parse(text);
    return saved?.file === file && saved.revision === revisionOf(value) ? saved : null;
  } catch { return null; }
}
