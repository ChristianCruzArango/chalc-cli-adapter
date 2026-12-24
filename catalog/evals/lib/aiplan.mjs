// Spec 044, R30–R35. CLI y tablero comparten presupuestos y estado del trabajo aprobado.
import { basename, dirname, join } from 'node:path';
import { proposeEvals, proposalDir } from './author.mjs';
import { inspectDirChain, readSafeFile, writeAtomicFile } from './fsutil.mjs';
import { proposeImprovement } from './improver.mjs';
import { buildPlan, readPastRuns } from './plan.mjs';
import { ITERATIONS, REPETITIONS, optimizeDescription, proposeQueries } from './triggeropt.mjs';

export { finishedRun } from './trainruns.mjs';

export async function aiPlan(root, assistant, queryCount = 0, iterations = ITERATIONS) {
  const rewrites = queryCount ? iterations : 0;
  const runs = queryCount ? queryCount * REPETITIONS * (iterations + 1) : 1;
  const pastRuns = await readPastRuns(root, assistant);
  const evals = [{ cases: [{}], trials: runs + rewrites }];
  const { costEstimate } = buildPlan({ evals, pastRuns });
  return { assistant, queryCount, runsPerQuery: REPETITIONS, runs, rewrites, costEstimate };
}

/** R43: crear evals con IA son 2 llamadas (elegir contexto y redactar), o 1 si el usuario dio el contexto. */
export async function authorPlan(root, assistant, context) {
  const paths = Array.isArray(context) ? context : [];
  const runs = paths.length ? 1 : 2;
  const { costEstimate } = buildPlan({ evals: [{ cases: [{}], trials: runs }], pastRuns: await readPastRuns(root, assistant) });
  return { assistant, queryCount: 0, runsPerQuery: REPETITIONS, runs, rewrites: 0, costEstimate, context: paths };
}

function progressPath(root, item, action) {
  if (!proposalDir(root, item)) return null;
  return join(root, '.chalc', 'evals-out', action === 'optimize' ? 'optimize' : 'ai', `${item.kind}.${item.id}.json`);
}

export async function progressOf(root, item, action) {
  const file = progressPath(root, item, action);
  if (!file || (await inspectDirChain(root, dirname(file))).status !== 'ok') return null;
  const { text } = await readSafeFile(root, file, 128 * 1024);
  try { return JSON.parse(text); } catch { return null; }
}

const ACTION = { author: proposeEvals, 'improve-ai': proposeImprovement, queries: proposeQueries, optimize: optimizeDescription };

export async function executeAI(action, options) {
  if (options.yes !== true) return { ok: false, reason: 'needs-approval' };
  const { root, item } = options;
  const file = progressPath(root, item, action);
  const unsafe = { ok: false, reason: 'unsafe-path' };
  if (!file || (await inspectDirChain(root, dirname(file), { create: true })).status !== 'ok') return unsafe;
  const history = [];
  const save = state => writeAtomicFile(root, dirname(file), basename(file), JSON.stringify({ action, history, ...state }));
  const onProgress = async score => {
    history.push(score);
    await save({ status: 'running' });
  };
  if (!await save({ status: 'running' })) return unsafe;
  let result;
  try { result = await ACTION[action]({ ...options, onProgress }); }
  catch { result = { ok: false, reason: 'env-error', detail: 'assistant-error' }; }
  const { n, reason, cause, detail, timeoutMs, best, path } = result;
  if (!await save({ status: result.ok ? 'done' : 'failed', n, reason, cause, detail, timeoutMs, best, path })) return unsafe;
  return result;
}
