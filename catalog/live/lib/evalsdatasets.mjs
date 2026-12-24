// evalsdatasets.mjs — acciones del tablero sobre los conjuntos de datos (spec 044, R44–R49). Responsabilidad
// ÚNICA: validar y ejecutar `split`, `check-refs`, `label`, `import-*` y `candidate`. Lo que gasta tokens pide
// aprobación y se lanza con la orden del terminal. Razón de cambio: el contrato de esas acciones con la página.
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.

import { createHash } from 'node:crypto';
import { aiPlan } from '../../evals/lib/aiplan.mjs';
import { candidateDiff } from '../../evals/lib/candidates.mjs';
import { listEvalFiles, readEvalFile } from '../../evals/lib/evalfile.mjs';
import { lintProjectEval } from '../../evals/lib/evallint.mjs';
import { isDay, isLimit } from '../../evals/lib/importcmd.mjs';
import { acceptEpisode, loadBatch } from '../../evals/lib/importstore.mjs';
import { itemLocations } from '../../evals/lib/inventory.mjs';
import { itemEvals } from '../../evals/lib/itemevals.mjs';
import { labelFromRun } from '../../evals/lib/labels.mjs';
import { buildPlan, judgeRunsOf } from '../../evals/lib/plan.mjs';
import { referenceCalls } from '../../evals/lib/references.mjs';
import { setEvalSplit } from '../../evals/lib/splits.mjs';
import { relevantItem } from './evalsmanual.mjs';
import { classifiedItems } from './evalsstate.mjs';
import { toolsForAction } from './evalstools.mjs';

const reply = (status, body) => ({ status, body });
const bad = (error, extra) => reply(400, { error: error === 'unsafe-path' ? 'unsafe' : error, ...extra });
const fingerprint = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex');

// Un plan que se aprueba con la huella de lo que se vio —también la herramienta elegida— y, aprobado, una orden del terminal.
async function approval(ctx, body, { plan, args: order, seen, picked }) {
  const args = [...order, ...picked.flags];
  const revision = fingerprint([args, plan, seen, picked.seal]);
  if (body.confirm !== true) return bad('needs-approval', { plan, revision, tools: picked.tools });
  if (body.revision !== undefined && body.revision !== revision) return reply(409, { error: 'stale-preview' });
  return launch(ctx, [...args, '--yes']);
}

async function launch(ctx, args) {
  const result = await ctx.spawnRun(args, ctx.root);
  return result?.ok === false ? bad(result.error) : reply(202, { ok: true });
}

async function itemFrom(ctx, body) {
  const items = await classifiedItems(ctx.root);
  const { item, error } = relevantItem(items, body.id);
  return error ? { error } : { item: { kind: item.kind, id: item.id }, assistants: item.assistants, key: `${item.kind}:${item.id}`, shared: items.some((other) => other.id === item.id && other.kind !== item.kind) };
}

async function actionSplit({ root }, body) {
  const res = await setEvalSplit({ root, file: body.file, split: body.split });
  return res.ok ? reply(200, res) : reply(res.reason === 'stale-preview' ? 409 : 400, { error: res.reason === 'unsafe-path' ? 'unsafe' : res.reason });
}

async function actionCheckRefs(ctx, body) {
  const { root } = ctx;
  if (!(await listEvalFiles(root)).includes(body.file)) return bad('invalid-file');
  const read = await readEvalFile(root, body.file);
  if (!read.ok || (await lintProjectEval(root, read.value, body.file)).length) return bad('invalid-eval');
  const runs = referenceCalls(read.value);
  if (!runs) return bad('no-reference');
  const picked = await toolsForAction(ctx, body, { runs: false });
  if (picked.error) return reply(400, picked.error);
  // Del proveedor no hay historial: su coste es desconocido hasta que lo devuelve.
  const { costEstimate } = buildPlan({ evals: [{ cases: [{}], trials: runs }], pastRuns: await picked.history() });
  return approval(ctx, body, { plan: { ...await aiPlan(root, picked.assistant), runs, costEstimate }, args: ['check-refs', body.file], seen: read.value, picked });
}

async function actionLabel({ root }, body) {
  const { runId, variant, attempt, expectation, agree, note } = body;
  const res = await labelFromRun({ root, runId, case: body.case, variant, attempt, expectation, agree, note });
  return res.ok ? reply(200, { ok: true, metrics: res.metrics }) : bad(res.reason);
}

async function actionImport(ctx, body) {
  const { key, error } = await itemFrom(ctx, body);
  if (error) return bad(error);
  const { assistant, since, limit } = body;
  if (assistant !== undefined && !['claude', 'codex'].includes(assistant)) return bad('unsupported-assistant');
  if ((since !== undefined && !isDay(since)) || (limit !== undefined && !isLimit(limit))) return bad('invalid-options');
  return launch(ctx, ['import-sessions', key, ...(assistant ? ['--assistant', assistant] : []),
    ...(since ? ['--since', since] : []), ...(limit ? ['--limit', String(limit)] : [])]);
}

async function actionImportReview(ctx, body) {
  const { item, error } = await itemFrom(ctx, body);
  if (error) return bad(error);
  const batch = await loadBatch(ctx.root, item, body.n);
  if (!batch) return bad('no-import');
  const { assistant, createdAt, activation } = batch;
  // `k` es la posición en el lote: no cambia aunque los ya decididos dejen de ofrecerse.
  const episodes = batch.episodes.map((episode, i) => ({ ...episode, k: i + 1 })).filter((episode) => !episode.decided);
  return reply(200, { assistant, createdAt, episodes, activation: { used: activation.used.length, unused: activation.unused.length } });
}

async function actionImportAccept(ctx, body) {
  const { item, shared, error } = await itemFrom(ctx, body);
  if (error) return bad(error);
  const { n, k, verdict } = body;
  if (body.form !== undefined && (body.form === null || typeof body.form !== 'object')) return bad('invalid-decision');
  const { split, name, prompt, expectations, note } = body.form ?? {};
  const res = await acceptEpisode({ root: ctx.root, item, shared, n, k, verdict, split, name, prompt, expectations, note });
  if (res.ok) return reply(200, res);
  return res.errors ? bad('invalid-form', { errors: res.errors }) : bad(res.reason);
}

async function actionCandidate(ctx, body) {
  const { root } = ctx;
  const { item, key, assistants, error } = await itemFrom(ctx, body);
  if (error) return bad(error);
  const { n } = body;
  if (!Number.isInteger(n) || n < 1 || n > 5) return bad('invalid-candidate');
  const located = { ...item, assistants, paths: await itemLocations(root, item) };
  const diff = await candidateDiff(root, located, n);
  if (!diff) return bad('unsafe');
  const evals = (await itemEvals(root, item)).map(({ file, value }) => ({ file, value, item }));
  if (!evals.length) return bad('invalid-file');
  const picked = await toolsForAction(ctx, body, { runs: true, itemOf: () => located });
  if (picked.error) return reply(400, picked.error);
  const plan = { ...buildPlan({ evals, assistant: picked.assistant, pastRuns: await picked.history() }), judgeRuns: judgeRunsOf(evals) };
  return approval(ctx, body, { plan, args: ['candidate', key, String(n)], seen: [diff, evals], picked });
}

export const DATASET_ACTIONS = {
  split: actionSplit, 'check-refs': actionCheckRefs, label: actionLabel, 'import-sessions': actionImport,
  'import-review': actionImportReview, 'import-accept': actionImportAccept, candidate: actionCandidate
};
