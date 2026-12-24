// candidatecmd.mjs — orden `candidate` del terminal (spec 044, R44, R49). Responsabilidad ÚNICA: probar un
// candidato con TODAS las evals del elemento —las de mejora y las de prueba— y decir, por partición, cuánto
// cambia frente al original. Razón de cambio: los argumentos de `candidate` o cómo se muestra la comparación.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { pickedTools, toolsFor, warnMissing, writeProviderPlan, writeValidFor } from './assistantscmd.mjs';
import { candidateDiff } from './candidates.mjs';
import { candidateComparison } from './generalize.mjs';
import { graderName, sameGrader } from './graders.mjs';
import { itemEvals } from './itemevals.mjs';
import { buildPlan, formatPlanLines, judgeRunsOf, readPastRuns } from './plan.mjs';
import { runEval } from './runner.mjs';
import { sanitizeTerminal } from './sanitize.mjs';

/** Las líneas de la comparación por partición, con su aviso. Sin nada medido no dice nada. */
export function comparisonLines(t, comparison) {
  const { train, test, verdict } = comparison;
  if (!train && !test) return [];
  const rate = (value) => (Number.isFinite(value) ? t.candidateRate(Math.round(value * 100)) : '—');
  const lines = [t.datasets.splitComparison(rate(train?.before), rate(train?.after), rate(test?.before), rate(test?.after))];
  if (verdict === 'not-general') lines.push(t.datasets.notGeneral);
  if (verdict === 'untested') lines.push(t.datasets.untested);
  return lines;
}

/** `candidate <id> <n> [--assistant <id>] [--provider] [--yes]`: sin `--yes` muestra el plan por partición; con él corre cada eval con el candidato. */
export async function candidateCommand(ctx, { itemWithPaths, targetOf }) {
  const { t, write, root } = ctx;
  const picked = pickedTools(ctx);
  if (!picked) return 1;
  const [id, number, flag] = picked.args;
  if (!id || !/^[1-5]$/.test(number ?? '') || picked.args.length > 3 || (flag !== undefined && flag !== '--yes')) { write(t.usage); return 1; }
  const item = await itemWithPaths(ctx, id);
  if (!item) return 1;
  const n = Number(number);
  if (!await candidateDiff(root, item, n)) { write(t.candidateUnsafe); return 1; }
  const evals = await itemEvals(root, item);
  if (!evals.length) { write(t.datasets.candidateNoEvals); return 1; }
  const tools = await toolsFor(ctx, { target: await targetOf(root), runs: true, itemOf: () => item, picked, onNoAssistant: () => write(t.useSessionMode) });
  if (!tools) return 1;
  const { adapter, reviewer } = tools;
  if (flag !== '--yes') {
    const entries = evals.map((entry) => ({ value: entry.value, file: entry.file, item }));
    const grader = graderName(reviewer ?? adapter);
    const plan = buildPlan({ evals: entries, assistant: adapter.id, pastRuns: await readPastRuns(root, adapter.id, (run) => sameGrader(run, grader)) });
    const judgeRuns = judgeRunsOf(entries);
    write(t.planCandidate(n));
    writeProviderPlan(ctx, tools, judgeRuns);
    await warnMissing(ctx, tools, { planOnly: true });
    for (const line of formatPlanLines(plan, t, { judgeRuns: reviewer ? 0 : judgeRuns })) write(line);
    return 0;
  }
  if (await warnMissing(ctx, tools)) { write(t.useSessionMode); return 1; }
  for (const [index, entry] of evals.entries()) {
    write(t.datasets.candidateRunning(sanitizeTerminal(entry.file), index + 1, evals.length));
    const { id: runId } = await runEval({
      root, evalFile: entry.file, value: entry.value, item, candidate: n, assistant: adapter, reviewer, lang: ctx.lang, now: ctx.now, watchCancel: true
    });
    if (!runId) { write(t.candidateUnsafe); return 1; }
  }
  const comparison = await candidateComparison(root, item, n, { assistant: adapter.id });
  const missing = evals.filter((entry) => !comparison.files.some((row) => row.file === entry.file && Number.isFinite(row.before)));
  if (missing.length) write(t.datasets.candidateMissing(missing.map((entry) => sanitizeTerminal(entry.file))));
  for (const line of comparisonLines(t, comparison)) write(line);
  writeValidFor(ctx, adapter.id);
  return 0;
}
