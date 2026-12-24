// datasetcmd.mjs — órdenes del terminal sobre los conjuntos de datos (spec 044, R44–R46). Responsabilidad ÚNICA:
// leer los argumentos de `split`, `check-refs` y `label`, delegar en su módulo y decir el
// resultado. Razón de cambio: los argumentos o los mensajes de esas órdenes.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { pickedTools, toolsFor, warnMissing, writeProviderPlan } from './assistantscmd.mjs';
import { listEvalFiles, readEvalFile } from './evalfile.mjs';
import { formatAIError } from './i18n.mjs';
import { itemEvals } from './itemevals.mjs';
import { labelFromRun } from './labels.mjs';
import { buildPlan, readPastRuns } from './plan.mjs';
import { checkReferences, referenceCalls } from './references.mjs';
import { isValidRunId } from './runstore.mjs';
import { sanitizeTerminal } from './sanitize.mjs';
import { isSplit, setEvalSplit } from './splits.mjs';

const evalName = (file) => file.split('/').at(-1).replace(/\.eval\.(?:yaml|json)$/, '');

/** `split <id> <caso> train|test`: cambia la partición de una eval del elemento. */
async function split(ctx, { relevantTarget }) {
  const { t, write, root } = ctx;
  const [id, name, wanted] = ctx.args;
  if (!id || !name || !isSplit(wanted) || ctx.args.length !== 3) { write(t.usage); return 1; }
  const found = await relevantTarget(ctx, id);
  if (!found) return 1;
  const entry = (await itemEvals(root, found.target)).find((e) => evalName(e.file) === name);
  if (!entry) { write(t.datasets.splitUnknown(sanitizeTerminal(name))); return 1; }
  const res = await setEvalSplit({ root, file: entry.file, split: wanted });
  if (!res.ok) { write(t.datasets.splitFailed); return 1; }
  write(t.datasets.splitSet(sanitizeTerminal(res.file), t.datasets.splitNames[res.split], res.trials));
  return 0;
}

const money = (t, amount) => (Number.isFinite(amount) ? `$${amount.toFixed(4)}` : t.costUnknown);

/** `check-refs <archivo> [--assistant <id> | --provider] [--yes]`: califica solo las respuestas de referencia. Sin `--yes` muestra el plan. */
async function checkRefs(ctx, { targetOf }) {
  const { t, write, root } = ctx;
  const picked = pickedTools(ctx);
  if (!picked) return 1;
  const [file, flag] = picked.args;
  if (!file || file.startsWith('-') || picked.args.length > 2 || (flag !== undefined && flag !== '--yes')) { write(t.usage); return 1; }
  const read = (await listEvalFiles(root)).includes(file) ? await readEvalFile(root, file) : { ok: false };
  if (!read.ok) { write(t.datasets.refsInvalid); return 1; }
  const calls = referenceCalls(read.value);
  if (!calls) { write(t.datasets.refsNone); return 1; }
  const tools = await toolsFor(ctx, { target: await targetOf(root), runs: false, picked, onNoAssistant: () => write(t.useSessionMode) });
  if (!tools) return 1;
  const { adapter: assistant, provider } = tools;
  if (flag !== '--yes') {
    const { costEstimate } = buildPlan({ evals: [{ cases: [{}], trials: calls }], pastRuns: await readPastRuns(root, assistant.id) });
    if (provider) writeProviderPlan(ctx, tools);
    else write(t.planHeader(sanitizeTerminal(assistant.id)));
    await warnMissing(ctx, tools, { planOnly: true });
    write(t.datasets.refsPlan(calls));
    write(t.planCost(money(t, costEstimate)));
    write(t.planConfirm);
    return 0;
  }
  if (await warnMissing(ctx, tools)) return 1;
  const res = await checkReferences({ root, file, assistant, lang: ctx.lang, yes: true, now: ctx.now });
  if (!res.ok) {
    write(res.reason === 'env-error' ? formatAIError(t.proposalErrors, sanitizeTerminal(res.detail), res.timeoutMs)
      : res.reason === 'no-reference' ? t.datasets.refsNone
        // Una respuesta ilegible del calificador no es culpa del archivo de la eval.
        : res.reason === 'unparseable' ? t.proposalErrors.unparseable : t.datasets.refsInvalid);
    return 1;
  }
  for (const c of res.cases) {
    write(c.status === 'ok' ? t.datasets.refsOk(sanitizeTerminal(c.name)) : t.datasets.refsBad(sanitizeTerminal(c.name)));
    for (const weak of c.weak) write(t.datasets.refsWeak(sanitizeTerminal(weak.text), t.datasets.refsReasons[weak.reason]));
  }
  write(t.datasets.refsCost(money(t, res.costUsd)));
  return res.status === 'ok' ? 0 : 1;
}

const LABEL_OPTIONS = { '--variant': 'variant', '--attempt': 'attempt', '--note': 'note' };

/** `label <runId> <caso> <n> yes|no [--variant with|without] [--attempt k] [--note <texto>]`. Sin IA. */
async function label(ctx) {
  const { t, write, root } = ctx;
  const [runId, name, number, answer, ...rest] = ctx.args;
  const options = { variant: 'with', attempt: '1', note: '' };
  while (rest.length) {
    const key = LABEL_OPTIONS[rest.shift()];
    const value = rest.shift();
    if (!key || value === undefined) { write(t.usage); return 1; }
    options[key] = value;
  }
  if (!isValidRunId(runId) || !name || !/^(?:[1-9]|10)$/.test(number ?? '') || !['yes', 'no'].includes(answer)
    || !['with', 'without'].includes(options.variant) || !/^[1-9][0-9]?$/.test(options.attempt)) { write(t.usage); return 1; }
  const res = await labelFromRun({
    root, runId, case: name, variant: options.variant, attempt: Number(options.attempt),
    expectation: `expectation-${number}`, agree: answer === 'yes', note: options.note, now: ctx.now
  });
  if (!res.ok) { write(t.datasets.labelFailed); return 1; }
  const { agreement, unreliable } = res.metrics;
  write(t.datasets.labelSaved(res.count, agreement === null ? null : Math.round(agreement * 100)));
  if (unreliable) write(t.datasets.judgeUnreliable);
  return 0;
}

export const DATASET_COMMANDS = { split, 'check-refs': checkRefs, label };
