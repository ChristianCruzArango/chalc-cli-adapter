// evals.mjs — interfaz de línea de comandos de evals (specs 042 y 044). Responsabilidad ÚNICA: analizar
// argumentos, despachar los subcomandos (`list`, `prepare`, `score`, `compare`, `inventory`, `relevance`,
// `lint`, `new`, `run`, `session`, `improve`, `apply`, `import-sessions`, `assistants`…) y formatear la salida al usuario. Razón de
// cambio: subcomandos o formato de salida del CLI.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/`. Se ejecuta con `node .chalc/evals.mjs` y se REGENERA al
// equipar el repo: no lo edites.

import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { assistantsCommand, pickedTools, toolsFor, warnMissing, writeProviderPlan, writeValidFor } from './lib/assistantscmd.mjs';
import { aiPlan, authorPlan, executeAI } from './lib/aiplan.mjs';
import { aiOptions } from './lib/aiargs.mjs';
import { userContext } from './lib/aicontext.mjs';
import { contextTextOf } from './lib/contexttext.mjs';
import { AI_TIMEOUT_MS } from './lib/aitimeouts.mjs';
import { loadQueries } from './lib/triggeropt.mjs';
import { acceptProposal, proposalCost } from './lib/author.mjs';
import { candidateCommand, comparisonLines } from './lib/candidatecmd.mjs';
import { createCommand } from './lib/createcmd.mjs';
import { DATASET_COMMANDS } from './lib/datasetcmd.mjs';
import { candidateComparison } from './lib/generalize.mjs';
import { importAcceptCommand, importSessionsCommand } from './lib/importcmd.mjs';
import { improvementRuns } from './lib/trainruns.mjs';
import { applyCandidate, candidateDiff, createCandidate } from './lib/candidates.mjs';
import { listCases, loadCase } from './lib/cases.mjs';
import { runChecks } from './lib/checks.mjs';
import { writeDrafts } from './lib/draft.mjs';
import { readEquipped } from './lib/equipped.mjs';
import { listEvalFiles, readEvalFile } from './lib/evalfile.mjs';
import { expectationHeadline, expectationSummary } from './lib/expectations.mjs';
import { lintProjectEval } from './lib/evallint.mjs';
import { appendSafeFile, readSafeFile } from './lib/fsutil.mjs';
import { graderName, sameGrader } from './lib/graders.mjs';
import { candidateError, formatAIError, textOf } from './lib/i18n.mjs';
import { inventory, itemLocations } from './lib/inventory.mjs';
import { loadOverrides, saveOverride } from './lib/overrides.mjs';
import { buildPlan, formatPlanLines, judgeRunsOf, readPastRuns } from './lib/plan.mjs';
import { classify } from './lib/relevance.mjs';
import { prepareSession, runEval, scoreSession } from './lib/runner.mjs';
import { RESULTS_REL, evalFilesFor, latestRunsById, readRuns } from './lib/runs.mjs';
import { readRun } from './lib/runstore.mjs';
import { sanitizeTerminal, stringifySafeJson } from './lib/sanitize.mjs';
import { compare, totalOf } from './lib/score.mjs';

// Reexportada por compatibilidad con pruebas congeladas (`evals-block1-mutation`, `evals-review2-cli`).
export { latestRunsById } from './lib/runs.mjs';

const WITH_VALUE = new Set(['--out', '--dir', '--label', '--model', '--candidate']);
const approved = args => args.some((arg, i) => arg === '--yes' && !WITH_VALUE.has(args[i - 1]));
const option = (args, name) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] || '' : ''; };
const firstArg = (args) => args.find((arg, index) => !arg.startsWith('-') && !WITH_VALUE.has(args[index - 1])) || '';

async function languageOf(root) {
  const file = await readSafeFile(root, join(root, '.chalc', 'gate.json'));
  if (file.status !== 'ok') return 'en';
  try { return JSON.parse(file.text).language || 'en'; } catch { return 'en'; }
}

async function targetOf(root) {
  const file = await readSafeFile(root, join(root, '.chalc.json'));
  if (file.status !== 'ok') return '';
  try { const target = JSON.parse(file.text)?.target; return typeof target === 'string' ? target : ''; } catch { return ''; }
}

function writeLintErrors(errors, ctx) {
  for (const err of errors) {
    const where = err.field ? sanitizeTerminal(err.field) : (err.line ? ctx.t.lintLine(err.line) : '');
    const reason = Object.hasOwn(ctx.t.lintCodes, err.code) ? ctx.t.lintCodes[err.code] : sanitizeTerminal(err.code);
    ctx.write(ctx.t.lintError(sanitizeTerminal(err.file), where, reason));
  }
}

async function loadValidatedEval(ctx, rel) {
  const read = await readEvalFile(ctx.root, rel);
  const errors = read.ok ? await lintProjectEval(ctx.root, read.value, rel) : read.errors;
  if (!errors.length) return read.value;
  writeLintErrors(errors, ctx);
  return null;
}

// R12: cada fase requiere su propia aprobación, antes de crear carpetas o corridas.
function sessionCommands(sub, value) {
  if (sub === 'prepare') return value.setup?.commands ?? [];
  return value.cases.flatMap(({ checks }) => checks.filter(c => c.kind === 'command').map(c => c.run));
}

function parseEvalTarget(targetStr, items) {
  const colon = targetStr.indexOf(':');
  if (colon > 0) return { kind: targetStr.slice(0, colon), id: targetStr.slice(colon + 1) };
  const match = items.find((item) => item.id === targetStr);
  return match ? { kind: match.kind, id: match.id } : { kind: '', id: targetStr };
}

const isEmpty = async (dir) => { try { return (await readdir(dir)).length === 0; } catch { return true; } };

// R10c: calcula el ancho máximo por columna con un bucle, nunca `Math.max(...array)`.
function columnWidths(table) {
  const widths = table[0].map(() => 0);
  for (const row of table) {
    for (let col = 0; col < widths.length; col += 1) {
      widths[col] = Math.max(widths[col], row[col].length);
    }
  }
  return widths;
}

function formatItemPrefix(item, t) {
  const declared = item.name && item.name !== item.id ? ` «${sanitizeTerminal(item.name)}»` : '';
  return `  [${t.kinds[item.kind]}] ${sanitizeTerminal(item.id)} (${sanitizeTerminal(item.path)})${declared}`;
}

function formatRelevantLine(item, t) {
  const status = item.evals.length
    ? `${t.evalsCount(item.evals.length)}${item.lastRun ? ` · ${t.lastRun(Math.round(item.lastRun.passRate * 100))}` : ''}`
    : t.noEvals;
  return `${formatItemPrefix(item, t)} — ${status}`;
}

function formatGenericLine(item, t) {
  const reason = Object.hasOwn(t.reasons, item.reason) ? t.reasons[item.reason] : sanitizeTerminal(item.reason);
  return `${formatItemPrefix(item, t)} — ${reason}`;
}

function resolveInventoryItem(items, id, ctx) {
  const exact = items.find((item) => `${item.kind}:${item.id}` === id);
  if (exact) return exact;
  const matches = items.filter((item) => item.id === id);
  if (!matches.length) {
    ctx.write(ctx.t.unknownItem(sanitizeTerminal(id)));
    return null;
  }
  if (matches.length > 1) {
    const candidates = matches.map((item) => sanitizeTerminal(`${item.kind}:${item.id}`)).sort();
    ctx.write(ctx.t.ambiguousItem(sanitizeTerminal(id), candidates));
    return null;
  }
  return matches[0];
}

async function itemWithPaths(ctx, id) {
  const found = resolveInventoryItem(await inventory(ctx.root), id, ctx);
  if (!found) return null;
  return { kind: found.kind, id: found.id, paths: await itemLocations(ctx.root, found), assistants: found.assistants };
}

function showComparison(ctx, comparison) {
  const rate = (v) => Number.isFinite(v) ? ctx.t.candidateRate(Math.round(v * 100)) : ctx.t.costUnknown;
  const delta = Number.isFinite(comparison.delta) ? ctx.t.candidateDelta(Math.round(comparison.delta * 100)) : ctx.t.costUnknown;
  ctx.write(ctx.t.candidateComparison(rate(comparison.before), rate(comparison.after), delta));
}

async function previewCandidate(ctx, item, n) {
  const changes = await candidateDiff(ctx.root, item, n);
  if (!changes) { ctx.write(ctx.t.candidateUnsafe); return 1; }
  if (!changes.length) ctx.write(ctx.t.candidateUnchanged);
  for (const { path, status, diff } of changes) {
    ctx.write(`${ctx.t.candidateStatuses[status]} ${sanitizeTerminal(path)}`);
    ctx.write(diff.split('\n').map(sanitizeTerminal).join('\n'));
  }
  for (const line of comparisonLines(ctx.t, await candidateComparison(ctx.root, item, n))) ctx.write(line);
  ctx.write(ctx.t.applyNeedsYes);
  return 0;
}

// El caso que nombra el primer argumento, o el código de salida con que se rechaza.
async function wanted(ctx, need) {
  const id = firstArg(ctx.args);
  const place = option(ctx.args, need);
  if (!id || !place) { ctx.write(ctx.t.usage); return { code: 1 }; }
  const found = await loadCase(id);
  if (!found) { ctx.write(ctx.t.unknownCase(sanitizeTerminal(id))); return { code: 1 }; }
  return { found, place };
}

async function relevantTarget(ctx, id) {
  const [raw, equipped, state] = await Promise.all([inventory(ctx.root), readEquipped(ctx.root), loadOverrides(ctx.root)]);
  const items = await classify(raw, { root: ctx.root, equipped, overrides: state.overrides });
  const target = resolveInventoryItem(items, id, ctx);
  if (!target) return null;
  if (!target.relevant) {
    ctx.write(ctx.t.draftNotRelevant(sanitizeTerminal(`${target.kind}:${target.id}`)));
    return null;
  }
  return { target, shared: items.some(it => it.id === target.id && it.kind !== target.kind) };
}

const minutes = action => AI_TIMEOUT_MS[action] / 60_000;

function proposalError(ctx, reason, { detail, timeoutMs, cause } = {}) {
  const errors = ctx.t.proposalErrors;
  if (reason === 'env-error') ctx.write(formatAIError(errors, sanitizeTerminal(detail), timeoutMs));
  else ctx.write(reason === 'unsafe' ? candidateError(ctx.t, { reason, cause }) : errors[reason]);
  return 1;
}

async function showAIPlan(ctx, action, options, tools) {
  const { assistant, item, maxIterations, queries, runId, context, partitioned } = options;
  const plan = action === 'author' ? await authorPlan(ctx.root, assistant.id, context)
    : await aiPlan(ctx.root, assistant.id, queries?.length, maxIterations);
  const id = sanitizeTerminal(`${item.kind}:${item.id}`);
  const { t, write } = ctx;
  // R52: del precio del proveedor no hay historial; si interviene, el total es desconocido.
  const cost = tools.provider ? null : plan.costEstimate;
  if (!tools.provider || tools.reviewer) write(t.planHeader(sanitizeTerminal(assistant.id)));
  writeProviderPlan(ctx, tools);
  await warnMissing(ctx, tools, { planOnly: true });
  if (action === 'author') write(t.authorPlan(id, plan.runs));
  if (context?.length) write(contextTextOf(ctx.lang).contextPlan(context.map(sanitizeTerminal)));
  if (action === 'improve-ai') write(t.improvePlan(id, runId));
  if (action === 'improve-ai' && !partitioned) write(t.datasets.noPartition);
  if (action === 'queries') write(t.queriesPlan(id));
  if (action === 'optimize') {
    write(t.optimizePlan(id, plan));
    write(t.planHooksWarning);
  }
  write(t.planCost(cost === null ? t.costUnknown : `$${cost.toFixed(4)}`));
  write(t.planConfirm);
  return 0;
}

function showAIResult(ctx, action, item, res) {
  const { t, write } = ctx;
  if (action === 'optimize' || action === 'improve-ai') {
    if (res.rationale) write(sanitizeTerminal(res.rationale));
    if (res.best) write(sanitizeTerminal(`${res.history[0].description} → ${res.best.description}`));
    write(res.n ? t.aiCandidate(res.n) : t.noGain);
    return 0;
  }
  const { kind, id } = item;
  const path = `.chalc/evals-out/proposals/${kind}.${id}/${res.queries ? 'queries-' : ''}${res.n}.json`;
  const spent = proposalCost(res);
  const cost = spent === null ? t.costUnknown : `$${spent.toFixed(4)}`;
  write(t.proposalSaved(sanitizeTerminal(path), cost));
  if (res.queries) {
    for (const q of res.queries) write((q.should ? '✔ ' : '✖ ') + sanitizeTerminal(q.query));
    write(t.queryReview(sanitizeTerminal(`${kind}:${id}`), res.n));
  } else {
    for (const c of res.cases) write(sanitizeTerminal(`${c.name} — ${c.prompt}`));
    if (res.context?.length) write(contextTextOf(ctx.lang).contextUsed(res.context.map(sanitizeTerminal)));
    write(t.proposalAccept(sanitizeTerminal(`${kind}:${id}`), res.n));
  }
  return 0;
}

async function aiCommand(ctx, action) {
  const picked = pickedTools(ctx);
  if (!picked) return 1;
  const args = aiOptions(action, picked.args);
  if (!args) { ctx.write(ctx.t.usage); return 1; }
  const found = await relevantTarget(ctx, args.id);
  if (!found) return 1;
  const { kind, id } = found.target;
  if ((action === 'queries' || action === 'optimize') && kind !== 'skill') return proposalError(ctx, 'skill-only');
  const item = { kind, id, paths: await itemLocations(ctx.root, found.target) };
  const tools = await toolsFor(ctx, {
    target: await targetOf(ctx.root), runs: action === 'optimize', itemOf: () => ({ ...item, assistants: found.target.assistants }),
    picked, onNoAssistant: () => proposalError(ctx, 'env-error')
  });
  if (!tools) return 1;
  const options = { ...args, item, root: ctx.root, lang: ctx.lang, assistant: tools.adapter, reviewer: tools.reviewer };
  const checked = args.context ? await userContext(ctx.root, args.context) : { ok: true };
  if (!checked.ok) { ctx.write(contextTextOf(ctx.lang).contextInvalid(sanitizeTerminal(checked.path))); return 1; }
  if (args.context) options.context = checked.paths;
  if (action === 'improve-ai') {
    // R44: con evals particionadas solo sirven corridas de casos de mejora.
    const picked = await improvementRuns(ctx.root, item, args.runId);
    if (!picked.ok) return proposalError(ctx, picked.reason);
    options.runId = picked.runIds[0];
    options.partitioned = picked.partitioned;
  }
  if (action === 'optimize') {
    const batch = await loadQueries(ctx.root, item, args.n);
    if (!batch.ok) return proposalError(ctx, batch.reason);
    options.queries = batch.queries;
  }
  if (!args.yes) return showAIPlan(ctx, action, options, tools);
  if (await warnMissing(ctx, tools)) return 1;
  ctx.write(action === 'optimize'
    ? ctx.t.aiOptimizing(minutes('activation'), minutes('rewrite'))
    : ctx.t.aiWaiting(minutes(action)));
  const result = await executeAI(action, options);
  if (!result.ok) return proposalError(ctx, result.reason, result);
  if (action === 'optimize') writeValidFor(ctx, tools.adapter.id);
  return showAIResult(ctx, action, item, result);
}

const COMMANDS = {
  assistants: ctx => assistantsCommand(ctx, { targetOf }),
  async list(ctx) {
    for (const id of await listCases()) {
      const found = await loadCase(id);
      if (found) ctx.write(`${id} — ${found.title[ctx.lang]}\n  ${ctx.t.trap}: ${found.trap[ctx.lang]}`);
    }
    return 0;
  },
  async prepare(ctx) {
    const { found, place, code } = await wanted(ctx, '--out');
    if (!found) return code;
    const dir = resolve(ctx.root, place);
    if (!await isEmpty(dir)) { ctx.write(ctx.t.notEmpty(sanitizeTerminal(place))); return 1; }
    // La trampa NO va en el encargo: quien se evalúa recibe solo lo que recibiría en un trabajo real.
    const files = { ...found.files, 'TASK.md': `# ${ctx.t.task}: ${found.title[ctx.lang]}\n\n${found.prompt[ctx.lang]}\n` };
    for (const [rel, content] of Object.entries(files)) {
      await mkdir(dirname(join(dir, ...rel.split('/'))), { recursive: true });
      await writeFile(join(dir, ...rel.split('/')), content, 'utf8');
    }
    ctx.write(ctx.t.prepared(found.id, sanitizeTerminal(place)));
    return 0;
  },
  async score(ctx) {
    const { found, place, code } = await wanted(ctx, '--dir');
    if (!found) return code;
    const checks = await runChecks({ dir: resolve(ctx.root, place), files: found.files, checks: found.checks, launch: ctx.launch });
    const total = totalOf(checks);
    for (const c of checks) ctx.write(`${c.status === 'pass' ? '✔' : c.status === 'fail' ? '✖' : '﹣'} ${c.id} (${c.kind}) ${c.earned}/${c.points} — ${ctx.t.statuses[c.status]}${c.detail ? `: ${sanitizeTerminal(c.detail)}` : ''}`);
    ctx.write(`${ctx.t.total}: ${total.earned}/${total.max} · ${total.percent} %`);
    if (total.skipped) ctx.write(ctx.t.skippedNote(total.skipped));
    const file = join(ctx.root, ...RESULTS_REL.split('/'));
    const entry = `${stringifySafeJson({ date: ctx.now().toISOString(), case: found.id, label: option(ctx.args, '--label'), ...total, checks })}\n`;
    if (!(await appendSafeFile(ctx.root, dirname(file), 'results.jsonl', entry))) {
      ctx.write(ctx.t.resultsUnsafe);
      return 1;
    }
    ctx.write(ctx.t.savedIn);
    return 0;
  },
  async compare(ctx) {
    const rows = compare(await readRuns(ctx.root));
    if (!rows.length) { ctx.write(ctx.t.noRuns); return 0; }
    const c = ctx.t.columns;
    const table = [[c.label, c.case, c.runs, c.average], ...rows.map((r) => [r.label ? sanitizeTerminal(r.label) : ctx.t.noLabel, sanitizeTerminal(r.case), String(r.runs), `${r.average} %`])];
    const widths = columnWidths(table);
    for (const row of table) ctx.write(row.map((cell, column) => cell.padEnd(widths[column])).join('  ').trimEnd());
    return 0;
  },
  async inventory(ctx) {
    const raw = await inventory(ctx.root);
    const [equipped, overrideState, runsById] = await Promise.all([
      readEquipped(ctx.root),
      loadOverrides(ctx.root),
      latestRunsById(ctx.root)
    ]);
    const classified = await classify(raw, { root: ctx.root, equipped, overrides: overrideState.overrides });
    const idCounts = new Map();
    for (const item of classified) idCounts.set(item.id, (idCounts.get(item.id) || 0) + 1);
    const evalsCache = new Map();
    const items = await Promise.all(classified.map(async (item) => {
      const shared = idCounts.get(item.id) > 1;
      return {
        ...item,
        evals: await evalFilesFor(ctx.root, shared ? `${item.kind}.${item.id}` : item.id, evalsCache),
        lastRun: runsById.get(`${item.kind}:${item.id}`) || (shared ? null : runsById.get(item.id)) || null
      };
    }));
    if (ctx.args.includes('--json')) {
      const status = overrideState.status === 'missing' ? 'none' : overrideState.status;
      ctx.write(stringifySafeJson({ items, overrides: { status } }, 2));
      return 0;
    }
    if (overrideState.status === 'unsafe') ctx.write(ctx.t.relevanceUnsafe);
    else if (overrideState.status === 'invalid') ctx.write(ctx.t.relevanceIgnored);
    if (!items.length) { ctx.write(ctx.t.inventoryEmpty); return 0; }
    const relevant = items.filter((item) => item.relevant);
    const generic = items.filter((item) => !item.relevant);
    if (relevant.length) {
      ctx.write(ctx.t.inventoryRelevant);
      for (const item of relevant) ctx.write(formatRelevantLine(item, ctx.t));
    }
    if (generic.length) {
      if (relevant.length) ctx.write('');
      ctx.write(ctx.t.inventoryGeneric);
      for (const item of generic) ctx.write(formatGenericLine(item, ctx.t));
    }
    return 0;
  },
  async relevance(ctx) {
    const hasInc = ctx.args.includes('--include');
    const hasExc = ctx.args.includes('--exclude');
    if (hasInc === hasExc) { ctx.write(ctx.t.usage); return 1; }
    const action = hasInc ? 'include' : 'exclude';
    const id = option(ctx.args, hasInc ? '--include' : '--exclude');
    if (!id || id.startsWith('-')) { ctx.write(ctx.t.usage); return 1; }
    const items = await inventory(ctx.root);
    const target = resolveInventoryItem(items, id, ctx);
    if (!target) return 1;
    const qualified = `${target.kind}:${target.id}`;
    const isUnique = items.filter((item) => item.id === target.id).length === 1;
    const aliases = isUnique ? [target.id] : [];
    const saved = await saveOverride(ctx.root, action, qualified, aliases);
    if (saved.status === 'unsafe') { ctx.write(ctx.t.relevanceUnsafe); return 1; }
    if (saved.status !== 'ok') { ctx.write(ctx.t.relevanceInvalid); return 1; }
    ctx.write(ctx.t.relevanceUpdated(action, sanitizeTerminal(qualified)));
    return 0;
  },
  async lint(ctx) {
    const files = await listEvalFiles(ctx.root);
    let errorCount = 0;
    for (const rel of files) {
      const read = await readEvalFile(ctx.root, rel);
      const errors = read.ok ? await lintProjectEval(ctx.root, read.value, rel) : read.errors;
      errorCount += errors.length;
      writeLintErrors(errors, ctx);
    }
    if (errorCount > 0) return 1;
    ctx.write(ctx.t.lintOk(files.length));
    return 0;
  },
  async new(ctx) {
    const id = firstArg(ctx.args);
    if (!id) { ctx.write(ctx.t.usage); return 1; }
    try {
      const found = await relevantTarget(ctx, id);
      if (!found) return 1;
      const { target, shared } = found;
      const res = await writeDrafts(ctx.root, target, { lang: ctx.lang, shared });
      if (!res.ok) {
        ctx.write(res.status === 'unsafe' ? ctx.t.draftUnsafe : ctx.t.draftFailed(sanitizeTerminal(res.error || '')));
        return 1;
      }
      for (const rel of res.written) ctx.write(ctx.t.draftWritten(sanitizeTerminal(rel)));
      for (const rel of res.kept) ctx.write(ctx.t.draftKept(sanitizeTerminal(rel)));
      return 0;
    } catch (err) {
      ctx.write(ctx.t.draftFailed(sanitizeTerminal(err?.message || String(err))));
      return 1;
    }
  },
  author: ctx => aiCommand(ctx, 'author'),
  create: ctx => createCommand(ctx, relevantTarget),
  candidate: ctx => candidateCommand(ctx, { itemWithPaths, targetOf }),
  split: ctx => DATASET_COMMANDS.split(ctx, { relevantTarget }),
  'check-refs': ctx => DATASET_COMMANDS['check-refs'](ctx, { targetOf }),
  label: ctx => DATASET_COMMANDS.label(ctx),
  'import-sessions': ctx => importSessionsCommand(ctx, { relevantTarget, targetOf }),
  'import-accept': ctx => importAcceptCommand(ctx, { relevantTarget }),
  queries: ctx => aiCommand(ctx, 'queries'),
  optimize: ctx => aiCommand(ctx, 'optimize'),
  async accept(ctx) {
    const [id, number, ...args] = ctx.args;
    const names = [];
    for (let i = 0; i < args.length; i += 2) {
      if (args[i] !== '--case' || !args[i + 1] || args[i + 1].startsWith('-')) { ctx.write(ctx.t.usage); return 1; }
      names.push(args[i + 1]);
    }
    if (!id || !/^(?:[1-9]|1[0-9]|20)$/.test(number)) { ctx.write(ctx.t.usage); return 1; }
    const found = await relevantTarget(ctx, id);
    if (!found) return 1;
    const res = await acceptProposal({ root: ctx.root, item: found.target, n: Number(number), names: names.length ? names : undefined });
    if (!res.ok) return proposalError(ctx, res.reason);
    for (const rel of res.written) ctx.write(ctx.t.evalWritten(sanitizeTerminal(rel)));
    for (const rel of res.kept) ctx.write(ctx.t.evalKept(sanitizeTerminal(rel)));
    return 0;
  },
  async improve(ctx) {
    if (ctx.args.includes('--ai')) return aiCommand(ctx, 'improve-ai');
    if (ctx.args.length !== 1) { ctx.write(ctx.t.usage); return 1; }
    const item = await itemWithPaths(ctx, ctx.args[0]);
    if (!item) return 1;
    const res = await createCandidate(ctx.root, item);
    if (!res.ok) {
      ctx.write(candidateError(ctx.t, res));
      return 1;
    }
    ctx.write(ctx.t.candidateCreated(sanitizeTerminal(res.dir), res.n));
    return 0;
  },
  async apply(ctx) {
    const [id, number, flag, force] = ctx.args;
    if (!id || !/^[1-5]$/.test(number) || ctx.args.length > 4 || (flag !== undefined && flag !== '--yes')
      || (force !== undefined && force !== '--force')) {
      ctx.write(ctx.t.usage);
      return 1;
    }
    const item = await itemWithPaths(ctx, id);
    if (!item) return 1;
    const n = Number(number);
    if (flag !== '--yes') return previewCandidate(ctx, item, n);
    // R44: una mejora que no generaliza pide una confirmación adicional.
    const comparison = await candidateComparison(ctx.root, item, n);
    if (comparison.verdict === 'not-general' && force !== '--force') {
      for (const line of comparisonLines(ctx.t, comparison)) ctx.write(line);
      ctx.write(ctx.t.datasets.applyNeedsForce);
      return 1;
    }
    const res = await applyCandidate(ctx.root, item, n, { confirm: true });
    if (!res.ok) { ctx.write(candidateError(ctx.t, res)); return 1; }
    ctx.write(ctx.t.candidateApplied(n, res.applied.length));
    return 0;
  },
  async run(raw) {
    const picked = pickedTools(raw);
    if (!picked) return 1;
    const ctx = { ...raw, args: picked.args };
    const rel = firstArg(ctx.args);
    if (!rel) { ctx.write(ctx.t.usage); return 1; }
    const number = option(ctx.args, '--candidate');
    if (ctx.args.includes('--candidate') && !/^[1-5]$/.test(number)) { ctx.write(ctx.t.usage); return 1; }
    const candidate = number ? Number(number) : undefined;
    const value = await loadValidatedEval(ctx, rel);
    if (!value) return 1;
    const tools = await toolsFor(ctx, {
      target: await targetOf(ctx.root), runs: true, itemOf: () => itemWithPaths(ctx, value.target), picked,
      onNoAssistant: () => ctx.write(ctx.t.useSessionMode)
    });
    if (!tools) return 1;
    const { adapter, reviewer } = tools;
    const model = option(ctx.args, '--model') || null;
    if (!approved(ctx.args)) {
      if (candidate) ctx.write(ctx.t.planCandidate(candidate));
      const grader = graderName(reviewer ?? adapter, model);
      const pastRuns = await readPastRuns(ctx.root, adapter.id, (run) => sameGrader(run, grader));
      const item = resolveInventoryItem(await inventory(ctx.root), value.target, ctx);
      if (!item) return 1;
      const evals = [{ value, file: rel, item }];
      const plan = buildPlan({ evals, assistant: adapter.id, model, pastRuns });
      const judgeRuns = judgeRunsOf(evals);
      writeProviderPlan(ctx, tools, judgeRuns);
      await warnMissing(ctx, tools, { planOnly: true });
      for (const line of formatPlanLines(plan, ctx.t, { judgeRuns: reviewer ? 0 : judgeRuns })) ctx.write(line);
      return 0;
    }
    if (await warnMissing(ctx, tools)) { ctx.write(ctx.t.useSessionMode); return 1; }
    const item = await itemWithPaths(ctx, value.target);
    if (!item) return 1;
    const onReview = (action, detail) => ctx.write(detail === undefined
      ? ctx.t.aiWaiting(minutes(action))
      : formatAIError(ctx.t.proposalErrors, sanitizeTerminal(detail), AI_TIMEOUT_MS[action]));
    const { id } = await runEval({
      root: ctx.root, evalFile: rel, value, item, candidate, assistant: adapter, reviewer, model,
      lang: ctx.lang, now: ctx.now, watchCancel: true, onReview
    });
    if (!id) { ctx.write(ctx.t.candidateUnsafe); return 1; }
    const saved = await readRun(ctx.root, id);
    const cost = Number.isFinite(saved?.costUsd)
      ? (saved.costPartial ? ctx.t.runSummary.atLeast + ' ' : '') + '$' + saved.costUsd.toFixed(4)
      : ctx.t.costUnknown;
    ctx.write(ctx.t.runDone(id, sanitizeTerminal(saved?.status || 'done'), saved?.passRate ?? null, cost));
    writeValidFor(ctx, adapter.id);
    const summary = expectationSummary(saved?.trials);
    if (summary) {
      ctx.write(expectationHeadline(summary, ctx.t.runSummary));
      if (summary.failures.length) ctx.write(ctx.t.runSummary.failures + ':');
      for (const text of summary.failures) ctx.write('  - ' + sanitizeTerminal(text));
    }
    if (candidate && saved?.comparison) showComparison(ctx, saved.comparison);
    return 0;
  },
  async session(ctx) {
    const [sub, ...rest] = ctx.args;
    const rel = firstArg(rest);
    const place = option(rest, sub === 'prepare' ? '--out' : '--dir');
    if ((sub !== 'prepare' && sub !== 'score') || !rel || !place) { ctx.write(ctx.t.usage); return 1; }
    const value = await loadValidatedEval(ctx, rel);
    if (!value) return 1;
    if (!approved(rest)) {
      const commands = sessionCommands(sub, value);
      if (commands.length) {
        for (const command of commands) ctx.write(sanitizeTerminal(command));
        ctx.write(ctx.t.sessionNeedsYes);
        return 0;
      }
    }
    if (sub === 'prepare') {
      const outDir = resolve(ctx.root, place);
      if (!await isEmpty(outDir)) { ctx.write(ctx.t.notEmpty(sanitizeTerminal(place))); return 1; }
      const res = await prepareSession({ root: ctx.root, value, outDir, taskLabel: ctx.t.task });
      if (!res.ok) { ctx.write(ctx.t.sessionFailed(sanitizeTerminal(res.reason || ''))); return 1; }
      ctx.write(ctx.t.sessionPrepared(res.cases.length, sanitizeTerminal(place)));
      return 0;
    }
    const target = parseEvalTarget(value.target, await inventory(ctx.root));
    const res = await scoreSession({ root: ctx.root, evalFile: rel, value, target, sessionDir: resolve(ctx.root, place), now: ctx.now });
    if (!res.ok) { ctx.write(ctx.t.sessionFailed(sanitizeTerminal(res.reason || ''))); return 1; }
    const saved = await readRun(ctx.root, res.id);
    ctx.write(ctx.t.sessionScored(res.id, saved?.passRate ?? null));
    return 0;
  }
};

/** Entrada de línea de comandos. Devuelve el código de salida. `write`, `cwd`, `now`, `launch`, `assistant`, `env` y `home` se inyectan en los tests. */
export async function main({ argv = process.argv, cwd = process.cwd(), write = (text) => process.stdout.write(`${text}\n`), now = () => new Date(), launch, assistant, env = process.env, home } = {}) {
  const [command, ...args] = argv.slice(2);
  const lang = (await languageOf(cwd)) === 'es' ? 'es' : 'en';
  const t = textOf(lang);
  if (!Object.hasOwn(COMMANDS, command ?? '')) { write(t.usage); return 1; }
  return COMMANDS[command]({ root: cwd, lang, t, args, write, now, launch, assistant, env, home });
}

// Al invocarlo como CLI, deja que stdout termine de escribir hasta el último comando y el aviso.
if (process.argv[1] && /evals\.mjs$/.test(process.argv[1])) process.exitCode = await main();
