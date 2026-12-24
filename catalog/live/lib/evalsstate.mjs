// Vista del tablero (spec 044, R22). El sondeo no transporta las respuestas ni las trayectorias.
import { join, posix } from 'node:path';
import { candidateDiff, candidateListing, compareRuns } from '../../evals/lib/candidates.mjs';
import { runCosts } from '../../evals/lib/costs.mjs';
import { isTypicalPrompt } from '../../evals/lib/draft.mjs';
import { readEquipped } from '../../evals/lib/equipped.mjs';
import { inspectJsonValue, listEvalFiles, readEvalFile } from '../../evals/lib/evalfile.mjs';
import { expectationSummary } from '../../evals/lib/expectations.mjs';
import { lintProjectEval } from '../../evals/lib/evallint.mjs';
import { briefText, evalInfo } from '../../evals/lib/evalsummary.mjs';
import { cmp, inspectDirChain, readSafeFile } from '../../evals/lib/fsutil.mjs';
import { inventory, itemLocations } from '../../evals/lib/inventory.mjs';
import { loadOverrides } from '../../evals/lib/overrides.mjs';
import { readPastRuns } from '../../evals/lib/plan.mjs';
import { classify } from '../../evals/lib/relevance.mjs';
import { rememberLatestRun } from '../../evals/lib/runs.mjs';
import { isValidRunId, readRun } from '../../evals/lib/runstore.mjs';
import { sanitizeTerminal } from '../../evals/lib/sanitize.mjs';
import { caseStats } from '../../evals/lib/stats.mjs';
import { annotateRun, datasetsOf } from './datasetstate.mjs';
import { aiData, aiStores } from './evalsaistate.mjs';
import { criteriaOf } from './evalview.mjs';

const MAX_RECENT_RUNS = 50;
const text = (value) => typeof value === 'string' ? value : '';
const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const list = (value) => Array.isArray(value) ? value : [];

function baselineOf(trials) {
  if (!trials.some((t) => t?.variant === 'without')) return null;
  const rates = (variant) => caseStats(trials.filter((t) => t?.variant === variant).map((t) => t.outcome));
  return compareRuns(rates('without'), rates('with'));
}

function firstErrorSummary(trials) {
  for (const trial of trials) {
    const error = list(trial?.results).find((r) => r?.status === 'env-error');
    if (!error) continue;
    const envError = sanitizeTerminal(text(error.detail).slice(0, 300));
    return error.kind === 'expectation' || error.kind === 'judge'
      ? { envError, envErrorKind: error.kind } : { envError };
  }
  return {};
}

// R37 y R38: misma proyección sobre corridas actuales y antiguas, sin migrarlas.
function reportOf(trials) {
  const expectations = expectationSummary(trials);
  const costs = runCosts(trials);
  const criteria = criteriaOf(trials);   // R41: lo que mide el tablero, con y sin el elemento.
  return {
    ...(expectations && { expectations }), ...(criteria && { criteria }),
    ...((costs.costUsd !== null || trials.some(t => t?.cost)) && costs)
  };
}

// Proyección explícita: las corridas también pueden venir de un repositorio ajeno.
function trialMeta(trial) {
  return { case: briefText(text(trial.case)), variant: text(trial.variant), attempt: count(trial.attempt) };
}

function resultSummary(result) {
  const out = { kind: text(result.kind), status: text(result.status) };
  if (result.used === false) out.used = false;
  if (result.called === false) out.called = false;
  if (out.kind === 'output-matches' && result.pattern) out.pattern = briefText(text(result.pattern));
  return out;
}

function recentTrials(trials) {
  return trials.slice(-2).filter((t) => t?.case && t.outcome).map((t) => ({
    ...trialMeta(t), outcome: text(t.outcome),
    results: list(t.results).slice(0, 12).filter(Boolean).map(resultSummary)
  }));
}

function summarizeRun(run) {
  const { id, target, progress, candidate } = run;
  const summary = {
    id,
    target: { kind: text(target?.kind), id: text(target?.id) },
    evalFile: text(run.evalFile),
    assistant: text(run.assistant),
    status: text(run.status),
    progress: { done: count(progress?.done), total: count(progress?.total) },
    passRate: Number.isFinite(run.passRate) ? run.passRate : null,
    startedAt: text(run.startedAt),
    finishedAt: text(run.finishedAt) || null
  };
  if (text(run.diagnosis?.verdict)) {
    const findings = list(run.diagnosis.findings).slice(0, 100).filter(Boolean).map(f => ({
      id: text(f.id), code: text(f.code), ...(text(f.text) && { text: f.text })
    }));
    summary.diagnosis = { verdict: run.diagnosis.verdict, findings };
  }
  if (text(run.grader)) summary.grader = run.grader;
  if (text(run.evalLabel)) summary.evalLabel = briefText(run.evalLabel);
  if (Number.isInteger(candidate)) summary.candidate = candidate;
  if (run.status === 'running' && run.current) {
    summary.current = { ...trialMeta(run.current), startedAt: text(run.current.startedAt) };
  }
  if (run.status === 'done' && summary.candidate && run.comparison) {
    const rate = (v) => Number.isFinite(v) ? v : null;
    const { before, after, delta } = run.comparison;
    summary.comparison = { before: rate(before), after: rate(after), delta: rate(delta) };
  }
  const trials = list(run.trials);
  Object.assign(summary, reportOf(trials));
  const recent = recentTrials(trials);

  if (recent.length) summary.recentTrials = recent;
  const baseline = baselineOf(trials);
  if (baseline) summary.baseline = baseline;
  if (summary.passRate === null) Object.assign(summary, firstErrorSummary(trials));
  return summary;
}

function compareRunsNewest(a, b) {
  return Date.parse(b.startedAt) - Date.parse(a.startedAt) || cmp(b.id, a.id);
}

// Un intento en curso tiene prioridad incluso si otra corrida terminó después de su inicio.
function latestOf(a, b) {
  if (!a || !b) return a || b;
  if (a.status === 'running') return b.status === 'running' && compareRunsNewest(a, b) > 0 ? b : a;
  if (b.status === 'running') return b;
  return Date.parse(b.finishedAt || b.startedAt) > Date.parse(a.finishedAt || a.startedAt) ? b : a;
}

// readPastRuns ya limita a 200 archivos y 64 MiB en total y comprueba cada carpeta.
// Las corridas antiguas sin id aportan la última tasa, pero no tienen enlace de detalle.
async function history(root) {
  const records = await readPastRuns(root, null, (run, name) =>
    run.id === undefined || (isValidRunId(run.id) && name === `${run.id}.json`));
  const latest = new Map();
  const runs = [];
  for (const run of records.reverse()) {
    if (!run.id) rememberLatestRun(latest, run);
    else runs.push(summarizeRun(run));
  }
  runs.sort(compareRunsNewest);
  for (const run of runs) {
    const { kind, id } = run.target;
    const key = kind ? `${kind}:${id}` : id;
    latest.set(key, latestOf(latest.get(key), run));
  }
  return { latest, runs: runs.slice(0, MAX_RECENT_RUNS) };
}

// Un único listado sin enlaces para todos los elementos, también los de subcarpetas.
async function filesByFolder(root) {
  const folders = new Map();
  for (const file of await listEvalFiles(root)) {
    const dir = posix.dirname(file);
    if (!folders.has(dir)) folders.set(dir, []);
    folders.get(dir).push(file);
  }
  return folders;
}

export async function classifiedItems(root) {
  const [raw, equipped, { overrides }] = await Promise.all([inventory(root), readEquipped(root), loadOverrides(root)]);
  return classify(raw, { root, equipped, overrides });
}

// Las evals válidas. Solo nombres del listado acotado de evals/: nunca se abre la ruta declarada en una corrida.
async function validEvals(root, files) {
  const values = {};
  for (const file of files) {
    const read = await readEvalFile(root, file);
    if (read.ok && !(await lintProjectEval(root, read.value, file)).length) values[file] = read.value;
  }
  return values;
}

async function explanation(root, item, n) {
  const dir = join(root, '.chalc/evals-out/candidates', item.kind + '.' + item.id, String(n));
  if ((await inspectDirChain(root, dir)).status !== 'ok') return null;
  const { text: raw } = await readSafeFile(root, join(dir, 'rationale.json'), 1024 * 1024);
  try { return text(JSON.parse(raw)?.rationale).slice(0, 4000); } catch { return null; }
}

async function candidateChanges(root, item, entry) {
  const located = { ...item, paths: await itemLocations(root, item) };
  const counts = {};
  for (const n of entry.candidates) {
    const diff = await candidateDiff(root, located, n);
    counts[n] = diff?.length ?? null;
    const rationale = await explanation(root, item, n);
    if (rationale && diff?.length) {
      const preview = diff.slice(0, 20).map(d => ({ ...d, diff: d.diff.slice(0, 4096) }));
      const truncated = diff.length > 20 || diff.some(d => d.diff.length > 4096);
      (entry.improvements ??= []).push({ n, rationale, diff: preview, truncated });
    }
  }
  return counts;
}

export async function evalsStateOf(root) {
  const [items, folders, { latest, runs }, numbersFor, stores] = await Promise.all([
    classifiedItems(root), filesByFolder(root), history(root), candidateListing(root), aiStores(root)
  ]);
  const counts = new Map();
  for (const { id } of items) counts.set(id, (counts.get(id) || 0) + 1);
  const own = { skill: 0, agent: 0, instructions: 0, mcp: 0, command: 0, hook: 0 };
  const relevant = [];
  const generic = [];
  for (const item of items) {
    const { kind, id, name, reason, relevant: include } = item;
    if (!include) {
      generic.push({ kind, id, name, reason });
      continue;
    }
    const shared = counts.get(id) > 1;
    const folder = shared ? `${kind}.${id}` : id;
    const evalFiles = folders.get('evals/' + folder) || [];
    const lastRun = latestOf(latest.get(`${kind}:${id}`), shared ? null : latest.get(id)) || null;
    const candidates = await numbersFor({ kind, id });
    const entry = { kind, id, name, evals: evalFiles.length, evalFiles, lastRun, candidates };
    if (text(item.description)) entry.description = briefText(item.description);
    const values = Object.entries(await validEvals(root, evalFiles));
    if (values.length) {
      entry.evalInfo = Object.fromEntries(values.map(([file, value]) => [file, evalInfo(value)]));
      entry.sets = await datasetsOf(root, { kind, id, folder }, Object.fromEntries(values), { withRefs: stores.has('refs') });
    }
    if (candidates.length) entry.candidateChanges = await candidateChanges(root, item, entry);
    await aiData(root, entry, stores);
    own[kind]++;
    relevant.push(entry);
  }
  const summary = { own, generic: generic.length, withEvals: relevant.filter(e => e.evals).length };
  return items.length ? { relevant, generic, runs, summary } : { relevant, generic, runs };
}

// R23c: los intentos anteriores al indicador solo pueden contrastarse con la eval actual.
// No se abre ninguna ruta del historial: se selecciona del listado acotado, sin enlaces.
async function markOldDrafts(root, run, trials) {
  const old = trials.filter((t) => t?.case && t.autoDraft === undefined);
  if (!old.length) return;
  const file = (await listEvalFiles(root)).find((name) => name === run.evalFile);
  if (!file) return;
  const read = await readEvalFile(root, file);
  if (!read.ok || (await lintProjectEval(root, read.value, file)).length) return;
  const { kind, id } = run.target || {};
  if (![id, kind + ':' + id].includes(read.value.target)) return;
  const drafts = new Set(read.value.cases.filter((c) => isTypicalPrompt(c.prompt)).map((c) => c.name));
  for (const trial of old) if (drafts.has(trial.case)) trial.autoDraft = true;
}

// El detalle se carga bajo demanda. Una corrida dañada no puede desbordar el
// serializador ni dirigir la cancelación hacia otra corrida.
export async function runDetail(root, id) {
  const run = await readRun(root, id, 64 * 1024 * 1024);
  if (!run || run.id !== id || inspectJsonValue(run)) return null;
  await markOldDrafts(root, run, list(run.trials));
  await annotateRun(root, run);
  for (const trial of list(run.trials)) {
    for (const result of list(trial?.results)) {
      if (result?.status === 'env-error') result.detail = sanitizeTerminal(text(result.detail));
    }
  }
  delete run.expectations;
  delete run.criteria;
  Object.assign(run, reportOf(list(run.trials)));
  const baseline = baselineOf(list(run.trials));
  if (baseline) run.baseline = baseline;
  return run;
}
