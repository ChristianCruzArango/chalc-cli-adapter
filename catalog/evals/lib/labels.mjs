// labels.mjs — etiquetas humanas para calibrar al juez (spec 044, R46). Responsabilidad ÚNICA: guardar en
// `evals/<elemento>/labels.jsonl` lo que el usuario opina de cada veredicto, medir cuánto coincide el juez con
// él y elegir qué etiquetas se enseñan al calificador como ejemplos. Razón de cambio: el formato de la etiqueta,
// las métricas o la selección de ejemplos.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { join } from 'node:path';
import { listEvalFiles, readEvalFile } from './evalfile.mjs';
import { lintEval } from './evallint.mjs';
import { inspectDirChain, readSafeFile, writeAtomicFile } from './fsutil.mjs';
import { itemFolder } from './itemevals.mjs';
import { isValidRunId, readRun } from './runstore.mjs';

export const MAX_LABEL_OUTPUT = 4000;
const MAX_NOTE = 500;
const MAX_EXPECTATION = 300;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MIN_FOR_VERDICT = 10;
const MIN_AGREEMENT = 0.8;
const VERDICTS = ['pass', 'fail'];
const LABEL_SPLITS = ['train', 'test', 'dev'];
const reject = (reason) => ({ ok: false, reason });
const safeId = (id) => typeof id === 'string' && /^[^/\\\0]+$/.test(id) && id !== '.' && id !== '..';

function cleanLabel(label, now) {
  if (label === null || typeof label !== 'object') return null;
  const { expectation, output, ai = null, human, note = '', split, grader } = label;
  if (typeof expectation !== 'string' || !expectation.trim() || expectation.length > MAX_EXPECTATION) return null;
  if (typeof output !== 'string' || !VERDICTS.includes(human) || (ai !== null && !VERDICTS.includes(ai))) return null;
  if (typeof note !== 'string' || note.length > MAX_NOTE || !LABEL_SPLITS.includes(split)) return null;
  if (grader !== undefined && (typeof grader !== 'string' || grader.length > MAX_EXPECTATION)) return null;
  const at = typeof label.at === 'string' && Number.isFinite(Date.parse(label.at)) ? label.at : now().toISOString();
  return { expectation, output: output.slice(0, MAX_LABEL_OUTPUT), ai, human, note, split, at, ...(grader && { grader }) };
}

// `folder` la pone quien ya conoce la carpeta del elemento, para no repetir el inventario en cada sondeo.
async function labelsFile(root, item) {
  if (!safeId(item?.id)) return null;
  const dir = join(root, 'evals', item.folder ?? await itemFolder(root, item));
  return { dir, full: join(dir, 'labels.jsonl') };
}

/** Añade una etiqueta. El archivo se reescribe entero de forma atómica: nunca queda a medias ni pierde líneas. */
export async function appendLabel({ root, item, label, now = () => new Date() }) {
  const clean = cleanLabel(label, now);
  if (!clean) return reject('invalid-label');
  const place = await labelsFile(root, item);
  if (!place || (await inspectDirChain(root, place.dir, { create: true })).status !== 'ok') return reject('unsafe-path');
  const read = await readSafeFile(root, place.full);
  if (read.status === 'unsafe') return reject('unsafe-path');
  const before = read.status === 'ok' ? read.text : '';
  const next = before + (before && !before.endsWith('\n') ? '\n' : '') + JSON.stringify(clean) + '\n';
  if (Buffer.byteLength(next) > MAX_FILE_BYTES) return reject('too-large');
  // Segunda lectura justo antes de escribir: otra etiqueta guardada entre tanto no se pisa.
  const again = await readSafeFile(root, place.full);
  if ((again.status === 'ok' ? again.text : '') !== before) return reject('stale-preview');
  if (!await writeAtomicFile(root, place.dir, 'labels.jsonl', next)) return reject('unsafe-path');
  return { ok: true, count: next.split('\n').length - 1 };
}

// Cambiar de opinión añade otra línea; al leer cuenta la última sobre el mismo veredicto.
const sameVerdict = ({ expectation, output, ai, split, grader }) => JSON.stringify([expectation, output, ai, split, grader]);

/** Las etiquetas legibles del elemento, en el orden en que se guardaron. Una línea dañada se ignora. */
export async function readLabels(root, item) {
  const place = await labelsFile(root, item);
  if (!place || (await inspectDirChain(root, place.dir)).status !== 'ok') return [];
  const read = await readSafeFile(root, place.full, MAX_FILE_BYTES);
  if (read.status !== 'ok') return [];
  const labels = [];
  for (const line of read.text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const clean = cleanLabel(JSON.parse(line), () => new Date(0));
      if (clean) labels.push(clean);
    } catch { /* línea dañada */ }
  }
  const latest = new Map();
  for (const label of labels) {
    latest.delete(sameVerdict(label));
    latest.set(sameVerdict(label), label);
  }
  return [...latest.values()];
}

const ratio = (hits, total) => (total ? hits / total : null);

/** Acuerdo, TPR (buenas que el juez acepta) y TNR (malas que rechaza) del juez frente al usuario. */
export function judgeMetrics(labels) {
  const graded = labels.filter((label) => VERDICTS.includes(label.ai));
  const good = graded.filter((label) => label.human === 'pass');
  const bad = graded.filter((label) => label.human === 'fail');
  const agreement = ratio(graded.filter((label) => label.ai === label.human).length, graded.length);
  return {
    count: graded.length, agreement,
    tpr: ratio(good.filter((label) => label.ai === 'pass').length, good.length),
    tnr: ratio(bad.filter((label) => label.ai === 'fail').length, bad.length),
    unreliable: graded.length >= MIN_FOR_VERDICT && agreement < MIN_AGREEMENT
  };
}

/**
 * Las métricas del calificador más reciente (R52): cambiar de juez empieza otra cuenta. Las etiquetas antiguas, sin
 * calificador anotado, forman la suya.
 */
export function latestJudge(labels) {
  const graded = labels.filter((label) => VERDICTS.includes(label.ai));
  const last = graded.reduce((best, label) => (!best || Date.parse(label.at) >= Date.parse(best.at) ? label : best), null);
  const metrics = judgeMetrics(graded.filter((label) => label.grader === last?.grader));
  return last?.grader ? { ...metrics, grader: last.grader } : metrics;
}

/**
 * Los ejemplos que ve el calificador: las discrepancias más recientes, mitad buenas y mitad malas, hasta `max`.
 * Son juicios humanos: valen para cualquier calificador. Las etiquetas de casos de prueba nunca salen de aquí: enseñárselas al juez contaminaría la prueba.
 */
export function gradeExamples(labels, { max = 6 } = {}) {
  const recent = labels.filter((label) => label.split !== 'test' && label.ai !== label.human)
    .sort((a, b) => Date.parse(b.at ?? 0) - Date.parse(a.at ?? 0));
  const half = Math.floor(max / 2);
  const good = recent.filter((label) => label.human === 'pass');
  const bad = recent.filter((label) => label.human === 'fail');
  const picked = new Set([...good.slice(0, half), ...bad.slice(0, half)]);
  for (const label of recent) if (picked.size < max) picked.add(label);
  return recent.filter((label) => picked.has(label))
    .map(({ expectation, output, human, note }) => ({ expectation, output, verdict: human, note }));
}

export async function examplesFor(root, item) {
  return gradeExamples(await readLabels(root, item));
}

// Solo una eval del listado que declare `train` permite usar la etiqueta como ejemplo.
async function splitOfRun(root, run) {
  if (!(await listEvalFiles(root)).includes(run.evalFile)) return 'test';
  const read = await readEvalFile(root, run.evalFile);
  return read.ok && !lintEval(read.value, run.evalFile).length && read.value.split === 'train' ? 'train' : 'test';
}

/** Etiqueta una expectativa calificada de una corrida: `agree` dice si el usuario comparte el veredicto de la IA. */
export async function labelFromRun({ root, runId, case: name, variant, attempt, expectation, agree, note = '', now }) {
  if (!isValidRunId(runId) || typeof agree !== 'boolean') return reject('invalid-label');
  const run = await readRun(root, runId, 64 * 1024 * 1024);
  if (run?.id !== runId || !Array.isArray(run.trials) || !safeId(run.target?.id)) return reject('no-run');
  const trial = run.trials.find((t) => t?.case === name && t.variant === variant && t.attempt === attempt);
  const result = (Array.isArray(trial?.results) ? trial.results : [])
    .find((r) => r?.id === expectation && r.kind === 'expectation' && VERDICTS.includes(r.status));
  if (!result || typeof trial.output !== 'string') return reject('invalid-label');
  const item = { kind: run.target.kind, id: run.target.id };
  const human = agree ? result.status : VERDICTS.find((verdict) => verdict !== result.status);
  const label = cleanLabel({ expectation: result.text, output: trial.output, ai: result.status, human, note, split: await splitOfRun(root, run), grader: run.grader }, now ?? (() => new Date()));
  if (!label) return reject('invalid-label');
  const saved = await appendLabel({ root, item, label });
  return saved.ok ? { ok: true, label, count: saved.count, metrics: latestJudge(await readLabels(root, item)) } : saved;
}
