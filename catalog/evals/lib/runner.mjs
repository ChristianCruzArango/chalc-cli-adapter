// runner.mjs — motor de ejecución de evals y modo sesión (spec 044, R9, R11, R13, R14, R17, R19).
// Responsabilidad ÚNICA: orquestar intentos en copias aisladas del proyecto, ejecutar preparación y
// asistente sin shell con plazo y cancelación (matando el árbol completo), puntuar cada intento y
// guardar el progreso incremental; además de preparar y puntuar el modo sesión.
// Razón de cambio: flujo de ejecución, control de procesos o modo sesión.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { findBinary } from './assistantbin.mjs';
import { candidateForTrials } from './candidates.mjs';
import { withRealPaths } from './itemlinks.mjs';
import { caseOutcome, changedFiles, runCaseChecks, snapshotDir } from './casechecks.mjs';
import { childEnv } from './childenv.mjs';
import { trialCosts } from './costs.mjs';
import { isTypicalPrompt } from './draft.mjs';
import { lintProjectEval } from './evallint.mjs';
import { checkInfo } from './evalsummary.mjs';
import { inspectRegularDir, isSafeFile, readSafeFile, resolveInsideRoot, writeAtomicFile } from './fsutil.mjs';
import { runGrade } from './grader.mjs';
import { graderName, sameGrader } from './graders.mjs';
import { runJudge } from './judge.mjs';
import { examplesFor } from './labels.mjs';
import { judgeRunsOf, readPastRuns } from './plan.mjs';
import { createRun, finishRun, recordTrial, startTrial } from './runstore.mjs';
import { copyProject, copyProjectInto, neutralize, writeSetupFiles } from './workspace.mjs';

const IS_WINDOWS = process.platform === 'win32';
const DEFAULT_TIMEOUT_SEC = 300;
const MAX_STDOUT_BYTES = 4 * 1024 * 1024;
const CANCEL_POLL_MS = 100;
const CMD_UNSAFE = /[&|<>()^%!\r\n]/;
const WIN_RESERVED_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;
const SESSION_META = '.chalc-session.json';

const timeoutOf = (value) => (Number.isInteger(value?.timeout) && value.timeout > 0 ? value.timeout : DEFAULT_TIMEOUT_SEC) * 1000;
const casesOf = (value) => (Array.isArray(value?.cases) ? value.cases : []);

// Mata el árbol completo de procesos del hijo: grupo POSIX o `taskkill /T /F` en Windows.
function killProcessTree(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (IS_WINDOWS) {
    try { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); return; } catch { /* respaldo POSIX */ }
  }
  try { process.kill(-child.pid, 'SIGKILL'); } catch {
    try { child.kill('SIGKILL'); } catch { /* el proceso ya terminó */ }
  }
}

/** Comprueba que el comando del adaptador es portable en Windows cuando el encargo va en los argumentos (R13). */
export function isPromptPortable(cmd, isWindows = IS_WINDOWS) {
  if (!isWindows || (cmd.stdin !== null && cmd.stdin !== undefined)) return true;
  return !(Array.isArray(cmd.args) && cmd.args.some((arg) => CMD_UNSAFE.test(String(arg))));
}

/** Comprueba sin ejecutarlo si un binario está disponible en `PATH` (o como ruta ejecutable directa). */
export async function isBinInstalled(bin, env = process.env, isWindows = IS_WINDOWS) {
  return await findBinary(bin, { env, isWindows }) !== null;
}

// Ejecuta un proceso (shell para `setup.commands`, sin shell para el asistente) con plazo y cancelación.
function spawnControlled(file, args, { cwd, shell, stdin, timeoutMs, signal, maxStdoutBytes = MAX_STDOUT_BYTES }) {
  if (signal?.aborted) return Promise.resolve({ cancelled: true });
  return new Promise((done) => {
    const started = Date.now();
    const chunks = [];
    let bytes = 0;
    let timedOut = false;
    let cancelled = false;
    let settled = false;
    const opts = { cwd, shell, detached: !IS_WINDOWS, windowsHide: true, stdio: [stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], env: childEnv() };
    let child;
    // Windows rechaza de forma síncrona algunos binarios (`.cmd` sin shell).
    try { child = shell ? spawn(file, opts) : spawn(file, args, opts); } catch (err) { return done({ spawnError: err.code || 'spawn-error', code: null, stdout: '', elapsedMs: 0 }); }
    const onAbort = () => { cancelled = true; killProcessTree(child); };
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      done({ ...res, elapsedMs: Date.now() - started });
    };
    const timer = setTimeout(() => { timedOut = true; killProcessTree(child); }, timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout?.on('data', (chunk) => {
      if (bytes >= maxStdoutBytes) return;
      const room = maxStdoutBytes - bytes;
      chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
      bytes += Math.min(chunk.length, room);
    });
    child.stderr?.resume();
    if (child.stdin) {
      child.stdin.on('error', () => {});
      if (stdin != null) child.stdin.write(String(stdin));
      child.stdin.end();
    }
    child.on('error', (err) => finish({ cancelled, timedOut, spawnError: err.code || 'spawn-error', code: null, stdout: '' }));
    child.on('close', (code) => finish({ cancelled, timedOut, spawnError: null, code, stdout: Buffer.concat(chunks).toString('utf8') }));
  });
}

async function runSetupCommands(dir, commands, { timeoutMs, signal }) {
  for (const cmd of Array.isArray(commands) ? commands : []) {
    const res = await spawnControlled(cmd, [], { cwd: dir, shell: true, stdin: undefined, timeoutMs, signal });
    if (res.cancelled) return { status: 'cancelled', detail: '' };
    if (res.spawnError || res.timedOut || res.code !== 0) {
      const detail = res.timedOut ? 'timeout' : (res.spawnError || `exit ${res.code}`);
      return { status: 'env-error', detail };
    }
  }
  return { status: 'ok', detail: '' };
}

function makeEnvTrial(meta, { id, kind, detail, status = 'env-error' }) {
  return { ...meta, outcome: status, results: [{ id, kind, status, detail }], output: null, trajectory: null };
}

// R17a: el texto parcial sirve de diagnóstico, nunca de respuesta para los checks o el juez.
function assistantErrors({ faults }, code) {
  const errors = [];
  for (const detail of Array.isArray(faults) ? faults : []) {
    errors.push({ id: 'assistant-fault', kind: 'env', status: 'env-error', detail });
  }
  if (code !== 0) errors.push({ id: 'assistant-exit', kind: 'env', status: 'env-error', detail: `exit ${code}` });
  return errors;
}

async function checkedResults(options) {
  const results = await runCaseChecks(options);
  return results.map((result, i) => ({ ...checkInfo(options.checks[i] ?? {}), ...result }));
}

const hasJudgeCheck = (checks) => Array.isArray(checks) && checks.some((chk) => chk?.kind === 'judge');

async function runSingleTrial({ dir, caseDef, meta, item, assistant, reviewer, model, value, timeoutMs, signal, isWindows, maxStdoutBytes, lang, onReview, examples }) {
  const { setup } = value;
  if (!(await writeSetupFiles(dir, setup?.files)).ok) return makeEnvTrial(meta, { id: 'setup', kind: 'setup', detail: 'setup-files' });
  const setupCmd = await runSetupCommands(dir, setup?.commands, { timeoutMs, signal });
  if (setupCmd.status === 'cancelled') return null;
  if (setupCmd.status !== 'ok') return makeEnvTrial(meta, { id: 'setup', kind: 'setup', detail: setupCmd.detail });

  if (meta.variant === 'without') {
    const neut = await neutralize(dir, item);
    if (!neut.ok) {
      const status = neut.reason === 'unsupported' ? 'unsupported' : 'env-error';
      return makeEnvTrial(meta, { id: 'baseline', kind: 'baseline', detail: neut.reason, status });
    }
  }

  if (meta.variant === 'with' && value.allow?.length && (await lintProjectEval(dir, value)).length) {
    return makeEnvTrial(meta, { id: 'allow', kind: 'setup', detail: 'unsafe' });
  }
  const initial = await snapshotDir(dir);
  const grant = meta.variant === 'with' && assistant.supportsAllow && value.allow?.length;
  const cmd = assistant.command({ prompt: caseDef.prompt, model, ...(grant && { allow: value.allow }) });
  if (!isPromptPortable(cmd, isWindows)) return makeEnvTrial(meta, { id: 'assistant', kind: 'env', detail: 'prompt-not-portable' });

  const exec = await spawnControlled(cmd.file, cmd.args, { cwd: dir, shell: false, stdin: cmd.stdin, timeoutMs, signal, maxStdoutBytes });
  if (exec.cancelled) return null;
  if (exec.timedOut) return makeEnvTrial(meta, { id: 'timeout', kind: 'timeout', detail: 'timeout', status: 'fail' });
  if (exec.spawnError) return makeEnvTrial(meta, { id: 'assistant', kind: 'env', detail: exec.spawnError });

  const lines = exec.stdout.length ? exec.stdout.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : [];
  const parsed = assistant.parse(lines);
  const trajectory = { ...parsed, durationMs: parsed.durationMs ?? exec.elapsedMs };
  const errors = assistantErrors(trajectory, exec.code);
  if (errors.length) return { ...meta, ...trialCosts(trajectory), outcome: 'env-error', results: errors, output: trajectory.output, trajectory };
  // El plazo del caso rige los comandos locales. Cada juez tiene su propio plazo.
  const options = { assistant: reviewer ?? assistant, task: caseDef.prompt, lang, model, signal, isWindows, maxStdoutBytes, examples };
  return reviewTrial({ dir, initial, caseDef, meta, trajectory, timeoutMs, onReview }, options);
}

// R31: el juez de rúbrica y el de expectativas comparten el asistente (o el proveedor, R52) y el coste del intento.
async function reviewTrial({ dir, initial, caseDef, meta, trajectory, timeoutMs, onReview }, options) {
  const { signal } = options;
  const feedback = {};
  const reviews = [];
  const review = async (action, call) => {
    onReview?.(action);
    reviews.push(null);
    const res = await call();
    if (res.status === 'env-error' || res.reason === 'env-error') onReview?.(action, res.detail);
    reviews[reviews.length - 1] = res.costUsd;
    return res;
  };
  const judge = hasJudgeCheck(caseDef.checks)
    ? async (check) => {
      if (typeof trajectory.output !== 'string') return { status: 'unsupported', detail: 'output' };
      return review('judge', () => runJudge({ ...options, rubric: caseDef.rubric, output: trajectory.output, scoring: check.scoring }));
    }
    : null;
  const { checks, expectations, expected } = caseDef;
  const grade = expectations?.length ? async input => {
    const res = await review('grader', () => runGrade({ ...options, ...input, yes: true }));
    if (res.ok) feedback.critique = res.critique;
    return res;
  } : null;
  const files = grade ? await changedFiles(dir, initial) : [];
  const results = await checkedResults({ dir, initial, trajectory, checks, timeoutMs, judge, signal, expectations, expected, files, grade });
  if (signal?.aborted) return null;
  return { ...meta, ...feedback, ...trialCosts(trajectory, reviews), outcome: caseOutcome(results), results, output: trajectory.output, trajectory };
}

// R19 y R23c: el intento activo mantiene su contrato. Solo el registro final lleva la señal de borrador.
async function beginAttempt(root, id, { caseDef, meta }, now) {
  await startTrial(root, id, meta, now);
  return { ...meta, ...trialCosts(null), autoDraft: isTypicalPrompt(caseDef.prompt) };
}

function buildTrialQueue(cases, variants, attempts) {
  const queue = [];
  for (const caseDef of cases) {
    for (const variant of variants) {
      for (let attempt = 1; attempt <= attempts; attempt += 1) {
        queue.push({ caseDef, meta: { case: caseDef.name, attempt, variant } });
      }
    }
  }
  return queue;
}

function attachCancellation(root, id, signal, watchCancel) {
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  if (signal?.aborted) ac.abort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  let timer = null;
  if (watchCancel) {
    const cancelPath = join(root, '.chalc', 'evals-out', 'runs', `${id}.cancel`);
    timer = setInterval(async () => {
      if (!ac.signal.aborted && await isSafeFile(root, cancelPath)) ac.abort();
    }, CANCEL_POLL_MS);
  }
  return {
    signal: ac.signal,
    dispose: () => { if (timer) clearInterval(timer); signal?.removeEventListener('abort', onAbort); }
  };
}

// R20, R52: una corrida de otro tipo, archivo, asistente o calificador no sirve como referencia.
async function previousRun(root, item, evalFile, { assistant, grader }) {
  let latest = null;
  for (const run of await readPastRuns(root, assistant, (run) => sameGrader(run, grader))) {
    if (run.target?.kind !== item.kind || run.target.id !== item.id || run.evalFile !== evalFile) continue;
    if (run.candidate !== undefined || run.status !== 'done' || typeof run.finishedAt !== 'string') continue;
    if (!latest || run.finishedAt > latest.finishedAt) latest = run;
  }
  return latest;
}

/** Ejecuta una eval (casos × intentos × variantes) en copias temporales del proyecto (R9, R13, R14, R17, R19, R20). */
export async function runEval({
  root, evalFile, value, item, assistant, reviewer, model = null, lang = 'en', candidate, onReview,
  signal = null, now = () => new Date(), watchCancel = false, isWindows = IS_WINDOWS, maxStdoutBytes = MAX_STDOUT_BYTES
} = {}) {
  if (value?.allow !== undefined && ((await lintProjectEval(root, value, evalFile)).length ||
      (value.allow.length && (item.kind !== 'skill' || ![item.id, 'skill:' + item.id].includes(value.target))))) {
    return { id: null, reason: 'unsafe' };
  }
  const cases = casesOf(value);
  const attempts = Number.isInteger(value?.trials) && value.trials > 0 ? value.trials : 1;
  const timeoutMs = timeoutOf(value);
  const queue = buildTrialQueue(cases, value?.baseline ? ['with', 'without'] : ['with'], attempts);

  // R40: la copia materializa los enlaces, así que la línea base retira también la ruta real del elemento.
  const baselineItem = await withRealPaths(root, item);
  // R46: las etiquetas humanas del elemento calibran al calificador (nunca las de casos de prueba).
  const examples = cases.some((c) => c.expectations?.length) ? await examplesFor(root, item) : [];
  const proposed = candidate !== undefined ? await candidateForTrials(root, item, candidate) : null;
  if (candidate !== undefined && !proposed) return { id: null, reason: 'unsafe' };
  const grader = judgeRunsOf([value]) ? graderName(reviewer ?? assistant, model) : undefined;
  const previous = proposed && await previousRun(root, item, evalFile, { assistant: assistant.id, grader });
  const created = await createRun(root, { target: { kind: item.kind, id: item.id }, evalFile, evalLabel: value.name, candidate, assistant: assistant.id, grader, total: queue.length, now });
  if (!created.ok) throw new Error('Could not create eval run');

  const { signal: runSignal, dispose } = attachCancellation(root, created.id, signal, watchCancel);
  try {
    for (const entry of queue) {
      if (runSignal.aborted) break;
      const { caseDef } = entry;
      const meta = await beginAttempt(root, created.id, entry, now);
      const copy = proposed && meta.variant === 'with' ? await proposed() : await copyProject(root);
      if (!copy) {
        await recordTrial(root, created.id, makeEnvTrial(meta, { id: 'candidate', kind: 'env', detail: 'unsafe' }));
        continue;
      }
      const { dir, cleanup } = copy;
      try {
        const trial = await runSingleTrial({
          dir, caseDef, meta, item: baselineItem, assistant, reviewer, model, value, timeoutMs, signal: runSignal, isWindows, maxStdoutBytes, lang, onReview, examples
        });
        if (!trial || runSignal.aborted) break;
        await recordTrial(root, created.id, trial);
      } finally {
        await cleanup();
      }
    }
    await finishRun(root, created.id, { status: runSignal.aborted ? 'cancelled' : 'done', now, previous });
    return { id: created.id };
  } catch (error) {
    await finishRun(root, created.id, { status: 'failed', now });
    throw error;
  } finally {
    dispose();
  }
}

function safeCaseFolder(name, used) {
  let clean = String(name || 'case').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/^\.+/, '') || 'case';
  if (WIN_RESERVED_RE.test(clean)) clean = `case-${clean}`;
  let candidate = clean;
  let seq = 2;
  while (used.has(candidate)) { candidate = `${clean}-${seq}`; seq += 1; }
  used.add(candidate);
  return candidate;
}

/** Prepara una carpeta por caso con la copia del proyecto, `setup.files`, `setup.commands` y `TASK.md` (R11). */
export async function prepareSession({ root, value, outDir, taskLabel = 'Task' }) {
  const fail = (reason) => ({ ok: false, reason, cases: [] });
  await mkdir(outDir, { recursive: true });
  const cases = casesOf(value);
  const timeoutMs = timeoutOf(value);
  const used = new Set();
  const initials = {};
  const prepared = [];

  for (const caseDef of cases) {
    const folder = safeCaseFolder(caseDef.name, used);
    const caseDir = resolveInsideRoot(outDir, folder);
    if (!caseDir) return fail('unsafe');
    await copyProjectInto(root, caseDir);
    if (!(await writeSetupFiles(caseDir, value.setup?.files)).ok) return fail('setup-files');
    const setupCmd = await runSetupCommands(caseDir, value.setup?.commands, { timeoutMs, signal: null });
    if (setupCmd.status !== 'ok') return fail(setupCmd.detail);
    const taskContent = `# ${taskLabel}: ${caseDef.name}\n\n${caseDef.prompt}\n`;
    if (!(await writeAtomicFile(outDir, caseDir, 'TASK.md', taskContent))) return fail('unsafe');
    initials[folder] = await snapshotDir(caseDir);
    prepared.push(folder);
  }
  const resolvedOut = resolve(outDir);
  await writeAtomicFile(dirname(resolvedOut), resolvedOut, SESSION_META, JSON.stringify({ cases: initials }));
  return { ok: true, cases: prepared };
}

async function readSessionInitials(sessionDir) {
  const read = await readSafeFile(sessionDir, join(sessionDir, SESSION_META));
  if (read.status !== 'ok') return null;
  try {
    const parsed = JSON.parse(read.text);
    return parsed?.cases && typeof parsed.cases === 'object' ? parsed.cases : null;
  } catch {
    return null;
  }
}

/** Puntúa una carpeta preparada por `prepareSession` sin trayectoria (`assistant: 'session'`, R11). */
export async function scoreSession({ root, evalFile, value, target, sessionDir, now = () => new Date() }) {
  const cases = casesOf(value);
  const timeoutMs = timeoutOf(value);
  const created = await createRun(root, { target, evalFile, evalLabel: value.name, assistant: 'session', total: cases.length, now });
  if (!created.ok) return { ok: false, reason: 'unsafe' };

  try {
    const savedInitials = await readSessionInitials(sessionDir);
    const fallbackInitial = value.setup?.files || {};
    const nullTrajectory = { output: null, skills: null, agents: null, tools: null, turns: null, durationMs: null, usage: null, costUsd: null, faults: [] };
    const used = new Set();

    for (const caseDef of cases) {
      const current = { case: caseDef.name, attempt: 1, variant: 'with' };
      const meta = await beginAttempt(root, created.id, { caseDef, meta: current }, now);
      const folder = safeCaseFolder(caseDef.name, used);
      const caseDir = resolveInsideRoot(sessionDir, folder);
      const dirCheck = caseDir ? await inspectRegularDir(sessionDir, caseDir) : { status: 'unsafe' };
      if (dirCheck.status !== 'ok') {
        await recordTrial(root, created.id, makeEnvTrial(meta, { id: 'session', kind: 'env', detail: 'missing-case-dir' }));
        continue;
      }
      const initial = savedInitials && Object.hasOwn(savedInitials, folder) ? savedInitials[folder] : fallbackInitial;
      const { checks, expectations, expected } = caseDef;
      const results = await checkedResults({ dir: caseDir, initial, trajectory: nullTrajectory, checks, expectations, expected, timeoutMs });
      await recordTrial(root, created.id, {
        ...meta, outcome: caseOutcome(results),
        results, output: null, trajectory: nullTrajectory
      });
    }
    await finishRun(root, created.id, { status: 'done', now });
  } catch (error) {
    await finishRun(root, created.id, { status: 'failed', now });
    throw error;
  }
  return { ok: true, id: created.id };
}
