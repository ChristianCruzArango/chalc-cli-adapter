// Spec 044, R33 y R35. La edición y la explicación se validan antes de volver al candidato.
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { itemSources } from './aisources.mjs';
import { candidateDiff, createCandidate, editCandidate } from './candidates.mjs';
import { inspectJsonValue } from './evalfile.mjs';
import { writeAtomicFile } from './fsutil.mjs';
import { applyFiles } from './improvefiles.mjs';
import { findLastJsonObject, promptFailure, renderPrompt, runIsolatedPrompt } from './judge.mjs';
import { readRun } from './runstore.mjs';
import { trainSelection } from './trainruns.mjs';

const TEMPLATE = readFileSync(new URL('../prompts/improve.prompt.xml', import.meta.url), 'utf8');
// R52: un proveedor de texto no edita archivos; devuelve su contenido completo.
const FILES_TEMPLATE = readFileSync(new URL('../prompts/improve-files.prompt.xml', import.meta.url), 'utf8');
const reject = reason => ({ ok: false, reason });

export function buildImprovePrompt({ item, sources, failures, transcripts, lang, asFiles = false }) {
  return renderPrompt(asFiles ? FILES_TEMPLATE : TEMPLATE, lang, {
    TARGET: `${item.kind}:${item.id}`, SOURCES: JSON.stringify(sources),
    FAILURES: JSON.stringify(failures), TRANSCRIPTS: JSON.stringify(transcripts)
  });
}

function contextOf(trials) {
  const failures = [], transcripts = [];
  for (const trial of trials) {
    if (trial?.outcome !== 'fail') continue;
    const meta = { case: trial.case, variant: trial.variant };
    for (const result of Array.isArray(trial.results) ? trial.results : []) {
      if (result?.status !== 'fail') continue;
      failures.push({ ...meta, id: result.id, text: result.text ?? result.kind, evidence: result.detail });
    }
    transcripts.push({ ...meta, output: trial.output, tools: trial.trajectory?.tools });
  }
  return { failures, transcripts };
}

const explanation = s => typeof s === 'string' && s.trim() && s.length <= 4000;

async function edit(options) {
  const reply = await runIsolatedPrompt(options, 'improve-ai');
  if (reply.status === 'env-error') return promptFailure(reply);
  const data = findLastJsonObject(reply.output);
  if (!explanation(data?.rationale) || !Array.isArray(data.changes) ||
      data.changes.length > 50 || !data.changes.every(explanation)) return reject('unparseable');
  return { ok: true, rationale: data.rationale, changes: data.changes, files: data.files, costUsd: reply.costUsd };
}

export async function proposeImprovement({ root, item, runId, assistant, lang, model, timeoutMs, signal, yes }) {
  if (yes !== true) return reject('needs-approval');
  const run = await readRun(root, runId, 64 * 1024 * 1024);
  if (run?.status !== 'done' || run.id !== runId || !Array.isArray(run.trials) || inspectJsonValue(run)) return reject('no-run');
  // R44: con evals particionadas solo se leen corridas de casos de mejora; los de prueba quedan apartados.
  const allowed = await trainSelection(root, item, runId);
  if (allowed && !allowed.ok) return reject(allowed.reason);
  const trials = [...run.trials];
  for (const id of allowed ? allowed.runIds.slice(1) : []) {
    const other = await readRun(root, id, 64 * 1024 * 1024);
    if (other?.id === id && Array.isArray(other.trials) && !inspectJsonValue(other)) trials.push(...other.trials);
  }
  const candidate = await createCandidate(root, item);
  if (!candidate.ok) return candidate;
  const { n, dir } = candidate;
  const temp = await mkdtemp(join(tmpdir(), 'chalc-improve-'));
  try {
    const workspace = join(temp, 'item');
    await mkdir(workspace);
    // R40: la carpeta de trabajo contiene la ruta real del elemento, no la del enlace.
    const result = await editCandidate(root, item, candidate, workspace, async (located) => {
      const sources = await itemSources(workspace, located);
      const asFiles = typeof assistant?.ask === 'function';
      const prompt = buildImprovePrompt({ item, sources, ...contextOf(trials), lang, asFiles });
      const edited = await edit({ assistant, model, timeoutMs, signal, yes, workspace, prompt });
      if (!edited.ok || !asFiles) return edited;
      const written = await applyFiles({ workspace, item: located, sources, files: edited.files });
      return written.ok ? edited : written;
    });
    if (!result.ok) return result;
    const diff = await candidateDiff(root, item, n);
    if (!diff) return reject('unsafe');
    if (!diff.length) return { ...reject('no-change'), n };
    const { rationale, changes, costUsd } = result;
    const content = JSON.stringify({ rationale, changes, runId, costUsd });
    if (!await writeAtomicFile(root, join(root, dir), 'rationale.json', content, { exclusive: true })) return reject('unsafe');
    return { ok: true, n, rationale, changes, changed: diff.length };
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}
