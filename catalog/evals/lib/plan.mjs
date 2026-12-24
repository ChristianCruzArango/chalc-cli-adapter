// plan.mjs — cálculo del plan de ejecución y resumen de aprobación (spec 044, R12).
// Responsabilidad ÚNICA: calcular el número de evals, casos, intentos, ejecuciones (con/sin línea base),
// presencia de juez y coste estimado a partir de corridas históricas, leer corridas pasadas de forma
// segura y formatear el resumen previo a la confirmación. Razón de cambio: reglas del plan de aprobación.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { cmp, inspectDirChain, openSafeRead, resolveInsideRoot } from './fsutil.mjs';
import { assistantFor } from './assistants/index.mjs';
import { partialCost, trialAmount } from './costs.mjs';
import { sanitizeTerminal } from './sanitize.mjs';

const RUNS_DIR_REL = ['.chalc', 'evals-out', 'runs'];
const MAX_HISTORY_RUNS = 200;
const MAX_HISTORY_BYTES = 64 * 1024 * 1024;

function hasRubricJudge(c) {
  return Array.isArray(c?.checks) && c.checks.some((chk) => chk?.kind === 'judge');
}

const hasExpectations = c => Array.isArray(c?.expectations) && c.expectations.length > 0;

function averageTrialCost(history, perCall = false) {
  let sum = 0;
  let count = 0;
  let partial = false;
  for (const run of history) {
    for (const trial of Array.isArray(run?.trials) ? run.trials : []) {
      const cost = trialAmount(trial);
      if (cost === null) continue;
      if (!perCall && partialCost(trial)) partial = true;
      sum += cost;
      count++;
      // Los planes genéricos de IA sin eval presupuestan llamadas individuales.
      if (perCall && Array.isArray(trial.results) &&
        trial.results.some(r => r?.kind === 'expectation' && r.status !== 'unsupported')) count++;
    }
  }
  return count ? { mean: sum / count, partial } : null;
}

// R38: un intento incluye sus revisiones. La misma eval tiene prioridad aunque tenga menos muestras.
function estimate(entry, history, assistant, runs, grades) {
  const file = entry?.file ?? entry?.evalFile;
  const target = entry?.item ? entry.item.kind + ':' + entry.item.id : (entry?.value ?? entry)?.target;
  if (!file && (!target || !history.some(r => r?.target))) {
    const average = averageTrialCost(history, true);
    return average && { amount: average.mean * (runs + grades), partial: false };
  }
  const matches = history.filter(run => typeof run?.target?.id === 'string' && typeof run.target.kind === 'string'
    && (!run.status || run.status === 'done')
    && (!assistant || run.assistant === assistant)
    && (target === run.target.kind + ':' + run.target.id || target === run.target.id));
  const exact = file ? matches.filter(run => run.evalFile === file) : [];
  const average = averageTrialCost(exact) ?? averageTrialCost(matches);
  return average && { amount: average.mean * runs, partial: average.partial };
}

/**
 * Construye el resumen de ejecución previo a la aprobación (R12): evals, casos, intentos,
 * ejecuciones totales (`×2` con línea base), asistente, modelo, juez y coste estimado (o `null`).
 */
export function buildPlan({ evals = [], assistant = null, model = null, pastRuns = [] } = {}) {
  const list = Array.isArray(evals) ? evals : [];
  let cases = 0;
  let trials = 0;
  let runs = 0;
  const history = Array.isArray(pastRuns) ? pastRuns : [];
  let costEstimate = list.length ? 0 : null;
  let costPartial = false;
  let withBaseline = false;
  let judge = false;
  const commands = new Set();
  const splits = { train: { cases: 0, trials: 0 }, test: { cases: 0, trials: 0 } };
  let partitioned = false;

  for (const entry of list) {
    const val = entry?.value ?? entry;
    for (const order of val?.allow ?? []) commands.add(order);
    const caseList = Array.isArray(val?.cases) ? val.cases : [];
    const perCase = Number.isInteger(val?.trials) && val.trials > 0 ? val.trials : 1;
    const baseline = val?.baseline === true;
    const caseTrials = caseList.length * perCase;
    // R49: casos × intentos por partición; solo se informa si alguna eval la declara.
    const side = splits[val?.split === 'train' ? 'train' : 'test'];
    side.cases += caseList.length;
    side.trials = Math.max(side.trials, caseList.length ? perCase : 0);
    if (val?.split === 'train' || val?.split === 'test') partitioned = true;
    cases += caseList.length;
    trials += caseTrials;
    const executions = caseTrials * (baseline ? 2 : 1);
    runs += executions;
    if (baseline) withBaseline = true;
    const grades = caseList.filter(hasExpectations).length * perCase * (baseline ? 2 : 1);
    const budget = estimate(entry, history, assistant, executions, grades);
    costEstimate = !budget || costEstimate === null ? null : costEstimate + budget.amount;
    if (budget?.partial) costPartial = true;
    if (grades || caseList.some(hasRubricJudge)) judge = true;
  }

  const plan = { evals: list.length, cases, trials, runs, withBaseline, assistant, model, judge, costEstimate };
  if (costEstimate !== null && costPartial) plan.costPartial = true;
  if (partitioned) plan.splits = splits;
  if (commands.size) {
    plan.allow = [...commands];
    plan.supportsAllow = assistantFor(assistant)?.supportsAllow === true;
  }
  return plan;
}

/** Calcula las llamadas totales al juez IA: Σ casos con juez × intentos × variantes (R12, R16). */
export function judgeRunsOf(evals = []) {
  const list = Array.isArray(evals) ? evals : [];
  let total = 0;
  for (const entry of list) {
    const val = entry?.value ?? entry;
    const caseList = Array.isArray(val?.cases) ? val.cases : [];
    const perCase = Number.isInteger(val?.trials) && val.trials > 0 ? val.trials : 1;
    const variants = val?.baseline === true ? 2 : 1;
    const calls = caseList.filter(hasRubricJudge).length + caseList.filter(hasExpectations).length;
    total += calls * perCase * variants;
  }
  return total;
}

/** Lee de forma segura hasta `MAX_HISTORY_RUNS` corridas pasadas del asistente indicado para estimar coste. */
export async function readPastRuns(root, assistant = null, accept = () => true) {
  const checked = await inspectDirChain(root, join(root, ...RUNS_DIR_REL));
  if (checked.status !== 'ok') return [];
  let names = [];
  try { names = (await readdir(checked.realDir)).filter((n) => n.endsWith('.json')).sort(cmp).reverse(); } catch { return []; }
  const out = [];
  let remaining = MAX_HISTORY_BYTES;
  for (const name of names.slice(0, MAX_HISTORY_RUNS)) {
    if (name.includes('\\')) continue;
    const full = resolveInsideRoot(checked.realDir, name);
    if (!full) continue;
    const read = await openSafeRead(root, full);
    if (read.status !== 'ok') continue;
    try {
      if (read.size > remaining) continue;
      remaining -= read.size;
      const parsed = JSON.parse(await read.handle.readFile('utf8'));
      if (parsed && typeof parsed === 'object' && (!assistant || parsed.assistant === assistant) && accept(parsed, name)) out.push(parsed);
    } catch { /* se ignoran corridas corruptas */ } finally { await read.handle.close(); }
  }
  return out;
}

/** Formatea las líneas del resumen de aprobación (R12) usando los textos localizados de `t`. */
export function formatPlanLines(plan, t, { judgeRuns = 0 } = {}) {
  const assistant = sanitizeTerminal(String(plan.assistant ?? ''));
  const model = plan.model ? sanitizeTerminal(String(plan.model)) : null;
  const cost = plan.costEstimate === null ? t.costUnknown : `$${plan.costEstimate.toFixed(4)}`;
  const lines = [
    t.planHeader(assistant, model),
    t.planCounts(plan.evals, plan.cases, plan.trials, plan.runs, plan.withBaseline),
    t.planCost(plan.costPartial ? t.runSummary.atLeast + ' ' + cost : cost)
  ];
  if (plan.splits) lines.splice(2, 0, t.datasets.planSplits(plan.splits));
  if (judgeRuns > 0) lines.push(t.planJudge(judgeRuns));
  if (plan.allow?.length) {
    lines.push(plan.supportsAllow ? t.runSummary.permitted : t.runSummary.unsupportedAllow);
    for (const order of plan.allow) lines.push('  - ' + sanitizeTerminal(order));
  }
  lines.push(t.planHooksWarning, t.planConfirm);
  return lines;
}
