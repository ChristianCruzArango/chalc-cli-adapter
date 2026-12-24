// evalsactions.mjs — validación y ejecución segura de acciones `POST /evals/<acción>` (spec 044, R23, R24).
// Responsabilidad ÚNICA: comprobar Host local, Origin exacto, token en tiempo constante, tope de cuerpo
// JSON (64 KiB) y despachar las acciones permitidas validando cada id y ruta contra el proyecto.
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.

import { createHash, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { contextTree, userContext } from '../../evals/lib/aicontext.mjs';
import { aiPlan, authorPlan } from '../../evals/lib/aiplan.mjs';
import { acceptProposal, loadProposal, proposalDir } from '../../evals/lib/author.mjs';
import { loadQueries } from '../../evals/lib/triggeropt.mjs';
import { candidateComparison } from '../../evals/lib/generalize.mjs';
import { improvementRuns } from '../../evals/lib/trainruns.mjs';
import { applyCandidate, candidateDiff, createCandidate } from '../../evals/lib/candidates.mjs';
import { writeDrafts } from '../../evals/lib/draft.mjs';
import { listEvalFiles, readEvalFile } from '../../evals/lib/evalfile.mjs';
import { lintProjectEval } from '../../evals/lib/evallint.mjs';
import { writeAtomicFile } from '../../evals/lib/fsutil.mjs';
import { inventory, itemLocations } from '../../evals/lib/inventory.mjs';
import { saveOverride } from '../../evals/lib/overrides.mjs';
import { buildPlan, judgeRunsOf } from '../../evals/lib/plan.mjs';
import { isValidRunId } from '../../evals/lib/runstore.mjs';
import { DATASET_ACTIONS } from './evalsdatasets.mjs';
import { FORM_ACTIONS, MANUAL_ACTIONS } from './evalsmanual.mjs';
import { readJsonBody } from './evalsrequest.mjs';
import { classifiedItems, runDetail } from './evalsstate.mjs';
import { defaultSpawnRun } from './evalsspawn.mjs';
import { toolsForAction } from './evalstools.mjs';

export { MAX_BODY_BYTES, readJsonBody } from './evalsrequest.mjs';
export { defaultSpawnRun } from './evalsspawn.mjs';
const TOKEN_RE = /^[0-9a-f]{64}$/;
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;
const validCandidate = (n) => Number.isInteger(n) && n >= 1 && n <= 5;
const fingerprint = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex');

const reply = (status, body) => ({ status, body });
const failure = ({ reason, cause }) => (cause ? { error: reason, cause } : { error: reason }); // R40: la causa llega a la página.

/** Comprueba que `host` corresponde al puerto local del tablero (previene DNS rebinding). */
export function isLocalHost(host, port) {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

/** Comparación en tiempo constante del token de sesión (64 hex). */
export function isValidToken(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  if (!TOKEN_RE.test(provided) || !TOKEN_RE.test(expected)) return false;
  return timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

/** Autoriza un POST de evals: Host local, Origin exacto del tablero y token válido (R24). */
export function isAuthorizedPost(req, { port, token }) {
  if (req.headersDistinct?.host?.length > 1) return false;
  const host = req.headers.host;
  if (!isLocalHost(host, port)) return false;
  if (req.headers.origin !== `http://${host}`) return false;
  return isValidToken(req.headers['x-chalc-token'], token);
}

function resolveItem(items, id) {
  if (typeof id !== 'string' || !id.trim()) return { ok: false, error: 'invalid-id' };
  const exact = items.find((item) => `${item.kind}:${item.id}` === id);
  if (exact) return { ok: true, item: exact };
  const matches = items.filter((item) => item.id === id);
  if (matches.length !== 1) return { ok: false, error: matches.length ? 'ambiguous-item' : 'unknown-item' };
  return { ok: true, item: matches[0] };
}

async function validateFile(root, file) {
  const read = await readEvalFile(root, file);
  return { value: read.value, errors: read.ok ? await lintProjectEval(root, read.value, file) : read.errors };
}

async function actionRelevance(ctx, body) {
  if (body.action !== 'include' && body.action !== 'exclude') return reply(400, { error: 'invalid-action' });
  const items = await inventory(ctx.root);
  const resolved = resolveItem(items, body.id);
  if (!resolved.ok) return reply(400, { error: resolved.error });
  const qualified = `${resolved.item.kind}:${resolved.item.id}`;
  const aliases = items.filter((item) => item.id === resolved.item.id).length === 1 ? [resolved.item.id] : [];
  const saved = await saveOverride(ctx.root, body.action, qualified, aliases);
  if (saved.status !== 'ok') return reply(400, { error: saved.status });
  return reply(200, { ok: true, id: qualified, action: body.action, overrides: saved.overrides });
}

async function actionDraft(ctx, body) {
  const classified = await classifiedItems(ctx.root);
  const resolved = resolveItem(classified, body.id);
  if (!resolved.ok) return reply(400, { error: resolved.error });
  if (!resolved.item.relevant) return reply(400, { error: 'not-relevant' });
  const shared = classified.filter((item) => item.id === resolved.item.id).length > 1;
  const lang = (await ctx.lang(ctx.root)) === 'es' ? 'es' : 'en';
  const res = await writeDrafts(ctx.root, resolved.item, { lang, shared });
  if (!res.ok) return reply(400, { error: res.status });
  return reply(200, { ok: true, written: res.written, kept: res.kept });
}

async function actionLint(ctx, body) {
  const known = await listEvalFiles(ctx.root);
  if (body.file !== undefined && !known.includes(body.file)) return reply(400, { error: 'invalid-file' });
  const files = body.file === undefined ? known : [body.file];
  const errors = [];
  for (const rel of files) {
    const result = await validateFile(ctx.root, rel);
    for (const error of result.errors) {
      errors.push(error);
      if (errors.length >= 2000) return reply(200, { ok: false, files: files.length, errors, truncated: true });
    }
  }
  return reply(200, { ok: errors.length === 0, files: files.length, errors });
}

async function withPaths(root, item) {
  return { kind: item.kind, id: item.id, paths: await itemLocations(root, item), assistants: item.assistants };
}

// El plan y la ejecución pasan exactamente las mismas validaciones. La interfaz devuelve
// la huella de lo revisado para no aprobar inadvertidamente una edición entre los dos POST.
async function execution(ctx, body, launch) {
  const { root } = ctx;
  const { file, model = null, candidate } = body;
  if (launch && body.confirm !== true) return reply(400, { error: 'needs-approval' });
  if (model !== null && (typeof model !== 'string' || !MODEL_RE.test(model))) return reply(400, { error: 'invalid-model' });
  if (candidate !== undefined && !validCandidate(candidate)) return reply(400, { error: 'invalid-candidate' });
  if (!(await listEvalFiles(root)).includes(file)) return reply(400, { error: 'invalid-file' });
  const { value, errors } = await validateFile(root, file);
  if (errors.length) return reply(400, { error: 'invalid-eval', errors });
  const resolved = resolveItem(await inventory(root), value.target);
  if (!resolved.ok) return reply(400, { error: resolved.error });
  const picked = await toolsForAction(ctx, body, { runs: true, itemOf: () => withPaths(root, resolved.item) });
  if (picked.error) return reply(400, picked.error);
  const { assistant, flags, seal, tools } = picked;
  const diff = candidate && await candidateDiff(root, await withPaths(root, resolved.item), candidate);
  if (diff === null) return reply(400, { error: 'unsafe' });
  const evals = [{ value, file, item: resolved.item }];
  const plan = buildPlan({ evals, assistant, model, pastRuns: await picked.history(model) });
  const revision = fingerprint([file, value, plan, candidate, diff, flags, seal]);
  if (!launch) {
    const summary = { ...plan, file, judgeRuns: judgeRunsOf(evals), hooksWarning: true, revision, tools };
    if (candidate) summary.candidate = candidate;
    return reply(200, summary);
  }
  if (body.revision !== undefined && body.revision !== revision) return reply(409, { error: 'stale-preview' });
  const args = ['run', file, '--yes'];
  if (model) args.push('--model', model);
  if (candidate) args.push('--candidate', String(candidate));
  const res = await ctx.spawnRun([...args, ...flags], root);
  if (res?.ok === false) return reply(400, { error: res.error });
  return reply(202, { ok: true, file });
}

async function actionCancel(ctx, body) {
  if (!isValidRunId(body.runId)) return reply(400, { error: 'invalid-run-id' });
  const run = await runDetail(ctx.root, body.runId);
  if (!run) return reply(404, { error: 'not-found' });
  const ok = await writeAtomicFile(ctx.root, join(ctx.root, '.chalc', 'evals-out', 'runs'), `${body.runId}.cancel`, '');
  if (!ok) return reply(400, { error: 'unsafe' });
  return reply(200, { ok: true, runId: body.runId });
}

async function candidateAction({ root }, body, apply) {
  const resolved = resolveItem(await inventory(root), body.id);
  if (!resolved.ok) return reply(400, { error: resolved.error });
  const item = await withPaths(root, resolved.item);
  const id = `${item.kind}:${item.id}`;
  if (!apply) {
    const res = await createCandidate(root, item);
    return res.ok ? reply(200, { ...res, id }) : reply(400, failure(res));
  }
  const { n, revision } = body;
  if (!validCandidate(n)) return reply(400, { error: 'invalid-candidate' });
  const stamp = (diff) => fingerprint([id, n, diff]);
  const comparison = await candidateComparison(root, item, n);
  if (body.confirm !== true) {
    const diff = await candidateDiff(root, item, n);
    if (!diff) return reply(400, { error: 'unsafe' });
    const measured = comparison.train || comparison.test;
    return reply(400, { error: 'needs-approval', diff, revision: stamp(diff), ...(measured && { comparison }) });
  }
  // R44: una mejora que no generaliza pide una confirmación adicional.
  if (comparison.verdict === 'not-general' && body.force !== true) return reply(400, { error: 'not-general' });
  const res = await applyCandidate(root, item, n, {
    confirm: true, matchesDiff: (diff) => revision === undefined || stamp(diff) === revision
  });
  if (!res.ok) return reply(res.reason === 'stale-preview' ? 409 : 400, failure(res));
  return reply(200, { ...res, id, n });
}

async function reviewAction({ root }, item, body, action) {
  const { n, names, splits } = body;
  const result = await loadProposal(root, item, n);
  if (!result.ok) return reply(400, { error: result.reason });
  const revision = fingerprint(result.cases);
  if (action === 'review') return reply(200, { cases: result.cases, context: result.context ?? [], revision });
  if (body.revision !== undefined && body.revision !== revision) return reply(409, { error: 'stale-preview' });
  if (action === 'discard') {
    const ok = await writeAtomicFile(root, proposalDir(root, item), n + '.discarded', '');
    return ok ? reply(200, { ok }) : reply(400, { error: 'unsafe' });
  }
  if (names !== undefined && (!Array.isArray(names) || !names.length)) return reply(400, { error: 'invalid-case' });
  const res = await acceptProposal({ root, item, n, names, splits });
  return res.ok ? reply(200, res) : reply(400, { error: res.reason });
}

// R43: el contexto que elige el usuario se valida aquí y viaja al CLI como `--context`; el plan pasa a 1 llamada.
async function authorRequest(root, assistant, body) {
  const picked = body.context === undefined ? { ok: true } : await userContext(root, body.context);
  if (!picked.ok) return { error: reply(400, { error: picked.reason, path: picked.path }) };
  const flags = (picked.paths ?? []).flatMap((path) => ['--context', path]);
  return { flags, plan: await authorPlan(root, assistant, picked.paths), tree: await contextTree(root) };
}

// La orden del terminal de una acción de IA, con sus requisitos propios. `{ args, queries }` o `{ error }`.
async function aiOrder(root, item, body, action) {
  const id = item.kind + ':' + item.id;
  if (action === 'improve-ai') {
    if (body.runId !== undefined && !isValidRunId(body.runId)) return { error: 'no-run' };
    // R44: con evals particionadas solo sirven corridas de casos de mejora.
    const picked = await improvementRuns(root, item, body.runId);
    return picked.ok ? { args: ['improve', id, '--ai', '--run', picked.runIds[0]] } : { error: picked.reason };
  }
  if (['queries', 'optimize'].includes(action) && item.kind !== 'skill') return { error: 'skill-only' };
  if (action !== 'optimize') return { args: [action, id] };
  const n = body.queries;
  if (!Number.isInteger(n) || n < 1 || n > 20) return { error: 'no-proposal' };
  const batch = await loadQueries(root, item, n);
  if (!batch.ok && batch.reason !== 'no-proposal') return { error: batch.reason };
  return { args: [action, id, '--queries', String(n)], queries: batch.queries };
}

function aiAction(action) {
  return async (ctx, body) => {
    const { root } = ctx;
    const resolved = resolveItem(await classifiedItems(root), body.id);
    if (!resolved.ok) return reply(400, { error: resolved.error });
    const { item } = resolved;
    if (!item.relevant) return reply(400, { error: 'not-relevant' });
    if (['review', 'accept', 'discard'].includes(action)) return reviewAction(ctx, item, body, action);
    const order = await aiOrder(root, item, body, action);
    if (order.error) return reply(400, { error: order.error });
    const { args, queries } = order;
    const picked = await toolsForAction(ctx, body, { runs: action === 'optimize', itemOf: () => withPaths(root, item) });
    if (picked.error) return reply(400, picked.error);
    const { assistant, seal, tools } = picked;
    const authoring = action === 'author' ? await authorRequest(root, assistant, body) : null;
    if (authoring?.error) return authoring.error;
    if (authoring) args.push(...authoring.flags);
    args.push(...picked.flags);
    const plan = authoring?.plan ?? await aiPlan(root, assistant, action === 'optimize' ? queries?.length ?? 20 : 0);
    if (seal) plan.costEstimate = null; // R52: del proveedor no hay historial de precios.
    const revision = fingerprint([args, plan, queries, seal]);
    if (body.confirm !== true) return reply(400, { error: 'needs-approval', plan, revision, tools, ...(authoring && { tree: authoring.tree }) });
    if (body.revision !== undefined && body.revision !== revision) return reply(409, { error: 'stale-preview' });
    const result = await ctx.spawnRun([...args, '--yes'], root);
    return result?.ok === false ? reply(400, { error: result.error }) : reply(202, { ok: true });
  };
}

const ACTIONS = {
  ...MANUAL_ACTIONS, ...DATASET_ACTIONS,
  author: aiAction('author'), 'improve-ai': aiAction('improve-ai'), queries: aiAction('queries'), optimize: aiAction('optimize'),
  review: aiAction('review'), accept: aiAction('accept'), discard: aiAction('discard'),
  relevance: actionRelevance,
  draft: actionDraft,
  lint: actionLint,
  plan: (ctx, body) => execution(ctx, body, false),
  run: (ctx, body) => execution(ctx, body, true),
  cancel: actionCancel,
  improve: (ctx, body) => candidateAction(ctx, body, false),
  apply: (ctx, body) => candidateAction(ctx, body, true)
};

/** Atiende `POST /evals/<acción>` aplicando las garantías de R23 y R24. Devuelve `{ status, body }`. */
export async function handleEvalsPost(req, action, { root, port, token, lang, spawnRun = defaultSpawnRun, env = process.env }) {
  if (!isAuthorizedPost(req, { port, token })) return reply(403, { error: 'forbidden' });
  if (!Object.hasOwn(ACTIONS, action)) return reply(404, { error: 'not-found' });
  const type = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return reply(400, { error: 'invalid-json' });
  const parsed = await readJsonBody(req);
  if (!parsed.ok) return reply(parsed.status, { error: parsed.error });
  if (parsed.body.form !== undefined && !FORM_ACTIONS.has(action)) return reply(400, { error: 'invalid-json' });
  return ACTIONS[action]({ root, lang, spawnRun, env }, parsed.body);
}
